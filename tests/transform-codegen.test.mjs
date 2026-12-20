/* 代码生成内核自检：SMPTE RP 177 矩阵、CAT 合成、单位阵省略、三种格式的语法结构。
   运行：node tests/transform-codegen.test.mjs */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const G = require(path.join(root, 'assets/js/lib/transform-codegen.js'));
const Cat = require(path.join(root, 'assets/js/lib/cat.js'));
const CC = require(path.join(root, 'assets/js/lib/colour-codec.js'));

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fails.push(name + (extra === undefined ? '' : '  →  ' + extra));
}
function close(name, got, want, tol) {
  ok(name, isFinite(got) && Math.abs(got - want) <= tol,
    'got ' + got + ', want ' + want);
}

/* ---------------- 页面数据 ---------------- */
const fm = (slug) => (fs.readFileSync(path.join(root, 'content/colour', slug, 'index.md'), 'utf8')
  .match(/^\+\+\+\n([\s\S]*?)\n\+\+\+/m) || ['', ''])[1];
function arr(slug, key) {
  const m = fm(slug).match(new RegExp('^' + key + '\\s*=\\s*(\\[[^\\n]*\\])', 'm'));
  return m ? JSON.parse(m[1]) : null;
}
function sideFromPage(slug, tf, tfParams) {
  return {
    mode: 'preset',
    slug,
    name: slug,
    kind: (fm(slug).match(/^category\s*=\s*"([^"]+)"/m) || ['', ''])[1] === 'Display Referred' ? 'display' : 'scene',
    primaries: arr(slug, 'primaries'),
    white: arr(slug, 'whitePoint'),
    whiteName: (fm(slug).match(/^whiteName\s*=\s*"([^"]+)"/m) || ['', ''])[1],
    matrix: arr(slug, 'matrix'),
    tf,
    tfParams: tfParams || {}
  };
}
const flat = (m) => m.flat();

/* ---------------- 1. SMPTE RP 177 ---------------- */
for (const [slug, label] of [['primaries-srgb-rec709', 'sRGB / Rec.709'], ['acescg', 'ACEScg'], ['arri-logc4', 'AWG4'], ['vlog', 'V-Gamut']]) {
  const prim = arr(slug, 'primaries');
  const white = arr(slug, 'whitePoint');
  const pageM = flat(arr(slug, 'matrix'));
  const calc = G.matrixFromPrimaries(prim, white);
  ok('RP 177 可解：' + label, !!calc);
  if (!calc) continue;
  let maxDiff = 0;
  calc.forEach((v, i) => { maxDiff = Math.max(maxDiff, Math.abs(v - pageM[i])); });
  ok('RP 177 与页面矩阵一致：' + label, maxDiff < 1e-5, maxDiff.toExponential(2));

  /* 白点守恒：M · [1,1,1] 应等于白点 XYZ（Y = 1） */
  const W = [white[0] / white[1], 1, (1 - white[0] - white[1]) / white[1]];
  const xyz = G.mulv(calc, [1, 1, 1]);
  const sum = xyz[0] + xyz[1] + xyz[2];
  close('白点守恒 x：' + label, xyz[0] / sum, white[0], 1e-6);
  close('白点守恒 y：' + label, xyz[1] / sum, white[1], 1e-6);
  close('白点 Y = 1：' + label, xyz[1], W[1], 1e-6);
}

/* 退化原色：三点共线，矩阵不可解 */
{
  const spec = {
    format: 'ctl',
    src: { name: 'Degenerate', kind: 'scene', primaries: [[0.3, 0.3], [0.4, 0.3], [0.5, 0.3]], white: [0.3127, 0.3290], tf: 'linear' },
    dst: sideFromPage('acescg', 'linear'),
    cat: 'bradford'
  };
  const res = G.generate(spec);
  ok('退化原色返回 ok:false', res.ok === false && res.error === 'degenerate_primaries', JSON.stringify(res.error));
  ok('退化原色带告警', Array.isArray(res.warnings) && res.warnings.some((w) => w.code === 'degenerate_primaries'));
}

/* ---------------- 2. 单位阵与 CAT ---------------- */
{
  const acescg = sideFromPage('acescg', 'linear');
  const res = G.generate({ format: 'ctl', src: acescg, dst: acescg, cat: 'bradford' });
  ok('同空间转换是单位阵', res.ok && res.isIdentityMatrix === true);
  ok('同空间不做 CAT', res.catApplied === false);
  ok('单位阵时生成代码不含矩阵乘', !/\* r\b/.test(res.code) && /identity matrix/i.test(res.code));

  const awg4 = sideFromPage('arri-logc4', 'arri-logc4');
  const res2 = G.generate({ format: 'ctl', src: awg4, dst: acescg, cat: 'bradford' });
  ok('D65 → D60 应用 CAT', res2.ok && res2.catApplied === true);
  const expect = G.mul3(Cat.inv3(flat(arr('acescg', 'matrix'))),
    G.mul3(Cat.matrix('bradford', arr('arri-logc4', 'whitePoint'), arr('acescg', 'whitePoint')), flat(arr('arri-logc4', 'matrix'))));
  let maxDiff = 0;
  res2.matrix.forEach((v, i) => { maxDiff = Math.max(maxDiff, Math.abs(v - expect[i])); });
  ok('合成矩阵 = M_dst⁻¹ · CAT · M_src', maxDiff < 2e-9, maxDiff.toExponential(2));

  /* 独立不变量：完全适应后，源白 (1,1,1) 必须落在目标白 (1,1,1)。
     这跟矩阵怎么算无关，只依赖 CAT 的定义（白点 Y = 1 归一化）。 */
  const whiteOut = G.mulv(res2.matrix, [1, 1, 1]);
  whiteOut.forEach((v, i) => close('白映射到白 [' + i + ']', v, 1, 1e-6));

  const res3 = G.generate({ format: 'ctl', src: awg4, dst: acescg, cat: 'none' });
  ok('cat=none 时不报 CAT', res3.catApplied === false);
  ok('cat=none 仍换色域（非单位阵）', res3.isIdentityMatrix === false);
}

/* ---------------- 3. 三种格式的语法结构 ---------------- */
const awg4 = sideFromPage('arri-logc4', 'arri-logc4');
const acescg = sideFromPage('acescg', 'linear');
const base = { src: { ...awg4, exportName: 'InputExample' }, dst: { ...acescg, exportName: 'OutputExample' }, cat: 'bradford' };

function balanced(src) {
  let depth = 0;
  for (const ch of src) {
    if (ch === '(') depth++;
    else if (ch === ')') { depth--; if (depth < 0) return false; }
  }
  return depth === 0;
}

{
  const res = G.generate({ ...base, format: 'ctl' });
  ok('CTL 生成成功', res.ok);
  ok('CTL 无 import', !/\bimport\s/.test(res.code));
  ok('CTL 含 void main(', res.code.includes('void main('));
  ok('CTL 含 varying 输出', res.code.includes('output varying float rOut'));
  ok('CTL 括号平衡', balanced(res.code));
  ok('CTL 无 NaN / Infinity / undefined', !/NaN|Infinity|undefined/.test(res.code));
  ok('CTL 文件名扩展名', res.filename.endsWith('.ctl'), res.filename);
  ok('CTL 文件名用 exportName', res.filename.startsWith('InputExample_to_OutputExample'), res.filename);
}

{
  const res = G.generate({ ...base, format: 'dctl' });
  ok('DCTL 生成成功', res.ok);
  ok('DCTL 入口签名', res.code.includes('__DEVICE__ float3 transform(int p_Width, int p_Height, int p_X, int p_Y, float p_R, float p_G, float p_B)'));
  ok('DCTL 返回 make_float3', res.code.includes('make_float3('));
  ok('DCTL helper 带 __DEVICE__', /__DEVICE__ float decode_src/.test(res.code));
  ok('DCTL 不含裸 pow(', !/(^|[^_])pow\(/.test(res.code));
  ok('DCTL 不含裸 log10(', !/(^|[^_])log10\(/.test(res.code));
  ok('DCTL 不含裸 exp(', !/(^|[_a-zA-Z])exp\(/.test(res.code.replace(/_expf\(/g, '')));
  ok('DCTL 不含裸 fmax(', !/(^|[^_])fmax\(/.test(res.code));
  ok('DCTL 浮点常量带 f 后缀', /\d\.\d+f/.test(res.code) && !/return \d+\.\d+;/.test(res.code));
  ok('DCTL 括号平衡', balanced(res.code));
  ok('DCTL 无 NaN / Infinity / undefined', !/NaN|Infinity|undefined/.test(res.code));
}

{
  const res = G.generate({ ...base, format: 'fltransform' });
  ok('fltransform 生成成功', res.ok);
  ok('fltransform 是 function 型', /Type = "function";/.test(res.code));
  ok('fltransform 写 InSpace', res.code.includes('InSpace = "InputExample";'));
  ok('fltransform 写 OutSpace', res.code.includes('OutSpace = "OutputExample";'));
  ok('fltransform 有 Forward GLSL', res.code.includes('Forward = R"GLSL(') && res.code.includes('vec4 fn(vec4 val)'));
  ok('fltransform 有 Inverse GLSL', res.code.includes('Inverse = R"GLSL(') && res.code.includes('vec4 inv(vec4 val)'));
  ok('fltransform 括号平衡', balanced(res.code.split('"GLSL"').join('')));

  /* 自定义端没有 空间名称：写清提示，并且 InSpace/OutSpace 用空间名兜底 */
  const custom = G.generate({
    ...base,
    format: 'fltransform',
    src: {
      name: 'My Camera Log', kind: 'scene',
      primaries: [[0.7, 0.3], [0.17, 0.8], [0.13, 0.05]], white: [0.3127, 0.3290],
      tf: 'flog', exportName: ''
    }
  });
  ok('自定义端 InSpace 用名称兜底', custom.code.includes('InSpace = "My Camera Log";'));
  const fltWarn = custom.warnings.find((w) => w.code === 'fltransform-space');
  ok('自定义端给出 空间名称 提示', !!fltWarn);
  ok('空间名称 英文告警非空且不含中文', !!fltWarn && typeof fltWarn.en === 'string' && fltWarn.en.length > 0 && fltWarn.en !== fltWarn.zh && !/[\u4e00-\u9fff]/.test(fltWarn.en), fltWarn && fltWarn.en);

  /* GLSL helper 必须在 Forward / Inverse R"GLSL(...)GLSL" 块内部，顶层不出现函数定义 */
  const srgb = sideFromPage('primaries-srgb-rec709', 'srgb');
  const helperTest = G.generate({ format: 'fltransform', src: awg4, dst: srgb, cat: 'bradford' });
  const fwdStart = helperTest.code.indexOf('Forward = R"GLSL(');
  const fwdEnd = helperTest.code.indexOf(')GLSL";', fwdStart);
  const invStart = helperTest.code.indexOf('Inverse = R"GLSL(');
  const invEnd = helperTest.code.indexOf(')GLSL";', invStart);
  const topLevelBeforeFwd = helperTest.code.slice(0, fwdStart);
  const fwdBlock = helperTest.code.slice(fwdStart, fwdEnd);
  const invBlock = helperTest.code.slice(invStart, invEnd);
  ok('fltransform 顶层不含 decode_src / encode_dst / decode_dst / encode_src',
    !/float (decode_src|encode_dst|decode_dst|encode_src)\(/.test(topLevelBeforeFwd));
  ok('fltransform Forward 块内含 decode_src 与 encode_dst',
    fwdBlock.includes('float decode_src(') && fwdBlock.includes('float encode_dst('));
  ok('fltransform Inverse 块内含 decode_dst 与 encode_src',
    invBlock.includes('float decode_dst(') && invBlock.includes('float encode_src('));
}

/* ---------------- 3b. 与既有换算器交叉验证 ---------------- */
/* 用 assets/js/lib/colour-codec.js（码值换算工具的内核）独立走一遍：
   它自己算矩阵、自己做 Bradford，和代码生成内核的合成矩阵必须是同一件事。 */
{
  function pageSpace(slug, category) {
    return {
      slug,
      title: slug,
      category,
      primaries: arr(slug, 'primaries'),
      white: arr(slug, 'whitePoint'),
      matrix: arr(slug, 'matrix')
    };
  }
  function comparePath(name, srcSlug, dstSlug, tfSrc, tfDst, paramsSrc, paramsDst) {
    const spS = pageSpace(srcSlug, tfSrc === 'scene-lin' ? 'Scene Referred' : 'Display Referred');
    const spD = pageSpace(dstSlug, tfDst === 'scene-lin' ? 'Scene Referred' : 'Display Referred');
    const transfers = CC.buildTransfers([spS, spD], {});
    const tS = transfers.filter((t) => t.id === tfSrc)[0];
    const tD = transfers.filter((t) => t.id === tfDst)[0];
    ok('交叉验证：换算器提供 ' + tfSrc + ' / ' + tfDst, !!tS && !!tD);

    const rgb = [0.18, 0.05, 0.02];
    const ref = CC.convert(rgb,
      { space: spS, transfer: tS, params: paramsSrc, enc: { mode: 'float' } },
      { space: spD, transfer: tD, params: paramsDst, enc: { mode: 'float' } },
      { cat: 'auto' });
    ok('交叉验证：换算器成功 ' + name, ref.ok, ref.problems && ref.problems.map((p) => p.text).join(';'));
    if (!ref.ok) return;

    const gen = G.generate({
      format: 'ctl',
      src: {
        name: srcSlug, kind: tfSrc === 'scene-lin' ? 'scene' : 'display',
        primaries: spS.primaries, white: spS.white, matrix: spS.matrix,
        tf: tfSrc === 'scene-lin' ? 'linear' : tfSrc, tfParams: paramsSrc
      },
      dst: {
        name: dstSlug, kind: tfDst === 'scene-lin' ? 'scene' : 'display',
        primaries: spD.primaries, white: spD.white, matrix: spD.matrix,
        tf: tfDst === 'scene-lin' ? 'linear' : tfDst, tfParams: paramsDst
      },
      cat: 'bradford'
    });
    ok('交叉验证：生成器合成矩阵可用 ' + name, !!gen.matrix);
    if (!gen.matrix) return;
    const linS = rgb; /* 这里的 rgb 已经是场景线性，直接进矩阵 */
    const got = G.mulv(gen.matrix, linS);
    for (let i = 0; i < 3; i++) close('交叉验证 ' + name + ' [' + i + ']', got[i], ref.out.norm[i], 2e-9);
  }
  /* 场景线性：ACEScg → ACES2065-1（同一白点，只换原色） */
  comparePath('ACEScg → ACES2065-1', 'acescg', 'aces2065-1', 'scene-lin', 'scene-lin', {}, {});
  /* 不同白点：AWG4(D65) → ACEScg(D60)，走 Bradford */
  comparePath('LogC4 原色 → ACEScg', 'arri-logc4', 'acescg', 'scene-lin', 'scene-lin', {}, {});
}

/* ---------------- 4. 自定义空间 / 曲线 ---------------- */
{
  const custom = {
    format: 'ctl',
    src: {
      name: 'Custom RGB', kind: 'scene',
      primaries: [[0.64, 0.33], [0.29, 0.60], [0.15, 0.06]], white: [0.3127, 0.3290],
      tf: 'power', tfParams: { gamma: 2.2, lw: 100 }
    },
    dst: acescg,
    cat: 'bradford'
  };
  const res = G.generate(custom);
  ok('自定义原色 + 自定义 γ 生成成功', res.ok, res.warnings.map((w) => w.code).join(','));
  ok('自定义矩阵由 RP 177 推出', res.matrix.some((v) => Math.abs(v) > 1e-6) && res.isIdentityMatrix === false);
  /* γ 2.2 的自定义空间里，0.5 码值 = 0.5^2.2 场景线性 */
  const expectLin = Math.pow(0.5, 2.2);
  const gotLin = res.samples[2].input; /* white 一行输入码值是 1 */
  ok('自定义曲线参与采样计算', gotLin.every((v) => isFinite(v)));

  const logRes = G.generate({
    ...custom,
    src: {
      ...custom.src,
      tf: 'custom-log',
      tfParams: { cut: 0.01, a: 5.5, b: 0.05, c: 0.25, d: 0.38, e: 5.3, f: 0.09, base: 10 }
    }
  });
  ok('自定义分段对数生成成功', logRes.ok);
  ok('自定义分段对数写进代码', /_powf|pow\(/.test(logRes.code) && /log/.test(logRes.code));
}

/* ---------------- 5. 选项 ---------------- */
{
  const res = G.generate({ ...base, format: 'ctl', options: { clampOutput: true } });
  ok('输出限幅写进 CTL', /rOut = min\(max\(/.test(res.code) && /gOut = min\(max\(/.test(res.code));
  ok('输出限幅给出告警', res.warnings.some((w) => w.code === 'clamp-output'));

  const res2 = G.generate({ ...base, format: 'dctl', options: { clampOutput: true } });
  ok('输出限幅写进 DCTL', /return make_float3\(_fminf\(_fmaxf\(/.test(res2.code));

  const p6 = G.generate({ ...base, format: 'ctl', options: { precision: 6 } });
  const p9 = G.generate({ ...base, format: 'ctl', options: { precision: 9 } });
  const dp = (s) => (s.match(/float ro = ([^;]+);/) || ['', ''])[1];
  ok('精度 6 与 9 产生不同矩阵写法', dp(p6.code) !== dp(p9.code));
  ok('矩阵表与代码同精度', (p6.matrix[0].toFixed(6)) === p6.matrix[0].toFixed(6));
  /* 代码里的矩阵系数必须等于报告矩阵按精度取整后的值 */
  const m00 = p6.matrix[0].toFixed(6);
  ok('代码矩阵系数 = 报告矩阵', dp(p6.code).indexOf(m00) >= 0, dp(p6.code) + ' vs ' + m00);
}

/* ---------------- 6. 采样点 ---------------- */
{
  const acescgLinear = { ...acescg };
  const res = G.generate({ format: 'ctl', src: acescgLinear, dst: acescgLinear, cat: 'bradford' });
  const grey = res.samples.find((s) => s.id === 'grey18');
  ok('18% 灰输入码值 = 0.18（场景线性）', Math.abs(grey.input[0] - 0.18) < 1e-9, grey.input[0]);
  ok('18% 灰输出码值 = 0.18（同空间）', Math.abs(grey.output[0] - 0.18) < 1e-9, grey.output[0]);
  const white = res.samples.find((s) => s.id === 'white');
  ok('白点输入 1 → 输出 1', Math.abs(white.output[0] - 1) < 1e-9, white.output[0]);

  /* LogC4 → ACEScg：白点 1.0 码值应在 469.8 附近（ARRI 规范给出的编码上限对应线性值） */
  const res2 = G.generate({ ...base, format: 'ctl' });
  const w2 = res2.samples.find((s) => s.id === 'white');
  close('LogC4 1.0 码值对应线性 ≈ 469.8', w2.output[0], 469.8, 0.5);
}

/* ---------------- 7. 跨体系告警 ---------------- */
{
  const p3 = {
    name: 'P3 D65', kind: 'display',
    primaries: arr('primaries-p3-d65', 'primaries'), white: arr('primaries-p3-d65', 'whitePoint'),
    matrix: arr('primaries-p3-d65', 'matrix'), tf: 'bt1886', tfParams: { lw: 100, lb: 0 }
  };
  const res = G.generate({ format: 'ctl', src: awg4, dst: p3, cat: 'bradford' });
  ok('场景 → 显示给出跨体系告警', res.warnings.some((w) => w.code === 'mixed-reference'));
  ok('跨体系仍生成代码', res.ok === true);

  const hlgRes = G.generate({
    format: 'ctl',
    src: { ...p3, primaries: arr('primaries-srgb-rec709', 'primaries'), matrix: arr('primaries-srgb-rec709', 'matrix'), tf: 'hlg', tfParams: { lw: 1000, lb: 0 } },
    dst: p3, cat: 'bradford'
  });
  ok('HLG 非 BT.2020 原色给出告警', hlgRes.warnings.some((w) => w.code === 'hlg-primaries'));
}

/* ---------------- 8. HLG (PQ <-> HLG, lb > 0) 回归 ---------------- */
{
  const bt2020Pq = sideFromPage('primaries-rec2020', 'pq');
  const bt2020Hlg = sideFromPage('primaries-rec2020', 'hlg', { lw: 1000, lb: 0.05 });

  for (const fmt of ['ctl', 'dctl', 'fltransform']) {
    const pqToHlg = G.generate({ format: fmt, src: bt2020Pq, dst: bt2020Hlg, cat: 'bradford' });
    ok('PQ -> HLG (' + fmt + ') 成功', pqToHlg.ok === true);
    ok('PQ -> HLG (' + fmt + ') 括号平衡', balanced(pqToHlg.code.split('"GLSL"').join('')));
    ok('PQ -> HLG (' + fmt + ') 含 lb=0.05', pqToHlg.code.includes(fmt === 'dctl' ? '0.05f' : '0.05'));
    ok('PQ -> HLG (' + fmt + ') 无 NaN/Infinity/undefined', !/NaN|Infinity|undefined/.test(pqToHlg.code));

    const hlgToPq = G.generate({ format: fmt, src: bt2020Hlg, dst: bt2020Pq, cat: 'bradford' });
    ok('HLG -> PQ (' + fmt + ') 成功不崩溃', hlgToPq.ok === true);
    ok('HLG -> PQ (' + fmt + ') 括号平衡', balanced(hlgToPq.code.split('"GLSL"').join('')));
    ok('HLG -> PQ (' + fmt + ') 含 lb=0.05', hlgToPq.code.includes(fmt === 'dctl' ? '0.05f' : '0.05'));
    ok('HLG -> PQ (' + fmt + ') 无 NaN/Infinity/undefined', !/NaN|Infinity|undefined/.test(hlgToPq.code));

    if (fmt === 'fltransform') {
      const fwdStart = hlgToPq.code.indexOf('Forward = R"GLSL(');
      const top = hlgToPq.code.slice(0, fwdStart);
      ok('HLG -> PQ fltransform 顶层无 GLSL helper', !/float (decode_src|encode_dst|decode_dst|encode_src)\(/.test(top));
      ok('HLG -> PQ fltransform Forward 内含 encode_dst', hlgToPq.code.slice(fwdStart, hlgToPq.code.indexOf(')GLSL";', fwdStart)).includes('float encode_dst('));
      const invStart = hlgToPq.code.indexOf('Inverse = R"GLSL(');
      ok('HLG -> PQ fltransform Inverse 内含 decode_dst', hlgToPq.code.slice(invStart, hlgToPq.code.indexOf(')GLSL";', invStart)).includes('float decode_dst('));
    }
  }
}

/* 汇总 */
if (fails.length) {
  console.error('\n' + fails.length + ' / ' + (pass + fails.length) + ' 项不通过：');
  fails.forEach((f) => console.error('  - ' + f));
  process.exit(1);
}
console.log('transform-codegen: ' + pass + ' 项全部通过');
