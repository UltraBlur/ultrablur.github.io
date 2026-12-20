/* BT.2100 HLG：OETF / 逆 OETF / OOTF，以及表 5 HLG 参考 EOTF 的黑位调整（β）。
   全站唯一的 HLG 数学实现：资料页的 EOTF 图表（assets/js/colour.js）、
   传递函数比对工具（assets/js/tool-transfer.js）与码值换算内核
   （assets/js/lib/colour-codec.js）都从这里取数，避免三处各写一套发生漂移。
   运行测试：node tests/hlg-ootf.test.mjs */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HlgOotf = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* 表 5 常数（BT.2100-3） */
  var A = 0.17883277, B = 0.28466892, C = 0.55991073;
  /* 参考环绕亮度；BT.2020 亮度系数 */
  var AMB_REF = 5;
  var LUMA2020 = [0.2627, 0.6780, 0.0593];
  /* 参考屏峰值白（BT.2100 的 1000 cd/m²，系统伽马 1.2） */
  var REF_PEAK = 1000;

  function finite(v, fallback) {
    return typeof v === 'number' && isFinite(v) ? v : fallback;
  }

  /* 表 5 注 5f：系统伽马 γ(L_w)。
     400–2000 cd/m² 用对数式，区间外用 1.111 的扩展式。
     lamb 为环绕亮度（cd/m²），按注 5g 调整 γ；缺省为 5 cd/m²，因子恰为 1。 */
  function gamma(lw, lamb) {
    var v = Math.max(finite(lw, REF_PEAK), 1);
    var g = (v >= 400 && v <= 2000)
      ? 1.2 + 0.42 * Math.log10(v / 1000)
      : 1.2 * Math.pow(1.111, Math.log(v / 1000) / Math.LN2);
    if (lamb !== undefined && lamb !== null) {
      var l = Math.max(finite(lamb, AMB_REF), 1e-3);
      g *= Math.pow(0.98, Math.log(l / AMB_REF) / Math.LN2);
    }
    return g;
  }

  /* 工具限制 β ≤ 0.5，使黑端落在逆 OETF 的低段并还原设定黑位 L_B。
     超出这个范围将进入逆 OETF 的对数段，低段的黑端恒等式不再适用。
     令 √(3(L_B/L_W)^(1/γ)) = 0.5 解得 L_B/L_W = (1/12)^γ，即黑位上界。 */
  function lbMax(lw, lamb) {
    var w = Math.max(finite(lw, REF_PEAK), 1e-6);
    return w * Math.pow(1 / 12, gamma(w, lamb));
  }

  /* 表 5 HLG 参考 EOTF 的黑位调整系数 β；L_B = 0 时 β = 0。 */
  function beta(lw, lb, lamb) {
    var w = Math.max(finite(lw, REF_PEAK), 1e-6);
    var b = Math.max(finite(lb, 0), 0);
    if (!(b > 0)) return 0;
    var g = gamma(w, lamb);
    var ratio = Math.min(b / w, Math.pow(1 / 12, g));
    return Math.sqrt(3 * Math.pow(ratio, 1 / g));
  }

  /* 逆 OETF：归一化非线性信号 E′ → 场景相对线性光 E。 */
  function invOetf(e) {
    var x = e > 0 ? e : 0;
    return x <= 0.5 ? (x * x) / 3 : (Math.exp((x - C) / A) + B) / 12;
  }
  /* OETF：场景相对线性光 → 信号，invOetf 的反函数 */
  function oetf(E) {
    var x = E > 0 ? E : 0;
    if (x <= 1 / 12) return Math.sqrt(3 * x);
    return A * Math.log(12 * x - B) + C;
  }

  /* HLG 参考 EOTF 的黑位信号调整及其逆变换；β = 0 时两者都是恒等映射。 */
  function lift(v, b) {
    var x = v > 0 ? v : 0;
    return b > 0 ? Math.max(0, (1 - b) * x + b) : x;
  }
  function unlift(e, b) {
    if (!(b > 0)) return e;
    if (!(b < 1)) return 0;
    return (e - b) / (1 - b);
  }

  function luma(rgb) {
    return LUMA2020[0] * rgb[0] + LUMA2020[1] * rgb[1] + LUMA2020[2] * rgb[2];
  }

  /* 中性轴 EOTF：v 为归一化非线性信号 E′，Y_S 为调整黑位并逆 OETF 后的场景分量。
     R′ = G′ = B′ 时 L = L_W · Y_S^γ。v = 0 对应有效黑位 L_B，v = 1 对应峰值白 L_W。 */
  function eotf(v, lw, lb, lamb) {
    var w = Math.max(finite(lw, REF_PEAK), 0);
    var g = gamma(w, lamb);
    var b = beta(w, lb, lamb);
    return w * Math.pow(invOetf(lift(v, b)), g);
  }

  /* 三通道解码：rgb 为归一化非线性信号。先逐通道调整黑位，再逆 OETF 得到场景线性 RGB。
     OOTF 用共同的场景亮度 Y_S 计算各通道显示线性分量 F_D,c = L_W · Y_S^(γ−1) · S_c，
     返回值以 cd/m² 表示。 */
  function decode(rgb, lw, lb, lamb) {
    var w = Math.max(finite(lw, REF_PEAK), 1e-6);
    var g = gamma(w, lamb);
    var b = beta(w, lb, lamb);
    var S = [invOetf(lift(rgb[0], b)), invOetf(lift(rgb[1], b)), invOetf(lift(rgb[2], b))];
    var Y = Math.max(luma(S), 1e-8);
    var k = w * Math.pow(Y, g - 1);
    return [k * S[0], k * S[1], k * S[2]];
  }

  /* encode 是 decode 的逆：由目标亮度反推 Y_S 与 S_c，OETF 之后再把 β 减回去。
     RGB 全 0 仍编码为 0（β > 0 时码值 0 解码得到的是 L_B，不是 0）。 */
  function encode(rgb, lw, lb, lamb) {
    var w = Math.max(finite(lw, REF_PEAK), 1e-6);
    var g = gamma(w, lamb);
    var b = beta(w, lb, lamb);
    var Yd = luma(rgb);
    if (!(Yd > 0)) return [0, 0, 0];
    var Ys = Math.pow(Yd / w, 1 / g);
    var k = w * Math.pow(Math.max(Ys, 1e-8), g - 1);
    return [
      unlift(oetf(rgb[0] / k), b),
      unlift(oetf(rgb[1] / k), b),
      unlift(oetf(rgb[2] / k), b)
    ];
  }

  return {
    A: A, B: B, C: C,
    AMB_REF: AMB_REF,
    REF_PEAK: REF_PEAK,
    LUMA2020: LUMA2020,
    gamma: gamma,
    lbMax: lbMax,
    // A displayed limit must still be accepted when copied into the input.
    lbMaxForDisplay: function (lw) { return Math.floor(lbMax(lw) * 1000) / 1000; },
    beta: beta,
    invOetf: invOetf,
    oetf: oetf,
    lift: lift,
    unlift: unlift,
    eotf: eotf,
    decode: decode,
    encode: encode
  };
});
