import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const CmfMath = require('../assets/js/lib/cmf-math.js');

const APPLE_PATH = 'assets/js/local/apple-cmf.js';
const hasApple = fs.existsSync(APPLE_PATH);
const cmfData = JSON.parse(fs.readFileSync('data/cmf.json', 'utf8'));
const dispData = JSON.parse(fs.readFileSync('data/displaySpds.json', 'utf8'));

const GRID = cmfData.meta.grid;
const PLANCK = cmfData.planckian;
const D65 = dispData.d65;
const SET = Object.fromEntries(cmfData.sets.map((s) => [s.id, s]));
const DISP = Object.fromEntries(dispData.displays.map((d) => [d.id, d]));

function near(a, b, tol, msg) {
  assert.ok(Math.abs(a - b) <= tol, `${msg || ''}: got ${a}, expected ${b} (±${tol})`);
}

test('数据集网格与结构完整性：401 点 380–780 nm 1 nm，6 套 CMF + 10 种显示基材', () => {
  assert.deepEqual(GRID, { start: 380, end: 780, step: 1, count: 401 });
  assert.deepEqual(dispData.meta.grid, GRID);
  assert.equal(cmfData.sets.length, 6);
  for (const id of ['cie1931-2', 'cie1964-10', 'cie2015-2', 'cie2015-10', 'judd-voss-2', 'potera-10']) {
    assert.ok(SET[id], `missing CMF ${id}`);
    assert.equal(SET[id].x.length, 401);
    assert.equal(SET[id].y.length, 401);
    assert.equal(SET[id].z.length, 401);
  }
  assert.equal(dispData.displays.length, 10);
  for (const id of [
    'sony-hx3110', 'cinity-x-led', 'asus-pg32ucdm', 'christie-cp4455',
    'crt', 'wled', 'rgb-oled', 'woled', 'qd-oled', 'rgb-laser'
  ]) {
    assert.ok(DISP[id], `missing display ${id}`);
    assert.equal(DISP[id].r.length, 401);
    assert.equal(DISP[id].g.length, 401);
    assert.equal(DISP[id].b.length, 401);
  }
});

test('CIE D65 在各观察者下的积分色度与色温', () => {
  const xyz31 = CmfMath.integrate(D65, SET['cie1931-2'], GRID.step);
  const [x31, y31] = CmfMath.xyOf(xyz31);
  near(x31, 0.312739, 1e-5, 'D65 CIE 1931 x');
  near(y31, 0.329052, 1e-5, 'D65 CIE 1931 y');
  const { cct, duv } = CmfMath.cctDuv(xyz31, PLANCK);
  near(cct, 6504, 10, 'D65 CCT');
  near(duv, 0.0032, 0.0005, 'D65 Duv');
});

test('显示基材归一化口径：等驱动 (1,1,1) 在 CIE 1931 2° 下给出 D65 白点 (0.3127, 0.3290, Y=1)', () => {
  for (const d of dispData.displays) {
    const white = d.r.map((v, i) => v + d.g[i] + d.b[i]);
    const xyz = CmfMath.integrate(white, SET['cie1931-2'], GRID.step);
    const [x, y] = CmfMath.xyOf(xyz);
    near(xyz[1], 1.0, 2e-4, `${d.id} Y`);
    near(x, 0.3127, 2e-4, `${d.id} x`);
    near(y, 0.3290, 2e-4, `${d.id} y`);
  }
});

test('sRGB 预览：亮度只归一一次，白点不误报超色域', () => {
  const d65 = CmfMath.xyzFromXy(0.3127, 0.3290, 1);
  const p = CmfMath.srgbPreview(d65, 0.5);
  assert.equal(p.clipped, false, 'D65 在 sRGB 内');
  for (const v of p.rgb) near(v, 0.7354, 2e-3, 'Y = 0.5 的 D65 sRGB 值');
  near(p.rgb[0], p.rgb[1], 5e-3, '中性色 R/G 相等');

  // 偏绿的白：G 必须高于 R
  const greenish = CmfMath.srgbPreview(CmfMath.xyzFromXy(0.3127, 0.3340, 1), 0.5);
  assert.ok(greenish.rgb[1] > greenish.rgb[0] + 1e-3, '偏绿白点的 G > R');
  assert.equal(greenish.clipped, false, '偏绿白点仍在 sRGB 内');

  // 超出 sRGB 的饱和色要如实标记
  const r2020g = CmfMath.srgbPreview(CmfMath.xyzFromXy(0.17, 0.797, 1), 0.5);
  assert.equal(r2020g.clipped, true, 'Rec.2020 绿超出 sRGB');
  assert.match(r2020g.hex, /^#[0-9a-f]{6}$/, 'HEX 固定 6 位');
});

test('Apple CMF（内部数据）：原始标定口径', { skip: hasApple ? false : '本地没有 assets/js/local/apple-cmf.js' }, () => {
  const A = require('../' + APPLE_PATH);
  assert.equal(A.meta.variants.length, 1, '仅保留原始标定变体');
  assert.equal(A.ee, undefined, '不再包含等能中性重标定变体');
  assert.equal(A.raw.x.length, 401, 'raw x 长度');
  assert.equal(A.raw.y.length, 401, 'raw y 长度');
  assert.ok(Math.min(...A.raw.x, ...A.raw.y, ...A.raw.z) >= 0, 'raw 无负值');

  const flat = GRID.count; // 等能光
  const E = new Array(flat).fill(1);
  function xyOf(cmf, spd) {
    const X = CmfMath.integrate(spd, cmf, GRID.step);
    const [x, y] = CmfMath.xyOf(X);
    return [x, y];
  }

  const rawE = xyOf(A.raw, E);
  assert.ok(rawE[0] > 0.34, `原始表等能光偏红：x=${rawE[0]}`);

  const rawD65 = xyOf(A.raw, D65);
  near(rawD65[0], A.meta.d65xy.raw[0], 1e-4, 'D65 x 与元数据一致');
  near(rawD65[1], A.meta.d65xy.raw[1], 1e-4, 'D65 y 与元数据一致');
});

test('CIEDE2000 校验（Sharma et al. 2005 基准测试对）', () => {
  near(CmfMath.deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485]), 2.0425, 1e-4, 'Sharma pair 1');
  near(CmfMath.deltaE2000([50, 3.1571, -77.2803], [50, 0, -82.7485]), 2.8615, 1e-4, 'Sharma pair 2');
  assert.equal(CmfMath.deltaE2000([60, -10, 20], [60, -10, 20]), 0);
});

test('OMF 退化恒等性：同观察者或同显示器时 OMF 恒为 0', () => {
  const a = DISP['sony-hx3110'];
  const b = DISP['cinity-x-led'];
  const sameObs = CmfMath.evaluate({
    a: [a.r, a.g, a.b],
    b: [b.r, b.g, b.b],
    cal: SET['cie1931-2'],
    obs: SET['cie1931-2'],
    target: [0.3127, 0.3290],
    planckian: PLANCK,
    step: GRID.step
  });
  near(sameObs.duv, 0, 1e-10, 'same observer Δu\'v\'');
  near(sameObs.de00, 0, 1e-10, 'same observer ΔE00');

  const sameDisp = CmfMath.evaluate({
    a: [a.r, a.g, a.b],
    b: [a.r, a.g, a.b],
    cal: SET['cie1931-2'],
    obs: SET['potera-10'],
    target: [0.3127, 0.3290],
    planckian: PLANCK,
    step: GRID.step
  });
  near(sameDisp.duv, 0, 1e-10, 'same display Δu\'v\'');
  near(sameDisp.de00, 0, 1e-10, 'same display ΔE00');
});

test('黄金基准复核：实测 Sony BVM-HX3110 vs CINITY X LED 在各观察者下的 Δu\'v\'', () => {
  const a = DISP['sony-hx3110'];
  const b = DISP['cinity-x-led'];
  const expected = {
    'cie2015-2': 0.002518,
    'cie2015-10': 0.005452,
    'judd-voss-2': 0.000384,
    'potera-10': 0.005211
  };
  for (const [obsId, expDuv] of Object.entries(expected)) {
    const res = CmfMath.evaluate({
      a: [a.r, a.g, a.b],
      b: [b.r, b.g, b.b],
      cal: SET['cie1931-2'],
      obs: SET[obsId],
      target: [0.3127, 0.3290],
      planckian: PLANCK,
      step: GRID.step
    });
    near(res.duv, expDuv, 2e-5, `HX3110 vs CINITY-X @ ${obsId}`);
  }
});

test('替代白点反解自洽性：按替代白点重新标定 B 后，在 Potera 10° 下与 A 的 Δu\'v\' 归零', () => {
  const a = DISP['sony-hx3110'];
  const b = DISP['cinity-x-led'];
  const res = CmfMath.evaluate({
    a: [a.r, a.g, a.b],
    b: [b.r, b.g, b.b],
    cal: SET['cie1931-2'],
    obs: SET['potera-10'],
    target: [0.3127, 0.3290],
    planckian: PLANCK,
    step: GRID.step
  });
  assert.ok(res.alt && !res.alt.outOfGamut);

  const rematch = CmfMath.evaluate({
    a: [b.r, b.g, b.b],
    b: [b.r, b.g, b.b],
    cal: SET['cie1931-2'],
    obs: SET['potera-10'],
    target: res.alt.xy,
    planckian: PLANCK,
    step: GRID.step
  });
  const duvAfter = Math.hypot(rematch.uvA[0] - res.uvA[0], rematch.uvA[1] - res.uvA[1]);
  near(duvAfter, 0, 1e-6, 'Δu\'v\' after applying alternative white point');
});

test('自定义高斯模型与光谱轨迹：带宽收窄放大 OMF，轨迹输出 CIE 1960 u,v', () => {
  const d65Target = CmfMath.xyzFromXy(0.3127, 0.3290, 1);
  const wide = CmfMath.normaliseShapes(
    CmfMath.shapesFromModel({ r: [[632, 60, 1]], g: [[530, 60, 1]], b: [[455, 50, 1]] }, GRID),
    SET['cie1931-2'], d65Target, GRID.step
  );
  const narrow = CmfMath.normaliseShapes(
    CmfMath.shapesFromModel({ r: [[632, 5, 1]], g: [[530, 5, 1]], b: [[455, 5, 1]] }, GRID),
    SET['cie1931-2'], d65Target, GRID.step
  );
  const crt = DISP['crt'];
  const rWide = CmfMath.evaluate({ a: [crt.r, crt.g, crt.b], b: wide, cal: SET['cie1931-2'], obs: SET['cie2015-2'], target: [0.3127, 0.3290], planckian: PLANCK, step: GRID.step });
  const rNarrow = CmfMath.evaluate({ a: [crt.r, crt.g, crt.b], b: narrow, cal: SET['cie1931-2'], obs: SET['cie2015-2'], target: [0.3127, 0.3290], planckian: PLANCK, step: GRID.step });
  assert.ok(rNarrow.duv > rWide.duv, `narrow (${rNarrow.duv}) should exceed wide (${rWide.duv})`);

  const loc = CmfMath.locus(SET['potera-10'], GRID, 390, 700, 2);
  assert.ok(loc.length > 100);
  const p550 = loc.find((p) => p.lam === 550);
  assert.ok(p550 && p550.u > 0 && p550.v > 0 && p550.v * 1.5 < 0.62);
});

test('色域内 OMF 场分析（ColorChecker 24 色 + 彩度散点 + von Kries 色适应）', () => {
  const a = DISP['sony-hx3110'];
  const b = DISP['cinity-x-led'];
  const noAdapt = CmfMath.evaluateField({
    a: [a.r, a.g, a.b], b: [b.r, b.g, b.b],
    cal: SET['cie1931-2'], obs: SET['potera-10'], step: GRID.step, adapt: false
  });
  const adapted = CmfMath.evaluateField({
    a: [a.r, a.g, a.b], b: [b.r, b.g, b.b],
    cal: SET['cie1931-2'], obs: SET['potera-10'], step: GRID.step, adapt: true
  });
  assert.equal(noAdapt.patches.length, 24);
  assert.equal(noAdapt.scatter.length, 215);
  assert.ok(noAdapt.stats.lowMean > 2.0, `无适应时低彩度 ΔE00 显著: ${noAdapt.stats.lowMean}`);
  assert.ok(adapted.stats.lowMean < noAdapt.stats.lowMean * 0.25,
    `von Kries 适应后低彩度 ΔE00 大幅收敛: ${adapted.stats.lowMean} vs ${noAdapt.stats.lowMean}`);
  // 中性白 9.5 在适应后大幅收敛（从 >4 降至 <0.5）
  const whitePatch = adapted.patches[18];
  assert.ok(whitePatch.de < 0.5 && whitePatch.de < noAdapt.patches[18].de * 0.1,
    `适应后 White 9.5 ΔE00=${whitePatch.de} vs 无适应 ${noAdapt.patches[18].de}`);
});

test('单屏多 CMF 校准到 D65：同 CMF 归零，窄带激光离散度大于宽带 CRT', () => {
  const refObs = SET['cie2015-2'];
  const crt = DISP['crt'];
  const laser = DISP['rgb-laser'];

  const resCrt = CmfMath.evaluateMultiCal({
    channels: [crt.r, crt.g, crt.b],
    d65Spd: D65,
    sets: cmfData.sets,
    refObs,
    step: GRID.step
  });
  const resLaser = CmfMath.evaluateMultiCal({
    channels: [laser.r, laser.g, laser.b],
    d65Spd: D65,
    sets: cmfData.sets,
    refObs,
    step: GRID.step
  });

  assert.equal(resCrt.items.length, cmfData.sets.length);
  near(resCrt.ref.xyz[1], 1.0, 1e-10, 'ref Y = 1');

  for (const res of [resCrt, resLaser]) {
    const self = res.items.find((it) => it.id === refObs.id);
    assert.ok(self && !self.outOfGamut);
    near(self.de00, 0, 1e-9, `${refObs.id} self ΔE00`);
    near(self.duv, 0, 1e-9, `${refObs.id} self Δu'v'`);
    assert.equal(self.srgb.clipped, false, 'D65 at Y=0.85 should not clip');
    assert.match(self.srgb.hex, /^#[0-9a-f]{6}$/);
  }

  const maxDuvCrt = Math.max(...resCrt.items.map((it) => it.duv));
  const maxDuvLaser = Math.max(...resLaser.items.map((it) => it.duv));
  const maxDeCrt = Math.max(...resCrt.items.map((it) => it.de00));
  const maxDeLaser = Math.max(...resLaser.items.map((it) => it.de00));
  assert.ok(maxDuvLaser > maxDuvCrt * 2, `laser max Δu'v' (${maxDuvLaser}) > 2x CRT (${maxDuvCrt})`);
  assert.ok(maxDeLaser > maxDeCrt * 2, `laser max ΔE00 (${maxDeLaser}) > 2x CRT (${maxDeCrt})`);
});

test('双屏跨 CMF 白色色差：同屏全观察者归零，HX3110 vs CINITY X 跨观察者显色差', () => {
  const a = DISP['sony-hx3110'];
  const b = DISP['cinity-x-led'];

  const same = CmfMath.evaluateWhiteAcrossObs({
    a: [a.r, a.g, a.b],
    b: [a.r, a.g, a.b],
    cal: SET['cie1931-2'],
    sets: cmfData.sets,
    target: [0.3127, 0.3290],
    step: GRID.step
  });
  assert.equal(same.length, cmfData.sets.length);
  for (const row of same) {
    near(row.duv, 0, 1e-10, `same display Δu'v' @ ${row.id}`);
    near(row.de00, 0, 1e-10, `same display ΔE00 @ ${row.id}`);
    assert.equal(row.srgbA.hex, row.srgbB.hex, `same display hex @ ${row.id}`);
    assert.equal(row.srgbA.clipped, false);
  }

  const diff = CmfMath.evaluateWhiteAcrossObs({
    a: [a.r, a.g, a.b],
    b: [b.r, b.g, b.b],
    cal: SET['cie1931-2'],
    sets: cmfData.sets,
    target: [0.3127, 0.3290],
    d65Spd: D65,
    step: GRID.step
  });
  const byId = Object.fromEntries(diff.map((r) => [r.id, r]));
  near(byId['cie1931-2'].duv, 0, 1e-10, 'cal observer Δu\'v\'');
  near(byId['cie1931-2'].de00, 0, 1e-10, 'cal observer ΔE00');
  assert.equal(byId['cie1931-2'].srgbA.hex, byId['cie1931-2'].srgbB.hex);

  // Judd-Vos 78 经观察者 D65 适应后，不应把坐标偏移渲染成发黄绿（此前未适应时 B 通道掉到 0.85）
  const jvRgb = byId['judd-voss-2'].srgbA.rgb;
  assert.ok(Math.max(...jvRgb) - Math.min(...jvRgb) < 0.05,
    `Judd-Vos 78 适应后应接近中性白，实际 RGB=${jvRgb.map((v) => v.toFixed(3))}`);

  assert.ok(byId['cie2015-10'].duv > 0.005 && byId['cie2015-10'].de00 > 3);
  assert.ok(byId['potera-10'].duv > 0.005 && byId['potera-10'].de00 > 3);
  assert.notEqual(byId['potera-10'].srgbA.hex, byId['potera-10'].srgbB.hex);
});

test('色度学一致性复核：各观察者自身黑体轨迹测 6500 K 黑体精确归零，且多 CMF 等亮度归一与固定 D65 UCS 原点归零', () => {
  const ColourModels = require('../assets/js/colour-models.js');

  // 1. 每个观察者用自身普朗克黑体轨迹测 6500 K 黑体辐射体，均应精确得 6500.0 K / Duv 0（修复 1931 轨迹表导致 Judd-Vos 偏 -133 K 的问题）
  const bb6500 = Array.from({ length: GRID.count }, (_, i) => {
    const wl = GRID.start + i * GRID.step;
    return 1 / (Math.pow(wl / 560, 5) * (Math.exp(1.4388e7 / (wl * 6500)) - 1));
  });
  for (const s of cmfData.sets) {
    const locus = CmfMath.planckianLocus(s, GRID);
    const xyz = CmfMath.integrate(bb6500, s, GRID.step);
    const cd = CmfMath.cctDuv(xyz, locus);
    near(cd.cct, 6500, 0.2, `${s.id} 自身黑体轨迹测 6500 K 黑体`);
    near(cd.duv, 0, 1e-5, `${s.id} 自身黑体轨迹测 6500 K 黑体 Duv`);
  }

  // 2. 单屏多 CMF 等亮度口径 + 固定 D65 UCS 原点严格归零
  const disp = DISP['cinity-x-led'];
  const refObs = SET['cie2015-2'];
  const mc = CmfMath.evaluateMultiCal({
    channels: [disp.r, disp.g, disp.b],
    d65Spd: D65,
    sets: cmfData.sets,
    refObs,
    step: GRID.step
  });
  for (const it of mc.items) {
    near(it.xyz[1], 1.0, 1e-10, `${it.id} 等亮度 Y = 1`);
  }
  const camRef = ColourModels.cam16ucs(
    mc.ref.xyz.map((v) => v * 100),
    mc.ref.xyz.map((v) => v * 100),
    { La: 64, Yb: 20, F: 1, c: 0.69, Nc: 1, Nc16: 1, D: 1 }
  );
  near(camRef[0], 0, 1e-6, 'CAM16-UCS (D=1) ref a′ = 0');
  near(camRef[2], 0, 1e-6, 'CAM16-UCS (D=1) ref b′ = 0');

  const okRef = ColourModels.oklab(mc.ref.xyzD65);
  near(okRef[0], 0, 1e-3, 'Oklab ref a ≈ 0');
  near(okRef[2], 0, 1e-3, 'Oklab ref b ≈ 0');

  const sRef = ColourModels.sucs(mc.ref.xyzD65);
  near(sRef[0], 0, 0.05, 'sUCS ref a ≈ 0');
  near(sRef[2], 0, 0.05, 'sUCS ref b ≈ 0');
});

test('新增实测显示基材（ASUS PG32UCDM 与 Christie CP4455-RGB）：峰值波长、非负性与窄带 OMF', () => {
  function peakWl(arr) {
    let bestI = 0;
    for (let i = 1; i < arr.length; i++) {
      if (arr[i] > arr[bestI]) bestI = i;
    }
    return GRID.start + bestI * GRID.step;
  }

  const pg = DISP['asus-pg32ucdm'];
  assert.equal(pg.kind, 'measured');
  assert.equal(peakWl(pg.r), 638, 'PG32UCDM R peak');
  assert.equal(peakWl(pg.g), 532, 'PG32UCDM G peak');
  assert.equal(peakWl(pg.b), 452, 'PG32UCDM B peak');
  assert.ok(Math.min(...pg.r, ...pg.g, ...pg.b) >= 0, 'PG32UCDM non-negative');

  const cp = DISP['christie-cp4455'];
  assert.equal(cp.kind, 'measured');
  assert.equal(peakWl(cp.r), 636, 'CP4455 R peak');
  assert.equal(peakWl(cp.g), 532, 'CP4455 G peak');
  assert.equal(peakWl(cp.b), 459, 'CP4455 B peak');
  assert.ok(Math.min(...cp.r, ...cp.g, ...cp.b) >= 0, 'CP4455 non-negative');

  // 窄带 RGB 激光（CP4455）对比双层 LCD（HX3110）在 1931→2015 2° 下应产生显著 OMF
  const hx = DISP['sony-hx3110'];
  const omf = CmfMath.evaluate({
    a: [hx.r, hx.g, hx.b],
    b: [cp.r, cp.g, cp.b],
    cal: SET['cie1931-2'],
    obs: SET['cie2015-2'],
    target: [0.3127, 0.3290],
    d65Spd: D65,
    step: GRID.step,
    planck: PLANCK,
  });
  assert.ok(omf.de00 > 1.0, `HX3110 vs CP4455 OMF ΔE2000 应显著 (>1.0)，实际 ${omf.de00.toFixed(3)}`);
});
