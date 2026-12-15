/* CIE 1976 u′v′ 色域比对的自检：射影性质、Pointer's Gamut 凸包、
   与 sRGB / P3-D65 / BT.2020 的面积和覆盖率、白点投影、奇异半平面防护。
   运行：node tests/compare-uv.test.mjs
   口径：u′ = 4x / D, v′ = 9y / D, D = -2x + 12y + 3（CIE 15:2018）。 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const CM = require(path.join(root, 'assets/js/colour-models.js'));
const G = require(path.join(root, 'assets/js/lib/geom2d.js'));
const data = JSON.parse(readFileSync(path.join(root, 'data/pointerGamut.json'), 'utf8'));

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fails.push(name + (extra === undefined ? '' : '  →  ' + extra));
}
function near(a, b, tol) {
  return Math.abs(a - b) <= (tol === undefined ? 1e-6 : tol);
}

const uv = (p) => CM.xyToUv(p[0], p[1]);
const den = (p) => -2 * p[0] + 12 * p[1] + 3;
/* 与 assets/js/tool-compare.js 的 projectPoint 同一判据 */
const canProject = (p) => isFinite(p[0]) && isFinite(p[1]) && den(p) > 1e-3;
const uvPoly = (poly) => poly.map(uv);

/* ---------- 1. 公式与射影性质 ---------- */

ok('xyToUv 与 CIE 15:2018 参考值一致（D65 白点）',
  near(CM.xyToUv(0.3127, 0.3290)[0], 0.1978300066428368, 1e-12) &&
  near(CM.xyToUv(0.3127, 0.3290)[1], 0.468319994938791, 1e-12));

function cross(o, a, b) {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}
/* 共线三点映射后仍共线：xy 中的直线段映射为 u′v′ 中的直线段，边不需要细分 */
const lineA = [0.15, 0.06], lineB = [0.64, 0.33];
const midXy = [(lineA[0] + lineB[0]) / 2, (lineA[1] + lineB[1]) / 2];
ok('u′v′ 保直线：sRGB 蓝-红边上的中点投影后仍在对应边上',
  Math.abs(cross(uv(lineA), uv(lineB), uv(midXy))) < 1e-12,
  cross(uv(lineA), uv(lineB), uv(midXy)));
/* 雅可比行列式 108 / D³ > 0：绕序（定向）保持 */
const SRGB = [[0.64, 0.33], [0.30, 0.60], [0.15, 0.06]];
const P3 = [[0.68, 0.32], [0.265, 0.69], [0.15, 0.06]];
const BT2020 = [[0.708, 0.292], [0.17, 0.797], [0.131, 0.046]];
ok('u′v′ 保定向：sRGB 三角形投影后仍为逆时针',
  cross(SRGB[0], SRGB[1], SRGB[2]) > 0 && cross(...uvPoly(SRGB)) > 0,
  cross(SRGB[0], SRGB[1], SRGB[2]) + ' → ' + cross(...uvPoly(SRGB)));

/* ---------- 2. Pointer's Gamut 投影后仍是严格凸包 ---------- */

const PTR_UV = uvPoly(data.hull);
function convexOrientation(poly) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], c = poly[(i + 2) % poly.length];
    const cr = cross(a, b, c);
    if (Math.abs(cr) < 1e-12) continue;
    const s = cr > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return 0;
  }
  return sign;
}
ok('Pointer 18 顶点投影后仍严格凸且绕序不变',
  convexOrientation(data.hull) === convexOrientation(PTR_UV) && convexOrientation(PTR_UV) !== 0,
  convexOrientation(data.hull) + ' → ' + convexOrientation(PTR_UV));
ok('Pointer 投影后绕序为严格逆时针（CCW，满足 Geom2D.clipPolygon 要求）',
  convexOrientation(PTR_UV) > 0,
  'orientation=' + convexOrientation(PTR_UV));
ok('Pointer 投影后面积 0.0935（xy 为 0.164952）',
  near(G.polygonArea(PTR_UV), 0.0935, 1e-3),
  G.polygonArea(PTR_UV).toFixed(6));
ok('Pointer 投影面积与 xy 面积不等（射影不保面积）',
  !near(G.polygonArea(PTR_UV), G.polygonArea(data.hull), 1e-3),
  G.polygonArea(PTR_UV).toFixed(6) + ' vs ' + G.polygonArea(data.hull).toFixed(6));

/* ---------- 3. 面积、Pointer 覆盖率、自身在 Pointer 内 ---------- */

const ptrArea = G.polygonArea(PTR_UV);
const ptrXy = G.polygonArea(data.hull);
/* 参考值见交接文档 §3（xy 与 u′v′ 两列） */
const ref = {
  sRGB: { xy: 0.1121, uv: 0.0649, covXy: 0.6733, covUv: 0.6779, inXy: 0.9912, inUv: 0.9769 },
  'P3-D65': { xy: 0.1520, uv: 0.0815, covXy: 0.8500, covUv: 0.8323, inXy: 0.9224, inUv: 0.9552 },
  'BT.2020': { xy: 0.2119, uv: 0.1118, covXy: 0.9952, covUv: 0.9934, inXy: 0.7748, inUv: 0.8307 }
};
for (const name of Object.keys(ref)) {
  const triXy = { sRGB: SRGB, 'P3-D65': P3, 'BT.2020': BT2020 }[name];
  const triUv = uvPoly(triXy);
  const areaXy = G.polygonArea(triXy);
  const areaUv = G.polygonArea(triUv);
  const interXy = G.polygonArea(G.clipPolygon(triXy, data.hull));
  const interUv = G.polygonArea(G.clipPolygon(triUv, PTR_UV));
  const r = ref[name];
  ok(name + ' xy 面积', near(areaXy, r.xy, 1e-3), areaXy.toFixed(4));
  ok(name + ' u′v′ 面积', near(areaUv, r.uv, 1e-3), areaUv.toFixed(4));
  ok(name + ' Pointer 覆盖率 xy', near(interXy / ptrXy, r.covXy, 1e-3), (100 * interXy / ptrXy).toFixed(2) + '%');
  ok(name + ' Pointer 覆盖率 u′v′', near(interUv / ptrArea, r.covUv, 1e-3), (100 * interUv / ptrArea).toFixed(2) + '%');
  ok(name + ' 自身在 Pointer 内 xy', near(interXy / areaXy, r.inXy, 1e-3), (100 * interXy / areaXy).toFixed(2) + '%');
  ok(name + ' 自身在 Pointer 内 u′v′', near(interUv / areaUv, r.inUv, 1e-3), (100 * interUv / areaUv).toFixed(2) + '%');
}

/* ---------- 4. sRGB vs P3-D65 交集 ---------- */

const interUv = G.clipPolygon(uvPoly(SRGB), uvPoly(P3));
const interAreaUv = G.polygonArea(interUv);
ok('sRGB vs P3-D65 u′v′ 交集面积 6.49%',
  near(interAreaUv, 0.0649, 1e-3), (100 * interAreaUv).toFixed(2) + '%');
ok('sRGB vs P3-D65 u′v′ 占 A 100.0%',
  near(interAreaUv / G.polygonArea(uvPoly(SRGB)), 1.0, 1e-3));
ok('sRGB vs P3-D65 u′v′ 占 B 79.64%',
  near(interAreaUv / G.polygonArea(uvPoly(P3)), 0.7964, 1e-3),
  (100 * interAreaUv / G.polygonArea(uvPoly(P3))).toFixed(2) + '%');
const interXy = G.clipPolygon(SRGB, P3);
const shareXy = G.polygonArea(interXy) / G.polygonArea(P3);
ok('交集占 B 在 u′v′（79.6%）与 xy（73.7%）不同，不能复用 xy 结果',
  Math.abs(interAreaUv / G.polygonArea(uvPoly(P3)) - shareXy) > 1e-3,
  (100 * shareXy).toFixed(2) + '% vs ' + (100 * interAreaUv / G.polygonArea(uvPoly(P3))).toFixed(2) + '%');

/* ---------- 5. 白点预设投影（4 位小数，与页面读数一致） ---------- */

const WHITES = {
  D65: [[0.3127, 0.3290], [0.1978, 0.4683]],
  D50: [[0.3457, 0.3585], [0.2092, 0.4881]],
  DCI: [[0.3140, 0.3510], [0.1908, 0.4798]],
  C: [[0.31006, 0.31616], [0.2009, 0.4609]]
};
for (const key of Object.keys(WHITES)) {
  const [xy, uvRef] = WHITES[key];
  const got = uv(xy);
  ok('白点 ' + key + ' 投影为 ' + uvRef.map((v) => v.toFixed(4)).join(', '),
    got[0].toFixed(4) === uvRef[0].toFixed(4) && got[1].toFixed(4) === uvRef[1].toFixed(4),
    got.map((v) => v.toFixed(4)).join(', '));
}

/* ---------- 6. 奇异半平面防护 ---------- */

ok('D 公式：D65 白点 D = 6.3226',
  near(den([0.3127, 0.3290]), 6.3226, 1e-6), den([0.3127, 0.3290]));
ok('奇异线以下（y = -0.3）的点被拒绝',
  !canProject([0.5, -0.3]), den([0.5, -0.3]));
ok('恰好落在奇异线上（D = 0）的点被拒绝',
  !canProject([1.5, 0]), den([1.5, 0]));
ok('接近奇异线的点（D = 0.0005）被拒绝',
  !canProject([1.5, 0.0000417]), den([1.5, 0.0000417]));
ok('合法负 y 原色（log3g10 蓝，D = 1.79）可投影',
  canProject([0.0956, -0.0846]), den([0.0956, -0.0846]));
ok('Pointer 18 顶点全部可投影',
  data.hull.every(canProject));

/* 跨奇异线的三角形若强行投影，绕序会翻转 —— 这正是必须拦截的原因 */
const badTri = [[0.5, -0.3], [0.6, 0.1], [0.2, 0.2]];
ok('跨奇异线的三角形强行投影会翻转绕序（所以必须拒绝）',
  cross(badTri[0], badTri[1], badTri[2]) * cross(...uvPoly(badTri)) < 0,
  cross(badTri[0], badTri[1], badTri[2]) + ' → ' + cross(...uvPoly(badTri)));

/* ---------- 7. 面积不上表：表格只给白点、Pointer 覆盖率与交集占比 ---------- */

const cmpLayout = readFileSync(path.join(root, 'layouts/colour/compare.html'), 'utf8');
const cmpJs = readFileSync(path.join(root, 'assets/js/tool-compare.js'), 'utf8');
for (const token of ['Area in xy', 'Area in u′v′', 'xy 面积', 'u′v′ 面积', 'pct(interArea)']) {
  ok('比对表不再显示面积读数：' + token,
    !cmpLayout.includes(token) && !cmpJs.includes(token));
}
ok('交集仍给相对 A / B 的占比', cmpJs.includes('share(interArea, areaA)'));

console.log(pass + ' passed, ' + fails.length + ' failed');
if (fails.length) {
  fails.forEach((f) => console.log('  ✗ ' + f));
  process.exit(1);
}
