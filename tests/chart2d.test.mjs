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
ok('data/colourspaces.yaml 解析出 49 个含原色的空间', entries.length === 49, entries.length);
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
  'P3-DCI': [0.3140, 0.3510]
};
const unknownWhite = entries.filter((e) => !WHITES[e.whiteName]);
ok('49 个空间的白点名都有已知 xy', unknownWhite.length === 0,
  unknownWhite.map((e) => e.slug + ':' + e.whiteName).join(', '));

const badSpaces = [];
entries.forEach((entry) => {
  const white = WHITES[entry.whiteName];
  if (!white) return;
  const dom = Chart2D.computeDomain(
    SRGB.primaries.concat([SRGB.white], entry.primaries, [white]), W, H, M, OPTS);
  if (outsidePlot(dom, entry.primaries.concat([white], LOCUS)).length) badSpaces.push(entry.slug);
});
ok('49 个内置色域逐一与 sRGB 配对均无越界', badSpaces.length === 0, badSpaces.join(', '));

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
      setAttribute(k, v) { this.attrs[k] = String(v); },
      appendChild() {}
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

if (!fails.length) {
  console.log(`Chart2D 自适应视口：${pass} 项断言全部通过`);
} else {
  console.log(`Chart2D 自适应视口：${pass} 通过，${fails.length} 失败`);
  for (const f of fails) console.log('  ✗ ' + f);
  process.exit(1);
}
