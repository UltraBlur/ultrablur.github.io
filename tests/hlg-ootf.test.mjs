/* BT.2100 HLG 的系统伽马、黑位抬升与内核对齐：
   1. γ(L_w) 与中性轴 EOTF 对照 BT.2100-3 表 5 的参考值（含 BT.2408 的 203 nit 锚点）；
   2. 表 5 HLG 参考 EOTF 的 β 偏移：端点恒等（码值 0 → L_B、码值 1 → L_W）与 β ≤ 0.5 的工具限幅；
   3. L_B = 0 时与改动前的公式逐位相同，保证既有曲线不被移动；
   4. 三通道向量版的往返闭合（L_B = 0 与 L_B > 0 两档）；
   5. 资料页 / 传递函数工具 / 码值换算内核共用同一份实现，不许再写第二份。
   运行：node tests/hlg-ootf.test.mjs */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

const H = require(path.join(root, 'assets/js/lib/hlg-ootf.js'));
const C = require(path.join(root, 'assets/js/lib/colour-codec.js'));

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fails.push(name + (extra === undefined ? '' : '  →  ' + extra));
}
function close(name, got, want, tol, rel) {
  const scale = rel ? Math.max(Math.abs(want), 1e-12) : 1;
  ok(name, isFinite(got) && Math.abs(got - want) <= tol * scale,
    'got ' + got + ', want ' + want + ' (tol ' + tol + (rel ? ' rel' : '') + ')');
}

/* ---------- 1. 表 5 的参考数值 ---------- */
/* 交接文档 2.2 节的复算表；这里独立写一遍数值，防止实现与文档一起漂移 */
const LW_FAMILY = [100, 400, 1000, 2000, 4000];
const GAMMA_TABLE = { 100: 0.845907, 400: 1.032865, 1000: 1.200000, 2000: 1.326433, 4000: 1.481185 };
for (const lw of LW_FAMILY) {
  close(`γ(L_w = ${lw})`, H.gamma(lw), GAMMA_TABLE[lw], 1e-5);
}
/* 表 5 注 5f 的两段在 400 / 2000 处连续 */
close('γ 在 L_w = 400 处两段连续', H.gamma(400), 1.2 + 0.42 * Math.log10(400 / 1000), 1e-12);
close('γ 在 L_w = 2000 处两段连续', H.gamma(2000), 1.2 + 0.42 * Math.log10(2000 / 1000), 1e-12);
ok('γ 随 L_w 单调递增', LW_FAMILY.every((lw, i) => i === 0 || H.gamma(lw) > H.gamma(LW_FAMILY[i - 1])));
ok('L_w < 1 被钳到 1', H.gamma(0) === H.gamma(1) && H.gamma(-5) === H.gamma(1), H.gamma(0));

/* 中性轴 EOTF：码值 0.5 / 0.75 / 1.0 三档（L_B = 0） */
const EOTF_TABLE = {
  100: { half: 12.2212, p75: 32.5138, full: 100 },
  400: { half: 30.7193, p75: 101.4582, full: 400 },
  1000: { half: 50.6970, p75: 203.1521, full: 1000 },
  2000: { half: 74.0575, p75: 343.4971, full: 2000 },
  4000: { half: 100.8307, p75: 559.3574, full: 4000 }
};
for (const lw of LW_FAMILY) {
  const row = EOTF_TABLE[lw];
  close(`EOTF ${lw} cd/m² @0.5`, H.eotf(0.5, lw, 0), row.half, 1e-4, true);
  close(`EOTF ${lw} cd/m² @0.75`, H.eotf(0.75, lw, 0), row.p75, 1e-4, true);
  close(`EOTF ${lw} cd/m² @1.0`, H.eotf(1, lw, 0), row.full, 1e-4, true);
  close(`EOTF ${lw} cd/m² @0`, H.eotf(0, lw, 0), 0, 1e-12);
}
/* BT.2408：75% HLG 信号约为 203 cd/m² HDR 参考白 */
close('75% 信号 ≈ 203.15 cd/m²（BT.2408 参考白）', H.eotf(0.75, 1000, 0), 203.1521, 1e-4, true);
for (const [signal, scene] of [[0, 0], [0.5, 1 / 12], [0.75, 0.26496256], [1, 1]]) {
  close(`中性信号 ${signal} 对应场景亮度 Y_S`, H.invOetf(signal), scene, 5e-8);
  close(`中性信号 ${signal} 通过 OOTF 得到显示亮度`, H.eotf(signal, 1000, 0),
    1000 * Math.pow(scene, 1.2), 5e-5);
}
/* 相对位置：0.5 码值在 1000 cd/m² 上占 5.07%，换成 100 cd/m² 占 12.22% */
close('相对位置 @0.5（L_w = 1000）', H.eotf(0.5, 1000, 0) / 1000 * 100, 5.0697, 1e-3);
close('相对位置 @0.5（L_w = 100）', H.eotf(0.5, 100, 0) / 100 * 100, 12.2212, 1e-3);
ok('同一码值在低峰值白上占更高的相对位置',
  H.eotf(0.5, 100, 0) / 100 > H.eotf(0.5, 1000, 0) / 1000);

/* ---------- 2. 表 5 HLG 参考 EOTF：黑位抬升 ---------- */
close('β(1000, 0.05)', H.beta(1000, 0.05), 0.027955, 1e-5);
ok('L_B = 0 时 β = 0', H.beta(1000, 0) === 0 && H.beta(1000, -1) === 0 && H.beta(1000, NaN) === 0);
close('EOTF @0.5（L_B = 0.05）', H.eotf(0.5, 1000, 0.05), 54.2552, 1e-4, true);
const offset = H.beta(1000, 0.05);
for (const signal of [0, 0.5, 0.75, 1]) {
  close(`信号 ${signal} 的黑位偏移为 β(1 − E′)`,
    H.lift(signal, offset) - signal, offset * (1 - signal), 1e-15);
}

/* 端点恒等：码值 0 → L_B，码值 1 → L_W，对每一档都成立。
   注意码值 1 只能闭合到 2.4e-8：表 5 的 a / b / c 只给到 8 位小数，
   逆 OETF(1) 是 1 + 2.4366e-8 而不是精确的 1，这是常数舍入不是实现误差。 */
for (const lw of LW_FAMILY) {
  for (const lb of [0.005, 0.05, 0.5, 2]) {
    close(`端点恒等 F(0) = L_B（L_w = ${lw}, L_B = ${lb}）`, H.eotf(0, lw, lb), lb, 1e-9, true);
    close(`端点恒等 F(1) = L_W（L_w = ${lw}, L_B = ${lb}）`, H.eotf(1, lw, lb), lw, 1e-7, true);
  }
}
close('逆 OETF(1) 的舍入偏差（表 5 常数只有 8 位小数）', H.invOetf(1) - 1, 2.4366e-8, 1e-4, true);
/* β 的限幅：β ≤ 0.5 ⟺ L_B/L_W ≤ (1/12)^γ，超过就停在 β = 0.5，
   此时 F(0) 等于上界本身，而不是用户输入的 L_B */
for (const lw of LW_FAMILY) {
  const cap = H.lbMax(lw);
  close(`β 与黑位上界一致（L_w = ${lw}）`, H.beta(lw, cap), 0.5, 1e-9);
  close(`F(0) 被限幅到上界（L_w = ${lw}）`, H.eotf(0, lw, cap * 10), cap, 1e-9, true);
  ok(`黑位上界低于峰值白（L_w = ${lw}）`, cap < lw);
}
close('黑位上界 = L_W·(1/12)^γ（L_w = 1000）', H.lbMax(1000), 1000 * Math.pow(1 / 12, 1.2), 1e-12, true);

/* ---------- 3. L_B = 0 与改动前的公式逐位相同 ---------- */
/* 改动前 assets/js/colour.js 与 tool-transfer.js 里各有一份实现；这里按原式重写一遍 */
function legacyEotf(v, lw) {
  const a = 0.17883277, b = 0.28466892, c = 0.55991073;
  const e = v <= 0.5 ? (v * v) / 3 : (Math.exp((v - c) / a) + b) / 12;
  const lwv = Math.max(lw, 1);
  const g = (lwv >= 400 && lwv <= 2000)
    ? 1.2 + 0.42 * Math.log10(lwv / 1000)
    : 1.2 * Math.pow(1.111, Math.log(lwv / 1000) / Math.LN2);
  return lw * Math.pow(Math.max(e, 0), g);
}
let worstLegacy = 0;
for (const lw of [1, 10, 100, 399, 400, 1000, 2000, 2001, 4000, 10000]) {
  for (let k = 0; k <= 40; k++) {
    const v = k / 40;
    const want = legacyEotf(v, lw);
    const got = H.eotf(v, lw, 0);
    worstLegacy = Math.max(worstLegacy, Math.abs(got - want) / Math.max(want, 1e-9));
  }
}
ok('L_B = 0 时与改动前逐位一致（相对误差 ≤ 1e-12）', worstLegacy <= 1e-12, worstLegacy);

/* ---------- 4. OETF / 逆 OETF 与三通道往返 ---------- */
let worstOetf = 0;
for (let k = 1; k < 200; k++) {
  const v = k / 200;
  worstOetf = Math.max(worstOetf, Math.abs(H.oetf(H.invOetf(v)) - v));
  const E = k / 200;
  worstOetf = Math.max(worstOetf, Math.abs(H.invOetf(H.oetf(E)) - E));
}
ok('OETF 与逆 OETF 互为反函数', worstOetf < 1e-9, worstOetf);
close('逆 OETF 在分段点两侧连续', H.invOetf(0.5), 1 / 12, 1e-12);
close('OETF(1/12) = 0.5', H.oetf(1 / 12), 0.5, 1e-9);

const hlgTf = C.buildTransfers([], {}).find((t) => t.id === 'hlg');
ok('colour-codec 里仍有 hlg 条目', !!hlgTf);
for (const [lw, lb] of [[1000, 0], [1000, 0.05], [100, 5], [4000, 0.5]]) {
  for (const rgb of [[0.1, 0.2, 0.3], [0.5, 0.5, 0.5], [0.9, 0.1, 0.05], [0.01, 0.02, 0.03]]) {
    const lin = hlgTf.decode(rgb, { lw, lb });
    const back = hlgTf.encode(lin, { lw, lb });
    const maxd = Math.max(...back.map((v, i) => Math.abs(v - rgb[i])));
    ok(`HLG 向量往返（L_w = ${lw}, L_B = ${lb}, rgb = ${rgb.join(',')}）`, maxd < 1e-9, maxd);
    /* codec 的向量版就是内核的向量版，不允许出现第二份数学 */
    const direct = H.decode(rgb, lw, lb);
    ok(`codec 解码与内核一致（L_w = ${lw}, L_B = ${lb}）`,
      lin.every((v, i) => Math.abs(v - direct[i]) <= 1e-12 * Math.max(Math.abs(v), 1e-9)),
      lin.join(',') + ' vs ' + direct.join(','));
  }
}
/* 中性灰：三通道相等时向量版必须退化为标量公式 */
close('HLG 中性灰退化为标量公式（L_B = 0）',
  hlgTf.decode([0.5, 0.5, 0.5], { lw: 1000, lb: 0 })[0], H.eotf(0.5, 1000, 0), 1e-12, true);
/* 黑位：码值 0 解码得到 L_B（三通道相等） */
close('码值 0 解码得到 L_B',
  hlgTf.decode([0, 0, 0], { lw: 1000, lb: 0.05 })[0], 0.05, 1e-9, true);
ok('colour-codec 的 need 声明了 lb', !!(hlgTf.need && hlgTf.need.lb) && hlgTf.need.bt2020 === true);

/* ---------- 5. 环境光项（默认参考环境光 5 cd/m² 时因子恰为 1） ---------- */
close('L_amb = 5 不改变 γ', H.gamma(1000, 5), H.gamma(1000), 0);
close('L_amb = 10 的因子 = 0.98^log2(2)', H.gamma(1000, 10), 1.2 * 0.98, 1e-12);
ok('L_amb 越高 γ 越低', H.gamma(1000, 20) < H.gamma(1000, 5));

/* ---------- 6. 三处调用方共用一份实现（防漂移） ---------- */
const colourJs = read('assets/js/colour.js');
const transferJs = read('assets/js/tool-transfer.js');
const codecJs = read('assets/js/lib/colour-codec.js');
for (const [name, src] of [['colour.js', colourJs], ['tool-transfer.js', transferJs], ['colour-codec.js', codecJs]]) {
  ok(`${name} 不再内置 HLG 常数 a`, !src.includes('0.17883277'));
  ok(`${name} 不再内置 HLG 常数 b`, !src.includes('0.28466892'));
  ok(`${name} 不再内置 HLG 常数 c`, !src.includes('0.55991073'));
}
ok('colour.js 走内核的标量 EOTF', /OOTF\.eotf\(/.test(colourJs) && /window\.HlgOotf/.test(colourJs));
ok('tool-transfer.js 走内核的标量 EOTF', /OOTF\.eotf\(/.test(transferJs) && /window\.HlgOotf/.test(transferJs));
ok('colour-codec.js 从 hlg-ootf.js 取公式', /require\('\.\/hlg-ootf\.js'\)/.test(codecJs) && /root\.HlgOotf/.test(codecJs));

/* 页面里脚本的加载顺序：内核必须先于使用方 */
const before = (file, first, second) => {
  const src = read(file);
  const a = src.indexOf(first), b = src.indexOf(second);
  return a >= 0 && b >= 0 && a < b;
};
ok('single.html 先加载 hlg-ootf.js 再加载 colour.js',
  before('layouts/colour/single.html', 'js/lib/hlg-ootf.js', 'js/colour.js'));
ok('transfer.html 先加载 hlg-ootf.js 再加载 tool-transfer.js',
  before('layouts/colour/transfer.html', 'js/lib/hlg-ootf.js', 'js/tool-transfer.js'));
ok('inspector.html 先加载 hlg-ootf.js 再加载 colour-codec.js',
  before('layouts/colour/inspector.html', 'js/lib/hlg-ootf.js', 'js/lib/colour-codec.js'));
ok('convert.html 先加载 hlg-ootf.js 再加载 colour-codec.js',
  before('layouts/colour/convert.html', 'js/lib/hlg-ootf.js', 'js/lib/colour-codec.js'));

/* ---------- 7. 默认参考态与控件挂钩 ---------- */
ok('hlg-ootf 的参考峰值白是 1000 cd/m²', H.REF_PEAK === 1000);
ok('tool-transfer.js 的 HLG 默认峰值白直接取 REF_PEAK',
  /t\.id === 'hlg' \? OOTF\.REF_PEAK : 100/.test(transferJs));
ok('tool-transfer.js 的 HLG 需要 lw 与 lb',
  /\{ id: 'hlg'[^\n]*need: \{ lw: true, lb: true \}/.test(transferJs));
const figure = read('layouts/partials/colour-figure.html');
ok('资料页模板有系统伽马读数位', /class="c-eotf-hlg-g"/.test(figure));
ok('资料页模板有黑位 β 读数位', /class="c-eotf-hlg-b"/.test(figure));
ok('资料页模板有多峰值对比开关', /class="c-eotf-family"/.test(figure));
ok('多峰值对比控件挂在 $hasHlg 上', /\$hasHlg/.test(figure) && /\{\{ if \$hasHlg \}\}/.test(figure));
ok('colour.js 读取了多峰值对比开关', /querySelector\('\.c-eotf-family'\)/.test(colourJs));
ok('colour.js 的五档峰值白与 TFS 默认值一致',
  /var HLG_FAMILY = \[100, 400, 1000, 2000, 4000\]/.test(colourJs));
const hlgFm = read('content/colour/hlg/index.md');
ok('/colour/hlg/ 默认峰值白 = 1000', /^eotfLwDefault\s*=\s*1000$/m.test(hlgFm));
ok('/colour/hlg/ 仍默认 HLG', /^eotfDefault\s*=\s*"hlg"$/m.test(hlgFm));
ok('英文 HLG 页用 ref 复用中文 front matter（不另存一份默认值）',
  /^ref\s*=\s*"hlg"$/m.test(read('content/en/colour/hlg/index.md')) &&
  !/eotfLwDefault/.test(read('content/en/colour/hlg/index.md')));
for (const prefix of ['content', 'content/en']) {
  const source = read(`${prefix}/colour/hlg/index.md`);
  ok(`${prefix} HLG 页引用 BT.2408-8 的 HDR 参考白来源`, source.includes('R-REP-BT.2408-8-2024-PDF-E.pdf'));
  ok(`${prefix} HLG 页按黑位为零说明多峰值对比`, /L_B = 0/.test(source));
}
ok('β 工具提示指向表 5 的 HLG 参考 EOTF 栏', /c-eotf-hlg-b" title="{{ \$t.hlgReferenceEotf }}"/.test(figure));

if (fails.length) {
  console.error(`✗ hlg-ootf：${fails.length} 条失败`);
  for (const f of fails) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log(`✓ hlg-ootf：${pass} 条断言通过`);
