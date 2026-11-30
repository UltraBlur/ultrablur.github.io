/* 坐标审计：每个坐标的「显示三元组」必须和它标的名字对得上。
   期望值来自 docs/colour-volume.md §3.1（当年与 colour-science 逐点核过）
   和 tests/aces-jmh.test.mjs（Rec.709 红），所以这里验的是「标签 ↔ 数据」，
   不是再验一遍公式。
   运行：node tests/volume-coords.test.mjs */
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
function near(a, b, tol) { return Math.abs(a - b) <= (tol === undefined ? 1e-3 : tol); }

const SRGB_M = [[0.412390799266, 0.357584339384, 0.180480788402],
                [0.212639005872, 0.715168678768, 0.072192315361],
                [0.019330818716, 0.119194779795, 0.950532152250]];
const srgb = Geom.makeSpace({ slug: 'srgb', title: 'sRGB', matrix: SRGB_M, white: [0.3127, 0.329], primaries: [[0.64, 0.33], [0.30, 0.60], [0.15, 0.06]] }, SRGB_M, JMh);
const opts = {
  models: Models, lum: 100,
  cond: { surround: 'average', bg: 0.2, laFactor: 0.2 },
  ext: null, jmh: JMh
};

function pt(coord, rgb) { return Geom.pointFor(srgb, coord, rgb, opts); }

/* sRGB 红（线性 [1,0,0]）在各坐标下的显示三元组。
   约定：display = [水平, 竖直, 深度]，竖直恒为明度类量。 */
const RED = {
  xyz:    [0.41239, 0.21264, 0.01933],
  xyy:    [0.64000, 0.21264, 0.33000],     // [x, Y, y]
  lab:    [80.09, 53.24, 67.20],           // [a*, L*, b*]
  luv:    [175.00982, 53.23712, 37.76509], // [u*, L*, v*]（colour-science 0.4.6 实测）
  uvy:    [0.45070, 0.21264, 0.52289],     // [u', Y, v']（CIE 1976 UCS 色度 + 线性 Y）
  oklab:  [0.22489, 0.62793, 0.12580],     // [a, L, b]
  ipt:    [0.620930, 0.456161, 0.442809],  // [P, I, T]（colour-science IPT 现算）
  sucs:   [48.24285, 54.70550, 27.77919],  // [a, I, b]（Li & Luo 2024，D65 固定矩阵）
  ycbcr709:  [-0.11457, 0.21260, 0.50000], // [Cb, Y', Cr]（BT.1886 逆编码 + BT.709 矩阵）
  ycbcr2020: [-0.07399, 0.31583, 0.09917], // [Cb, Y', Cr]（PQ + BT.2020 NCL，L_w = 100）
  cam02:  [42.0278, 60.2050, 26.4858],     // [a', J', b']
  cam16:  [44.3760, 59.3129, 23.0163],     // [a', J', b']
  zcam:   [35.8997, 51.1973, 32.8695],     // [az, Jz, bz]
  ictcp:  [-0.10236, 0.36379, 0.25842],    // [Ct, I, Cp]
  jzazbz: [0.09967, 0.09896, 0.09125]      // [az, Jz, bz]
};

/* JMh 红：J 51.81365 / M 77.37978 / h 27.34941 → a = M cos h, b = M sin h */
const redHue = 27.34941 * Math.PI / 180;
RED.jmh = [77.37978 * Math.cos(redHue), 51.81365, 77.37978 * Math.sin(redHue)];

/* 轴名（与 layouts 里的 AXIS_NAMES 同源）：用来断言「名字标的是哪一位」 */
const AXIS = {
  xyz: ['X', 'Y', 'Z'],
  xyy: ['x', 'Y', 'y'],
  lab: ['a*', 'L*', 'b*'],
  luv: ['u*', 'L*', 'v*'],
  uvy: ["u'", 'Y', "v'"],
  oklab: ['a', 'L', 'b'],
  ipt: ['P', 'I', 'T'],
  sucs: ['a', 'I', 'b'],
  ycbcr709: ['Cb', "Y'", 'Cr'],
  ycbcr2020: ['Cb', "Y'", 'Cr'],
  cam02: ["a'", "J'", "b'"],
  cam16: ["a'", "J'", "b'"],
  zcam: ['az', 'Jz', 'bz'],
  ictcp: ['Ct', 'I', 'Cp'],
  jzazbz: ['az', 'Jz', 'bz'],
  jmh: ['a', 'J', 'b']
};

/* 1. 红：每个坐标都要落在文档值上 */
for (const coord of Object.keys(RED)) {
  const got = pt(coord, [1, 0, 0]);
  const want = RED[coord];
  const good = got && got.every((v, i) => near(v, want[i], 5e-3));
  ok('红 ' + coord + ' = ' + AXIS[coord].join('/'),
    good, got && got.map((v) => v.toFixed(5)).join(', ') + '  期望 ' + want.map((v) => v.toFixed(5)).join(', '));
}

/* 2. 白点：竖直轴必须是该坐标的「白」，水平/深度必须是它的中性值 */
for (const coord of Object.keys(RED)) {
  const got = pt(coord, [1, 1, 1]);
  let wantV = 100;
  let wantSide = 0;
  if (coord === 'xyz') { wantV = 1; wantSide = null; }
  if (coord === 'xyy') { wantV = 1; wantSide = null; }
  if (coord === 'uvy') { wantV = 1; wantSide = null; }
  if (coord === 'sucs') { wantV = 99.99897; wantSide = null; }
  if (coord === 'ycbcr709') { wantV = 1; wantSide = 0; }
  if (coord === 'ycbcr2020') { wantV = 0.50808; wantSide = 0; }
  if (coord === 'oklab') { wantV = 1; wantSide = 0; }
  if (coord === 'ipt') { wantV = 1; wantSide = 0; }
  if (coord === 'ictcp') { wantV = 0.50808; wantSide = 0; }  // PQ 编码：100 nit 的白
  if (coord === 'jzazbz') { wantV = 0.16717; wantSide = 0; }  // Jz(100 nit)
  const okV = got && near(got[1], wantV, 1e-3);
  ok('白 ' + coord + ' 竖直 = ' + wantV, okV, got && got[1]);
  if (wantSide !== null && coord !== 'xyz' && coord !== 'xyy' && coord !== 'uvy' && coord !== 'sucs') {
    ok('白 ' + coord + ' 两侧 ≈ 0', got && near(got[0], wantSide, 2) && near(got[2], wantSide, 2),
      got && got[0].toFixed(4) + ' / ' + got[2].toFixed(4));
  }
}

/* 3. 白点的色度：xyY 必须是 (x_w, 1, y_w)，不能是 (x_w, 1, z_w) */
const whiteXY = pt('xyy', [1, 1, 1]);
ok('白 xyY = (0.3127, 1, 0.329)', whiteXY && near(whiteXY[0], 0.3127, 1e-4) && near(whiteXY[2], 0.329, 1e-4),
  whiteXY && whiteXY.join(', '));

/* 4. 竖直轴必须随亮度单调：同一色相下 0.18 灰 < 白 */
for (const coord of Object.keys(RED)) {
  const g = pt(coord, [0.18, 0.18, 0.18]);
  const w = pt(coord, [1, 1, 1]);
  const okMon = g && w && g[1] < w[1] && g[1] > -1e-9;
  ok('灰阶单调 ' + coord, okMon, g && (g[1] + ' < ' + w[1]));
}

/* 5. 黑点：除 xyY / u'v'Y 的色度闭包外都落在原点 */
for (const coord of Object.keys(RED)) {
  const k = pt(coord, [0, 0, 0]);
  if (coord === 'xyy') {
    ok('黑 xyY = 白点色度落在 Y=0',
      k && near(k[0], 0.3127, 1e-4) && near(k[1], 0, 1e-12) && near(k[2], 0.329, 1e-4),
      k && k.join(', '));
  } else if (coord === 'uvy') {
    /* 与 xyY 同法：沿中性轴趋近黑点时 u'v' 收到 D65 的 1976 UCS 坐标（0.19783, 0.46832） */
    ok('黑 u\'v\'Y = 白点色度落在 Y=0',
      k && near(k[0], 0.19783, 1e-4) && near(k[1], 0, 1e-12) && near(k[2], 0.46832, 1e-4),
      k && k.join(', '));
  } else {
    ok('黑 ' + coord + ' ≈ 0', k && near(k[0], 0, 1e-6) && near(k[1], 0, 1e-6) && near(k[2], 0, 1e-6),
      k && k.join(', '));
  }
}

/* 6. 深/浅方向不能反：xyY 的第三位是 y（绿 > 红 > 蓝），不是 z（正好相反） */
const gChroma = pt('xyy', [0, 1, 0]);
const rChroma = pt('xyy', [1, 0, 0]);
const bChroma = pt('xyy', [0, 0, 1]);
ok('xyY 第三位随绿/红/蓝递减（y，不是 z）',
  gChroma && rChroma && bChroma &&
  gChroma[2] > rChroma[2] && rChroma[2] > bChroma[2],
  [gChroma, rChroma, bChroma].map((v) => v && v[2].toFixed(3)).join(' > '));

/* 7. Lab / Luv 白点口径：各空间用自身参考白，不做适应 */
const dciWhiteXY = [0.314, 0.351];
const W_dci = Geom.whiteXYZ(dciWhiteXY);
const dciLabOnDci = Geom.toDisplay('lab', W_dci, W_dci, opts);
const dciLabOnD65 = Geom.toDisplay('lab', W_dci, srgb.white, opts);
ok('Lab：DCI 白点 XYZ 以 DCI 白计算 = [0, 100, 0]',
  dciLabOnDci && near(dciLabOnDci[0], 0, 1e-6) && near(dciLabOnDci[1], 100, 1e-6) && near(dciLabOnDci[2], 0, 1e-6),
  dciLabOnDci && dciLabOnDci.join(', '));
ok('Lab：同 DCI 白 XYZ 以 D65 白计算 ≈ [-9.9954, 100, 8.6072]',
  dciLabOnD65 && near(dciLabOnD65[0], -9.9954, 1e-3) && near(dciLabOnD65[1], 100, 1e-6) && near(dciLabOnD65[2], 8.6072, 1e-3),
  dciLabOnD65 && dciLabOnD65.map((v) => v.toFixed(4)).join(', '));

const dciLuvOnDci = Geom.toDisplay('luv', W_dci, W_dci, opts);
const dciLuvOnD65 = Geom.toDisplay('luv', W_dci, srgb.white, opts);
ok('Luv：DCI 白点 XYZ 以 DCI 白计算 = [0, 100, 0]',
  dciLuvOnDci && near(dciLuvOnDci[0], 0, 1e-6) && near(dciLuvOnDci[1], 100, 1e-6) && near(dciLuvOnDci[2], 0, 1e-6),
  dciLuvOnDci && dciLuvOnDci.join(', '));
ok('Luv：同 DCI 白 XYZ 以 D65 白计算 L*=100 且 u*/v* 非零',
  dciLuvOnD65 && near(dciLuvOnD65[1], 100, 1e-6) && (Math.abs(dciLuvOnD65[0]) > 1 || Math.abs(dciLuvOnD65[2]) > 1),
  dciLuvOnD65 && dciLuvOnD65.map((v) => v.toFixed(4)).join(', '));

const d65LabOnD65 = Geom.toDisplay('lab', srgb.white, srgb.white, opts);
const d65LuvOnD65 = Geom.toDisplay('luv', srgb.white, srgb.white, opts);
ok('D65 对 D65 保持 [0, 100, 0]（Lab / Luv）',
  d65LabOnD65 && near(d65LabOnD65[0], 0, 1e-6) && near(d65LabOnD65[1], 100, 1e-6) && near(d65LabOnD65[2], 0, 1e-6) &&
  d65LuvOnD65 && near(d65LuvOnD65[0], 0, 1e-6) && near(d65LuvOnD65[1], 100, 1e-6) && near(d65LuvOnD65[2], 0, 1e-6));

/* 8. 新坐标的可逆性：反解必须回到原 XYZ（round trip 比单点锚值更能防漂移） */
const samples = [
  [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1], [0.18, 0.18, 0.18]
];
const rtTargets = [
  ['uvy', Models.uvyToXyz, 'uvy'],
  ['sucs', Models.sucsToXyz, 'sucs'],
  ['ycbcr709', Models.ycbcr709ToXyz, 'ycbcr709'],
  ['ycbcr2020', (v) => Models.ycbcr2020ToXyz(v, 100), 'ycbcr2020']
];
for (const rgb of samples) {
  const xyz = srgb.toXYZ(rgb);
  for (const [name, back] of rtTargets) {
    const d = Geom.toDisplay(name, xyz, srgb.white, opts);
    const got = d && back(d);
    const err = got ? Math.hypot(got[0] - xyz[0], got[1] - xyz[1], got[2] - xyz[2]) : Infinity;
    ok('往返 ' + name + ' ← ' + rgb.join(','), err < 1e-9, err);
  }
}

/* 9. u'v'Y 的色度必须与 xy 的 1976 UCS 换算一致（u' = 4x/d，v' = 9y/d），
   否则「俯视就是马蹄形」这条说法不成立 */
for (const rgb of samples) {
  const xyz = srgb.toXYZ(rgb);
  const d = Geom.toDisplay('uvy', xyz, srgb.white, opts);
  const p = Geom.toDisplay('xyy', xyz, srgb.white, opts);
  const uv = Models.xyToUv(p[0], p[2]);
  ok('u\'v\'Y 与 xyY 换算一致（u\' / v\'）' + rgb.join(','),
    d && near(d[0], uv[0], 1e-9) && near(d[2], uv[1], 1e-9),
    d && [d[0], d[2]] + ' vs ' + uv);
}

/* 10. YCbCr (BT.2020 PQ) 必须随白点亮度 L_w 变化：同一 XYZ 在 100 / 1000 cd/m² 下码值不同；
    YCbCr (BT.709) 是相对显示编码，不随 L_w 动 */
const litWhite = srgb.toXYZ([1, 1, 1]);
const pq100 = Geom.toDisplay('ycbcr2020', litWhite, srgb.white, Object.assign({}, opts, { lum: 100 }));
const pq1000 = Geom.toDisplay('ycbcr2020', litWhite, srgb.white, Object.assign({}, opts, { lum: 1000 }));
ok('YCbCr (BT.2020 PQ)：白点 Y′ 随 L_w 100 → 1000 升高',
  pq100 && pq1000 && near(pq100[1], 0.50808, 5e-5) && near(pq1000[1], 0.75183, 5e-5) && pq1000[1] > pq100[1],
  pq100 && pq1000 && pq100[1] + ' → ' + pq1000[1]);
const rel709a = Geom.toDisplay('ycbcr709', litWhite, srgb.white, Object.assign({}, opts, { lum: 100 }));
const rel709b = Geom.toDisplay('ycbcr709', litWhite, srgb.white, Object.assign({}, opts, { lum: 1000 }));
ok('YCbCr (BT.709)：相对编码不随 L_w 变化',
  rel709a && rel709b && near(rel709a[1], rel709b[1], 1e-12), rel709a && rel709b && rel709a[1] + ' vs ' + rel709b[1]);

/* 11. 越界不截断：Rec.2020 的绿映到 BT.709 编码空间时 G′ 远超 1，
   Y′ 仍必须是有限值并落在 0–1 内（保号幂 + 线性矩阵，不 clamp、不出 NaN），
   Cb / Cr 允许超出 ±0.5——那正是「越界多少」的读数。 */
const BT2020_G = [0.14461690358620841, 0.67799807151887115, 0.028072693049087445];
const g709 = Geom.toDisplay('ycbcr709', BT2020_G, srgb.white, opts);
ok('YCbCr (BT.709)：Rec.2020 绿越界后仍是有限值',
  g709 && g709.every((v) => isFinite(v)) && g709[1] > 0 && g709[1] <= 1,
  g709 && g709.map((v) => v.toFixed(4)).join(', '));
ok('YCbCr (BT.709)：Rec.2020 绿的 Cr 超出 ±0.5（越界可见，不是截断）',
  g709 && Math.abs(g709[2]) > 0.5, g709 && g709[2]);

/* 12. sUCS 的白点：D65 应落在 I ≈ 100、a / b ≈ 0（残余来自站内 4 位小数白点） */
const sucsWhite = pt('sucs', [1, 1, 1]);
ok('白 sUCS：I ≈ 100 且 a / b 接近 0',
  sucsWhite && near(sucsWhite[1], 100, 5e-3) && Math.abs(sucsWhite[0]) < 0.05 && Math.abs(sucsWhite[2]) < 0.05,
  sucsWhite && sucsWhite.map((v) => v.toFixed(5)).join(', '));
/* ---------- 汇总 ---------- */

console.log(`${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('  ✗ ' + f)); process.exit(1); }
