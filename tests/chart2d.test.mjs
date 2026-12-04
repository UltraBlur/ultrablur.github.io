/* Chart2D 自适应视口与刻度自检：范围、1:1 等比、全量内置色域、极端自定义色域、
   刻度步长与 -0 处理、旧签名兼容。
   运行：node tests/chart2d.test.mjs */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

const Chart2D = require(path.join(root, 'assets/js/chart2d.js'));
const CM = require(path.join(root, 'assets/js/colour-models.js'));

/* colour-locus.js 是浏览器脚本（window.CIE1931_LOCUS = ...），用 vm 取数组 */
const locusSandbox = { window: {} };
vm.runInNewContext(
  readFileSync(path.join(root, 'assets/js/colour-locus.js'), 'utf8'),
  locusSandbox,
  { filename: 'colour-locus.js' }
);
const LOCUS = locusSandbox.window.CIE1931_LOCUS;

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fails.push(name + (extra === undefined ? '' : '  →  ' + extra));
}

const W = 640, H = 560, M = { l: 56, r: 24, t: 24, b: 48 };
const PLOT_W = W - M.l - M.r;
const PLOT_H = H - M.t - M.b;
const OPTS = { locus: LOCUS };

const SRGB = {
  primaries: [[0.6400, 0.3300], [0.3000, 0.6000], [0.1500, 0.0600]],
  white: [0.3127, 0.3290]
};
const P3 = {
  primaries: [[0.6800, 0.3200], [0.2650, 0.6900], [0.1500, 0.0600]],
  white: [0.3127, 0.3290]
};
const BT2020 = {
  primaries: [[0.7080, 0.2920], [0.1700, 0.7970], [0.1310, 0.0460]],
  white: [0.3127, 0.3290]
};

function ptsOf(space) { return space.primaries.concat([space.white]); }
function domainOf(a, b) {
  return Chart2D.computeDomain(ptsOf(a).concat(ptsOf(b)), W, H, M, OPTS);
}
function pixel(dom, p) {
  const s = Chart2D.makeScales(W, H, M, dom);
  return [s.sx(p[0]), s.sy(p[1])];
}
function outsidePlot(dom, points) {
  return points.filter((p) => {
    if (!p || !isFinite(p[0]) || !isFinite(p[1])) return true;
    const [x, y] = pixel(dom, p);
    return !(x >= M.l - 1e-6 && x <= W - M.r + 1e-6 && y >= M.t - 1e-6 && y <= H - M.b + 1e-6);
  });
}

/* ---------- 1. 标准色域：范围、等比、视口稳定 ---------- */

const domSRGBP3 = domainOf(SRGB, P3);
const domSRGB2020 = domainOf(SRGB, BT2020);

ok('sRGB vs P3 与 sRGB vs BT.2020 视口完全一致',
  JSON.stringify(domSRGBP3) === JSON.stringify(domSRGB2020),
  JSON.stringify(domSRGBP3) + ' vs ' + JSON.stringify(domSRGB2020));

ok('视口有限且跨度为正', [domSRGBP3.x0, domSRGBP3.x1, domSRGBP3.y0, domSRGBP3.y1].every(isFinite) &&
  domSRGBP3.x1 > domSRGBP3.x0 && domSRGBP3.y1 > domSRGBP3.y0);

const unitX = (domSRGBP3.x1 - domSRGBP3.x0) / PLOT_W;
const unitY = (domSRGBP3.y1 - domSRGBP3.y0) / PLOT_H;
ok('x/y 同一像素密度（1:1 等比）',
  Math.abs(unitX - unitY) / Math.max(unitX, unitY) < 1e-9,
  unitX + ' vs ' + unitY);

const topLocus = LOCUS.reduce((best, p) => (p[1] > best[1] ? p : best), LOCUS[0]);
ok('测试用光谱轨迹含 y ≈ 0.8341 的顶点', topLocus[1] > 0.83, topLocus[1]);
ok('光谱轨迹（含顶部顶点）全部在绘图区内',
  outsidePlot(domSRGBP3, LOCUS).length === 0,
  outsidePlot(domSRGBP3, LOCUS).slice(0, 3).map((p) => p.join(',')).join(' | '));
ok('sRGB 原色与白点全部在绘图区内',
  outsidePlot(domSRGBP3, ptsOf(SRGB)).length === 0);
ok('P3 与 BT.2020 原色全部在绘图区内',
  outsidePlot(domSRGBP3, P3.primaries.concat(BT2020.primaries)).length === 0);

/* ---------- 2. 全量内置色域回归 ---------- */

const yaml = readFileSync(path.join(root, 'data/colourspaces.yaml'), 'utf8');
/* 按 slug 切条目再取字段：不能用一条跨条目的正则，否则没原色的传递函数条目
   会“借”到下一条的原色，计数碰巧对上但覆盖的不是真实色域。 */
const slugMarks = [...yaml.matchAll(/slug:\s*([^\s]+)/g)];
const entries = [];
for (let i = 0; i < slugMarks.length; i++) {
  const block = yaml.slice(
    slugMarks[i].index,
    i + 1 < slugMarks.length ? slugMarks[i + 1].index : yaml.length
  );
  const prim = block.match(/primaries:\s*\[\[([^\]]+)\],\s*\[([^\]]+)\],\s*\[([^\]]+)\]\]/);
  if (!prim) continue;
  const white = block.match(/whiteName:\s*([^\n]+)/);
  const parse = (text) => text.split(',').map((v) => parseFloat(v));
  entries.push({
    slug: slugMarks[i][1],
    whiteName: white ? white[1].trim() : '',
    primaries: [parse(prim[1]), parse(prim[2]), parse(prim[3])]
  });
}
ok('data/colourspaces.yaml 解析出 54 个含原色的空间', entries.length === 54, entries.length);
ok('条目按 slug 正确切分（无原色的传递函数条目不借下一条原色）',
  entries.some((e) => e.slug === 'adx10') &&
  entries.some((e) => e.slug === 'filmlight-pdlog-adx') &&
  !entries.some((e) => e.slug === 'tf-bt709' || e.slug === 'filmlight-generic-negative'),
  entries.map((e) => e.slug).join(', '));

const WHITES = {
  'D65': [0.3127, 0.3290],
  'D50': [0.3457, 0.3585],
  'D60': [0.32168, 0.33767],
  'ACES D60': [0.32168, 0.33767],
  'P3-DCI': [0.3140, 0.3510],
  'C': [0.31006, 0.31616]
};
const unknownWhite = entries.filter((e) => !WHITES[e.whiteName]);
ok('54 个空间的白点名都有已知 xy', unknownWhite.length === 0,
  unknownWhite.map((e) => e.slug + ':' + e.whiteName).join(', '));

const badSpaces = [];
entries.forEach((entry) => {
  const white = WHITES[entry.whiteName];
  if (!white) return;
  const dom = Chart2D.computeDomain(
    SRGB.primaries.concat([SRGB.white], entry.primaries, [white]), W, H, M, OPTS);
  if (outsidePlot(dom, entry.primaries.concat([white], LOCUS)).length) badSpaces.push(entry.slug);
});
ok('54 个内置色域逐一与 sRGB 配对均无越界', badSpaces.length === 0, badSpaces.join(', '));

function entryOf(slug) {
  const e = entries.filter((x) => x.slug === slug)[0];
  if (!e) return null;
  return { primaries: e.primaries, white: WHITES[e.whiteName] };
}
const log3g10 = entryOf('log3g10');
const redLogFilm = entryOf('red-logfilm');
ok('回归样本 log3g10 / red-logfilm 存在', !!log3g10 && !!redLogFilm);
if (log3g10 && redLogFilm) {
  const domExtreme = Chart2D.computeDomain(
    ptsOf(log3g10).concat(ptsOf(redLogFilm)), W, H, M, OPTS);
  ok('最极端组合 log3g10 vs red-logfilm 无越界',
    outsidePlot(domExtreme, LOCUS.concat(ptsOf(log3g10), ptsOf(redLogFilm))).length === 0);
  ok('log3g10 的 y = 1.494 绿原色与 y = -0.0846 蓝原色都在框内',
    outsidePlot(domExtreme, [[0.1216, 1.4940], [0.0956, -0.0846]]).length === 0);
}

/* ---------- 3. 极端自定义色域 ---------- */

const customPrimaries = [[-2, -2], [2, -1], [0, 2]];
const customWhite = [1.9, 1.9];
const domCustom = Chart2D.computeDomain(
  customPrimaries.concat([customWhite]), W, H, M, OPTS);
ok('自定义 ±2 色域与凸包外白点全部在绘图区内',
  outsidePlot(domCustom, customPrimaries.concat([customWhite], LOCUS)).length === 0);
ok('自定义 ±2 视口完整覆盖 [-2, 2] × [-2, 2]',
  domCustom.x0 < -2 && domCustom.x1 > 2 && domCustom.y0 < -2 && domCustom.y1 > 2,
  JSON.stringify(domCustom));

/* ---------- 4. 刻度步长 ---------- */

ok('niceStep：span 1.09 → 0.1', Chart2D.niceStep(1.09) === 0.1);
ok('niceStep：span 2.0 → 0.2', Chart2D.niceStep(2.0) === 0.2);
ok('niceStep：span 2.6 → 0.25', Chart2D.niceStep(2.6) === 0.25);
ok('niceStep：span 5.0 → 0.5', Chart2D.niceStep(5.0) === 0.5);
ok('niceStep：span 1.99 → 0.2（REDWideGamutRGB）', Chart2D.niceStep(1.99) === 0.2);
ok('niceStep：零/负/非数回退 0.1',
  Chart2D.niceStep(0) === 0.1 && Chart2D.niceStep(-1) === 0.1 && Chart2D.niceStep(NaN) === 0.1);

/* ---------- 5. 网格与刻度（DOM mock） ---------- */

function fakeSvg() {
  return { children: [], appendChild(node) { this.children.push(node); } };
}
globalThis.document = {
  createElementNS(ns, name) {
    return {
      name,
      attrs: {},
      textContent: '',
      children: [],
      setAttribute(k, v) { this.attrs[k] = String(v); },
      appendChild(node) { this.children.push(node); }
    };
  }
};

function gridOf(dom) {
  const svg = fakeSvg();
  Chart2D.addGrid(svg, Chart2D.makeScales(W, H, M, dom), W, H, M, dom);
  const texts = svg.children.filter((n) => n.name === 'text');
  const lines = svg.children.filter((n) => n.name === 'line');
  const numeric = (anchor) => texts
    .filter((t) => t.attrs['text-anchor'] === anchor && t.textContent !== 'x' && t.textContent !== 'y')
    .map((t) => Number(t.textContent))
    .filter((v) => isFinite(v));
  return {
    svg,
    texts,
    lines,
    x: numeric('middle'),
    y: numeric('end'),
    labels: texts.filter((t) => t.textContent !== 'x' && t.textContent !== 'y').map((t) => t.textContent)
  };
}

const gStd = gridOf(domSRGBP3);
ok('addGrid 默认轴名仍为 x / y（旧行为不变）',
  gStd.texts.some((t) => t.textContent === 'x') && gStd.texts.some((t) => t.textContent === 'y'),
  gStd.texts.map((t) => t.textContent).join(' '));
ok('标准视口刻度无 -0', !gStd.labels.some((t) => /^-0(\.0+)?$/.test(t)), gStd.labels.join(' '));
ok('标准视口刻度无 NaN', !gStd.labels.some((t) => /NaN/.test(t)), gStd.labels.join(' '));
ok('标准视口每维刻度数 ≤ 13', gStd.x.length <= 13 && gStd.y.length <= 13,
  gStd.x.length + ' / ' + gStd.y.length);
ok('标准视口刻度严格递增',
  gStd.x.every((v, i) => i === 0 || v > gStd.x[i - 1]) &&
  gStd.y.every((v, i) => i === 0 || v > gStd.y[i - 1]),
  gStd.x.join(' ') + ' | ' + gStd.y.join(' '));
ok('标准视口含 x = 0 与 y = 0 零轴辅助线',
  gStd.lines.filter((l) => l.attrs.stroke === '#d4d4d4').length === 2,
  gStd.lines.filter((l) => l.attrs.stroke === '#d4d4d4').length);
ok('标准视口保留左边与底边外框',
  gStd.lines.filter((l) => l.attrs.stroke === '#bbb').length === 2);

const gQuarter = gridOf({ x0: -1.3, x1: 1.3, y0: -1.3, y1: 1.3 });
ok('0.25 步长刻度保留两位小数且无 -0',
  gQuarter.labels.includes('0.25') && gQuarter.labels.includes('-0.25') &&
  gQuarter.labels.includes('0') && !gQuarter.labels.some((t) => /^-0(\.0+)?$/.test(t)),
  gQuarter.labels.join(' '));

const gCustom = gridOf(domCustom);
ok('自定义 ±2 视口刻度无 -0 / NaN',
  !gCustom.labels.some((t) => /^-0(\.0+)?$/.test(t) || /NaN/.test(t)), gCustom.labels.join(' '));
ok('自定义 ±2 视口每维刻度数 ≤ 13', gCustom.x.length <= 13 && gCustom.y.length <= 13,
  gCustom.x.length + ' / ' + gCustom.y.length);
const stepCustom = Chart2D.niceStep(Math.max(domCustom.x1 - domCustom.x0, domCustom.y1 - domCustom.y0));
const spaced = (list) => list.every((v, i) => i === 0 || Math.abs((v - list[i - 1]) - stepCustom) < 1e-9);
ok('自定义 ±2 视口刻度落在视口内且间距等于 niceStep',
  gCustom.x.every((v) => v >= domCustom.x0 - 1e-9 && v <= domCustom.x1 + 1e-9) &&
  gCustom.y.every((v) => v >= domCustom.y0 - 1e-9 && v <= domCustom.y1 + 1e-9) &&
  spaced(gCustom.x) && spaced(gCustom.y),
  'step ' + stepCustom + ' | ' + gCustom.x.join(' ') + ' | ' + gCustom.y.join(' '));

/* ---------- 6. 旧签名兼容与缺轨迹兜底 ---------- */

const sLegacy = Chart2D.makeScales(W, H, M, 0, 0.8);
ok('旧签名 makeScales 兼容：y 轴映射到同一 [0, 0.8]',
  Math.abs(sLegacy.sy(0) - (H - M.b)) < 1e-9 && Math.abs(sLegacy.sy(0.8) - M.t) < 1e-9);
ok('旧签名 makeScales 兼容：x 轴端点',
  Math.abs(sLegacy.sx(0) - M.l) < 1e-9 && Math.abs(sLegacy.sx(0.8) - (W - M.r)) < 1e-9);

const gLegacy = (() => {
  const svg = fakeSvg();
  Chart2D.addGrid(svg, sLegacy, W, H, M, 0, 0.8, 0.1);
  const texts = svg.children.filter((n) => n.name === 'text');
  return texts.filter((t) => t.attrs['text-anchor'] === 'middle' &&
    t.textContent !== 'x' && t.textContent !== 'y').map((t) => Number(t.textContent));
})();
ok('旧签名 addGrid 仍按 0.1 步长生成 9 条 x 刻度',
  gLegacy.length === 9 && gLegacy[0] === 0 && gLegacy[8] === 0.8, gLegacy.join(' '));

const domNoLocus = Chart2D.computeDomain([], W, H, M, { locus: [] });
ok('光谱轨迹缺失时退化为 [0, 0.74] × [0, 0.84] 包围盒',
  domNoLocus.x0 < 0 && domNoLocus.x1 > 0.74 && domNoLocus.y0 < 0 && domNoLocus.y1 > 0.84,
  JSON.stringify(domNoLocus));

const domEmpty = Chart2D.computeDomain([], W, H, M, OPTS);
const domNaN = Chart2D.computeDomain([[NaN, 0], [0, NaN]], W, H, M, OPTS);
ok('非有限点被忽略（与空点集视口一致）',
  JSON.stringify(domNaN) === JSON.stringify(domEmpty),
  JSON.stringify(domNaN) + ' vs ' + JSON.stringify(domEmpty));
ok('空点集视口仍由光谱轨迹决定',
  JSON.stringify(domEmpty) === JSON.stringify(domSRGBP3));

/* ---------- 7. CIE 1976 u′v′：轴名、自定义轨迹、全量内置色域 ---------- */

const uvOf = (p) => CM.xyToUv(p[0], p[1]);
const LOCUS_UV = LOCUS.map(uvOf);
const UV_OPTS = { locus: LOCUS_UV };

const domUV = Chart2D.computeDomain([], W, H, M, UV_OPTS);
ok('u′v′ 默认视口由投影后的光谱轨迹决定（有限、1:1）',
  [domUV.x0, domUV.x1, domUV.y0, domUV.y1].every(isFinite) &&
  Math.abs((domUV.x1 - domUV.x0) / PLOT_W - (domUV.y1 - domUV.y0) / PLOT_H) < 1e-9,
  JSON.stringify(domUV));
ok('u′v′ 光谱轨迹包围盒与参考值一致（u′ 0.0014–0.6234，v′ 0.0159–0.5868）',
  Math.abs(Math.min(...LOCUS_UV.map((p) => p[0])) - 0.0014) < 1e-4 &&
  Math.abs(Math.max(...LOCUS_UV.map((p) => p[0])) - 0.6234) < 1e-4 &&
  Math.abs(Math.min(...LOCUS_UV.map((p) => p[1])) - 0.0159) < 1e-4 &&
  Math.abs(Math.max(...LOCUS_UV.map((p) => p[1])) - 0.5868) < 1e-4,
  JSON.stringify(LOCUS_UV.reduce((a, p) => [Math.min(a[0], p[0]), Math.max(a[1], p[0]), Math.min(a[2], p[1]), Math.max(a[3], p[1])], [1, 0, 1, 0])));
ok('u′v′ 默认视口与参考值一致（x0 -0.084, x1 0.709, y0 -0.044, y1 0.647）',
  Math.abs(domUV.x0 + 0.0840) < 5e-4 && Math.abs(domUV.x1 - 0.7088) < 5e-4 &&
  Math.abs(domUV.y0 + 0.0441) < 5e-4 && Math.abs(domUV.y1 - 0.6468) < 5e-4,
  JSON.stringify(domUV));

/* 自定义轴名：u′ / v′，旧签名（数字 step）保持不变 */
const gUv = (() => {
  const svg = fakeSvg();
  Chart2D.addGrid(svg, Chart2D.makeScales(W, H, M, domUV), W, H, M, domUV,
    { xLabel: 'u′', yLabel: 'v′' });
  const texts = svg.children.filter((n) => n.name === 'text');
  return { texts, axis: texts.map((t) => t.textContent) };
})();
ok('addGrid 选项对象可改轴名（u′ / v′）',
  gUv.axis.includes('u′') && gUv.axis.includes('v′'), gUv.axis.join(' '));
ok('addGrid 选项对象未传 step 时按 niceStep 生成 0.1 刻度',
  gUv.texts.some((t) => t.textContent === '0.1') && gUv.texts.some((t) => t.textContent === '0.4'),
  gUv.texts.map((t) => t.textContent).join(' '));

const gObjStep = (() => {
  const svg = fakeSvg();
  Chart2D.addGrid(svg, Chart2D.makeScales(W, H, M, domUV), W, H, M, domUV, 0.25);
  return svg.children.filter((n) => n.name === 'text').map((t) => t.textContent);
})();
ok('addGrid 域对象 + 数字 step 的旧签名仍按 0.25 出刻度',
  gObjStep.includes('0.25') && gObjStep.includes('0.5') && !gObjStep.includes('0.1'),
  gObjStep.join(' '));

/* addLocus 可以接收已投影的自定义轨迹 */
const locusSvg = fakeSvg();
const sUvLocus = Chart2D.makeScales(W, H, M, domUV);
Chart2D.addLocus(locusSvg, sUvLocus, LOCUS_UV);
const locusPoly = locusSvg.children.filter((n) => n.name === 'polygon')[0];
ok('addLocus 使用传入的自定义轨迹',
  !!locusPoly && locusPoly.attrs.points.split(' ').length === LOCUS_UV.length,
  locusPoly ? locusPoly.attrs.points.split(' ').length + ' vs ' + LOCUS_UV.length : 'no polygon');
ok('addLocus 自定义轨迹的点位与比例尺一致',
  !!locusPoly && locusPoly.attrs.points.split(' ')[0] ===
    sUvLocus.sx(LOCUS_UV[0][0]) + ',' + sUvLocus.sy(LOCUS_UV[0][1]),
  locusPoly ? locusPoly.attrs.points.split(' ')[0] : '');

/* 全量 49 个内置色域在 u′v′ 下：分母 > 1、投影有限、无越界、1:1 */
const uvDen = (p) => -2 * p[0] + 12 * p[1] + 3;
const badDen = entries.filter((e) => e.primaries.concat([WHITES[e.whiteName] || []])
  .some((p) => !(uvDen(p) > 1)));
ok('49 个内置色域的原色与白点全部在 u′v′ 的 D > 0 半平面内',
  badDen.length === 0, badDen.map((e) => e.slug).join(', '));

const uvBad = [];
entries.forEach((entry) => {
  const white = WHITES[entry.whiteName];
  if (!white) return;
  const aPrime = entry.primaries.concat([white]).map(uvOf);
  const sPrime = SRGB.primaries.concat([SRGB.white]).map(uvOf);
  const dom = Chart2D.computeDomain(sPrime.concat(aPrime), W, H, M, UV_OPTS);
  const unitX = (dom.x1 - dom.x0) / PLOT_W;
  const unitY = (dom.y1 - dom.y0) / PLOT_H;
  const points = aPrime.concat(sPrime, LOCUS_UV);
  const finite = points.every((p) => isFinite(p[0]) && isFinite(p[1]));
  if (!finite || Math.abs(unitX - unitY) / Math.max(unitX, unitY) > 1e-9 ||
    outsidePlot(dom, points).length) uvBad.push(entry.slug);
});
ok('49 个内置色域逐一与 sRGB 在 u′v′ 下配对均无越界且 1:1', uvBad.length === 0, uvBad.join(', '));

/* ---------- 8. 色度 → sRGB 示意着色 ---------- */

function near3(got, want, tol) {
  return !!got && got.length === 3 &&
    got.every((v, i) => Math.abs(v - want[i]) <= (tol === undefined ? 1 : tol));
}
const srgbOf = (c1, c2, mode) => Chart2D.chromaticityToSrgb(c1, c2, mode, CM);
const D65_UV = CM.xyToUv(0.3127, 0.3290);

ok('D65 白点 xy → 纯白 [255, 255, 255]',
  near3(srgbOf(0.3127, 0.3290, 'xy'), [255, 255, 255]),
  JSON.stringify(srgbOf(0.3127, 0.3290, 'xy')));
ok('D65 白点 u′v′ → 纯白 [255, 255, 255]',
  near3(srgbOf(D65_UV[0], D65_UV[1], 'uv'), [255, 255, 255]),
  JSON.stringify(srgbOf(D65_UV[0], D65_UV[1], 'uv')));

const PRIMARIES = {
  R: [[0.6400, 0.3300], [255, 0, 0]],
  G: [[0.3000, 0.6000], [0, 255, 0]],
  B: [[0.1500, 0.0600], [0, 0, 255]]
};
Object.keys(PRIMARIES).forEach((name) => {
  const [xy, want] = PRIMARIES[name];
  const uv = CM.xyToUv(xy[0], xy[1]);
  ok('sRGB ' + name + ' 原色 xy → ' + want.join(','),
    near3(srgbOf(xy[0], xy[1], 'xy'), want), JSON.stringify(srgbOf(xy[0], xy[1], 'xy')));
  ok('sRGB ' + name + ' 原色 u′v′ → ' + want.join(','),
    near3(srgbOf(uv[0], uv[1], 'uv'), want), JSON.stringify(srgbOf(uv[0], uv[1], 'uv')));
});

/* 同一物理色度在两种坐标下必须给出同一个 8-bit 颜色（量化误差 ≤ 1） */
const SAMPLES = [[0.2, 0.2], [0.25, 0.35], [0.32, 0.45], [0.4, 0.5],
  [0.12, 0.09], [0.28, 0.12], [0.5, 0.42], [0.18, 0.55]];
const mismatch = [];
SAMPLES.forEach(([x, y]) => {
  const uv = CM.xyToUv(x, y);
  const a = srgbOf(x, y, 'xy');
  const b = srgbOf(uv[0], uv[1], 'uv');
  if (!near3(a, b, 1)) mismatch.push([x, y, a, b]);
});
ok('xy 与 u′v′ 对同一色度给出相同 RGB（逐通道 ≤ 1）',
  mismatch.length === 0, JSON.stringify(mismatch.slice(0, 2)));

ok('非法/奇异色度返回 null：y = 0、y < 0、NaN、v′ = 0、v′ < 0',
  srgbOf(0.3, 0, 'xy') === null &&
  srgbOf(0.3, -0.1, 'xy') === null &&
  srgbOf(NaN, 0.3, 'xy') === null &&
  srgbOf(0.2, 0, 'uv') === null &&
  srgbOf(0.2, -0.1, 'uv') === null);

/* 包围盒：离屏色块的世界坐标范围 */
const bounds = Chart2D.locusBounds(LOCUS);
const locMinX = Math.min(...LOCUS.map((p) => p[0]));
const locMaxY = Math.max(...LOCUS.map((p) => p[1]));
ok('locusBounds 与轨迹极值一致',
  !!bounds && Math.abs(bounds.minX - locMinX) < 1e-12 && Math.abs(bounds.maxY - locMaxY) < 1e-12,
  JSON.stringify(bounds));
ok('locusBounds 对空集/退化点集返回 null',
  Chart2D.locusBounds([]) === null && Chart2D.locusBounds([[1, 2]]) === null &&
  Chart2D.locusBounds(null) === null);

/* 着色模式的 SVG 结构：defs → clipPath#id → image(clip-path) → 外轮廓 */
const fillSvg = fakeSvg();
Chart2D.addLocus(fillSvg, Chart2D.makeScales(W, H, M, domSRGBP3), LOCUS, {
  href: 'data:image/png;base64,AAA', bounds, clipId: 'cmp-locus-clip', opacity: 0.45
});
const fillNames = fillSvg.children.map((n) => n.name);
ok('着色模式生成 defs / image / 外轮廓三个顶层节点',
  fillNames.length === 3 && fillNames[0] === 'defs' && fillNames[1] === 'image' && fillNames[2] === 'polygon',
  fillNames.join(' → '));
const defsNode = fillSvg.children[0];
const clipNode = defsNode.children && defsNode.children[0];
ok('defs 内是带 id 的 clipPath，内含轨迹多边形',
  !!clipNode && clipNode.name === 'clipPath' && clipNode.attrs.id === 'cmp-locus-clip' &&
  clipNode.children.length === 1 && clipNode.children[0].name === 'polygon' &&
  clipNode.children[0].attrs.points.split(' ').length === LOCUS.length,
  clipNode ? clipNode.name + ' ' + clipNode.attrs.id : 'missing');
const imageNode = fillSvg.children[1];
ok('image 按包围盒定位、沿用裁剪路径与透明度',
  imageNode.attrs.href === 'data:image/png;base64,AAA' &&
  imageNode.attrs['clip-path'] === 'url(#cmp-locus-clip)' &&
  imageNode.attrs['preserveAspectRatio'] === 'none' &&
  Number(imageNode.attrs.width) > 0 && Number(imageNode.attrs.height) > 0 &&
  imageNode.attrs.opacity === '0.45',
  JSON.stringify(imageNode.attrs).slice(0, 160));
ok('外轮廓多边形不填充、用浅灰描边',
  fillSvg.children[2].attrs.fill === 'none' && fillSvg.children[2].attrs.stroke === '#c8c8c8');

/* 旧签名保持灰底多边形（2 参时回落 root.CIE1931_LOCUS，这里临时挂到 globalThis） */
const prevLocus = globalThis.CIE1931_LOCUS;
globalThis.CIE1931_LOCUS = LOCUS;
const plainA = fakeSvg();
Chart2D.addLocus(plainA, Chart2D.makeScales(W, H, M, domSRGBP3));
globalThis.CIE1931_LOCUS = prevLocus;
const plainB = fakeSvg();
Chart2D.addLocus(plainB, Chart2D.makeScales(W, H, M, domSRGBP3), LOCUS);
ok('addLocus 旧签名（2 参 / 3 参）仍是灰底多边形',
  plainA.children.length === 1 && plainA.children[0].name === 'polygon' &&
  plainA.children[0].attrs.fill === '#f2f2f2' &&
  plainB.children.length === 1 && plainB.children[0].attrs.fill === '#f2f2f2');

if (!fails.length) {
  console.log(`Chart2D 自适应视口：${pass} 项断言全部通过`);
} else {
  console.log(`Chart2D 自适应视口：${pass} 通过，${fails.length} 失败`);
  for (const f of fails) console.log('  ✗ ' + f);
  process.exit(1);
}
