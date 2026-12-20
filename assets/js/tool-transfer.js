/* 传递函数比对：编码曲线（场景参考）与显示 EOTF 分开比较 */
(function () {
  var root = document.querySelector('[data-tf]');
  if (!root) return;
  var raw = document.getElementById('transfer-data');
  if (!raw) return;

  var data = JSON.parse(raw.textContent);
  var lang = data.lang || 'zh';
  var spaces = data.spaces.filter(function (s) { return s.curve && s.curve.length; });

  /* HLG 的 OETF / OOTF 与表 5 Reference EOTF 栏的黑位偏移统一取自 hlg-ootf.js；
     模板保证它在这个脚本之前加载 */
  var OOTF = window.HlgOotf;
  if (!OOTF) console.error('[transfer] 缺少 hlg-ootf.js，HLG 曲线无法绘制');

  var DisplayLevels = window.DisplayLevels;
  var COLORS = ['#1f77b4', '#d62728', '#2ca02c', '#9467bd', '#ff7f0e', '#17becf', '#8c564b', '#e377c2'];

  /* ---- 显示端 EOTF ---- */
  var PQ_M1 = 2610 / 16384, PQ_M2 = 2523 / 4096 * 128;
  var PQ_C1 = 3424 / 4096, PQ_C2 = 2413 / 4096 * 32, PQ_C3 = 2392 / 4096 * 32;
  function pqEotf(v) {
    var p = Math.pow(Math.max(v, 0), 1 / PQ_M2);
    var num = Math.max(p - PQ_C1, 0);
    var den = PQ_C2 - PQ_C3 * p;
    if (den <= 0) return 10000;
    return 10000 * Math.pow(num / den, 1 / PQ_M1);
  }
  /* 中性轴 EOTF：γ 随峰值白变化（BT.2100 表 5 注 5f），L_B > 0 时先做表 5 Reference EOTF 栏的 β 偏移 */
  function hlgEotf(v, lw, lb) {
    return OOTF.eotf(v, lw, lb);
  }
  function srgbEotf(v, lw) {
    var r = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    return lw * r;
  }
  function power(v, lw, g) { return lw * Math.pow(Math.max(v, 0), g); }
  function pqAt(v) { return pqEotf(v); }
  function pqEncode(L) {
    var Y = Math.max(L, 0) / 10000;
    var m1 = PQ_M1, m2 = PQ_M2;
    var p = Math.pow(Y, m1);
    var num = PQ_C1 + PQ_C2 * p;
    var den = 1 + PQ_C3 * p;
    return Math.pow(num / den, m2);
  }

  var TFS = [
    { id: 'srgb', zh: 'sRGB 分段', en: 'sRGB piecewise', need: { lw: true }, fn: function (v, p) { return srgbEotf(v, p.lw); } },
    { id: 'bt1886', zh: 'BT.1886（γ 2.4）', en: 'BT.1886 (γ 2.4)', need: { lw: true, lb: true }, fn: function (v, p) { return DisplayLevels.bt1886(v, p.lw, p.lb); } },
    { id: 'g18', zh: '纯幂函数 γ 1.8', en: 'Pure power γ 1.8', need: { lw: true }, fn: function (v, p) { return power(v, p.lw, 1.8); } },
    { id: 'g1961', zh: '纯幂函数 γ 1.961', en: 'Pure power γ 1.961', need: { lw: true }, fn: function (v, p) { return power(v, p.lw, 1.961); } },
    { id: 'g563', zh: '纯幂函数 γ 563/256', en: 'Pure power γ 563/256', need: { lw: true }, fn: function (v, p) { return power(v, p.lw, 563 / 256); } },
    { id: 'g22', zh: '纯幂函数 γ 2.2', en: 'Pure power γ 2.2', need: { lw: true }, fn: function (v, p) { return power(v, p.lw, 2.2); } },
    { id: 'g2222', zh: '纯幂函数 γ 2.2222 (1/0.45)', en: 'Pure power γ 2.2222 (1/0.45)', need: { lw: true }, fn: function (v, p) { return power(v, p.lw, 20 / 9); } },
    { id: 'g235', zh: '纯幂函数 γ 2.35 (EBU)', en: 'Pure power γ 2.35 (EBU)', need: { lw: true }, fn: function (v, p) { return power(v, p.lw, 2.35); } },
    { id: 'g24', zh: '纯幂函数 γ 2.4', en: 'Pure power γ 2.4', need: { lw: true }, fn: function (v, p) { return power(v, p.lw, 2.4); } },
    { id: 'g26', zh: '纯幂函数 γ 2.6', en: 'Pure power γ 2.6', need: { lw: true }, fn: function (v, p) { return power(v, p.lw, 2.6); } },
    { id: 'g28', zh: '纯幂函数 γ 2.8', en: 'Pure power γ 2.8', need: { lw: true }, fn: function (v, p) { return power(v, p.lw, 2.8); } },
    { id: 'pq', zh: 'ST 2084（PQ，绝对亮度）', en: 'ST 2084 (PQ, absolute)', need: {}, fn: function (v) { return pqAt(v); } },
    { id: 'hlg', zh: 'HLG（BT.2100 EOTF）', en: 'HLG (BT.2100 EOTF)', need: { lw: true, lb: true }, fn: function (v, p) { return hlgEotf(v, p.lw, p.lb); } },
    { id: 'cinity', zh: 'CINITY Log', en: 'CINITY Log', need: { lw: true }, fn: function (v, p) { return cinityEotf(v, p.lw); } }
  ];
  var cinityCurve = data.cinityCurve || null;
  function cinityEotf(v, lw) {
    if (!cinityCurve || cinityCurve.length < 2) return lw * v;
    var pts = cinityCurve, i, sMax = pts[pts.length - 1].x;
    for (i = 0; i < pts.length; i++) { if (pts[i].y >= 0.999) { sMax = pts[i].x; break; } }
    var stops;
    if (v <= pts[0].y) {
      var slope = (pts[1].x - pts[0].x) / (pts[1].y - pts[0].y);
      stops = pts[0].x + (v - pts[0].y) * slope;
    } else {
      stops = pts[pts.length - 1].x;
      for (i = 1; i < pts.length; i++) {
        if (pts[i].y >= v) {
          var a = pts[i - 1], b = pts[i];
          var t = b.y > a.y ? (v - a.y) / (b.y - a.y) : 0;
          stops = a.x + t * (b.x - a.x);
          break;
        }
      }
    }
    return lw * Math.pow(2, stops - sMax);
  }

  /* 参考显示态：HLG 用 BT.2100 的 1000 cd/m² 参考屏（γ = 1.2），
     其余曲线按 100 cd/m² 的 SDR 白。1000 与 hlg-ootf.js 的 REF_PEAK 同值。 */
  var tfParams = {};
  var defaults = {};
  TFS.forEach(function (t) { defaults[t.id] = { lw: t.id === 'hlg' ? OOTF.REF_PEAK : 100, lb: 0 }; });

  var mode = 'encode';
  var DEF_SPACES = ['acescct', 'arri-logc4', 'arri-logc3', 'slog3'].filter(function (s) {
    return spaces.some(function (x) { return x.slug === s; });
  });
  if (!DEF_SPACES.length && spaces.length) DEF_SPACES = [spaces[0].slug];
  var DEF_TFS = ['srgb', 'bt1886', 'hlg'];
  var selSpaces = DEF_SPACES.slice();
  var selTfs = DEF_TFS.slice();

  var svg = root.querySelector('.c-tf-svg');
  var legend = root.querySelector('.c-tf-legend');
  var picks = root.querySelector('.c-tf-picks');
  var toggle = root.querySelector('.c-tf-toggle');
  var yMaxIn = root.querySelector('.c-tf-ymax');
  var yAxisSel = root.querySelector('.c-tf-yaxis');
  var params = root.querySelector('.c-tf-params');
  var yMaxUnit = root.querySelector('.c-tf-ymax-unit');
  var yMaxStatus = root.querySelector('.c-tf-ymax-status');
  var english = lang === 'en';
  var yBounds = {
    abs: { min: 0, unit: 'cd/m²' },
    log: { min: 0.02, unit: 'cd/m²' },
    rel: { min: 0, unit: english ? 'ratio' : '比例' },
    stops: { min: -1000, max: 1000, unit: 'stops' },
    pq: { min: 0, max: 1023, unit: english ? 'code value' : '码值' }
  };
  var yTops = {};
  var restoredErrors = {};
  var modeBtns = root.querySelectorAll('.c-tf-modes button');

  var QS = window.ToolState ? {
    mode: { type: 'string', values: ['encode', 'display'], default: 'encode' },
    curves: { type: 'list', values: spaces.map(function (s) { return s.slug; }), default: DEF_SPACES, max: 8, allowEmpty: true },
    tfs: { type: 'list', values: TFS.map(function (t) { return t.id; }), default: DEF_TFS, max: 8, allowEmpty: true },
    y: { type: 'string', values: ['abs', 'log', 'rel', 'stops', 'pq'], default: 'abs' },
    ymax: { type: 'number', default: 0, min: 0 }
  } : null;
  if (QS) {
    Object.keys(yBounds).forEach(function (axis) {
      QS['top.' + axis] = { type: 'number', default: null };
    });
    TFS.forEach(function (t) {
      Object.keys(t.need).forEach(function (key) {
        QS[t.id + '.' + key] = { type: 'number', default: defaults[t.id][key] };
      });
    });
  }

  function validateParams(t, q) {
    if (!(q.lw >= 1 && q.lw <= 10000)) {
      return { key: 'lw', range: english ? 'Peak white must be 1–10,000 cd/m².' : '峰值白须在 1–10,000 cd/m² 之间。' };
    }
    if (!t.need.lb || DisplayLevels.validLevels(t.id, q.lw, q.lb)) return null;
    if (t.id === 'hlg') {
      var max = OOTF.lbMaxForDisplay(q.lw);
      return { key: 'lb', range: english
        ? 'HLG black level must be 0–' + max + ' cd/m² (tool limit β ≤ 0.5).'
        : 'HLG 黑位须在 0–' + max + ' cd/m² 之间（工具限制 β ≤ 0.5）。' };
    }
    return { key: 'lb', range: english
      ? 'Black level must be at least 0 and below ' + q.lw + ' cd/m².'
      : '黑位须大于等于 0 且低于 ' + q.lw + ' cd/m²。' };
  }

  function peakOf(t) { return t.need.lw ? tfParams[t.id].lw : 10000; }
  function largestPeak(chosen) {
    return chosen.reduce(function (peak, t) { return Math.max(peak, peakOf(t)); }, 100);
  }
  function selectedTfs() {
    return TFS.filter(function (t) { return selTfs.indexOf(t.id) >= 0; });
  }
  function validTop(axis, value) {
    var bounds = yBounds[axis];
    if (!Number.isFinite(value) || value < bounds.min || value > (bounds.max ?? Infinity)) return false;
    return bounds.min !== 0 || value > 0;
  }

  function resetFromUrl() {
    var q = QS ? window.ToolState.parse(QS, window.location.search) : {};
    mode = q.mode || 'encode';
    selSpaces = q.curves || DEF_SPACES.slice();
    selTfs = q.tfs || DEF_TFS.slice();
    restoredErrors = {};
    TFS.forEach(function (t) {
      var candidate = { lw: q[t.id + '.lw'] ?? defaults[t.id].lw, lb: q[t.id + '.lb'] ?? defaults[t.id].lb };
      var error = validateParams(t, candidate);
      tfParams[t.id] = error ? { ...defaults[t.id] } : candidate;
      if (error) restoredErrors[t.id] = error.range;
    });
    var axis = q.y || 'abs';
    yAxisSel.value = axis;
    yTops = {};
    Object.keys(yBounds).forEach(function (key) {
      var top = q['top.' + key];
      if (validTop(key, top)) yTops[key] = top;
    });
    /* 旧链接的 ymax 用 cd/m²。恢复当时所选轴的实际显示范围。 */
    if (!(axis in yTops) && q.ymax > 0) {
      var peak = largestPeak(selectedTfs());
      var legacy = axis === 'rel' ? q.ymax / peak : axis === 'stops' ? Math.log2(q.ymax / peak) : q.ymax;
      if (axis === 'log') legacy = Math.max(legacy, 0.02);
      if (axis === 'pq') legacy = Math.min(1023, 1023 * pqEncode(legacy));
      if (validTop(axis, legacy)) yTops[axis] = legacy;
    }
    Array.prototype.forEach.call(modeBtns, function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-mode') === mode);
    });
    syncYMax();
    buildPicks();
    buildParamPanel();
    draw();
  }

  var W = 720, H = 420, M = { l: 60, r: 16, t: 14, b: 44 };

  function el(name, attrs) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }
  function syncYMax() {
    var axis = yAxisSel.value, bounds = yBounds[axis];
    yMaxIn.min = bounds.min;
    if (bounds.max === undefined) yMaxIn.removeAttribute('max');
    else yMaxIn.max = bounds.max;
    yMaxIn.value = yTops[axis] ?? '';
    yMaxUnit.textContent = bounds.unit;
    yMaxIn.removeAttribute('aria-invalid');
    yMaxStatus.textContent = '';
  }

  function persist() {
    if (!QS) return;
    var state = { mode: mode, curves: selSpaces, tfs: selTfs, y: yAxisSel.value };
    Object.keys(yTops).forEach(function (axis) { state['top.' + axis] = yTops[axis]; });
    TFS.forEach(function (t) {
      Object.keys(t.need).forEach(function (key) {
        state[t.id + '.' + key] = tfParams[t.id][key];
      });
    });
    window.ToolState.write(QS, state);
  }

  function buildPicks() {
    picks.innerHTML = '';
    if (mode === 'encode') {
      var groups = {};
      spaces.forEach(function (s) { (groups[s.group || ''] = groups[s.group || ''] || []).push(s); });
      var names = { camera: lang === 'en' ? 'Cameras' : '相机', film: lang === 'en' ? 'Film' : '胶片', aces: 'ACES', working: lang === 'en' ? 'Working' : '工作空间', '': '' };
      Object.keys(groups).forEach(function (g) {
        var head = document.createElement('p');
        head.className = 'c-tf-group';
        head.textContent = names[g] != null ? names[g] : g;
        picks.appendChild(head);
        groups[g].forEach(function (s) {
          var label = document.createElement('label');
          label.className = 'c-tf-pick';
          var cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.value = s.slug;
          cb.checked = selSpaces.indexOf(s.slug) >= 0;
          cb.addEventListener('change', function () {
            if (cb.checked) selSpaces.push(s.slug);
            else selSpaces = selSpaces.filter(function (x) { return x !== s.slug; });
            if (selSpaces.length > 8) { selSpaces = selSpaces.slice(selSpaces.length - 8); sync(); }
            draw();
            persist();
          });
          label.appendChild(cb);
          label.appendChild(document.createTextNode(' ' + s.title));
          picks.appendChild(label);
        });
      });
    } else {
      TFS.forEach(function (t) {
        var label = document.createElement('label');
        label.className = 'c-tf-pick';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = t.id;
        cb.checked = selTfs.indexOf(t.id) >= 0;
        cb.addEventListener('change', function () {
          if (cb.checked) selTfs.push(t.id);
          else selTfs = selTfs.filter(function (x) { return x !== t.id; });
          if (selTfs.length > 8) { selTfs = selTfs.slice(selTfs.length - 8); sync(); }
          buildParamPanel(); draw();
          persist();
        });
        label.appendChild(cb);
        label.appendChild(document.createTextNode(' ' + (lang === 'en' ? t.en : t.zh)));
        picks.appendChild(label);
      });
    }
  }

  function sync() {
    var boxes = picks.querySelectorAll('input');
    for (var i = 0; i < boxes.length; i++) {
      boxes[i].checked = (mode === 'encode' ? selSpaces : selTfs).indexOf(boxes[i].value) >= 0;
    }
  }

  function frame() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var plotW = W - M.l - M.r, plotH = H - M.t - M.b;
    /* 曲线统一裁剪到绘图框：超出上下界的采样不再压到坐标轴与标签上。
       plot 组由调用方在坐标架之后追加，保证曲线盖在网格之上、轴文字之下。 */
    var defs = el('defs', {});
    var clip = el('clipPath', { id: 'c-tf-plot-clip' });
    clip.appendChild(el('rect', { x: M.l, y: M.t, width: plotW, height: plotH }));
    defs.appendChild(clip);
    svg.appendChild(defs);
    var plot = el('g', { 'class': 'c-tf-curves', 'clip-path': 'url(#c-tf-plot-clip)' });
    return { plotW: plotW, plotH: plotH, plot: plot };
  }

  /* 空选也留下一致的图例状态，避免画布空白却残留旧图例 */
  function legendEmpty() {
    legend.innerHTML = '';
    var li = document.createElement('li');
    li.className = 'c-tf-empty';
    li.textContent = lang === 'en' ? 'No curves selected' : '未选择曲线';
    legend.appendChild(li);
  }

  function axes(sx, sy, x0, x1, y0, y1, xSteps, ySteps, xlabel, ylabel) {
    var g = el('g', { 'class': 'c-tf-grid' });
    var plotH = H - M.t - M.b, plotW = W - M.l - M.r;
    xSteps.forEach(function (v) { g.appendChild(el('line', { x1: sx(v), y1: M.t, x2: sx(v), y2: M.t + plotH })); });
    ySteps.forEach(function (v) { g.appendChild(el('line', { x1: M.l, y1: sy(v), x2: M.l + plotW, y2: sy(v) })); });
    svg.appendChild(g);

    g = el('g', { 'class': 'c-tf-axis' });
    xSteps.forEach(function (v) {
      var t = el('text', { x: sx(v), y: M.t + plotH + 20, 'text-anchor': 'middle' });
      t.textContent = String(v);
      g.appendChild(t);
    });
    ySteps.forEach(function (v) {
      var t = el('text', { x: M.l - 8, y: sy(v) + 4, 'text-anchor': 'end' });
      t.textContent = String(Number(v.toPrecision(3)));
      g.appendChild(t);
    });
    var xl = el('text', { x: M.l + plotW / 2, y: H - 6, 'text-anchor': 'middle' });
    xl.textContent = xlabel;
    g.appendChild(xl);
    var yl = el('text', { x: 14, y: M.t + plotH / 2, 'text-anchor': 'middle', transform: 'rotate(-90 14 ' + (M.t + plotH / 2) + ')' });
    yl.textContent = ylabel;
    g.appendChild(yl);
    svg.appendChild(g);
  }

  function drawEncode() {
    var f = frame();
    var chosen = spaces.filter(function (s) { return selSpaces.indexOf(s.slug) >= 0; });
    var X0 = -8, X1 = 12, yMax = 1;   /* OETF 纵轴恒为码值 0–1，不受亮度上限影响 */
    function sx(v) { return M.l + (v - X0) / (X1 - X0) * f.plotW; }
    function sy(v) { return M.t + (yMax - v) / yMax * f.plotH; }
    var xs = [], ys = [];
    for (var x = X0; x <= X1; x += 4) xs.push(x);
    var yStep = yMax <= 1 ? 0.2 : (yMax <= 1.5 ? 0.25 : 0.5);
    for (var y = 0; y <= yMax + 1e-9; y += yStep) ys.push(Math.round(y * 1000) / 1000);
    axes(sx, sy, X0, X1, 0, yMax, xs, ys,
      lang === 'en' ? 'Stops relative to 18% grey' : '相对 18% 灰的档位（stops）',
      lang === 'en' ? 'Code value (0–1)' : '码值（0–1）');
    svg.appendChild(f.plot);

    if (!chosen.length) { legendEmpty(); return; }
    chosen.forEach(function (s, i) {
      var color = COLORS[i % COLORS.length], d = '';
      for (var k = 0; k < s.curve.length; k++) {
        var p = s.curve[k];
        d += (d ? 'L' : 'M') + sx(p.x).toFixed(1) + ',' + sy(p.y).toFixed(1);
      }
      f.plot.appendChild(el('path', { d: d, fill: 'none', stroke: color, 'stroke-width': 1.6 }));
    });
    legend.innerHTML = '';
    chosen.forEach(function (s, i) {
      var li = document.createElement('li');
      var sw = document.createElement('span');
      sw.className = 'c-tf-swatch';
      sw.style.background = COLORS[i % COLORS.length];
      li.appendChild(sw);
      li.appendChild(document.createTextNode(s.title));
      legend.appendChild(li);
    });
  }

  function tfLabel(t) {
    var name = english ? t.en : t.zh;
    var q = tfParams[t.id];
    if (!t.need.lw) return name;
    var label = name + ' · Lw ' + q.lw + ' cd/m²';
    if (t.need.lb) label += ' · Lb ' + q.lb + ' cd/m²';
    if (t.id === 'hlg') label += ' · γ ' + OOTF.gamma(q.lw).toFixed(2);
    return label;
  }

  function ticks(lo, hi) {
    var span = hi - lo;
    var magnitude = Math.pow(10, Math.floor(Math.log10(span / 6)));
    if (!magnitude) return [lo, hi];
    var ratio = span / 6 / magnitude;
    var step = (ratio <= 1 ? 1 : ratio <= 2 ? 2 : ratio <= 5 ? 5 : 10) * magnitude;
    var first = Math.ceil(lo / step) * step;
    var values = [];
    for (var i = 0; i <= 8; i++) {
      var value = first + i * step;
      if (value > hi) break;
      values.push(value);
    }
    return values.length > 1 ? values : [lo, hi];
  }

  function drawDisplay() {
    var f = frame();
    var chosen = selectedTfs();
    var mode = yAxisSel.value, top = yTops[mode];
    function mapL(t, L) {
      if (mode === 'log') return Math.log10(Math.max(L, 1e-4));
      if (mode === 'rel') return L / peakOf(t);
      if (mode === 'stops') return L > 0 ? Math.log2(L / peakOf(t)) : lo - 12;
      if (mode === 'pq') return 1023 * pqEncode(L);
      return L;
    }

    var lRef = largestPeak(chosen);
    var lo = 0, hi = 1;
    if (mode === 'abs') {
      hi = top ?? lRef;
    } else if (mode === 'log') {
      hi = Math.log10(top ?? Math.max(1000, lRef)); lo = Math.log10(0.01);
    } else if (mode === 'rel') {
      hi = top ?? 1;
    } else if (mode === 'stops') {
      hi = top ?? 0; lo = hi - 12;
    } else if (mode === 'pq') {
      hi = top ?? 1023;
    }
    function sx(v) { return M.l + v * f.plotW; }
    function sy(v) {
      var relative = (hi - v) / (hi - lo);
      /* Keep coordinates finite even when a curve is far outside the clipping window. */
      return M.t + Math.max(-1e6, Math.min(1e6, relative)) * f.plotH;
    }

    var xs = [], ys = ticks(lo, hi);
    for (var i = 0; i <= 10; i++) xs.push(i / 10);

    var ylabel = {
      abs: lang === 'en' ? 'Luminance (cd/m²)' : '亮度（cd/m²）',
      log: lang === 'en' ? 'log₁₀ luminance' : 'log₁₀ 亮度',
      rel: lang === 'en' ? 'Relative to own peak' : '相对各自峰值',
      stops: lang === 'en' ? 'Stops relative to own peak' : '相对各自峰值的档位',
      pq: lang === 'en' ? 'PQ code (0–1023)' : 'PQ 码值（0–1023）'
    }[mode];
    axes(sx, sy, 0, 1, lo, hi, xs, ys,
      lang === 'en' ? 'Normalised code value' : '归一化码值', ylabel);
    svg.appendChild(f.plot);

    if (!chosen.length) { legendEmpty(); return; }
    chosen.forEach(function (t, n) {
      var color = COLORS[n % COLORS.length], d = '';
      for (var k = 0; k <= 200; k++) {
        var v = k / 200, L = mapL(t, t.fn(v, tfParams[t.id]));
        d += (d ? 'L' : 'M') + sx(v).toFixed(1) + ',' + sy(L).toFixed(1);
      }
      f.plot.appendChild(el('path', { d: d, fill: 'none', stroke: color, 'stroke-width': 1.6 }));
    });

    legend.innerHTML = '';
    chosen.forEach(function (t, n) {
      var li = document.createElement('li');
      var sw = document.createElement('span');
      sw.className = 'c-tf-swatch';
      sw.style.background = COLORS[n % COLORS.length];
      li.appendChild(sw);
      li.appendChild(document.createTextNode(tfLabel(t)));
      legend.appendChild(li);
    });
  }

  function buildParamPanel() {
    params.innerHTML = '';
    if (mode !== 'display') return;
    TFS.filter(function (t) { return selTfs.indexOf(t.id) >= 0 && (t.need.lw || t.need.lb); }).forEach(function (t) {
      var row = document.createElement('div');
      row.className = 'c-tf-param-row';
      var name = document.createElement('span');
      name.className = 'c-tf-param-name';
      name.textContent = lang === 'en' ? t.en : t.zh;
      row.appendChild(name);
      /* HLG 的 γ 与 β 跟着参数输入实时刷新，和曲线用同一个内核算 */
      var note = null;
      if (t.id === 'hlg') {
        note = document.createElement('span');
        note.className = 'c-tf-gamma';
        row.appendChild(note);
      }
      function refresh() {
        if (!note || !OOTF) return;
        var q = tfParams.hlg;
        var txt = (lang === 'en' ? 'system gamma γ = ' : '系统伽马 γ = ') + OOTF.gamma(q.lw).toFixed(2);
        if (q.lb > 0) txt += (lang === 'en' ? ' · black-level β = ' : ' · 黑位 β = ') + OOTF.beta(q.lw, q.lb).toFixed(3);
        note.textContent = txt;
      }
      var controls = {};
      Object.keys(t.need).forEach(function (key) {
        var label = document.createElement('label');
        var title = key === 'lw' ? (english ? 'peak white ' : '峰值白 ') : (english ? 'black level ' : '黑位 ');
        label.appendChild(document.createTextNode(title));
        var input = document.createElement('input');
        input.type = 'number'; input.step = 'any'; input.min = key === 'lw' ? 1 : 0;
        if (key === 'lw') input.max = 10000;
        input.value = tfParams[t.id][key];
        input.setAttribute('aria-describedby', 'c-tf-status-' + t.id);
        input.addEventListener('input', update);
        input.addEventListener('change', update);
        controls[key] = input;
        label.appendChild(input);
        label.appendChild(document.createTextNode(' cd/m²'));
        row.appendChild(label);
      });
      var status = document.createElement('span');
      status.id = 'c-tf-status-' + t.id;
      status.setAttribute('aria-live', 'polite');
      if (restoredErrors[t.id]) {
        status.textContent = (english ? 'Showing defaults. ' : '正在显示默认值。') + restoredErrors[t.id];
      }
      row.appendChild(status);
      function update() {
        var candidate = { lw: Number(controls.lw.value || NaN), lb: controls.lb ? Number(controls.lb.value || NaN) : 0 };
        var error = validateParams(t, candidate);
        Object.keys(controls).forEach(function (key) {
          if (error && error.key === key) controls[key].setAttribute('aria-invalid', 'true');
          else controls[key].removeAttribute('aria-invalid');
        });
        status.textContent = error ? (english ? 'Chart not updated. ' : '图表未更新。') + error.range : '';
        if (error) return;
        delete restoredErrors[t.id];
        tfParams[t.id] = candidate;
        refresh();
        draw();
        persist();
      }
      refresh();
      params.appendChild(row);
    });
  }

  function draw() {
    var enc = mode === 'encode';
    if (enc) drawEncode(); else drawDisplay();
    params.style.display = enc ? 'none' : '';
    if (yMaxIn) { yMaxIn.disabled = enc; }
    if (yAxisSel) { yAxisSel.disabled = enc; }
    var hint = root.querySelector('.c-tf-mode-hint');
    if (hint) hint.textContent = enc
      ? (english ? 'OETF: x is exposure relative to 18% grey; y is the normalised code value. The y-axis is fixed.' : 'OETF：横轴为相对 18% 灰的曝光档位，纵轴为归一化码值。纵轴固定。')
      : (english ? 'EOTF: x is the code value; y follows the selected luminance scale.' : 'EOTF：横轴为码值，纵轴使用所选亮度标度。');
  }

  Array.prototype.forEach.call(modeBtns, function (b) {
    b.addEventListener('click', function () {
      mode = b.getAttribute('data-mode');
      Array.prototype.forEach.call(modeBtns, function (x) { x.classList.toggle('is-on', x === b); });
      buildPicks(); buildParamPanel(); draw();
      persist();
    });
  });
  toggle.addEventListener('click', function () { picks.hidden = !picks.hidden; });
  function updateYMax() {
    var axis = yAxisSel.value;
    var top = Number(yMaxIn.value);
    if (yMaxIn.validity?.badInput || (yMaxIn.value !== '' && !validTop(axis, top))) {
      yMaxIn.setAttribute('aria-invalid', 'true');
      var bounds = yBounds[axis];
      var range = bounds.max !== undefined ? bounds.min + '–' + bounds.max
        : (bounds.min === 0 ? '> 0' : '≥ ' + bounds.min);
      if (axis === 'pq') range = '> 0, ≤ 1023';
      var allowed = range + ' ' + bounds.unit;
      yMaxStatus.textContent = english ? 'Chart not updated. Allowed Y max ' + allowed + '.'
        : '图表未更新。纵轴上限须为 ' + allowed + '。';
      return;
    }
    if (yMaxIn.value === '') delete yTops[axis];
    else yTops[axis] = top;
    yMaxIn.removeAttribute('aria-invalid');
    yMaxStatus.textContent = '';
    draw();
    persist();
  }
  yMaxIn.addEventListener('input', updateYMax);
  yMaxIn.addEventListener('change', updateYMax);
  yAxisSel.addEventListener('change', function () { syncYMax(); draw(); persist(); });
  window.addEventListener('popstate', resetFromUrl);
  resetFromUrl();
  window.addEventListener('resize', draw);
})();
