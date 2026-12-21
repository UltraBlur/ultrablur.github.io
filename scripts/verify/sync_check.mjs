#!/usr/bin/env node
/**
 * 同步检查：把「同一事实出现在多个地方」的关联固化成断言。
 *
 * 用法：
 *   node scripts/verify/sync_check.mjs                 # 源码检查（CI 的 npm test 会跑）
 *   node scripts/verify/sync_check.mjs --built public  # 构建产物检查（CI 构建后跑）
 *
 * 设计原则：
 *   - 能由数据算出的数字，页面必须从数据取（例如 SMPTE 的 905/1,234/快照日期）。
 *   - 确实需要写死在文案里的数字，必须在这里加一条断言，否则 CI 不放过。
 *   - 新增「同一事实的第二份拷贝」时，先想想能不能改为模板计算；不能，就来这里登记。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = process.cwd();
const argv = process.argv.slice(2);
const builtIdx = argv.indexOf('--built');
const builtDir = builtIdx >= 0 ? argv[builtIdx + 1] : null;
const builtRoot = builtDir ? path.resolve(root, builtDir) : null;

const errors = [];
let total = 0;
function ok(name) { total++; console.log('  ✓ ' + name); }
function bad(name, detail = '') { total++; errors.push(name + (detail ? ' — ' + detail : '')); console.log('  ✗ ' + name + (detail ? ' — ' + detail : '')); }
function expect(name, cond, detail = '') { if (cond) ok(name); else bad(name, detail); }

const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const readJSON = (p) => JSON.parse(read(p));
const exists = (p) => fs.existsSync(path.join(root, p));
const fm = (p) => (read(p).match(/^\+\+\+\n([\s\S]*?)\n\+\+\+/m) || ['', ''])[1];
function dirs(p) {
  return fs.readdirSync(path.join(root, p), { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(root, p, d.name, 'index.md')))
    .map((d) => d.name);
}
const fmt = (n) => Number(n).toLocaleString('en-US');

// ---------------------------------------------------------------------------
// 1. 数据与页面：色域清单是唯一来源
// ---------------------------------------------------------------------------
console.log('同步检查 · 源码');
const yaml = read('data/colourspaces.yaml');
const dataSlugs = new Set([...yaml.matchAll(/^\s+slug:\s*([A-Za-z0-9_-]+)\s*$/gm)].map((m) => m[1]));
const sceneSlugs = new Set();
{
  let groupKey = null;
  for (const line of yaml.split('\n')) {
    let m = line.match(/^-\s+key:\s*([a-z]+)\s*$/);
    if (m) { groupKey = m[1]; continue; }
    m = line.match(/^\s+slug:\s*([A-Za-z0-9_-]+)\s*$/);
    if (m && groupKey === 'scene') sceneSlugs.add(m[1]);
  }
}
const zh = new Set(dirs('content/colour'));
const en = new Set(dirs('content/en/colour'));
expect('data/colourspaces.yaml 的条目数与中文页一致', dataSlugs.size === zh.size, `${dataSlugs.size} 条 vs ${zh.size} 页`);
expect('data 的 slug 与中文页一一对应', [...dataSlugs].every((s) => zh.has(s)) && [...zh].every((s) => dataSlugs.has(s)),
  `缺页：${[...dataSlugs].filter((s) => !zh.has(s)).join(',') || '无'}；未登记：${[...zh].filter((s) => !dataSlugs.has(s)).join(',') || '无'}`);
expect('中英页面数量一致', zh.size === en.size, `${zh.size} vs ${en.size}`);
const refBad = [];
for (const s of en) {
  const t = fm(`content/en/colour/${s}/index.md`);
  const m = t.match(/^ref\s*=\s*"([^"]+)"/m);
  if (!m || m[1] !== s || !zh.has(s)) refBad.push(s);
}
expect('英文页 ref 指向对应中文页', refBad.length === 0, refBad.slice(0, 10).join(', '));

const anchors = readJSON('data/anchors.json');
const anchorOrphans = Object.keys(anchors).filter((s) => !zh.has(s));
expect('data/anchors.json 没有指向不存在页面的条目', anchorOrphans.length === 0, anchorOrphans.join(', '));

// ---------------------------------------------------------------------------
// 2. 工具页与功能计数
// ---------------------------------------------------------------------------
const toolsZh = new Set(dirs('content/tools'));
const toolsEn = new Set(dirs('content/en/tools'));
expect('中英工具页集合一致', toolsZh.size === toolsEn.size && [...toolsZh].every((s) => toolsEn.has(s)),
  `zh=${[...toolsZh].sort().join(',')} en=${[...toolsEn].sort().join(',')}`);

const toolsIndex = read('layouts/colour/tools-index.html');
const vol = read('layouts/colour/volume.html');
const insp = read('layouts/colour/inspector.html');
const tr = read('layouts/colour/transfer.html');
const coordVals = ['xyz', 'xyy', 'uvy', 'lab', 'luv', 'oklab', 'ipt', 'sucs', 'cam02', 'cam16', 'jmh', 'ictcp', 'ycbcr709', 'ycbcr2020', 'jzazbz', 'zcam'];
const planeVals = ['hsv', 'lch', 'oklch', 'jmh', 'jmhh', 'jzch'];
const axisVals = ['abs', 'log', 'rel', 'stops', 'pq'];
const coordCount = coordVals.filter((v) => new RegExp(`<option value="${v}"`).test(vol)).length;
const planeCount = planeVals.filter((v) => new RegExp(`<option value="${v}"`).test(insp)).length;
const axisCount = axisVals.filter((v) => new RegExp(`<option value="${v}"`).test(tr)).length;
const overlayCount = (vol.match(/id="vol-ov-[a-z]+"/g) || []).length;
const CN = { 1: '一', 2: '两', 3: '三', 4: '四', 5: '五', 6: '六', 7: '七', 8: '八', 9: '九' };
const coordClaim = Number((toolsIndex.match(/(\d+) 种坐标/) || [])[1]);
expect('色体积坐标数 = 实际选项数 = 描述', coordCount === 16 && coordClaim === coordCount, `选项 ${coordCount}，描述 ${coordClaim}`);
expect('色体积叠加层数 = 实际复选框数 = 描述', overlayCount === 3 && toolsIndex.includes(`${CN[overlayCount]}种叠加层`), `复选框 ${overlayCount}`);
expect('取色读数平面数 = 实际选项数 = 描述', planeCount === 6 && toolsIndex.includes(`${CN[planeCount]}种选色平面`), `选项 ${planeCount}`);
expect('传递函数纵轴数 = 实际选项数 = 描述', axisCount === 5 && toolsIndex.includes(`${axisCount} 种纵轴`), `选项 ${axisCount}`);

/* 纯幂函数页的手写数值锚点：由幂次重算，中英文文案不得再写错 10-bit legal 码差。 */
const gamma22Code = Math.pow(0.18, 1 / 2.2);
const gamma24Code = Math.pow(0.18, 1 / 2.4);
const gammaCodeDiff = Math.round((gamma24Code - gamma22Code) * (940 - 64));
const gammaZh = read('content/colour/tf-power/index.md');
const gammaEn = read('content/en/colour/tf-power/index.md');
if (gammaZh.includes('纯幂数值对照') || gammaEn.includes('Pure-power comparison')) {
  expect('纯幂 18% 灰在 10-bit legal 的码差与中英文文案一致',
    gammaCodeDiff === 27 && gammaZh.includes('约 **27 个码值**') && gammaEn.includes('about **27 code values**'),
    `复算 ${gammaCodeDiff}`);
} else {
  console.log('  – 跳过纯幂码差文案：页面已移除该段');
}

/* 变换代码生成器：格式数、页面与模板的一致性、工具数据边界 */
const tgenTpl = read('layouts/colour/transform-gen.html');
const tgenFmt = new Set([...tgenTpl.matchAll(/data-fmt="([a-z]+)"/g)].map((m) => m[1]));
expect('变换代码生成器支持三种格式', tgenFmt.size === 3 && ['ctl', 'dctl', 'fltransform'].every((f) => tgenFmt.has(f)),
  [...tgenFmt].join(','));
for (const p of ['content/tools/transform-gen/index.md', 'content/en/tools/transform-gen/index.md']) {
  const t = read(p);
  expect(`变换代码生成器入口页已下线：${p}`, /^draft\s*=\s*true/m.test(t) && /^layout\s*=\s*"transform-gen"/m.test(t));
}
expect('工具索引不列出未完成的变换代码生成器', !/dict "slug" "transform-gen"/.test(toolsIndex));
expect('工具空间数据不携带来源文件名', !/sourceSpace|flspace/i.test(read('layouts/partials/tool-spaces.html')));
expect('变换代码生成器未接进侧栏', !/\$toolSlugs\s*:=.*"transform-gen"/.test(read('layouts/partials/colour-nav.html')));

/* CMF 预览器：观察者数、显示基材数都从 data/ 算，描述不许写死另一份 */
const cmfSets = readJSON('data/cmf.json').sets.length;
const cmfDisps = readJSON('data/displaySpds.json').displays.length;
const cmfTpl = read('layouts/colour/cmf.html');
const cmfJs = read('assets/js/tool-cmf.js');
expect('CMF 预览器入口页可发布',
  /^draft\s*=\s*false/m.test(read('content/tools/cmf/index.md')) &&
  /^draft\s*=\s*false/m.test(read('content/en/tools/cmf/index.md')) &&
  /^layout\s*=\s*"cmf"/m.test(read('content/tools/cmf/index.md')));
expect('CMF 预览器接进侧栏', /\$toolSlugs\s*:=.*"cmf"/.test(read('layouts/partials/colour-nav.html')));
expect('工具索引列出 CMF 预览器', /dict "slug" "cmf"/.test(toolsIndex));
expect('工具索引的 CMF 观察者数从数据取', /with hugo\.Data\.cmf\s*\}\}\{\{\s*\$cmfSets = len \.sets/.test(toolsIndex));
expect('工具索引的显示基材数从数据取', /with hugo\.Data\.displaySpds\s*\}\}\{\{\s*\$cmfDisps = len \.displays/.test(toolsIndex));
expect('CMF 模板下发数据文件', /hugo\.Data\.cmf/.test(cmfTpl) && /hugo\.Data\.displaySpds/.test(cmfTpl));
const cmfGrid = readJSON('data/cmf.json').meta.grid;
const spdGrid = readJSON('data/displaySpds.json').meta.grid;
expect('CMF 与显示 SPD 的波长网格一致',
  cmfGrid.start === 380 && cmfGrid.end === 780 && cmfGrid.step === 1 && cmfGrid.count === 401 &&
  JSON.stringify(cmfGrid) === JSON.stringify(spdGrid), JSON.stringify(cmfGrid));
/* Apple CMF 是内部数据（本地 assets/js/local/，不入库），公开数据文件里不许出现 */
expect('公开 CMF 数据不含 Apple 观察者', !/apple/i.test(read('data/cmf.json')));
expect('CMF 页面不重复实现积分与矩阵', !/function integrate\(/.test(cmfJs) && !/function inv3\(/.test(cmfJs));

/* 观察者研究数据集：目录是唯一来源，公开/本机两级目录不能串味 */
const cmfCatalog = readJSON('data/cmfDatasets.json');
const cmfCatalogIdx = readJSON('static/cmf/datasets/index.json');
expect('CMF 研究数据集目录与 static 索引同源',
  JSON.stringify(cmfCatalog) === JSON.stringify(cmfCatalogIdx));
expect('CMF 研究数据集目录至少含 CIE 2006 一条',
  cmfCatalog.datasets.some((d) => d.id === 'ciepo06-age-fov'),
  cmfCatalog.datasets.map((d) => d.id).join(','));
{
  const missing = [];
  const countBad = [];
  for (const e of cmfCatalog.datasets) {
    const p = 'static/cmf/datasets/' + e.file.split('/').pop();
    if (!exists(p)) { missing.push(e.id); continue; }
    if (readJSON(p).records.length !== e.count) countBad.push(e.id);
  }
  expect('CMF 研究数据集文件齐全', missing.length === 0, missing.join(','));
  expect('CMF 研究数据集 count 与 records 一致', countBad.length === 0, countBad.join(','));
  expect('公开 CMF 研究数据集不含 Apple 数据',
    !cmfCatalog.datasets.some((e) => /apple/i.test(e.id)) &&
    !/apple/i.test(read('static/cmf/datasets/' + cmfCatalog.datasets[0].file.split('/').pop())));
  /* 没有明确再分发许可的数据集只能留在 assets/js/local/，不得登记进公开目录 */
  const restricted = ['asano-cat10', 'asano-151', 'stiles-burch-1959', 'stiles-burch-1955'];
  expect('受限数据集未登记进公开目录',
    !cmfCatalog.datasets.some((e) => restricted.includes(e.id)),
    cmfCatalog.datasets.map((e) => e.id).join(','));
  expect('受限数据集文件未落在 static/', restricted.every((id) => !exists(`static/cmf/datasets/${id}.json`)));
}
expect('CMF 模板下发研究数据集目录', /cmfDatasets/.test(cmfTpl));
expect('CMF 模板引入数据集索引模块', /cmf-dataset-index\.js/.test(cmfTpl));
expect('CMF 页面用 CmfDatasetIndex 做检索', /CmfDatasetIndex/.test(cmfJs));

const ptr = readJSON('data/pointerGamut.json');
const munsell = readJSON('data/munsellRenotation.json');
expect('Pointer 边界格点数与描述一致', ptr.lch?.length === 576 && toolsIndex.includes('hugo.Data.pointerGamut.lch'), `data ${ptr.lch?.length}`);
expect('Munsell 色片数与描述一致', munsell.count === 2734 && toolsIndex.includes('hugo.Data.munsellRenotation.count'), `data ${munsell.count}`);

/* 白点预设表：色体积面板与色域比对面板各写一份，数值必须一致 */
const whitePresets = (src) => {
  const m = src.match(/WHITE_PRESETS\s*=\s*\{([\s\S]*?)\n\s*\};/);
  if (!m) return null;
  return [...m[1].matchAll(/([a-z0-9]+)\s*:\s*\[([^\]]+)\]/gi)]
    .map((x) => x[1] + '=' + x[2].replace(/\s+/g, '')).sort().join(';');
};
const wpVol = whitePresets(read('assets/js/colour-volume.js'));
const wpCmp = whitePresets(read('assets/js/tool-compare.js'));
expect('白点预设表（色体积 / 色域比对）数值一致', !!wpVol && wpVol === wpCmp, `${wpVol} vs ${wpCmp}`);

/* ---------------------------------------------------------------------------
   取色读数：色域（原色 + 白点）与传递函数解耦。
   - 模板必须用 tool-spaces 的完整清单，不许再维护一份白名单；
   - 资料页矩阵必须可逆，且 M·[1,1,1] 的白点 xy 等于该页 whitePoint；
   - 同一「原色 + 白点」只能出现一次（P3-D65 / P3-DCI 不能合并）。
   --------------------------------------------------------------------------- */
const inspTpl = read('layouts/colour/inspector.html');
expect('取色读数模板从 tool-spaces 取色域清单', inspTpl.includes('partial "tool-spaces.html"'));
expect('取色读数模板不再维护七项色域白名单', !/\$gOrder/.test(inspTpl));
expect('取色读数模板下发采样曲线（与 convert 同法）', /index hugo\.Data\.curves/.test(inspTpl));

/* 取 front matter 里一行数组值：[a, b] 与 [[a, b], ...] 都收 */
const fmJson = (slug, key) => {
  const t = fm(`content/colour/${slug}/index.md`);
  const m = t.match(new RegExp('^' + key + '\\s*=\\s*(\\[[^\\n]*\\])', 'm'));
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (e) { return null; }
};
const whiteOf = (slug) => fmJson(slug, 'whitePoint');
// 用原色和白点独立验证正向矩阵，避免把相机校准结果当作标称原色。
const xy = ([X,Y,Z]) => [X/(X+Y+Z),Y/(X+Y+Z)];
const closeTo = (a,b,tol=1e-9) => a.length === b.length && a.every((n,i) => Math.abs(n-b[i]) < tol);
const refs = readJSON('data/colourReferences.json');
expect('资料页补充文献有双语说明和有效条目',refs.every(r=>r.zh && r.en && /^https:\/\//.test(r.url) && r.pages.every(slug=>dataSlugs.has(slug))));
const modelMath = require(path.join(root, 'assets/js/colour-models.js'));
const sonyIds = readJSON('data/gamutOverlays.json');
const ap0Matrix = fmJson('aces2065-1','matrix');
// 从 Sony 的三个输入变换独立复算，按页面显示精度检查矩阵方向、单位向量和中性轴。
const idtExpected = {
  'sony-slog': [[[.73,.28],[.14,.855],[.1,-.05]]],
  'sony-slog2': [
    [[.66981,.28377],[.02288,1.16908],[.09363,-.05487]],
    [[.66843,.28951],[-.30541,1.54519],[.10896,-.06737]]
  ]
};
for (const [slug, expected] of Object.entries(idtExpected)) {
  const layers = sonyIds[slug] || [];
  expect(slug+' · IDT 的 RGB 单位向量和白点', layers.length === expected.length && layers.every((l,i)=>{
    const m = l.toAP0;
    const pts = modelMath.idtChromaticities(m,ap0Matrix);
    return m.every(row=>Math.abs(row.reduce((a,b)=>a+b)-1)<1e-5) &&
      pts.length===4 && pts.every((p,j)=>closeTo(p,j===3 ? whiteOf('aces2065-1') : expected[i][j],5e-6));
  }));
}
const p3Plus = [[0.74,0.27],[0.22,0.78],[0.09,-0.09]];
for (const s of ['canon-p3-log1','canon-p3-log2','canon-cinema-gamut-log1','canon-cinema-gamut-log2','canon-cinema-gamut-log3','canon-rec2020-log3','sony-slog','sony-slog2','slog3','slog3-cine']) {
  const isPlus = s.startsWith('canon-p3-');
  const w = isPlus ? [0.314,0.351] : [0.3127,0.329];
  const p = fmJson(s,'primaries'), m = fmJson(s,'matrix');
  const entry = yaml.split('slug: '+s+'\n')[1].split('    - title:')[0];
  const catalogue = JSON.parse(entry.match(/primaries: (.+)/)[1]);
  expect(s+' · 目录与资料页一致',JSON.stringify(catalogue)===JSON.stringify(p) && entry.includes('whiteName: '+(isPlus?'P3-DCI':'D65')));
  const white = m.map(r => r.reduce((x,y) => x+y));
  expect(s+' · 标称白点与三原色', closeTo(whiteOf(s),w) && closeTo(xy(white),w) &&
    Math.abs(white[1]-1)<1e-9 && p.every((q,i) => closeTo(q,xy(m.map(row=>row[i]))) && (!isPlus || closeTo(q,p3Plus[i]))));
}
const nik = anchors['nikon-nlog'];
expect('N-Log · 10-bit Full 与立方根', nik.toLin.includes('1023.0') && !nik.toLin.includes('1024.0') &&
  nik.fromLin.includes('1.0 / 3.0') && readJSON('data/curves.json')['nikon-nlog'].every(([s,v]) => {
    const y = 0.18*2**s;
    return Math.abs(v-(y < 0.328 ? 650*Math.cbrt(y+0.0075) : 150*Math.log(y)+619)/1023)<5.01e-7;
  }));
for (const s of ['adx10','adx16']) {
  if (!anchors[s]) continue;
  const fit = x => (x < 0.001301270 ? (x-0.001301270)/0.04911331 : (Math.log(x)+4.645361)/4.1865183)+0.19;
  const d = s==='adx16' ? 16384 : 1024;
  const levels = [0,.18,1].map(x=>fit(x)/2.048);
  expect(s+' · 连续曲线与取整码值', ['e0','e18','e1'].every((k,i)=>anchors[s][k]===levels[i].toFixed(4)) &&
    ['','en/'].every(prefix=>{
      const md = read('content/'+prefix+'colour/'+s+'/index.md');
      return !md.includes('16368') && levels.every(v=>md.includes(String(Math.round(v*d)))) && md.includes(String(d));
    }));
}
expect('Adobe RGB · 规范指数', 563/256===2.19921875 && fm('content/colour/tf-adobe-rgb-gamma/index.md').includes('"gamma563"') &&
  /gamma563:\s*563\s*\/\s*256/.test(read('assets/js/colour.js')) &&
  ['','en/'].every(prefix=>read('content/'+prefix+'colour/tf-adobe-rgb-gamma/index.md').includes('2.19921875')));

/* 色域分组（display-gamut / camera / working / aces）来自 data/colourspaces.yaml */
const spaceGroup = {};
const whiteVariants = new Map();
{
  let cur = null;
  for (const line of yaml.split('\n')) {
    let m = line.match(/^\s+slug:\s*([A-Za-z0-9_-]+)\s*$/);
    if (m) { cur = m[1]; continue; }
    m = line.match(/^\s+group:\s*([A-Za-z0-9_-]+)\s*$/);
    if (m && cur) spaceGroup[cur] = m[1];
    m = line.match(/^\s+- variant:\s*([a-z0-9-]+)$/);
    if (m && cur) whiteVariants.set(m[1], cur);
  }
}
const matrixBad2 = [];
const whiteBad = [];
const gamutKeys = new Map();
const gamutDup = [];
for (const s of zh) {
  const txt = fm(`content/colour/${s}/index.md`);
  const prim = fmJson(s, 'primaries');
  if (!prim) continue;
  if (/^wip\s*=\s*true/m.test(txt)) continue;
  const m = fmJson(s, 'matrix');
  if (!m || m.length !== 3) { matrixBad2.push(`${s}: 缺少可解析矩阵`); continue; }
  const f = m.flat();
  const det = f[0] * (f[4] * f[8] - f[5] * f[7]) - f[1] * (f[3] * f[8] - f[5] * f[6]) + f[2] * (f[3] * f[7] - f[4] * f[6]);
  if (!f.every(Number.isFinite) || Math.abs(det) < 1e-12) { matrixBad2.push(`${s}: 矩阵不可逆`); continue; }
  const X = f[0] + f[1] + f[2], Y = f[3] + f[4] + f[5], Z = f[6] + f[7] + f[8];
  const sum = X + Y + Z;
  const w = whiteOf(s);
  if (!w) { whiteBad.push(`${s}: 缺少 whitePoint`); continue; }
  if (Math.abs(X / sum - w[0]) > 2e-3 || Math.abs(Y / sum - w[1]) > 2e-3) {
    whiteBad.push(`${s}: 矩阵白点 ${(X / sum).toFixed(4)},${(Y / sum).toFixed(4)} ≠ ${w.join(',')}`);
  }
  /* 去重按组进行：显示原色与相机链即使几何相同也各保留一条代表，
     否则相机条目会被合并掉，资料页配对就找不到那条 Log */
  const key = (spaceGroup[s] || '') + '|' + prim.map((q) => q.map((v) => v.toFixed(5)).join(',')).join(';') +
    '|' + w.map((v) => v.toFixed(5)).join(',');
  if (gamutKeys.has(key)) gamutDup.push(`${s} = ${gamutKeys.get(key)}`);
  else gamutKeys.set(key, s);
}
expect('各色域页矩阵可逆', matrixBad2.length === 0, matrixBad2.slice(0, 4).join(' | '));
expect('各色域页矩阵白点 = whitePoint', whiteBad.length === 0, whiteBad.slice(0, 4).join(' | '));
/* 同原色同白点的条目会被工具合并（ACEScg / ACEScc 共用 AP1，Canon Log 1/2/3 共用
   Cinema Gamut），这是有意行为；真正要钉住的是「白点不同就不能合并」 */
const geometryOf = (slug) => {
  const prim = fmJson(slug, 'primaries');
  const w = whiteOf(slug);
  return (spaceGroup[slug] || '') + '|' + prim.map((q) => q.map((v) => v.toFixed(5)).join(',')).join(';') +
    '|' + w.map((v) => v.toFixed(5)).join(',');
};
expect('P3-D65 与 P3-DCI 的去重键不同（同原色、异白点，不能合并）',
  geometryOf('primaries-p3-d65') !== geometryOf('primaries-p3-dci'));
expect('ProPhoto（D50）与 ACEScg（D60）的去重键不同',
  geometryOf('primaries-prophoto') !== geometryOf('acescg'));
expect('Canon Log 1 / 2 / 3 归并到同一条（同原色同白点）',
  geometryOf('canon-cinema-gamut-log1') === geometryOf('canon-cinema-gamut-log2') &&
  geometryOf('canon-cinema-gamut-log2') === geometryOf('canon-cinema-gamut-log3'));
expect('CINITY RGB 两个白点共用一个资料页', whiteVariants.get('cinity-rgb-d60') === 'cinity-rgb-d65' && !dataSlugs.has('cinity-rgb-d60'));
const distinctGamuts = gamutKeys.size + whiteVariants.size;
const displayGamuts = [...gamutKeys.keys()].filter((k) => k.startsWith('display-gamut|')).length
  + [...whiteVariants.values()].filter((base) => spaceGroup[base] === 'display-gamut').length;
console.log(`  – 原色 + 白点去重后 ${distinctGamuts} 个色域（其中显示原色 ${displayGamuts} 个，${gamutDup.length} 条同原色同白点的别名）`);

/* ---------------------------------------------------------------------------
   色适应：data/cat.yaml、页面 front matter 与 JS 内核必须三处一致。
   页面上的矩阵是展示用快照，真正的算术在 assets/js/lib/cat.js；这里把两者钉在一起。
   --------------------------------------------------------------------------- */
const catLib = require(path.join(root, 'assets/js/lib/cat.js'));
const catYaml = read('data/cat.yaml');
const catSlugs = [...catYaml.matchAll(/^-\s+slug:\s*([a-z0-9-]+)\s*$/gm)].map((m) => m[1]);
const catDirs = dirs('content/cat').filter((s) => s !== 'basis');
const catEnDirs = dirs('content/en/cat').filter((s) => s !== 'basis');
expect('data/cat.yaml 条目 = 中文 CAT 页（除 basis）', catSlugs.length === catDirs.length && catSlugs.every((s) => catDirs.includes(s)),
  `${catSlugs.length} 条 vs ${catDirs.length} 页`);
expect('data/cat.yaml 顺序 = 内核 CAT_LIST 顺序', catSlugs.join(',') === catLib.CAT_LIST.join(','),
  `${catSlugs.join(',')} vs ${catLib.CAT_LIST.join(',')}`);
expect('中英 CAT 页数量一致', catDirs.length === catEnDirs.length, `${catDirs.length} vs ${catEnDirs.length}`);
const catRefBad = catEnDirs.filter((s) => {
  const t = fm(`content/en/cat/${s}/index.md`);
  const m = t.match(/^ref\s*=\s*"([^"]+)"/m);
  return !m || m[1] !== s || !catDirs.includes(s);
});
expect('英文 CAT 页 ref 指向对应中文页', catRefBad.length === 0, catRefBad.join(', '));

const tomlMatrix = (text, key) => {
  const m = text.match(new RegExp('^' + key + '\\s*=\\s*(\\[\\[[\\s\\S]*?\\]\\])\\s*$', 'm'));
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (e) { return null; }
};
const matrixBad = [];
const inverseBad = [];
for (const s of catDirs) {
  const text = fm(`content/cat/${s}/index.md`);
  const m = tomlMatrix(text, 'matrix');
  const mi = tomlMatrix(text, 'matrixInv');
  const want = catLib.CATS[s];
  if (!m || !want || m.flat().length !== 9 || m.flat().some((v, i) => Math.abs(v - want[i]) > 1e-12)) {
    matrixBad.push(s);
  }
  const inv = want ? catLib.inv3(want) : null;
  if (!mi || !inv || mi.flat().length !== 9 || mi.flat().some((v, i) => Math.abs(v - inv[i]) > 1e-9)) {
    inverseBad.push(s);
  }
}
expect('各 CAT 页 front matter 的 M 与内核一致', matrixBad.length === 0, matrixBad.join(', '));
expect('各 CAT 页 front matter 的 M⁻¹ 与内核求逆一致', inverseBad.length === 0, inverseBad.join(', '));

// ---------------------------------------------------------------------------
// 3. 色彩模型：data/models.yaml、页面与内核三处一致
// ---------------------------------------------------------------------------
const hasModels = exists('data/models.yaml') && exists('content/models');
if (hasModels) {
const modelYaml = read('data/models.yaml');
const modelSlugs = [...modelYaml.matchAll(/^-\s+slug:\s*([a-z0-9-]+)\s*$/gm)].map((m) => m[1]);
const modelStatus = {};
const modelCoords = {};
{
  let cur = null;
  for (const line of modelYaml.split('\n')) {
    let m = line.match(/^-\s+slug:\s*([a-z0-9-]+)\s*$/);
    if (m) { cur = m[1]; continue; }
    m = line.match(/^\s+status:\s*([a-z]+)\s*$/);
    if (m && cur) modelStatus[cur] = m[1];
    m = line.match(/^\s+volCoord:\s*([a-z0-9-]+)\s*$/);
    if (m && cur) modelCoords[cur] = m[1];
  }
}
var modelDirs = dirs('content/models');
var modelEnDirs = dirs('content/en/models');
const expectModels = 16;
expect('data/models.yaml 条目 = 中文模型页', modelSlugs.length === modelDirs.length && modelSlugs.every((s) => modelDirs.includes(s)),
  `${modelSlugs.length} 条 vs ${modelDirs.length} 页`);
expect(`中文模型页数量 = ${expectModels}`, modelDirs.length === expectModels, String(modelDirs.length));
expect('中英模型页一一对应', modelDirs.length === modelEnDirs.length && modelDirs.every((s) => modelEnDirs.includes(s)),
  `zh=${modelDirs.join(',')} en=${modelEnDirs.join(',')}`);
const modelRefBad = modelEnDirs.filter((s) => {
  const t = fm(`content/en/models/${s}/index.md`);
  const m = t.match(/^ref\s*=\s*"([^"]+)"/m);
  return !m || m[1] !== s || !modelDirs.includes(s);
});
expect('英文模型页 ref 指向对应中文页', modelRefBad.length === 0, modelRefBad.join(', '));

/* status 必须与页面存在与否一致：没写的不能标 done，写完的不能留 planned */
const statusBad = modelSlugs.filter((s) => {
  const has = modelDirs.includes(s) && modelEnDirs.includes(s);
  return modelStatus[s] !== (has ? 'done' : 'planned');
});
expect('模型 status 与页面完成度一致', statusBad.length === 0, statusBad.join(', '));

/* 单模型页挂载的组件必须已在 models-viz.js 中实现 */
const vizJs = read('assets/js/models-viz.js');
const vizKinds = new Set([...vizJs.matchAll(/kind === '([a-z]+)'/g)].map((m) => m[1]));
const vizBad = [];
for (const s of modelSlugs) {
  const m = modelYaml.match(new RegExp('^-\\s+slug:\\s*' + s + '\\s*$[\\s\\S]*?^\\s+viz:\\s*\\[([^\\]]*)\\]', 'm'));
  if (!m) { vizBad.push(`${s}: 缺 viz`); continue; }
  const kinds = m[1].split(',').map((x) => x.trim().replace(/"/g, '')).filter(Boolean);
  kinds.forEach((k) => { if (!vizKinds.has(k)) vizBad.push(`${s}: ${k}`); });
}
expect('各模型页挂载的组件都已实现', vizBad.length === 0, vizBad.join(', '));

/* 工具直达链接：只校验声明的色体积坐标 */
const coordOptions = new Set([...vol.matchAll(/<option value="([a-z0-9]+)"/g)].map((m) => m[1]));
const coordBad = Object.entries(modelCoords).filter(([, coord]) => !coordOptions.has(coord)).map(([slug, coord]) => `${slug}: ${coord}`);
expect('模型声明的色体积坐标均存在', coordBad.length === 0, coordBad.join(', '));

/* 正文里的数字锚点：由内核复算，与页面文案逐个对照 */
const CM = require(path.join(root, 'assets/js/colour-models.js'));
const Aces = require(path.join(root, 'assets/js/lib/aces-jmh.js'));
const srgbM = fmJson('primaries-srgb-rec709', 'matrix').flat();
const srgbW = fmJson('primaries-srgb-rec709', 'whitePoint');
const srgbPrim = fmJson('primaries-srgb-rec709', 'primaries');
const D65 = [srgbW[0] / srgbW[1], 1, (1 - srgbW[0] - srgbW[1]) / srgbW[1]];
const mul3v = (A, v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2],
                         A[3] * v[0] + A[4] * v[1] + A[5] * v[2],
                         A[6] * v[0] + A[7] * v[1] + A[8] * v[2]];
const red = mul3v(srgbM, [1, 0, 0]);
const grey18 = mul3v(srgbM, [0.18, 0.18, 0.18]);
const closeStr = (got, want, tol) => Math.abs(got - want) <= (tol === undefined ? 5e-4 : tol);
const numBad = [];
function claim(label, got, pageSlug, needle, tol) {
  const text = read(`content/models/${pageSlug}/index.md`) + read(`content/en/models/${pageSlug}/index.md`);
  if (!text.includes(needle)) numBad.push(`${label}: 页面缺 ${needle}`);
  if (!closeStr(got, parseFloat(needle), tol)) numBad.push(`${label}: 内核 ${got.toFixed(5)} ≠ 文案 ${needle}`);
}
const labGrey = CM.lab(grey18, D65)[1];
claim('Lab 0.18 灰 L*', labGrey, 'lab', '49.50', 0.005);
claim('Oklab 0.18 灰 L', CM.oklab(grey18)[1], 'oklab', '0.5646', 5e-5);
claim('Luv sRGB 红 u*', CM.luv(red, D65)[0], 'luv', '175.01', 0.005);
claim('IPT sRGB 红 P', CM.ipt(red)[0], 'ipt', '0.6209', 5e-5);
const cam02Red = CM.cam02Forward(red.map((v) => v * 100), D65.map((v) => v * 100),
  { La: 20, Yb: 20, F: 1, c: 0.69, Nc: 1 });
claim('CAM02 红 a′', cam02Red.ap, 'cam02', '42.0278', 5e-5);
const cam16Red = CM.cam16Forward(red.map((v) => v * 100), D65.map((v) => v * 100),
  { La: 20, Yb: 20, F: 1, c: 0.69, Nc: 1, Nc16: 1 });
claim('CAM16 红 a′', cam16Red.ap, 'cam16', '44.3760', 5e-5);
const jzRed = CM.jzazbz(red, 100);
claim('JzAzBz 红 Jz', jzRed[1], 'jzazbz', '0.0990', 5e-5);
claim('JzAzBz 白 Jz', CM.jzazbz(D65, 100)[1], 'jzazbz', '0.1672', 5e-5);
const zc = CM.zcamForward(red.map((v) => v * 100), D65.map((v) => v * 100),
  { La: 20, Yb: 20, F: 1, Fs: 0.69 });
claim('ZCAM 红 Jz', zc.Jz, 'zcam', '51.1973', 5e-5);
const jmhP = Aces.init(srgbPrim, srgbW);
claim('JMh 0.18 灰 J', Aces.xyzToJMh(grey18, jmhP)[0], 'jmh', '44.9386', 5e-5);
expect('模型页正文数值锚点与内核一致', numBad.length === 0, numBad.slice(0, 4).join(' | '));

// ---------------------------------------------------------------------------
} else {
  console.log('  – 跳过色彩模型检查：公开分支无模型板块');
}

// 4. SMPTE：页面统计必须来自 meta.json
// ---------------------------------------------------------------------------
const meta = readJSON('static/smpte/data/meta.json');
const families = readJSON('static/smpte/data/families.json');
const variants = readJSON('static/smpte/data/variants.json');
const pagefind = readJSON('static/smpte/pagefind/pagefind-entry.json');
expect('SMPTE families.json 与 meta.families 一致', families.length === meta.families, `${families.length} vs ${meta.families}`);
expect('SMPTE variants.json 与 meta.versions 一致', variants.length === meta.versions, `${variants.length} vs ${meta.versions}`);
expect('SMPTE Pagefind 页数与 meta.versions 一致', pagefind.languages?.en?.page_count === meta.versions,
  `${pagefind.languages?.en?.page_count} vs ${meta.versions}`);
expect('meta.snapshot_date 是 YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(meta.snapshot_date), meta.snapshot_date);

const smpte = read('layouts/colour/smpte.html');
const smpteJs = read('assets/js/tool-smpte.js');
expect('SMPTE 页面从 meta.json 取数', smpte.includes('os.ReadFile "static/smpte/data/meta.json"'));
expect('SMPTE 页面不再硬编码 905', !/<b>905<\/b>/.test(smpte));
expect('SMPTE 页面不再硬编码 1,234', !/<b>1,234<\/b>/.test(smpte));
expect('SMPTE 页面快照日期来自 meta', smpte.includes('{{ $meta.snapshot_date }}') && !smpteJs.includes('#sm-hero-side'));
expect('工具页 SMPTE 参数从 meta 取数', toolsIndex.includes('$sm.families'));
expect('SMPTE 文案不再使用「全文检索」', !/全文检索/.test(smpte) && !/全文检索/.test(smpteJs));
expect('SMPTE 搜索占位不再说「正文」', !/正文或关键词/.test(smpte));

// ---------------------------------------------------------------------------
// 4b. Fusion 实测表分片：清单、分片与源表必须同步（公开分支无源表/DRT 源码时跳过）
// ---------------------------------------------------------------------------
if (fs.existsSync(path.join(root, 'data/davinci-fusion-single-node.json')) && fs.existsSync(path.join(root, 'assets/js/tool-drt.js'))) {
  const crypto = require('node:crypto');
  const srcPath = path.join(root, 'data/davinci-fusion-single-node.json');
  const shardDir = path.join(root, 'static/data/fusion');
  const manifestPath = path.join(shardDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    bad('Fusion 分片清单存在', '缺少 static/data/fusion/manifest.json；先跑 node scripts/data/gen-fusion-shards.mjs');
  } else {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const srcSha = crypto.createHash('sha256').update(fs.readFileSync(srcPath)).digest('hex');
    expect('Fusion 分片清单与源表同版本', manifest.source_sha256 === srcSha,
      `${String(manifest.source_sha256).slice(0, 12)}… vs ${srcSha.slice(0, 12)}…`);

    const ids = Object.keys(manifest.shards || {});
    expect('Fusion 分片数量与原表表族规模一致', ids.length === 140, String(ids.length));
    const shardPath = (id) => path.join(root, 'static', manifest.shards[id].replace(/^\//, ''));
    const missing = ids.filter((id) => !fs.existsSync(shardPath(id)));
    expect('Fusion 清单里的分片全部产出', missing.length === 0, missing.slice(0, 3).join(', '));

    const stale = fs.existsSync(shardDir)
      ? fs.readdirSync(shardDir, { recursive: true }).map(String)
        .map((n) => n.split(path.sep).join('/'))
        .filter((n) => n.endsWith('.json') && n !== 'manifest.json' &&
          !ids.some((id) => manifest.shards[id] === `/data/fusion/${n}`))
      : [];
    expect('Fusion 目录没有残留分片', stale.length === 0, stale.slice(0, 3).join(', '));

    const drtJs = read('assets/js/tool-drt.js');
    expect('DRT 页面不再请求旧整包', !/data\/davinci-fusion-single-node\.json/.test(drtJs));
    expect('DRT 页面从清单取分片', /id=\s*['"]fusion-manifest['"]/.test(drtJs) ||
      /getElementById\('fusion-manifest'\)/.test(drtJs));
    expect('DRT 模板内联清单', /id=fusion-manifest|id="fusion-manifest"/.test(read('layouts/colour/drt.html')));
    expect('分片映射是独立模块', fs.existsSync(path.join(root, 'assets/js/lib/fusion-shards.js')));
    expect('分片状态机是独立模块', fs.existsSync(path.join(root, 'assets/js/lib/fusion-loader.js')));
    const drtHtml = read('layouts/colour/drt.html');
    expect('DRT 模板加载分片状态机', /js\/lib\/fusion-loader\.js/.test(drtHtml));
    /* 就绪状态必须写在 DOM 上：验收脚本据此判断「图形可用」，不能靠猜表格里有没有数字 */
    expect('DRT 把 Fusion 就绪状态写到 DOM', /data-fusion-state/.test(drtJs));
    /* 未就绪时不许用部分数据算值 */
    expect('DRT 未就绪时不走近似路径', /if \(!D\.fusion \|\| !fusionReady\(c\)\) return NaN;/.test(drtJs));
  }
} else {
  console.log('  – 跳过 Fusion 分片源码检查：公开分支无源表/DRT 源码');
}

// ---------------------------------------------------------------------------
// 5. 构建产物检查
// ---------------------------------------------------------------------------
function walkTextAssets(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'internal') continue; // 内部密文页不在公开一致性范围内
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkTextAssets(p, out);
    else if (/\.(?:html|js|mjs|json|xml|css|txt|map)$/i.test(e.name)) out.push(p);
  }
  return out;
}
const ATTR = /(?:href|src)=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
function resolveBuilt(p) {
  const clean = decodeURIComponent(p.split('#')[0].split('?')[0]);
  if (!clean) return null;
  const rel = clean.replace(/^\//, '');
  const cands = clean.endsWith('/') ? [path.join(builtRoot, rel, 'index.html')] : [
    path.join(builtRoot, rel),
    path.join(builtRoot, rel, 'index.html'),
    path.join(builtRoot, rel + '.html'),
  ];
  return cands.find((x) => fs.existsSync(x)) || null;
}

if (builtDir) {
  console.log('同步检查 · 构建产物');
  const toolsHtml = fs.readFileSync(path.join(builtRoot, 'tools/index.html'), 'utf8');
  const enTools = fs.readFileSync(path.join(builtRoot, 'en/tools/index.html'), 'utf8');
  const specLines = (html) => [...html.matchAll(/<dd class="?c-tool-spec"?>([^<]*)</g)].map((m) => m[1]);
  const specs = specLines(toolsHtml);
  const enSpecs = specLines(enTools);
  let gamutCount = whiteVariants.size;
  for (const s of dataSlugs) {
    if (s === 'st2084' || s === 'hlg') continue;
    const p = `content/colour/${s}/index.md`;
    if (!exists(p)) continue;
    const t = read(p);
    if (!/^primaries\s*=/m.test(t) || /^wip\s*=\s*true/m.test(t)) continue;
    gamutCount++;
  }
  const has = (needle) => specs.some((line) => line.includes(needle));
  // 公开工具：色体积 / 比对 / 传递 / 取色 / CMF / SMPTE；变换代码生成器下线中，DRT 仅本地
  const expectTools = 6 + (exists('content/tools/drt/index.md') ? 1 : 0);
  for (const [lang, html, lines, limit] of [['zh', toolsHtml, specs, 32], ['en', enTools, enSpecs, 100]]) {
    const descs = [...html.matchAll(/class="?c-tools-desc"?>([^<]*)</g)].map((m) => m[1].trim());
    const long = descs.filter((d) => !d || d.length > limit);
    expect(`工具卡片数量及简短说明 · ${lang}`, descs.length === expectTools && !long.length, long.join(' | '));
    expect(`工具参数默认折叠 · ${lang}`, /<details class="?c-tool-specs"?>/.test(html) && lines.length === 6);
  }
  expect('色体积参数与坐标/叠加层一致', has(`${coordCount} 种坐标`) && has(`${CN[overlayCount]}种叠加层`));
  expect('色域比对参数与数据一致', has(`${gamutCount} 个可选条目`), `期望 ${gamutCount}`);
  expect('传递函数参数与纵轴数一致', has(`${axisCount} 种纵轴`));
  expect('取色读数参数与平面数一致', has(`${CN[planeCount]}种选色平面`));
  expect('SMPTE 参数与 meta 一致', has(`${meta.families} 个文档系列的 ${fmt(meta.versions)} 个版本`));
  const cmfDataSets = JSON.parse(fs.readFileSync(path.join(root, 'data/cmf.json'), 'utf8')).sets.length;
  const cmfDataDisps = JSON.parse(fs.readFileSync(path.join(root, 'data/displaySpds.json'), 'utf8')).displays.length;
  expect('CMF 参数与数据一致', has(`${cmfDataSets} 套观察者数据`) && has(`${cmfDataDisps} 种显示器光谱`),
    `期望 ${cmfDataSets} / ${cmfDataDisps}`);

  expect('色体积叠加数据与页面一致', has(`${ptr.lch.length} 个边界格点`) && has(`${fmt(munsell.count)} 个色样`));
  for (const fact of [`${coordCount} coordinate systems`, 'three overlays', 'six selection planes', `${ptr.lch.length} Pointer boundary points`,
      `${fmt(munsell.count)} Munsell samples`, `${gamutCount} entries`, `${axisCount} y-axes`,
      `${cmfSets} observer datasets`, `${cmfDisps} display spectra`, `${meta.families} document families`,
      `${fmt(meta.versions)} versions`]) {
    expect(`英文工具索引 · ${fact}`, enSpecs.some((line) => line.includes(fact)));
  }
  const { trashRetentionDays } = readJSON('data/filmLight.json');
  for (const slug of ['film-light-guide', 'film-light-privacy']) {
    const page = fs.readFileSync(path.join(builtRoot, slug, 'index.html'), 'utf8');
    expect(`回收站保留期 · ${slug}`, page.includes(`${trashRetentionDays} 天`) && page.includes(`${trashRetentionDays} days`));
  }
  const checkedCurves = {
    'tf-bt709': 0.409007729, 'tf-bt2020': 0.408848109,
    'apple-log2': 0.488272459, 'oppo-log': 0.389591387, 'oppo-log2': 0.487888139
  };
  const nearGrey = (v, ref) => Number.isFinite(v) && Math.abs(v - ref) <= 0.00000051;
  for (const prefix of ['', 'en/']) {
    const badLabels = [];
    for (const slug of zh) {
      const name = prefix + 'colour/' + slug + '/index.html';
      const page = fs.readFileSync(path.join(builtRoot, name), 'utf8');
      const sourceList = page.match(/<ol class="?c-src"?>([\s\S]*?)<\/ol>/)?.[1] || '';
      if (!sourceList.includes('<li') || /\.flspace/i.test(page) || refs.some(r=>r.pages.includes(slug) && !sourceList.includes(r.url))) bad('资料页来源 · '+name);
      if (idtExpected[slug]) {
        const chart = JSON.parse((page.match(/id="?colour-data"?>([\s\S]*?)<\/script>/) || ['', '{}'])[1]);
        const count = idtExpected[slug].length;
        expect('IDT 图表 · '+name, chart.idts?.length === count &&
          chart.idts.every((l,i)=>l.label && JSON.stringify(l.toAP0)===JSON.stringify(sonyIds[slug][i].toAP0)) &&
          (page.match(/data-idt-table=/g)||[]).length === count &&
          (page.match(/data-overlay=/g)||[]).length === (count > 1 ? count : 0));
      }
      if (slug.includes('slog3')) {
        expect('独立显示原色 · '+name, !/data-overlay=|data-idt-table=|常规版|VENICE\s*版|(?:standard|VENICE) version/i.test(page));
      }
      if (/MISSING\)|18%!|18%%|10-bit 码值）|Black \/ white point \(10-bit code values\)/.test(page)) badLabels.push(slug);
      if (!Object.hasOwn(checkedCurves, slug)) continue;
      const chart = JSON.parse((page.match(/id="?colour-data"?>([\s\S]*?)<\/script>/) || ['', '{}'])[1]);
      const grey = chart.curve?.find(([x]) => x === 0)?.[1];
      expect(`资料页 18% 灰 · ${name}`, nearGrey(grey, checkedCurves[slug]), String(grey));
      if (slug.startsWith('tf-bt')) {
        for (const stop of [-6, -5, 0, 1]) {
          const sample = chart.curve?.find(([x]) => x === stop)?.[1];
          expect(`图表与算例同步 · ${name} @ ${stop}`, Number.isFinite(sample) && page.includes(`<td>${sample.toFixed(4)}</td>`));
        }
      }
    }
    expect(`曲线标签和端点说明 · /${prefix}colour/`, !badLabels.length, badLabels.join(', '));
  }

  /* 取色读数：按 Display 分组收录原色 */
  const polar = require('../../assets/js/colour-polar.js');
  const models = require('../../assets/js/colour-models.js');
  for (const prefix of ['', 'en/']) {
    const dataOf = (rel, id) => {
      const page = fs.readFileSync(path.join(builtRoot, prefix + rel, 'index.html'), 'utf8');
      const match = page.match(new RegExp('id="?' + id + '"?>([\\s\\S]*?)</script>'));
      return match ? JSON.parse(match[1]) : {};
    };
    const gamut = dataOf('colour/cinity-rgb-d65', 'colour-data');
    const compare = dataOf('tools/compare', 'compare-data').spaces;
    const volume = dataOf('tools/gamut-volume', 'volume-data').spaces;
    const inspector = dataOf('tools/inspector', 'inspect-data').gamuts;
    const options = gamut.whiteOptions || [];
    expect('CINITY 默认 D65，可切换 ACES D60 · /' + prefix, options.length === 2 &&
      options[0].whiteName === 'D65' && options[1].whiteName === 'ACES D60');
    for (const opt of options) {
      const xy = polar.WHITE_POINTS[opt.whiteName];
      const expected = polar.matrixFromPrimaries(gamut.primaries, xy);
      const m = opt.matrix.flat();
      const inv = models.inverse3(m);
      const label = prefix + opt.slug;
      expect('白点与原色重建矩阵 · ' + label, expected && JSON.stringify(xy) === JSON.stringify(opt.white) &&
        expected.every((v, i) => Math.abs(v - m[i]) < 1e-12));
      expect('正逆矩阵相乘为单位阵 · ' + label, inv && m.every((_, i) => {
        const r = Math.floor(i / 3), c = i % 3;
        return Math.abs([0, 1, 2].reduce((sum, k) => sum + m[3*r+k] * inv[3*k+c], 0) - Number(r === c)) < 1e-12;
      }));
      expect('工具与资料页白点同步 · ' + label, [compare, volume, inspector].every((list) => {
        const g = list.find((x) => (x.slug || x.key) === opt.slug);
        return g && JSON.stringify(g.white) === JSON.stringify(xy) && JSON.stringify(g.primaries) === JSON.stringify(gamut.primaries)
          && (list === compare || JSON.stringify(g.matrix) === JSON.stringify(opt.matrix));
      }));
    }
  }
  const inspHtml = fs.readFileSync(path.join(builtRoot, 'tools/inspector/index.html'), 'utf8');
  const inspData = JSON.parse((inspHtml.match(/id=inspect-data>([\s\S]*?)<\/script>/) || ['', '{}'])[1]);
  const builtGamuts = inspData.gamuts || [];
  expect('取色读数与 Display 分组的原色一致',
    builtGamuts.length === displayGamuts && builtGamuts.every((g) => g.group === 'display-gamut'),
    `${builtGamuts.length} vs ${displayGamuts} (${builtGamuts.filter((g) => g.group !== 'display-gamut').map((g) => g.key).join(', ')})`);
  const unknown = builtGamuts.filter((g) => !dataSlugs.has(whiteVariants.get(g.key) || g.key));
  expect('取色读数每个色域都指向已登记的资料页', unknown.length === 0, unknown.map((g) => g.key).join(', '));
  const builtKeyDup = [];
  const seenBuilt = new Set();
  for (const g of builtGamuts) {
    const k = (g.group || '') + '|' +
      (g.primaries || []).map((q) => q.map((v) => v.toFixed(5)).join(',')).join(';') + '|' +
      (g.white || []).map((v) => v.toFixed(5)).join(',');
    if (seenBuilt.has(k)) builtKeyDup.push(g.key);
    seenBuilt.add(k);
  }
  expect('取色读数色域下拉没有重复项', builtKeyDup.length === 0, builtKeyDup.join(', '));
  const inspCurveKeys = Object.keys(inspData.curves || {});
  const curveOrphan = inspCurveKeys.filter((k) => !dataSlugs.has(k));
  expect('取色读数下发的采样曲线都属于已登记空间', curveOrphan.length === 0, curveOrphan.join(', '));
  expect('取色读数下发 CINITY Log 曲线（配 CINITY RGB）',
    Boolean(inspData.curves && inspData.curves['cinity-log'] && inspData.curves['cinity-log'].length));

  /* 传递函数：OETF 面板只收 Scene Referred，CINITY Log 的 EOTF 采样单独下发 */
  for (const p of ['tools/transfer/index.html', 'en/tools/transfer/index.html']) {
    const html = fs.readFileSync(path.join(builtRoot, p), 'utf8');
    const parsed = JSON.parse((html.match(/id=transfer-data>([\s\S]*?)<\/script>/) || ['', '{}'])[1]);
    for (const [slug, ref] of Object.entries(checkedCurves)) {
      const grey = parsed.spaces?.find(s => s.slug === slug)?.curve.find(point => point.x === 0)?.y;
      expect(`比对工具 18% 灰 · ${p} · ${slug}`, nearGrey(grey, ref), String(grey));
    }
    const badSpaces = (parsed.spaces || []).filter((s) => !sceneSlugs.has(s.slug));
    expect(`传递函数 OETF 清单只含场景参考：${p}`,
      Array.isArray(parsed.spaces) && parsed.spaces.length > 0 && badSpaces.length === 0,
      `混入 ${badSpaces.map((s) => s.slug).join(', ') || '合法'}`);
    expect(`传递函数 CINITY Log 曲线已独立下发：${p}`,
      Array.isArray(parsed.cinityCurve) && parsed.cinityCurve.length > 100,
      parsed.cinityCurve ? parsed.cinityCurve.length : '缺失');
  }

  const smpteHtml = fs.readFileSync(path.join(builtRoot, 'tools/smpte/index.html'), 'utf8');
  expect('SMPTE 页面统计与 meta 一致',
    smpteHtml.includes(`<b>${meta.families}</b>`) &&
    smpteHtml.includes(`<b>${fmt(meta.versions)}</b>`) &&
    smpteHtml.includes(`<b>${meta.snapshot_date}</b>`));
  expect('SMPTE 页面无「全文检索」', !/全文检索/.test(smpteHtml));

  const builtPagefind = JSON.parse(fs.readFileSync(path.join(builtRoot, 'smpte/pagefind/pagefind-entry.json'), 'utf8'));
  expect('构建产物里的 Pagefind 页数与 meta 一致', builtPagefind.languages?.en?.page_count === meta.versions);

  /* 色彩模型：总览页四个组件都挂上，单模型页中英都生成（公开分支无模型时跳过） */
  const modelsIndexPath = path.join(builtRoot, 'models/index.html');
  if (fs.existsSync(modelsIndexPath)) {
    const modelsIndexHtml = fs.readFileSync(modelsIndexPath, 'utf8');
    const mounted = new Set([...modelsIndexHtml.matchAll(/data-models-viz=(?:"?)([a-z]+)/g)].map((m) => m[1]));
    expect('总览页挂载四个交互组件',
      ['gradient', 'munsell', 'hdr', 'cam'].every((k) => mounted.has(k)), [...mounted].join(','));
    expect('总览页注入 sRGB 数据与 Munsell 资源地址',
      modelsIndexHtml.includes('"srgb"') && modelsIndexHtml.includes('"munsellUrl"'));
    expect('总览页不再内联 Munsell 点集', !/"munsell"\s*:\s*\{\s*"points"/.test(modelsIndexHtml));

    /* P1-A：Munsell 点集是唯一的指纹资源，中英与索引/详情共用同一个 URL */
    const munsellPoints = JSON.parse(fs.readFileSync(path.join(root, 'data/munsellRenotation.json'), 'utf8')).points;
    const modelPages = [modelsIndexPath, ...(modelDirs || []).map((s) => path.join(builtRoot, 'models', s, 'index.html')),
      ...(modelEnDirs || []).map((s) => path.join(builtRoot, 'en/models', s, 'index.html'))]
      .filter((f) => fs.existsSync(f));
    const urls = new Set();
    const inlinePoints = [];
    for (const f of modelPages) {
      const html = fs.readFileSync(f, 'utf8');
      const json = (html.match(/id=models-viz-data>([\s\S]*?)<\/script>/) || [])[1] || '{}';
      let data;
      try { data = JSON.parse(json); } catch { data = {}; }
      if (data.munsellUrl) urls.add(data.munsellUrl);
      if (data.munsell) inlinePoints.push(path.relative(builtRoot, f));
    }
    expect('模型页内联 Munsell 点集为零', inlinePoints.length === 0, inlinePoints.slice(0, 3).join(', '));
    expect('中英全部模型页共用唯一的 Munsell URL', urls.size === 1 && modelPages.length > 0,
      `${urls.size} 个 URL / ${modelPages.length} 个页面`);
    if (urls.size === 1) {
      const url = [...urls][0];
      const assetPath = path.join(builtRoot, url.replace(/^\//, ''));
      expect('Munsell 资源已产出（静态站 200）', fs.existsSync(assetPath), url);
      if (fs.existsSync(assetPath)) {
        const payload = JSON.parse(fs.readFileSync(assetPath, 'utf8'));
        expect('Munsell 资源逐点等于源表',
          JSON.stringify(payload.points) === JSON.stringify(munsellPoints),
          `${payload.points ? payload.points.length : 'missing'} vs ${munsellPoints.length}`);
        expect('Munsell 资源文件名带指纹', /\.[0-9a-f]{16,}\.json$/.test(url), url);
      }
    }
    for (const s of (modelDirs || [])) {
      expect(`模型页已生成：${s}`, fs.existsSync(path.join(builtRoot, 'models', s, 'index.html')));
    }
    for (const s of (modelEnDirs || [])) {
      expect(`英文模型页已生成：${s}`, fs.existsSync(path.join(builtRoot, 'en/models', s, 'index.html')));
    }
  } else {
    console.log('  – 跳过构建产物模型页检查：公开分支无模型板块');
  }
  for (const s of zh) expect(`中文页已生成：${s}`, fs.existsSync(path.join(builtRoot, 'colour', s, 'index.html')));
  for (const s of en) expect(`英文页已生成：${s}`, fs.existsSync(path.join(builtRoot, 'en/colour', s, 'index.html')));

  /* 观察者研究数据集：公开产物只许出现白名单内的数据集 */
  const builtDs = path.join(builtRoot, 'cmf/datasets');
  expect('构建产物含研究数据集索引', fs.existsSync(path.join(builtDs, 'index.json')));
  if (fs.existsSync(path.join(builtDs, 'index.json'))) {
    const builtCatalog = JSON.parse(fs.readFileSync(path.join(builtDs, 'index.json'), 'utf8'));
    expect('构建产物的研究数据集清单与源码一致',
      JSON.stringify(builtCatalog) === JSON.stringify(cmfCatalog));
    for (const e of builtCatalog.datasets) {
      const f = path.join(builtDs, e.file.split('/').pop());
      expect(`构建产物含数据集 ${e.id}`, fs.existsSync(f));
    }
    const restricted = ['asano-cat10', 'asano-151', 'stiles-burch-1959', 'stiles-burch-1955'];
    const leaked = restricted.filter((id) => fs.existsSync(path.join(builtDs, `${id}.json`)));
    expect('公开产物不包含受限数据集文件', leaked.length === 0, leaked.join(','));
  }
  for (const rel of ['tools/cmf/index.html', 'en/tools/cmf/index.html']) {
    const f = path.join(builtRoot, rel);
    expect(`CMF 页面已生成：${rel}`, fs.existsSync(f));
    if (fs.existsSync(f)) {
      const t = fs.readFileSync(f, 'utf8');
      expect(`CMF 页面含标准/数据集切换：${rel}`, /data-cmf-src/.test(t));
      expect(`CMF 页面不泄漏受限数据集：${rel}`, !/stiles-burch|asano-151/.test(t));
    }
  }

  /* Fusion 分片：DRT 页内联清单，清单里的每个分片都要能从站点根取到 */
  for (const rel of ['tools/drt/index.html', 'en/tools/drt/index.html']) {
    const f = path.join(builtRoot, rel);
    if (!fs.existsSync(f)) continue;
    const html = fs.readFileSync(f, 'utf8');
    const m = html.match(/id=fusion-manifest>([\s\S]*?)<\/script>/);
    expect(`DRT 页内联 Fusion 清单：${rel}`, Boolean(m));
    if (!m) continue;
    let fm;
    try { fm = JSON.parse(m[1]); } catch { fm = null; }
    expect(`DRT 页的 Fusion 清单可解析：${rel}`, Boolean(fm && fm.shards));
    if (!fm || !fm.shards) continue;
    const urls = Object.values(fm.shards);
    const gone = urls.filter((u) => !fs.existsSync(path.join(builtRoot, u.replace(/^\//, ''))));
    expect(`DRT 页引用的 Fusion 分片全部可取：${rel}`, gone.length === 0, gone.slice(0, 3).join(', '));
    expect(`DRT 页不再加载旧整包：${rel}`, !/davinci-fusion-single-node\.json/.test(html));
  }

  for (const prefix of ['', 'en/']) {
    const page = fs.readFileSync(path.join(builtRoot, prefix, 'cat/cat16/index.html'), 'utf8');
    const intro = page.match(/<p class=["']?c-intro["']?>([\s\S]*?)<\/p>/)?.[1] || '';
    const target = new RegExp(`<a [^>]*href=["']?/${prefix}cat/basis/(?=["'\\s>])`);
    expect('CAT16 简介链接到 /' + prefix + 'cat/basis/', target.test(intro));
  }
  const rawLinks = [];
  const sourceLeaks = [];
  const broken = [];
  const anchorBad = [];
  let internalWords = 0;
  for (const f of walkTextAssets(builtRoot, [])) {
    const t = fs.readFileSync(f, 'utf8');
    if (/\.flspace\b|\bsourceSpace\b|FilmLight (?:中的 )?CINITY (?:预设|preset)/i.test(t)) sourceLeaks.push(path.relative(builtRoot, f));
    if (!f.endsWith('.html')) continue;
    if (/\[[^\]\r\n<>]{1,100}\]\\?\(\/[^\s<)]+\\?\)/.test(t)) rawLinks.push(path.relative(builtRoot, f));
    if (/内部版|\/internal\/|色彩模型|ACES 1\.3/.test(t)) internalWords++;
    for (const m of t.matchAll(ATTR)) {
      const u = m[1] ?? m[2] ?? m[3];
      if (!u || /^(https?:|mailto:|javascript:|data:|tel:)/.test(u)) continue;
      if (!u.startsWith('/') && !u.startsWith('.')) continue;
      const target = resolveBuilt(u);
      if (!target) { broken.push(`${path.relative(root, f)} -> ${u}`); continue; }
      const hash = u.split('#')[1];
      if (hash) {
        const tt = fs.readFileSync(target, 'utf8');
        if (!tt.includes(`id="${hash}"`) && !tt.includes(`id=${hash}`) && !tt.includes(`name="${hash}"`)) anchorBad.push(`${u}`);
      }
    }
  }
  expect('页面无未渲染的 Markdown 内链', !rawLinks.length, rawLinks.slice(0, 5).join(', '));
  expect('页面、脚本及数据文件不含预设来源文件名', !sourceLeaks.length, sourceLeaks.slice(0, 5).join(', '));
  expect('构建产物无坏内链', broken.length === 0, broken.slice(0, 5).join(' | '));
  expect('构建产物无坏锚点', anchorBad.length === 0, anchorBad.slice(0, 5).join(' | '));
  const localHasInternal = exists('content/research') || exists('content/tools/drt/index.md');
  if (localHasInternal) console.log('  – 跳过「公开产物无内部字样」：当前工作区含内部页，需在 main 构建上检查');
  else expect('公开产物无内部/未发布板块字样', internalWords === 0, `${internalWords} 个文件命中`);
}

if (errors.length) {
  console.error(`\n同步检查失败：${errors.length}/${total} 项不通过`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
console.log(`\n同步检查通过（${total} 项）`);
