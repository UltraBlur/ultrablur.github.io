/* 传递函数解析式自检：
   1. 与 data/curves.json 的采样点逐点对照（在码值域比较，见下）；
   2. 每条曲线的 encode / decode 往返；
   3. Log C V3 各 EI 档位系数与 data/logcEI.yaml 一致，且两段在 cut 处 C⁰ 连续；
   4. PQ / HLG / sRGB / BT.1886 与 assets/js/lib/colour-codec.js 数值对齐；
   5. 自定义纯幂与通用分段对数的参数化；
   6. 三种目标语言的发射结果结构合法。
   运行：node tests/transfer-analytic.test.mjs

   关于容差：data/curves.json 的码值只保留 6 位小数，最暗档位（−8 档）的码值灵敏度
   dcode/dlin ≈ 2，因此 5e-7 的舍入已经对应约 3e-4 的相对误差；在码值域比较
   （|encode(0.18·2^stops) − 采样码值|）才是这套数据能支持的公允口径，天然容差 1e-4。 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const TA = require(path.join(root, 'assets/js/lib/transfer-analytic.js'));
const CC = require(path.join(root, 'assets/js/lib/colour-codec.js'));
const curves = JSON.parse(fs.readFileSync(path.join(root, 'data/curves.json'), 'utf8'));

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

/* ---------------- 1. 采样曲线对照 ---------------- */
/* slug → 曲线 id，以及该曲线的相对亮度标尺（PQ 绝对 10000 cd/m²，HLG 用 1000 白） */
const MAP = {
  'tf-bt709': ['bt709-oetf'],
  'tf-bt2020': ['bt2020-oetf'],
  'apple-log': ['apple-log'],
  'arri-logc4': ['arri-logc4'],
  'arri-logc3': ['arri-logc3'],
  'blackmagic-film-gen5': ['blackmagic-film-gen5'],
  'canon-cinema-gamut-log3': ['canon-log3'],
  'canon-cinema-gamut-log2': ['canon-log2'],
  'canon-cinema-gamut-log1': ['canon-log1'],
  'dji-dlog': ['dji-dlog'],
  'flog': ['flog'],
  'flog2': ['flog2'],
  'fujifilm-flog2c': ['fujifilm-flog2c'],
  'nikon-nlog': ['nikon-nlog'],
  'vlog': ['vlog'],
  'log3g10': ['log3g10'],
  'red-logfilm': ['red-logfilm'],
  'sony-slog': ['sony-slog'],
  'sony-slog2': ['sony-slog2'],
  'slog3': ['slog3'],
  'acescc': ['acescc'],
  'acescct': ['acescct'],
  'davinci-intermediate': ['davinci-intermediate'],
  'tlog-egamut': ['tlog-egamut'],
  'tlog-egamut2': ['tlog-egamut'],
  'apple-log2': ['apple-log2'],
  'oppo-log': ['oppo-log'],
  'oppo-log2': ['oppo-log2'],
  'xiaomi-milog': ['xiaomi-milog'],
  'cinity-log': ['cinity-log'],
  'st2084': ['pq'],
  'hlg': ['hlg']
};
const PARAMS = { hlg: { lw: 1000, lb: 0 }, 'cinity-log': { lw: 1 } };
const SCALE = { pq: 10000, hlg: 1000 };

/* Log C V3 采样与 ARRI 附录的线性段常数略有不同。重新生成的曲线保留六位小数。 */
const sampled = new Set(['tf-bt709', 'tf-bt2020', 'apple-log2', 'oppo-log', 'oppo-log2']);
const codeTol = (slug) => sampled.has(slug) ? 5.01e-7 : slug === 'arri-logc3' ? 2e-4 : 1e-4;

for (const [slug, [tfId]] of Object.entries(MAP)) {
  const tf = TA.instantiate(tfId, PARAMS[tfId] || {});
  ok('曲线可实例化：' + slug, !!tf && typeof tf.encode === 'function');
  if (!tf) continue;
  const cv = curves[slug];
  ok('采样数据存在：' + slug, Array.isArray(cv) && cv.length > 100, cv && cv.length);
  if (!Array.isArray(cv)) continue;
  if (sampled.has(slug)) {
    const grey = cv.find(([stop]) => stop === 0);
    ok(slug + ' 含准确零档样本', grey && Math.abs(grey[1] - tf.encode(0.18)) <= codeTol(slug));
  }
  let maxDiff = 0, at = null;
  for (const [stops, code] of cv) {
    const want = (SCALE[tfId] || 1) * 0.18 * Math.pow(2, stops);
    /* 采样曲线在定义域外会被 clamp（CINITY 只覆盖线性 0–1，PQ 上限 10000 cd/m²），
       这些点不参与比较 */
    if (tfId === 'cinity-log' && want > 1) continue;
    if (tfId === 'pq' && want > 10000) continue;
    const enc = tf.encode(want);
    const diff = Math.abs(enc - code);
    if (diff > maxDiff) { maxDiff = diff; at = [stops, code, enc]; }
  }
  ok('采样曲线码值一致：' + slug, maxDiff <= codeTol(slug),
    'maxΔ ' + maxDiff.toExponential(2) + ' @ ' + JSON.stringify(at));
}

/* 独立于采样数据，检查两份规范的线性段、18% 灰和加一档样本。 */
const bt709 = TA.instantiate('bt709-oetf');
const bt2020 = TA.instantiate('bt2020-oetf');
close('BT.709 OETF：18% 灰 = 0.4090', bt709.encode(0.18), 0.409007729, 1e-9);
close('BT.709 OETF：线性段', bt709.encode(0.01), 0.045, 1e-12);
close('BT.2020 OETF：线性段', bt2020.encode(0.01), 0.045, 1e-12);
close('BT.709 OETF：+1 档', bt709.encode(0.36), 0.594959008, 1e-9);
close('BT.709 OETF：0.081 处解码回 0.018', bt709.decode(0.081), 0.018, 5e-4);
close('BT.2020 OETF：18% 灰 = 0.408848', bt2020.encode(0.18), 0.408848109, 1e-9);
close('BT.2020 OETF：0.0812 处解码回 β', bt2020.decode(0.081242858298635), 0.018053968510807, 5e-4);

/* ---------------- 2. 往返 ---------------- */
const RT_TOL = {
  'canon-log3': 5e-5, 'dji-dlog': 5e-5, 'vlog': 5e-5, 'canon-log1': 5e-5,
  'tlog-egamut': 5e-5, 'nikon-nlog': 5e-5, 'acescc': 1e-9, 'hlg': 1e-9
};
for (const tfId of ['apple-log', 'apple-log2', 'arri-logc3', 'arri-logc4', 'blackmagic-film-gen5',
  'canon-log1', 'canon-log2', 'canon-log3', 'dji-dlog', 'flog', 'flog2', 'fujifilm-flog2c',
  'nikon-nlog', 'vlog', 'log3g10', 'red-logfilm', 'sony-slog', 'sony-slog2', 'slog3',
  'oppo-log', 'oppo-log2', 'xiaomi-milog', 'acescc', 'acescct', 'davinci-intermediate',
  'tlog-egamut', 'srgb', 'power', 'bt1886', 'pq', 'cinity-log', 'bt709-oetf', 'bt2020-oetf']) {
  const tf = TA.instantiate(tfId, tfId === 'power' ? { gamma: 2.2, lw: 100 } : {});
  let worst = 0, at = 0;
  for (let i = 1; i <= 200; i++) {
    const x = 0.0025 * i;
    const y = tf.decode(tf.encode(x));
    const rel = Math.abs(y - x) / x;
    if (rel > worst) { worst = rel; at = x; }
  }
  const tol = RT_TOL[tfId] || 1e-9;
  ok('编解码往返：' + tfId, worst <= tol, 'worst ' + worst.toExponential(2) + ' @ ' + at);
}
/* HLG 是三通道曲线：中性灰往返要单独走 RGB 版本 */
{
  const hlg = TA.instantiate('hlg', { lw: 1000, lb: 0 });
  let worst = 0;
  for (let i = 1; i <= 100; i++) {
    const L = 1.8 * i;
    const back = hlg.decodeRGB(hlg.encodeRGB([L, L, L]))[0];
    worst = Math.max(worst, Math.abs(back - L) / L);
  }
  ok('HLG 三通道往返（绝对亮度）', worst < 1e-9, worst);
}

/* ---------------- 3. Log C V3 ---------------- */
{
  const yaml = fs.readFileSync(path.join(root, 'data/logcEI.yaml'), 'utf8');
  const rows = {};
  let cur = null;
  for (const line of yaml.split('\n')) {
    let m = line.match(/^-\s+ei:\s*(\d+)/);
    if (m) { cur = m[1]; rows[cur] = {}; continue; }
    m = line.match(/^\s+(cut|a|b|c|d|e|f|clip):\s*"([^"]+)"/);
    if (m && cur) rows[cur][m[1]] = parseFloat(m[2]);
  }
  ok('logcEI.yaml 档位齐全', Object.keys(rows).length === 11, Object.keys(rows).join(','));
  for (const ei of ['160', '800', '1600']) {
    const tf = TA.instantiate('arri-logc3', { ei: Number(ei), logcEI: rows });
    const p = tf.params;
    ok('LogC3 EI ' + ei + ' 系数取自 yaml',
      Math.abs(p.e - rows[ei].e) < 1e-12 && Math.abs(p.f - rows[ei].f) < 1e-12 && Math.abs(p.cut - rows[ei].cut) < 1e-12);
    close('LogC3 EI ' + ei + ' 的 18% 灰码值 ≈ 0.391', tf.encode(0.18), 0.3910, 5e-4);
    /* C⁰：线性段末端与对数段起点必须接上（同一条规范曲线） */
    const atCutLinear = p.e * p.cut + p.f;
    const atCutLog = p.c * Math.log10(p.a * p.cut + p.b) + p.d;
    ok('LogC3 EI ' + ei + ' 在 cut 处 C⁰ 连续', Math.abs(atCutLinear - atCutLog) < 2e-5,
      abs(atCutLinear - atCutLog));
  }
}
function abs(v) { return Math.abs(v); }

/* ---------------- 4. 与 colour-codec.js 对齐 ---------------- */
{
  const list = CC.buildTransfers([], {});
  const byId = {};
  list.forEach((t) => { byId[t.id] = t; });

  const ours = TA.instantiate('pq');
  for (const v of [0.01, 0.2, 0.5089, 0.75, 0.9, 1.0]) {
    close('PQ 解码与 colour-codec 一致 @' + v, ours.decode(v), byId.pq.decode(v), 1e-9, true);
  }
  for (const L of [0.01, 1, 100, 1000, 4000, 10000]) {
    close('PQ 编码与 colour-codec 一致 @' + L, ours.encode(L), byId.pq.encode(L), 1e-9, true);
  }

  const hlgOurs = TA.instantiate('hlg', { lw: 1000, lb: 0 });
  const hlgCodec = byId.hlg;
  for (const v of [0.05, 0.3, 0.5, 0.75, 0.95]) {
    close('HLG OETF 与 colour-codec 一致 @' + v, hlgOurs.oetf(v), CC.hlgOetf(v), 1e-9, true);
    close('HLG 逆 OETF 与 colour-codec 一致 @' + v, hlgOurs.inverseOetf(v), CC.hlgInvOetf(v), 1e-9, true);
  }
  const grey = [0.4, 0.4, 0.4];
  const ourRGB = hlgOurs.decodeRGB(grey);
  const codecRGB = hlgCodec.decode(grey, { lw: 1000, lb: 0 });
  for (let i = 0; i < 3; i++) close('HLG EOTF 与 colour-codec 一致 [' + i + ']', ourRGB[i], codecRGB[i], 1e-9, true);

  const srgbOurs = TA.instantiate('srgb', { lw: 100 });
  for (const v of [0.02, 0.04, 0.5, 0.9]) {
    close('sRGB 解码与 colour-codec 一致 @' + v, srgbOurs.decode(v), byId.srgb.decode(v, { lw: 100 }), 1e-9, true);
    close('sRGB 编码与 colour-codec 一致 @' + v, srgbOurs.encode(v * 100), byId.srgb.encode(v * 100, { lw: 100 }), 1e-9, true);
  }
  const b1886Ours = TA.instantiate('bt1886', { lw: 100, lb: 0.5 });
  for (const v of [0.1, 0.5, 0.9]) {
    close('BT.1886 解码与 colour-codec 一致 @' + v, b1886Ours.decode(v), byId.bt1886.decode(v, { lw: 100, lb: 0.5 }), 1e-9, true);
    close('BT.1886 编码与 colour-codec 一致 @' + v, b1886Ours.encode(v * 100), byId.bt1886.encode(v * 100, { lw: 100, lb: 0.5 }), 1e-9, true);
  }
}

/* ---------------- 5. 自定义曲线 ---------------- */
{
  const custom = TA.instantiate('power', { gamma: 1.8, lw: 100 });
  close('自定义 γ 1.8 解码', custom.decode(0.5), 100 * Math.pow(0.5, 1.8), 1e-12, true);
  const log = TA.instantiate('custom-log', { cut: 0.01, a: 5.5, b: 0.05, c: 0.25, d: 0.38, e: 5.3, f: 0.09, base: 10 });
  close('通用分段对数线性段', log.encode(0.005), 5.3 * 0.005 + 0.09, 1e-12);
  close('通用分段对数对数段', log.encode(0.18), 0.25 * Math.log10(5.5 * 0.18 + 0.05) + 0.38, 1e-12);
  const gap = log.entry.continuity.call(log.entry, { cut: 0.01, a: 5.5, b: 0.05, c: 0.25, d: 0.38, e: 5.3, f: 0.09, base: 10 });
  ok('通用分段对数给出接缝差', typeof gap.gap === 'number' && isFinite(gap.gap));
  const base2 = TA.instantiate('custom-log', { cut: 0.01, a: 5.5, b: 0.05, c: 0.25, d: 0.38, e: 5.3, f: 0.09, base: 2 });
  close('通用分段对数支持非 10 底', base2.encode(0.18), 0.25 * Math.log(5.5 * 0.18 + 0.05) / Math.log(2) + 0.38, 1e-12);
}

/* ---------------- 6. 代码发射结构 ---------------- */
const IDS = ['linear', 'arri-logc3', 'arri-logc4', 'apple-log', 'apple-log2', 'blackmagic-film-gen5',
  'canon-log1', 'canon-log2', 'canon-log3', 'dji-dlog', 'flog', 'flog2', 'fujifilm-flog2c',
  'nikon-nlog', 'vlog', 'log3g10', 'red-logfilm', 'sony-slog', 'sony-slog2', 'slog3',
  'oppo-log', 'oppo-log2', 'xiaomi-milog', 'acescc', 'acescct', 'davinci-intermediate',
  'tlog-egamut', 'srgb', 'power', 'bt1886', 'pq', 'hlg', 'cinity-log', 'bt709-oetf',
  'bt2020-oetf', 'custom-log'];
for (const id of IDS) {
  const tf = TA.instantiate(id, {});
  ok('发射不报错：' + id, !!tf);
  if (!tf) continue;
  for (const target of ['ctl', 'dctl', 'glsl']) {
    let enc, dec;
    try {
      /* HLG 是三通道曲线：发射的是 OETF / 逆 OETF，由 codegen 组出向量块 */
      dec = tf.arity === 3 ? tf.emitInverseOetf(target, 'x', 9) : tf.emitDecode(target, 'x', 9);
      enc = tf.arity === 3 ? tf.emitOetf(target, 'x', 9) : tf.emitEncode(target, 'x', 9);
    } catch (e) {
      ok('发射：' + id + ' / ' + target, false, e.message);
      continue;
    }
    const src = String(dec) + String(enc);
    ok('发射无 NaN / Infinity / undefined：' + id + ' / ' + target,
      !/NaN|Infinity|undefined/.test(src), src.slice(0, 80));
    let depth = 0, bad = false;
    for (const ch of src) {
      if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (depth < 0) bad = true; }
    }
    ok('括号平衡：' + id + ' / ' + target, !bad && depth === 0, 'depth ' + depth);
    if (target === 'dctl') {
      ok('DCTL 不用裸 pow/log/exp/fmax：' + id, !/(^|[^_])(pow|log|log10|log2|exp|fmax|fmin)\(/.test(src), src.slice(0, 80));
      ok('DCTL 浮点字面量带 f 后缀：' + id, /\d\.\d+f/.test(src) || !/\d\.\d/.test(src));
    }
  }
}

/* 汇总 */
if (fails.length) {
  console.error('\n' + fails.length + ' / ' + (pass + fails.length) + ' 项不通过：');
  fails.forEach((f) => console.error('  - ' + f));
  process.exit(1);
}
console.log('transfer-analytic: ' + pass + ' 项全部通过');
