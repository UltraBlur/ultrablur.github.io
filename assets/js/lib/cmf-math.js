/*
 * CMF 与观察者同色异谱失效（OMF）纯函数计算库。
 * 网格口径：380–780 nm，步进 1 nm（401 点）。
 * 浏览器端挂在 window.CmfMath，Node 测试直接 require()。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CmfMath = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function integrate(spd, set, step) {
    if (!step) step = 1;
    var X = 0, Y = 0, Z = 0;
    var n = Math.min(spd.length, set.x.length);
    for (var i = 0; i < n; i++) {
      var s = spd[i];
      if (!s) continue;
      X += s * set.x[i];
      Y += s * set.y[i];
      Z += s * set.z[i];
    }
    return [X * step, Y * step, Z * step];
  }

  function xyOf(xyz) {
    var s = xyz[0] + xyz[1] + xyz[2];
    if (s <= 1e-12) return [0, 0];
    return [xyz[0] / s, xyz[1] / s];
  }

  function xyzFromXy(x, y, Y) {
    if (Y === undefined) Y = 1;
    if (y <= 1e-12) return [0, 0, 0];
    return [(x / y) * Y, Y, ((1 - x - y) / y) * Y];
  }

  /* CIE 1976 UCS (u', v') */
  function uv76(xyz) {
    var d = xyz[0] + 15 * xyz[1] + 3 * xyz[2];
    if (d <= 1e-12) return [0, 0];
    return [(4 * xyz[0]) / d, (9 * xyz[1]) / d];
  }

  /* CIE 1960 UCS (u, v)，其中 v' = 1.5 * v */
  function uv60(xyz) {
    var d = xyz[0] + 15 * xyz[1] + 3 * xyz[2];
    if (d <= 1e-12) return [0, 0];
    return [(4 * xyz[0]) / d, (6 * xyz[1]) / d];
  }

  /* 3x3 线性方程组求解（列主元高斯消去） */
  function solve3x3(M, b) {
    var A = [
      [M[0][0], M[0][1], M[0][2], b[0]],
      [M[1][0], M[1][1], M[1][2], b[1]],
      [M[2][0], M[2][1], M[2][2], b[2]]
    ];
    for (var col = 0; col < 3; col++) {
      var pivot = col;
      var maxVal = Math.abs(A[col][col]);
      for (var r = col + 1; r < 3; r++) {
        if (Math.abs(A[r][col]) > maxVal) {
          maxVal = Math.abs(A[r][col]);
          pivot = r;
        }
      }
      if (maxVal < 1e-14) return null;
      if (pivot !== col) {
        var tmp = A[col];
        A[col] = A[pivot];
        A[pivot] = tmp;
      }
      for (var r2 = col + 1; r2 < 3; r2++) {
        var f = A[r2][col] / A[col][col];
        for (var c = col; c < 4; c++) A[r2][c] -= f * A[col][c];
      }
    }
    var x = [0, 0, 0];
    for (var i = 2; i >= 0; i--) {
      var sum = A[i][3];
      for (var j = i + 1; j < 3; j++) sum -= A[i][j] * x[j];
      x[i] = sum / A[i][i];
    }
    return x;
  }

  function displayMatrix(channels, set, step) {
    var r = integrate(channels[0], set, step);
    var g = integrate(channels[1], set, step);
    var b = integrate(channels[2], set, step);
    return [
      [r[0], g[0], b[0]],
      [r[1], g[1], b[1]],
      [r[2], g[2], b[2]]
    ];
  }

  function combineSpd(channels, w) {
    var n = channels[0].length;
    var out = new Array(n);
    for (var i = 0; i < n; i++) {
      out[i] = w[0] * channels[0][i] + w[1] * channels[1][i] + w[2] * channels[2][i];
    }
    return out;
  }

  /* 高斯叠加模型生成 RGB 光谱 shape */
  function shapesFromModel(model, grid) {
    var n = grid.count;
    var start = grid.start;
    var step = grid.step;
    var k = 2 * Math.sqrt(2 * Math.log(2));
    function build(peaks) {
      var arr = new Array(n);
      for (var i = 0; i < n; i++) {
        var lam = start + i * step;
        var sum = 0;
        for (var p = 0; p < peaks.length; p++) {
          var mu = peaks[p][0];
          var fwhm = Math.max(1, peaks[p][1]);
          var amp = peaks[p][2] === undefined ? 1 : peaks[p][2];
          var d = (lam - mu) / (fwhm / k);
          sum += amp * Math.exp(-0.5 * d * d);
        }
        arr[i] = sum;
      }
      return arr;
    }
    return [build(model.r), build(model.g), build(model.b)];
  }

  /* 将 [r, g, b] 各自乘常系数，使等驱动 (1,1,1) 在 set 下精确给出 targetXYZ */
  function normaliseShapes(shapes, set, targetXYZ, step) {
    var M = displayMatrix(shapes, set, step);
    var w = solve3x3(M, targetXYZ);
    if (!w || w[0] <= 0 || w[1] <= 0 || w[2] <= 0) return null;
    return [
      shapes[0].map(function (v) { return v * w[0]; }),
      shapes[1].map(function (v) { return v * w[1]; }),
      shapes[2].map(function (v) { return v * w[2]; })
    ];
  }

  /* 光谱轨迹：返回 { lam, xy: [x, y], u: u1960, v: v1960 } */
  function locus(set, grid, minLam, maxLam, stepLam) {
    if (!minLam) minLam = grid.start;
    if (!maxLam) maxLam = grid.end;
    if (!stepLam) stepLam = grid.step;
    var pts = [];
    for (var lam = minLam; lam <= maxLam; lam += stepLam) {
      var idx = Math.round((lam - grid.start) / grid.step);
      if (idx < 0 || idx >= set.x.length) continue;
      var xyz = [set.x[idx], set.y[idx], set.z[idx]];
      if (xyz[0] + xyz[1] + xyz[2] < 1e-6) continue;
      var xy = xyOf(xyz);
      var uv = uv60(xyz);
      pts.push({ lam: lam, xy: xy, u: uv[0], v: uv[1] });
    }
    return pts;
  }

  /* CIE L*a*b* 与 CIEDE2000 (Sharma et al. 2005) */
  function fLab(t) {
    var eps = 216 / 24389;
    var kappa = 24389 / 27;
    return t > eps ? Math.cbrt(t) : (kappa * t + 16) / 116;
  }

  function xyzToLab(xyz, whiteXYZ) {
    var fx = fLab(xyz[0] / whiteXYZ[0]);
    var fy = fLab(xyz[1] / whiteXYZ[1]);
    var fz = fLab(xyz[2] / whiteXYZ[2]);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  function deltaE2000(lab1, lab2) {
    var L1 = lab1[0], a1 = lab1[1], b1 = lab1[2];
    var L2 = lab2[0], a2 = lab2[1], b2 = lab2[2];
    var deg2rad = Math.PI / 180;
    var rad2deg = 180 / Math.PI;

    var C1 = Math.hypot(a1, b1);
    var C2 = Math.hypot(a2, b2);
    var Cbar = 0.5 * (C1 + C2);
    var Cbar7 = Math.pow(Cbar, 7);
    var G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));

    var a1p = (1 + G) * a1;
    var a2p = (1 + G) * a2;
    var C1p = Math.hypot(a1p, b1);
    var C2p = Math.hypot(a2p, b2);

    function hp(ap, b) {
      if (Math.abs(ap) < 1e-12 && Math.abs(b) < 1e-12) return 0;
      var h = Math.atan2(b, ap) * rad2deg;
      return h >= 0 ? h : h + 360;
    }

    var h1p = hp(a1p, b1);
    var h2p = hp(a2p, b2);

    var dLp = L2 - L1;
    var dCp = C2p - C1p;
    var dhp = 0;
    if (C1p * C2p !== 0) {
      var dh = h2p - h1p;
      if (dh > 180) dhp = dh - 360;
      else if (dh < -180) dhp = dh + 360;
      else dhp = dh;
    }
    var dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(0.5 * dhp * deg2rad);

    var Lbarp = 0.5 * (L1 + L2);
    var Cbarp = 0.5 * (C1p + C2p);
    var hbarp;
    if (C1p * C2p === 0) hbarp = h1p + h2p;
    else if (Math.abs(h1p - h2p) <= 180) hbarp = 0.5 * (h1p + h2p);
    else if (h1p + h2p < 360) hbarp = 0.5 * (h1p + h2p + 360);
    else hbarp = 0.5 * (h1p + h2p - 360);

    var T = 1
      - 0.17 * Math.cos((hbarp - 30) * deg2rad)
      + 0.24 * Math.cos((2 * hbarp) * deg2rad)
      + 0.32 * Math.cos((3 * hbarp + 6) * deg2rad)
      - 0.20 * Math.cos((4 * hbarp - 63) * deg2rad);

    var dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
    var Cbarp7 = Math.pow(Cbarp, 7);
    var RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + Math.pow(25, 7)));
    var L50sq = Math.pow(Lbarp - 50, 2);
    var SL = 1 + (0.015 * L50sq) / Math.sqrt(20 + L50sq);
    var SC = 1 + 0.045 * Cbarp;
    var SH = 1 + 0.015 * Cbarp * T;
    var RT = -Math.sin(2 * dTheta * deg2rad) * RC;

    var termL = dLp / SL;
    var termC = dCp / SC;
    var termH = dHp / SH;
    return Math.sqrt(termL * termL + termC * termC + termH * termH + RT * termC * termH);
  }

  /* 按指定观察者 CMF 用普朗克辐射公式 (CIE 15:2018 c2 = 1.4388e-2 m·K) 生成黑体轨迹 [T, u1960, v1960] */
  function planckianLocus(set, grid) {
    var start = (grid && grid.start) || 380;
    var step = (grid && grid.step) || 1;
    var n = set.x.length;
    var c2 = 1.4388e7; // nm·K
    var lam5 = new Array(n);
    for (var i = 0; i < n; i++) {
      var lam = start + i * step;
      lam5[i] = Math.pow(lam / 560, 5);
    }
    var out = [];
    for (var m = 40; m <= 660; m += 2) {
      var T = 1e6 / m;
      var X = 0, Y = 0, Z = 0;
      for (var j = 0; j < n; j++) {
        var wl = start + j * step;
        var ex = c2 / (wl * T);
        var rad = ex > 700 ? 0 : 1 / (lam5[j] * (Math.exp(ex) - 1));
        X += rad * set.x[j];
        Y += rad * set.y[j];
        Z += rad * set.z[j];
      }
      var uv = uv60([X, Y, Z]);
      out.push([T, uv[0], uv[1]]);
    }
    return out;
  }

  /* 在 Planckian 表 [T, u1960, v1960] 上用线段投影求精确最近点 CCT 与带符号 Duv */
  function cctDuv(xyz, planckian) {
    if (!planckian || planckian.length < 2) return { cct: NaN, duv: NaN };
    var uv = uv60(xyz);
    var u0 = uv[0], v0 = uv[1];
    var bestD2 = Infinity;
    var bestCct = planckian[0][0];
    var bestDuv = 0;

    for (var i = 0; i < planckian.length - 1; i++) {
      var p1 = planckian[i];
      var p2 = planckian[i + 1];
      var du = p2[1] - p1[1];
      var dv = p2[2] - p1[2];
      var len2 = du * du + dv * dv;
      var t = len2 > 1e-18 ? ((u0 - p1[1]) * du + (v0 - p1[2]) * dv) / len2 : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      var pu = p1[1] + t * du;
      var pv = p1[2] + t * dv;
      var d2 = (u0 - pu) * (u0 - pu) + (v0 - pv) * (v0 - pv);
      if (d2 < bestD2) {
        bestD2 = d2;
        // mired 线性插值比 T 线性插值更精确
        var m1 = 1e6 / p1[0];
        var m2 = 1e6 / p2[0];
        bestCct = 1e6 / (m1 + t * (m2 - m1));
        var dist = Math.sqrt(d2);
        // p1->p2 为 mired 增大（高温到低温，沿 +u 方向）；cross > 0 表示在轨迹上方（偏绿，+Duv）
        var cross = du * (v0 - pv) - dv * (u0 - pu);
        bestDuv = cross >= 0 ? dist : -dist;
      }
    }
    return { cct: bestCct, duv: bestDuv };
  }

  function calibratePair(chA, chB, cal, targetXy, step) {
    var targetXYZ = xyzFromXy(targetXy[0], targetXy[1], 1);
    var mA = displayMatrix(chA, cal, step);
    var mB = displayMatrix(chB, cal, step);
    var wARaw = solve3x3(mA, targetXYZ) || [0, 0, 0];
    var wBRaw = solve3x3(mB, targetXYZ) || [0, 0, 0];

    var outA = wARaw[0] < -1e-6 || wARaw[1] < -1e-6 || wARaw[2] < -1e-6;
    var outB = wBRaw[0] < -1e-6 || wBRaw[1] < -1e-6 || wBRaw[2] < -1e-6;
    var wA = outA ? [Math.max(0, wARaw[0]), Math.max(0, wARaw[1]), Math.max(0, wARaw[2])] : wARaw;
    var wB = outB ? [Math.max(0, wBRaw[0]), Math.max(0, wBRaw[1]), Math.max(0, wBRaw[2])] : wBRaw;

    return {
      wA: wA,
      wB: wB,
      outA: outA,
      outB: outB,
      spdA: combineSpd(chA, wA),
      spdB: combineSpd(chB, wB)
    };
  }

  /* 完整 OMF 评估（与 tool-cmf.js 接口一致） */
  function evaluate(opts) {
    var chA = opts.a;
    var chB = opts.b;
    var cal = opts.cal;
    var obs = opts.obs;
    var targetXy = opts.target;
    var planckian = opts.planckian;
    var step = opts.step || 1;

    var pair = calibratePair(chA, chB, cal, targetXy, step);
    var spdAClamped = pair.spdA;
    var spdBClamped = pair.spdB;

    var xyzAObs = integrate(spdAClamped, obs, step);
    var xyzBObs = integrate(spdBClamped, obs, step);
    var xyA = xyOf(xyzAObs);
    var xyB = xyOf(xyzBObs);
    var uvA = uv76(xyzAObs);
    var uvB = uv76(xyzBObs);
    var duv = Math.hypot(uvB[0] - uvA[0], uvB[1] - uvA[1]);
    var dxy = [xyB[0] - xyA[0], xyB[1] - xyA[1]];

    var labA = xyzToLab(xyzAObs, xyzAObs);
    var labB = xyzToLab(xyzBObs, xyzAObs);
    var de00 = deltaE2000(labA, labB);

    var cA = cctDuv(xyzAObs, planckian);
    var cB = cctDuv(xyzBObs, planckian);

    /* 替代白点：在 obs 下令 B 匹配 A 的 xyzAObs，再反查在 cal 仪器下的 xy */
    var alt = null;
    var mBObs = displayMatrix(chB, obs, step);
    var wAltRaw = solve3x3(mBObs, xyzAObs);
    if (wAltRaw) {
      var altOog = wAltRaw[0] < -1e-6 || wAltRaw[1] < -1e-6 || wAltRaw[2] < -1e-6;
      var wAlt = altOog ? [Math.max(0, wAltRaw[0]), Math.max(0, wAltRaw[1]), Math.max(0, wAltRaw[2])] : wAltRaw;
      var altSpd = combineSpd(chB, wAlt);
      var altCalXyz = integrate(altSpd, cal, step);
      var altCalXy = xyOf(altCalXyz);
      alt = {
        xyz: altCalXyz,
        xy: altCalXy,
        dxy: [altCalXy[0] - targetXy[0], altCalXy[1] - targetXy[1]],
        w: wAlt,
        outOfGamut: altOog
      };
    }

    return {
      spdAClamped: spdAClamped,
      spdBClamped: spdBClamped,
      wA: pair.wA,
      wB: pair.wB,
      outA: pair.outA,
      outB: pair.outB,
      xyzAObs: xyzAObs,
      xyzBObs: xyzBObs,
      xyA: xyA,
      xyB: xyB,
      uvA: uvA,
      uvB: uvB,
      duv: duv,
      dxy: dxy,
      de00: de00,
      cctA: cA.cct,
      cctB: cB.cct,
      dcct: cB.cct - cA.cct,
      duvA: cA.duv,
      duvB: cB.duv,
      dduv: cB.duv - cA.duv,
      alt: alt
    };
  }

  /*
   * 单屏多 CMF 校准到 D65（等亮度 Y = 1 纯色度口径）：
   * 用每套 CMF c 积分 d65Spd 并归一至 Y=1 作为该观察者下的 D65 目标，
   * 求解显示 RGB 驱动后在 refObs 下积分并归一至 Y=1，保证表格 ΔE00、
   * 2D UCS 平面切片与下方大色块预览墙处于同一等亮度口径，同时保留 yRatio 记录相对亮度比。
   */
  function evaluateMultiCal(opts) {
    var channels = opts.channels;
    var d65Spd = opts.d65Spd;
    var sets = opts.sets;
    var refObs = opts.refObs;
    var step = opts.step || 1;

    var refRaw = integrate(d65Spd, refObs, step);
    var refScale = refRaw[1] > 1e-12 ? 1 / refRaw[1] : 1;
    var refXyz = [refRaw[0] * refScale, refRaw[1] * refScale, refRaw[2] * refScale];
    var refXy = xyOf(refXyz);
    var refUv = uv76(refXyz);
    var refLab = xyzToLab(refXyz, refXyz);

    /* 把 refObs 下的真实 D65 分别映射到 CIE 1931 D65（供固定 D65 的 UCS 空间使用）与 sRGB 白点 */
    var catTo1931 = vonKriesMatrix(refXyz, D65_1931_XYZ);
    var catToSrgb = vonKriesMatrix(refXyz, D65_SRGB_W);
    function toLinSrgb(xyz) {
      var a = mul3v(catToSrgb, xyz);
      return [
        SRGB_M[0] * a[0] + SRGB_M[1] * a[1] + SRGB_M[2] * a[2],
        SRGB_M[3] * a[0] + SRGB_M[4] * a[1] + SRGB_M[5] * a[2],
        SRGB_M[6] * a[0] + SRGB_M[7] * a[1] + SRGB_M[8] * a[2]
      ];
    }

    var rawItems = sets.map(function (c) {
      var tgtRaw = integrate(d65Spd, c, step);
      var tScale = tgtRaw[1] > 1e-12 ? 1 / tgtRaw[1] : 1;
      var targetXYZ = [tgtRaw[0] * tScale, tgtRaw[1] * tScale, tgtRaw[2] * tScale];

      var M = displayMatrix(channels, c, step);
      var wRaw = solve3x3(M, targetXYZ) || [0, 0, 0];
      var outOfGamut = wRaw[0] < -1e-6 || wRaw[1] < -1e-6 || wRaw[2] < -1e-6;
      var w = outOfGamut ? [Math.max(0, wRaw[0]), Math.max(0, wRaw[1]), Math.max(0, wRaw[2])] : wRaw;
      var spd = combineSpd(channels, w);

      var xyzRaw = integrate(spd, refObs, step);
      var yRatio = xyzRaw[1];
      var yNorm = yRatio > 1e-12 ? 1 / yRatio : 1;
      var xyzNorm = [xyzRaw[0] * yNorm, xyzRaw[1] * yNorm, xyzRaw[2] * yNorm];
      var xy = xyOf(xyzNorm);
      var uv = uv76(xyzNorm);
      var de00 = deltaE2000(xyzToLab(xyzNorm, refXyz), refLab);
      var duv = Math.hypot(uv[0] - refUv[0], uv[1] - refUv[1]);

      return {
        id: c.id,
        set: c,
        w: w,
        outOfGamut: outOfGamut,
        yRatio: yRatio,
        xyzRaw: xyzRaw,
        xyz: xyzNorm,
        xyzD65: mul3v(catTo1931, xyzNorm),
        xy: xy,
        uv: uv,
        de00: de00,
        duv: duv
      };
    });

    var maxCh = 1;
    var refLin = toLinSrgb(refXyz);
    maxCh = Math.max(maxCh, refLin[0], refLin[1], refLin[2]);
    rawItems.forEach(function (it) {
      var lin = toLinSrgb(it.xyz);
      maxCh = Math.max(maxCh, lin[0], lin[1], lin[2]);
    });
    var peakScale = 1 / maxCh;

    function encodeAdapted(xyz) {
      var a = mul3v(catToSrgb, xyz);
      return xyzAbsToSrgb([a[0] * peakScale, a[1] * peakScale, a[2] * peakScale]);
    }

    var refSrgb = encodeAdapted(refXyz);
    var items = rawItems.map(function (it) {
      return {
        id: it.id,
        set: it.set,
        w: it.w,
        outOfGamut: it.outOfGamut,
        yRatio: it.yRatio,
        xyzRaw: it.xyzRaw,
        xyz: it.xyz,
        xyzD65: it.xyzD65,
        xy: it.xy,
        uv: it.uv,
        de00: it.de00,
        duv: it.duv,
        srgb: encodeAdapted(it.xyz)
      };
    });

    return {
      ref: { xyz: refXyz, xyzD65: D65_1931_XYZ, xy: refXy, uv: refUv, srgb: refSrgb },
      items: items
    };
  }

  /*
   * 把同一观察者 obs 下的两块待比色 (xyzA, xyzB) 经该观察者的参考白 refObsXyz
   * 适应到 sRGB D65 白点，再按两者最大线性通道统一归一到 1.0，消除 CMF 坐标系偏色与发灰。
   */
  function srgbPreviewPair(xyzA, xyzB, refObsXyz) {
    var kA = xyzA[1] > 1e-12 ? 1 / xyzA[1] : 1;
    var aN = [xyzA[0] * kA, xyzA[1] * kA, xyzA[2] * kA];
    var bN = [xyzB[0] * kA, xyzB[1] * kA, xyzB[2] * kA];
    var refW = refObsXyz || aN;
    var cat = vonKriesMatrix(refW, D65_SRGB_W);
    var aAd = mul3v(cat, aN);
    var bAd = mul3v(cat, bN);
    function linMax(v) {
      var r = SRGB_M[0] * v[0] + SRGB_M[1] * v[1] + SRGB_M[2] * v[2];
      var g = SRGB_M[3] * v[0] + SRGB_M[4] * v[1] + SRGB_M[5] * v[2];
      var b = SRGB_M[6] * v[0] + SRGB_M[7] * v[1] + SRGB_M[8] * v[2];
      return Math.max(r, g, b);
    }
    var peak = 1 / Math.max(1, linMax(aAd), linMax(bAd));
    return {
      srgbA: xyzAbsToSrgb([aAd[0] * peak, aAd[1] * peak, aAd[2] * peak]),
      srgbB: xyzAbsToSrgb([bAd[0] * peak, bAd[1] * peak, bAd[2] * peak])
    };
  }

  /*
   * 双屏跨 CMF 白色色差：
   * 按 cal 将 A 与 B 校准到 target，然后在 sets 的每套观察者下计算
   * xyzA、xyzB、Δu'v'、ΔE00（以 xyzA 为参考白），以及经观察者 D65 适应并峰值归一的 sRGB 预览。
   */
  function evaluateWhiteAcrossObs(opts) {
    var chA = opts.a;
    var chB = opts.b;
    var cal = opts.cal;
    var sets = opts.sets;
    var targetXy = opts.target;
    var d65Spd = opts.d65Spd;
    var step = opts.step || 1;

    var pair = calibratePair(chA, chB, cal, targetXy, step);

    return sets.map(function (obs) {
      var xyzA = integrate(pair.spdA, obs, step);
      var xyzB = integrate(pair.spdB, obs, step);
      var uvA = uv76(xyzA);
      var uvB = uv76(xyzB);
      var duv = Math.hypot(uvB[0] - uvA[0], uvB[1] - uvA[1]);
      var de00 = deltaE2000(xyzToLab(xyzA, xyzA), xyzToLab(xyzB, xyzA));

      var preview = srgbPreviewPair(xyzA, xyzB);

      return {
        id: obs.id,
        obs: obs,
        xyzA: xyzA,
        xyzB: xyzB,
        xyA: xyOf(xyzA),
        xyB: xyOf(xyzB),
        uvA: uvA,
        uvB: uvB,
        duv: duv,
        de00: de00,
        srgbA: preview.srgbA,
        srgbB: preview.srgbB
      };
    });
  }

  /*
   * XYZ → 显示器预览色（默认 sRGB，D65 白）。
   * 亮度只归一一次：把 XYZ 的 Y 缩到目标参考亮度 Y0（默认 0.5），再走 sRGB 矩阵与
   * gamma。clipped 表示该色超出 sRGB 色域（预览只能 clamp，方向仍有意义）。
   */
  var SRGB_M = [3.2406, -1.5372, -0.4986,
    -0.9689, 1.8758, 0.0415,
    0.0557, -0.2040, 1.0570];
  var SRGB_TO_XYZ = [
    [0.4124564, 0.3575761, 0.1804375],
    [0.2126729, 0.7151522, 0.0721750],
    [0.0193339, 0.1191920, 0.9503041]
  ];
  var BRADFORD = [
    [0.8951, 0.2664, -0.1614],
    [-0.7502, 1.7135, 0.0367],
    [0.0389, -0.0685, 1.0296]
  ];
  var BRADFORD_INV = [
    [0.9869929, -0.1470543, 0.1599627],
    [0.4323053, 0.5183603, 0.0492912],
    [-0.0085287, 0.0400428, 0.9684867]
  ];
  var D65_SRGB_W = [0.95047, 1.0, 1.08883];
  var D65_1931_XYZ = xyzFromXy(0.3127, 0.3290, 1);

  function mul3v(M, v) {
    return [
      M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
      M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
      M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2]
    ];
  }

  function mul3m(A, B) {
    var C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (var i = 0; i < 3; i++) {
      for (var j = 0; j < 3; j++) {
        C[i][j] = A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j];
      }
    }
    return C;
  }

  function inv3(M) {
    var c0 = solve3x3(M, [1, 0, 0]);
    var c1 = solve3x3(M, [0, 1, 0]);
    var c2 = solve3x3(M, [0, 0, 1]);
    if (!c0 || !c1 || !c2) return null;
    return [
      [c0[0], c1[0], c2[0]],
      [c0[1], c1[1], c2[1]],
      [c0[2], c1[2], c2[2]]
    ];
  }

  /* Bradford / von Kries 色适应矩阵：把 srcWhite 适应到 dstWhite */
  function vonKriesMatrix(srcWhite, dstWhite) {
    var s = mul3v(BRADFORD, srcWhite);
    var d = mul3v(BRADFORD, dstWhite);
    var diag = [
      [d[0] / (s[0] || 1), 0, 0],
      [0, d[1] / (s[1] || 1), 0],
      [0, 0, d[2] / (s[2] || 1)]
    ];
    return mul3m(BRADFORD_INV, mul3m(diag, BRADFORD));
  }

  function xyzAbsToSrgb(xyz) {
    var lin = [
      SRGB_M[0] * xyz[0] + SRGB_M[1] * xyz[1] + SRGB_M[2] * xyz[2],
      SRGB_M[3] * xyz[0] + SRGB_M[4] * xyz[1] + SRGB_M[5] * xyz[2],
      SRGB_M[6] * xyz[0] + SRGB_M[7] * xyz[1] + SRGB_M[8] * xyz[2]
    ];
    var clipped = lin.some(function (v) { return v < -1e-4 || v > 1 + 1e-4; });
    var rgb = lin.map(function (v) {
      var c = Math.max(0, Math.min(1, v));
      return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    });
    function hex(n) {
      var h = Math.round(Math.max(0, Math.min(1, n)) * 255).toString(16);
      return h.length < 2 ? '0' + h : h;
    }
    return {
      rgb: rgb,
      hex: '#' + hex(rgb[0]) + hex(rgb[1]) + hex(rgb[2]),
      clipped: clipped
    };
  }

  function srgbPreview(xyz, Y0) {
    var y = Y0 === undefined ? 0.5 : Y0;
    var k = y / (xyz[1] || 1);
    return xyzAbsToSrgb([xyz[0] * k, xyz[1] * k, xyz[2] * k]);
  }

  /* ColorChecker Classic 24 色（CIE D65 / 1931 2° 标准 xyY，Pascale 2006 / BabelColor） */
  var CC24 = [
    ['Dark Skin', '深肤色', 0.4002, 0.3504, 0.1005],
    ['Light Skin', '浅肤色', 0.3773, 0.3446, 0.3582],
    ['Blue Sky', '天蓝', 0.2470, 0.2514, 0.1933],
    ['Foliage', '叶绿', 0.3372, 0.4220, 0.1329],
    ['Blue Flower', '紫蓝花', 0.2651, 0.2400, 0.2427],
    ['Bluish Green', '青绿', 0.2608, 0.3430, 0.4306],
    ['Orange', '橙', 0.5060, 0.4070, 0.3005],
    ['Purplish Blue', '紫蓝', 0.2110, 0.1750, 0.1200],
    ['Moderate Red', '中红', 0.4533, 0.3058, 0.1977],
    ['Purple', '紫', 0.2845, 0.2020, 0.0656],
    ['Yellow Green', '黄绿', 0.3800, 0.4887, 0.4429],
    ['Orange Yellow', '橙黄', 0.4729, 0.4375, 0.4306],
    ['Blue', '蓝', 0.1866, 0.1285, 0.0611],
    ['Green', '绿', 0.3046, 0.4782, 0.2339],
    ['Red', '红', 0.5385, 0.3129, 0.1200],
    ['Yellow', '黄', 0.4480, 0.4703, 0.5910],
    ['Magenta', '品红', 0.3635, 0.2325, 0.1977],
    ['Cyan', '青', 0.1958, 0.2519, 0.1977],
    ['White 9.5', '白 9.5', 0.3101, 0.3163, 0.9001],
    ['Neutral 8', '灰 8', 0.3101, 0.3163, 0.5910],
    ['Neutral 6.5', '灰 6.5', 0.3101, 0.3163, 0.3620],
    ['Neutral 5', '灰 5', 0.3101, 0.3163, 0.1977],
    ['Neutral 3.5', '灰 3.5', 0.3101, 0.3163, 0.0900],
    ['Black 2', '黑 2', 0.3101, 0.3163, 0.0313]
  ];

  /*
   * 色域内多色块 OMF 分析（呼应 Tomita & Shiga 2025 与 Trumpy et al. 2023）：
   * - 返回 ColorChecker 24 色劈半色块（A vs B 的感知颜色 + ΔE00 + 彩度 C*）
   * - 返回 sRGB 6×6×6 网格 215 个色点的 (chroma C*, ΔE00, hex) 散点与统计
   * - adapt=false: 并排对比（无适应）；adapt=true: von Kries 单屏白点适应
   */
  function evaluateField(opts) {
    var chA = opts.a;
    var chB = opts.b;
    var cal = opts.cal;
    var obs = opts.obs;
    var step = opts.step || 1;
    var adapt = !!opts.adapt;

    var mAcal = displayMatrix(chA, cal, step);
    var mBcal = displayMatrix(chB, cal, step);
    var mAobs = displayMatrix(chA, obs, step);
    var mBobs = displayMatrix(chB, obs, step);
    var invAcal = inv3(mAcal);
    var invBcal = inv3(mBcal);
    if (!invAcal || !invBcal) return null;

    var tgtXy = opts.target || [0.3127, 0.3290];
    var targetWhite = xyzFromXy(tgtXy[0], tgtXy[1], 1);
    /* 将以 CIE 1931 D65 定义的 CC24 / sRGB 样本白点对齐到当前标定目标白点（1931 D65 下为单位阵） */
    var cat1931ToCal = vonKriesMatrix(D65_1931_XYZ, targetWhite);
    var tA = mul3m(mAobs, invAcal);
    var tB = mul3m(mBobs, invBcal);

    var wAobs = mul3v(tA, targetWhite);
    var wBobs = mul3v(tB, targetWhite);
    /* 单屏适应：将 B 的白点通过 von Kries 适应到 A 的白点 */
    var mAdaptB = adapt ? vonKriesMatrix(wBobs, wAobs) : null;
    /* 用于在当前 sRGB 屏上渲染相对色偏预览（把 A 的观察者白点映射到 sRGB D65） */
    var mToSrgbD65 = vonKriesMatrix(wAobs, D65_SRGB_W);

    function evalOne(xyz1931) {
      var xyzCal = mul3v(cat1931ToCal, xyz1931);
      var wA = mul3v(invAcal, xyzCal);
      var wB = mul3v(invBcal, xyzCal);
      var wAc = [Math.max(0, wA[0]), Math.max(0, wA[1]), Math.max(0, wA[2])];
      var wBc = [Math.max(0, wB[0]), Math.max(0, wB[1]), Math.max(0, wB[2])];
      var xA = mul3v(mAobs, wAc);
      var xB = mul3v(mBobs, wBc);
      if (mAdaptB) xB = mul3v(mAdaptB, xB);
      var labA = xyzToLab(xA, wAobs);
      var labB = xyzToLab(xB, wAobs);
      var de = deltaE2000(labA, labB);
      var chroma = Math.hypot(labA[1], labA[2]);
      return { xA: xA, xB: xB, de: de, chroma: chroma };
    }

    var patches = CC24.map(function (p) {
      var xyzCal = xyzFromXy(p[2], p[3], p[4]);
      var ev = evalOne(xyzCal);
      return {
        en: p[0],
        zh: p[1],
        de: ev.de,
        chroma: ev.chroma,
        hexA: xyzAbsToSrgb(mul3v(mToSrgbD65, ev.xA)).hex,
        hexB: xyzAbsToSrgb(mul3v(mToSrgbD65, ev.xB)).hex
      };
    });

    /* sRGB 6×6×6 网格采样（215 个非黑点），用于 ΔE00 vs 彩度 C* 散点图 */
    var scatter = [];
    var levels = [0, 0.2, 0.4, 0.6, 0.8, 1.0];
    function srgbToLin(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    for (var ir = 0; ir < levels.length; ir++) {
      for (var ig = 0; ig < levels.length; ig++) {
        for (var ib = 0; ib < levels.length; ib++) {
          if (ir === 0 && ig === 0 && ib === 0) continue;
          var sr = levels[ir], sg = levels[ig], sb = levels[ib];
          var xyzCal = mul3v(SRGB_TO_XYZ, [srgbToLin(sr), srgbToLin(sg), srgbToLin(sb)]);
          var ev = evalOne(xyzCal);
          var hx = '#' + [sr, sg, sb].map(function (v) {
            var h = Math.round(v * 255).toString(16);
            return h.length < 2 ? '0' + h : h;
          }).join('');
          scatter.push({ chroma: ev.chroma, de: ev.de, hex: hx });
        }
      }
    }

    var des = scatter.map(function (p) { return p.de; }).sort(function (a, b) { return a - b; });
    var sumDe = 0, lowSum = 0, lowN = 0, hiSum = 0, hiN = 0;
    scatter.forEach(function (p) {
      sumDe += p.de;
      if (p.chroma < 25) { lowSum += p.de; lowN++; }
      else if (p.chroma >= 50) { hiSum += p.de; hiN++; }
    });

    return {
      patches: patches,
      scatter: scatter,
      stats: {
        mean: sumDe / scatter.length,
        p95: des[Math.min(des.length - 1, Math.floor(des.length * 0.95))],
        max: des[des.length - 1],
        lowMean: lowN ? lowSum / lowN : 0,
        hiMean: hiN ? hiSum / hiN : 0
      }
    };
  }

  /*
   * ---------------- 研究数据集支持（观察者个体 / 分类 / 生理族） ----------------
   * 这几个函数都是纯函数，浏览器与 Node 测试共用。
   */

  /* Fritsch–Carlson 单调三次插值的斜率（端点用三点公式并做保单调钳位） */
  function pchipSlopes(xs, ys) {
    var n = xs.length;
    var m = new Array(n);
    if (n === 1) { m[0] = 0; return m; }
    if (n === 2) {
      var d0 = (ys[1] - ys[0]) / (xs[1] - xs[0]);
      m[0] = d0; m[1] = d0;
      return m;
    }
    var h = new Array(n - 1);
    var d = new Array(n - 1);
    for (var i = 0; i < n - 1; i++) {
      h[i] = xs[i + 1] - xs[i];
      d[i] = (ys[i + 1] - ys[i]) / h[i];
    }
    function endpoint(h0, h1, d0v, d1v) {
      var v = ((2 * h0 + h1) * d0v - h0 * d1v) / (h0 + h1);
      if (v * d0v <= 0) return 0;
      if (d0v * d1v < 0 && Math.abs(v) > Math.abs(3 * d0v)) return 3 * d0v;
      return v;
    }
    m[0] = endpoint(h[0], h[1], d[0], d[1]);
    m[n - 1] = endpoint(h[n - 2], h[n - 3], d[n - 2], d[n - 3]);
    for (var j = 1; j < n - 1; j++) {
      if (d[j - 1] * d[j] <= 0) {
        m[j] = 0;
      } else {
        var w1 = 2 * h[j] + h[j - 1];
        var w2 = h[j] + 2 * h[j - 1];
        m[j] = (w1 + w2) / (w1 / d[j - 1] + w2 / d[j]);
      }
    }
    return m;
  }

  /* 在区间 [xs[k], xs[k+1]] 上做三次 Hermite 求值 */
  function hermite(xs, ys, m, x) {
    var n = xs.length;
    var lo = 0, hi = n - 1;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    while (hi - lo > 1) {
      var mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid; else hi = mid;
    }
    var h = xs[hi] - xs[lo];
    var t = (x - xs[lo]) / h;
    var t2 = t * t, t3 = t2 * t;
    var h00 = 2 * t3 - 3 * t2 + 1;
    var h10 = t3 - 2 * t2 + t;
    var h01 = -2 * t3 + 3 * t2;
    var h11 = t3 - t2;
    return h00 * ys[lo] + h10 * h * m[lo] + h01 * ys[hi] + h11 * h * m[hi];
  }

  /*
   * 把任意步进的观察者 {x,y,z} 重采样到标准 1 nm 网格。
   * 同一网格时零拷贝直接返回；范围外补 0（不外推）。
   * 5 nm 存储 → 1 nm 使用时，三条 CMF 都是平滑曲线，PCHIP 的插值误差远小于
   * 与 3 nm 窄带 SPD 积分带来的量级差异（见 tests/cmf-datasets.test.mjs 的断言）。
   */
  function resampleCmf(set, srcGrid, dstGrid) {
    if (!set) return null;
    if (srcGrid && dstGrid &&
      srcGrid.step === dstGrid.step &&
      srcGrid.start === dstGrid.start &&
      srcGrid.count === dstGrid.count) {
      return set;
    }
    var nSrc = set.x.length;
    var xs = new Array(nSrc);
    for (var i = 0; i < nSrc; i++) xs[i] = srcGrid.start + i * srcGrid.step;
    var out = {
      x: new Array(dstGrid.count),
      y: new Array(dstGrid.count),
      z: new Array(dstGrid.count)
    };
    var src = [set.x, set.y, set.z];
    var dst = [out.x, out.y, out.z];
    for (var c = 0; c < 3; c++) {
      var m = pchipSlopes(xs, src[c]);
      for (var k = 0; k < dstGrid.count; k++) {
        var lam = dstGrid.start + k * dstGrid.step;
        /* 原表测量范围外严格补 0 */
        if (lam < xs[0] - 1e-9 || lam > xs[nSrc - 1] + 1e-9) dst[c][k] = 0;
        else dst[c][k] = hermite(xs, src[c], m, lam);
      }
    }
    return out;
  }

  /*
   * 二元正态 95% 置信椭圆（χ²₂,₀.₉₅ = 5.9914645）。
   * 输入 [[x,y],…]（N ≥ 3，样本协方差用 n−1 归一），返回中心、半轴、主轴倾角，
   * 以及到中心的径向距离 p50 / p95，供图注显示人群离散度。
   */
  function confidenceEllipse95(points) {
    var n = points.length;
    if (!n) return null;
    var cx = 0, cy = 0;
    for (var i = 0; i < n; i++) { cx += points[i][0]; cy += points[i][1]; }
    cx /= n; cy /= n;
    if (n < 3) {
      return { cx: cx, cy: cy, rx: 0, ry: 0, angleDeg: 0, n: n, p50: 0, p95: 0 };
    }
    var sxx = 0, syy = 0, sxy = 0;
    for (var j = 0; j < n; j++) {
      var dx = points[j][0] - cx, dy = points[j][1] - cy;
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    }
    sxx /= (n - 1); syy /= (n - 1); sxy /= (n - 1);

    var half = (sxx - syy) / 2;
    var disc = Math.sqrt(half * half + sxy * sxy);
    var l1 = (sxx + syy) / 2 + disc;
    var l2 = (sxx + syy) / 2 - disc;
    if (l2 < 0) l2 = 0;
    var angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);

    var radii = new Array(n);
    for (var k = 0; k < n; k++) {
      var ddx = points[k][0] - cx, ddy = points[k][1] - cy;
      radii[k] = Math.sqrt(ddx * ddx + ddy * ddy);
    }
    radii.sort(function (a, b) { return a - b; });
    function pct(p) {
      var idx = (n - 1) * p;
      var lo = Math.floor(idx), hi = Math.ceil(idx);
      return lo === hi ? radii[lo] : radii[lo] + (radii[hi] - radii[lo]) * (idx - lo);
    }

    var chi2 = 5.9914645;
    return {
      cx: cx, cy: cy,
      rx: Math.sqrt(chi2 * l1),
      ry: Math.sqrt(chi2 * l2),
      angleDeg: angle * 180 / Math.PI,
      n: n,
      p50: pct(0.5),
      p95: pct(0.95)
    };
  }

  /*
   * 双屏 OMF 下整个人群的点云：先按标定观察者校准一次（只算一次！），
   * 再对每条记录做两次积分。records 必须是 1 nm 401 点的标准对象。
   * 返回每个个体的 (Δu′, Δv′) 偏移与 ΔE₀₀，以及 95% 置信椭圆和分位统计。
   */
  function evaluateCloud(opts) {
    var chA = opts.a;
    var chB = opts.b;
    var cal = opts.cal;
    var records = opts.records || [];
    var targetXy = opts.target;
    var step = opts.step || 1;

    var pair = calibratePair(chA, chB, cal, targetXy, step);
    var points = [];
    var n = records.length;
    for (var i = 0; i < n; i++) {
      var obs = records[i];
      var xyzA = integrate(pair.spdA, obs, step);
      var xyzB = integrate(pair.spdB, obs, step);
      var uvA = uv76(xyzA);
      var uvB = uv76(xyzB);
      var du = uvB[0] - uvA[0];
      var dv = uvB[1] - uvA[1];
      var de00 = deltaE2000(xyzToLab(xyzA, xyzA), xyzToLab(xyzB, xyzA));
      points.push({
        id: obs.id,
        du: du,
        dv: dv,
        duv: Math.hypot(du, dv),
        de00: de00
      });
    }

    var pairs = points.map(function (p) { return [p.du, p.dv]; });
    var ellipse = confidenceEllipse95(pairs);
    var sorted = points.map(function (p) { return p.duv; }).sort(function (a, b) { return a - b; });
    function q(p) {
      if (!sorted.length) return 0;
      var idx = (sorted.length - 1) * p;
      var lo = Math.floor(idx), hi = Math.ceil(idx);
      return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
    }
    var sum = 0;
    for (var s = 0; s < sorted.length; s++) sum += sorted[s];

    return {
      points: points,
      ellipse: ellipse,
      stats: {
        n: n,
        mean: n ? sum / n : 0,
        p50: q(0.5),
        p95: q(0.95),
        max: n ? sorted[n - 1] : 0
      }
    };
  }

  /*
   * 单屏多观察者 D65 校准点云的薄封装：把研究数据集的记录当作“观察者集合”
   * 传给 evaluateMultiCal，得到每条记录在参考观察者下的 (xyz, uv, ΔE₀₀)。
   * 目标色（每条记录自己看到的 D65）与 evaluateMultiCal 完全同口径。
   */
  function evaluateMultiCalCloud(opts) {
    return evaluateMultiCal({
      channels: opts.channels,
      d65Spd: opts.d65Spd,
      sets: opts.records,
      refObs: opts.refObs,
      step: opts.step
    });
  }

  return {
    srgbPreview: srgbPreview,
    srgbPreviewPair: srgbPreviewPair,
    xyzToSrgb: srgbPreview,
    vonKriesMatrix: vonKriesMatrix,
    planckianLocus: planckianLocus,
    evaluateField: evaluateField,
    evaluateMultiCal: evaluateMultiCal,
    evaluateWhiteAcrossObs: evaluateWhiteAcrossObs,
    integrate: integrate,
    xyOf: xyOf,
    xyzFromXy: xyzFromXy,
    uv76: uv76,
    uv60: uv60,
    solve3x3: solve3x3,
    shapesFromModel: shapesFromModel,
    normaliseShapes: normaliseShapes,
    locus: locus,
    xyzToLab: xyzToLab,
    deltaE2000: deltaE2000,
    cctDuv: cctDuv,
    evaluate: evaluate,
    /* 研究数据集 */
    pchipSlopes: pchipSlopes,
    resampleCmf: resampleCmf,
    confidenceEllipse95: confidenceEllipse95,
    evaluateCloud: evaluateCloud,
    evaluateMultiCalCloud: evaluateMultiCalCloud
  };
});
