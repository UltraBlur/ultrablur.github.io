/* 传递函数比对工具（/tools/transfer/）的静态自检：
   1. OETF 选曲面板只收 Scene Referred；显示传递函数（PQ / HLG / CINITY Log）不得混入；
   2. CINITY Log 的 EOTF 采样曲线单独下发，不依赖 spaces 列表；
   3. DEF_SPACES 的每个 slug 都命中真实、有曲线的场景条目；
   4. 绘图有统一裁剪、EOTF 选曲上限与空选状态；
   5. 术语用「码值 / Code value」，不用「编码值 / Encoded value」。
   运行：node tests/transfer-tool.test.mjs */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fails.push(name + (extra === undefined ? '' : '  →  ' + extra));
}

const yaml = read('data/colourspaces.yaml');
const curves = JSON.parse(read('data/curves.json'));

/* 分组键（scene / display）→ 条目 slug；顺序记录，便于报错时定位 */
const groupOf = {};
{
  let groupKey = null;
  let slug = null;
  for (const line of yaml.split('\n')) {
    let m = line.match(/^-\s+key:\s*([a-z]+)\s*$/);
    if (m) { groupKey = m[1]; slug = null; continue; }
    m = line.match(/^\s+slug:\s*([A-Za-z0-9_-]+)\s*$/);
    if (m) { slug = m[1]; if (groupKey) groupOf[slug] = groupKey; }
  }
}
const sceneSlugs = new Set(Object.keys(groupOf).filter((s) => groupOf[s] === 'scene'));
const displaySlugs = new Set(Object.keys(groupOf).filter((s) => groupOf[s] === 'display'));
ok('数据里有场景参考条目', sceneSlugs.size > 0, String(sceneSlugs.size));
ok('数据里有显示参考条目', displaySlugs.size > 0, String(displaySlugs.size));
for (const s of ['st2084', 'hlg', 'cinity-log']) {
  ok(`显示传递函数归入 display：${s}`, displaySlugs.has(s), groupOf[s] || '未登记');
}

/* ---------- 1. 模板：只遍历 scene，单独下发 cinity 曲线 ---------- */
const tpl = read('layouts/colour/transfer.html');
ok('transfer 模板按 .key 过滤分组', /\{\{\s*if\s+eq\s+\.key\s+"scene"\s*\}\}/.test(tpl),
  '缺少 eq .key "scene" 过滤');
ok('transfer 模板不把 display-tf 分组名带进工具数据', !/display-tf/.test(tpl));
ok('transfer-data 顶层下发 cinityCurve', /"cinityCurve"/.test(tpl) && /cinityCurve/.test(tpl));
const cinityBlock = tpl.slice(tpl.indexOf('cinityCurve'), tpl.indexOf('cinityCurve') + 900);
ok('cinity 曲线不抽稀（无 mod 取偶数点）', !/mod\s+\$i\s+2/.test(cinityBlock), cinityBlock.slice(0, 120));

/* ---------- 2. 脚本：cinity 与 spaces 解耦，分组标签清理 ---------- */
const js = read('assets/js/tool-transfer.js');
ok('tool-transfer.js 从 data.cinityCurve 取曲线', /data\.cinityCurve/.test(js));
ok('tool-transfer.js 不再从 spaces 里搜 cinity-log',
  !/spaces\.forEach\(function \(sp\) \{ if \(sp\.slug === 'cinity-log'\)/.test(js));
ok('OETF 选曲面板不再有「显示传递函数」标签', !/'display-tf'/.test(js));
ok('OETF 选曲面板不再有「显示原色」分组', !/'display-gamut'/.test(js));

/* ---------- 3. DEF_SPACES 每项都命中场景条目且真有曲线 ---------- */
const defSrc = (js.match(/DEF_SPACES\s*=\s*\[([^\]]+)\]/) || ['', ''])[1];
const defs = [...defSrc.matchAll(/'([^']+)'/g)].map((m) => m[1]);
ok('DEF_SPACES 解析出 4 条默认曲线', defs.length === 4, defs.join(','));
ok('DEF_SPACES 用真实 slug slog3（不是 sony-slog3）', defs.includes('slog3') && !defs.includes('sony-slog3'), defs.join(','));
for (const s of defs) {
  ok(`DEF_SPACES 条目属于 Scene Referred：${s}`, sceneSlugs.has(s), groupOf[s] || '未登记');
  ok(`DEF_SPACES 条目有采样曲线：${s}`, Array.isArray(curves[s]) && curves[s].length > 100,
    curves[s] ? curves[s].length : '缺失');
}

/* ---------- 4. 绘图边界、选曲上限、空选状态 ---------- */
ok('SVG 定义统一 clipPath', /clipPath/.test(js) && /clip-path/.test(js));
ok('曲线绘在裁剪组内', /plot\.appendChild|plotGroup\.appendChild/.test(js));
ok('EOTF 模式限制最多 8 条', /selTfs\.length > 8/.test(js));
ok('空选时清空图例并给提示', /No curves selected|未选择曲线/.test(js));
ok('log 模式自动上限按 max(1000, lRef)', /Math\.max\(1000,\s*lRef\)/.test(js));
ok('log 模式对 nitMax 取下界保护', /Math\.max\([^)]*0\.0[12]\)/.test(js) || /nitMax\s*[<>=]+\s*0\.0[12]/.test(js));

/* ---------- 5. 术语 ---------- */
ok('tool-transfer.js 不再出现「编码值」', !/编码值/.test(js));
ok('tool-transfer.js 使用「码值（0–1）」', /码值（0–1）/.test(js));
ok('tool-transfer.js 英文使用 Code value', /Code value \(0–1\)/.test(js));
const singleTpl = read('layouts/colour/single.html');
ok('资料页不再出现「编码值」', !/编码值/.test(singleTpl));
ok('资料页码值轴不将显示窗口写成函数定义域', singleTpl.includes('"xEncoded" (cond $en "Code value" "码值")'));
ok('ROMM RGB 归入 Display 分组', groupOf['primaries-prophoto'] === 'display' && !sceneSlugs.has('primaries-prophoto') && displaySlugs.has('primaries-prophoto'));

/* ---------- 6. inspector：显式注入 cinity-log 曲线 ---------- */
const insp = read('layouts/colour/inspector.html');
ok('inspector 模板显式下发 cinity-log 曲线', /dict\s+"cinity-log"/.test(insp));

/* ---------- 7. colour-codec：CINITY 峰值档位索引 ---------- */
const C = require(path.join(root, 'assets/js/lib/colour-codec.js'));
const pairs = curves['cinity-log'].map(([s, c]) => ({ c, s }));
const cin = C.buildTransfers([], { 'cinity-log': pairs }).find((t) => t.id === 'cinity');
ok('colour-codec 生成 cinity 曲线', !!cin);
if (cin) {
  ok('CINITY 满码值 decode(1.0, lw=100) = 100', Math.abs(cin.decode(1, { lw: 100 }) - 100) < 1e-6,
    cin.decode(1, { lw: 100 }));
  ok('CINITY 参考白 encode(100, lw=100) = 1', Math.abs(cin.encode(100, { lw: 100 }) - 1) < 1e-6,
    cin.encode(100, { lw: 100 }));
  for (const L of [1, 10, 50, 100]) {
    const back = cin.decode(cin.encode(L, { lw: 100 }), { lw: 100 });
    ok(`CINITY 往返 ${L} cd/m²`, Math.abs(back - L) < 1e-6, back);
  }
}

if (fails.length) {
  console.error(`✗ transfer-tool：${fails.length} 条失败`);
  for (const f of fails) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log(`✓ transfer-tool：${pass} 条断言通过`);
