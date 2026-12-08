/* 多基色（自定义原色）色体几何自检。
   口径：n 个基色向量 g_k = Y_k·(x_k/y_k, 1, z_k/y_k) 张成 3D zonotope；
   Y 由「Σ Y_k·u_k = W」解出（n=3 唯一解 = NPM，n>3 取最小范数解）。
   运行：node tests/volume-multi.test.mjs */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

const Geom = require(path.join(root, 'assets/js/colour-volume-geom.js'));
const Models = require(path.join(root, 'assets/js/colour-models.js'));
const JMh = require(path.join(root, 'assets/js/lib/aces-jmh.js'));

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fails.push(name + (extra === undefined ? '' : '  →  ' + extra));
}
function near(a, b, tol = 1e-9) { return Math.abs(a - b) <= tol; }

const SRGB_M = [[0.412390799266, 0.357584339384, 0.180480788402],
                [0.212639005872, 0.715168678768, 0.072192315361],
                [0.019330818716, 0.119194779795, 0.950532152250]];
const D65 = [0.3127, 0.329];
const opts = { models: Models, lum: 100, cond: { surround: 'average', bg: 0.2, laFactor: 0.2 }, jmh: JMh };

/* 焊接同位置顶点后统计边界边 / 非流形边 */
function weldStats(mesh) {
  const pos = mesh.pos, idx = mesh.idx;
  const ids = new Map();
  const idOf = new Array(pos.length / 3);
  for (let i = 0; i < idOf.length; i++) {
    const key = pos[i * 3] + ',' + pos[i * 3 + 1] + ',' + pos[i * 3 + 2];
    if (!ids.has(key)) ids.set(key, ids.size);
    idOf[i] = ids.get(key);
  }
  const edges = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idOf[idx[t]], b = idOf[idx[t + 1]], c = idOf[idx[t + 2]];
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const key = p < q ? p + '_' + q : q + '_' + p;
      edges.set(key, (edges.get(key) || 0) + 1);
    }
  }
  let boundary = 0, nonManifold = 0;
  for (const n of edges.values()) {
    if (n === 1) boundary++;
    else if (n > 2) nonManifold++;
  }
  return { boundary, nonManifold, vertices: ids.size };
}

/* ---------- 1. n=3 退化：必须复现标准 sRGB 矩阵 ---------- */
const srgbEntry = {
  slug: 'custom-srgb', title: 'sRGB',
  primaries: [[0.64, 0.33], [0.30, 0.60], [0.15, 0.06]],
  white: D65
};
const srgbSpace = Geom.makeMultiSpace(srgbEntry, null, JMh);
ok('三基色：解得 3 个亮度权重', srgbSpace.weights.length === 3, String(srgbSpace.weights.length));
ok('三基色：亮度权重 = sRGB 标准值（1e-9）',
  near(srgbSpace.weights[0], 0.212639005872, 1e-9) &&
  near(srgbSpace.weights[1], 0.715168678768, 1e-9) &&
  near(srgbSpace.weights[2], 0.072192315361, 1e-9),
  srgbSpace.weights.map((v) => v.toFixed(9)).join(', '));
let matWorst = 0;
for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) {
  matWorst = Math.max(matWorst, Math.abs(srgbSpace.gens[k][r] - SRGB_M[r][k]));
}
ok('三基色：矩阵逐项 = sRGB 标准矩阵（1e-9）', matWorst < 1e-9, matWorst.toExponential(2));
ok('三基色：白点残差 ≈ 0', srgbSpace.whiteError < 1e-9, srgbSpace.whiteError.toExponential(2));

/* ---------- 2. 面片数 / 顶点数 ---------- */
for (const n of [3, 4, 6, 7]) {
  const primaries = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    primaries.push([0.31 + 0.28 * Math.cos(a), 0.33 + 0.26 * Math.sin(a)]);
  }
  const entry = { primaries, white: D65 };
  const space = Geom.makeMultiSpace(entry, null, JMh);
  const faces = Geom.multiFaces(space.gens);
  ok(`n=${n} 面片数 = 2·C(n,2)`, faces.length === n * (n - 1), String(faces.length));
  const mesh1 = Geom.buildMultiSurface(space, 'xyz', 1, opts);
  ok(`n=${n} 顶点数 = n²−n+2`, mesh1.verts === n * n - n + 2, `${mesh1.verts} vs ${n * n - n + 2}`);
}

/* ---------- 3. 封闭性（细分后仍严格封闭） ---------- */
for (const n of [3, 4, 6, 7]) {
  const primaries = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.3;
    primaries.push([0.30 + 0.26 * Math.cos(a), 0.34 + 0.24 * Math.sin(a)]);
  }
  const space = Geom.makeMultiSpace({ primaries, white: D65 }, null, JMh);
  for (const coord of ['xyz', 'lab', 'xyy']) {
    const mesh = Geom.buildMultiSurface(space, coord, 4, opts);
    const w = weldStats(mesh);
    ok(`n=${n}/${coord} 封闭：没有边界边`, w.boundary === 0, 'boundary=' + w.boundary);
    ok(`n=${n}/${coord} 没有非流形边`, w.nonManifold === 0, 'nonManifold=' + w.nonManifold);
    ok(`n=${n}/${coord} 没有解不出的顶点`, mesh.missing === 0, 'missing=' + mesh.missing);
    let finite = true;
    for (let i = 0; i < mesh.pos.length; i++) if (!isFinite(mesh.pos[i])) { finite = false; break; }
    ok(`n=${n}/${coord} 顶点全是有限值`, finite);
  }
}

/* ---------- 4. 白点必须落在体积内部（是各基色满值的和） ---------- */
const n4 = Geom.makeMultiSpace({
  primaries: [[0.64, 0.33], [0.30, 0.60], [0.15, 0.06], [0.68, 0.32]],
  white: D65
}, null, JMh);
const sum = [0, 0, 0];
for (const g of n4.gens) { sum[0] += g[0]; sum[1] += g[1]; sum[2] += g[2]; }
ok('白点 = Σ 基色向量（体积内部）',
  near(sum[0], n4.white[0], 1e-9) && near(sum[1], n4.white[1], 1e-9) && near(sum[2], n4.white[2], 1e-9),
  sum.map((v) => v.toFixed(6)).join(', '));
ok('四基色：权重非负', n4.weightOk && !n4.negativeWeights,
  n4.weights.map((v) => v.toFixed(4)).join(', '));

/* ---------- 5. 白点不可达时必须报负权重 ---------- */
const bad = Geom.makeMultiSpace({
  primaries: [[0.64, 0.33], [0.68, 0.32], [0.60, 0.35]],
  white: D65
}, null, JMh);
ok('白点在原色锥外 → 标记负权重', bad.negativeWeights === true && bad.weightOk === false,
  bad.weights.map((v) => v.toFixed(3)).join(', '));

/* ---------- 5b. 非负解：RGB+CMY 六基色在 D50 下应存在非负解 ---------- */
const six = Geom.makeMultiSpace({
  primaries: [[0.708, 0.292], [0.170, 0.797], [0.131, 0.046], [0.068, 0.351], [0.321, 0.154], [0.390, 0.590]],
  white: [0.3457, 0.3585]
}, null, JMh);
ok('六基色 D50：权重全非负', six.weights.length === 6 && six.weights.every((v) => v >= -1e-9),
  six.weights.map((v) => v.toFixed(3)).join(', '));
ok('六基色 D50：白点残差 ≈ 0', six.whiteError < 1e-9, six.whiteError.toExponential(2));
ok('六基色 D50：不误报负权重', six.negativeWeights === false, String(six.negativeWeights));

/* ---------- 6. 退化基色（权重≈0）不破坏封闭性 ---------- */
const degen = Geom.makeMultiSpace({
  primaries: [[0.64, 0.33], [0.30, 0.60], [0.15, 0.06]],
  white: D65,
  weights: [0.212639, 0.715169, 0.072192]
}, null, JMh);
const dmesh = Geom.buildMultiSurface(degen, 'xyz', 3, opts);
const dw = weldStats(dmesh);
ok('显式权重也能建出封闭曲面', dw.boundary === 0 && dw.nonManifold === 0,
  `boundary=${dw.boundary} nonManifold=${dw.nonManifold}`);

/* ---------- 7. 网格线非空 ---------- */
const grid = Geom.buildMultiGrid(n4, 'lab', 4, opts);
ok('多基色网格线非空', grid.pos.length > 0 && grid.pos.length % 6 === 0, String(grid.pos.length));

/* ---------- 8. 原色表解析 ---------- */
const parsed = Geom.parsePrimaries('R 0.708 0.292\nG 0.170 0.797\n# 注释行\nB 0.131 0.046\nbad 0.9 0.9');
ok('解析：3 个合法基色', parsed.primaries.length === 3, String(parsed.primaries.length));
ok('解析：非法行被记录', parsed.bad.length === 1, parsed.bad.join('|'));
ok('解析：Rec.2020 红 x+y=1 合法', near(parsed.primaries[0][0], 0.708, 1e-12) && near(parsed.primaries[0][1], 0.292, 1e-12),
  parsed.primaries[0].join(','));
const parsed2 = Geom.parsePrimaries('0.64, 0.33\n0.30 0.60\n0.15 0.06');
ok('解析：无名称 / 逗号分隔也算合法', parsed2.primaries.length === 3 && parsed2.bad.length === 0,
  JSON.stringify(parsed2));

/* ---------- 9. URL 编解码 ---------- */
const enc = Geom.encodeMulti({ primaries: [[0.68, 0.32], [0.21, 0.71], [0.15, 0.06]], white: [0.3127, 0.329], weights: null });
const dec = Geom.decodeMulti(enc);
ok('编解码：往返一致',
  dec && dec.primaries.length === 3 &&
  near(dec.primaries[0][0], 0.68, 1e-4) && near(dec.primaries[0][1], 0.32, 1e-4) &&
  near(dec.white[0], 0.3127, 1e-4) && near(dec.white[1], 0.329, 1e-4),
  enc);
ok('编解码：分隔符不会被 URLSearchParams 转义',
  encodeURIComponent(enc) === enc.replace(/,/g, '%2C'),
  encodeURIComponent(enc).slice(0, 40));
const encW = Geom.encodeMulti({ primaries: [[0.64, 0.33], [0.30, 0.60], [0.15, 0.06]], white: [0.3127, 0.329], weights: [0.2126, 0.7152, 0.0722] });
const decW = Geom.decodeMulti(encW);
ok('编解码：带权重往返', decW && decW.weights && decW.weights.length === 3 && near(decW.weights[1], 0.7152, 1e-4), encW);
ok('编解码：坏串返回 null', Geom.decodeMulti('x') === null && Geom.decodeMulti('0.9,0.9') === null,
  String(Geom.decodeMulti('0.9,0.9')));
ok('编解码：负数权重可往返（白点不可达的情形）',
  (() => { const d = Geom.decodeMulti(Geom.encodeMulti({ primaries: [[0.64, 0.33], [0.30, 0.60], [0.15, 0.06]], white: [0.3127, 0.329], weights: [-0.03, 1.01, 0.01] })); return d && near(d.weights[0], -0.03, 1e-4); })());

/* ---------- 10. 退化输入：重复/共线基色、白点不可达 ---------- */
const dup = Geom.makeMultiSpace({
  primaries: [[0.64, 0.33], [0.64, 0.33], [0.30, 0.60], [0.15, 0.06]],
  white: D65
}, null, JMh);
ok('重复基色：被合并成一组', dup.mergedGroups.length === 1 && dup.gens.length === 3,
  `gens=${dup.gens.length} merged=${JSON.stringify(dup.mergedGroups)}`);
const dupMesh = Geom.buildMultiSurface(dup, 'xyz', 6, opts);
const dupW = weldStats(dupMesh);
ok('重复基色：曲面仍封闭（没有边界边）', dupW.boundary === 0, 'boundary=' + dupW.boundary);
ok('重复基色：面片数按合并后计', dupMesh.faces === 6, String(dupMesh.faces));

const colin = Geom.makeMultiSpace({
  primaries: [[0.17, 0.797], [0.30, 0.60], [0.45, 0.40], [0.131, 0.046]],
  white: D65
}, null, JMh);
for (const coord of ['xyz', 'xyy', 'lab']) {
  const m = Geom.buildMultiSurface(colin, coord, 6, opts);
  const w = weldStats(m);
  ok(`近共线基色/${coord}：没有边界边`, w.boundary === 0, 'boundary=' + w.boundary);
  ok(`近共线基色/${coord}：没有缺失顶点`, m.missing === 0, 'missing=' + m.missing);
}

/* 白点不可达（权重为负）时，xyY 会出现负 XYZ；应当兜底而不是留洞 */
const unreach = Geom.makeMultiSpace({
  primaries: [[0.31, 0.33], [0.1168, 0.3022], [0.4888, 0.2396]],
  white: D65
}, null, JMh);
ok('白点不可达：被标记', unreach.negativeWeights === true, stringifyWeights(unreach.weights));
const unMesh = Geom.buildMultiSurface(unreach, 'xyy', 6, opts);
const unW = weldStats(unMesh);
ok('白点不可达/xyY：兜底后没有边界边', unW.boundary === 0, 'boundary=' + unW.boundary);
ok('白点不可达/xyY：没有缺失顶点', unMesh.missing === 0, 'missing=' + unMesh.missing);

function stringifyWeights(w) { return (w || []).map((v) => v.toFixed(4)).join(', '); }

/* ---------- 11. 固定一个基色的 Y，其余按白点解 ---------- */
const SRGB_P = [[0.640, 0.330], [0.300, 0.600], [0.150, 0.060]];
const SRGB_W = SRGB_P.concat([[0.3127, 0.3290]]);   /* 理想 RGB + W：W 的色度就是白点 */

/* 三个基色时没有自由度：可行集退化成一个点（测度为零），采样找不到 → 返回 null，
   界面也只在 4 基色以上才给这个控件。唯一的那个点仍然解得出来。 */
const rgbOnly = Geom.makeMultiSpace({ primaries: SRGB_P, white: D65 }, null, JMh);
ok('3 基色：没有可调区间', Geom.pinnedRange(SRGB_P, D65, 1) === null,
  JSON.stringify(Geom.pinnedRange(SRGB_P, D65, 1)));
const p3 = Geom.solvePinned(SRGB_P, D65, 1, rgbOnly.weights[1]);
ok('3 基色：固定唯一值可以解出来',
  p3 && near(p3[1], rgbOnly.weights[1], 1e-9) && near(p3[0], rgbOnly.weights[0], 1e-9),
  stringifyWeights(p3));

/* 四个基色：固定 W 之后其余三个唯一确定，且 RGB 按 (1−t) 等比让位 */
const r4 = Geom.pinnedRange(SRGB_W, D65, 3);
ok('RGB+W：W 的可行区间是 [0, 1]', r4 && near(r4.lo, 0, 1e-6) && near(r4.hi, 1, 1e-6), JSON.stringify(r4));
for (const t of [0, 0.25, 0.5, 0.75, 1]) {
  const w = Geom.solvePinned(SRGB_W, D65, 3, t);
  const sum = w ? w.reduce((a, b) => a + b, 0) : NaN;
  ok(`RGB+W：固定 W = ${t} 时 Σw = 1`, w && near(sum, 1, 1e-9), String(sum));
  ok(`RGB+W：固定 W = ${t} 时合出白点`,
    w && Geom.weightResidual(Geom.multiUnit(SRGB_W), w, Geom.whiteXYZ(D65)) < 1e-9,
    w && String(Geom.weightResidual(Geom.multiUnit(SRGB_W), w, Geom.whiteXYZ(D65))));
  ok(`RGB+W：固定 W = ${t} 时 RGB 按比例让位`,
    w && near(w[0], rgbOnly.weights[0] * (1 - t), 1e-9) && near(w[3], t, 1e-12),
    w && stringifyWeights(w));
}

/* 越界值必须判为无解，不能悄悄给出负权重 */
ok('RGB+W：W 固定为 1.2 无解', Geom.solvePinned(SRGB_W, D65, 3, 1.2) === null);
ok('RGB+W：固定 R = 0.99 无解（其余基色合不出剩下的白点）',
  Geom.solvePinned(SRGB_W, D65, 0, 0.99) === null);
const rR = Geom.pinnedRange(SRGB_W, D65, 0);
/* R 最多只能占它在纯 RGB 解里的份额：多出来的部分没有通道能补白 */
ok('RGB+W：R 的可行上界 = 纯 RGB 解里的 R 份额',
  rR && near(rR.lo, 0, 1e-6) && near(rR.hi, rgbOnly.weights[0], 1e-6), JSON.stringify(rR));

/* 五基色固定一个之后仍有 4 个要满足白点 → 仍不唯一，但都要落在可行区间里 */
const FIVE = SRGB_P.concat([[0.3127, 0.3290], [0.068, 0.351]]);
const r5 = Geom.pinnedRange(FIVE, D65, 3);
ok('5 基色：固定项可行区间非空', r5 && r5.hi > r5.lo, JSON.stringify(r5));
if (r5) {
  for (const t of [r5.lo, (r5.lo + r5.hi) / 2, r5.hi]) {
    const w = Geom.solvePinned(FIVE, D65, 3, t);
    ok(`5 基色：固定 W = ${t.toFixed(3)} 仍能合出白点`,
      w && Geom.weightResidual(Geom.multiUnit(FIVE), w, Geom.whiteXYZ(D65)) < 1e-7,
      w && String(Geom.weightResidual(Geom.multiUnit(FIVE), w, Geom.whiteXYZ(D65))));
  }
}

/* 固定项要能进出 URL：否则刷新后就退回最小范数解 */
const encPin = Geom.encodeMulti({ primaries: SRGB_W, white: D65, weights: null, pin: { index: 3, value: 0.4 } });
const decPin = Geom.decodeMulti(encPin);
ok('编解码：固定项往返一致',
  decPin && decPin.pin && decPin.pin.index === 3 && near(decPin.pin.value, 0.4, 1e-4) && !decPin.weights,
  encPin);
ok('编解码：固定项不会被误读成权重', decPin && decPin.weights === null, encPin);
const encPlain = Geom.encodeMulti({ primaries: SRGB_P, white: D65, weights: null });
ok('编解码：不带固定项时不产生第三段', encPlain.split('*').length === 2, encPlain);

/* ---------- 12. 手填权重、退化输入、单通道为零与合法 ΣY ≠ 1 ---------- */
const negManual = Geom.makeMultiSpace({
  primaries: SRGB_P,
  white: D65,
  weights: [-0.1, 0.7, 0.4]
}, null, JMh);
ok('手填负权重：不被静默改写成非负自动解',
  negManual.weights.length === 3 && near(negManual.weights[0], -0.1, 1e-9) &&
  near(negManual.weights[1], 0.7, 1e-9) && near(negManual.weights[2], 0.4, 1e-9),
  stringifyWeights(negManual.weights));
ok('手填负权重：标记 negativeWeights=true 且 weightOk=false',
  negManual.negativeWeights === true && negManual.weightOk === false && negManual.explicitWeights === true);

const zeroManual = Geom.makeMultiSpace({
  primaries: SRGB_P,
  white: D65,
  weights: [0, 0, 0]
}, null, JMh);
ok('全零权重 [0,0,0]：标记退化且 weightOk=false',
  zeroManual.degenerate === true && zeroManual.hasVolume === false && zeroManual.weightOk === false && zeroManual.gens.length === 0,
  `gens=${zeroManual.gens.length} deg=${zeroManual.degenerate} ok=${zeroManual.weightOk}`);

const coincAuto = Geom.makeMultiSpace({
  primaries: [[0.3, 0.3], [0.3, 0.3], [0.3, 0.3]],
  white: D65
}, null, JMh);
ok('三点重合（自动模式）：标记退化且 weightOk=false',
  coincAuto.degenerate === true && coincAuto.hasVolume === false && coincAuto.weightOk === false);

const coincManual = Geom.makeMultiSpace({
  primaries: [[0.3, 0.3], [0.3, 0.3], [0.3, 0.3]],
  white: D65,
  weights: [0.3, 0.3, 0.4]
}, null, JMh);
ok('三点重合（手填权重）：合并成 1 个生成元 → 1D 合法',
  coincManual.dim === 1 && coincManual.degenerate === false && coincManual.hasVolume === false &&
  coincManual.weightOk === true && coincManual.gens.length === 1,
  `dim=${coincManual.dim} gens=${coincManual.gens.length}`);

const colin3Manual = Geom.makeMultiSpace({
  primaries: [[0.2, 0.3], [0.3, 0.3], [0.4, 0.3]],
  white: D65,
  weights: [0.3, 0.3, 0.4]
}, null, JMh);
ok('三点共线（手填权重）：dim=2 的薄面，仍是合法图形',
  colin3Manual.dim === 2 && colin3Manual.degenerate === false &&
  colin3Manual.hasVolume === false && colin3Manual.weightOk === true);

const threeOneZero = Geom.makeMultiSpace({
  primaries: SRGB_P,
  white: D65,
  weights: [0.5, 0.5, 0]
}, null, JMh);
ok('三基色单通道为零：仅余 2 个非零向量 → dim=2 的薄面',
  threeOneZero.dim === 2 && threeOneZero.degenerate === false &&
  threeOneZero.hasVolume === false && threeOneZero.weightOk === true);

/* 四基色单通道为零：无论 W=0 还是首通道 R=0，其余 3 通道仍构成合法封闭三维色体 */
const rgbwW0 = Geom.makeMultiSpace({
  primaries: SRGB_W,
  white: D65,
  weights: [0.212639, 0.715169, 0.072192, 0]
}, null, JMh);
const rgbwW0Mesh = Geom.buildMultiSurface(rgbwW0, 'xyz', 3, opts);
const rgbwW0Weld = weldStats(rgbwW0Mesh);
ok('四基色 W=0：合法三维体积且网格封闭',
  rgbwW0.weightOk === true && rgbwW0.degenerate === false && rgbwW0.gens.length === 3 &&
  rgbwW0Weld.boundary === 0 && rgbwW0Weld.nonManifold === 0,
  `gens=${rgbwW0.gens.length} boundary=${rgbwW0Weld.boundary}`);

const rgbwR0 = Geom.makeMultiSpace({
  primaries: SRGB_W,
  white: D65,
  weights: [0, 0.715169, 0.072192, 0.212639]
}, null, JMh);
const rgbwR0Mesh = Geom.buildMultiSurface(rgbwR0, 'xyz', 3, opts);
const rgbwR0Weld = weldStats(rgbwR0Mesh);
ok('四基色首通道 R=0：mergeCollinear 不误合并其余基色且网格封闭',
  rgbwR0.weightOk === true && rgbwR0.degenerate === false && rgbwR0.gens.length === 3 &&
  rgbwR0Weld.boundary === 0 && rgbwR0Weld.nonManifold === 0,
  `gens=${rgbwR0.gens.length} boundary=${rgbwR0Weld.boundary}`);

const dupSum = [0, 0, 0];
for (const g of dup.gens) { dupSum[0] += g[0]; dupSum[1] += g[1]; dupSum[2] += g[2]; }
ok('重复基色合并：生成元总和仍等于白点',
  near(dupSum[0], dup.white[0], 1e-9) && near(dupSum[1], dup.white[1], 1e-9) && near(dupSum[2], dup.white[2], 1e-9),
  dupSum.map((v) => v.toFixed(6)).join(', '));

const scaledManual = Geom.makeMultiSpace({
  primaries: SRGB_P,
  white: D65,
  weights: [0.4, 0.8, 0.2]
}, null, JMh);
const scaledMesh = Geom.buildMultiSurface(scaledManual, 'lab', 3, opts);
ok('合法手动 ΣY ≠ 1：weightOk=true、explicitWeights=true 且网格封闭',
  scaledManual.weightOk === true && scaledManual.degenerate === false &&
  scaledManual.explicitWeights === true && near(scaledManual.sumY, 1.4, 1e-9) &&
  weldStats(scaledMesh).boundary === 0);

const normalRgbw = Geom.makeMultiSpace({
  primaries: SRGB_W,
  white: D65
}, null, JMh);
const normalRgbwMesh = Geom.buildMultiSurface(normalRgbw, 'lab', 3, opts);
ok('正常 RGBW 自动求解：weightOk=true、白点残差 ≈ 0 且网格封闭',
  normalRgbw.weightOk === true && normalRgbw.negativeWeights === false &&
  normalRgbw.degenerate === false && normalRgbw.whiteError < 1e-9 &&
  weldStats(normalRgbwMesh).boundary === 0);


/* ---------- 13. 单基色（1D）与二基色（2D） ---------- */
const GREEN = [0.1702, 0.7965];
const oneEntry = { primaries: [GREEN], weights: [1], white: D65, whiteY: 1, refWhiteMode: 'custom' };
const one = Geom.makeMultiSpace(oneEntry, SRGB_M, JMh);
ok('1 基色：dim = 1', one.dim === 1, String(one.dim));
ok('1 基色：手填权重被保留', one.explicitWeights === true && near(one.weights[0], 1, 1e-12));
ok('1 基色：合成 XYZ = 基色向量', near(one.sumXYZ[0], one.gens[0][0], 1e-12) &&
  near(one.sumXYZ[1], 1, 1e-12));

for (const coord of ['lab', 'xyy', 'xyz', 'oklab', 'cam16', 'jmh']) {
  const mesh = Geom.buildMultiSurface(one, coord, 4, opts);
  let finite = true;
  for (let i = 0; i < mesh.pos.length; i++) if (!isFinite(mesh.pos[i])) { finite = false; break; }
  for (let i = 0; i < mesh.nor.length; i++) if (!isFinite(mesh.nor[i])) { finite = false; break; }
  let idxOk = true;
  for (let i = 0; i < mesh.idx.length; i++) if (mesh.idx[i] >= mesh.pos.length / 3) idxOk = false;
  ok(`1 基色/${coord}：1D 细管非空且有限`, mesh.pos.length > 0 && mesh.idx.length > 0 && finite && idxOk,
    `V=${mesh.pos.length / 3} T=${mesh.idx.length / 3}`);
  ok(`1 基色/${coord}：没有缺失顶点`, mesh.missing === 0, String(mesh.missing));
  ok(`1 基色/${coord}：三角数 = 段数 × 8 × 2 + 两端封口`, mesh.idx.length % 3 === 0 && mesh.idx.length / 3 === 32 * 8 * 2 + 16,
    String(mesh.idx.length / 3));
}

/* xyY：整根管子都贴着基色色品；底端不能歪向 D65 */
{
  const mesh = Geom.buildMultiSurface(one, 'xyy', 4, opts);
  let maxDev = 0, minY = Infinity, base = null;
  for (let i = 0; i < mesh.pos.length; i += 3) {
    const x = mesh.pos[i], Y = mesh.pos[i + 1], y = mesh.pos[i + 2];
    maxDev = Math.max(maxDev, Math.hypot(x - GREEN[0], y - GREEN[1]));
    if (Y < minY) { minY = Y; base = [x, y]; }
  }
  ok('1 基色/xyY：所有顶点色度都贴着基色（管子半径内）', maxDev < 0.02, maxDev.toFixed(4));
  ok('1 基色/xyY：底端严格落在 Y = 0', near(minY, 0, 1e-6), String(minY));
  ok('1 基色/xyY：底端不拐向 D65', base && Math.hypot(base[0] - 0.3127, base[1] - 0.329) > 0.3,
    base && base.map((v) => v.toFixed(4)).join(', '));
}

const TWO = [[0.4599, 0.4106], [0.3127, 0.3290]];
const two = Geom.makeMultiSpace({ primaries: TWO, weights: [0.5, 0.5], white: D65, whiteY: 1 }, SRGB_M, JMh);
ok('2 基色：dim = 2', two.dim === 2, String(two.dim));
for (const coord of ['lab', 'xyy', 'xyz', 'cam16', 'jmh']) {
  const mesh = Geom.buildMultiSurface(two, coord, 4, opts);
  const S = 12;                                   // 薄面最少 12×12 细分
  let finite = true;
  for (let i = 0; i < mesh.pos.length; i++) if (!isFinite(mesh.pos[i])) { finite = false; break; }
  ok(`2 基色/${coord}：单面片三角数 = S×S×2`, mesh.idx.length / 3 === S * S * 2, String(mesh.idx.length / 3));
  ok(`2 基色/${coord}：只有一张面（无正反面重复）`, mesh.faces === 1, String(mesh.faces));
  ok(`2 基色/${coord}：没有缺失顶点且顶点有限`, mesh.missing === 0 && finite, `missing=${mesh.missing}`);
}

/* ---------- 14. 参考白解耦：custom Yw / sum ---------- */
const oneY1 = Geom.makeMultiSpace({ primaries: [GREEN], weights: [1], white: D65, whiteY: 1 }, null, JMh);
const oneY2 = Geom.makeMultiSpace({ primaries: [GREEN], weights: [1], white: D65, whiteY: 2 }, null, JMh);
const top1 = Geom.pointForXyz(oneY1, 'lab', oneY1.sumXYZ, opts);
const top2 = Geom.pointForXyz(oneY2, 'lab', oneY2.sumXYZ, opts);
ok('参考白 Yw=1：单色绿在 Lab 下 a*/b* 显著非零',
  top1 && Math.hypot(top1[0], top1[2]) > 10, top1 && top1.map((v) => v.toFixed(2)).join(', '));
ok('参考白 Yw=2：同样基色亮度下 L* 明显降低、a*/b* 同比缩小',
  top2 && top2[1] < top1[1] - 20 && Math.hypot(top2[0], top2[2]) < Math.hypot(top1[0], top1[2]),
  `L ${top1 && top1[1].toFixed(2)} → ${top2 && top2[1].toFixed(2)}`);

const over = Geom.makeMultiSpace({ primaries: [GREEN], weights: [2], white: D65, whiteY: 1 }, null, JMh);
const overLab = Geom.pointForXyz(over, 'lab', over.sumXYZ, opts);
ok('ΣY = 2、Yw = 1：全开点 L* > 100（超白）', overLab && overLab[1] > 100, overLab && overLab[1].toFixed(2));

/* JMh 同样响应 whiteY 标尺：Yw = 2 时 J 明显降低；sum 模式下 ΣY = 2 与 ΣY = 1 全开点 J 一致 */
const jmhY1 = Geom.pointForXyz(oneY1, 'jmh', oneY1.sumXYZ, opts);
const jmhY2 = Geom.pointForXyz(oneY2, 'jmh', oneY2.sumXYZ, opts);
ok('JMh 参考白 Yw=2：同样基色亮度下 J 明显降低',
  jmhY1 && jmhY2 && jmhY2[1] < jmhY1[1] - 15,
  `J ${jmhY1 && jmhY1[1].toFixed(2)} → ${jmhY2 && jmhY2[1].toFixed(2)}`);

const sumJmh1 = Geom.makeMultiSpace({ primaries: [GREEN], weights: [1], white: D65, refWhiteMode: 'sum' }, null, JMh);
const sumJmh2 = Geom.makeMultiSpace({ primaries: [GREEN], weights: [2], white: D65, refWhiteMode: 'sum' }, null, JMh);
const jmhSum1 = Geom.pointForXyz(sumJmh1, 'jmh', sumJmh1.sumXYZ, opts);
const jmhSum2 = Geom.pointForXyz(sumJmh2, 'jmh', sumJmh2.sumXYZ, opts);
ok('JMh 参考白 sum：ΣY = 2 与 ΣY = 1 全开点 J 一致（≈ 100）',
  jmhSum1 && jmhSum2 && near(jmhSum1[1], jmhSum2[1], 1e-9) && near(jmhSum2[1], 100, 1e-6),
  `${jmhSum1 && jmhSum1[1].toFixed(6)} vs ${jmhSum2 && jmhSum2[1].toFixed(6)}`);

const SUM_CASES = [
  { name: '1 基色', primaries: [GREEN], weights: [1.3] },
  { name: '2 基色', primaries: TWO, weights: [0.5, 0.7] },
  { name: '4 基色', primaries: [[0.64, 0.33], [0.30, 0.60], [0.15, 0.06], [0.68, 0.32]], weights: [0.1, 0.2, 0.3, 0.4] }
];
for (const c of SUM_CASES) {
  const sp = Geom.makeMultiSpace({
    primaries: c.primaries, weights: c.weights, white: D65, refWhiteMode: 'sum'
  }, null, JMh);
  const lab = Geom.pointForXyz(sp, 'lab', sp.sumXYZ, opts);
  ok(`参考白 sum（${c.name}）：W = Σ 基色`, sp.refWhiteMode === 'sum' &&
    near(sp.white[0], sp.sumXYZ[0], 1e-12) && near(sp.white[1], sp.sumXYZ[1], 1e-12) &&
    near(sp.white[2], sp.sumXYZ[2], 1e-12), sp.white.map((v) => v.toFixed(6)).join(', '));
  ok(`参考白 sum（${c.name}）：全开点 Lab = (0, 100, 0)`,
    lab && near(lab[0], 0, 1e-9) && near(lab[1], 100, 1e-9) && near(lab[2], 0, 1e-9),
    lab && lab.map((v) => v.toFixed(9)).join(', '));
  ok(`参考白 sum（${c.name}）：白点残差 ≈ 0`, sp.whiteError < 1e-9, sp.whiteError.toExponential(2));
}

/* <3 个基色在自动模式下没有白点解：均分兜底，不崩 */
const fallback1 = Geom.makeMultiSpace({ primaries: [GREEN], white: D65 }, null, null);
const fallback2 = Geom.makeMultiSpace({ primaries: TWO, white: D65 }, null, null);
ok('自动模式 <3 基色：权重均分兜底', fallback1.dim === 1 && near(fallback1.weights[0], 1, 1e-12) &&
  fallback2.dim === 2 && near(fallback2.weights[0], 0.5, 1e-12) && near(fallback2.weights[1], 0.5, 1e-12));


/* 网格线：1D 中心线 / 2D 曲面网格都非空 */
{
  const g1 = Geom.buildMultiGrid(one, 'lab', 4, opts);
  const g2 = Geom.buildMultiGrid(two, 'lab', 4, opts);
  ok('1D 网格线非空', g1.pos.length > 0 && g1.pos.length % 6 === 0, String(g1.pos.length));
  ok('2D 网格线非空', g2.pos.length > 0 && g2.pos.length % 6 === 0, String(g2.pos.length));
}

/* 共面 3 基色（色品共线 → 3 个生成元张成 2D 平面）：走凸包路径 */
{
  const plane3 = Geom.makeMultiSpace({
    primaries: [[0.2, 0.3], [0.3, 0.3], [0.4, 0.3]],
    weights: [0.3, 0.3, 0.4],
    white: D65
  }, SRGB_M, JMh);
  ok('共面 3 基色：dim = 2', plane3.dim === 2 && plane3.gens.length === 3,
    `dim=${plane3.dim} gens=${plane3.gens.length}`);
  const pm = Geom.buildMultiSurface(plane3, 'lab', 4, opts);
  let finite = true;
  for (let i = 0; i < pm.pos.length; i++) if (!isFinite(pm.pos[i])) { finite = false; break; }
  ok('共面 3 基色：凸包面片非空、有限、无缺失',
    pm.pos.length > 0 && pm.idx.length > 0 && finite && pm.missing === 0 && pm.faces >= 3,
    `V=${pm.pos.length / 3} T=${pm.idx.length / 3} faces=${pm.faces} missing=${pm.missing}`);
  const pg = Geom.buildMultiGrid(plane3, 'lab', 4, opts);
  ok('共面 3 基色：网格线非空', pg.pos.length > 0, String(pg.pos.length));
}

/* ---------- 15. URL：1/2 基色、sum、Yw、旧链接 ---------- */
{
  const u1 = Geom.encodeMulti({ primaries: [GREEN], white: D65, weights: [1] });
  const d1 = Geom.decodeMulti(u1);
  ok('编解码：1 基色往返', d1 && d1.primaries.length === 1 && near(d1.weights[0], 1, 1e-4) &&
    d1.refWhiteMode === 'custom' && near(d1.whiteY, 1, 1e-12), u1);

  const us = Geom.encodeMulti({ primaries: [GREEN], white: D65, weights: [1], refWhiteMode: 'sum' });
  const ds = Geom.decodeMulti(us);
  ok('编解码：全开参考白写为 sum', us.indexOf('*sum*') >= 0 && ds && ds.refWhiteMode === 'sum', us);

  const uy = Geom.encodeMulti({ primaries: TWO, white: D65, whiteY: 2, weights: [0.5, 0.5] });
  const dy = Geom.decodeMulti(uy);
  ok('编解码：Yw ≠ 1 写入白点段并还原', uy.indexOf('0.3127,0.3290,2.0000') >= 0 && dy &&
    near(dy.whiteY, 2, 1e-4) && dy.refWhiteMode === 'custom' && dy.primaries.length === 2, uy);

  const legacy = '0.6400,0.3300_0.3000,0.6000_0.1500,0.0600*0.3127,0.3290*0.2126,0.7152,0.0722';
  const dl = Geom.decodeMulti(legacy);
  ok('编解码：旧三段式链接按 Yw=1、custom 还原', dl && dl.primaries.length === 3 &&
    near(dl.whiteY, 1, 1e-12) && dl.refWhiteMode === 'custom' &&
    dl.weights.length === 3 && near(dl.weights[0], 0.2126, 1e-4), String(dl && dl.weights));
}

/* ---------- 16. coupledRange / solveCoupled / 名称推断 / *a URL 编解码 ---------- */
{
  // solveCoupled on 4 primaries matches solvePinned
  const w4 = Geom.solveCoupled(SRGB_W, D65, [{ index: 3, value: 0.4 }], null);
  const wp4 = Geom.solvePinned(SRGB_W, D65, 3, 0.4);
  ok('solveCoupled 4 基色：与 solvePinned 结果一致',
    w4 && wp4 && w4.every((v, i) => near(v, wp4[i], 1e-9)),
    stringifyWeights(w4));

  // coupledRange with empty lockedList matches pinnedRange
  const crEmpty = Geom.coupledRange(FIVE, D65, 3, []);
  ok('coupledRange 空锁列表：与 pinnedRange 一致',
    crEmpty && r5 && near(crEmpty.lo, r5.lo, 1e-9) && near(crEmpty.hi, r5.hi, 1e-9),
    JSON.stringify(crEmpty));

  // 5 primaries: minimum perturbation without snapping back
  const start5 = Geom.solveCoupled(FIVE, D65, [{ index: 3, value: 0.25 }, { index: 4, value: 0.15 }], null);
  ok('5 基色起点有效且全非负', !!start5 && start5.every((v) => v >= 0));
  if (start5) {
    const nextVal = start5[3] + 0.01;
    const coupled5 = Geom.solveCoupled(FIVE, D65, [{ index: 3, value: nextVal }], start5);
    const fresh5 = Geom.solveCoupled(FIVE, D65, [{ index: 3, value: nextVal }], null);
    const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
    ok('5 基色最小扰动：不弹回默认解且合出白点',
      coupled5 && fresh5 &&
      Geom.weightResidual(Geom.multiUnit(FIVE), coupled5, Geom.whiteXYZ(D65)) < 1e-9 &&
      near(coupled5[3], nextVal, 1e-12) &&
      dist(coupled5, start5) < 0.03 &&
      dist(coupled5, start5) < dist(fresh5, start5),
      `dCoupled=${coupled5 && dist(coupled5, start5).toFixed(5)} dFresh=${fresh5 && dist(fresh5, start5).toFixed(5)}`);
  }

  // 5 primaries: fallback to non-negative when perturbation hits negative
  const nearZero = Geom.solveCoupled(FIVE, D65, [{ index: 3, value: 0.001 }, { index: 4, value: 0.01 }], null);
  if (nearZero) {
    const pushBoundary = Geom.solveCoupled(FIVE, D65, [{ index: 3, value: 0.9 }], nearZero);
    ok('5 基色越过零边界：退回非负求解，无负分量',
      pushBoundary && pushBoundary.every((v) => v >= 0) &&
      Geom.weightResidual(Geom.multiUnit(FIVE), pushBoundary, Geom.whiteXYZ(D65)) < 1e-6,
      stringifyWeights(pushBoundary));
  }

  // coupledRange with a locked channel on 5 primaries
  const lockedVal = 0.2;
  const crLocked = Geom.coupledRange(FIVE, D65, 0, [{ index: 3, value: lockedVal }]);
  ok('5 基色带锁通道：coupledRange 返回非空可行区间',
    crLocked && crLocked.hi > crLocked.lo,
    JSON.stringify(crLocked));
  if (crLocked) {
    const mid = (crLocked.lo + crLocked.hi) / 2;
    const solLocked = Geom.solveCoupled(FIVE, D65, [{ index: 3, value: lockedVal }, { index: 0, value: mid }], null);
    ok('5 基色带锁通道：区间中点可解且锁定通道保持不变',
      solLocked && near(solLocked[3], lockedVal, 1e-12) && near(solLocked[0], mid, 1e-12) &&
      Geom.weightResidual(Geom.multiUnit(FIVE), solLocked, Geom.whiteXYZ(D65)) < 1e-6,
      stringifyWeights(solLocked));
    const solOut = Geom.solveCoupled(FIVE, D65, [{ index: 3, value: lockedVal }, { index: 0, value: crLocked.hi + 0.05 }], null);
    ok('5 基色带锁通道：超出区间上界返回 null', solOut === null);
  }

  // parsePrimaries names
  const pn = Geom.parsePrimaries('R 0.708 0.292\n0.170 0.797\n532nm 0.131 0.046');
  ok('parsePrimaries 保留行首名称，无名称为空串',
    pn.primaries.length === 3 && pn.names.length === 3 &&
    pn.names[0] === 'R' && pn.names[1] === '' && pn.names[2] === '532nm',
    JSON.stringify(pn.names));

  // inferPrimaryName
  ok('inferPrimaryName：近 D65 为 W，六色相区分类正确',
    Geom.inferPrimaryName([0.3127, 0.3290], []) === 'W' &&
    Geom.inferPrimaryName([0.64, 0.33], []) === 'R' &&
    Geom.inferPrimaryName([0.42, 0.52], []) === 'Y' &&
    Geom.inferPrimaryName([0.30, 0.60], []) === 'G' &&
    Geom.inferPrimaryName([0.068, 0.351], []) === 'C' &&
    Geom.inferPrimaryName([0.15, 0.06], []) === 'B' &&
    Geom.inferPrimaryName([0.321, 0.154], []) === 'M');
  ok('inferPrimaryName：重名自动追加序号',
    Geom.inferPrimaryName([0.64, 0.33], ['R']) === 'R2' &&
    Geom.inferPrimaryName([0.64, 0.33], ['R', 'R2']) === 'R3');

  // *a URL encode/decode + *p legacy compatibility
  const ws5 = Geom.solveCoupled(FIVE, D65, [{ index: 3, value: 0.2 }], null);
  const encA = Geom.encodeMulti({ primaries: FIVE, white: D65, weights: null, autoWeights: ws5 });
  const decA = Geom.decodeMulti(encA);
  ok('编解码：*a 前缀往返保留 autoWeights 且 weights 为 null',
    encA.includes('*a') && decA && decA.weights === null && decA.pin === null &&
    decA.autoWeights && decA.autoWeights.length === 5 &&
    decA.autoWeights.every((v, i) => near(v, ws5[i], 1e-4)),
    encA);
}

/* ---------- 17. RGBW 驱动模拟：算法、派生色体、物理包络 ---------- */
{
  const baseEntry = {
    slug: 'primaries-srgb-rec709', title: 'sRGB / Rec.709',
    primaries: [[0.64, 0.33], [0.30, 0.60], [0.15, 0.06]], white: D65,
    matrix: SRGB_M
  };
  const baseSpace = Geom.makeSpace(baseEntry, SRGB_M, JMh);
  const mv = (v) => [
    SRGB_M[0][0] * v[0] + SRGB_M[0][1] * v[1] + SRGB_M[0][2] * v[2],
    SRGB_M[1][0] * v[0] + SRGB_M[1][1] * v[1] + SRGB_M[1][2] * v[2],
    SRGB_M[2][0] * v[0] + SRGB_M[2][1] * v[1] + SRGB_M[2][2] * v[2]
  ];
  const rgbw = (mode, beta, refScale) => Geom.makeRgbwSimSpace(
    { baseSpace, mode, beta, refScale }, SRGB_M, JMh);

  ok('RGBW：导出四种驱动算法', Geom.RGBW_MODES.length === 4 &&
    ['poynton', 'additive', 'gain-clip', 'min-add'].every((m) => Geom.RGBW_MODES.indexOf(m) >= 0),
    JSON.stringify(Geom.RGBW_MODES));

  /* poynton：只在 R + G + B > 2 的白角补白，原色 / 间色不改 */
  for (const rgb of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1], [1, 0, 1]]) {
    const d = Geom.driveRgbw('poynton', rgb, 0.5);
    ok('poynton：原色 / 间色 w = 0 且 RGB 原样输出',
      d[3] === 0 && near(d[0], rgb[0], 1e-12) && near(d[1], rgb[1], 1e-12) && near(d[2], rgb[2], 1e-12),
      d.join(', '));
  }
  const dWhite = Geom.driveRgbw('poynton', [1, 1, 1], 0.5);
  ok('poynton：纯白四通道全开', dWhite.every((v) => near(v, 1, 1e-12)), dWhite.join(', '));

  /* 每种算法的纯白亮度都必须等于 WLO */
  for (const mode of Geom.RGBW_MODES) {
    const sp = rgbw(mode, 0.5, 'clo');
    const white = sp.toXYZ([1, 1, 1]);
    ok(`${mode}：纯白 Y = WLO = ${sp.wlo}`,
      near(white[1], sp.wlo, 1e-9) && near(sp.wlo, mode === 'additive' ? 1 : 1.5, 1e-12),
      `Y=${white[1]} wlo=${sp.wlo}`);
    ok(`${mode}：CLO 恒为 1`, near(sp.clo, 1, 1e-12), String(sp.clo));
  }

  /* additive：严格加色，物理 XYZ 与标准 RGB 完全一致 */
  let addWorst = 0;
  for (let i = 0; i < 40; i++) {
    const rgb = [(i * 37 % 97) / 96, (i * 53 % 89) / 88, (i * 71 % 83) / 82];
    const got = rgbw('additive', 0.5, 'clo').toXYZ(rgb);
    const ref = mv(rgb);
    addWorst = Math.max(addWorst, Math.hypot(got[0] - ref[0], got[1] - ref[1], got[2] - ref[2]));
    const d = Geom.driveRgbw('additive', rgb, 0.5);
    ok(`additive：驱动值全在 [0,1]（样本 ${i}）`, d.every((v) => v >= -1e-12 && v <= 1 + 1e-12), d.join(', '));
  }
  ok('additive：物理输出 = 标准 sRGB（< 1e-12）', addWorst < 1e-12, addWorst.toExponential(2));

  /* gain-clip：白到 1.5、红不变、中灰线性放大 */
  const gc = rgbw('gain-clip', 0.5, 'clo');
  const gcRed = gc.toXYZ([1, 0, 0]);
  ok('gain-clip：纯红仍 = 1.0 × R（不超物理上限）',
    near(gcRed[0], SRGB_M[0][0], 1e-12) && near(gcRed[1], SRGB_M[1][0], 1e-12),
    gcRed.map((v) => v.toFixed(6)).join(', '));
  const gcGrey = gc.toXYZ([0.5, 0.5, 0.5]);
  ok('gain-clip：中灰 [0.5]³ 放大到 0.75 × W_D65',
    near(gcGrey[1], 0.75, 1e-12) && near(gcGrey[0] / gcGrey[1], 0.9504559270516716, 1e-9),
    gcGrey.map((v) => v.toFixed(6)).join(', '));

  /* min-add：灰轴被放大成 (1 + β)·t，原色不变 */
  const ma = rgbw('min-add', 0.5, 'clo');
  for (const t of [0.2, 0.5, 0.8]) {
    const g = ma.toXYZ([t, t, t]);
    ok(`min-add：灰轴 ${t} → ${(1.5 * t).toFixed(3)} × W`,
      near(g[1], 1.5 * t, 1e-9), String(g[1]));
  }
  const maRed = ma.toXYZ([1, 0, 0]);
  ok('min-add：纯红与标准 RGB 一致', near(maRed[1], SRGB_M[1][0], 1e-12), String(maRed[1]));

  /* 参考白标尺：WLO 时纯白落在 L* = 100，CLO 时冲到 100 以上 */
  const simOpts = Object.assign({}, opts);
  const labWlo = Geom.pointFor(rgbw('poynton', 0.5, 'wlo'), 'lab', [1, 1, 1], simOpts);
  const labClo = Geom.pointFor(rgbw('poynton', 0.5, 'clo'), 'lab', [1, 1, 1], simOpts);
  ok('rgbw-sim / WLO：纯白 Lab = (0, 100, 0)',
    labWlo && near(labWlo[0], 0, 1e-6) && near(labWlo[1], 100, 1e-6) && near(labWlo[2], 0, 1e-6),
    labWlo && labWlo.map((v) => v.toFixed(6)).join(', '));
  ok('rgbw-sim / CLO：纯白 L* > 100（超白）', labClo && labClo[1] > 100, labClo && labClo[1].toFixed(3));

  /* 曲面封闭性：四种算法 × 六个坐标 */
  for (const mode of Geom.RGBW_MODES) {
    for (const refScale of ['clo', 'wlo']) {
      const sp = rgbw(mode, 0.5, refScale);
      for (const coord of ['xyz', 'xyy', 'lab', 'oklab', 'cam16', 'jmh']) {
        const mesh = Geom.buildSurface(sp, coord, 12, simOpts);
        let finite = true;
        for (let i = 0; i < mesh.pos.length; i++) if (!isFinite(mesh.pos[i])) { finite = false; break; }
        ok(`${mode}/${refScale}/${coord}：曲面封闭且有限`,
          mesh.missing === 0 && finite && mesh.pos.length > 0,
          `missing=${mesh.missing} finite=${finite}`);
      }
    }
  }

  /* 物理包络：驱动输出必须落在四通道全开的 zonotope 里。
     判定用支撑函数：对任意方向 u，u·p ≤ Σ_k max(0, u·g_k) 即在体内。 */
  const env = rgbw('poynton', 0.5, 'clo').envelope;
  ok('包络：四基色 zonotope 是三维体积', env && env.dim === 3 && env.gens.length === 4,
    env && `dim=${env.dim} gens=${env.gens.length}`);
  const dirs = [];
  for (let i = 0; i < 12; i++) {
    const a = i * 0.518, b = i * 0.913;
    dirs.push([Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)]);
  }
  let outside = 0, samples = 0;
  for (const mode of Geom.RGBW_MODES) {
    const sp = rgbw(mode, 0.5, 'clo');
    for (let i = 0; i < 24; i++) {
      const rgb = [(i * 31 % 101) / 100, (i * 47 % 97) / 96, (i * 59 % 89) / 88];
      const p = sp.toXYZ(rgb);
      samples++;
      for (const u of dirs) {
        let support = 0;
        for (const g of env.gens) support += Math.max(0, u[0] * g[0] + u[1] * g[1] + u[2] * g[2]);
        if (u[0] * p[0] + u[1] * p[1] + u[2] * p[2] > support + 1e-9) { outside++; break; }
      }
    }
  }
  ok('包络：所有驱动输出都在 zonotope 内', outside === 0 && samples === 96, `outside=${outside}/${samples}`);

  /* 包络权重 = RGB 各通道满值亮度 + β */
  const envSum = env.gens.reduce((a, g) => a + g[1], 0);
  ok('包络：全开 Y = 1 + β（= WLO）', near(envSum, 1.5, 1e-9), String(envSum));

  /* ---------- 12. 三维光谱轨迹物理有效性判定（locusAvailability） ---------- */
  const la = Geom.locusAvailability;
  ok('sRGB（D65, Y=1）在 Lab / XYZ / xyY 均允许叠加光谱轨迹',
    la(baseSpace, 'lab').valid && la(baseSpace, 'xyz').valid && la(baseSpace, 'xyy').valid);

  const prophoto = Geom.makeSpace({
    slug: 'primaries-prophoto', title: 'ProPhoto RGB',
    primaries: [[0.7347, 0.2653], [0.1596, 0.8404], [0.0366, 0.0001]],
    white: [0.3457, 0.3585],
    matrix: [0.7976749, 0.1351917, 0.0313534, 0.2880402, 0.7118741, 0.0000857, 0.0, 0.0, 0.8252100]
  }, SRGB_M);
  ok('ProPhoto（D50）在 Lab / Luv / CAM16 / JMh 禁用光谱轨迹（non-d65）',
    ['lab', 'luv', 'cam02', 'cam16', 'zcam', 'jmh'].every((c) => {
      const r = la(prophoto, c);
      return !r.valid && r.reason === 'non-d65';
    }));
  ok('ProPhoto（D50）在 XYZ / xyY / u′v′Y 允许光谱轨迹（不依赖参考白）',
    ['xyz', 'xyy', 'uvy'].every((c) => la(prophoto, c).valid));

  const FOUR_PRI = [[0.708, 0.292], [0.170, 0.797], [0.131, 0.046], [0.068, 0.351]];
  const autoD65 = Geom.makeMultiSpace({ primaries: FOUR_PRI, white: D65 }, SRGB_M);
  ok('自定义多基色 auto/D65：Lab / XYZ 均允许', la(autoD65, 'lab').valid && la(autoD65, 'xyz').valid);

  const autoD50 = Geom.makeMultiSpace({ primaries: FOUR_PRI, white: [0.3457, 0.3585] }, SRGB_M);
  ok('自定义多基色 auto/D50：Lab 禁用、XYZ 允许', !la(autoD50, 'lab').valid && la(autoD50, 'xyz').valid);

  const manualY = Geom.makeMultiSpace({
    primaries: FOUR_PRI, white: D65, weights: [0.2, 0.6, 0.1, 50], refWhiteMode: 'custom', whiteY: 1
  }, SRGB_M);
  ok('自定义多基色 manual-Y：全坐标系禁用（manual-y）',
    ['lab', 'xyz', 'xyy'].every((c) => !la(manualY, c).valid && la(manualY, c).reason === 'manual-y'));

  const sumW = Geom.makeMultiSpace({
    primaries: FOUR_PRI, white: D65, weights: [0.2, 0.6, 0.1, 0.5], refWhiteMode: 'sum'
  }, SRGB_M);
  ok('自定义多基色 W=Σ：全坐标系禁用（sum-white）',
    ['lab', 'xyz', 'xyy'].every((c) => !la(sumW, c).valid && la(sumW, c).reason === 'sum-white'));

  const oneD = Geom.makeMultiSpace({
    primaries: [[0.1702, 0.7965]], white: D65, weights: [1], refWhiteMode: 'custom', whiteY: 1
  }, SRGB_M);
  ok('自定义多基色 1D：全坐标系禁用（low-dim）',
    ['lab', 'xyz', 'xyy'].every((c) => !la(oneD, c).valid && la(oneD, c).reason === 'low-dim'));

  ok('RGBW CLO (Y=1)：允许光谱轨迹', la(rgbw('poynton', 0.5, 'clo'), 'lab').valid);
  ok('RGBW WLO (Y=1+β>1)：禁用光谱轨迹（white-scale）',
    !la(rgbw('poynton', 0.5, 'wlo'), 'lab').valid &&
    la(rgbw('poynton', 0.5, 'wlo'), 'lab').reason === 'white-scale' &&
    !la(rgbw('poynton', 0.5, 'wlo'), 'xyz').valid);
  ok('RGBW 加色替代 WLO (Y=1)：允许光谱轨迹', la(rgbw('additive', 0.5, 'wlo'), 'lab').valid);
}

/* ---------- 汇总 ---------- */
console.log(`${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('  ✗ ' + f)); process.exit(1); }
