/* CMF 预览器：三刺激值曲线对比 · 光谱轨迹与白点 · 显示基材 OMF 模拟。
   所有数值走 lib/cmf-math.js；这里只做状态、SVG 绘图与读数。
   页面收敛到一个 applyState()：任何控件改动都重算整页，避免各控件各写一套。 */
(function () {
  var root = document.querySelector('[data-cmf]');
  if (!root) return;
  var holder = document.getElementById('cmf-data');
  if (!holder) return;

  var DATA = JSON.parse(holder.textContent);
  var lang = DATA.lang === 'en' ? 'en' : 'zh';
  var CMF = DATA.cmfs;
  var SPD = DATA.spds;
  var GRID = CMF.meta.grid;
  var PLANCK = CMF.planckian;
  var D65SPD = SPD.d65;
  var SETS = CMF.sets;
  var DISPS = SPD.displays;
  var SET = {};
  var D = {};
  SETS.forEach(function (s) { SET[s.id] = s; });
  DISPS.forEach(function (d) { D[d.id] = d; });

  /* 内部版专用：Apple CMF 2026 只在 window.AppleCmf 存在时出现。
     这份数据由 assets/js/local/apple-cmf.js 提供（不入库），公开构建没有它，
     页面就保持 6 套观察者；内部密文页由 scripts/internal/build_protected.py 注入。 */
  var APPLE = (typeof window !== 'undefined' && window.AppleCmf) || null;
  if (APPLE) {
    APPLE.meta.variants.forEach(function (v) {
      SETS.push({
        id: v.id,
        zh: v.zh,
        en: v.en,
        fov: '2°',
        year: 2026,
        apple: true,
        source: APPLE.meta.source,
        note: APPLE.meta.note,
        note_en: APPLE.meta.noteEn,
        x: APPLE[v.key].x,
        y: APPLE[v.key].y,
        z: APPLE[v.key].z
      });
      SET[v.id] = SETS[SETS.length - 1];
    });
  }

  var M = window.CmfMath;
  var TS = window.ToolState;
  var NS = 'http://www.w3.org/2000/svg';

  function t(zh, en) { return lang === 'en' ? en : zh; }

  /* 观察者固定配色：换选择器时同一条曲线颜色不变，便于对照 */
  var COLORS = {
    'cie1931-2': '#1f77b4',
    'cie1964-10': '#d62728',
    'cie2015-2': '#2ca02c',
    'cie2015-10': '#9467bd',
    'judd-voss-2': '#ff7f0e',
    'potera-10': '#17becf'
  };
  if (APPLE) {
    APPLE.meta.variants.forEach(function (v) { COLORS[v.id] = v.color; });
  }
  var A_COLOR = '#3d6bb3';
  var B_COLOR = '#d1495b';
  var ALT_COLOR = '#2a9d8f';
  /* 合图模式：R/G/B 固定染 x̄ / ȳ / z̄，线型区分不同观察者 */
  var CH_COLORS = ['#d64541', '#2e9b57', '#2b6cb0'];
  var OBS_DASHES = ['', '7 4', '2.5 2.5', '7 3 1.5 3'];

  var TARGETS = [
    { id: 'd65', zh: 'D65 白点', en: 'D65 white', xy: [0.3127, 0.3290], neutral: true },
    { id: 'd60', zh: 'D60 白点', en: 'D60 white', xy: [0.32168, 0.33767], neutral: true },
    { id: 'd50', zh: 'D50 白点', en: 'D50 white', xy: [0.3457, 0.3585], neutral: true },
    { id: 'dci', zh: 'DCI 白点', en: 'DCI white', xy: [0.314, 0.351], neutral: true },
    { id: 'skin', zh: '肤色（典型）', en: 'Skin tone (typical)', xy: [0.40, 0.36], neutral: false },
    { id: 'skin-hi', zh: '肤色高光（典型）', en: 'Skin highlight (typical)', xy: [0.365, 0.345], neutral: false },
    { id: 'r2020-g', zh: 'Rec.2020 绿原色', en: 'Rec.2020 green', xy: [0.17, 0.797], neutral: false },
    { id: 'r2020-r', zh: 'Rec.2020 红原色', en: 'Rec.2020 red', xy: [0.708, 0.292], neutral: false }
  ];
  var TARGET = {};
  TARGETS.forEach(function (x) { TARGET[x.id] = x; });

  var SET_IDS = SETS.map(function (s) { return s.id; });
  var DISP_IDS = DISPS.map(function (d) { return d.id; });
  var MCAL_DISP_IDS = DISP_IDS.concat(['custom']);
  var TARGET_IDS = TARGETS.map(function (x) { return x.id; });
  var UCS_IDS = ['lab', 'cam16ucs', 'jzazbz', 'oklab', 'ipt', 'sucs', 'uv76'];

  var SCHEMA = {
    tab: { type: 'string', default: 'omf', values: ['omf', 'cmf'] },
    cal: { type: 'string', default: 'cie1931-2', values: SET_IDS },
    obs: { type: 'string', default: 'cie2015-2', values: SET_IDS },
    diffBase: { type: 'string', default: 'cie1931-2', values: SET_IDS },
    curves: { type: 'list', default: APPLE
      ? ['cie1931-2', 'cie2015-2'].concat(APPLE.meta.variants.map(function (v) { return v.id; })).slice(0, 4)
      : ['cie1931-2', 'cie2015-2', 'potera-10'], values: SET_IDS, max: 4 },
    mode: { type: 'string', default: 'abs', values: ['abs', 'diff'] },
    layout: { type: 'string', default: 'combined', values: ['combined', 'split'] },
    scale: { type: 'string', default: '0.012', values: ['0.012', '0.025', 'auto'] },
    adapt: { type: 'string', default: 'none', values: ['none', 'vonkries'] },
    a: { type: 'string', default: 'sony-hx3110', values: DISP_IDS },
    b: { type: 'string', default: 'cinity-x-led', values: DISP_IDS },
    target: { type: 'string', default: 'd65', values: TARGET_IDS },
    cmfbg: { type: 'bool', default: false },
    custom: { type: 'bool', default: false },
    mcalDisp: { type: 'string', default: 'cinity-x-led', values: MCAL_DISP_IDS },
    mcalRef: { type: 'string', default: 'cie2015-2', values: SET_IDS },
    mcalUcs: { type: 'string', default: 'lab', values: UCS_IDS },
    cr: { type: 'number', default: 628, min: 380, max: 780 },
    cg: { type: 'number', default: 532, min: 380, max: 780 },
    cb: { type: 'number', default: 458, min: 380, max: 780 },
    fr: { type: 'number', default: 18, min: 2, max: 140 },
    fg: { type: 'number', default: 20, min: 2, max: 140 },
    fb: { type: 'number', default: 16, min: 2, max: 140 }
  };

  var state = TS ? TS.parse(SCHEMA, window.location.search) : JSON.parse(JSON.stringify({
    tab: 'omf', cal: 'cie1931-2', obs: 'cie2015-2', diffBase: 'cie1931-2',
    curves: ['cie1931-2', 'cie2015-2', 'potera-10'], mode: 'abs', layout: 'combined', scale: '0.012', adapt: 'none',
    a: 'sony-hx3110', b: 'cinity-x-led', target: 'd65', cmfbg: false, custom: false,
    mcalDisp: 'cinity-x-led', mcalRef: 'cie2015-2', mcalUcs: 'lab',
    cr: 628, cg: 532, cb: 458, fr: 18, fg: 20, fb: 16
  }));

  /* ---------------------------------------------------------------- 工具 */
  function svgEl(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function label(node, x, y, str, anchor) {
    var tx = svgEl('text', { x: x, y: y, 'text-anchor': anchor || 'start' });
    tx.textContent = str;
    node.appendChild(tx);
    return tx;
  }
  function fmt(v, d) { return (v === null || v === undefined || !isFinite(v)) ? '—' : v.toFixed(d === undefined ? 3 : d); }
  function signed(v, d) { return (v >= 0 ? '+' : '') + fmt(v, d); }
  function hex2(n) { return ('0' + Math.round(Math.max(0, Math.min(1, n)) * 255).toString(16)).slice(-2); }

  /* ---------------------------------------------------------------- 光谱 */
  function byLambda(arr, lam) {
    var i = Math.round((lam - GRID.start) / GRID.step);
    if (i < 0) i = 0;
    if (i >= arr.length) i = arr.length - 1;
    return arr[i];
  }

  function customShapes() {
    var shapes = M.shapesFromModel({
      r: [[state.cr, state.fr, 1]],
      g: [[state.cg, state.fg, 1]],
      b: [[state.cb, state.fb, 1]]
    }, GRID);
    var target = M.xyzFromXy(SPD.meta.whitePoint[0], SPD.meta.whitePoint[1], 1);
    /* 与内置光谱同一口径：在 CIE 1931 2° 下等驱动给出 D65 白 */
    return M.normaliseShapes(shapes, SET['cie1931-2'], target, GRID.step) || shapes;
  }

  /* 按观察者缓存普朗克黑体轨迹与真实 D65 白点 */
  var PLANCK_CACHE = { 'cie1931-2': PLANCK };
  function planckianFor(set) {
    if (!set) return PLANCK;
    if (!PLANCK_CACHE[set.id]) PLANCK_CACHE[set.id] = M.planckianLocus(set, GRID);
    return PLANCK_CACHE[set.id];
  }
  function refD65For(set) {
    var raw = M.integrate(D65SPD, set, GRID.step);
    var k = raw[1] > 1e-12 ? 1 / raw[1] : 1;
    return [raw[0] * k, raw[1] * k, raw[2] * k];
  }
  function resolveTargetXy(tgt, calSet) {
    if (tgt.id === 'd65' && calSet && calSet.id !== 'cie1931-2') {
      return M.xyOf(M.integrate(D65SPD, calSet, GRID.step));
    }
    return tgt.xy;
  }

  /* ------------------------------------------------------------ 状态读取 */
  function read() {
    var a = D[state.a] || DISPS[0];
    var b = D[state.b] || DISPS[DISPS.length - 1];
    var chA = [a.r, a.g, a.b];
    var chB = state.custom ? customShapes() : [b.r, b.g, b.b];
    var tgt = TARGET[state.target] || TARGETS[0];
    var targetXy = resolveTargetXy(tgt, SET[state.cal]);
    var result = M.evaluate({
      a: chA, b: chB, cal: SET[state.cal], obs: SET[state.obs],
      target: targetXy, planckian: planckianFor(SET[state.obs]), step: GRID.step
    });
    return { a: a, b: b, chA: chA, chB: chB, tgt: tgt, targetXy: targetXy, r: result };
  }

  function persist() {
    if (TS) TS.write(SCHEMA, state);
  }

  /* --------------------------------------------------------- 1. CMF 曲线 */
  var hoverLam = null;

  function curveChannel(set, i) { return i === 0 ? set.x : i === 1 ? set.y : set.z; }

  /* 波长到近似 sRGB 颜色（仅用于 CMF 底部可见光谱参考条） */
  function wlToRgb(wl) {
    var r = 0, g = 0, b = 0;
    if (wl >= 380 && wl < 440) { r = -(wl - 440) / 60; b = 1; }
    else if (wl < 490) { g = (wl - 440) / 50; b = 1; }
    else if (wl < 510) { g = 1; b = -(wl - 510) / 20; }
    else if (wl < 580) { r = (wl - 510) / 70; g = 1; }
    else if (wl < 645) { r = 1; g = -(wl - 645) / 65; }
    else if (wl <= 780) { r = 1; }
    var f = 1;
    if (wl < 420) f = 0.25 + 0.75 * (wl - 380) / 40;
    else if (wl > 700) f = 0.25 + 0.75 * (780 - wl) / 80;
    return '#' + hex2(Math.pow(Math.max(0, r * f), 0.8)) + hex2(Math.pow(Math.max(0, g * f), 0.8)) + hex2(Math.pow(Math.max(0, b * f), 0.8));
  }

  /* 合图模式下给每个选中观察者分配固定线型：基准观察者优先实线，其余按顺序分配虚线/点线 */
  function dashMap(chosen) {
    var map = {};
    var order = [];
    chosen.forEach(function (s) { if (s.id === state.diffBase) order.push(s.id); });
    chosen.forEach(function (s) { if (s.id !== state.diffBase) order.push(s.id); });
    order.forEach(function (id, idx) { map[id] = OBS_DASHES[idx % OBS_DASHES.length]; });
    return map;
  }

  function addSpectrumBar(svg, L, y, width, h) {
    var defs = svgEl('defs');
    var grad = svgEl('linearGradient', { id: 'cmf-spec-grad', x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
    for (var wl = 380; wl <= 780; wl += 10) {
      grad.appendChild(svgEl('stop', {
        offset: ((wl - 380) / 400 * 100).toFixed(1) + '%',
        'stop-color': wlToRgb(wl)
      }));
    }
    defs.appendChild(grad);
    svg.insertBefore(defs, svg.firstChild);
    svg.appendChild(svgEl('rect', {
      x: L, y: y, width: width, height: h, rx: 2,
      fill: 'url(#cmf-spec-grad)', opacity: 0.72
    }));
  }

  function drawCurves() {
    var svg = root.querySelector('.c-cmf-curves');
    if (!svg) return;
    clear(svg);
    var W = 760, L = 48, R = 16, T = 18, B = 50;
    var chosen = state.curves.map(function (id) { return SET[id]; }).filter(Boolean);
    var ref = SET[state.diffBase] || chosen[0];
    var x0 = GRID.start, x1 = GRID.end;
    function sx(lam) { return L + (lam - x0) / (x1 - x0) * (W - L - R); }
    var names = ['x̄', 'ȳ', 'z̄'];
    var dMap = dashMap(chosen);

    if (state.layout !== 'split') {
      /* ---------------- 合图模式：x̄ / ȳ / z̄ 同图 R/G/B 染色 + 线型区分观察者 ---------------- */
      var Hc = 360;
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hc);
      var plotH = Hc - T - B;
      var maxY = 1e-6;
      var isDiff = state.mode === 'diff';

      for (var ch = 0; ch < 3; ch++) {
        var refCh = ref ? curveChannel(ref, ch) : null;
        chosen.forEach(function (s) {
          var v = curveChannel(s, ch);
          var pk = Math.max.apply(null, v) || 1;
          for (var i = 0; i < v.length; i++) {
            var val = state.mode === 'norm' ? v[i] / pk : isDiff ? v[i] - refCh[i] : v[i];
            maxY = Math.max(maxY, Math.abs(val));
          }
        });
      }
      maxY = state.mode === 'norm' ? 1.04 : maxY * 1.08;
      if (!isFinite(maxY) || maxY <= 0) maxY = 1;

      var yMin = isDiff ? -maxY : 0;
      var yMax = maxY;
      function syc(v) { return T + (yMax - v) / (yMax - yMin) * plotH; }

      var g = svgEl('g', { 'class': 'c-cmf-grid' });
      var ticks = isDiff ? [-maxY, -maxY / 2, 0, maxY / 2, maxY] : [0, maxY * 0.25, maxY * 0.5, maxY * 0.75, maxY];
      ticks.forEach(function (yv) {
        g.appendChild(svgEl('line', { x1: L, y1: syc(yv), x2: W - R, y2: syc(yv) }));
        var lb = label(g, L - 8, syc(yv) + 4, Math.abs(yv) < 1e-6 ? '0' : (isDiff ? signed(yv, 2) : fmt(yv, 2)), 'end');
        lb.setAttribute('class', 'c-cmf-tick');
      });
      [400, 450, 500, 550, 600, 650, 700, 750].forEach(function (lam) {
        g.appendChild(svgEl('line', { x1: sx(lam), y1: T, x2: sx(lam), y2: T + plotH }));
      });
      if (isDiff) {
        g.appendChild(svgEl('line', { x1: L, y1: syc(0), x2: W - R, y2: syc(0), 'class': 'c-cmf-zero' }));
      }
      svg.appendChild(g);

      /* 曲线：先画非实线（对比观察者），再画实线（主/标定观察者）确保主线清晰置顶 */
      var cg = svgEl('g', { 'class': 'c-cmf-lines' });
      var ordered = chosen.slice().sort(function (a, b) {
        return (dMap[a.id] === '' ? 1 : 0) - (dMap[b.id] === '' ? 1 : 0);
      });
      ordered.forEach(function (s) {
        var dash = dMap[s.id];
        var isMain = dash === '';
        for (var c = 0; c < 3; c++) {
          var v = curveChannel(s, c);
          var refV = ref ? curveChannel(ref, c) : null;
          var pk = Math.max.apply(null, v) || 1;
          var d = '';
          for (var i = 0; i < v.length; i++) {
            var lam = GRID.start + i * GRID.step;
            var val = state.mode === 'norm' ? v[i] / pk : isDiff ? v[i] - refV[i] : v[i];
            d += (i ? 'L' : 'M') + sx(lam).toFixed(1) + ',' + syc(val).toFixed(1);
          }
          if (isMain && !isDiff) {
            var fillD = 'M' + sx(x0).toFixed(1) + ',' + syc(0).toFixed(1) + d.slice(1) + 'L' + sx(x1).toFixed(1) + ',' + syc(0).toFixed(1) + 'Z';
            cg.appendChild(svgEl('path', { d: fillD, fill: CH_COLORS[c], 'fill-opacity': 0.08 }));
          }
          var attrs = {
            d: d, fill: 'none', stroke: CH_COLORS[c],
            'stroke-width': isMain ? 2.0 : 1.45,
            'stroke-opacity': isMain ? 0.96 : 0.85,
            'stroke-linejoin': 'round'
          };
          if (dash) attrs['stroke-dasharray'] = dash;
          cg.appendChild(svgEl('path', attrs));
        }
      });
      svg.appendChild(cg);

      /* 右上角 R/G/B 通道图例 */
      var lg = svgEl('g', { 'class': 'c-cmf-axis' });
      for (var c2 = 0; c2 < 3; c2++) {
        var lx = W - R - 135 + c2 * 46;
        lg.appendChild(svgEl('line', { x1: lx, y1: T + 10, x2: lx + 14, y2: T + 10, stroke: CH_COLORS[c2], 'stroke-width': 2.4 }));
        var tl = label(lg, lx + 18, T + 14, names[c2], 'start');
        tl.setAttribute('fill', CH_COLORS[c2]);
        tl.setAttribute('font-weight', '600');
      }
      svg.appendChild(lg);

      if (hoverLam !== null) {
        var hg = svgEl('g', { 'class': 'c-cmf-hover' });
        hg.appendChild(svgEl('line', { x1: sx(hoverLam), y1: T, x2: sx(hoverLam), y2: T + plotH }));
        svg.appendChild(hg);
      }

      /* 底部可见光谱条 + 波长刻度 */
      addSpectrumBar(svg, L, T + plotH + 4, W - L - R, 6);
      var ax = svgEl('g', { 'class': 'c-cmf-axis' });
      [400, 450, 500, 550, 600, 650, 700, 750].forEach(function (lam) {
        label(ax, sx(lam), T + plotH + 25, String(lam), 'middle');
      });
      label(ax, L + (W - L - R) / 2, Hc - 6, t('波长（nm）', 'Wavelength (nm)'), 'middle')
        .setAttribute('class', 'c-cmf-axisname');
      svg.appendChild(ax);
    } else {
      /* ---------------- 分通道模式：x̄ / ȳ / z̄ 三行独立纵轴，颜色区分观察者 ---------------- */
      var H = 430, B2 = 42, GAP = 28;
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      var rowH = (H - T - B2 - 2 * GAP) / 3;
      var isDiff2 = state.mode === 'diff';

      for (var row = 0; row < 3; row++) {
        var top = T + row * (rowH + GAP);
        var vals = chosen.map(function (s) { return curveChannel(s, row); });
        var refVals = ref ? curveChannel(ref, row) : null;
        var peak = 0;
        vals.forEach(function (v) {
          for (var i = 0; i < v.length; i++) peak = Math.max(peak, Math.abs(v[i]));
        });
        var maxY2;
        if (state.mode === 'norm') maxY2 = 1;
        else if (isDiff2) {
          maxY2 = 1e-6;
          vals.forEach(function (v) {
            for (var i = 0; i < v.length; i++) maxY2 = Math.max(maxY2, Math.abs(v[i] - refVals[i]));
          });
          maxY2 *= 1.12;
        } else maxY2 = peak * 1.06;
        if (!isFinite(maxY2) || maxY2 <= 0) maxY2 = 1;

        var rMin = isDiff2 ? -maxY2 : 0;
        var rMax = maxY2;
        function sy(v) { return top + (rMax - v) / (rMax - rMin) * rowH; }

        var g2 = svgEl('g', { 'class': 'c-cmf-grid' });
        var rTicks = isDiff2 ? [-maxY2, 0, maxY2] : [0, maxY2 / 2, maxY2];
        rTicks.forEach(function (yv) {
          g2.appendChild(svgEl('line', { x1: L, y1: sy(yv), x2: W - R, y2: sy(yv) }));
          var lb2 = label(g2, L - 8, sy(yv) + 4, Math.abs(yv) < 1e-6 ? '0' : (isDiff2 ? signed(yv, 2) : fmt(yv, 2)), 'end');
          lb2.setAttribute('class', 'c-cmf-tick');
        });
        [400, 450, 500, 550, 600, 650, 700, 750].forEach(function (lam) {
          g2.appendChild(svgEl('line', { x1: sx(lam), y1: top, x2: sx(lam), y2: top + rowH }));
        });
        if (isDiff2) {
          g2.appendChild(svgEl('line', { x1: L, y1: sy(0), x2: W - R, y2: sy(0), 'class': 'c-cmf-zero' }));
        }
        svg.appendChild(g2);

        var tg = svgEl('g', { 'class': 'c-cmf-axis' });
        label(tg, L - 30, top + 10, names[row], 'start').setAttribute('class', 'c-cmf-rowname');
        svg.appendChild(tg);

        var cg2 = svgEl('g', { 'class': 'c-cmf-lines' });
        chosen.forEach(function (s) {
          var v = curveChannel(s, row);
          var pk2 = Math.max.apply(null, v) || 1;
          var d = '';
          for (var i = 0; i < v.length; i++) {
            var lam = GRID.start + i * GRID.step;
            var val = state.mode === 'norm' ? v[i] / pk2 : isDiff2 ? v[i] - refVals[i] : v[i];
            d += (i ? 'L' : 'M') + sx(lam).toFixed(1) + ',' + sy(val).toFixed(1);
          }
          cg2.appendChild(svgEl('path', {
            d: d, fill: 'none', stroke: COLORS[s.id] || '#666',
            'stroke-width': s.id === state.diffBase ? 1.9 : 1.3,
            'stroke-opacity': s.id === state.diffBase ? 1 : 0.85,
            'stroke-linejoin': 'round'
          }));
        });
        svg.appendChild(cg2);

        if (hoverLam !== null) {
          var hg2 = svgEl('g', { 'class': 'c-cmf-hover' });
          hg2.appendChild(svgEl('line', { x1: sx(hoverLam), y1: top, x2: sx(hoverLam), y2: top + rowH }));
          svg.appendChild(hg2);
        }

        if (row === 2) {
          var ax2 = svgEl('g', { 'class': 'c-cmf-axis' });
          [400, 450, 500, 550, 600, 650, 700, 750].forEach(function (lam) {
            label(ax2, sx(lam), top + rowH + 18, String(lam), 'middle');
          });
          label(ax2, L + (W - L - R) / 2, H - 6, t('波长（nm）', 'Wavelength (nm)'), 'middle')
            .setAttribute('class', 'c-cmf-axisname');
          svg.appendChild(ax2);
        }
      }
    }

    /* 图注 + 悬停读数 */
    var cap = root.querySelector('[data-curve-cap]');
    var encNote = state.layout !== 'split'
      ? t('红 x̄ · 绿 ȳ · 蓝 z̄ · 实线为基准观察者', 'Red x̄ · green ȳ · blue z̄ · solid = baseline')
      : t('分通道显示 · 粗线为基准观察者', 'Split by channel · thicker = baseline');
    cap.textContent = (state.mode === 'diff'
      ? t('差值（相对 ' + (ref ? (lang === 'en' ? ref.en : ref.zh) : '') + '） · ',
        'Diff vs ' + (ref ? ref.en : '') + ' · ')
      : state.mode === 'norm'
        ? t('峰值归一化 · ', 'Peak-normalised · ')
        : '') + encNote;

    var read = root.querySelector('[data-curve-read]');
    if (hoverLam === null) {
      read.textContent = t('悬停曲线查看波长读数', 'Hover plot to read values');
    } else {
      var parts = chosen.map(function (s) {
        return (lang === 'en' ? s.en : s.zh) + '：x̄ ' + fmt(byLambda(s.x, hoverLam), 3) +
          '  ȳ ' + fmt(byLambda(s.y, hoverLam), 3) + '  z̄ ' + fmt(byLambda(s.z, hoverLam), 3);
      });
      read.textContent = 'λ = ' + Math.round(hoverLam) + ' nm　' + parts.join('　|　');
    }
  }

  /* --------------------------------------------------- 3. 全基材 × 全观察者 OMF 矩阵 */
  function shortName(d) {
    var s = lang === 'en' ? d.en : d.zh;
    return s.replace(/（.*?）/g, '').replace(/\s*\([^)]*\)/g, '').trim();
  }
  function shortSet(s) {
    return (lang === 'en' ? s.en : s.zh)
      .replace(' (170-2)', '')
      .replace(' (2026)', '')
      .replace('Judd-Vos 1978 2°', 'Judd-Vos 78')
      .replace('Apple CMF 2026 2°', 'Apple 26 2°')
      .replace('（原始归一化）', ' (原)')
      .replace('（等能中性重标定）', ' (EE)')
      .replace(' (raw)', ' (raw)')
      .replace(' (EE-normalised)', ' (EE)');
  }

  function drawMatrix(res) {
    var box = root.querySelector('[data-matrix]');
    if (!box) return;
    clear(box);
    var cap = root.querySelector('[data-matrix-cap]');
    if (cap) {
      cap.textContent = t(
        '基准 A = ' + shortName(res.a) + ' · 标定 ' + SET[state.cal].zh + ' → ' + res.tgt.zh + ' · 单元格为 Δu′v′（点击切换）',
        'Ref A = ' + shortName(res.a) + ' · Cal ' + SET[state.cal].en + ' → ' + res.tgt.en + ' · Cell = Δu′v′ (click to select)'
      );
    }

    var table = document.createElement('table');
    table.className = 'c-cmf-matrix';
    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    var th0 = document.createElement('th');
    th0.textContent = t('显示基材 B \\ 评估观察者', 'Display B \\ Observer');
    hr.appendChild(th0);
    SETS.forEach(function (s) {
      var th = document.createElement('th');
      th.textContent = shortSet(s);
      if (s.id === state.obs) th.className = 'is-col-on';
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    DISPS.forEach(function (d) {
      var tr = document.createElement('tr');
      if (d.id === state.a) tr.className = 'is-ref-row';
      if (!state.custom && d.id === state.b) tr.classList.add('is-row-on');
      var th = document.createElement('th');
      th.textContent = shortName(d) + (d.id === state.a ? ' (A)' : '');
      tr.appendChild(th);

      SETS.forEach(function (s) {
        var td = document.createElement('td');
        if (d.id === state.a || s.id === state.cal) {
          td.textContent = '0';
          td.className = 'c-cmf-cell is-zero';
        } else {
          var ev = M.evaluate({
            a: res.chA, b: [d.r, d.g, d.b],
            cal: SET[state.cal], obs: s,
            target: res.targetXy, planckian: planckianFor(s), step: GRID.step
          });
          var v = ev.duv;
          td.textContent = v.toFixed(4);
          var lvl = v < 0.002 ? 'is-low' : v < 0.004 ? 'is-mid' : 'is-high';
          td.className = 'c-cmf-cell ' + lvl;
          td.title = shortName(d) + ' @ ' + shortSet(s) + ': Δu′v′ ' + v.toFixed(5) + ' · ΔE₀₀ ' + ev.de00.toFixed(2);
        }
        if (!state.custom && d.id === state.b && s.id === state.obs) td.classList.add('is-active');
        td.addEventListener('click', function () {
          state.custom = false;
          state.b = d.id;
          state.obs = s.id;
          var bSel = root.querySelector('[data-b]');
          var obsSel = root.querySelector('[data-obs]');
          var enCb = root.querySelector('.c-cmf-enable input');
          if (bSel) bSel.value = d.id;
          if (obsSel) obsSel.value = s.id;
          if (enCb) enCb.checked = false;
          apply();
        });
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    box.appendChild(table);
  }

  /* ------------------------------------------------- 3. 光谱 / u′v′ 放大 */
  function drawSpd(res) {
    var svg = root.querySelector('.c-cmf-spd');
    if (!svg) return;
    clear(svg);
    var W = 760, H = 300, L = 46, R = 16, T = 16, B = 34;
    var x0 = GRID.start, x1 = GRID.end;
    var maxY = 1e-6;
    [res.r.spdAClamped, res.r.spdBClamped].forEach(function (arr) {
      for (var i = 0; i < arr.length; i++) maxY = Math.max(maxY, arr[i]);
    });
    maxY *= 1.12;
    function sx(lam) { return L + (lam - x0) / (x1 - x0) * (W - L - R); }
    function sy(v) { return H - B - Math.max(0, v) / maxY * (H - T - B); }

    var g = svgEl('g', { 'class': 'c-cmf-grid' });
    [400, 450, 500, 550, 600, 650, 700, 750].forEach(function (lam) {
      g.appendChild(svgEl('line', { x1: sx(lam), y1: T, x2: sx(lam), y2: H - B }));
    });
    svg.appendChild(g);

    /* 把 CMF 三通道轮廓（x̄, ȳ, z̄）按统一峰值比例淡画在背景 */
    var bgCols = ['#d9534f', '#2e8b57', '#2b6cb0'];
    if (state.cmfbg) {
      var bgIds = state.obs === state.cal ? [state.cal] : [state.cal, state.obs];
      bgIds.forEach(function (id, n) {
        var s = SET[id];
        if (!s) return;
        var peak = 1e-6;
        [s.x, s.y, s.z].forEach(function (arr) {
          for (var k = 0; k < arr.length; k++) if (arr[k] > peak) peak = arr[k];
        });
        [s.x, s.y, s.z].forEach(function (arr, chIdx) {
          var d = '';
          for (var i = 0; i < arr.length; i++) {
            var lam = GRID.start + i * GRID.step;
            d += (i ? 'L' : 'M') + sx(lam).toFixed(1) + ',' + sy(arr[i] / peak * maxY * 0.65).toFixed(1);
          }
          svg.appendChild(svgEl('path', {
            d: d, fill: 'none', stroke: bgCols[chIdx], 'stroke-width': 1.15,
            'stroke-opacity': 0.45,
            'stroke-dasharray': n === 0 ? '5 3' : '1.5 2.5'
          }));
        });
      });
    }

    function fillPath(arr) {
      var d = 'M' + sx(x0).toFixed(1) + ',' + sy(0).toFixed(1);
      for (var i = 0; i < arr.length; i++) {
        d += 'L' + sx(GRID.start + i * GRID.step).toFixed(1) + ',' + sy(arr[i]).toFixed(1);
      }
      d += 'L' + sx(x1).toFixed(1) + ',' + sy(0).toFixed(1) + 'Z';
      return d;
    }
    function linePath(arr) {
      var d = '';
      for (var i = 0; i < arr.length; i++) {
        d += (i ? 'L' : 'M') + sx(GRID.start + i * GRID.step).toFixed(1) + ',' + sy(arr[i]).toFixed(1);
      }
      return d;
    }

    svg.appendChild(svgEl('path', { d: fillPath(res.r.spdAClamped), fill: A_COLOR, 'fill-opacity': 0.16 }));
    svg.appendChild(svgEl('path', { d: fillPath(res.r.spdBClamped), fill: B_COLOR, 'fill-opacity': 0.16 }));
    svg.appendChild(svgEl('path', { d: linePath(res.r.spdAClamped), fill: 'none', stroke: A_COLOR, 'stroke-width': 1.6 }));
    svg.appendChild(svgEl('path', { d: linePath(res.r.spdBClamped), fill: 'none', stroke: B_COLOR, 'stroke-width': 1.6 }));

    /* 图内右上角 A / B 图例 */
    var lg = svgEl('g', { 'class': 'c-cmf-axis' });
    var bLabel = state.custom ? t('自定义高斯', 'Custom Gaussian') : shortName(res.b);
    [
      ['A · ' + shortName(res.a), A_COLOR, T + 3],
      ['B · ' + bLabel, B_COLOR, T + 19]
    ].forEach(function (it) {
      lg.appendChild(svgEl('rect', {
        x: W - R - 12, y: it[2], width: 10, height: 10, rx: 2,
        fill: it[1], 'fill-opacity': 0.85
      }));
      var tx = label(lg, W - R - 17, it[2] + 9, it[0], 'end');
      tx.setAttribute('fill', '#444');
    });
    svg.appendChild(lg);

    var ax = svgEl('g', { 'class': 'c-cmf-axis' });
    [400, 450, 500, 550, 600, 650, 700, 750].forEach(function (lam) {
      label(ax, sx(lam), H - B + 16, String(lam), 'middle');
    });
    label(ax, 14, T + (H - T - B) / 2, t('相对 SPD', 'Relative SPD'), 'middle')
      .setAttribute('transform', 'rotate(-90 14 ' + (T + (H - T - B) / 2) + ')');
    label(ax, L + (W - L - R) / 2, H - 6, t('波长（nm）', 'Wavelength (nm)'), 'middle')
      .setAttribute('class', 'c-cmf-axisname');
    svg.appendChild(ax);

    var cap = root.querySelector('[data-spd-cap]');
    var bgNote = '';
    if (state.cmfbg) {
      bgNote = state.cal === state.obs
        ? t(' · 虚线为 ' + shortSet(SET[state.cal]) + ' x̄/ȳ/z̄', ' · dashed = ' + shortSet(SET[state.cal]) + ' x̄/ȳ/z̄')
        : t(' · 长虚线 ' + shortSet(SET[state.cal]) + ' / 点线 ' + shortSet(SET[state.obs]) + ' x̄/ȳ/z̄',
          ' · dashed ' + shortSet(SET[state.cal]) + ' / dotted ' + shortSet(SET[state.obs]) + ' x̄/ȳ/z̄');
    }
    cap.textContent = 'A ' + (lang === 'en' ? res.a.en : res.a.zh) + ' · B ' +
      (lang === 'en' ? (state.custom ? 'Custom Gaussian' : res.b.en) : (state.custom ? '自定义高斯' : res.b.zh)) +
      ' · ' + SET[state.cal][lang] + ' → ' + res.tgt[lang] + bgNote;
  }

  function drawZoom(res) {
    var svg = root.querySelector('.c-cmf-uv');
    clear(svg);
    var W = 440, H = 440, L = 52, R = 16, T = 16, B = 40;
    var du = res.r.uvB[0] - res.r.uvA[0];
    var dv = res.r.uvB[1] - res.r.uvA[1];
    var half;
    if (state.scale === 'auto') {
      half = Math.max(0.006, Math.abs(du) * 1.6, Math.abs(dv) * 1.6);
    } else {
      half = parseFloat(state.scale) || 0.012;
    }
    var bx = [-half, half];
    var by = [-half, half];
    function sx(v) { return L + (v - bx[0]) / (bx[1] - bx[0]) * (W - L - R); }
    function sy(v) { return H - B - (v - by[0]) / (by[1] - by[0]) * (H - T - B); }
    var pxPerUnit = (W - L - R) / (bx[1] - bx[0]);

    var step = half <= 0.015 ? 0.003 : half <= 0.03 ? 0.005 : 0.01;
    var g = svgEl('g', { 'class': 'c-cmf-grid' });
    for (var u = -Math.floor(half / step) * step; u <= half + 1e-9; u += step) {
      var cls = Math.abs(u) < 1e-9 ? 'c-cmf-zero' : '';
      var l1 = svgEl('line', { x1: sx(u), y1: T, x2: sx(u), y2: H - B });
      if (cls) l1.setAttribute('class', cls);
      g.appendChild(l1);
      var l2 = svgEl('line', { x1: L, y1: sy(u), x2: W - R, y2: sy(u) });
      if (cls) l2.setAttribute('class', cls);
      g.appendChild(l2);
    }
    svg.appendChild(g);

    var ax = svgEl('g', { 'class': 'c-cmf-axis' });
    for (var u2 = -Math.floor(half / step) * step; u2 <= half + 1e-9; u2 += step) {
      var txt = Math.abs(u2) < 1e-9 ? '0' : (u2 > 0 ? '+' : '') + u2.toFixed(3);
      label(ax, sx(u2), H - B + 16, txt, 'middle');
      label(ax, L - 8, sy(u2) + 4, txt, 'end');
    }
    label(ax, L + (W - L - R) / 2, H - 8, 'Δu′', 'middle');
    label(ax, 14, T + (H - T - B) / 2, 'Δv′', 'middle')
      .setAttribute('transform', 'rotate(-90 14 ' + (T + (H - T - B) / 2) + ')');
    svg.appendChild(ax);

    /* 同心 JND 参考圆：0.003 (1 JND) 与 0.006 (2 JND)，固定比例尺下大小恒定 */
    [0.003, 0.006].forEach(function (rad, idx) {
      var rPx = rad * pxPerUnit;
      if (rPx < (W - L - R) * 0.49) {
        svg.appendChild(svgEl('circle', {
          cx: sx(0), cy: sy(0), r: rPx,
          fill: 'none', stroke: idx === 0 ? '#999' : '#ccc',
          'stroke-dasharray': idx === 0 ? '4 3' : '2 3', 'stroke-width': 1
        }));
        var rl = label(svg, sx(0) + rPx * 0.72, sy(0) - rPx * 0.72 - 3, rad.toFixed(3), 'start');
        rl.setAttribute('class', 'c-cmf-tick');
      }
    });

    /* 其他观察者下 B 相对 A 的落点（一眼看出跨观察者发散方向） */
    SETS.forEach(function (s) {
      if (s.id === state.obs || s.id === state.cal) return;
      var ev = M.evaluate({
        a: res.chA, b: res.chB, cal: SET[state.cal], obs: s,
        target: res.targetXy, planckian: planckianFor(s), step: GRID.step
      });
      var ou = ev.uvB[0] - ev.uvA[0];
      var ov = ev.uvB[1] - ev.uvA[1];
      if (Math.abs(ou) <= half && Math.abs(ov) <= half) {
        var dot = svgEl('circle', {
          cx: sx(ou), cy: sy(ov), r: 3.2,
          fill: COLORS[s.id] || '#888', 'fill-opacity': 0.72, stroke: '#fff', 'stroke-width': 0.8
        });
        var ttl = svgEl('title');
        ttl.textContent = shortSet(s) + ': Δu′v′ ' + ev.duv.toFixed(5);
        dot.appendChild(ttl);
        svg.appendChild(dot);
      }
    });

    /* 主箭头：A (0,0) → B (du, dv) */
    var clipped = Math.abs(du) > half || Math.abs(dv) > half;
    var duPlot = Math.max(-half, Math.min(half, du));
    var dvPlot = Math.max(-half, Math.min(half, dv));
    var x1 = sx(0), y1 = sy(0), x2 = sx(duPlot), y2 = sy(dvPlot);
    var defs = svgEl('defs');
    var marker = svgEl('marker', { id: 'cmf-arrow', viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '6', markerHeight: '6', orient: 'auto' });
    marker.appendChild(svgEl('path', { d: 'M0,0 L8,4 L0,8 z', fill: B_COLOR }));
    defs.appendChild(marker);
    svg.insertBefore(defs, svg.firstChild);

    if (Math.hypot(x2 - x1, y2 - y1) > 2) {
      svg.appendChild(svgEl('line', {
        x1: x1, y1: y1, x2: x2, y2: y2, stroke: B_COLOR, 'stroke-width': 1.8,
        'marker-end': 'url(#cmf-arrow)'
      }));
    }
    svg.appendChild(svgEl('circle', { cx: x1, cy: y1, r: 4.5, fill: A_COLOR, stroke: '#fff', 'stroke-width': 1.2 }));
    svg.appendChild(svgEl('circle', { cx: x2, cy: y2, r: 4.5, fill: B_COLOR, stroke: '#fff', 'stroke-width': 1.2 }));
    label(svg, x1 + 7, y1 + 14, 'A', 'start').setAttribute('class', 'c-cmf-pt');
    label(svg, x2 + 7, y2 - 6, clipped ? 'B (↗)' : 'B', 'start').setAttribute('class', 'c-cmf-pt');

    var cap = root.querySelector('[data-zoom-cap]');
    cap.textContent = t(
      '以 A 为原点（±' + half.toFixed(3) + '）· 虚线圆 0.003 / 0.006 · 彩点为其余观察者落点',
      'Centred at A (±' + half.toFixed(3) + ') · rings 0.003 / 0.006 · dots = other observers'
    );
  }

  /* ---------------------------------------------- 高密度 OMF 结论条 + A/B 对照表 */
  function drawPanel(res) {
    var box = root.querySelector('[data-omf-panel]');
    if (!box) return;
    clear(box);
    var r = res.r;
    var over = r.duv > 0.003;

    /* 1. 顶部紧凑 KPI 条 + 并排贴合色块 */
    var strip = document.createElement('div');
    strip.className = 'c-cmf-kpi-strip';

    function kpi(lbl, val, sub, cls) {
      var el = document.createElement('div');
      el.className = 'c-cmf-kpi' + (cls ? ' ' + cls : '');
      var l = document.createElement('span'); l.className = 'c-cmf-kpi-l'; l.textContent = lbl;
      var v = document.createElement('strong'); v.className = 'c-cmf-kpi-v'; v.textContent = val;
      var s = document.createElement('span'); s.className = 'c-cmf-kpi-s'; s.textContent = sub;
      el.appendChild(l); el.appendChild(v); el.appendChild(s);
      return el;
    }

    strip.appendChild(kpi('Δu′v′', r.duv.toFixed(5), over ? '> 0.003 JND' : '≤ 0.003 JND', over ? 'is-bad' : 'is-ok'));
    strip.appendChild(kpi('ΔE₀₀', r.de00.toFixed(3), t('参考白 = A', 'Ref = A'), r.de00 > 1 ? 'is-warn' : ''));
    strip.appendChild(kpi('ΔCCT / ΔDuv', signed(r.dcct, 0) + ' K', 'Duv ' + signed(r.dduv, 5), Math.abs(r.dcct) > 100 ? 'is-warn' : ''));
    if (r.alt) {
      strip.appendChild(kpi(
        t('替代白点 (x*, y*)', 'Alt white (x*, y*)'),
        fmt(r.alt.xy[0], 5) + ', ' + fmt(r.alt.xy[1], 5),
        'Δ ' + signed(r.alt.dxy[0], 5) + ' / ' + signed(r.alt.dxy[1], 5) + ' (' + shortSet(SET[state.cal]) + ')',
        'is-alt'
      ));
    }

    /* 紧凑贴合色块（与跨 CMF 预览条、ColorChecker 同口径：以 A 为参考白适应至 sRGB D65 并峰值归一） */
    var swWrap = document.createElement('div');
    swWrap.className = 'c-cmf-kpi-swatch';
    var pairSrgb = M.srgbPreviewPair(r.xyzAObs, r.xyzBObs);
    var sA = pairSrgb.srgbA;
    var sB = pairSrgb.srgbB;
    var chips = document.createElement('div');
    chips.className = 'c-cmf-mini-chips';
    var cA = document.createElement('span'); cA.style.background = sA.hex; cA.title = 'A ' + sA.hex.toUpperCase();
    var cB = document.createElement('span'); cB.style.background = sB.hex; cB.title = 'B ' + sB.hex.toUpperCase();
    chips.appendChild(cA); chips.appendChild(cB);
    var swMeta = document.createElement('span');
    swMeta.className = 'c-cmf-kpi-s';
    swMeta.textContent = 'A ' + sA.hex.toUpperCase() + ' | B ' + sB.hex.toUpperCase();
    swWrap.appendChild(chips);
    swWrap.appendChild(swMeta);
    strip.appendChild(swWrap);
    box.appendChild(strip);

    /* 警告条（如有负驱动/超色域） */
    var flags = [];
    if (r.outA) flags.push(t('A 负驱动已裁切至 0', 'A negative drive clamped'));
    if (r.outB) flags.push(t('B 负驱动已裁切至 0', 'B negative drive clamped'));
    if (r.alt && r.alt.outOfGamut) flags.push(t('替代白点超出 B 色域', 'Alt white outside B gamut'));
    if (flags.length) {
      var warn = document.createElement('p');
      warn.className = 'c-cmf-warn';
      warn.textContent = flags.join(' · ');
      box.appendChild(warn);
    }

    /* 2. A vs B 紧凑参数对照表 */
    var table = document.createElement('table');
    table.className = 'c-cmf-compare-table';
    var rows = [
      [t('评估 xy', 'Obs xy'), fmt(r.xyA[0], 5) + ', ' + fmt(r.xyA[1], 5), fmt(r.xyB[0], 5) + ', ' + fmt(r.xyB[1], 5), signed(r.dxy[0], 5) + ' / ' + signed(r.dxy[1], 5)],
      [t('评估 u′v′', 'Obs u′v′'), fmt(r.uvA[0], 5) + ', ' + fmt(r.uvA[1], 5), fmt(r.uvB[0], 5) + ', ' + fmt(r.uvB[1], 5), 'Δ ' + r.duv.toFixed(5)],
      ['CCT / Duv', fmt(r.cctA, 0) + ' K / ' + signed(r.duvA, 4), fmt(r.cctB, 0) + ' K / ' + signed(r.duvB, 4), signed(r.dcct, 0) + ' K / ' + signed(r.dduv, 4)],
      [t('RGB 驱动', 'RGB drive'), r.wA.map(function (v) { return v.toFixed(3); }).join(' / '), r.wB.map(function (v) { return v.toFixed(3); }).join(' / '), '—']
    ];
    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    [t('参数', 'Metric'), 'A · ' + shortName(res.a), 'B · ' + (state.custom ? t('自定义高斯', 'Custom Gaussian') : shortName(res.b)), 'Δ (B − A)'].forEach(function (h) {
      var th = document.createElement('th'); th.textContent = h; hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');
    rows.forEach(function (rw) {
      var tr = document.createElement('tr');
      rw.forEach(function (cell, idx) {
        var td = document.createElement(idx === 0 ? 'th' : 'td');
        td.textContent = cell;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    box.appendChild(table);
  }

  /* --------------------------- 色域内多色块 OMF：ColorChecker 24 + ΔE₀₀ vs C* */
  function drawField(res) {
    var ccBox = root.querySelector('[data-cc24]');
    var svg = root.querySelector('.c-cmf-scatter');
    if (!ccBox || !svg) return;
    var field = M.evaluateField({
      a: res.chA, b: res.chB,
      cal: SET[state.cal], obs: SET[state.obs],
      target: res.targetXy,
      step: GRID.step, adapt: state.adapt === 'vonkries'
    });
    if (!field) return;

    /* 1. ColorChecker 24 色对角劈半色卡（左上 A，右下 B） */
    clear(ccBox);
    field.patches.forEach(function (p) {
      var cell = document.createElement('div');
      cell.className = 'c-cmf-cc-cell';
      cell.style.background = 'linear-gradient(135deg, ' + p.hexA + ' 0% 50%, ' + p.hexB + ' 50% 100%)';
      cell.title = (lang === 'en' ? p.en : p.zh) + ' · ΔE₀₀ ' + p.de.toFixed(2) + ' · C* ' + p.chroma.toFixed(1) + ' · A ' + p.hexA.toUpperCase() + ' / B ' + p.hexB.toUpperCase();
      var badge = document.createElement('span');
      badge.className = 'c-cmf-cc-de' + (p.de >= 3 ? ' is-hi' : p.de >= 1.5 ? ' is-mid' : '');
      badge.textContent = p.de.toFixed(1);
      cell.appendChild(badge);
      ccBox.appendChild(cell);
    });
    var ccCap = root.querySelector('[data-cc24-cap]');
    if (ccCap) {
      ccCap.textContent = t(
        '左上 = 显示 A · 右下 = 显示 B · 角标为 ΔE₀₀（' + (state.adapt === 'vonkries' ? 'von Kries 白点适应后' : '并排无适应') + '）',
        'Top-left = A · bottom-right = B · badge = ΔE₀₀ (' + (state.adapt === 'vonkries' ? 'after von Kries adaptation' : 'no adaptation') + ')'
      );
    }

    /* 2. ΔE₀₀ vs 彩度 C* 散点图（Tomita & Shiga 2025 Fig. 11 / 13） */
    clear(svg);
    var W = 460, H = 285, L = 42, R = 14, T = 16, B = 34;
    var maxC = 115;
    var maxDe = Math.max(4, Math.ceil(field.stats.max * 1.15));
    if (maxDe > 6 && maxDe < 10) maxDe = 10;
    else if (maxDe >= 10) maxDe = Math.ceil(maxDe / 2) * 2;
    function sx(c) { return L + Math.min(maxC, Math.max(0, c)) / maxC * (W - L - R); }
    function sy(de) { return H - B - Math.min(maxDe, Math.max(0, de)) / maxDe * (H - T - B); }

    var g = svgEl('g', { 'class': 'c-cmf-grid' });
    var yStep = maxDe <= 4 ? 1 : maxDe <= 10 ? 2 : maxDe <= 20 ? 4 : 5;
    for (var yv = 0; yv <= maxDe + 1e-6; yv += yStep) {
      g.appendChild(svgEl('line', { x1: L, y1: sy(yv), x2: W - R, y2: sy(yv) }));
      var yl = label(g, L - 7, sy(yv) + 3.5, String(Math.round(yv)), 'end');
      yl.setAttribute('class', 'c-cmf-tick');
    }
    [0, 20, 40, 60, 80, 100].forEach(function (cv) {
      g.appendChild(svgEl('line', { x1: sx(cv), y1: T, x2: sx(cv), y2: H - B }));
    });
    /* ΔE₀₀ = 1.0 参考虚线 */
    if (maxDe >= 2) {
      g.appendChild(svgEl('line', { x1: L, y1: sy(1), x2: W - R, y2: sy(1), 'class': 'c-cmf-zero' }));
    }
    svg.appendChild(g);

    var ptsG = svgEl('g');
    field.scatter.forEach(function (pt) {
      var dot = svgEl('circle', {
        cx: sx(pt.chroma).toFixed(1),
        cy: sy(pt.de).toFixed(1),
        r: 2.5,
        fill: pt.hex,
        stroke: '#000',
        'stroke-opacity': 0.18,
        'stroke-width': 0.5
      });
      ptsG.appendChild(dot);
    });
    svg.appendChild(ptsG);

    var ax = svgEl('g', { 'class': 'c-cmf-axis' });
    [0, 20, 40, 60, 80, 100].forEach(function (cv) {
      label(ax, sx(cv), H - B + 15, String(cv), 'middle');
    });
    label(ax, L + (W - L - R) / 2, H - 5, t('彩度 C*', 'Chroma C*'), 'middle');
    label(ax, 13, T + (H - T - B) / 2, 'ΔE₀₀', 'middle')
      .setAttribute('transform', 'rotate(-90 13 ' + (T + (H - T - B) / 2) + ')');
    svg.appendChild(ax);

    var sCap = root.querySelector('[data-scatter-cap]');
    if (sCap) {
      var st = field.stats;
      sCap.textContent = t(
        'sRGB 215 点 · 均值 ' + st.mean.toFixed(2) + ' · P95 ' + st.p95.toFixed(2) + ' · 低彩度(C*<25) ' + st.lowMean.toFixed(2) + ' · 高彩度(C*≥50) ' + st.hiMean.toFixed(2),
        '215 sRGB samples · mean ' + st.mean.toFixed(2) + ' · P95 ' + st.p95.toFixed(2) + ' · low C* ' + st.lowMean.toFixed(2) + ' · high C* ' + st.hiMean.toFixed(2)
      );
    }
  }

  /* ------------------------------------------ 跨 CMF 白色 sRGB 色差预览条 */
  function drawWhiteStrip(res) {
    var box = root.querySelector('[data-white-strip]');
    if (!box) return;
    clear(box);
    var rows = M.evaluateWhiteAcrossObs({
      a: res.chA, b: res.chB, cal: SET[state.cal],
      sets: SETS, target: res.targetXy, d65Spd: D65SPD, step: GRID.step
    });
    rows.forEach(function (row) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'c-cmf-wcard' +
        (row.id === state.obs ? ' is-active' : '') +
        (row.id === state.cal ? ' is-cal' : '');
      btn.title = (lang === 'en' ? row.obs.en : row.obs.zh) +
        ' · A ' + row.srgbA.hex.toUpperCase() + ' / B ' + row.srgbB.hex.toUpperCase() +
        ' · Δu′v′ ' + row.duv.toFixed(5) + ' · ΔE₀₀ ' + row.de00.toFixed(2);

      var chip = document.createElement('span');
      chip.className = 'c-cmf-wchip';
      var cA = document.createElement('span');
      cA.style.background = row.srgbA.hex;
      var cB = document.createElement('span');
      cB.style.background = row.srgbB.hex;
      chip.appendChild(cA);
      chip.appendChild(cB);
      btn.appendChild(chip);

      var head = document.createElement('span');
      head.className = 'c-cmf-wname';
      head.textContent = shortSet(row.obs);
      if (row.id === state.cal) {
        var tag = document.createElement('em');
        tag.textContent = t('标定', 'Cal');
        head.appendChild(tag);
      }
      btn.appendChild(head);

      var meta = document.createElement('span');
      meta.className = 'c-cmf-wmeta';
      meta.textContent = 'Δu′v′ ' + row.duv.toFixed(4) + ' · ΔE ' + row.de00.toFixed(2);
      btn.appendChild(meta);

      btn.addEventListener('click', function () {
        state.obs = row.id;
        var obsSel = root.querySelector('[data-obs]');
        if (obsSel) obsSel.value = row.id;
        apply();
      });
      box.appendChild(btn);
    });
  }

  /* ------------------------------------ 二 · 单屏多 CMF 校准到 D65 (UCS 平面) */
  var CAM16_OPTS = { La: 64, Yb: 20, F: 1, c: 0.69, Nc: 1, Nc16: 1, D: 1 };
  var UCS_META = {
    lab: { name: 'CIELAB', ax: 'a*', ay: 'b*', dec: 2, minHalf: 3 },
    cam16ucs: { name: 'CAM16-UCS', ax: 'a′', ay: 'b′', dec: 2, minHalf: 3 },
    jzazbz: { name: 'Jzazbz', ax: 'az', ay: 'bz', dec: 4, minHalf: 0.004 },
    oklab: { name: 'Oklab', ax: 'a', ay: 'b', dec: 4, minHalf: 0.006 },
    ipt: { name: 'IPT', ax: 'P', ay: 'T', dec: 4, minHalf: 0.02 },
    sucs: { name: 'sUCS', ax: 'a', ay: 'b', dec: 2, minHalf: 3 },
    uv76: { name: 'CIE 1976 UCS', ax: 'Δu′', ay: 'Δv′', dec: 4, minHalf: 0.004 }
  };

  function ucsProject(xyz, xyzD65, xy, refXyz, refUv, space) {
    var CM = window.ColourModels;
    if (!CM) return [0, 0];
    if (space === 'lab') {
      var v1 = CM.lab(xyz, refXyz);
      return [v1[0], v1[2]];
    }
    if (space === 'cam16ucs') {
      var v2 = CM.cam16ucs([xyz[0] * 100, xyz[1] * 100, xyz[2] * 100],
        [refXyz[0] * 100, refXyz[1] * 100, refXyz[2] * 100], CAM16_OPTS);
      return [v2[0], v2[2]];
    }
    if (space === 'jzazbz') {
      var v3 = CM.jzazbz(xyzD65, 100);
      return [v3[0], v3[2]];
    }
    if (space === 'oklab') {
      var v4 = CM.oklab(xyzD65);
      return [v4[0], v4[2]];
    }
    if (space === 'ipt') {
      var v5 = CM.ipt(xyzD65);
      return [v5[0], v5[2]];
    }
    if (space === 'sucs') {
      var v6 = CM.sucs(xyzD65);
      return [v6[0], v6[2]];
    }
    var uv = CM.xyToUv(xy[0], xy[1]);
    return [uv[0] - refUv[0], uv[1] - refUv[1]];
  }

  function niceStep(raw) {
    if (!isFinite(raw) || raw <= 0) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(raw)));
    var f = raw / p;
    var m = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
    return m * p;
  }

  function drawMultiCal() {
    var svg = root.querySelector('.c-cmf-mcal-svg');
    var tblBox = root.querySelector('[data-mcal-table]');
    if (!svg || !tblBox) return;

    var disp = state.mcalDisp === 'custom' ? null : (D[state.mcalDisp] || DISPS[0]);
    var ch = state.mcalDisp === 'custom' ? customShapes() : [disp.r, disp.g, disp.b];
    var dispLabel = state.mcalDisp === 'custom'
      ? t('自定义高斯', 'Custom Gaussian')
      : (lang === 'en' ? disp.en : disp.zh);
    var refObs = SET[state.mcalRef] || SET['cie2015-2'] || SETS[0];
    var space = UCS_META[state.mcalUcs] ? state.mcalUcs : 'lab';
    var meta = UCS_META[space];

    var mc = M.evaluateMultiCal({
      channels: ch, d65Spd: D65SPD, sets: SETS, refObs: refObs, step: GRID.step
    });
    var CM = window.ColourModels;
    var refUv = CM ? CM.xyToUv(mc.ref.xy[0], mc.ref.xy[1]) : [0, 0];
    var refPt = ucsProject(mc.ref.xyz, mc.ref.xyzD65, mc.ref.xy, mc.ref.xyz, refUv, space);

    var pts = mc.items.map(function (it) {
      var p = ucsProject(it.xyz, it.xyzD65, it.xy, mc.ref.xyz, refUv, space);
      return { item: it, a: p[0], b: p[1], da: p[0] - refPt[0], db: p[1] - refPt[1] };
    });

    /* 正方形画布：58 + 376 + 26 = 460，28 + 376 + 56 = 460 */
    clear(svg);
    var W = 460, H = 460, L = 58, R = 26, T = 28, B = 56;
    var size = 376;
    var maxDist = 0;
    pts.forEach(function (p) {
      maxDist = Math.max(maxDist, Math.abs(p.da), Math.abs(p.db));
    });
    var targetSpan = Math.max(meta.minHalf, maxDist * 1.28);
    var step = niceStep(targetSpan / 2.6);
    var nRings = Math.max(2, Math.ceil(targetSpan / step));
    var half = nRings * step;

    function sx(a) { return L + (a - (refPt[0] - half)) / (2 * half) * size; }
    function sy(b) { return T + size - (b - (refPt[1] - half)) / (2 * half) * size; }
    var cx = sx(refPt[0]);
    var cy = sy(refPt[1]);
    var pxPerUnit = size / (2 * half);

    /* 柔和象限提示底色 */
    var qg = svgEl('g');
    var qHalf = size / 2;
    qg.appendChild(svgEl('rect', { x: cx, y: T, width: qHalf, height: qHalf, fill: '#d97706', 'fill-opacity': 0.025 }));
    qg.appendChild(svgEl('rect', { x: L, y: T, width: qHalf, height: qHalf, fill: '#2e8b57', 'fill-opacity': 0.025 }));
    qg.appendChild(svgEl('rect', { x: L, y: cy, width: qHalf, height: qHalf, fill: '#2b6cb0', 'fill-opacity': 0.025 }));
    qg.appendChild(svgEl('rect', { x: cx, y: cy, width: qHalf, height: qHalf, fill: '#d9534f', 'fill-opacity': 0.025 }));
    svg.appendChild(qg);

    /* 网格与刻度 */
    var gg = svgEl('g', { 'class': 'c-cmf-grid' });
    var ax = svgEl('g', { 'class': 'c-cmf-axis' });
    for (var k = -nRings; k <= nRings; k++) {
      var vx = refPt[0] + k * step;
      var vy = refPt[1] + k * step;
      var l1 = svgEl('line', { x1: sx(vx), y1: T, x2: sx(vx), y2: T + size });
      var l2 = svgEl('line', { x1: L, y1: sy(vy), x2: L + size, y2: sy(vy) });
      if (k === 0) {
        l1.setAttribute('class', 'c-cmf-zero');
        l2.setAttribute('class', 'c-cmf-zero');
      }
      gg.appendChild(l1);
      gg.appendChild(l2);
      if (k !== -nRings || nRings <= 3) {
        var tx = Math.abs(vx) < 1e-9 ? '0' : vx.toFixed(meta.dec);
        var ty = Math.abs(vy) < 1e-9 ? '0' : vy.toFixed(meta.dec);
        label(ax, sx(vx), T + size + 16, tx, 'middle');
        label(ax, L - 7, sy(vy) + 4, ty, 'end');
      }
    }
    svg.appendChild(gg);

    /* 等距参考环 */
    for (var rIdx = 1; rIdx <= nRings; rIdx++) {
      var rVal = rIdx * step;
      var rPx = rVal * pxPerUnit;
      if (rPx <= qHalf + 1) {
        svg.appendChild(svgEl('circle', {
          cx: cx, cy: cy, r: rPx.toFixed(1),
          fill: 'none', stroke: rIdx === 1 ? '#b4b4ae' : '#d6d6d0',
          'stroke-dasharray': '3 3', 'stroke-width': 1
        }));
        var rl = label(svg, cx + rPx * 0.707 + 3, cy - rPx * 0.707 - 3, rVal.toFixed(meta.dec), 'start');
        rl.setAttribute('class', 'c-cmf-tick');
      }
    }

    /* 四象限方向标签 */
    var dirG = svgEl('g', { 'class': 'c-cmf-mcal-dirs' });
    function dirLbl(x, y, txt, anchor, col) {
      var el = label(dirG, x, y, txt, anchor);
      el.setAttribute('fill', col);
    }
    dirLbl(L + size - 6, cy - 5, '+' + meta.ax + t(' · 红', ' · Red'), 'end', '#b54444');
    dirLbl(L + 6, cy - 5, '−' + meta.ax + t(' · 绿', ' · Green'), 'start', '#2d7a4c');
    dirLbl(cx + 6, T + 13, '+' + meta.ay + t(' · 黄', ' · Yellow'), 'start', '#996b14');
    dirLbl(cx + 6, T + size - 6, '−' + meta.ay + t(' · 蓝', ' · Blue'), 'start', '#2b6cb0');
    svg.appendChild(dirG);

    /* 坐标轴标题 */
    label(ax, L + size / 2, H - 12, meta.name + ' · ' + meta.ax, 'middle').setAttribute('class', 'c-cmf-axisname');
    label(ax, 15, T + size / 2, meta.name + ' · ' + meta.ay, 'middle')
      .setAttribute('transform', 'rotate(-90 15 ' + (T + size / 2) + ')');
    svg.appendChild(ax);

    /* D65 参考白十字靶心 */
    var tg = svgEl('g', { 'class': 'c-cmf-mcal-ref' });
    tg.appendChild(svgEl('line', { x1: cx - 8, y1: cy, x2: cx + 8, y2: cy, stroke: '#222', 'stroke-width': 1.4 }));
    tg.appendChild(svgEl('line', { x1: cx, y1: cy - 8, x2: cx, y2: cy + 8, stroke: '#222', 'stroke-width': 1.4 }));
    tg.appendChild(svgEl('circle', { cx: cx, cy: cy, r: 4.2, fill: '#fff', stroke: '#222', 'stroke-width': 1.4 }));
    svg.appendChild(tg);

    /* 散点与无重叠标签放置 */
    var dotCoords = pts.map(function (p) {
      return { p: p, x: sx(p.a), y: sy(p.b), col: COLORS[p.item.id] || '#555' };
    });
    var placedBoxes = [];
    var degAngles = [0, 35, -35, 70, -70, 110, -110, 145, -145, 180];
    var radii = [16, 26, 36];

    function overlaps(b1, b2) {
      return !(b1.x1 <= b2.x0 || b1.x0 >= b2.x1 || b1.y1 <= b2.y0 || b1.y0 >= b2.y1);
    }

    dotCoords.forEach(function (d) {
      var isRef = d.p.item.id === refObs.id;
      var txtStr = shortSet(d.p.item.set) + (isRef ? ' (D65)' : '');
      var wEst = txtStr.length * 6.0 + 6;
      var hEst = 13;
      var baseAng = Math.atan2(d.y - cy, d.x - cx);
      if (Math.hypot(d.x - cx, d.y - cy) < 2) baseAng = -Math.PI / 4;

      var best = null;
      for (var ri = 0; ri < radii.length && !best; ri++) {
        for (var ai = 0; ai < degAngles.length; ai++) {
          var ang = baseAng + degAngles[ai] * Math.PI / 180;
          var lx = d.x + Math.cos(ang) * radii[ri];
          var ly = d.y + Math.sin(ang) * radii[ri];
          var anchor = Math.cos(ang) >= 0.25 ? 'start' : Math.cos(ang) <= -0.25 ? 'end' : 'middle';
          var x0 = anchor === 'start' ? lx : anchor === 'end' ? lx - wEst : lx - wEst / 2;
          var box = { x0: x0, y0: ly - 10, x1: x0 + wEst, y1: ly - 10 + hEst, lx: lx, ly: ly, anchor: anchor };
          if (box.x0 < L + 3 || box.x1 > L + size - 3 || box.y0 < T + 3 || box.y1 > T + size - 3) continue;
          var hitDot = dotCoords.some(function (od) {
            return box.x0 < od.x + 7 && box.x1 > od.x - 7 && box.y0 < od.y + 7 && box.y1 > od.y - 7;
          });
          if (hitDot) continue;
          var hitBox = placedBoxes.some(function (pb) { return overlaps(box, pb); });
          if (!hitBox) { best = box; break; }
        }
      }
      if (!best) {
        var fallbackAnchor = d.x > cx ? 'start' : 'end';
        var fx = d.x + (fallbackAnchor === 'start' ? 9 : -9);
        var fy = Math.max(T + 14, Math.min(T + size - 6, d.y - 6));
        var fx0 = fallbackAnchor === 'start' ? fx : fx - wEst;
        best = { x0: fx0, y0: fy - 10, x1: fx0 + wEst, y1: fy - 10 + hEst, lx: fx, ly: fy, anchor: fallbackAnchor };
      }
      placedBoxes.push(best);

      if (Math.hypot(best.lx - d.x, best.ly - 4 - d.y) > 10) {
        svg.appendChild(svgEl('line', {
          x1: d.x.toFixed(1), y1: d.y.toFixed(1),
          x2: best.lx.toFixed(1), y2: (best.ly - 3).toFixed(1),
          stroke: d.col, 'stroke-opacity': 0.5, 'stroke-width': 1
        }));
      }
      var dot = svgEl('circle', {
        cx: d.x.toFixed(1), cy: d.y.toFixed(1), r: isRef ? 5.2 : 4.5,
        fill: d.col, stroke: '#fff', 'stroke-width': 1.3
      });
      var ttl = svgEl('title');
      ttl.textContent = shortSet(d.p.item.set) + ' · (' + d.p.a.toFixed(meta.dec) + ', ' + d.p.b.toFixed(meta.dec) + ') · ΔE₀₀ ' + d.p.item.de00.toFixed(2);
      dot.appendChild(ttl);
      svg.appendChild(dot);

      var lb = label(svg, best.lx.toFixed(1), best.ly.toFixed(1), txtStr, best.anchor);
      lb.setAttribute('class', 'c-cmf-mcal-lbl');
      lb.setAttribute('fill', d.col);
    });

    var cap = root.querySelector('[data-mcal-cap]');
    if (cap) {
      cap.textContent = t(
        dispLabel + ' · 评估观察者 ' + shortSet(refObs) + ' · 等亮度 Y = 1 · 十字靶心 = 真实 D65 (' + refPt[0].toFixed(meta.dec) + ', ' + refPt[1].toFixed(meta.dec) + ') · 环距 ' + step.toFixed(meta.dec),
        dispLabel + ' · Eval ' + shortSet(refObs) + ' · Iso-luminance Y = 1 · Crosshair = true D65 (' + refPt[0].toFixed(meta.dec) + ', ' + refPt[1].toFixed(meta.dec) + ') · ring step ' + step.toFixed(meta.dec)
      );
    }

    /* 右侧紧凑对照表（纯数值，大色块移至下方独立预览墙） */
    clear(tblBox);
    var table = document.createElement('table');
    table.className = 'c-cmf-mcal-table';
    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    [
      t('校准 CMF', 'Cal CMF'),
      '(' + meta.ax + ', ' + meta.ay + ')',
      'ΔE₀₀',
      'Δu′v′',
      t('RGB 驱动', 'RGB drive')
    ].forEach(function (h) {
      var th = document.createElement('th');
      th.textContent = h;
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    pts.forEach(function (p) {
      var it = p.item;
      var tr = document.createElement('tr');
      if (it.id === refObs.id) tr.className = 'is-ref-row';

      var tdName = document.createElement('td');
      var dot = document.createElement('span');
      dot.className = 'c-cmf-dot';
      dot.style.background = COLORS[it.id] || '#666';
      tdName.appendChild(dot);
      tdName.appendChild(document.createTextNode(' ' + shortSet(it.set)));
      tr.appendChild(tdName);

      var tdCoord = document.createElement('td');
      tdCoord.textContent = p.a.toFixed(meta.dec) + ', ' + p.b.toFixed(meta.dec);
      tr.appendChild(tdCoord);

      var tdDe = document.createElement('td');
      tdDe.textContent = it.de00.toFixed(2);
      if (it.de00 >= 3) tdDe.className = 'is-hi';
      else if (it.de00 >= 1.5) tdDe.className = 'is-mid';
      tr.appendChild(tdDe);

      var tdDuv = document.createElement('td');
      tdDuv.textContent = it.duv.toFixed(5);
      tr.appendChild(tdDuv);

      var tdW = document.createElement('td');
      tdW.textContent = it.w.map(function (v) { return v.toFixed(3); }).join(' / ') + (it.outOfGamut ? ' *' : '');
      tr.appendChild(tdW);

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    tblBox.appendChild(table);

    var oogAny = mc.items.some(function (it) { return it.outOfGamut; });
    if (oogAny) {
      var note = document.createElement('p');
      note.className = 'c-cmf-note';
      note.textContent = t('* 负驱动已限幅至 0（目标超出该 CMF 下显示器色域）', '* Negative drive clamped to 0 (target outside display gamut under that CMF)');
      tblBox.appendChild(note);
    }

    /* 下方独立大色块白点预览墙（最左 = 真实 D65，其余 = 各 CMF 校准结果，整排峰值归一防截断） */
    var wall = root.querySelector('[data-mcal-wall]');
    if (wall) {
      clear(wall);
      var refHex = mc.ref.srgb ? mc.ref.srgb.hex : M.srgbPreview(mc.ref.xyz, 0.95).hex;

      function makeWallTile(opts) {
        var tile = document.createElement('div');
        tile.className = 'c-cmf-mcal-tile' + (opts.extraClass ? ' ' + opts.extraClass : '');
        tile.title = opts.title;

        var swatch = document.createElement('div');
        swatch.className = 'c-cmf-mcal-swatch';
        swatch.style.background = opts.hex;
        tile.appendChild(swatch);

        var metaBox = document.createElement('div');
        metaBox.className = 'c-cmf-mcal-tmeta';
        var nm = document.createElement('div');
        nm.className = 'c-cmf-mcal-tname';
        if (opts.dotColor) {
          var dot = document.createElement('span');
          dot.className = 'c-cmf-dot';
          dot.style.background = opts.dotColor;
          nm.appendChild(dot);
        }
        nm.appendChild(document.createTextNode(opts.name));
        metaBox.appendChild(nm);

        var vals = document.createElement('div');
        vals.className = 'c-cmf-mcal-tvals';
        var leftSpan = document.createElement('span');
        leftSpan.textContent = opts.sub;
        if (opts.subClass) leftSpan.className = opts.subClass;
        var hexSpan = document.createElement('span');
        hexSpan.textContent = opts.hex.toUpperCase();
        vals.appendChild(leftSpan);
        vals.appendChild(hexSpan);
        metaBox.appendChild(vals);

        tile.appendChild(metaBox);
        return tile;
      }

      /* 最左：真实 D65 参考白 */
      wall.appendChild(makeWallTile({
        extraClass: 'is-d65',
        name: t('真实 D65', 'True D65'),
        sub: t('参考白', 'Ref'),
        hex: refHex,
        title: t('真实 CIE D65 参考白 · ', 'True CIE D65 reference · ') + refHex.toUpperCase()
      }));

      pts.forEach(function (p) {
        var it = p.item;
        var isRef = it.id === refObs.id;
        wall.appendChild(makeWallTile({
          extraClass: isRef ? 'is-ref' : '',
          dotColor: COLORS[it.id] || '#888',
          name: shortSet(it.set),
          sub: 'ΔE ' + it.de00.toFixed(2),
          subClass: it.de00 >= 3 ? 'is-hi' : it.de00 >= 1.5 ? 'is-mid' : '',
          hex: it.srgb.hex,
          title: shortSet(it.set) + ' · ' + it.srgb.hex.toUpperCase() + ' · ΔE₀₀ ' + it.de00.toFixed(2) + ' · Δu′v′ ' + it.duv.toFixed(5)
        }));
      });
    }
  }

  /* ------------------------------------------------------------- 数据来源 */
  function drawSources() {
    var box = root.querySelector('[data-sources]');
    clear(box);
    var items = [
      t('波长网格 380–780 nm、1 nm、401 点；积分按 1 nm 矩形和。',
        'Grid 380–780 nm at 1 nm, 401 points; integration is a 1 nm rectangular sum.'),
      t('显示光谱以实测数据为主（含 Sony BVM-HX3110、CINITY X LED 实测，以及 Stanford ISETCam / Zenodo 13970348 公开实测的 CRT、W-LED、RGB OLED、WOLED），辅以 QD-OLED 与 BT.2020 激光参考模型；各通道均按同一口径归一化，使等驱动 (1,1,1) 在 CIE 1931 2° 下给出 D65 白点。',
        'Display spectra are primarily measured (Sony BVM-HX3110, CINITY X LED, plus public measured CRT, W-LED, RGB OLED, and WOLED from Stanford ISETCam and Zenodo 13970348), alongside QD-OLED and BT.2020 laser reference models; all channels are normalised so equal drive (1,1,1) yields the D65 white point under CIE 1931 2°.'),
      t('CCT 与 Duv 按当前评估观察者自身的普朗克黑体轨迹（c₂ = 1.4388×10⁻² m·K，CIE 15:2018）用最近点法求取，仅在中性色附近有物理意义。',
        'CCT and Duv use the nearest-point method on the active evaluating observer’s own Planckian locus (c₂ = 1.4388×10⁻² m·K, CIE 15:2018); they only carry physical meaning near neutral colours.'),
      t('白点校准与 UCS / sRGB 口径：D65 目标在非 1931 标定观察者下采用真实 CIE D65 光谱积分白点；Jzazbz / Oklab / IPT / sUCS 等固定 D65 空间及 sRGB 预览均先经 Bradford CAT 将评估观察者的真实 D65 对齐至 CIE 1931 D65，单屏多 CMF 面板统一按等亮度 Y = 1 比较纯色度偏移。',
        'Calibration & UCS / sRGB convention: D65 targets under non-1931 calibration observers use the integrated CIE D65 illuminant spectrum; fixed-D65 spaces (Jzazbz, Oklab, IPT, sUCS) and sRGB previews adapt the evaluating observer’s D65 to CIE 1931 D65 via Bradford CAT; the single-display multi-CMF panel uses iso-luminance (Y = 1) throughout.'),
      t('理论边界：本站 6 套公开标准 CMF 反映不同视场（2° / 10°）与标准体系间的校准分歧，不等同于 Asano (2016) 意义下真实人群的个体离散分布；在非 1931 XYZ 上应用 Bradford CAT 与 CIEDE2000 属小色差工程近似；显示光谱按三通道线性加性建模（不含 WOLED/RGBW 动态混白），色域内 215 点散点覆盖 sRGB 色域。',
        'Scope & model boundaries: the six public standard CMFs represent cross-standard / field-size (2° vs 10°) divergence rather than a population individual-observer distribution (Asano 2016); Bradford CAT and CIEDE2000 on non-1931 XYZ are small-difference engineering approximations; display synthesis assumes 3-channel linear additivity (no RGBW dynamic white mixing), and the 215-point scatter samples the sRGB gamut.')
    ];
    DISPS.forEach(function (d) {
      if (d.kind === 'measured') {
        items.push(lang === 'en'
          ? d.en + ': ' + (d.source_en || d.source) + '.'
          : d.zh + '：' + d.source + '。');
      }
    });
    SETS.forEach(function (s) {
      if (s.apple) return;
      items.push(lang === 'en'
        ? s.en + ': ' + s.source + '. ' + s.note_en
        : s.zh + '：' + s.source + '。' + s.note);
    });
    if (APPLE) {
      items.push(lang === 'en' ? APPLE.meta.sourceNoteEn : APPLE.meta.sourceNote);
    }
    items.push(t('数据文件由 scripts/gen-cmf-data.py 生成（实测光谱的源文件在 scripts/data/captured/），数值由 tests/cmf-math.test.mjs 固化断言。',
      'Data files are produced by scripts/gen-cmf-data.py (the measured source CSVs live in scripts/data/captured/); numbers are pinned by tests/cmf-math.test.mjs.'));
    items.forEach(function (x) {
      var li = document.createElement('li');
      li.textContent = x;
      box.appendChild(li);
    });
  }

  /* --------------------------------------------------------------- 控件 */
  function fillSelect(sel, items, value, labelFn) {
    clear(sel);
    items.forEach(function (id) {
      var o = document.createElement('option');
      o.value = id;
      o.textContent = labelFn(id);
      if (id === value) o.selected = true;
      sel.appendChild(o);
    });
  }

  function buildControls() {
    var calSel = root.querySelector('[data-cal]');
    var obsSel = root.querySelector('[data-obs]');
    var diffBaseSel = root.querySelector('[data-diff-base]');
    var aSel = root.querySelector('[data-a]');
    var bSel = root.querySelector('[data-b]');
    var tSel = root.querySelector('[data-target]');
    var cmfBg = root.querySelector('[data-cmfbg]');
    var mcalDispSel = root.querySelector('[data-mcal-disp]');
    var mcalRefSel = root.querySelector('[data-mcal-ref]');
    var mcalUcsSel = root.querySelector('[data-mcal-ucs]');

    fillSelect(calSel, SET_IDS, state.cal, function (id) { return lang === 'en' ? SET[id].en : SET[id].zh; });
    fillSelect(obsSel, SET_IDS, state.obs, function (id) { return lang === 'en' ? SET[id].en : SET[id].zh; });
    if (diffBaseSel) fillSelect(diffBaseSel, SET_IDS, state.diffBase, function (id) { return lang === 'en' ? SET[id].en : SET[id].zh; });
    fillSelect(aSel, DISP_IDS, state.a, function (id) { return lang === 'en' ? D[id].en : D[id].zh; });
    fillSelect(bSel, DISP_IDS, state.b, function (id) { return lang === 'en' ? D[id].en : D[id].zh; });
    fillSelect(tSel, TARGET_IDS, state.target, function (id) { return lang === 'en' ? TARGET[id].en : TARGET[id].zh; });
    cmfBg.checked = !!state.cmfbg;
    if (mcalDispSel) {
      fillSelect(mcalDispSel, MCAL_DISP_IDS, state.mcalDisp, function (id) {
        if (id === 'custom') return t('自定义高斯（上方滑块）', 'Custom Gaussian (sliders above)');
        return lang === 'en' ? D[id].en : D[id].zh;
      });
    }
    if (mcalRefSel) fillSelect(mcalRefSel, SET_IDS, state.mcalRef, function (id) { return lang === 'en' ? SET[id].en : SET[id].zh; });
    if (mcalUcsSel) mcalUcsSel.value = state.mcalUcs;

    calSel.addEventListener('change', function () { state.cal = calSel.value; apply(); });
    obsSel.addEventListener('change', function () { state.obs = obsSel.value; apply(); });
    if (diffBaseSel) diffBaseSel.addEventListener('change', function () { state.diffBase = diffBaseSel.value; apply(); });
    aSel.addEventListener('change', function () { state.a = aSel.value; apply(); });
    bSel.addEventListener('change', function () { state.b = bSel.value; apply(); });
    tSel.addEventListener('change', function () { state.target = tSel.value; apply(); });
    cmfBg.addEventListener('change', function () { state.cmfbg = cmfBg.checked; apply(); });
    if (mcalDispSel) mcalDispSel.addEventListener('change', function () { state.mcalDisp = mcalDispSel.value; apply(); });
    if (mcalRefSel) mcalRefSel.addEventListener('change', function () { state.mcalRef = mcalRefSel.value; apply(); });
    if (mcalUcsSel) mcalUcsSel.addEventListener('change', function () { state.mcalUcs = mcalUcsSel.value; apply(); });

    Array.prototype.forEach.call(root.querySelectorAll('[data-tab-nav] button[data-tab]'), function (btn) {
      btn.addEventListener('click', function () {
        state.tab = btn.getAttribute('data-tab');
        syncSeg();
        apply();
      });
    });

    /* 曲线多选（最多 4 条） */
    var picks = root.querySelector('[data-picks]');
    clear(picks);
    SETS.forEach(function (s) {
      var lab = document.createElement('label');
      lab.className = 'c-cmf-pick';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = s.id;
      cb.checked = state.curves.indexOf(s.id) >= 0;
      cb.addEventListener('change', function () {
        var next = state.curves.filter(function (x) { return x !== s.id; });
        if (cb.checked) next.push(s.id);
        if (!next.length) { cb.checked = false; return; }
        while (next.length > 4) next.shift();
        state.curves = next;
        syncPicks();
        apply();
      });
      var dot = document.createElement('span');
      dot.className = 'c-cmf-dot';
      dot.style.background = COLORS[s.id];
      lab.appendChild(cb);
      lab.appendChild(dot);
      lab.appendChild(document.createTextNode(lang === 'en' ? s.en : s.zh));
      picks.appendChild(lab);
    });

    /* 模式 / 布局 / 轨迹坐标 */
    Array.prototype.forEach.call(root.querySelectorAll('[data-mode] button'), function (btn) {
      btn.addEventListener('click', function () {
        state.mode = btn.getAttribute('data-mode');
        syncSeg();
        apply();
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-layout-mode] button'), function (btn) {
      btn.addEventListener('click', function () {
        state.layout = btn.getAttribute('data-layout');
        syncSeg();
        apply();
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-scale-mode] button'), function (btn) {
      btn.addEventListener('click', function () {
        state.scale = btn.getAttribute('data-scale');
        syncSeg();
        apply();
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-adapt-mode] button'), function (btn) {
      btn.addEventListener('click', function () {
        state.adapt = btn.getAttribute('data-adapt');
        syncSeg();
        apply();
      });
    });

    /* 自定义高斯 */
    var sliders = root.querySelector('[data-sliders]');
    clear(sliders);
    var enableRow = document.createElement('label');
    enableRow.className = 'c-cmf-check c-cmf-enable';
    var enable = document.createElement('input');
    enable.type = 'checkbox';
    enable.checked = !!state.custom;
    enable.addEventListener('change', function () { state.custom = enable.checked; apply(); });
    enableRow.appendChild(enable);
    enableRow.appendChild(document.createTextNode(t('使用自定义光谱作为显示 B', 'Use the custom spectrum as display B')));
    sliders.appendChild(enableRow);

    var GROUPS = [
      ['r', t('红通道', 'Red'), 'cr', 'fr'],
      ['g', t('绿通道', 'Green'), 'cg', 'fg'],
      ['b', t('蓝通道', 'Blue'), 'cb', 'fb']
    ];
    GROUPS.forEach(function (g) {
      var row = document.createElement('div');
      row.className = 'c-cmf-slider-row';
      var name = document.createElement('span');
      name.className = 'c-cmf-slider-name';
      name.textContent = g[1];
      row.appendChild(name);
      [[g[2], t('中心 λ₀', 'Centre λ₀'), 380, 780, 'nm'], [g[3], t('半高宽 FWHM', 'FWHM'), 2, 140, 'nm']].forEach(function (spec) {
        var lab = document.createElement('label');
        lab.className = 'c-cmf-slider';
        var span = document.createElement('span');
        span.textContent = spec[1];
        var input = document.createElement('input');
        input.type = 'range';
        input.min = spec[2];
        input.max = spec[3];
        input.step = spec[0].charAt(0) === 'c' ? 1 : 1;
        input.value = state[spec[0]];
        var out = document.createElement('output');
        out.textContent = Math.round(state[spec[0]]) + ' ' + spec[4];
        input.addEventListener('input', function () {
          state[spec[0]] = Number(input.value);
          out.textContent = Math.round(Number(input.value)) + ' ' + spec[4];
          if (!state.custom) { state.custom = true; enable.checked = true; }
          apply();
        });
        lab.appendChild(span);
        lab.appendChild(input);
        lab.appendChild(out);
        row.appendChild(lab);
      });
      sliders.appendChild(row);
    });
  }

  function syncPicks() {
    var chosen = state.curves.map(function (id) { return SET[id]; }).filter(Boolean);
    var dMap = dashMap(chosen);
    Array.prototype.forEach.call(root.querySelectorAll('[data-picks] .c-cmf-pick'), function (lab) {
      var cb = lab.querySelector('input');
      var id = cb.value;
      var on = state.curves.indexOf(id) >= 0;
      cb.checked = on;
      var oldLine = lab.querySelector('.c-cmf-dash');
      if (oldLine) lab.removeChild(oldLine);
      if (state.layout !== 'split' && on) {
        var dashSvg = svgEl('svg', { 'class': 'c-cmf-dash', viewBox: '0 0 24 10', width: '24', height: '10', 'aria-hidden': 'true' });
        var attrs = { x1: 1, y1: 5, x2: 23, y2: 5, stroke: '#444', 'stroke-width': dMap[id] === '' ? 2.2 : 1.6 };
        if (dMap[id]) attrs['stroke-dasharray'] = dMap[id];
        dashSvg.appendChild(svgEl('line', attrs));
        lab.appendChild(dashSvg);
      }
    });
  }
  function syncSeg() {
    Array.prototype.forEach.call(root.querySelectorAll('[data-tab-nav] button[data-tab]'), function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-tab') === state.tab);
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-pane]'), function (p) {
      p.hidden = p.getAttribute('data-pane') !== state.tab;
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-mode] button'), function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-mode') === state.mode);
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-layout-mode] button'), function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-layout') === state.layout);
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-scale-mode] button'), function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-scale') === state.scale);
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-adapt-mode] button'), function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-adapt') === state.adapt);
    });
  }

  /* ------------------------------------------------------------ 主循环 */
  function apply() {
    syncSeg();
    syncPicks();
    var res = read();
    var bSel = root.querySelector('[data-b]');
    if (bSel) bSel.disabled = !!state.custom;
    drawCurves();
    drawSpd(res);
    drawZoom(res);
    drawWhiteStrip(res);
    drawPanel(res);
    drawField(res);
    drawMultiCal();
    drawMatrix(res);
    persist();
  }

  /* 悬停读数 */
  (function bindHover() {
    var svg = root.querySelector('.c-cmf-curves');
    svg.addEventListener('mousemove', function (ev) {
      var rect = svg.getBoundingClientRect();
      var x = (ev.clientX - rect.left) / rect.width * 760;
      var L = 48, R = 16;
      if (x < L || x > 760 - R) { if (hoverLam !== null) { hoverLam = null; drawCurves(); } return; }
      var lam = GRID.start + (x - L) / (760 - L - R) * (GRID.end - GRID.start);
      hoverLam = Math.round(lam);
      drawCurves();
    });
    svg.addEventListener('mouseleave', function () {
      hoverLam = null;
      drawCurves();
    });
  })();

  window.addEventListener('popstate', function () {
    if (!TS) return;
    state = TS.parse(SCHEMA, window.location.search);
    buildControls();
    apply();
  });

  buildControls();
  syncSeg();
  drawSources();
  apply();
})();
