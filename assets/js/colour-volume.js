/*
 * 三维色体积预览（试验）
 * 本文件只管页面控制与 WebGL 渲染；坐标映射与网格在 colour-volume-geom.js 里，
 * 是纯函数，可以被 node 直接 require 做封闭性自检（tests/volume-geometry.test.mjs）。
 */
(function (root) {
  'use strict';

  var host = document.querySelector('[data-volume]');
  if (!host) return;

  var cfgEl = document.getElementById('volume-data');
  var cfg;
  try { cfg = JSON.parse(cfgEl.textContent); } catch (e) { return; }
  var UI = cfg.ui || {};

  var geom = root.ColourVolumeGeom;
  var MODELS = root.ColourModels || {};
  var JMH = root.AcesJMh || null;   // ACES 2.0 的 Hellwig JMh 内核（lib/aces-jmh.js）
  if (!geom) {
    var noGeom = host.querySelector('.c-vol-fallback');
    if (noGeom) { noGeom.hidden = false; noGeom.textContent = UI.error || 'WebGL 初始化失败'; }
    return;
  }

  /* 参考白亮度（cd/m²），只有 HDR / 色貌模型用得到 */
  var LUM = 100;

  /* 观察条件（只影响 CAM02-UCS）：环绕、背景、适应亮度都按参考白的比例给 */
  var COND = { surround: 'average', bg: 0.2, laFactor: 0.2 };

  var spaces = (cfg.spaces || []).map(function (entry) { return geom.makeSpace(entry, cfg.srgbMatrix, JMH); });

  /* Pointer's Gamut 不是一个色彩空间：它是 Pointer (1980) 的真实表面色边界，
     只作为「叠加层」画在当前色彩空间上面（见 rebuild 里的 overlay）。 */
  var pointerSpace = null;
  if (cfg.pointer && cfg.pointer.lch && cfg.pointer.lch.length) {
    try {
      pointerSpace = geom.makePointerSpace(cfg.pointer, cfg.srgbMatrix, JMH);
      if (!(pointerSpace.rings.length >= 3)) pointerSpace = null;
    } catch (e) { pointerSpace = null; }
  }
  var MUNSELL = cfg.munsell || null;
  var LOCUS3D = cfg.locus || null;

  /* 自定义多基色：不走 data/ 里的空间清单，由用户输入原色实时构造 */
  var CUSTOM_SLUG = 'custom-multi';
  /* RGBW 驱动模拟：拿一个三原色基底色域，走驱动算法后的物理四通道体积 */
  var RGBW_SLUG = 'rgbw-sim';
  var RGBW_BASES = ['primaries-srgb-rec709', 'primaries-p3-d65', 'primaries-rec2020'];
  var DEFAULT_RGBW = { base: 'primaries-srgb-rec709', mode: 'poynton', beta: 0.5, refScale: 'clo', env: true };
  var pageLang = (document.querySelector('.c-page') || {}).getAttribute
    ? document.querySelector('.c-page').getAttribute('data-lang') : 'zh';
  function T(zh, en) { return pageLang === 'en' ? en : zh; }
  var DEFAULT_CUSTOM = {
    primaries: [[0.708, 0.292], [0.170, 0.797], [0.131, 0.046], [0.068, 0.351]],
    names: ['R', 'G', 'B', 'C'],
    white: [0.3127, 0.329],
    whiteY: 1,
    refWhiteMode: 'custom',
    weights: null
  };
  var customSpace = null;
  var rgbwSpace = null;

  var spaceBySlug = {};
  spaces.forEach(function (s) { spaceBySlug[s.slug] = s; });

  /* 光谱轨迹 / Munsell / Pointer 都是「观察者侧」的数据，不属于当前显示空间：
     统一用固定参考空间换算，换色彩空间时它们不会跟着白点漂移。 */
  var locusRef = spaceBySlug['primaries-srgb-rec709'] || spaces[0];

  /* 一次重建共用一套转换上下文，避免逐点构造对象 */
  function viewOpts() {
    return {
      models: MODELS,
      lum: LUM,
      cond: COND,
      ext: root.ColourVolumeCoords,
      jmh: JMH
    };
  }


  /* ---------- 坐标轴家具 ---------- */

  /* 刻度步长与标签格式化在 geom 模块里（纯函数，tests/ 可直接测） */
  var niceStep = geom.niceStep;
  var sharedStep = geom.sharedStep;
  var fmtTick = geom.fmtTick;

  var AXIS_NAMES = {
    lab: ['a*', 'L*', 'b*'],
    luv: ['u*', 'L*', 'v*'],
    oklab: ['a', 'L', 'b'],
    ipt: ['P', 'I', 'T'],
    xyz: ['X', 'Y', 'Z'],
    xyy: ['x', 'Y', 'y'],
    uvy: ["u'", "Y", "v'"],
    sucs: ['a', 'I', 'b'],
    ycbcr709: ['Cb', "Y'", 'Cr'],
    ycbcr2020: ['Cb', "Y'", 'Cr'],
    ictcp: ['Ct', 'I', 'Cp'],
    jzazbz: ['az', 'Jz', 'bz'],
    cam02: ["a'", "J'", "b'"],
    cam16: ["a'", "J'", "b'"],
    zcam: ['az', 'Jz', 'bz'],
    jmh: ['a', 'J', 'b']
  };
  if (root.ColourVolumeAxisNames) {
    for (var extName in root.ColourVolumeAxisNames) {
      if (Object.prototype.hasOwnProperty.call(root.ColourVolumeAxisNames, extName)) {
        AXIS_NAMES[extName] = root.ColourVolumeAxisNames[extName];
      }
    }
  }

  /* 包围盒向外留 10%（纵轴压到 0 以下），坐标轴与取景用同一套边界 */
  function padBox(minIn, maxIn) {
    var lo = [], hi = [];
    for (var k = 0; k < 3; k++) {
      var span = (maxIn[k] - minIn[k]) || 1;
      lo.push(minIn[k] - span * 0.10);
      hi.push(maxIn[k] + span * 0.10);
    }
    lo[1] = Math.min(0, lo[1]);
    return { lo: lo, hi: hi };
  }

  /* 坐标轴摆在数据包围盒的底边，刻度朝外，返回线与标签 */
  function buildAxes(coord, bbox, zSign) {
    var padded = padBox(bbox[0], bbox[1]);
    var lo = padded.lo, hi = padded.hi;
    var names = AXIS_NAMES[coord] || AXIS_NAMES.xyz;
    var tick = 0.022 * Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    var pos = [], labels = [];
    function seg(a, b) { pos.push(a[0], a[1], a[2], b[0], b[1], b[2]); }
    // 地面网格（y = 0，即 L*=0 / Y=0 平面）
    var gx0 = bbox[0][0], gx1 = bbox[1][0], gz0 = bbox[0][2], gz1 = bbox[1][2];
    var stepAll = sharedStep(lo, hi);
    var gstep = stepAll || niceStep(Math.max(gx1 - gx0, gz1 - gz0));
    for (var gx = Math.ceil(gx0 / gstep) * gstep; gx <= gx1 + 1e-9; gx += gstep) {
      seg([gx, 0, gz0], [gx, 0, gz1]);
    }
    for (var gz = Math.ceil(gz0 / gstep) * gstep; gz <= gz1 + 1e-9; gz += gstep) {
      seg([gx0, 0, gz], [gx1, 0, gz]);
    }

    // 三轴都放在靠近观察者的下左角，标签不会压在色体后面
    var nearZ = zSign < 0 ? lo[2] : hi[2];
    var axes = [
      { i: 0, from: lo[0], to: hi[0], at: [0, lo[1], nearZ], tickAxis: 1, dx: 0, dy: 15 },
      { i: 1, from: lo[1], to: hi[1], at: [lo[0], 0, nearZ], tickAxis: 0, dx: -16, dy: 0 },
      { i: 2, from: lo[2], to: hi[2], at: [lo[0], lo[1], 0], tickAxis: 0, dx: -16, dy: 10 }
    ];
    axes.forEach(function (ax, idx) {
      var p0 = ax.at.slice(); p0[ax.i] = ax.from;
      var p1 = ax.at.slice(); p1[ax.i] = ax.to;
      seg(p0, p1);

      var step = stepAll || niceStep(ax.to - ax.from);
      var lastLabel = null;
      for (var v = Math.ceil(ax.from / step) * step; v <= ax.to + 1e-9; v += step) {
        var base = ax.at.slice(); base[ax.i] = v;
        var tip = base.slice();
        tip[ax.tickAxis] -= tick;
        seg(base, tip);
        var txt = fmtTick(v, step);
        if (txt !== lastLabel) labels.push({ t: txt, p: tip, cls: 'is-axis', axis: idx, dx: ax.dx, dy: ax.dy });
        lastLabel = txt;
      }

      var nameP = ax.at.slice();
      nameP[ax.i] = ax.to + (ax.to - ax.from) * 0.04;
      labels.push({ t: names[idx], p: nameP, cls: 'is-axis-name', axis: idx, dx: ax.dx * 2.2, dy: ax.dy * 1.5 });
    });

    return { pos: new Float32Array(pos), labels: labels, lo: lo, hi: hi, tick: tick, step: stepAll || 0 };
  }

  /* ---------- 4×4 矩阵（实现在 geometry 模块里，便于自检） ---------- */

  var perspective = geom.perspective;
  var ortho = geom.ortho;
  var orbitUp = geom.orbitUp;
  var lookAt = geom.lookAt;
  var mul4 = geom.mul4;
  var ORTHO_EYE = geom.ORTHO_EYE;

  /* ---------- 状态 ---------- */

  var canvas = host.querySelector('canvas');
  var gl = canvas.getContext('webgl', { antialias: true, alpha: false }) ||
           canvas.getContext('experimental-webgl', { antialias: true, alpha: false });
  var fallback = host.querySelector('.c-vol-fallback');
  if (!gl) {
    if (fallback) fallback.hidden = false;
    canvas.hidden = true;
    return;
  }
  if (fallback) fallback.hidden = true;

  var HALF_PI = Math.PI / 2;

  var state = {
    primary: cfg.defaultPrimary || spaces[0].slug,
    coord: 'lab',
    grid: true,
    /* 叠加层：都画在当前色彩空间之上，彼此独立 */
    layers: { pointer: false, munsell: false, locus: true },
    locusValid: true,
    locusReason: '',
    /* xyY 专属：在 Y = 0 平面铺开二维 1931 xy 马蹄形图（只在该坐标下可见） */
    xyFloor: false,
    ref: '',          // 参考色域（另一个空间的 slug；'' = 无）
    points: false,    // Pointer 的 576 个实测点（默认关，太密）
    /* RGBW 驱动模拟的当前配置（只在 primary === 'rgbw-sim' 时有意义） */
    rgbw: null,

    cull: false,
    proj: 'ortho',       // 'persp' 透视 | 'ortho' 正交（默认正交：色体量级比较不吃透视缩放）
    rightHanded: false,  // false = 第 3 轴向屏幕深处增大（3D 与俯视图均对齐课本 2D 方向）；true = 标准右手系（+Z 朝前）
    yaw: 0.72,
    pitch: 0.34,
    dist: 4.2,         // 透视相机半径（正交下不用）
    zoom: 1,           // 用户缩放倍率，两种投影共用
    fitDist: 4.2,      // 当前朝向下「刚好装下」的透视距离
    fitHalfH: 1,       // 当前朝向下「刚好装下」的正交半高
    auto: false,
    bounds: null,
    labels: [],
    /* 取景是否被超大色体撑开过（撑开过就允许下一次重建收回） */
    fitGrown: false
  };

  var LAYER_KEYS = ['pointer', 'munsell', 'locus'];

  /* 用「原色 + 白点（+ 权重）」造一个多基色空间对象。
     权重缺省时若有自定义自动分配（autoWeights）直接采用；若有旧链接固定项（pin），
     先按固定项把其余基色的 Y 解出来——URL 回填走的是这条路。
     手填权重若含非有限值、负数，或生成元退化（无三维体积），返回 null。 */
  function buildCustomSpace(data) {
    if (!data || !data.primaries || data.primaries.length < 1) return null;
    var white = data.white || [0.3127, 0.329];
    var weights = data.weights && data.weights.length === data.primaries.length ? data.weights : null;
    if (weights) {
      if (weights.some(function (v) { return !isFinite(v) || v < 0; })) return null;
    } else if (data.autoWeights && data.autoWeights.length === data.primaries.length) {
      if (data.autoWeights.some(function (v) { return !isFinite(v) || v < 0; })) return null;
      weights = data.autoWeights;
    } else if (data.pin && data.pin.index >= 0 && data.pin.index < data.primaries.length) {
      weights = geom.solvePinned(data.primaries, white, data.pin.index, data.pin.value) || null;
    }
    try {
      var sp = geom.makeMultiSpace({
        slug: CUSTOM_SLUG,
        title: T('自定义多基色', 'Custom multi-primary'),
        primaries: data.primaries,
        white: white,
        whiteY: data.whiteY,
        refWhiteMode: data.refWhiteMode,
        weights: weights
      }, cfg.srgbMatrix, JMH);
      if (!sp || sp.dim < 1 || !sp.gens || !sp.gens.length) return null;
      if (data.names && data.names.length) sp.names = data.names.slice();
      return sp;
    } catch (e) { return null; }
  }

  /* RGBW 驱动模拟：基底三原色 + 驱动算法 + β + 参考白标尺 → 派生色体。
     基底取不到（某个页面裁掉了 P3，或 URL 写错）时退回 sRGB，绝不空着。 */
  function buildRgbwSpace(data) {
    var d = data || DEFAULT_RGBW;
    var base = spaceBySlug[d.base];
    if (!base || !base.matrix || !base.primaries || base.primaries.length < 3) {
      base = spaceBySlug['primaries-srgb-rec709'] || locusRef || spaces[0];
    }
    if (!base) return null;
    try {
      return geom.makeRgbwSimSpace({
        slug: RGBW_SLUG,
        title: T('RGBW 驱动模拟', 'RGBW driving simulation'),
        baseSpace: base,
        mode: d.mode,
        beta: d.beta,
        refScale: d.refScale
      }, cfg.srgbMatrix, JMH);
    } catch (e) { return null; }
  }

  /* URL 里只留一行：基底,算法,β,标尺,包络（如 primaries-srgb-rec709,poynton,0.50,clo,1） */
  function encodeRgbw(s) {
    if (!s) return '';
    var beta = isFinite(s.beta) ? Number(s.beta) : DEFAULT_RGBW.beta;
    return [s.base || DEFAULT_RGBW.base,
      geom.RGBW_MODES.indexOf(s.mode) >= 0 ? s.mode : DEFAULT_RGBW.mode,
      beta.toFixed(2),
      s.refScale === 'wlo' ? 'wlo' : 'clo',
      s.env ? '1' : '0'].join(',');
  }

  function decodeRgbw(raw) {
    if (!raw) return null;
    var parts = String(raw).split(',');
    if (parts.length < 2) return null;
    var base = parts[0];
    if (RGBW_BASES.indexOf(base) < 0) base = DEFAULT_RGBW.base;
    var mode = geom.RGBW_MODES.indexOf(parts[1]) >= 0 ? parts[1] : DEFAULT_RGBW.mode;
    var beta = parseFloat(parts[2]);
    if (!isFinite(beta)) beta = DEFAULT_RGBW.beta;
    beta = Math.max(0, Math.min(2, beta));
    return {
      base: base,
      mode: mode,
      beta: beta,
      refScale: parts[3] === 'wlo' ? 'wlo' : 'clo',
      env: parts[4] !== '0'
    };
  }

  function parseNumbers(text, need) {
    var out = String(text || '').split(/[\s,]+/).filter(function (v) { return v !== ''; }).map(Number);
    out = out.filter(function (v) { return isFinite(v); });
    return need && out.length < need ? null : out;
  }

  function enabledLayers() {
    return LAYER_KEYS.filter(function (k) { return !!state.layers[k]; });
  }

  function setLayers(list) {
    var want = list || [];
    LAYER_KEYS.forEach(function (k) {
      state.layers[k] = want.indexOf(k) >= 0;
      var el = document.getElementById('vol-ov-' + k);
      if (el) el.checked = state.layers[k];
    });
  }

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || 'shader');
    }
    return s;
  }

  function program(vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
    return p;
  }

  var solidProg = program(
    'attribute vec3 aPos; attribute vec3 aNor; attribute vec3 aCol;' +
    'uniform mat4 uVP; uniform float uZSign; varying vec3 vNor; varying vec3 vCol;' +
    'void main(){ vNor = vec3(aNor.xy, aNor.z * uZSign); vCol = aCol; gl_Position = uVP * vec4(aPos, 1.0); }',
    'precision mediump float; varying vec3 vNor; varying vec3 vCol;' +
    'void main(){ vec3 n = normalize(vNor);' +
    'float d = abs(dot(n, normalize(vec3(0.42, 0.78, 0.46))));' +
    'vec3 c = vCol * (0.74 + 0.26 * d);' +
    
    'gl_FragColor = vec4(c, 1.0); }'
  );

  var lineProg = program(
    'attribute vec3 aPos; attribute vec3 aCol; uniform mat4 uVP; uniform float uBias;' +
    'uniform float uPointSize; varying vec4 vCol; void main(){ vCol = vec4(aCol, 1.0);' +
    'gl_PointSize = uPointSize;' +
    'gl_Position = uVP * vec4(aPos, 1.0); gl_Position.z -= uBias * gl_Position.w; }',
    'precision mediump float; varying vec4 vCol; uniform float uRound;' +
    'void main(){ if (uRound > 0.5) {' +
    'vec2 d = gl_PointCoord - vec2(0.5); if (dot(d, d) > 0.25) discard; }' +
    'gl_FragColor = vCol; }'
  );

  /* 底面马蹄形：无光照、统一透明度。不跟实体色体共用 solidProg，
     否则底面会随视角发暗，看上去像一块脏斑。 */
  var flatProg = program(
    'attribute vec3 aPos; attribute vec3 aCol; uniform mat4 uVP; varying vec3 vCol;' +
    'void main(){ vCol = aCol; gl_Position = uVP * vec4(aPos, 1.0); }',
    'precision mediump float; varying vec3 vCol; uniform float uAlpha;' +
    'void main(){ gl_FragColor = vec4(vCol, uAlpha); }'
  );

  var solidLoc = {
    pos: gl.getAttribLocation(solidProg, 'aPos'),
    nor: gl.getAttribLocation(solidProg, 'aNor'),
    col: gl.getAttribLocation(solidProg, 'aCol'),
    vp: gl.getUniformLocation(solidProg, 'uVP'),
    zSign: gl.getUniformLocation(solidProg, 'uZSign')
  };
  var lineLoc = {
    pos: gl.getAttribLocation(lineProg, 'aPos'),
    col: gl.getAttribLocation(lineProg, 'aCol'),
    vp: gl.getUniformLocation(lineProg, 'uVP'),
    bias: gl.getUniformLocation(lineProg, 'uBias'),
    pointSize: gl.getUniformLocation(lineProg, 'uPointSize'),
    round: gl.getUniformLocation(lineProg, 'uRound')
  };
  var flatLoc = {
    pos: gl.getAttribLocation(flatProg, 'aPos'),
    col: gl.getAttribLocation(flatProg, 'aCol'),
    vp: gl.getUniformLocation(flatProg, 'uVP'),
    alpha: gl.getUniformLocation(flatProg, 'uAlpha')
  };

  var buffers = { solid: {}, ref: {}, axes: {} };

  function uploadSolid(key, mesh) {
    var b = buffers[key] || (buffers[key] = {});
    if (!b.pos) { b.pos = gl.createBuffer(); b.nor = gl.createBuffer(); b.col = gl.createBuffer(); b.idx = gl.createBuffer(); }
    gl.bindBuffer(gl.ARRAY_BUFFER, b.pos); gl.bufferData(gl.ARRAY_BUFFER, mesh.pos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.nor); gl.bufferData(gl.ARRAY_BUFFER, mesh.nor, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.col); gl.bufferData(gl.ARRAY_BUFFER, mesh.col, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
    b.count = mesh.idx.length;
    return b;
  }

  function uploadLines(key, pos, color) {
    var b = buffers[key] || (buffers[key] = {});
    if (!b.pos) { b.pos = gl.createBuffer(); }
    gl.bindBuffer(gl.ARRAY_BUFFER, b.pos); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    b.count = pos.length / 3;
    b.color = color;
    return b;
  }

  /* 无光照三角网格（底面马蹄形）：只有位置/颜色/索引，不需要法线 */
  function uploadFlat(key, mesh) {
    var b = buffers[key] || (buffers[key] = {});
    if (!b.pos) { b.pos = gl.createBuffer(); b.col = gl.createBuffer(); b.idx = gl.createBuffer(); }
    gl.bindBuffer(gl.ARRAY_BUFFER, b.pos); gl.bufferData(gl.ARRAY_BUFFER, mesh.pos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.col); gl.bufferData(gl.ARRAY_BUFFER, mesh.col, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
    b.count = mesh.idx.length;
    return b;
  }

  /* 该坐标系的「参考范围」：所有内置色彩空间的包围盒。坐标轴、刻度和取景变换
     都以它为准，与当前选中哪个空间无关，所以换空间时画面不重排、刻度也不跳。
     只统计内置空间：自定义多基色是用户随时在改的，放进来会让所有空间跟着它缩放；
     它自己超出时由 extendFit 把取景撑开即可。 */
  var refBoxCache = {};
  function dataKeyOf(coord) {
    return [coord, LUM, COND.surround, COND.bg, COND.laFactor].join('|');
  }
  function zSignOf() { return state.rightHanded ? 1 : -1; }
  function envKeyOf(coord) {
    return dataKeyOf(coord) + '|' + zSignOf();
  }

  function referenceRange(coord) {
    var key = dataKeyOf(coord);
    if (refBoxCache[key]) return refBoxCache[key];
    var min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    var o = viewOpts();
    for (var s = 0; s < spaces.length; s++) {
      var m;
      try {
        m = spaces[s].multi
          ? geom.buildMultiSurface(spaces[s], coord, 6, o)
          : geom.buildSurface(spaces[s], coord, 6, o);
      } catch (e) { m = null; }
      if (!m || !m.pos || !m.pos.length) continue;
      var pos = m.pos;
      for (var i = 0; i < pos.length; i += 3) {
        for (var k = 0; k < 3; k++) {
          if (pos[i + k] < min[k]) min[k] = pos[i + k];
          if (pos[i + k] > max[k]) max[k] = pos[i + k];
        }
      }
    }
    var box = !isFinite(min[0]) ? { min: [-1, -1, -1], max: [1, 1, 1] } : { min: min, max: max };
    refBoxCache[key] = box;
    return box;
  }

  /* 由参考范围定中心与尺度：中心取范围中心，尺度取半对角线；zSign 控制第 3 轴在渲染空间的朝向 */
  function frameFromBox(box, zSign) {
    var min = box.min, max = box.max;
    var center = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    var radius = 0.5 * Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
    return { center: center, scale: 1 / radius, zSign: zSign < 0 ? -1 : 1 };
  }

  function framePoint(p, frame) {
    return [
      (p[0] - frame.center[0]) * frame.scale,
      (p[1] - frame.center[1]) * frame.scale,
      (p[2] - frame.center[2]) * frame.scale * frame.zSign
    ];
  }

  function frameBox(minPt, maxPt, frame) {
    var a = framePoint(minPt, frame), b = framePoint(maxPt, frame);
    return {
      lo: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
      hi: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])]
    };
  }

  /* 当前色体超出参考范围时把取景框撑到装得下（只影响相机，不改刻度） */
  function extendFit(pos) {
    if (!state.fitLo) return;
    for (var i = 0; i < pos.length; i += 3) {
      for (var k = 0; k < 3; k++) {
        if (pos[i + k] < state.fitLo[k]) state.fitLo[k] = pos[i + k];
        if (pos[i + k] > state.fitHi[k]) state.fitHi[k] = pos[i + k];
      }
    }
  }

  function extendFitBox(box) {
    if (!state.fitLo || !box) return;
    for (var k = 0; k < 3; k++) {
      if (box.min[k] < state.fitLo[k]) state.fitLo[k] = box.min[k];
      if (box.max[k] > state.fitHi[k]) state.fitHi[k] = box.max[k];
    }
  }

  /* 叠加层（光谱轨迹 / Munsell / Pointer）的包围盒。取景框**始终**把它们算进去，
     与复选框开关无关——否则勾一下「光谱轨迹」画面就缩一圈。
     按「坐标 + 亮度 + 观察条件 + 主空间」缓存：这些量不换，盒子就不变。 */
  var overlayBoxes = {};
  function overlayExtent(coord) {
    var key = [coord, LUM, COND.surround, COND.bg, COND.laFactor].join('|');
    if (overlayBoxes[key]) return overlayBoxes[key];
    var o = viewOpts();
    var min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    function add(q) {
      for (var k = 0; k < 3; k++) {
        if (q[k] < min[k]) min[k] = q[k];
        if (q[k] > max[k]) max[k] = q[k];
      }
    }
    var i, q;
    if (MUNSELL && MUNSELL.points && pointerSpace) {
      for (i = 0; i < MUNSELL.points.length; i++) {
        var row = MUNSELL.points[i];
        var mx = row[0], my = row[1], mY = row[2] / 100;
        if (!(my > 1e-4) || !(mY > 0)) continue;
        q = geom.pointForXyz(pointerSpace, coord, [mx * mY / my, mY, (1 - mx - my) * mY / my], o);
        if (q && isFinite(q[0]) && isFinite(q[1]) && isFinite(q[2])) add(q);
      }
    }
    if (LOCUS3D && LOCUS3D.points && LOCUS3D.points.length > 2) {
      for (i = 0; i < LOCUS3D.points.length; i++) {
        var lr = LOCUS3D.points[i];
        var lx = lr[0], ly = lr[1], lY = lr[2];
        if (!(ly > 1e-4) || !(lY > 0)) continue;
        q = geom.pointForXyz(locusRef, coord, [lx * lY / ly, lY, (1 - lx - ly) * lY / ly], o);
        if (q && isFinite(q[0]) && isFinite(q[1]) && isFinite(q[2])) add(q);
      }
    }
    if (pointerSpace) {
      var cage = geom.buildCustomGrid(pointerSpace, coord, pointerSpace.ringStep || 4, 6, o);
      var cp = cage.pos;
      for (i = 0; i < cp.length; i += 3) {
        if (isFinite(cp[i]) && isFinite(cp[i + 1]) && isFinite(cp[i + 2])) {
          add([cp[i], cp[i + 1], cp[i + 2]]);
        }
      }
    }
    var box = isFinite(min[0]) ? { min: min, max: max } : null;
    overlayBoxes[key] = box;
    return box;
  }

  function applyFrame(arr, frame) {
    var zs = frame.scale * frame.zSign;
    for (var i = 0; i < arr.length; i += 3) {
      arr[i] = (arr[i] - frame.center[0]) * frame.scale;
      arr[i + 1] = (arr[i + 1] - frame.center[1]) * frame.scale;
      arr[i + 2] = (arr[i + 2] - frame.center[2]) * zs;
    }
    return arr;
  }

  var labelEls = [];
  function ensureLabels(n) {
    var box = host.querySelector('.c-vol-labels');
    while (labelEls.length < n) {
      var d = document.createElement('span');
      d.className = 'c-vol-label';
      box.appendChild(d);
      labelEls.push(d);
    }
  }

  /* opts.keepView：换色彩空间时用。取景框与刻度都由坐标系定，换空间不重新取景；
     只有新色体超出参考框（自定义多基色）时才撑开并重新取景。
     opts.lockCamera：纯叠加层 / 辅助显示开关用。fitCamera 是按**当前朝向**
     重算 fitDist / fitHalfH 的：用户拖动旋转之后 fitDist 还是初始朝向的值，
     这时只要重取景一次，画面就会突然缩放。叠加层开关既不换色体也不改取景框，
     所以连 grew 的例外都不给——fitDist / fitHalfH / dist / zoom 一个数都不动。
     只有「不改色体、不改取景框」的开关才可以用这个选项。 */
  var customVersion = 0;
  var primaryCache = null;
  var axesCache = {};
  var gridCache = null;
  var overlayDataCache = {};
  var rgbwEnvelopeCache = null;
  var refLayerCache = {};
  /* xyY 底部马蹄形：几何只依赖光谱轨迹数据，按 envKey 缓存已换到屏幕坐标的顶点 */
  var xyFloorCache = {};
  var lastUploaded = {};
  var lastAxesKey = '';
  var lastLabelsKey = '';

  function copyF32(arr) { return new Float32Array(arr); }

  function rebuild(opts) {
    var keepView = !!(opts && opts.keepView);
    var lockCamera = !!(opts && opts.lockCamera);
    var primary;
    if (state.primary === RGBW_SLUG) {
      primary = rgbwSpace || buildRgbwSpace(state.rgbw || DEFAULT_RGBW);
      rgbwSpace = primary;
    } else if (state.primary === CUSTOM_SLUG) {
      primary = customSpace || buildCustomSpace(state.custom || DEFAULT_CUSTOM);
      customSpace = primary;
      if (primary) primary.primaries = (state.custom || DEFAULT_CUSTOM).primaries;
    } else {
      primary = spaceBySlug[state.primary];
      if (!primary) { primary = spaces[0]; state.primary = primary.slug; }
    }
    if (!primary) return;
    /* Pointer 的色体只到 L* 15–90，两端平封——叠加时把这件事说出来 */
    var ptrNote = document.querySelector('[data-vol-pointer]');
    if (ptrNote) ptrNote.hidden = !state.layers.pointer;
    var coord = state.coord;
    /* RGBW 驱动模拟固定 30 段：白角尖锥与削顶折痕处的三角棱线要够锐利 */
    var N = state.primary === RGBW_SLUG ? 30
      : Math.min(window.devicePixelRatio > 1.5 ? 24 : 30, 30);
    var vopts = viewOpts();
    var envKey = envKeyOf(coord);
    var primaryId = state.primary === CUSTOM_SLUG ? (CUSTOM_SLUG + ':' + customVersion)
      : state.primary === RGBW_SLUG ? [RGBW_SLUG, primary.baseSlug, primary.mode, primary.beta, primary.whiteY].join(':')
      : state.primary;
    var primaryKey = [primaryId, envKey, N].join('|');

    /* 坐标轴与取景变换只依赖 envKey，缓存复用 */
    var axEntry = axesCache[envKey];
    if (!axEntry) {
      var refBox = referenceRange(coord);
      var zSign = zSignOf();
      var axes = buildAxes(coord, [refBox.min, refBox.max], zSign);
      var frame = frameFromBox({ min: axes.lo, max: axes.hi }, zSign);
      applyFrame(axes.pos, frame);
      var fbAxes = frameBox(axes.lo, axes.hi, frame);
      var boxLo = fbAxes.lo, boxHi = fbAxes.hi;
      var obox = overlayExtent(coord);
      if (obox) {
        var fbOv = frameBox(obox.min, obox.max, frame);
        for (var ok2 = 0; ok2 < 3; ok2++) {
          if (fbOv.lo[ok2] < boxLo[ok2]) boxLo[ok2] = fbOv.lo[ok2];
          if (fbOv.hi[ok2] > boxHi[ok2]) boxHi[ok2] = fbOv.hi[ok2];
        }
      }
      axEntry = { axes: axes, frame: frame, boxLo: boxLo, boxHi: boxHi };
      axesCache[envKey] = axEntry;
    }
    var axes = axEntry.axes;
    var frame = axEntry.frame;

    /* 主色体表面：仅当主空间、坐标、观察条件或 DPR 变化时重建与上传 */
    if (!primaryCache || primaryCache.key !== primaryKey) {
      var mesh = primary.multi
        ? geom.buildMultiSurface(primary, coord, N, vopts)
        : geom.buildSurface(primary, coord, N, vopts);
      var bb = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
      for (var bi2 = 0; bi2 < mesh.pos.length; bi2 += 3) {
        for (var bk2 = 0; bk2 < 3; bk2++) {
          if (mesh.pos[bi2 + bk2] < bb[0][bk2]) bb[0][bk2] = mesh.pos[bi2 + bk2];
          if (mesh.pos[bi2 + bk2] > bb[1][bk2]) bb[1][bk2] = mesh.pos[bi2 + bk2];
        }
      }
      mesh.bbox = bb;
      applyFrame(mesh.pos, frame);

      state.fitLo = axEntry.boxLo.slice();
      state.fitHi = axEntry.boxHi.slice();
      extendFit(mesh.pos);
      /* RGBW 驱动模拟的硬件包络比驱动色体大一圈，取景框始终把它算进去：
         这样勾选 / 取消包络线框不会改取景，也不会让线框被画幅切掉。 */
      if (primary.envelope) {
        try {
          var envMesh = geom.buildMultiSurface(primary.envelope, coord, 6, vopts);
          if (envMesh && envMesh.pos && envMesh.pos.length) {
            applyFrame(envMesh.pos, frame);
            extendFit(envMesh.pos);
          }
        } catch (e3) { /* 包络只是辅助线框：算不出来就不参与取景 */ }
      }
      var grew = false;
      for (var gk = 0; gk < 3; gk++) {
        if (state.fitLo[gk] < axEntry.boxLo[gk] - 1e-9 || state.fitHi[gk] > axEntry.boxHi[gk] + 1e-9) grew = true;
      }

      uploadSolid('primary', mesh);

      var anchors = axes.labels.slice();
      if (!primary.multi) {
        [['W', [1, 1, 1]], ['K', [0, 0, 0]], ['R', [1, 0, 0]], ['G', [0, 1, 0]], ['B', [0, 0, 1]]].forEach(function (v) {
          var p = geom.pointFor(primary, coord, v[1], vopts);
          if (p) anchors.push({ t: v[0], p: p, cls: 'is-vertex' });
        });
      } else if (primary.dim === 1 || primary.dim === 2) {
        var offM = primary.offset || [0, 0, 0];
        var gm = primary.gens || [];
        var pNames = (primary.names && primary.names.length) ? primary.names
          : ((state.custom && state.custom.names) || []);
        var activeIdx = [];
        if (primary.weights && !(primary.mergedGroups && primary.mergedGroups.length)) {
          for (var wi = 0; wi < primary.weights.length; wi++) {
            if (primary.weights[wi] > 1e-9) activeIdx.push(wi);
          }
        }
        var sumM = [offM[0], offM[1], offM[2]];
        for (var mg = 0; mg < gm.length; mg++) {
          sumM[0] += gm[mg][0]; sumM[1] += gm[mg][1]; sumM[2] += gm[mg][2];
        }
        var marks = [['K', [0, 0, 0]]];
        if (primary.dim === 1 && gm.length) {
          var idx1 = activeIdx.length ? activeIdx[0] : 0;
          marks.push([pNames[idx1] || 'P1', [offM[0] + gm[0][0], offM[1] + gm[0][1], offM[2] + gm[0][2]]]);
        } else if (primary.dim === 2 && gm.length >= 2) {
          var idx2a = activeIdx.length >= 2 ? activeIdx[0] : 0;
          var idx2b = activeIdx.length >= 2 ? activeIdx[1] : 1;
          marks.push([pNames[idx2a] || 'P1', [offM[0] + gm[0][0], offM[1] + gm[0][1], offM[2] + gm[0][2]]]);
          marks.push([pNames[idx2b] || 'P2', [offM[0] + gm[1][0], offM[1] + gm[1][1], offM[2] + gm[1][2]]]);
          marks.push(['Σ', sumM]);
        }
        marks.forEach(function (m) {
          var p = geom.pointForXyz(primary, coord, m[1], vopts);
          if (!p && m[0] === 'K') {
            var eps = 1e-6;
            var q = geom.pointForXyz(primary, coord, [sumM[0] * eps, sumM[1] * eps, sumM[2] * eps], vopts);
            if (q && isFinite(q[0]) && isFinite(q[1]) && isFinite(q[2])) {
              p = [q[0], q[1], q[2]];
              if (coord === 'xyy' || coord === 'uvy') p[1] = 0;
            }
          }
          if (p && isFinite(p[0]) && isFinite(p[1]) && isFinite(p[2])) {
            anchors.push({ t: m[0], p: p, cls: 'is-vertex' });
          }
        });
      }
      var builtLabels = anchors.map(function (a) {
        return { t: a.t, p: framePoint(a.p, frame), cls: a.cls || '', axis: a.axis, dx: a.dx || 0, dy: a.dy || 0 };
      });
      primaryCache = {
        key: primaryKey,
        mesh: mesh,
        fitLo: state.fitLo.slice(),
        fitHi: state.fitHi.slice(),
        grew: grew,
        labels: builtLabels
      };
    }

    var mesh = primaryCache.mesh;
    var grew = primaryCache.grew;
    state.fitLo = primaryCache.fitLo.slice();
    state.fitHi = primaryCache.fitHi.slice();
    state.labels = primaryCache.labels;
    if (lastLabelsKey !== primaryKey) {
      ensureLabels(state.labels.length);
      labelEls.forEach(function (el, i) {
        var l = state.labels[i];
        el.textContent = l ? l.t : '';
        el.className = 'c-vol-label' + (l && l.cls ? ' ' + l.cls : '');
      });
      lastLabelsKey = primaryKey;
    }

    if (lastAxesKey !== envKey) {
      uploadLines('axes', axes.pos, [0.45, 0.45, 0.48, 1]);
      lastAxesKey = envKey;
    }
    state.axesPos = axes.pos;

    /* ---------- 叠加层（按 envKey / refKey 缓存，只上传有变化的层） ---------- */
    var activeLayers = [];
    var liveLayers = {};
    function setLayerBuf(key, cacheKey, buildPos, color) {
      liveLayers[key] = true;
      var dynamic = key === 'overlayRgbwEnv';
      var cached = dynamic
        ? rgbwEnvelopeCache && rgbwEnvelopeCache.key === cacheKey && rgbwEnvelopeCache.pos
        : overlayDataCache[key + '|' + cacheKey];
      if (!cached) {
        var rawPos = buildPos();
        if (rawPos && rawPos.length) {
          cached = copyF32(rawPos);
          applyFrame(cached, frame);
        } else {
          cached = new Float32Array(0);
        }
        if (dynamic) rgbwEnvelopeCache = { key: cacheKey, pos: cached };
        else overlayDataCache[key + '|' + cacheKey] = cached;
      }
      if (cached.length) {
        activeLayers.push({ key: key, pos: cached });
        if (lastUploaded[key] !== cacheKey) {
          uploadLines(key, cached, color);
          lastUploaded[key] = cacheKey;
        }
      } else if (buffers[key]) {
        buffers[key].count = 0;
        lastUploaded[key] = '';
      }
    }

    if (state.layers.pointer && pointerSpace) {
      setLayerBuf('overlayPointer', envKey, function () {
        return geom.buildCustomGrid(pointerSpace, coord, pointerSpace.ringStep || 4, 6, vopts).pos;
      }, [0.20, 0.24, 0.34, 1]);
    }
    if (state.layers.munsell && MUNSELL && MUNSELL.points && pointerSpace) {
      setLayerBuf('overlayMunsell', envKey, function () {
        var mp = [];
        for (var mi = 0; mi < MUNSELL.points.length; mi++) {
          var mrow = MUNSELL.points[mi];
          var mx = mrow[0], my = mrow[1], mY = mrow[2] / 100;
          if (!(my > 1e-4) || !(mY > 0)) continue;
          var mxyz = [mx * mY / my, mY, (1 - mx - my) * mY / my];
          var mq = geom.pointForXyz(pointerSpace, coord, mxyz, vopts);
          if (!mq || !isFinite(mq[0]) || !isFinite(mq[1]) || !isFinite(mq[2])) continue;
          mp.push(mq[0], mq[1], mq[2]);
        }
        return mp;
      }, [0.26, 0.26, 0.30, 0.5]);
    }
    var locusInfo = geom.locusAvailability ? geom.locusAvailability(primary, coord) : { valid: true, reason: '' };
    state.locusValid = !!locusInfo.valid;
    state.locusReason = locusInfo.reason || '';
    syncLocusToggle(locusInfo);
    if (state.layers.locus && state.locusValid && LOCUS3D && LOCUS3D.points && LOCUS3D.points.length > 2) {
      setLayerBuf('overlayLocus', envKey, function () {
        var lp = [], lprev = null, lfirst = null;
        for (var li = 0; li < LOCUS3D.points.length; li++) {
          var row = LOCUS3D.points[li];
          var lx = row[0], ly = row[1], lY = row[2];
          if (!(ly > 1e-4) || !(lY > 0)) { lprev = null; continue; }
          var lxyz = [lx * lY / ly, lY, (1 - lx - ly) * lY / ly];
          var q = geom.pointForXyz(locusRef, coord, lxyz, vopts);
          if (!q || !isFinite(q[0]) || !isFinite(q[1]) || !isFinite(q[2])) { lprev = null; continue; }
          var cur = [q[0], q[1], q[2]];
          if (lprev) lp.push(lprev[0], lprev[1], lprev[2], cur[0], cur[1], cur[2]);
          else lfirst = cur;
          lprev = cur;
        }
        if (lfirst && lprev && lfirst !== lprev) {
          lp.push(lprev[0], lprev[1], lprev[2], lfirst[0], lfirst[1], lfirst[2]);
        }
        return lp;
      }, [0.30, 0.30, 0.34, 1]);
    }
    if (state.ref && state.ref !== state.primary) {
      var refSpace = state.ref === CUSTOM_SLUG
        ? (customSpace || buildCustomSpace(state.custom || DEFAULT_CUSTOM))
        : spaceBySlug[state.ref];
      if (refSpace) {
        var refSpaceKey = state.ref === CUSTOM_SLUG ? (CUSTOM_SLUG + ':' + customVersion) : state.ref;
        var refKey = [refSpaceKey, envKey, N].join('|');
        liveLayers.overlayRef = true;
        var cachedRef = refLayerCache[refKey];
        if (!cachedRef) {
          var refGrid = refSpace.multi
            ? geom.buildMultiGrid(refSpace, coord, N, vopts)
            : geom.buildGrid(refSpace, coord, Math.min(N, 20), 3, vopts, true);
          cachedRef = copyF32(refGrid.pos);
          applyFrame(cachedRef, frame);
          refLayerCache[refKey] = cachedRef;
        }
        if (cachedRef.length) {
          activeLayers.push({ key: 'overlayRef', pos: cachedRef });
          if (lastUploaded.overlayRef !== refKey) {
            uploadLines('overlayRef', cachedRef, [0.86, 0.30, 0.12, 1]);
            lastUploaded.overlayRef = refKey;
          }
        } else if (buffers.overlayRef) {
          buffers.overlayRef.count = 0;
          lastUploaded.overlayRef = '';
        }
      }
    }
    /* RGBW 理论包络随独立通道权重及坐标参考白变化。 */
    if (state.primary === RGBW_SLUG && state.rgbw && state.rgbw.env &&
        primary.envelope && primary.envelope.dim === 3) {
      var envSpace = primary.envelope;
      var envelopeKey = [envKey, primary.baseSlug, primary.beta, primary.whiteY].join('|');
      setLayerBuf('overlayRgbwEnv', envelopeKey, function () {
        return geom.buildMultiGrid(envSpace, coord, 8, vopts).pos;
      }, [0.29, 0.42, 0.62, 0.55]);
    }
    ['overlayPointer', 'overlayMunsell', 'overlayLocus', 'overlayRef', 'overlayRgbwEnv'].forEach(function (k) {
      if (!liveLayers[k] && buffers[k]) { buffers[k].count = 0; lastUploaded[k] = ''; }
    });
    state.layerPos = activeLayers.map(function (sp) { return sp.pos; });

    /* ---------- 底部二维 1931 xy 马蹄形（仅 xyY） ----------
       几何只随光谱轨迹数据变；屏幕坐标还要过 frame，而 frame 由 envKey 决定，
       所以按 envKey 缓存变换后的顶点。开关本身走 lockCamera，不动相机。 */
    var xyKey = (state.coord === 'xyy' && state.xyFloor &&
      LOCUS3D && LOCUS3D.points && LOCUS3D.points.length > 2) ? envKey : '';
    if (xyKey) {
      var xyMesh = xyFloorCache[xyKey];
      if (!xyMesh) {
        xyMesh = geom.buildXyHorseshoe(LOCUS3D.points, cfg.srgbMatrix);
        if (xyMesh && xyMesh.pos.length) {
          applyFrame(xyMesh.pos, frame);
          applyFrame(xyMesh.outline, frame);
        }
        xyFloorCache[xyKey] = xyMesh;
      }
      if (xyMesh && xyMesh.pos.length && xyMesh.idx.length) {
        if (lastUploaded.xyFloor !== xyKey) {
          uploadFlat('xyFloor', xyMesh);
          lastUploaded.xyFloor = xyKey;
        }
        if (lastUploaded.xyFloorOutline !== xyKey) {
          uploadLines('xyFloorOutline', xyMesh.outline, [0.25, 0.25, 0.28, 0.75]);
          lastUploaded.xyFloorOutline = xyKey;
        }
      } else {
        if (buffers.xyFloor) buffers.xyFloor.count = 0;
        if (buffers.xyFloorOutline) buffers.xyFloorOutline.count = 0;
        lastUploaded.xyFloor = '';
        lastUploaded.xyFloorOutline = '';
      }
    } else {
      if (buffers.xyFloor) buffers.xyFloor.count = 0;
      if (buffers.xyFloorOutline) buffers.xyFloorOutline.count = 0;
      lastUploaded.xyFloor = '';
      lastUploaded.xyFloorOutline = '';
    }

    if (state.grid) {
      if (!gridCache || gridCache.key !== primaryKey) {
        var grid = primary.multi
          ? geom.buildMultiGrid(primary, coord, N, vopts)
          : geom.buildGrid(primary, coord, N, Math.max(2, Math.round(N / 6)), vopts, true);
        applyFrame(grid.pos, frame);
        gridCache = { key: primaryKey, pos: grid.pos };
      }
      if (lastUploaded.grid !== primaryKey) {
        uploadLines('grid', gridCache.pos, [0.16, 0.16, 0.18, 0.30]);
        lastUploaded.grid = primaryKey;
      }
    } else if (buffers.grid) {
      buffers.grid.count = 0;
      lastUploaded.grid = '';
    }

    var isPointer = !!(state.layers.pointer && pointerSpace);
    var pointsWrap = document.querySelector('[data-vol-points]');
    if (pointsWrap) pointsWrap.hidden = !isPointer;
    if (isPointer && state.points) {
      setLayerBuf('points', envKey, function () {
        var raw = geom.dataPoints(pointerSpace);
        var dp = [];
        for (var qi = 0; qi < raw.length; qi += 3) {
          var q = geom.pointForXyz(pointerSpace, coord, [raw[qi], raw[qi + 1], raw[qi + 2]], vopts);
          if (!q) continue;
          dp.push(q[0], q[1], q[2]);
        }
        return dp;
      }, [0.10, 0.10, 0.12, 0.9]);
    } else if (buffers.points) {
      buffers.points.count = 0;
      lastUploaded.points = '';
    }

    state.mesh = mesh;
    state.frame = frame;
    state.bbox = mesh.bbox;
    if (!lockCamera && (!keepView || grew || state.fitGrown)) fitCamera();
    if (!lockCamera) state.fitGrown = grew;
    updateLegend();
    if (/voldebug/.test(location.search)) {
      var bb3 = [Infinity, Infinity, Infinity], bb4 = [-Infinity, -Infinity, -Infinity];
      for (var bi = 0; bi < mesh.pos.length; bi += 3) {
        for (var bk = 0; bk < 3; bk++) {
          if (mesh.pos[bi + bk] < bb3[bk]) bb3[bk] = mesh.pos[bi + bk];
          if (mesh.pos[bi + bk] > bb4[bk]) bb4[bk] = mesh.pos[bi + bk];
        }
      }
      window.__volSet = function (o) {
        if (o.yaw !== undefined) state.yaw = o.yaw;
        if (o.pitch !== undefined) state.pitch = o.pitch;
        if (o.dist !== undefined) state.zoom = Math.min(3, Math.max(0.4, state.fitDist / o.dist));
        if (o.proj !== undefined) { state.proj = o.proj; fitCamera(); }
        if (o.coord !== undefined) { state.coord = o.coord; rebuild(); return; }
        requestRender();
      };
      window.__volState = function () {
        var clip = clipPlanes();
        return {
          proj: state.proj, yaw: state.yaw, pitch: state.pitch,
          dist: state.dist, zoom: state.zoom,
          fitDist: state.fitDist, fitHalfH: state.fitHalfH,
          fitCenter: viewCenter().slice(), fitRadius: viewRadius(),
          camDist: clip.dist, near: clip.near, far: clip.far,
          missing: state.mesh ? state.mesh.missing : null,
          repaired: state.mesh ? state.mesh.repaired : null,
          primary: state.primary,
          rgbw: state.rgbw ? {
            base: state.rgbw.base, mode: state.rgbw.mode, beta: state.rgbw.beta,
            refScale: state.rgbw.refScale, env: state.rgbw.env
          } : null,
          wlo: rgbwSpace ? rgbwSpace.wlo : null,
          clo: rgbwSpace ? rgbwSpace.clo : null,
          rgbwEnvelopeCacheEntries: rgbwEnvelopeCache ? 1 : 0,
          locusValid: state.locusValid,
          locusReason: state.locusReason
        };
      };
      window.__volAxes = axes;
      window.__vol = {
        coord: coord,
        proj: state.proj,
        camera: {
          yaw: state.yaw,
          pitch: state.pitch,
          dist: state.dist,
          zoom: state.zoom,
          fitDist: state.fitDist,
          fitHalfH: state.fitHalfH
        },
        bbox: [bb3, bb4],
        frame: frame,
        ref: state.ref,
        layers: activeLayers.map(function (sp) { return { key: sp.key, verts: sp.pos.length / 3 }; }),
        missing: mesh.missing,
        repaired: mesh.repaired,
        sample: primary.multi ? null : {
          W: geom.pointFor(primary, coord, [1, 1, 1], vopts),
          K: geom.pointFor(primary, coord, [0, 0, 0], vopts),
          R: geom.pointFor(primary, coord, [1, 0, 0], vopts),
          G: geom.pointFor(primary, coord, [0, 1, 0], vopts)
        }
      };
    }
    requestRender();
  }


  /* 在当前朝向下，把取景框投影塞进画布的 86%：
     透视求最小距离，正交求最小半高。两份都存下来，切换投影时不必重算。
     取景框是 rebuild 里算好的 state.fitLo/fitHi（坐标系参考范围 ∪ 当前色体），
     所以同一坐标下换色彩空间不会重新取景。 */
  function fitCamera() {
    if (!state.fitLo || !state.mesh) return;
    var bb = [state.fitLo.slice(), state.fitHi.slice()];
    var corners = [];
    for (var c = 0; c < 8; c++) {
      corners.push([
        bb[(c & 1) ? 1 : 0][0],
        bb[(c & 2) ? 1 : 0][1],
        bb[(c & 4) ? 1 : 0][2]
      ]);
    }
    /* 取景框的中心与外接球半径：相机绕着它转、近远裁剪面按它算。
       内置色彩空间下这两个数接近 [0,0,0] / 1，对旧视图没有视觉回归。 */
    var fc = [
      (bb[0][0] + bb[1][0]) * 0.5,
      (bb[0][1] + bb[1][1]) * 0.5,
      (bb[0][2] + bb[1][2]) * 0.5
    ];
    var fr = 0.5 * Math.hypot(bb[1][0] - bb[0][0], bb[1][1] - bb[0][1], bb[1][2] - bb[0][2]) || 1;
    state.fitCenter = fc;
    state.fitRadius = fr;

    var aspect = canvas.width / Math.max(1, canvas.height);
    var cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
    var dir = [cp * Math.sin(state.yaw), sp, cp * Math.cos(state.yaw)];
    var up = orbitUp(state.yaw, state.pitch);

    /* 透视距离按半径定搜索区间：色体再大也找得到「刚好装下」的距离。
       步长按比例给，迭代次数恒定 ~200 次，不会因为色体大而变卡。 */
    var dMin = Math.max(1.4, fr * 1.35);
    var dMax = Math.max(12, fr * 12);
    var steps = 200;
    var best = dMax;
    for (var si = 0; si <= steps; si++) {
      var d = dMin + (dMax - dMin) * si / steps;
      var eye = [fc[0] + dir[0] * d, fc[1] + dir[1] * d, fc[2] + dir[2] * d];
      var view = lookAt(eye, fc, up);
      var proj = perspective(30 * Math.PI / 180, aspect,
        Math.max(0.05, d - fr * 1.5), d + fr * 2.5);
      var vp = mul4(proj, view);
      var worst = 0;
      for (var ci = 0; ci < corners.length; ci++) {
        var p0 = corners[ci];
        var x = vp[0] * p0[0] + vp[4] * p0[1] + vp[8] * p0[2] + vp[12];
        var y = vp[1] * p0[0] + vp[5] * p0[1] + vp[9] * p0[2] + vp[13];
        var w = vp[3] * p0[0] + vp[7] * p0[1] + vp[11] * p0[2] + vp[15];
        if (w <= 0.01) { worst = 9; break; }
        worst = Math.max(worst, Math.abs(x / w), Math.abs(y / w));
      }
      if (worst <= 0.86) { best = d; break; }
    }

    // 正交：角点转到视空间后，取横向/纵向需要的最大半高
    var rot = lookAt([fc[0] + dir[0] * 10, fc[1] + dir[1] * 10, fc[2] + dir[2] * 10], fc, up);
    var need = 1e-3;
    for (var ci2 = 0; ci2 < corners.length; ci2++) {
      var p1 = corners[ci2];
      var ox = p1[0] - fc[0], oy = p1[1] - fc[1], oz = p1[2] - fc[2];
      var vx = rot[0] * ox + rot[4] * oy + rot[8] * oz;
      var vy = rot[1] * ox + rot[5] * oy + rot[9] * oz;
      need = Math.max(need, Math.abs(vy), Math.abs(vx) / aspect);
    }
    state.fitDist = best;
    state.fitHalfH = need / 0.86;
    state.dist = state.fitDist / state.zoom;
  }

  /* ---------- 绘制 ---------- */

  var VP = new Float32Array(16);
  var dirty = true;
  var renderVersion = 0;
  var rafId = 0;
  var lastTime = 0;
  var AUTO_RAD_PER_SEC = 0.0035 * 60;

  function scheduleFrame() {
    if (rafId) return;
    rafId = requestAnimationFrame(frameLoop);
  }

  function requestRender() {
    host.setAttribute('data-vol-state-version', ++renderVersion);
    dirty = true;
    scheduleFrame();
  }

  /* 只有画幅比例真的变了才重新取景。滚动条出现/消失、子像素抖动只改像素尺寸，
     不该动相机——否则旋转视角后一开关叠加层（页面高度微变），画面就缩放。
     页面的 .c-vol-stage 是 aspect-ratio + max-height，高度被卡住时宽度抖十几像素
     也会改比例，所以再要求尺寸至少变 24 CSS px 才算真的改版式。 */
  var lastAspect = null, lastPxW = 0, lastPxH = 0;
  var REFIT_MIN_CSS_PX = 24;

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = canvas.clientWidth || host.clientWidth;
    var h = canvas.clientHeight || Math.round(w * 0.72);
    var nw = Math.round(w * dpr), nh = Math.round(h * dpr);
    if (canvas.width !== nw || canvas.height !== nh) {
      canvas.width = nw;
      canvas.height = nh;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    var aspect = canvas.width / Math.max(1, canvas.height);
    var bigEnough = Math.abs(canvas.width - lastPxW) >= REFIT_MIN_CSS_PX * dpr ||
      Math.abs(canvas.height - lastPxH) >= REFIT_MIN_CSS_PX * dpr;
    // 画幅比例变了，取景也跟着变；zoom 保留，用户的缩放不会被重置
    if (lastAspect === null || (bigEnough && Math.abs(aspect - lastAspect) > 0.01)) {
      lastAspect = aspect;
      lastPxW = canvas.width;
      lastPxH = canvas.height;
      fitCamera();
    }
    requestRender();
  }

  /* 相机取景框：中心与外接球半径。内置空间下中心 ≈ [0,0,0]、半径 ≈ 1，
     大尺度色体（多基色把某个 Y 拉到几十、RGBW 峰值白放大）时这套数会跟着变大，
     近远裁剪面与正交相机距离都按它算，不再写死「半径约 1」。 */
  function viewCenter() {
    var c = state.fitCenter;
    return (c && isFinite(c[0]) && isFinite(c[1]) && isFinite(c[2])) ? c : [0, 0, 0];
  }
  function viewRadius() {
    var r = state.fitRadius;
    return (isFinite(r) && r > 1e-6) ? r : 1;
  }
  /* 正交相机放在 2.5 倍半径之外：远平面 2×eye，物体后侧（eye + r）永远在远平面内 */
  function orthoEyeDist() {
    return Math.max(ORTHO_EYE, viewRadius() * 2.5);
  }
  /* 透视相机离外接球心不能太近：太近时近平面会把色体切开（看起来像破面）。 */
  function perspDistance() {
    return Math.max(Math.max(1.3, viewRadius() * 1.25), state.dist);
  }
  /* 当前投影的相机距离与近远裁剪面——draw 与调试读数共用一份，避免两处漂移 */
  function clipPlanes() {
    var r = viewRadius();
    if (state.proj === 'ortho') {
      var e = orthoEyeDist();
      return { near: 0.05, far: 2 * e, dist: e };
    }
    var d = perspDistance();
    return { near: Math.max(0.05, d - r * 1.5), far: d + r * 2.5, dist: d };
  }

  function cameraDistance() { return clipPlanes().dist; }

  function cameraEye() {
    var d = cameraDistance();
    var c = viewCenter();
    var cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
    return [c[0] + d * cp * Math.sin(state.yaw), c[1] + d * sp, c[2] + d * cp * Math.cos(state.yaw)];
  }

  function draw() {
    dirty = false;
    var aspect = canvas.width / Math.max(1, canvas.height);
    var eye = cameraEye();
    var center = viewCenter();
    var clip = clipPlanes();
    var proj;
    if (state.proj === 'ortho') {
      proj = ortho(state.fitHalfH / state.zoom, aspect, clip.near, clip.far);
    } else {
      proj = perspective(30 * Math.PI / 180, aspect, clip.near, clip.far);
    }
    var view = lookAt(eye, center, orbitUp(state.yaw, state.pitch));
    VP = mul4(proj, view);

    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    if (state.cull) {
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      if (gl.frontFace) gl.frontFace(state.rightHanded ? gl.CCW : gl.CW);
    } else {
      gl.disable(gl.CULL_FACE);
    }

    /* 底部马蹄形先画：不写深度，色体随后正常盖在它上面，
       也不会和地面网格 / 色体底角 z-fighting。 */
    if (buffers.xyFloor && buffers.xyFloor.count) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      drawFlat('xyFloor', 0.48);
      drawLines('xyFloorOutline');
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // 实体
    var b = buffers.primary;
    if (b && b.count) {
      gl.useProgram(solidProg);
      gl.uniformMatrix4fv(solidLoc.vp, false, VP);
      gl.uniform1f(solidLoc.zSign, state.frame.zSign);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.pos);
      gl.enableVertexAttribArray(solidLoc.pos);
      gl.vertexAttribPointer(solidLoc.pos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.nor);
      gl.enableVertexAttribArray(solidLoc.nor);
      gl.vertexAttribPointer(solidLoc.nor, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.col);
      gl.enableVertexAttribArray(solidLoc.col);
      gl.vertexAttribPointer(solidLoc.col, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.idx);
      gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0);
      gl.disableVertexAttribArray(solidLoc.pos);
      gl.disableVertexAttribArray(solidLoc.nor);
      gl.disableVertexAttribArray(solidLoc.col);
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    drawLines('grid');
    /* 参考层全部压在实体之上：这些层是「顺手打开来对表」的，
       被色体挡住就没法对照了（光谱轨迹在三角形里的那一段尤其明显） */
    gl.disable(gl.DEPTH_TEST);
    drawLines('overlayRef');
    drawLines('overlayRgbwEnv');
    drawLines('overlayLocus');
    drawLines('overlayMacadam');
    drawLines('overlayPointer');
    drawTinyPoints('overlayMunsell');
    drawPoints('points');
    gl.enable(gl.DEPTH_TEST);
    drawLines('axes');
    gl.disable(gl.BLEND);

    updateLabels(proj, view);
    if (b && b.count > 0 && canvas.width > 0 && canvas.height > 0 && !gl.isContextLost()) {
      host.setAttribute('data-vol-rendered-version', renderVersion);
    }
  }

  function drawFlat(key, alpha) {
    var b = buffers[key];
    if (!b || !b.count || !b.pos) return;
    gl.useProgram(flatProg);
    gl.uniformMatrix4fv(flatLoc.vp, false, VP);
    gl.uniform1f(flatLoc.alpha, alpha);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.pos);
    gl.enableVertexAttribArray(flatLoc.pos);
    gl.vertexAttribPointer(flatLoc.pos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.col);
    gl.enableVertexAttribArray(flatLoc.col);
    gl.vertexAttribPointer(flatLoc.col, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.idx);
    gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0);
    gl.disableVertexAttribArray(flatLoc.pos);
    gl.disableVertexAttribArray(flatLoc.col);
  }

  function drawLines(key) {
    var b = buffers[key];
    if (!b || !b.count || !b.pos) return;
    gl.useProgram(lineProg);
    gl.uniformMatrix4fv(lineLoc.vp, false, VP);
    gl.uniform1f(lineLoc.bias, (key === 'grid' || key === 'locus') ? 0.0009 : 0);
    gl.uniform1f(lineLoc.pointSize, 1);
    gl.uniform1f(lineLoc.round, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.pos);
    gl.enableVertexAttribArray(lineLoc.pos);
    gl.vertexAttribPointer(lineLoc.pos, 3, gl.FLOAT, false, 0, 0);
    gl.vertexAttrib4fv(lineLoc.col, b.color);
    gl.disableVertexAttribArray(lineLoc.col);
    gl.drawArrays(gl.LINES, 0, b.count);
    gl.disableVertexAttribArray(lineLoc.pos);
  }

  /* 实测格点：圆点。先铺一圈浅色底再压深色，深色区（红/品红）也分得清；
     depth bias 比网格线大，避免被表面切掉半个点。 */
  /* 密集点云（Munsell 2734）：单色小点，没有白底，免得糊成一片 */
  function drawTinyPoints(key) {
    var b = buffers[key];
    if (!b || !b.count || !b.pos) return;
    gl.useProgram(lineProg);
    gl.uniformMatrix4fv(lineLoc.vp, false, VP);
    gl.uniform1f(lineLoc.bias, 0.0030);
    gl.uniform1f(lineLoc.round, 1);
    gl.uniform1f(lineLoc.pointSize, Math.max(1.5, 2 * (window.devicePixelRatio || 1)));
    gl.bindBuffer(gl.ARRAY_BUFFER, b.pos);
    gl.enableVertexAttribArray(lineLoc.pos);
    gl.vertexAttribPointer(lineLoc.pos, 3, gl.FLOAT, false, 0, 0);
    gl.disableVertexAttribArray(lineLoc.col);
    gl.vertexAttrib4fv(lineLoc.col, b.color);
    gl.drawArrays(gl.POINTS, 0, b.count);
    gl.disableVertexAttribArray(lineLoc.pos);
  }

  function drawPoints(key) {
    var b = buffers[key];
    if (!b || !b.count || !b.pos) return;
    gl.useProgram(lineProg);
    gl.uniformMatrix4fv(lineLoc.vp, false, VP);
    gl.uniform1f(lineLoc.round, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.pos);
    gl.enableVertexAttribArray(lineLoc.pos);
    gl.vertexAttribPointer(lineLoc.pos, 3, gl.FLOAT, false, 0, 0);
    gl.disableVertexAttribArray(lineLoc.col);
    var dpr = window.devicePixelRatio || 1;
    var size = Math.max(3, 3 * dpr);
    gl.uniform1f(lineLoc.bias, 0.0040);
    gl.uniform1f(lineLoc.pointSize, size + dpr);
    gl.vertexAttrib4fv(lineLoc.col, [1, 1, 1, 0.7]);
    gl.drawArrays(gl.POINTS, 0, b.count);
    gl.uniform1f(lineLoc.bias, 0.0045);
    gl.uniform1f(lineLoc.pointSize, size);
    gl.vertexAttrib4fv(lineLoc.col, b.color);
    gl.drawArrays(gl.POINTS, 0, b.count);
    gl.disableVertexAttribArray(lineLoc.pos);
  }

  function project(p, w0, h0) {
    var x = p[0], y = p[1], z = p[2];
    var cx = VP[0] * x + VP[4] * y + VP[8] * z + VP[12];
    var cy = VP[1] * x + VP[5] * y + VP[9] * z + VP[13];
    var cw = VP[3] * x + VP[7] * y + VP[11] * z + VP[15];
    if (cw <= 0.001) return null;
    return [(cx / cw * 0.5 + 0.5) * w0, (0.5 - cy / cw * 0.5) * h0];
  }

  function updateLabels() {
    var w = canvas.clientWidth, h = canvas.clientHeight;
    var topLike = Math.abs(Math.cos(state.pitch)) < 0.25;
    var placed = [];
    function overlaps(b) {
      for (var k = 0; k < placed.length; k++) {
        var a = placed[k];
        if (b.l < a.r && b.r > a.l && b.t < a.b && b.b > a.t) return true;
      }
      return false;
    }
    var items = state.labels.map(function (l, i) {
      var el = labelEls[i];
      if (!el) return null;
      var dx = l.dx || 0, dy = l.dy || 0;
      var s = project(l.p, w, h);
      var prio = l.cls === 'is-axis-name' ? (l.axis === 1 ? 1 : 0)
               : l.cls === 'is-vertex' ? 2 : 3;
      return { l: l, el: el, s: s, dx: dx, dy: dy, prio: prio, idx: i };
    }).filter(Boolean);

    items.sort(function (a, b) { return a.prio - b.prio || a.idx - b.idx; });

    items.forEach(function (item) {
      var l = item.l, el = item.el, s = item.s;
      if (!s || (topLike && l.axis === 1)) {
        el.style.opacity = '0';
        return;
      }
      var x = s[0] + item.dx, y = s[1] + item.dy;
      var bw = Math.max(14, el.offsetWidth || (l.t.length * 6.5 + 4));
      var bh = Math.max(12, el.offsetHeight || 13);
      var padX = l.cls === 'is-axis' ? 4 : 2;
      var padY = l.cls === 'is-axis' ? 3 : 1;
      // 窄屏下固定偏移可能把轴名推到画布外。只约束投影点仍在视口内的轴名。
      if (l.cls === 'is-axis-name' && s[0] >= 0 && s[0] <= w && s[1] >= 0 && s[1] <= h) {
        x = Math.max(bw / 2 + padX, Math.min(w - bw / 2 - padX, x));
        y = Math.max(bh / 2 + padY, Math.min(h - bh / 2 - padY, y));
      }
      var box = { l: x - bw / 2 - padX, r: x + bw / 2 + padX, t: y - bh / 2 - padY, b: y + bh / 2 + padY };
      if (l.cls === 'is-axis' && overlaps(box)) {
        el.style.opacity = '0';
        return;
      }
      if (l.cls === 'is-axis-name' && overlaps(box)) {
        var nudges = [[0, -14], [-18, 0], [18, 0], [0, 14]];
        for (var ni = 0; ni < nudges.length; ni++) {
          var nx = x + nudges[ni][0], ny = y + nudges[ni][1];
          var nb = { l: nx - bw / 2 - 2, r: nx + bw / 2 + 2, t: ny - bh / 2 - 1, b: ny + bh / 2 + 1 };
          if (nb.l >= 0 && nb.r <= w && nb.t >= 0 && nb.b <= h && !overlaps(nb)) { x = nx; y = ny; box = nb; break; }
        }
      }
      placed.push(box);
      el.style.opacity = '1';
      el.style.left = x.toFixed(1) + 'px';
      el.style.top = y.toFixed(1) + 'px';
    });
  }

  function frameLoop(now) {
    if (rgbwInputPending) applyRgbw(true);
    rafId = 0;
    if (state.auto) {
      if (lastTime > 0 && typeof now === 'number') {
        var dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.1);
        state.yaw += AUTO_RAD_PER_SEC * dt;
      }
      lastTime = typeof now === 'number' ? now : (root.performance ? root.performance.now() : Date.now());
      dirty = true;
    } else {
      lastTime = 0;
    }
    if (dirty) draw();
    if (state.auto || dirty) scheduleFrame();
  }

  /* ---------- 交互 ---------- */

  var pointers = new Map();
  var pinchStart = 0, pinchDist = 0;

  /* 一上手拖拽就停掉自动旋转：两者同时生效会互相打架 */
  function stopAutoRotate() {
    if (!state.auto) return;
    state.auto = false;
    var box = document.getElementById('vol-auto');
    if (box) box.checked = false;
    requestRender();
  }

  canvas.addEventListener('pointerdown', function (e) {
    stopAutoRotate();
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      var it = Array.from(pointers.values());
      pinchStart = Math.hypot(it[0].x - it[1].x, it[0].y - it[1].y);
      pinchDist = state.zoom;
    }
    canvas.classList.add('is-dragging');
  });

  canvas.addEventListener('pointermove', function (e) {
    var prev = pointers.get(e.pointerId);
    if (!prev) return;
    var dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    prev.x = e.clientX; prev.y = e.clientY;
    if (pointers.size >= 2) {
      var it = Array.from(pointers.values());
      var d = Math.hypot(it[0].x - it[1].x, it[0].y - it[1].y);
      if (pinchStart > 0) {
        // 两指张开 = 放大：zoom 变大，透视距离与正交半高同步变小
        state.zoom = clampZoom(pinchDist * Math.max(1, d) / pinchStart);
        updateZoom();
      }
      return;
    }
    state.yaw -= dx * 0.009;
    state.pitch = Math.max(-HALF_PI, Math.min(HALF_PI, state.pitch + dy * 0.009));
    requestRender();
  });

  function release(e) {
    pointers.delete(e.pointerId);
    if (!pointers.size) canvas.classList.remove('is-dragging');
    pinchStart = 0;
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  function clampZoom(z) { return Math.min(3, Math.max(0.4, z)); }
  function updateZoom() {
    state.dist = state.fitDist / state.zoom;
    requestRender();
  }

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    state.zoom = clampZoom(state.zoom * Math.exp(-e.deltaY * 0.0012));
    updateZoom();
  }, { passive: false });

  canvas.addEventListener('dblclick', function () { resetView(); });

  canvas.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var step = 0.08;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stopAutoRotate();
      state.yaw -= step;
      requestRender();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stopAutoRotate();
      state.yaw += step;
      requestRender();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      stopAutoRotate();
      state.pitch = Math.min(HALF_PI, state.pitch + step);
      requestRender();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      stopAutoRotate();
      state.pitch = Math.max(-HALF_PI, state.pitch - step);
      requestRender();
    } else if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
      e.preventDefault();
      state.zoom = clampZoom(state.zoom * 1.12);
      updateZoom();
    } else if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
      e.preventDefault();
      state.zoom = clampZoom(state.zoom / 1.12);
      updateZoom();
    }
  });

  /* 正俯视：pitch 到 90°，yaw 归零，按当前朝向重新取景。
     xyY 这类「高度场」只有真正的正上方才看得清。 */
  function topView() {
    state.yaw = 0;
    state.pitch = HALF_PI;
    state.zoom = 1;
    fitCamera();
    requestRender();
  }

  function resetView() {
    state.yaw = 0.72;
    state.pitch = 0.34;
    state.zoom = 1;
    fitCamera();
    requestRender();
  }

  /* ---------- 控件 ---------- */

  function bind(id, ev, fn) {
    var el = document.getElementById(id);
    if (el) el.addEventListener(ev, fn);
    return el;
  }

  /* ---------- 自定义多基色面板 ---------- */
  var customPanel = document.querySelector('[data-vol-custom]');
  var customStatus = document.querySelector('[data-vol-custom-status]');
  var lockedRows = new Set();
  var WHITE_PRESETS = {
    d65: [0.3127, 0.3290],
    d50: [0.3457, 0.3585],
    dci: [0.3140, 0.3510],
    c: [0.31006, 0.31616]
  };

  function setStatus(msg) {
    if (customStatus) customStatus.textContent = msg;
  }

  function customN() {
    var el = document.getElementById('vol-custom-n');
    return el ? +el.value : 4;
  }

  function matchPreset(w) {
    if (!w) return 'custom';
    var hit = 'custom';
    Object.keys(WHITE_PRESETS).forEach(function (k) {
      var p = WHITE_PRESETS[k];
      if (Math.abs(p[0] - w[0]) < 5e-4 && Math.abs(p[1] - w[1]) < 5e-4) hit = k;
    });
    return hit;
  }

  function resolveRowNames(prim, rawNames, n) {
    var used = [];
    if (rawNames) {
      for (var u = 0; u < n; u++) {
        if (rawNames[u]) used.push(String(rawNames[u]));
      }
    }
    var out = [];
    for (var i = 0; i < n; i++) {
      var p = prim[i] || [0.4, 0.4];
      var given = rawNames && rawNames[i] !== undefined && rawNames[i] !== null ? String(rawNames[i]) : undefined;
      if (given !== undefined) {
        out.push(given);
      } else {
        var inf = geom.inferPrimaryName ? geom.inferPrimaryName(p, used) : ('P' + (i + 1));
        used.push(inf);
        out.push(inf);
      }
    }
    return out;
  }

  /* 每行：色块 + 名称输入框 + x + y + [联动 Y 滑块 + Y 数值框 + 锁按钮] */
  function renderCustomRows(data) {
    var box = document.getElementById('vol-custom-rows');
    if (!box) return;
    var n = Math.max(1, Math.min(8, customN()));
    var prim = (data && data.primaries) || [];
    var names = resolveRowNames(prim, data && data.names, n);
    var weights = (data && (data.weights || data.autoWeights)) || null;
    var auto = autoYOn();
    box.innerHTML = '';
    for (var i = 0; i < n; i++) {
      (function (rowIdx) {
        var p = prim[rowIdx] || [0.4, 0.4];
        var row = document.createElement('div');
        row.className = 'c-vol-custom-pri';
        var mark = document.createElement('span');
        mark.className = 'c-vol-custom-mark';
        var sw = document.createElement('span');
        sw.className = 'swatch';
        var iName = document.createElement('input');
        iName.type = 'text';
        iName.maxLength = 12;
        iName.value = names[rowIdx];
        iName.placeholder = 'P' + (rowIdx + 1);
        iName.setAttribute('data-name', '1');
        iName.setAttribute('aria-label', T('基色名称', 'Primary name'));
        mark.appendChild(sw); mark.appendChild(iName);

        var ix = document.createElement('input');
        ix.type = 'text'; ix.value = Number(p[0]).toFixed(4); ix.setAttribute('data-x', '1');
        var iy = document.createElement('input');
        iy.type = 'text'; iy.value = Number(p[1]).toFixed(4); iy.setAttribute('data-y', '1');

        var yCell = document.createElement('div');
        yCell.className = 'c-vol-custom-ycell';
        var iYrange = document.createElement('input');
        iYrange.type = 'range';
        iYrange.min = '0';
        iYrange.max = '1';
        iYrange.step = '0.001';
        iYrange.setAttribute('data-yrange', '1');
        iYrange.setAttribute('aria-label', (names[rowIdx] || ('P' + (rowIdx + 1))) + ' Y');
        iYrange.hidden = true;

        var iYv = document.createElement('input');
        iYv.type = 'text'; iYv.setAttribute('data-yv', '1');
        iYv.title = T('该基色满值时的 Y（参考白按所选口径定）', 'Y at full value (reference white depends on the mode)');
        if (weights && isFinite(weights[rowIdx])) {
          var initW = Number(weights[rowIdx]);
          iYv.value = initW.toFixed(6);
          if (!auto) {
            var clampedW = Math.max(0, initW);
            iYrange.max = clampedW > 1 ? String(Math.ceil(clampedW * 10) / 10) : '1';
            iYrange.value = String(clampedW);
          } else {
            iYrange.value = String(Math.max(0, Math.min(1, initW)));
          }
        } else if (!auto) {
          /* 手动口径下没有现成 Y：先均分，用户再改 */
          var defW = 1 / n;
          iYv.value = defW.toFixed(6);
          iYrange.value = String(defW);
        } else {
          iYrange.value = '0';
        }
        iYv.disabled = auto;

        var iLock = document.createElement('button');
        iLock.type = 'button';
        iLock.className = 'c-vol-ylock';
        iLock.setAttribute('data-ylock', '1');
        iLock.setAttribute('aria-pressed', 'false');
        iLock.textContent = '🔓';
        iLock.title = T('锁定该通道 Y', 'Lock this channel Y');
        iLock.hidden = true;

        yCell.appendChild(iYrange);
        yCell.appendChild(iYv);
        yCell.appendChild(iLock);

        row.appendChild(mark); row.appendChild(ix); row.appendChild(iy); row.appendChild(yCell);
        box.appendChild(row);

        ix.addEventListener('input', function () {
          updateSwatches();
          applyCustom({ live: true, resetSplit: autoYOn() });
        });
        ix.addEventListener('change', function () {
          applyCustom({ live: true, commit: true, resetSplit: autoYOn() });
        });
        iy.addEventListener('input', function () {
          updateSwatches();
          applyCustom({ live: true, resetSplit: autoYOn() });
        });
        iy.addEventListener('change', function () {
          applyCustom({ live: true, commit: true, resetSplit: autoYOn() });
        });
        iName.addEventListener('input', function () {
          applyCustom({ live: true });
        });
        iYrange.addEventListener('input', function () {
          var v = parseFloat(iYrange.value);
          if (!isFinite(v)) return;
          if (!autoYOn()) {
            iYv.value = v.toFixed(6);
            applyCustom({ live: true });
            return;
          }
          solveAndApplyRowChange(rowIdx, v, false);
        });
        iYrange.addEventListener('change', function () {
          var v = parseFloat(iYrange.value);
          if (!isFinite(v)) return;
          if (!autoYOn()) {
            iYv.value = v.toFixed(6);
            applyCustom({ live: true, commit: true });
            return;
          }
          solveAndApplyRowChange(rowIdx, v, true);
        });
        iYv.addEventListener('input', function () {
          if (autoYOn()) return;
          var v = parseFloat(iYv.value);
          if (isFinite(v) && v >= 0) {
            iYrange.max = v > 1 ? String(Math.ceil(v * 10) / 10) : '1';
            iYrange.value = String(v);
          }
          applyCustom({ live: true });
        });
        iYv.addEventListener('change', function () {
          if (!autoYOn()) {
            var vManual = parseFloat(iYv.value);
            if (isFinite(vManual) && vManual >= 0) {
              iYrange.max = vManual > 1 ? String(Math.ceil(vManual * 10) / 10) : '1';
              iYrange.value = String(vManual);
            }
            applyCustom({ live: true, commit: true });
            return;
          }
          if (validRows().length < 4) return;
          var v = parseFloat(iYv.value);
          if (isFinite(v) && v >= 0) {
            solveAndApplyRowChange(rowIdx, v, true);
          } else if (customSpace && customSpace.weights) {
            writeYColumn(customSpace.weights);
          }
        });
        iLock.addEventListener('click', function (e) {
          e.preventDefault();
          toggleRowLock(rowIdx);
        });
      })(i);
    }
    updateSwatches();
  }

  function readCustomRows() {
    var box = document.getElementById('vol-custom-rows');
    if (!box) return [];
    var out = [];
    Array.prototype.forEach.call(box.querySelectorAll('.c-vol-custom-pri'), function (row) {
      var nameEl = row.querySelector('[data-name]');
      var name = nameEl ? nameEl.value.trim() : '';
      var x = parseFloat(row.querySelector('[data-x]').value);
      var y = parseFloat(row.querySelector('[data-y]').value);
      var yvEl = row.querySelector('[data-yv]');
      var yv = yvEl ? parseFloat(yvEl.value) : NaN;
      out.push({ name: name, x: isFinite(x) ? x : NaN, y: isFinite(y) ? y : NaN, Y: isFinite(yv) ? yv : NaN });
    });
    return out;
  }

  /* 亮度设定有两种口径：按白点分配（白点是输入、Y 是解）与全手动输入 Y
     （Y 是输入，参考白另选）。<3 个基色时白点方程欠定，只能走手动。 */
  function yMode() {
    var el = document.getElementById('vol-custom-ymode');
    return el && el.value === 'manual' ? 'manual' : 'auto';
  }

  function autoYOn() { return yMode() !== 'manual'; }

  /* 参考白模式：'custom' 用所选白点预设或自定义 (wx, wy, Y_w)；'sum' 用所有基色全开合成 Σ g_k。
     只在全手动输入 Y 时有效——按白点分配时目标白点本身就是参考白。 */
  function refWhiteMode() {
    var el = document.getElementById('vol-custom-wpreset');
    return el && el.value === 'sum' ? 'sum' : 'custom';
  }

  function whiteYValue() {
    var el = document.getElementById('vol-custom-wyv');
    var v = el ? parseFloat(el.value) : 1;
    return (isFinite(v) && v > 0) ? v : NaN;
  }

  function whiteXY() {
    var wx = parseFloat((document.getElementById('vol-custom-wx') || {}).value);
    var wy = parseFloat((document.getElementById('vol-custom-wy') || {}).value);
    return (isFinite(wx) && isFinite(wy) && wy > 0) ? [wx, wy] : [0.3127, 0.329];
  }

  function isCoord(p) {
    return isFinite(p.x) && isFinite(p.y) && p.x > 0 && p.y > 0 && p.x + p.y <= 1.000001;
  }

  /* 表格里坐标合法的行（按显示顺序）；白点方程只对这些行有定义 */
  function validRows() {
    return readCustomRows().filter(isCoord).map(function (p) { return [p.x, p.y]; });
  }

  function syncYButtons() {
    syncNMode();
    syncWhiteControls();
  }

  /* <3 个基色时「按白点分配」欠定（无数解），禁用并自动切到手动。
     切回 3–8 时恢复可选；当前值不变，用户自己决定要不要切回自动。 */
  function syncNMode() {
    var modeEl = document.getElementById('vol-custom-ymode');
    if (!modeEl) return;
    var allow = customN() >= 3;
    for (var i = 0; i < modeEl.options.length; i++) {
      if (modeEl.options[i].value === 'auto') modeEl.options[i].disabled = !allow;
    }
    if (!allow && modeEl.value === 'auto') modeEl.value = 'manual';
  }

  /* 白点的语义与显隐随口径变：
       - 按白点分配：标签为「目标白点」，隐藏「基色全开」选项，隐藏 Y_w。
       - 全手动输入 Y：标签为「参考白」，开放「基色全开（W = Σ）」选项；选「基色全开」时隐藏 Y_w；选其余项时显示 Y_w。
       - 仅当白点下拉选择 custom 时才展开 x / y 输入框。 */
  function syncWhiteControls() {
    var mode = yMode();
    var pre = document.getElementById('vol-custom-wpreset');
    var wLabel = document.querySelector('[data-vol-white-label]');
    if (wLabel) {
      wLabel.textContent = mode === 'manual' ? T('参考白', 'Reference white') : T('目标白点', 'Target white');
    }
    if (pre) {
      for (var i = 0; i < pre.options.length; i++) {
        if (pre.options[i].value === 'sum') {
          pre.options[i].hidden = mode !== 'manual';
          pre.options[i].disabled = mode !== 'manual';
        }
      }
      if (mode !== 'manual' && pre.value === 'sum') {
        var mp = matchPreset(whiteXY());
        if (mp && mp !== 'custom') {
          pre.value = mp;
        } else {
          pre.value = 'd65';
          var wxEl = document.getElementById('vol-custom-wx');
          var wyEl = document.getElementById('vol-custom-wy');
          if (wxEl) wxEl.value = WHITE_PRESETS.d65[0].toFixed(4);
          if (wyEl) wyEl.value = WHITE_PRESETS.d65[1].toFixed(4);
        }
      }
    }
    var xyWrap = document.querySelector('[data-vol-white-xy]');
    if (xyWrap) xyWrap.hidden = !pre || pre.value !== 'custom';
    var yWrap = document.querySelector('[data-vol-white-y-wrap]');
    if (yWrap) yWrap.hidden = !(mode === 'manual' && pre && pre.value !== 'sum');
    var btn = document.getElementById('vol-custom-normalize');
    if (btn) btn.hidden = mode !== 'manual';
    refreshCoupledControls();
  }

  function buildRowMapping(rows) {
    var validPrim = [], rowToValid = [], validToRow = [];
    for (var r = 0; r < rows.length; r++) {
      if (isCoord(rows[r])) {
        rowToValid[r] = validPrim.length;
        validToRow.push(r);
        validPrim.push([rows[r].x, rows[r].y]);
      } else {
        rowToValid[r] = -1;
      }
    }
    return { validPrim: validPrim, rowToValid: rowToValid, validToRow: validToRow };
  }

  function buildLockedList(rows, rowToValid, excludeValidIdx) {
    var out = [];
    lockedRows.forEach(function (rIdx) {
      var lv = rowToValid[rIdx];
      if (!(lv >= 0) || lv === excludeValidIdx) return;
      var yv = rows[rIdx] ? rows[rIdx].Y : NaN;
      if (isFinite(yv) && yv >= 0) out.push({ index: lv, value: yv });
    });
    return out;
  }

  function refreshCoupledControls() {
    var rowEls = document.querySelectorAll('#vol-custom-rows .c-vol-custom-pri');
    var rows = readCustomRows();
    var map = buildRowMapping(rows);
    var validPrim = map.validPrim;
    var rowToValid = map.rowToValid;
    var auto = autoYOn();
    var nValid = validPrim.length;
    var showRange = auto && nValid >= 4;
    var showLock = auto && nValid >= 5;

    if (!showLock) {
      lockedRows.clear();
    } else {
      Array.from(lockedRows).forEach(function (idx) {
        if (idx < 0 || idx >= rows.length || rowToValid[idx] < 0) lockedRows.delete(idx);
      });
      var maxLocks = Math.max(0, nValid - 4);
      while (lockedRows.size > maxLocks) {
        var first = lockedRows.values().next().value;
        lockedRows.delete(first);
      }
    }

    var resetBtn = document.getElementById('vol-custom-reset-split');
    if (resetBtn) resetBtn.hidden = !showRange;

    var white = whiteXY();
    for (var r = 0; r < rowEls.length; r++) {
      var yvEl = rowEls[r].querySelector('[data-yv]');
      var rngEl = rowEls[r].querySelector('[data-yrange]');
      var lockEl = rowEls[r].querySelector('[data-ylock]');
      var vIdx = rowToValid[r];
      var isValid = vIdx >= 0;
      var isLocked = showLock && isValid && lockedRows.has(r);

      if (!auto) {
        if (lockEl) lockEl.hidden = true;
        if (rngEl) {
          rngEl.hidden = false;
          rngEl.disabled = false;
          rngEl.style.background = '';
          if (rngEl.removeAttribute) {
            rngEl.removeAttribute('data-lo');
            rngEl.removeAttribute('data-hi');
          }
          rngEl.min = '0';
          rngEl.step = '0.001';
          var yVal = rows[r] && isFinite(rows[r].Y) ? Math.max(0, rows[r].Y) : 0;
          rngEl.max = yVal > 1 ? String(Math.ceil(yVal * 10) / 10) : '1';
          rngEl.value = String(yVal);
        }
        if (yvEl) yvEl.disabled = false;
        continue;
      }

      if (lockEl) {
        lockEl.hidden = !(showLock && isValid);
        lockEl.textContent = isLocked ? '🔒' : '🔓';
        lockEl.setAttribute('aria-pressed', isLocked ? 'true' : 'false');
        if (isLocked) lockEl.classList.add('is-locked');
        else lockEl.classList.remove('is-locked');
        lockEl.disabled = !isLocked && lockedRows.size >= Math.max(0, nValid - 4);
      }

      if (rngEl) {
        rngEl.min = '0';
        rngEl.max = '1';
        rngEl.step = '0.001';
        rngEl.hidden = !(showRange && isValid);
        if (showRange && isValid) {
          var range = geom.coupledRange(validPrim, white, vIdx, buildLockedList(rows, rowToValid, vIdx));
          if (range && isFinite(range.lo) && isFinite(range.hi)) {
            var lo = Math.max(0, Math.min(1, range.lo));
            var hi = Math.max(lo, Math.min(1, range.hi));
            rngEl.setAttribute('data-lo', lo.toFixed(4));
            rngEl.setAttribute('data-hi', hi.toFixed(4));
            var p1 = (lo * 100).toFixed(2) + '%';
            var p2 = (hi * 100).toFixed(2) + '%';
            rngEl.style.background = 'linear-gradient(to right, #e2e2e2 0%, #e2e2e2 ' + p1 +
              ', #4b7a9e ' + p1 + ', #4b7a9e ' + p2 + ', #e2e2e2 ' + p2 + ', #e2e2e2 100%)';
            rngEl.disabled = isLocked || (hi - lo <= 1e-6);
            if (isFinite(rows[r].Y)) {
              rngEl.value = String(Math.max(0, Math.min(1, rows[r].Y)));
            }
          } else {
            rngEl.setAttribute('data-lo', '0');
            rngEl.setAttribute('data-hi', '0');
            rngEl.style.background = '#e2e2e2';
            rngEl.disabled = true;
          }
        }
      }

      if (yvEl) {
        if (nValid >= 4 && isValid) yvEl.disabled = isLocked;
        else yvEl.disabled = true;
      }
    }
  }

  function toggleRowLock(rowIdx) {
    var rows = readCustomRows();
    var map = buildRowMapping(rows);
    var nValid = map.validPrim.length;
    if (!autoYOn() || nValid < 5 || map.rowToValid[rowIdx] < 0) return;
    if (lockedRows.has(rowIdx)) {
      lockedRows.delete(rowIdx);
    } else {
      if (lockedRows.size >= nValid - 4) return;
      lockedRows.add(rowIdx);
    }
    refreshCoupledControls();
    if (state.primary === CUSTOM_SLUG && customSpace) {
      setStatus(customStatusText(map.validPrim, customSpace, 'auto', null, ''));
    }
  }

  function writeYColumn(weights) {
    var rowEls = document.querySelectorAll('#vol-custom-rows .c-vol-custom-pri');
    var wi = 0;
    for (var i = 0; i < rowEls.length; i++) {
      var x = parseFloat(rowEls[i].querySelector('[data-x]').value);
      var y = parseFloat(rowEls[i].querySelector('[data-y]').value);
      if (!isCoord({ x: x, y: y })) continue;
      var w = weights && weights[wi++];
      if (!isFinite(w)) continue;
      var yvEl = rowEls[i].querySelector('[data-yv]');
      if (yvEl) yvEl.value = Number(w).toFixed(6);
      var rngEl = rowEls[i].querySelector('[data-yrange]');
      if (rngEl) rngEl.value = String(Math.max(0, Math.min(1, Number(w))));
    }
  }

  /* 拖动行内滑块或直接修改 auto 模式下的 Y 框：原地联动求解并更新全表，不重建 DOM */
  function solveAndApplyRowChange(rowIdx, rawVal, commitUrl) {
    if (!autoYOn()) return;
    var rowEls = document.querySelectorAll('#vol-custom-rows .c-vol-custom-pri');
    var rows = readCustomRows();
    var map = buildRowMapping(rows);
    var prim = map.validPrim;
    var kValid = map.rowToValid[rowIdx];
    if (!(kValid >= 0) || prim.length < 4) return;

    var white = whiteXY();
    var lockedList = buildLockedList(rows, map.rowToValid, kValid);
    var rngEl = rowEls[rowIdx] && rowEls[rowIdx].querySelector('[data-yrange]');
    var lo = rngEl ? parseFloat(rngEl.getAttribute('data-lo')) : NaN;
    var hi = rngEl ? parseFloat(rngEl.getAttribute('data-hi')) : NaN;
    if (!isFinite(lo) || !isFinite(hi)) {
      var rg = geom.coupledRange(prim, white, kValid, lockedList);
      if (!rg) return;
      lo = rg.lo;
      hi = rg.hi;
    }

    var val = Math.min(hi, Math.max(lo, rawVal));
    var fixedList = [{ index: kValid, value: val }].concat(lockedList);
    var prevWeights = (customSpace && customSpace.weights && customSpace.weights.length === prim.length)
      ? customSpace.weights
      : rows.filter(isCoord).map(function (p) { return p.Y; });

    var sol = geom.solveCoupled(prim, white, fixedList, prevWeights);
    if (!sol) {
      var rg2 = geom.coupledRange(prim, white, kValid, lockedList);
      if (rg2) {
        var span = rg2.hi - rg2.lo;
        var val2 = Math.min(rg2.hi, Math.max(rg2.lo, rawVal));
        if (span > 2e-6) {
          if (val2 <= rg2.lo + 1e-6) val2 = rg2.lo + 1e-6;
          else if (val2 >= rg2.hi - 1e-6) val2 = rg2.hi - 1e-6;
        }
        fixedList[0].value = val2;
        sol = geom.solveCoupled(prim, white, fixedList, prevWeights);
        if (sol) val = val2;
      }
    }
    if (!sol) return;

    var names = rows.filter(isCoord).map(function (p) { return p.name; });
    var wasCustom = state.primary === CUSTOM_SLUG && !!customSpace;
    var keepHalfH = state.fitHalfH > 0 && isFinite(state.fitHalfH)
      ? state.fitHalfH / state.zoom : 0;

    var sp = buildCustomSpace({
      primaries: prim,
      names: names,
      white: white,
      whiteY: 1,
      refWhiteMode: 'custom',
      weights: sol
    });
    if (!sp) return;

    customVersion++;
    state.custom = {
      primaries: prim,
      names: names,
      white: white,
      whiteY: 1,
      refWhiteMode: 'custom',
      weights: null,
      autoWeights: sol.slice(),
      pin: null
    };
    customSpace = sp;
    state.primary = CUSTOM_SLUG;
    if (primarySel) primarySel.value = CUSTOM_SLUG;

    writeYColumn(sol);
    setStatus(customStatusText(prim, sp, 'auto', null, ''));
    rebuild();
    if (wasCustom && state.proj === 'ortho' && keepHalfH > 0) {
      state.zoom = clampZoom(state.fitHalfH / keepHalfH);
      state.dist = state.fitDist / state.zoom;
      requestRender();
    }
    if (commitUrl) persistState();
  }

  /* 体积自身的白点 = Σ g_k（含共线合并的平移）归一化 */
  function actualWhiteOf(sp) {
    if (!sp || !sp.gens) return null;
    var off = sp.offset || [0, 0, 0];
    var sx = off[0], sy = off[1], sz = off[2];
    for (var i = 0; i < sp.gens.length; i++) {
      sx += sp.gens[i][0]; sy += sp.gens[i][1]; sz += sp.gens[i][2];
    }
    var sum = sx + sy + sz;
    if (!(sum > 1e-9)) return null;
    return [sx / sum, sy / sum];
  }

  /* 白点的 Y 分量：自动口径恒为 1，手动口径由 Y 之和决定（≠1 就说明整卷相对白点缩放） */
  function actualYOf(sp) {
    if (!sp || !sp.gens) return NaN;
    var off = sp.offset || [0, 0, 0];
    var sy = off[1];
    for (var i = 0; i < sp.gens.length; i++) sy += sp.gens[i][1];
    return sy;
  }

  function fillCustomPanel(data, mode) {
    if (!data) return;
    var nEl = document.getElementById('vol-custom-n');
    if (nEl) nEl.value = String(Math.max(1, Math.min(8, data.primaries.length)));
    var m = mode || (data.weights && data.weights.length ? 'manual' : 'auto');
    var modeEl = document.getElementById('vol-custom-ymode');
    if (modeEl) modeEl.value = m;
    /* <3 个基色没有白点解：先把口径钉死为手动，再铺表，Y 才会填 1/N */
    syncNMode();
    var wx = document.getElementById('vol-custom-wx');
    var wy = document.getElementById('vol-custom-wy');
    if (wx && data.white) wx.value = Number(data.white[0]).toFixed(4);
    if (wy && data.white) wy.value = Number(data.white[1]).toFixed(4);
    var wyv = document.getElementById('vol-custom-wyv');
    if (wyv) wyv.value = Number(isFinite(data.whiteY) && data.whiteY > 0 ? data.whiteY : 1).toFixed(4);
    var pre = document.getElementById('vol-custom-wpreset');
    if (pre) pre.value = (data.refWhiteMode === 'sum' && yMode() === 'manual') ? 'sum' : matchPreset(data.white);
    renderCustomRows(data);
    syncYButtons();
    var tEl = document.getElementById('vol-custom-primaries');
    if (tEl) {
      var resolved = resolveRowNames(data.primaries, data.names, data.primaries.length);
      tEl.value = data.primaries.map(function (p, i) {
        return (resolved[i] || ('P' + (i + 1))) + ' ' + p[0].toFixed(4) + ' ' + p[1].toFixed(4);
      }).join('\n');
    }
  }

  function updateSwatches() {
    var box = document.getElementById('vol-custom-rows');
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('.c-vol-custom-pri'), function (row) {
      var x = parseFloat(row.querySelector('[data-x]').value);
      var y = parseFloat(row.querySelector('[data-y]').value);
      var sw = row.querySelector('.swatch');
      if (!isFinite(x) || !isFinite(y) || x <= 0 || y <= 0 || x + y > 1.000001) {
        sw.style.background = '#f0f0f0';
        return;
      }
      var c = geom.previewForXy([x, y], cfg.srgbMatrix).map(function (v) {
        return Math.round(Math.max(0, Math.min(1, v)) * 255);
      });
      sw.style.background = 'rgb(' + c.join(',') + ')';
    });
  }

  function syncCustomPanel() {
    if (customPanel) customPanel.hidden = state.primary !== CUSTOM_SLUG;
  }

  /* 面板状态行：说清这一版色体的维度、Y 是怎么定下来的、参考白是什么 */
  function customStatusText(prim, sp, mode, pin, extra) {
    var dimText = sp.dim === 1 ? T('1D 线段', '1D line')
      : sp.dim === 2 ? T('2D 曲面', '2D surface')
      : T('3D 色体积', '3D volume');
    var msg = prim.length + (prim.length === 1 ? T(' 基色', ' primary') : T(' 基色', ' primaries')) +
      T('（', ' (') + dimText + T('）', ')') + (extra || '');
    if (sp.negativeWeights) {
      return msg + T(' · ⚠ 白点超出基色范围：求解出现负亮度权重，结果不可信（请调整白点或基色）',
        ' · ⚠ white point outside primaries: negative Y weights, result untrusted');
    }
    if (mode === 'manual') {
      var aw = actualWhiteOf(sp);
      var sy = actualYOf(sp);
      if (sp.refWhiteMode === 'sum') {
        msg += T(' · 参考白 = 基色全开 Σ', ' · reference white = full-on Σ');
      } else {
        var preset = matchPreset(sp.whiteXY);
        var wname = preset === 'custom' ? '' : preset.toUpperCase();
        msg += T(' · 参考白 ', ' · reference white ') +
          (wname ? wname + ' ' : '') +
          '(' + sp.whiteXY[0].toFixed(4) + ', ' + sp.whiteXY[1].toFixed(4) + ')' +
          ' · Yw = ' + Number(sp.whiteY).toFixed(4);
      }
      if (aw) {
        msg += ' · Σ (x, y) = (' + aw[0].toFixed(4) + ', ' + aw[1].toFixed(4) + ')' +
          (isFinite(sy) ? ' · ΣY = ' + sy.toFixed(3) : '');
      }
    } else {
      msg += T(' · 按白点分配', ' · split by white point');
      if (pin) {
        msg += T(' · 固定 P' + (pin.index + 1) + ' 的 Y = ' + pin.value.toFixed(3),
          ' · P' + (pin.index + 1) + ' fixed at Y = ' + pin.value.toFixed(3));
      } else if (lockedRows.size > 0) {
        msg += T(' · 已锁定 ' + lockedRows.size + ' 通道',
          ' · ' + lockedRows.size + ' locked');
      }
      /* 还有几个基色要去满足白点：超过 3 个就仍不唯一，说明这只是其中一组 */
      var freeCount = pin ? prim.length - 1 : (prim.length - lockedRows.size);
      if (freeCount > 3) {
        msg += T(' · 分配不唯一，拖动滑块可联动调整',
          ' · allocation is not unique; drag sliders to adjust');
      }
    }
    if (sp.mergedGroups && sp.mergedGroups.length) {
      msg += T(' · 合并了 ' + sp.mergedGroups.length + ' 组共线基色',
        ' · merged ' + sp.mergedGroups.length + ' collinear group(s)');
    }
    return msg;
  }

  function samePrimariesAndWhite(prev, prim, white) {
    if (!prev || !prev.primaries || prev.primaries.length !== prim.length || !prev.white) return false;
    if (Math.abs(prev.white[0] - white[0]) > 1e-6 || Math.abs(prev.white[1] - white[1]) > 1e-6) return false;
    for (var i = 0; i < prim.length; i++) {
      if (Math.abs(prev.primaries[i][0] - prim[i][0]) > 1e-6 ||
          Math.abs(prev.primaries[i][1] - prim[i][1]) > 1e-6) return false;
    }
    return true;
  }

  /* 重建后守住正交画面的视觉比例：色体尺寸变化不大就按 fitHalfH 补偿 zoom；
     变化剧烈（例如把某个 Y 从 1 拉到 50）就不硬撑，直接回到 zoom = 1，
     让拉长后的完整色体始终居中装在画布里。 */
  function keepViewAfterRebuild(wasSame, keepHalfH) {
    if (!wasSame || state.proj !== 'ortho' || !(keepHalfH > 0)) return;
    var ratio = state.fitHalfH / keepHalfH;
    if (ratio >= 0.65 && ratio <= 1.5) {
      state.zoom = clampZoom(ratio);
    } else {
      state.zoom = 1;
    }
    state.dist = state.fitDist / state.zoom;
    requestRender();
  }

  function applyCustom(opts) {
    var resetSplit = !!(opts && opts.resetSplit);
    /* 已经是自定义空间时（用户改了坐标再点应用），保持画面比例：
       正交下视觉大小 ∝ zoom / fitHalfH，所以按新旧 fitHalfH 补偿 zoom；
       透视下 dist = fitDist / zoom，zoom 不变即视觉不变，无需处理。 */
    var wasCustom = state.primary === CUSTOM_SLUG && !!customSpace;
    var keepHalfH = state.fitHalfH > 0 && isFinite(state.fitHalfH)
      ? state.fitHalfH / state.zoom : 0;
    var rows = readCustomRows();
    var valid = rows.filter(isCoord);
    var white = whiteXY();
    if (valid.length < 1) {
      setStatus(T('未应用（保留上次有效绘图）：至少需要 1 个合法基色（x > 0、y > 0、x + y ≤ 1）',
        'Not applied (previous plot kept): need at least 1 valid primary (x > 0, y > 0, x + y ≤ 1)'));
      return;
    }
    var prim = valid.map(function (p) { return [p.x, p.y]; });
    var names = valid.map(function (p) { return p.name; });
    syncNMode();
    var mode = yMode();
    if (mode === 'auto' && valid.length < 3) {
      setStatus(T('未应用（保留上次有效绘图）：按白点分配至少需要 3 个合法基色（可改用全手动输入 Y）',
        'Not applied (previous plot kept): solving from white point needs at least 3 valid primaries (or switch to Manual Y)'));
      return;
    }
    var refMode = mode === 'manual' ? refWhiteMode() : 'custom';
    var whiteY = 1;
    if (mode === 'manual' && refMode === 'custom') {
      whiteY = whiteYValue();
      if (!isFinite(whiteY)) {
        setStatus(T('未应用（保留上次有效绘图）：参考白 Y_w 须为有限正数',
          'Not applied (previous plot kept): reference white Y_w must be a finite positive number'));
        return;
      }
    }
    var extra = '';
    var weights = null;
    var autoWeights = null;
    var pin = null;
    if (mode === 'manual') {
      lockedRows.clear();
      if (valid.some(function (p) { return !isFinite(p.Y) || p.Y < 0; })) {
        setStatus(T('未应用（保留上次有效绘图）：全手动输入 Y 时，每个基色须填有限非负数',
          'Not applied (previous plot kept): every primary needs a finite non-negative Y'));
        return;
      }
      weights = valid.map(function (p) { return p.Y; });
      var weightSum = weights.reduce(function (a, b) { return a + b; }, 0);
      if (!(weightSum > 1e-9)) {
        setStatus(T('未应用（保留上次有效绘图）：Y 之和必须大于 0',
          'Not applied (previous plot kept): sum of Y must be greater than 0'));
        return;
      }
    } else if (!resetSplit && prim.length >= 4) {
      var map = buildRowMapping(rows);
      var lockedList = buildLockedList(rows, map.rowToValid, -1);
      if (lockedList.length > 0 && lockedList.length <= prim.length - 4) {
        var prevW = (customSpace && customSpace.weights && customSpace.weights.length === prim.length)
          ? customSpace.weights : null;
        var solLock = geom.solveCoupled(prim, white, lockedList, prevW);
        if (solLock) {
          weights = solLock;
          autoWeights = solLock.slice();
        } else {
          lockedRows.clear();
          extra = T(' · 锁定约束在新条件下无解，已重置分配',
            ' · locked constraints infeasible; split reset');
        }
      } else if (state.custom && !state.custom.weights && samePrimariesAndWhite(state.custom, prim, white)) {
        if (state.custom.autoWeights && state.custom.autoWeights.length === prim.length) {
          weights = state.custom.autoWeights.slice();
          autoWeights = weights.slice();
        } else if (state.custom.pin && state.custom.pin.index >= 0 && state.custom.pin.index < prim.length) {
          var solPin = geom.solvePinned(prim, white, state.custom.pin.index, state.custom.pin.value);
          if (solPin) {
            weights = solPin;
            pin = state.custom.pin;
          }
        }
      }
    }

    var sp = buildCustomSpace({
      primaries: prim,
      names: names,
      white: white,
      whiteY: whiteY,
      refWhiteMode: refMode,
      weights: weights
    });
    if (!sp) {
      setStatus(T(
        mode === 'auto'
          ? '未应用（保留上次有效绘图）：无法按白点求解（基色可能重合或共线）'
          : '未应用（保留上次有效绘图）：基色退化（权重为 0 或坐标非法）',
        mode === 'auto'
          ? 'Not applied (previous plot kept): cannot solve from white point (primaries may be coincident or collinear)'
          : 'Not applied (previous plot kept): degenerate primaries (zero weights or invalid coordinates)'
      ));
      return;
    }
    customVersion++;
    state.custom = {
      primaries: prim,
      names: names,
      white: white,
      whiteY: whiteY,
      refWhiteMode: refMode,
      weights: mode === 'manual' ? weights : null,
      autoWeights: mode === 'auto' ? autoWeights : null,
      pin: mode === 'auto' ? pin : null
    };
    customSpace = sp;
    state.primary = CUSTOM_SLUG;
    if (primarySel) primarySel.value = CUSTOM_SLUG;

    if (rows.length > valid.length) {
      extra = T('（忽略 ' + (rows.length - valid.length) + ' 行非法坐标）',
        ' (' + (rows.length - valid.length) + ' invalid row(s) ignored)') + extra;
    }
    setStatus(customStatusText(prim, sp, mode, pin, extra));

    var live = !!(opts && opts.live);
    var commit = !!(opts && opts.commit);
    if (live) {
      if (mode === 'auto') {
        writeYColumn(weights || sp.weights);
        refreshCoupledControls();
      }
    } else {
      fillCustomPanel({
        primaries: prim,
        names: names,
        white: white,
        whiteY: whiteY,
        refWhiteMode: refMode,
        weights: weights || sp.weights
      }, mode);
    }
    syncCustomPanel();
    syncRgbwPanel();
    updateRgbwReadout();
    rebuild();
    keepViewAfterRebuild(wasCustom, keepHalfH);
    if (!live || commit) persistState();
  }

  bind('vol-custom-reset-split', 'click', function (e) {
    e.preventDefault();
    if (!autoYOn()) return;
    lockedRows.clear();
    if (state.custom) {
      state.custom.autoWeights = null;
      state.custom.pin = null;
    }
    applyCustom({ resetSplit: true });
  });

  bind('vol-custom-normalize', 'click', function (e) {
    e.preventDefault();
    if (autoYOn()) return;
    var rows = readCustomRows();
    var vals = rows.map(function (p) { return p.Y; });
    if (vals.some(function (v) { return !isFinite(v) || v < 0; })) {
      setStatus(T('归一化失败：请先给每个基色填非负 Y', 'Normalise failed: fill a non-negative Y for every primary'));
      return;
    }
    var sum = vals.reduce(function (a, b) { return a + b; }, 0);
    if (!(sum > 1e-9)) { setStatus(T('归一化失败：Y 之和为 0', 'Normalise failed: sum of Y is 0')); return; }
    var inputs = document.querySelectorAll('.c-vol-custom-pri');
    rows.forEach(function (p, i) {
      var el = inputs[i] && inputs[i].querySelector('[data-yv]');
      if (el) el.value = (p.Y / sum).toFixed(6);
    });
    applyCustom();
  });

  bind('vol-custom-ymode', 'change', function () {
    lockedRows.clear();
    var rows = readCustomRows();
    var keep = rows.filter(isCoord).map(function (p) { return [p.x, p.y]; });
    var keepNames = rows.filter(isCoord).map(function (p) { return p.name; });
    var ws = rows.filter(isCoord).map(function (p) { return p.Y; });
    /* 切换口径不重算几何：把眼前这组 Y 原样交给新的可编辑/只读状态 */
    if (!autoYOn()) {
      var cur = state.custom && state.custom.weights;
      renderCustomRows({
        primaries: keep,
        names: keepNames,
        weights: (cur && cur.length === keep.length) ? cur : ws
      });
      syncYButtons();
      if (customSpace) customSpace.explicitWeights = true;
      rebuild({ lockCamera: true });
      setStatus(T('全手动输入 Y：参考白单独选，不约束各基色 Y',
        'Manual Y (free): the reference white is chosen separately and does not constrain primary Y'));
      return;
    }
    renderCustomRows({ primaries: keep, names: keepNames, weights: ws });
    syncYButtons();
    if (state.primary === CUSTOM_SLUG) {
      /* 切回按白点分配：立刻按白点重新解 Y，否则体积还停在手填值上 */
      applyCustom({ resetSplit: true });
    }
  });

  /* 理想示例：默认 sRGB 三基色；再加一个色度等于白点的 W，用来对比两种「增加 W」 */
  function loadExample(list, white, extra) {
    extra = extra || {};
    lockedRows.clear();
    if (state.custom) {
      state.custom.autoWeights = null;
      state.custom.pin = null;
    }
    var nEl = document.getElementById('vol-custom-n');
    if (nEl) nEl.value = String(Math.max(1, Math.min(8, list.length)));
    var modeEl = document.getElementById('vol-custom-ymode');
    if (modeEl) modeEl.value = extra.mode === 'manual' ? 'manual' : 'auto';
    syncNMode();
    var wx = document.getElementById('vol-custom-wx');
    var wy = document.getElementById('vol-custom-wy');
    if (wx) wx.value = white[0].toFixed(4);
    if (wy) wy.value = white[1].toFixed(4);
    var wyv = document.getElementById('vol-custom-wyv');
    if (wyv) wyv.value = Number(isFinite(extra.whiteY) && extra.whiteY > 0 ? extra.whiteY : 1).toFixed(4);
    var pre = document.getElementById('vol-custom-wpreset');
    if (pre) pre.value = (extra.refWhiteMode === 'sum' && yMode() === 'manual') ? 'sum' : matchPreset(white);
    renderCustomRows({ primaries: list, names: extra.names || null, weights: extra.weights || null });
    syncYButtons();
    applyCustom({ resetSplit: true });
  }
  bind('vol-custom-ex-rgb', 'click', function (e) {
    e.preventDefault();
    loadExample([[0.640, 0.330], [0.300, 0.600], [0.150, 0.060]], [0.3127, 0.3290], {
      names: ['R', 'G', 'B']
    });
  });
  bind('vol-custom-ex-rgbw', 'click', function (e) {
    e.preventDefault();
    loadExample([[0.640, 0.330], [0.300, 0.600], [0.150, 0.060], [0.3127, 0.3290]], [0.3127, 0.3290], {
      names: ['R', 'G', 'B', 'W']
    });
  });
  bind('vol-custom-ex-1p', 'click', function (e) {
    e.preventDefault();
    loadExample([[0.1702, 0.7965]], [0.3127, 0.3290], {
      mode: 'manual', weights: [1], refWhiteMode: 'custom', whiteY: 1, names: ['532nm']
    });
  });
  bind('vol-custom-ex-2p', 'click', function (e) {
    e.preventDefault();
    loadExample([[0.4599, 0.4106], [0.3127, 0.3290]], [0.3127, 0.3290], {
      mode: 'manual', weights: [0.5, 0.5], refWhiteMode: 'custom', whiteY: 1, names: ['2700K', '6500K']
    });
  });

  /* 基色数量变化：保留已有行的坐标与名称；新增行自动命名；<3 个时自动落到全手动口径 */
  bind('vol-custom-n', 'change', function () {
    lockedRows.clear();
    if (state.custom) {
      state.custom.autoWeights = null;
      state.custom.pin = null;
    }
    var rows = readCustomRows();
    var valid = rows.filter(isCoord);
    var keep = valid.map(function (p) { return [p.x, p.y]; });
    var keepNames = valid.map(function (p) { return p.name || undefined; });
    syncNMode();
    var weights = autoYOn() ? null : valid.map(function (p) { return p.Y; });
    renderCustomRows({ primaries: keep, names: keepNames, weights: weights });
    syncYButtons();
    applyCustom({ resetSplit: autoYOn() });
  });

  /* 白点预设 ↔ 自定义 / 基色全开：改动即刻重算，不需要点应用按钮 */
  bind('vol-custom-wpreset', 'change', function (e) {
    var val = e.target.value;
    if (val === 'sum') {
      syncWhiteControls();
      applyCustom();
      return;
    }
    if (val === 'custom') {
      syncWhiteControls();
      return;
    }
    var p = WHITE_PRESETS[val];
    if (!p) return;
    var wx = document.getElementById('vol-custom-wx');
    var wy = document.getElementById('vol-custom-wy');
    if (wx) wx.value = p[0].toFixed(4);
    if (wy) wy.value = p[1].toFixed(4);
    syncWhiteControls();
    if (autoYOn()) lockedRows.clear();
    applyCustom({ resetSplit: autoYOn() });
  });
  ['vol-custom-wx', 'vol-custom-wy'].forEach(function (id) {
    bind(id, 'input', function () {
      var pre = document.getElementById('vol-custom-wpreset');
      if (pre) {
        var wx = parseFloat(document.getElementById('vol-custom-wx').value);
        var wy = parseFloat(document.getElementById('vol-custom-wy').value);
        pre.value = matchPreset([wx, wy]);
      }
      if (autoYOn()) lockedRows.clear();
      applyCustom({ live: true, resetSplit: autoYOn() });
    });
    bind(id, 'change', function () {
      if (autoYOn()) lockedRows.clear();
      applyCustom({ live: true, commit: true, resetSplit: autoYOn() });
    });
  });
  bind('vol-custom-wyv', 'input', function () {
    if (yMode() === 'manual' && refWhiteMode() === 'custom') applyCustom({ live: true });
  });
  bind('vol-custom-wyv', 'change', function () {
    if (yMode() === 'manual' && refWhiteMode() === 'custom') applyCustom({ live: true, commit: true });
  });

  /* 从文本批量填入：填入后即刻重算生效 */
  bind('vol-custom-parse', 'click', function (e) {
    e.preventDefault();
    lockedRows.clear();
    if (state.custom) {
      state.custom.autoWeights = null;
      state.custom.pin = null;
    }
    var tEl = document.getElementById('vol-custom-primaries');
    var parsed = geom.parsePrimaries(tEl ? tEl.value : '');
    if (parsed.primaries.length < 1) {
      setStatus(T('文本里没有足够的合法基色', 'Not enough valid primaries in text'));
      return;
    }
    var nEl = document.getElementById('vol-custom-n');
    if (nEl) nEl.value = String(Math.max(1, Math.min(8, parsed.primaries.length)));
    syncNMode();
    var names = (parsed.names || []).map(function (nm) { return nm || undefined; });
    renderCustomRows({ primaries: parsed.primaries, names: names });
    syncYButtons();
    applyCustom({ resetSplit: autoYOn() });
  });

  /* ---------- RGBW 驱动模拟面板 ---------- */

  var rgbwInputPending = false;
  var rgbwPanel = document.querySelector('[data-vol-rgbw]');
  var rgbwStatusEl = document.querySelector('[data-vol-rgbw-status]');

  function rgbwEl(id) { return document.getElementById(id); }

  function readRgbwControls() {
    var baseEl = rgbwEl('vol-rgbw-base');
    var modeEl = rgbwEl('vol-rgbw-mode');
    var refEl = rgbwEl('vol-rgbw-ref');
    var betaEl = rgbwEl('vol-rgbw-beta');
    var envEl = rgbwEl('vol-rgbw-env');
    var base = baseEl ? baseEl.value : DEFAULT_RGBW.base;
    if (RGBW_BASES.indexOf(base) < 0) base = DEFAULT_RGBW.base;
    var mode = modeEl ? modeEl.value : DEFAULT_RGBW.mode;
    if (geom.RGBW_MODES.indexOf(mode) < 0) mode = DEFAULT_RGBW.mode;
    var beta = betaEl ? parseFloat(betaEl.value) : DEFAULT_RGBW.beta;
    if (!isFinite(beta)) beta = DEFAULT_RGBW.beta;
    return {
      base: base,
      mode: mode,
      beta: Math.max(0, Math.min(2, beta)),
      refScale: refEl && refEl.value === 'wlo' ? 'wlo' : 'clo',
      env: envEl ? !!envEl.checked : true
    };
  }

  function fillRgbwPanel(data) {
    var d = data || DEFAULT_RGBW;
    var baseEl = rgbwEl('vol-rgbw-base');
    if (baseEl) baseEl.value = RGBW_BASES.indexOf(d.base) >= 0 ? d.base : DEFAULT_RGBW.base;
    var modeEl = rgbwEl('vol-rgbw-mode');
    if (modeEl) modeEl.value = geom.RGBW_MODES.indexOf(d.mode) >= 0 ? d.mode : DEFAULT_RGBW.mode;
    var refEl = rgbwEl('vol-rgbw-ref');
    if (refEl) refEl.value = d.refScale === 'wlo' ? 'wlo' : 'clo';
    var betaEl = rgbwEl('vol-rgbw-beta');
    if (betaEl) betaEl.value = String(Math.max(0, Math.min(2, isFinite(d.beta) ? d.beta : DEFAULT_RGBW.beta)));
    var envEl = rgbwEl('vol-rgbw-env');
    if (envEl) envEl.checked = d.env !== false;
    updateRgbwReadout();
  }

  /* 状态栏的所有 Y 值以 RGB 满白为 1。 */
  function updateRgbwReadout() {
    var sp = rgbwSpace;
    var data = state.rgbw || DEFAULT_RGBW;
    var betaEl = rgbwEl('vol-rgbw-beta-val');
    if (betaEl) betaEl.textContent = 'β = ' + Number(data.beta).toFixed(2);
    if (!rgbwStatusEl) return;
    if (state.primary !== RGBW_SLUG || !sp) { rgbwStatusEl.textContent = ''; return; }
    var refEl = rgbwEl('vol-rgbw-ref');
    if (refEl) {
      var wloOption = refEl.options[1];
      wloOption.textContent = T('驱动白', 'Drive white') + ' (Y = ' + sp.wlo.toFixed(2) + ')';
    }
    var txt = T('参考白 Y = ', 'Reference white Y = ') + sp.whiteY.toFixed(2) +
      ' · ' + T('驱动白 Y = ', 'Drive white Y = ') + sp.wlo.toFixed(2) +
      ' · ' + T('四通道独立全开 Y = ', 'All four channels at full drive Y = ') + (1 + sp.beta).toFixed(2);
    var modeEl = rgbwEl('vol-rgbw-mode');
    var note = '';
    if (modeEl) {
      for (var i = 0; i < modeEl.options.length; i++) {
        if (modeEl.options[i].value === sp.mode) {
          note = modeEl.options[i].getAttribute('data-note') || '';
          break;
        }
      }
    }
    if (note) txt += ' · ' + note;
    rgbwStatusEl.textContent = txt;
  }

  function syncRgbwPanel() {
    if (rgbwPanel) rgbwPanel.hidden = state.primary !== RGBW_SLUG;
  }

  /* 连续滑块输入合到绘制帧，change 应用最后值并写回 URL。 */
  function applyRgbw(live) {
    rgbwInputPending = false;
    if (state.primary !== RGBW_SLUG) return;
    var next = readRgbwControls();
    var prev = state.rgbw;
    var geometryChanged = !rgbwSpace || !prev || next.base !== prev.base ||
      next.mode !== prev.mode || next.beta !== prev.beta || next.refScale !== prev.refScale;
    var envelopeChanged = !prev || next.env !== prev.env;
    if (geometryChanged) {
      var sp = buildRgbwSpace(next);
      if (!sp) return;
      var keepHalfH = state.fitHalfH / state.zoom;
      rgbwSpace = sp;
      state.rgbw = next;
      updateRgbwReadout();
      rebuild();
      keepViewAfterRebuild(true, keepHalfH);
    } else if (envelopeChanged) {
      state.rgbw = next;
      rebuild({ lockCamera: true });
    }
    if (!live) persistState();
  }

  ['base', 'mode', 'ref', 'env', 'beta'].forEach(function (id) {
    bind('vol-rgbw-' + id, 'change', function () { applyRgbw(false); });
  });
  bind('vol-rgbw-beta', 'input', function () {
    if (state.primary !== RGBW_SLUG) return;
    rgbwInputPending = true;
    requestRender();
  });

  var refSel = bind('vol-ref', 'change', function (e) {
    state.ref = e.target.value || '';
    /* 参考色域只多/少一条线框：取景框本来就按坐标系定，不需要重取景 */
    rebuild({ lockCamera: true });
    persistState();
  });

  var primarySel = bind('vol-space', 'change', function (e) {
    if (rgbwInputPending && state.rgbw) fillRgbwPanel(state.rgbw);
    rgbwInputPending = false;
    state.primary = e.target.value;
    if (state.primary === CUSTOM_SLUG && !customSpace) {
      customSpace = buildCustomSpace(state.custom || DEFAULT_CUSTOM);
    }
    if (state.primary === RGBW_SLUG && !rgbwSpace) {
      state.rgbw = state.rgbw || readRgbwControls();
      rgbwSpace = buildRgbwSpace(state.rgbw);
      fillRgbwPanel(state.rgbw);
    }
    updateRgbwReadout();
    syncCustomPanel();
    syncRgbwPanel();
    /* 同一坐标下换色彩空间：不动取景与刻度，色体该多大就多大，便于比较体积 */
    rebuild({ keepView: true });
    persistState();
    /* 表格是空的（刚切过来）就把解出来的 Y 补上，否则只剩坐标没有分配 */
    if (state.primary === CUSTOM_SLUG) {
      var hasY = Array.prototype.some.call(
        document.querySelectorAll('#vol-custom-rows .c-vol-custom-pri [data-yv]'),
        function (el) { return el.value !== ''; });
      if (!hasY) applyCustom();
    }
  });

  var coordNoteEl = document.querySelector('[data-vol-coord-note]');
  var legendEl = host.querySelector('[data-vol-legend]');

  function optionLabel(id, val) {
    var sel = document.getElementById(id);
    if (!sel) return val;
    for (var i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === val) return sel.options[i].textContent;
    }
    return val;
  }

  function cleanSpaceTitle(text) {
    return String(text || '').replace(/[…\.]+$/, '').trim();
  }

  function updateCoordNote() {
    if (!coordNoteEl) return;
    var notes = root.ColourVolumeCoordNotes || {};
    var msg = notes[state.coord] || '';
    if (!msg) {
      var sel = document.getElementById('vol-coord');
      if (sel) {
        for (var i = 0; i < sel.options.length; i++) {
          if (sel.options[i].value === state.coord) {
            msg = sel.options[i].getAttribute('data-note') || '';
            break;
          }
        }
      }
    }
    coordNoteEl.textContent = msg;
    coordNoteEl.hidden = !msg;
  }

  function updateLegend() {
    var primaryName = cleanSpaceTitle(optionLabel('vol-space', state.primary));
    var coordName = optionLabel('vol-coord', state.coord);
    var hasRef = !!(state.ref && state.ref !== state.primary);
    var refName = hasRef ? cleanSpaceTitle(optionLabel('vol-ref', state.ref)) : '';
    if (canvas) {
      var parts = [
        T('三维色体积：', '3D gamut volume: ') + primaryName,
        T('坐标 ', 'coordinates ') + coordName
      ];
      if (hasRef) parts.push(T('参考线框 ', 'reference wireframe ') + refName);
      canvas.setAttribute('aria-label', parts.join(T('，', ', ')));
    }
    if (!legendEl) return;
    legendEl.innerHTML = '';
    function addItem(cls, text) {
      var li = document.createElement('li');
      li.className = 'c-vol-leg-item';
      var sw = document.createElement('span');
      sw.className = 'c-vol-leg-swatch ' + cls;
      sw.setAttribute('aria-hidden', 'true');
      li.appendChild(sw);
      li.appendChild(document.createTextNode(text));
      legendEl.appendChild(li);
    }
    addItem('is-solid', T('实体 · ', 'Solid · ') + primaryName);
    if (hasRef) addItem('is-ref', T('线框 · ', 'Wireframe · ') + refName);
    if (state.primary === RGBW_SLUG && state.rgbw && state.rgbw.env) {
      addItem('is-env', T('线框 · 理论硬件包络', 'Wireframe · Theoretical hardware envelope'));
    }
    if (state.layers.pointer && pointerSpace) {
      addItem('is-pointer', "Pointer's Gamut" + (state.points ? T('（含 576 格点）', ' (+576 pts)') : ''));
    }
    if (state.layers.munsell && MUNSELL && MUNSELL.points) {
      addItem('is-munsell', T('Munsell 色样', 'Munsell samples'));
    }
    if (state.layers.locus && state.locusValid && LOCUS3D && LOCUS3D.points) {
      addItem('is-locus', T('光谱轨迹', 'Spectral locus'));
    }
    if (state.coord === 'xyy' && state.xyFloor && LOCUS3D && LOCUS3D.points) {
      addItem('is-xy-floor', T('底部 1931 xy 马蹄形图', '1931 xy floor'));
    }
  }

  bind('vol-coord', 'change', function (e) {
    state.coord = e.target.value;
    updateCoordNote();
    updateCondVisibility();
    rebuild();
    persistState();
  });

  bind('vol-proj', 'change', function (e) {
    state.proj = e.target.value === 'ortho' ? 'ortho' : 'persp';
    // 两种投影的取景基准不同，切过去先按当前朝向重新取景
    fitCamera();
    requestRender();
    persistState();
  });

  bind('vol-lum', 'change', function (e) {
    LUM = parseFloat(e.target.value) || 100;
    rebuild();
    persistState();
  });

  bind('vol-surround', 'change', function (e) {
    COND.surround = e.target.value;
    rebuild();
    persistState();
  });

  bind('vol-bg', 'change', function (e) {
    COND.bg = parseFloat(e.target.value) || 0.2;
    rebuild();
    persistState();
  });

  bind('vol-la', 'change', function (e) {
    COND.laFactor = parseFloat(e.target.value) || 0.2;
    rebuild();
    persistState();
  });

  var condBox = document.querySelector('[data-vol-cond]');
  function updateCondVisibility() {
    var camLike = state.coord === 'cam02' || state.coord === 'cam16' || state.coord === 'zcam';
    if (condBox) condBox.hidden = !camLike;
    // 白点亮度只对建立在绝对亮度上的坐标有意义
    var lumBox = document.querySelector('[data-vol-lum]');
    if (lumBox) {
      lumBox.hidden = !(camLike || state.coord === 'ictcp' || state.coord === 'jzazbz' ||
        state.coord === 'ycbcr2020');
    }
    // 底部 1931 xy 马蹄形只在 xyY 的 Y = 0 平面上有意义
    var xyFloorWrap = document.querySelector('[data-vol-xy-floor]');
    if (xyFloorWrap) xyFloorWrap.hidden = state.coord !== 'xyy';
  }

  bind('vol-grid', 'change', function (e) {
    state.grid = e.target.checked;
    /* 网格是画在色体上的线，不影响色体与取景框 */
    rebuild({ lockCamera: true });
  });

  var origLocusTitle = null;
  function locusDisabledText(reason) {
    if (reason === 'low-dim') {
      return T('当前基色不足三维，无法构成参考白，三维光谱轨迹无物理意义，已自动关闭。',
        'Fewer than 3 independent primaries cannot form a reference white; 3D spectral locus is disabled.');
    }
    if (reason === 'sum-white' || reason === 'manual-y') {
      return T('全手动输入 Y 模式下未按标准参考白定标，三维光谱轨迹（555 nm = 1）无物理意义，已自动关闭。',
        'Manual Y mode has no calibrated standard reference white; 3D spectral locus (555 nm = 1) is disabled.');
    }
    if (reason === 'white-scale') {
      return T('当前参考白亮度 Yw ≠ 1，与三维光谱轨迹（555 nm = 1）标尺不一致，已自动关闭。',
        'Current reference white luminance Yw ≠ 1 does not match the 3D spectral locus scale (555 nm = 1); disabled.');
    }
    if (reason === 'non-d65') {
      return T('当前空间参考白不是 D65，光谱轨迹按 D65 换算。当前坐标依赖参考白，已隐藏轨迹。切换到 D65 或不依赖参考白的坐标后可重新启用。',
        'The spectral locus uses D65, while the current space has a different white. Choose D65 or a white-independent coordinate to enable it.');
    }
    return T('当前设置无法显示三维光谱轨迹。调整参考白或坐标后可重新启用。',
      'The current settings cannot display the 3D spectral locus. Change the reference white or coordinates to enable it.');
  }

  function syncLocusToggle(info) {
    var el = document.getElementById('vol-ov-locus');
    if (!el) return;
    if (origLocusTitle === null) {
      origLocusTitle = el.getAttribute ? (el.getAttribute('title') || '') : (el.title || '');
    }
    var valid = !info || info.valid !== false;
    var label = el.parentNode;
    el.disabled = !valid;
    el.checked = valid ? !!state.layers.locus : false;
    if (valid) {
      if (el.setAttribute) el.setAttribute('title', origLocusTitle);
      else el.title = origLocusTitle;
      if (label && label.classList) label.classList.remove('is-disabled');
      if (label && label.removeAttribute) label.removeAttribute('title');
    } else {
      var msg = locusDisabledText(info.reason);
      if (el.setAttribute) el.setAttribute('title', msg);
      else el.title = msg;
      if (label && label.classList) label.classList.add('is-disabled');
      if (label && label.setAttribute) label.setAttribute('title', msg);
    }
  }

  /* 叠加层开关：先读一遍 HTML 的初始状态，再逐个绑定。
     取景框始终包含三层的范围（见 rebuild 里的 overlayExtent），开关只是画不画，
     所以锁死相机：旋转过视角之后勾选/取消，画面原地不动，方便比对。 */
  LAYER_KEYS.forEach(function (key) {
    var el = document.getElementById('vol-ov-' + key);
    if (el) state.layers[key] = el.checked;
    bind('vol-ov-' + key, 'change', function (e) {
      if (key === 'locus' && !state.locusValid) {
        e.target.checked = false;
        return;
      }
      state.layers[key] = e.target.checked;
      rebuild({ lockCamera: true });
      persistState();
    });
  });

  bind('vol-points', 'change', function (e) {
    state.points = e.target.checked;
    rebuild({ lockCamera: true });
  });

  /* 底部马蹄形开关：只改「画不画」，取景框本来就包含光谱轨迹的 xy 范围，
     且 padBox 把 Y = 0 纳入了纵轴，所以锁死相机，画面原地不动。 */
  bind('vol-xy-floor', 'change', function (e) {
    state.xyFloor = e.target.checked;
    rebuild({ lockCamera: true });
    persistState();
  });

  bind('vol-auto', 'change', function (e) {
    state.auto = e.target.checked;
    lastTime = 0;
    requestRender();
  });

  bind('vol-rh', 'change', function (e) {
    state.rightHanded = e.target.checked;
    rebuild({ lockCamera: true });
    persistState();
  });

  bind('vol-reset', 'click', function (e) { e.preventDefault(); resetView(); });
  bind('vol-top', 'click', function (e) { e.preventDefault(); topView(); });

  window.addEventListener('resize', resize);

  function persistState() {
    if (!QS) return;
    window.ToolState.write(QS, {
      space: state.primary,
      coord: state.coord,
      proj: state.proj,
      lay: enabledLayers(),
      ref: state.ref,
      xyf: state.xyFloor ? '1' : '0',
      rh: state.rightHanded ? '1' : '0',
      mp: (state.primary === CUSTOM_SLUG || state.ref === CUSTOM_SLUG) && state.custom
        ? geom.encodeMulti(state.custom) : '',
      rgbw: state.primary === RGBW_SLUG && state.rgbw ? encodeRgbw(state.rgbw) : '',
      lum: String(LUM),
      sur: COND.surround,
      la: String(COND.laFactor),
      bg: String(COND.bg)
    });
  }

  function applyQueryState(q, isInit) {
    rgbwInputPending = false;
    state.primary = q.space;
    state.coord = q.coord;
    if (state.coord === 'jmh' && !JMH) state.coord = 'lab';
    state.proj = q.proj;
    setLayers(q.lay);
    state.ref = q.ref || '';
    state.xyFloor = q.xyf === '1';
    state.rightHanded = q.rh === '1';
    LUM = parseFloat(q.lum) || 100;
    COND.surround = q.sur || 'average';
    COND.laFactor = parseFloat(q.la) || 0.2;
    COND.bg = parseFloat(q.bg) || 0.2;

    state.custom = null;
    customSpace = null;
    if (q.mp) {
      var dec = geom.decodeMulti(q.mp);
      var built = dec ? buildCustomSpace(dec) : null;
      if (built) {
        state.custom = dec;
        customSpace = built;
        customVersion++;
      }
    }
    if ((state.primary === CUSTOM_SLUG || state.ref === CUSTOM_SLUG) && !customSpace) {
      customSpace = buildCustomSpace(state.custom || DEFAULT_CUSTOM);
      customVersion++;
    }

    /* RGBW 驱动模拟：URL 只带一行配置，冷启动时按它重建派生色体 */
    state.rgbw = decodeRgbw(q.rgbw) || {
      base: DEFAULT_RGBW.base,
      mode: DEFAULT_RGBW.mode,
      beta: DEFAULT_RGBW.beta,
      refScale: DEFAULT_RGBW.refScale,
      env: DEFAULT_RGBW.env
    };
    rgbwSpace = null;
    if (state.primary === RGBW_SLUG) {
      rgbwSpace = buildRgbwSpace(state.rgbw);
    }

    var spaceEl = document.getElementById('vol-space');
    var coordEl = document.getElementById('vol-coord');
    var projEl = document.getElementById('vol-proj');
    var refEl = document.getElementById('vol-ref');
    var lumEl = document.getElementById('vol-lum');
    var surEl = document.getElementById('vol-surround');
    var laEl = document.getElementById('vol-la');
    var bgEl = document.getElementById('vol-bg');
    if (spaceEl) spaceEl.value = state.primary;
    if (refEl) refEl.value = state.ref;
    if (coordEl) coordEl.value = state.coord;
    if (projEl) projEl.value = state.proj;
    if (lumEl) lumEl.value = String(LUM);
    if (surEl) surEl.value = COND.surround;
    if (laEl) laEl.value = String(COND.laFactor);
    if (bgEl) bgEl.value = String(COND.bg);
    LAYER_KEYS.forEach(function (key) {
      var el = document.getElementById('vol-ov-' + key);
      if (el) el.checked = !!state.layers[key];
    });
    var xyfEl = document.getElementById('vol-xy-floor');
    if (xyfEl) xyfEl.checked = !!state.xyFloor;
    var rhEl = document.getElementById('vol-rh');
    if (rhEl) rhEl.checked = !!state.rightHanded;

    lockedRows.clear();
    updateCoordNote();
    updateCondVisibility();
    if (state.custom && customSpace) {
      /* 回填时把「解出来的 Y」一起显示：自动口径下 URL 里不带权重，
         但面板必须给出这一版色体实际用的分配，否则看起来像还没算过 */
      fillCustomPanel({
        primaries: state.custom.primaries,
        names: state.custom.names,
        white: state.custom.white,
        whiteY: state.custom.whiteY,
        refWhiteMode: state.custom.refWhiteMode,
        weights: customSpace.weights || null,
        pin: state.custom.pin
      }, state.custom.weights ? 'manual' : 'auto');
      if (state.primary === CUSTOM_SLUG) {
        setStatus(customStatusText(state.custom.primaries, customSpace,
          yMode(), state.custom.pin, ''));
      } else {
        setStatus('');
      }
    } else {
      renderCustomRows(DEFAULT_CUSTOM);
      setStatus('');
    }
    syncYButtons();
    syncWhiteControls();
    syncCustomPanel();
    fillRgbwPanel(state.rgbw);
    syncRgbwPanel();
    updateRgbwReadout();
    if (!isInit) {
      rebuild();
      requestRender();
    }
  }

  /* ---------- 启动 ---------- */

  // 默认值来自页面
  var coordSel = document.getElementById('vol-coord');
  if (coordSel && coordSel.value) state.coord = coordSel.value;
  var projSel = document.getElementById('vol-proj');
  if (projSel) state.proj = projSel.value === 'persp' ? 'persp' : 'ortho';

  // 没加载到 JMh 内核时把这一项从下拉里摘掉，别让用户选到一个空体积
  if (!JMH && coordSel) {
    var jmhOpt = coordSel.querySelector('option[value="jmh"]');
    if (jmhOpt) jmhOpt.parentNode.removeChild(jmhOpt);
  }

  var QS = window.ToolState ? {
    space: {
      type: 'string',
      values: spaces.map(function (s) { return s.slug; }).concat([CUSTOM_SLUG, RGBW_SLUG]),
      default: state.primary
    },
    coord: { type: 'string', values: coordSel ? Array.prototype.map.call(coordSel.options, function (o) { return o.value; }) : ['lab'], default: 'lab' },
    proj: { type: 'string', values: ['persp', 'ortho'], default: 'ortho' },
    lay: { type: 'list', values: LAYER_KEYS, default: ['locus'], allowEmpty: true },
    xyf: { type: 'string', values: ['0', '1'], default: '0' },
    rh: { type: 'string', values: ['0', '1'], default: '0' },
    mp: { type: 'string', default: '' },
    rgbw: { type: 'string', default: '' },
    ref: {
      type: 'string',
      values: [''].concat(spaces.map(function (s) { return s.slug; }), [CUSTOM_SLUG]),
      default: ''
    },
    lum: { type: 'string', values: ['48', '100', '203', '1000'], default: '100' },
    sur: { type: 'string', values: ['average', 'dim', 'dark'], default: 'average' },
    la: { type: 'string', values: ['0.05', '0.1', '0.2', '0.4'], default: '0.2' },
    bg: { type: 'string', values: ['0.1', '0.2', '0.4'], default: '0.2' }
  } : null;

  if (QS) {
    applyQueryState(window.ToolState.parse(QS, window.location.search), true);
  } else {
    if (state.primary === CUSTOM_SLUG) customSpace = buildCustomSpace(state.custom || DEFAULT_CUSTOM);
    state.rgbw = {
      base: DEFAULT_RGBW.base, mode: DEFAULT_RGBW.mode, beta: DEFAULT_RGBW.beta,
      refScale: DEFAULT_RGBW.refScale, env: DEFAULT_RGBW.env
    };
    if (state.primary === RGBW_SLUG) { rgbwSpace = buildRgbwSpace(state.rgbw); }
    updateCoordNote();
    updateCondVisibility();
    renderCustomRows(DEFAULT_CUSTOM);
    syncYButtons();
    syncWhiteControls();
    syncCustomPanel();
    fillRgbwPanel(state.rgbw);
    syncRgbwPanel();
    updateRgbwReadout();
  }

  window.addEventListener('popstate', function () {
    if (!QS) return;
    applyQueryState(window.ToolState.parse(QS, window.location.search), false);
  });

  try {
    resize();
    rebuild();
    scheduleFrame();
  } catch (err) {
    if (fallback) {
      fallback.hidden = false;
      fallback.textContent = (UI.error || 'WebGL 初始化失败') + '：' + (err && err.message ? err.message : err);
    }
    throw err;
  }
})(typeof window !== 'undefined' ? window : globalThis);
