/* ------------------------------------------------------------------
 * 色彩空间数据库 · 交互图表
 * 无依赖，纯 Canvas + SVG。数据由页面内嵌 JSON 注入。
 * ------------------------------------------------------------------ */
(function () {
  'use strict';

  var LOCUS = window.CIE1931_LOCUS || [];

  /* ============================ 工具 ============================ */


  function parseData(root) {
    var el = root.querySelector('script#colour-data') ||
             document.querySelector('script#colour-data') ||
             root.querySelector('script[type="application/json"]') ||
             document.querySelector('script[type="application/json"]');
    if (!el) return null;
    try { return JSON.parse(el.textContent); } catch (e) { return null; }
  }

  /* 界面文案：由页面注入，缺省为中文 */
  var UI = (function () {
    var el = document.querySelector('script#colour-ui');
    var d = {};
    if (el) { try { d = JSON.parse(el.textContent) || {}; } catch (e) { d = {}; } }
    var fallback = {
      xStops: '相对 18% 灰的档位（stops）',
      xEncoded: '码值',
      yLinear: '线性值',
      xNorm: '归一化码值（0–1）',
      xCode: '量化码值（{b}-bit，{m}）',
      yLum: '亮度（cd/m²）',
      yRel: '相对亮度（L / L_w）',
      tipStops: '档位',
      tipCode: '码值',
      tipNorm: '归一化',
      tipLum: '亮度',
      tipLinear: '线性',
      tipEncoded: '编码'
    };
    for (var k in fallback) if (d[k] === undefined) d[k] = fallback[k];
    return d;
  })();

  function svgEl(name, attrs) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', name);
    if (attrs) for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  /* 点是否在三角形内 */
  function inTriangle(px, py, A, B, C) {
    var d1 = (px - B[0]) * (A[1] - B[1]) - (A[0] - B[0]) * (py - B[1]);
    var d2 = (px - C[0]) * (B[1] - C[1]) - (B[0] - C[0]) * (py - C[1]);
    var d3 = (px - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (py - A[1]);
    var neg = (d1 < 0) || (d2 < 0) || (d3 < 0);
    var pos = (d1 > 0) || (d2 > 0) || (d3 > 0);
    return !(neg && pos);
  }

  /* ======================== 色域图 ======================== */

  var DOM = { x0: -0.10, x1: 0.90, y0: -0.10, y1: 0.90 };
  var TICK = 0.2;
  var MARGIN = { l: 48, b: 50, t: 14, r: 16 };

  /* 由光谱轨迹与原色共同决定正方形坐标范围，避免宽色域被裁掉 */
  function computeDomain(prim) {
    var xs = [], ys = [], i;
    for (i = 0; i < LOCUS.length; i++) { xs.push(LOCUS[i][0]); ys.push(LOCUS[i][1]); }
    for (i = 0; i < prim.length; i++) { xs.push(prim[i][0]); ys.push(prim[i][1]); }
    var pad = 0.06;
    var minX = Math.min.apply(null, xs) - pad, maxX = Math.max.apply(null, xs) + pad;
    var minY = Math.min.apply(null, ys) - pad, maxY = Math.max.apply(null, ys) + pad;
    var side = Math.max(maxX - minX, maxY - minY, 0.9);
    var cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    DOM = { x0: cx - side / 2, x1: cx + side / 2, y0: cy - side / 2, y1: cy + side / 2 };
    TICK = side <= 1.05 ? 0.2 : 0.25;
  }

  function initGamut(fig) {
    var data = parseData(fig);
    if (!data || !LOCUS.length) return;

    var chart = fig.querySelector('.c-chart');
    var canvas = fig.querySelector('canvas');
    var svg = fig.querySelector('svg');
    var tip = fig.querySelector('.c-tip');
    var ctx = canvas.getContext('2d');
    var prim = data.primaries, wp = data.white;
    var overlays = [];
    // 图和表使用同一组未舍入的色度坐标。勾选只控制轮廓，表格始终保留。
    if (data.idts) {
      var section = document.querySelector('.c-idt');
      data.idts.forEach(function (layer, i) {
        var xy = window.ColourModels.idtChromaticities(layer.toAP0, data.ap0.matrix);
        var rows = section.querySelector('[data-idt-table="' + i + '"]').tBodies[0].rows;
        xy.forEach(function (point, row) {
          rows[row].cells[1].textContent = point[0].toFixed(5);
          rows[row].cells[2].textContent = point[1].toFixed(5);
        });
        var toggle = fig.querySelector('[data-overlay="' + i + '"]');
        if (!toggle) return;
        toggle.addEventListener('change', function () { if (geo) drawAxes(geo); });
        overlays.push({ points: xy.slice(0, 3), white: xy[3], toggle: toggle, label: layer.label });
      });
      section.hidden = false;
      if (overlays.length) fig.querySelector('.c-overlays').hidden = false;
    }

    var geo = null;

    function computeGeo() {
      var W = chart.clientWidth;
      if (W < 200) return null;
      var plot = Math.max(180, W - MARGIN.l - MARGIN.r);
      var H = MARGIN.t + plot + MARGIN.b;
      return {
        W: W, H: H, plot: plot,
        sx: function (x) { return MARGIN.l + (x - DOM.x0) / (DOM.x1 - DOM.x0) * plot; },
        sy: function (y) { return MARGIN.t + (DOM.y1 - y) / (DOM.y1 - DOM.y0) * plot; },
        ix: function (px) { return DOM.x0 + (px - MARGIN.l) / plot * (DOM.x1 - DOM.x0); },
        iy: function (py) { return DOM.y1 - (py - MARGIN.t) / plot * (DOM.y1 - DOM.y0); }
      };
    }

    /* 用光谱轨迹多边形做遮罩，再逐像素上色 */
    function paintSpectrum(g) {
      var plot = Math.round(g.plot);
      var tmp = document.createElement('canvas');
      tmp.width = plot; tmp.height = plot;
      var tctx = tmp.getContext('2d');

      tctx.clearRect(0, 0, plot, plot);
      tctx.beginPath();
      for (var i = 0; i < LOCUS.length; i++) {
        var px = (LOCUS[i][0] - DOM.x0) / (DOM.x1 - DOM.x0) * plot;
        var py = (DOM.y1 - LOCUS[i][1]) / (DOM.y1 - DOM.y0) * plot;
        if (i === 0) tctx.moveTo(px, py); else tctx.lineTo(px, py);
      }
      tctx.closePath();
      tctx.fillStyle = '#fff';
      tctx.fill();

      var mask = tctx.getImageData(0, 0, plot, plot).data;
      var img = tctx.createImageData(plot, plot);
      var out = img.data;

      for (var yy = 0; yy < plot; yy++) {
        for (var xx = 0; xx < plot; xx++) {
          var o = (yy * plot + xx) * 4;
          if (mask[o + 3] < 128) continue;
          var x = DOM.x0 + (xx + 0.5) / plot * (DOM.x1 - DOM.x0);
          var y = DOM.y1 - (yy + 0.5) / plot * (DOM.y1 - DOM.y0);
          var rgb = window.Chart2D.chromaticityToSrgb(x, y, 'xy');
          if (!rgb) continue;
          out[o] = rgb[0]; out[o + 1] = rgb[1]; out[o + 2] = rgb[2];
          out[o + 3] = 64;
        }
      }
      tctx.putImageData(img, 0, 0);

      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(plot * dpr);
      canvas.height = Math.round(plot * dpr);
      canvas.style.left = MARGIN.l + 'px';
      canvas.style.top = MARGIN.t + 'px';
      canvas.style.width = plot + 'px';
      canvas.style.height = plot + 'px';
      canvas.style.opacity = '1';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);
    }

    function drawAxes(g) {
      svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
      svg.setAttribute('width', g.W);
      svg.setAttribute('height', g.H);
      while (svg.firstChild) svg.removeChild(svg.firstChild);

      var i, x, y;
      /* 网格 */
      function tickLabel(v) { return String(Math.round(v * 100) / 100); }
      var gridG = svgEl('g', { 'class': 'c-grid' });
      for (var gx = Math.ceil(DOM.x0 / TICK) * TICK; gx <= DOM.x1 + 1e-9; gx += TICK) {
        gridG.appendChild(svgEl('line', {
          x1: g.sx(gx), y1: g.sy(DOM.y0), x2: g.sx(gx), y2: g.sy(DOM.y1)
        }));
      }
      for (var gy = Math.ceil(DOM.y0 / TICK) * TICK; gy <= DOM.y1 + 1e-9; gy += TICK) {
        gridG.appendChild(svgEl('line', {
          x1: g.sx(DOM.x0), y1: g.sy(gy), x2: g.sx(DOM.x1), y2: g.sy(gy)
        }));
      }
      svg.appendChild(gridG);

      /* 刻度与数字 */
      var axisG = svgEl('g', { 'class': 'c-axis' });
      for (var tx = Math.ceil(DOM.x0 / 0.2) * 0.2; tx <= DOM.x1 + 1e-9; tx += 0.2) {
        var X = g.sx(tx);
        axisG.appendChild(svgEl('line', { x1: X, y1: g.sy(DOM.y0), x2: X, y2: g.sy(DOM.y0) + 4 }));
        var t = svgEl('text', { x: X, y: g.H - MARGIN.b + 20, 'text-anchor': 'middle' });
        t.textContent = tickLabel(tx);
        axisG.appendChild(t);
      }
      for (var ty = Math.ceil(DOM.y0 / 0.2) * 0.2; ty <= DOM.y1 + 1e-9; ty += 0.2) {
        var Y = g.sy(ty);
        axisG.appendChild(svgEl('line', { x1: g.sx(DOM.x0) - 4, y1: Y, x2: g.sx(DOM.x0), y2: Y }));
        var t2 = svgEl('text', { x: g.sx(DOM.x0) - 9, y: Y + 4, 'text-anchor': 'end' });
        t2.textContent = tickLabel(ty);
        axisG.appendChild(t2);
      }
      svg.appendChild(axisG);

      /* 坐标框 */
      svg.appendChild(svgEl('rect', {
        x: g.sx(DOM.x0), y: g.sy(DOM.y1),
        width: g.plot, height: g.plot,
        fill: 'none', 'class': 'c-frame'
      }));

      /* 轴标签 */
      var lx = svgEl('text', { x: g.sx(DOM.x0) + g.plot / 2, y: g.H - 8, 'text-anchor': 'middle', 'class': 'c-axtitle' });
      lx.textContent = 'CIE x';
      svg.appendChild(lx);
      var ly = svgEl('text', {
        x: 15, y: g.sy(DOM.y0) - g.plot / 2, 'text-anchor': 'middle', 'class': 'c-axtitle',
        transform: 'rotate(-90 15 ' + (g.sy(DOM.y0) - g.plot / 2) + ')'
      });
      ly.textContent = 'CIE y';
      svg.appendChild(ly);

      /* 色域三角形 */
      var pts = [prim[0], prim[1], prim[2]].map(function (p) { return [g.sx(p[0]), g.sy(p[1])]; });
      var d = 'M' + pts.map(function (p) { return p[0] + ',' + p[1]; }).join('L') + 'Z';
      svg.appendChild(svgEl('path', { d: d, 'class': 'c-gamut-tri' }));

      overlays.forEach(function (layer, index) {
        if (!layer.toggle.checked) return;
        var shape = layer.points.map(function (p) { return g.sx(p[0]) + ',' + g.sy(p[1]); });
        var outline = svgEl('path', {
          d: 'M' + shape.join('L') + 'Z', 'class': 'c-overlay c-layer-' + index,
          'aria-label': layer.label, role: 'img'
        });
        svg.appendChild(outline);
      });

      /* 原色点与标签 */
      var names = ['R', 'G', 'B'];
      for (i = 0; i < 3; i++) {
        svg.appendChild(svgEl('circle', { cx: pts[i][0], cy: pts[i][1], r: 3.4, 'class': 'c-prim' }));
        var lb = svgEl('text', {
          x: pts[i][0] + (i === 1 ? 8 : 8), y: pts[i][1] + (i === 2 ? 13 : -7),
          'class': 'c-dotlabel', 'text-anchor': 'start'
        });
        lb.textContent = names[i];
        svg.appendChild(lb);
      }
      /* 白点 */
      var wx = g.sx(wp[0]), wy = g.sy(wp[1]);
      svg.appendChild(svgEl('circle', { cx: wx, cy: wy, r: 4.6, 'class': 'c-white-ring' }));
      svg.appendChild(svgEl('circle', { cx: wx, cy: wy, r: 2.2, 'class': 'c-white' }));
      var wl = svgEl('text', { x: wx + 9, y: wy + 14, 'class': 'c-dotlabel', 'text-anchor': 'start' });
      wl.textContent = data.whiteName || 'W';
      svg.appendChild(wl);
      var active = overlays.find(function (o) { return o.toggle.checked; });
      if (active) {
        var ax = g.sx(active.white[0]), ay = g.sy(active.white[1]);
        var marker = svgEl('g', { 'class': 'c-aces-marker' });
        marker.appendChild(svgEl('path', { d: 'M' + ax + ',' + ay + 'l-30,-28h-16' }));
        marker.appendChild(svgEl('circle', { cx: ax, cy: ay, r: 2.4 }));
        var label = svgEl('text', { x: ax - 49, y: ay - 25, 'text-anchor': 'end', 'class': 'c-dotlabel' });
        label.textContent = data.ap0.label;
        marker.appendChild(label);
        svg.appendChild(marker);
      }

      /* 悬停十字 */
      var cross = svgEl('g', { 'class': 'c-cross', 'opacity': '0' });
      cross.appendChild(svgEl('line', { x1: 0, y1: 0, x2: 0, y2: g.plot, 'class': 'c-crossline' }));
      cross.appendChild(svgEl('line', { x1: 0, y1: 0, x2: g.plot, y2: 0, 'class': 'c-crossline' }));
      var dot = svgEl('circle', { cx: 0, cy: 0, r: 3, 'class': 'c-crossdot' });
      cross.appendChild(dot);
      svg.appendChild(cross);
      g.cross = cross; g.crossDot = dot;
    }

    function render() {
      // 使用同一坐标范围，切换轮廓时保持底图和标称色域不动。
      computeDomain(prim.concat(overlays.flatMap(function (o) { return o.points; })));
      var g = computeGeo();
      if (!g) return;
      geo = g;
      chart.style.height = g.H + 'px';
      paintSpectrum(g);
      drawAxes(g);
    }

    /* 悬停 */
    var hideTimer = null;
    function onMove(ev) {
      if (!geo) return;
      var box = chart.getBoundingClientRect();
      var px = ev.clientX - box.left, py = ev.clientY - box.top;
      var inPlot = px >= MARGIN.l && px <= MARGIN.l + geo.plot && py >= MARGIN.t && py <= MARGIN.t + geo.plot;
      if (!inPlot) { hide(); return; }
      var x = geo.ix(px), y = geo.iy(py);
      var cx = geo.sx(x), cy = geo.sy(y);
      geo.cross.setAttribute('opacity', '1');
      geo.cross.children[0].setAttribute('x1', cx); geo.cross.children[0].setAttribute('x2', cx);
      geo.cross.children[1].setAttribute('y1', cy); geo.cross.children[1].setAttribute('y2', cy);
      geo.crossDot.setAttribute('cx', cx); geo.crossDot.setAttribute('cy', cy);

      var inside = inTriangle(x, y, prim[0], prim[1], prim[2]);
      tip.innerHTML =
        '<span class="c-tip-k">x</span> ' + x.toFixed(4) +
        '<span class="c-tip-k">y</span> ' + y.toFixed(4) +
        '<span class="c-tip-s ' + (inside ? 'is-in' : 'is-out') + '">' +
        (UI.lang === 'en' ? (inside ? 'In gamut' : 'Out of gamut') : (inside ? '色域内' : '色域外')) + '</span>';
      tip.style.opacity = '1';
      var tw = tip.offsetWidth, th = tip.offsetHeight;
      var left = px + 16, top = py - th - 12;
      if (left + tw > box.width) left = px - tw - 16;
      if (top < 0) top = py + 18;
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    }
    function hide() {
      tip.style.opacity = '0';
      if (geo) { geo.cross.setAttribute('opacity', '0'); }
    }

    chart.addEventListener('mousemove', onMove);
    chart.addEventListener('mouseleave', hide);
    chart.addEventListener('touchstart', function (e) {
      if (e.touches.length) onMove({ clientX: e.touches[0].clientX, clientY: e.touches[0].clientY });
    }, { passive: true });
    chart.addEventListener('touchmove', function (e) {
      if (e.touches.length) onMove({ clientX: e.touches[0].clientX, clientY: e.touches[0].clientY });
    }, { passive: true });
    chart.addEventListener('touchend', function () { hideTimer = setTimeout(hide, 1200); });

    if (data.whiteOptions) {
      var control = document.querySelector('[data-white-switch]');
      var buttons = control.querySelectorAll('[data-wp]');
      var whiteRow = document.querySelector('[data-white-row]');
      var language = document.querySelector('.c-crumb .c-lang');
      var tools = document.querySelectorAll('[data-space-param]');

      function formatMatrix(m) {
        var values = m.map(function (v) {
          return (Math.abs(v) < 5e-13 ? 0 : v).toFixed(12).padStart(14);
        });
        return [0, 3, 6].map(function (i) {
          return '[ ' + values.slice(i, i + 3).join(' ') + ' ]';
        }).join('\n');
      }

      function whiteKey(option) {
        return option.slug.split('-').pop();
      }
      function withWhite(url, option) {
        var u = new URL(url);
        if (option === data.whiteOptions[0]) u.searchParams.delete('white');
        else u.searchParams.set('white', whiteKey(option));
        return u;
      }
      function applyWhite(option) {
        var forward = option.matrix.flat();
        var inverse = window.ColourModels.inverse3(forward);
        if (!inverse) return;
        wp = option.white;
        data.whiteName = option.whiteName;
        var x = wp[0].toFixed(5), y = wp[1].toFixed(5);
        buttons.forEach(function (button, i) {
          var active = data.whiteOptions[i] === option;
          button.classList.toggle('is-on', active);
          button.setAttribute('aria-pressed', String(active));
        });
        control.querySelector('output').textContent = 'x = ' + x + '   y = ' + y;
        whiteRow.querySelector('span').textContent = option.whiteName;
        whiteRow.cells[1].textContent = x;
        whiteRow.cells[2].textContent = y;
        document.querySelector('[data-matrix-white]').textContent = option.whiteName;
        document.querySelector('[data-matrix-forward]').textContent = formatMatrix(forward);
        document.querySelector('[data-matrix-inverse]').textContent = formatMatrix(inverse);
        document.querySelector('[data-inverse-block]').hidden = false;
        tools.forEach(function (link) {
          var u = new URL(link.href);
          u.searchParams.set(link.dataset.spaceParam, option.slug);
          link.href = u.href;
        });
        if (language) language.href = withWhite(language.href, option).href;
        if (geo) { hide(); drawAxes(geo); }
      }

      buttons.forEach(function (button, index) {
        button.addEventListener('click', function () {
          var option = data.whiteOptions[index];
          applyWhite(option);
          history.replaceState(history.state, '', withWhite(location.href, option));
        });
      });
      var initial = new URLSearchParams(location.search).get('white');
      applyWhite(data.whiteOptions.find(function (option) {
        return whiteKey(option) === initial;
      }) || data.whiteOptions[0]);
      control.hidden = false;
    }
    render();
    var ro = new ResizeObserver(function () { render(); });
    ro.observe(chart);
  }

  /* ======================== 传递函数 ======================== */

  /* ARRI LogC4 常数，直接由规范公式推导 */
  var LC4 = (function () {
    var a = (Math.pow(2, 18) - 16) / 117.45;
    var b = (1023 - 95) / 1023;
    var c = 95 / 1023;
    var s = (7 * Math.log(2) * Math.pow(2, 7 - 14 * c / b)) / (a * b);
    var t = (Math.pow(2, -14 * c / b + 6) - 64) / a;
    return { a: a, b: b, c: c, s: s, t: t, b14: b / 14 };
  })();

  function lc4Encode(L) {
    if (L >= LC4.t) return (Math.log2(LC4.a * L + 64) - 6) * LC4.b14 + LC4.c;
    return (L - LC4.t) / LC4.s;
  }
  function lc4Decode(E) {
    if (E >= 0) return (Math.pow(2, (E - LC4.c) / LC4.b14 + 6) - 64) / LC4.a;
    return E * LC4.s + LC4.t;
  }
  function linToStops(L) { return Math.log2(L / 0.18); }

  function initTransfer(fig) {
    var data = parseData(fig);
    if (!data) return;

    var chart = fig.querySelector('.c-chart');
    var svg = fig.querySelector('svg');
    var tip = fig.querySelector('.c-tip');
    var tabs = fig.querySelectorAll('[data-mode]');
    var mode = 'encode';
    var geo = null;

    var X0, X1, Y0, Y1, xLabel, yLabel;
    var M = { l: 62, b: 40, t: 18, r: 20 };

    function setDomain() {
      if (mode === 'encode') {
        X0 = -8; X1 = 12; Y0 = 0; Y1 = 1;
        xLabel = '相对 18% 灰的档位（stops）';
        yLabel = '码值（0–1）';
      } else {
        X0 = 0; X1 = 1; Y0 = -8; Y1 = 12;
        xLabel = '码值（0–1）';
        yLabel = '相对 18% 灰的档位（stops）';
      }
    }

    function sample() {
      var pts = [], i, n = 900, v, L, E;
      if (mode === 'encode') {
        for (i = 0; i <= n; i++) {
          v = X0 + (X1 - X0) * i / n;
          L = 0.18 * Math.pow(2, v);
          E = lc4Encode(L);
          pts.push([v, E]);
        }
      } else {
        for (i = 0; i <= n; i++) {
          v = X0 + (X1 - X0) * i / n;
          L = lc4Decode(v);
          if (L <= 0) continue;
          pts.push([v, linToStops(L)]);
        }
      }
      return pts;
    }

    function draw() {
      var W = chart.clientWidth;
      if (W < 220) return;
      var plotW = W - M.l - M.r;
      var plotH = Math.max(200, Math.min(plotW * 0.78, 470));
      var H = M.t + plotH + M.b;

      var sx = function (x) { return M.l + (x - X0) / (X1 - X0) * plotW; };
      var sy = function (y) { return M.t + (Y1 - y) / (Y1 - Y0) * plotH; };
      var ix = function (px) { return X0 + (px - M.l) / plotW * (X1 - X0); };

      geo = {
        sx: sx, sy: sy, ix: ix, plotW: plotW, plotH: plotH, H: H,
        plotLeft: M.l, plotTop: M.t
      };

      chart.style.height = H + 'px';
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      svg.setAttribute('width', W);
      svg.setAttribute('height', H);
      while (svg.firstChild) svg.removeChild(svg.firstChild);

      /* 网格 */
      var grid = svgEl('g', { 'class': 'c-grid' });
      var i;
      for (i = Math.ceil(X0 / 2) * 2; i <= (mode === 'encode' ? 12 : 12); i += 2) {
        grid.appendChild(svgEl('line', { x1: sx(i), y1: sy(Y0), x2: sx(i), y2: sy(Y1) }));
      }
      for (i = 0; i <= 1.0001; i += 0.2) {
        grid.appendChild(svgEl('line', { x1: sx(X0), y1: sy(i), x2: sx(X1), y2: sy(i) }));
      }
      svg.appendChild(grid);

      /* 参考线 */
      var ref = svgEl('g', { 'class': 'c-ref' });
      if (mode === 'encode') {
        ref.appendChild(svgEl('line', { x1: sx(0), y1: sy(Y0), x2: sx(0), y2: sy(Y1), 'stroke-dasharray': '3 4' }));
        ref.appendChild(svgEl('line', { x1: sx(X0), y1: sy(LC4.c), x2: sx(X1), y2: sy(LC4.c), 'stroke-dasharray': '3 4' }));
        ref.appendChild(svgEl('line', { x1: sx(X0), y1: sy(1), x2: sx(X1), y2: sy(1), 'stroke-dasharray': '3 4' }));
      } else {
        ref.appendChild(svgEl('line', { x1: sx(LC4.c), y1: sy(Y0), x2: sx(LC4.c), y2: sy(Y1), 'stroke-dasharray': '3 4' }));
        ref.appendChild(svgEl('line', { x1: sx(0.2783958), y1: sy(Y0), x2: sx(0.2783958), y2: sy(Y1), 'stroke-dasharray': '3 4' }));
        ref.appendChild(svgEl('line', { x1: sx(X0), y1: sy(0), x2: sx(X1), y2: sy(0), 'stroke-dasharray': '3 4' }));
      }
      svg.appendChild(ref);

      /* 曲线 */
      var pts = sample().filter(function (p) { return p[1] >= Y0 - 0.001 && p[1] <= Y1 + 0.001; });
      if (pts.length > 1) {
        var d = 'M' + pts.map(function (p) { return sx(p[0]).toFixed(1) + ',' + sy(p[1]).toFixed(1); }).join('L');
        svg.appendChild(svgEl('path', { d: d, 'class': 'c-curve' }));
      }

      /* 轴、刻度 */
      var axis = svgEl('g', { 'class': 'c-axis' });
      var txStep = mode === 'encode' ? 2 : 0.2;
      for (var tv = X0; tv <= X1 + 1e-6; tv += txStep) {
        var X = sx(tv);
        axis.appendChild(svgEl('line', { x1: X, y1: sy(Math.max(Y0, 0)), x2: X, y2: sy(Math.max(Y0, 0)) + 4 }));
        var t1 = svgEl('text', { x: X, y: H - M.b + 20, 'text-anchor': 'middle' });
        t1.textContent = mode === 'encode' ? (tv > 0 ? '+' + tv : tv) : tv.toFixed(1);
        axis.appendChild(t1);
      }
      var yTicks = [];
      var i2;
      if (mode === 'encode') {
        for (i2 = 0; i2 <= 1.0001; i2 += 0.2) yTicks.push({ v: i2, label: i2.toFixed(1) });
      } else {
        for (i2 = Y0; i2 <= Y1 + 1e-6; i2 += 4) yTicks.push({ v: i2, label: (i2 > 0 ? '+' + i2 : String(i2)) });
      }
      yTicks.forEach(function (tk) {
        var Y = sy(tk.v);
        axis.appendChild(svgEl('line', { x1: sx(X0) - 4, y1: Y, x2: sx(X0), y2: Y }));
        var t2 = svgEl('text', { x: sx(X0) - 9, y: Y + 4, 'text-anchor': 'end' });
        t2.textContent = tk.label;
        axis.appendChild(t2);
      });
      svg.appendChild(axis);

      svg.appendChild(svgEl('rect', {
        x: sx(X0), y: sy(Y1), width: plotW, height: plotH, fill: 'none', 'class': 'c-frame'
      }));

      /* 关键标注 */
      var lab = svgEl('g', { 'class': 'c-annolabel' });
      function anno(px, py, text, anchor) {
        var t = svgEl('text', { x: px, y: py, 'text-anchor': anchor || 'start' });
        t.textContent = text;
        lab.appendChild(t);
      }
      if (mode === 'encode') {
        anno(sx(0) + 8, sy(0.2783958) - 11, '18% 灰 · 0.2784');
        anno(sx(X1) - 8, sy(LC4.c) + 16, '线性 0 · 0.0929', 'end');
        anno(sx(X0) + 8, sy(1) + 16, '码值 1.0 · +11.35 档');
      } else {
        anno(sx(LC4.c) + 8, sy(9.4), '线性 0 · 0.0929');
        anno(sx(0.2783958) + 8, sy(9.4), '18% 灰 · 0.2784');
      }
      svg.appendChild(lab);

      /* 轴标题 */
      var ax = svgEl('text', { x: sx(X0) + plotW / 2, y: H - 3, 'text-anchor': 'middle', 'class': 'c-axtitle' });
      ax.textContent = xLabel;
      svg.appendChild(ax);
      var ay = svgEl('text', {
        x: 16, y: sy(Y0) - plotH / 2, 'text-anchor': 'middle', 'class': 'c-axtitle',
        transform: 'rotate(-90 16 ' + (sy(Y0) - plotH / 2) + ')'
      });
      ay.textContent = yLabel;
      svg.appendChild(ay);

      /* 悬停 */
      var grp = svgEl('g', { 'class': 'c-cross', opacity: '0' });
      grp.appendChild(svgEl('line', { x1: 0, y1: sy(Y0), x2: 0, y2: sy(Y1), 'class': 'c-crossline' }));
      var dot = svgEl('circle', { cx: 0, cy: 0, r: 3.6, 'class': 'c-crossdot' });
      grp.appendChild(dot);
      svg.appendChild(grp);
      geo.cross = grp; geo.dot = dot; geo.y0px = sy(Y0); geo.y1px = sy(Y1);
    }

    function onMove(ev) {
      if (!geo) return;
      var box = chart.getBoundingClientRect();
      var px = ev.clientX - box.left, py = ev.clientY - box.top;
      if (px < geo.plotLeft || px > geo.plotLeft + geo.plotW || py < geo.plotTop || py > geo.plotTop + geo.plotH) {
        geo.cross.setAttribute('opacity', '0');
        tip.style.opacity = '0';
        return;
      }
      var xv = geo.ix(px);
      var L, E, stop;
      if (mode === 'encode') {
        stop = xv;
        L = 0.18 * Math.pow(2, stop);
        E = lc4Encode(L);
      } else {
        E = xv;
        L = lc4Decode(E);
        stop = L > 0 ? linToStops(L) : -Infinity;
      }
      if (!isFinite(stop) || E < 0 || E > 1) { tip.style.opacity = '0'; geo.cross.setAttribute('opacity', '0'); return; }

      var cx = geo.sx(xv), cy = geo.sy(mode === 'encode' ? E : stop);
      geo.cross.setAttribute('opacity', '1');
      geo.cross.children[0].setAttribute('x1', cx);
      geo.cross.children[0].setAttribute('x2', cx);
      geo.dot.setAttribute('cx', cx);
      geo.dot.setAttribute('cy', cy);

      var code12 = Math.round(E * 4095);
      tip.innerHTML =
        '<span class="c-tip-row"><span class="c-tip-k">档位</span>' + (stop > 0 ? '+' : '') + stop.toFixed(2) + ' stops</span>' +
        '<span class="c-tip-row"><span class="c-tip-k">线性</span>' + L.toFixed(4) + '</span>' +
        '<span class="c-tip-row"><span class="c-tip-k">编码</span>' + E.toFixed(5) + '</span>' +
        '<span class="c-tip-row"><span class="c-tip-k">12-bit</span>' + code12 + '</span>';
      tip.style.opacity = '1';
      var tw = tip.offsetWidth, th = tip.offsetHeight;
      var left = px + 16, top = py - th - 12;
      if (left + tw > box.width) left = px - tw - 16;
      if (top < 0) top = py + 18;
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }

    function hide() {
      tip.style.opacity = '0';
      if (geo) geo.cross.setAttribute('opacity', '0');
    }

    chart.addEventListener('mousemove', onMove);
    chart.addEventListener('mouseleave', hide);
    chart.addEventListener('touchmove', function (e) {
      if (e.touches.length) onMove({ clientX: e.touches[0].clientX, clientY: e.touches[0].clientY });
    }, { passive: true });

    tabs.forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.dataset.mode === mode) return;
        mode = btn.dataset.mode;
        tabs.forEach(function (b) { b.classList.toggle('is-active', b.dataset.mode === mode); });
        setDomain();
        draw();
        hide();
      });
    });

    setDomain();
    draw();
    new ResizeObserver(function () { draw(); }).observe(chart);
  }

  /* ======================== 采样曲线 ======================== */

  function initCurve(fig) {
    var data = parseData(fig);
    if (!data || !data.curve || !data.curve.length) return;

    var chart = fig.querySelector('.c-chart');
    var svg = fig.querySelector('svg');
    var tip = fig.querySelector('.c-tip');
    var pts = data.curve;
    var M = { l: 62, b: 52, t: 16, r: 18 };
    var valid = [];
    var maxStop = 0;
    var X0 = pts[0][0], X1 = pts[pts.length - 1][0];
    var Y0 = Math.min(0, Math.floor(Math.min.apply(null, pts.map(function (p) { return p[1]; })) * 5) / 5);
    var Y1 = (data.yMax && data.yMax > 1) ? Number(data.yMax) : 1;
    var yStep = Y1 <= 1.2 ? 0.2 : Y1 / 5;
    var geo = null;

    function draw() {
      var W = chart.clientWidth;
      if (W < 220) return;
      var plotW = W - M.l - M.r;
      var plotH = Math.max(170, Math.min(plotW * 0.95, 320));
      var H = M.t + plotH + M.b;
      chart.style.height = H + 'px';
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      svg.setAttribute('width', W);
      svg.setAttribute('height', H);
      while (svg.firstChild) svg.removeChild(svg.firstChild);

      var sx = function (v) { return M.l + (v - X0) / (X1 - X0) * plotW; };
      var sy = function (v) { return M.t + (Y1 - v) / (Y1 - Y0) * plotH; };
      geo = { sx: sx, sy: sy, W: W, H: H, plotW: plotW, plotH: plotH };

      var grid = svgEl('g', { 'class': 'c-grid' });
      var i;
      for (i = Math.ceil(X0 / 4) * 4; i <= X1; i += 4) {
        grid.appendChild(svgEl('line', { x1: sx(i), y1: sy(Y0), x2: sx(i), y2: sy(Y1) }));
      }
      for (i = Y0; i <= Y1 + 1e-6; i += yStep) {
        grid.appendChild(svgEl('line', { x1: sx(X0), y1: sy(i), x2: sx(X1), y2: sy(i) }));
      }
      svg.appendChild(grid);

      var ref = svgEl('g', { 'class': 'c-ref' });
      ref.appendChild(svgEl('line', {
        x1: sx(0), y1: sy(Y0), x2: sx(0), y2: sy(Y1), 'stroke-dasharray': '3 4'
      }));
      svg.appendChild(ref);

      /* 曲线裁到码值 1.0：超过 1.0 的部分不画，交互也停在这一点 */
      var d = '';
      valid = [];
      maxStop = X1;
      for (i = 0; i < pts.length; i++) {
        if (pts[i][1] > Y1) {
          var a = valid.length ? valid[valid.length - 1] : pts[i - 1];
          if (a && pts[i][1] > a[1]) {
            /* 用相邻三点做二次插值，求出编码正好等于 1.0 的档位 */
            var p0 = pts[i - 2] || a, p1 = a, p2 = pts[i];
            var lo = p1[0], hi = p2[0], mid;
            for (var k = 0; k < 40; k++) {
              mid = (lo + hi) / 2;
              var w0 = (mid - p1[0]) * (mid - p2[0]) / ((p0[0] - p1[0]) * (p0[0] - p2[0]));
              var w1 = (mid - p0[0]) * (mid - p2[0]) / ((p1[0] - p0[0]) * (p1[0] - p2[0]));
              var w2 = (mid - p0[0]) * (mid - p1[0]) / ((p2[0] - p0[0]) * (p2[0] - p1[0]));
              var e = w0 * p0[1] + w1 * p1[1] + w2 * p2[1];
              if (e > Y1) hi = mid; else lo = mid;
            }
            maxStop = (lo + hi) / 2;
          }
          break;
        }
        valid.push(pts[i]);
      }
      for (i = 0; i < valid.length; i++) {
        d += (d ? 'L' : 'M') + sx(valid[i][0]).toFixed(1) + ',' + sy(valid[i][1]).toFixed(1);
      }
      if (maxStop < X1) {
        d += 'L' + sx(maxStop).toFixed(1) + ',' + sy(Y1).toFixed(1);
      }
      if (d) svg.appendChild(svgEl('path', { d: d, 'class': 'c-curve' }));

      var axis = svgEl('g', { 'class': 'c-axis' });
      for (i = Math.ceil(X0 / 4) * 4; i <= X1; i += 4) {
        axis.appendChild(svgEl('line', { x1: sx(i), y1: sy(Y0), x2: sx(i), y2: sy(Y0) + 4 }));
        var t = svgEl('text', { x: sx(i), y: H - M.b + 20, 'text-anchor': 'middle' });
        t.textContent = i > 0 ? '+' + i : String(i);
        axis.appendChild(t);
      }
      for (i = Y0; i <= Y1 + 1e-6; i += yStep) {
        axis.appendChild(svgEl('line', { x1: sx(X0) - 4, y1: sy(i), x2: sx(X0), y2: sy(i) }));
        var t2 = svgEl('text', { x: sx(X0) - 9, y: sy(i) + 4, 'text-anchor': 'end' });
        t2.textContent = Y1 <= 1.2 ? i.toFixed(1) : String(Math.round(i * 100) / 100);
        axis.appendChild(t2);
      }
      svg.appendChild(axis);

      svg.appendChild(svgEl('rect', {
        x: sx(X0), y: sy(Y1), width: plotW, height: plotH, fill: 'none', 'class': 'c-frame'
      }));

      var lx = svgEl('text', { x: sx(X0) + plotW / 2, y: H - 6, 'text-anchor': 'middle', 'class': 'c-axtitle' });
      lx.textContent = UI.xStops;
      svg.appendChild(lx);
      var ly = svgEl('text', {
        x: 17, y: sy(Y0) - plotH / 2, 'text-anchor': 'middle', 'class': 'c-axtitle',
        transform: 'rotate(-90 17 ' + (sy(Y0) - plotH / 2) + ')'
      });
      ly.textContent = (Y1 > 1.2) ? (UI.yLinear || UI.xEncoded) : UI.xEncoded;
      svg.appendChild(ly);

      var cross = svgEl('g', { 'class': 'c-cross', opacity: '0' });
      cross.appendChild(svgEl('line', { x1: 0, y1: sy(Y0), x2: 0, y2: sy(Y1), 'class': 'c-crossline' }));
      cross.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 3.4, 'class': 'c-crossdot' }));
      svg.appendChild(cross);
      geo.cross = cross;
    }

    function hide() {
      tip.style.opacity = '0';
      if (geo) geo.cross.setAttribute('opacity', '0');
    }

    function onMove(ev) {
      if (!geo) return;
      var box = chart.getBoundingClientRect();
      var px = ev.clientX - box.left, py = ev.clientY - box.top;
      if (px < M.l || px > M.l + geo.plotW || py < M.t || py > M.t + geo.plotH) { hide(); return; }
      var stop = X0 + (px - M.l) / geo.plotW * (X1 - X0);
      if (!valid.length) { hide(); return; }
      if (stop > maxStop) stop = maxStop;
      var best = valid[0], i;
      for (i = 1; i < valid.length; i++) {
        if (Math.abs(valid[i][0] - stop) < Math.abs(best[0] - stop)) best = valid[i];
      }
      if (maxStop < X1 && stop >= maxStop - 1e-6) best = [maxStop, Y1];
      var cx = geo.sx(best[0]), cy = geo.sy(best[1]);
      geo.cross.setAttribute('opacity', '1');
      geo.cross.children[0].setAttribute('x1', cx);
      geo.cross.children[0].setAttribute('x2', cx);
      geo.cross.children[1].setAttribute('cx', cx);
      geo.cross.children[1].setAttribute('cy', cy);

      tip.innerHTML =
        '<span class="c-tip-row"><span class="c-tip-k">' + UI.tipStops + '</span>' +
        (best[0] > 0 ? '+' : '') + Number(best[0].toFixed(3)) + ' stops</span>' +
        '<span class="c-tip-row"><span class="c-tip-k">' + UI.tipLinear + '</span>' +
        (0.18 * Math.pow(2, best[0])).toFixed(4) + '</span>' +
        '<span class="c-tip-row"><span class="c-tip-k">' + UI.tipEncoded + '</span>' + best[1].toFixed(4) + '</span>';
      tip.style.opacity = '1';
      var tw = tip.offsetWidth, th = tip.offsetHeight;
      var left = px + 16, top = py - th - 12;
      if (left + tw > box.width) left = px - tw - 16;
      if (top < 0) top = py + 18;
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }

    chart.addEventListener('mousemove', onMove);
    chart.addEventListener('mouseleave', hide);
    chart.addEventListener('touchmove', function (e) {
      if (e.touches.length) onMove({ clientX: e.touches[0].clientX, clientY: e.touches[0].clientY });
    }, { passive: true });

    draw();
    new ResizeObserver(function () { draw(); }).observe(chart);
  }

  /* ============================ 启动 ============================ */
  function boot() {
    var g = document.querySelector('[data-chart="gamut"]');
    if (g) { try { initGamut(g); } catch (e) { console.error('[gamut]', e); } }
    var t = document.querySelector('[data-chart="transfer"]');
    if (t) { try { initTransfer(t); } catch (e) { console.error('[transfer]', e); } }
    var c = document.querySelector('[data-chart="curve"]');
    if (c) { try { initCurve(c); } catch (e) { console.error('[curve]', e); } }
    var eotf = document.querySelector('[data-chart="eotf"]');
    if (eotf) { try { initEOTF(eotf); } catch (e) { console.error('[eotf]', e); } }
  }

  /* ====================== 显示传递函数 EOTF ====================== */

  /* CINITY Log：由采样曲线反推 EOTF（锚定峰值白） */
  var CINITY_PTS = null;

  /* 多峰值对比的参考峰值白（cd/m²）与配色。配色与 tool-transfer.js 的色板前五色一致 */
  var HLG_FAMILY = [100, 400, 1000, 2000, 4000];
  var HLG_FAMILY_COLORS = ['#1f77b4', '#d62728', '#2ca02c', '#9467bd', '#ff7f0e'];

  function cinityEotf(v, lw) {
    if (!CINITY_PTS || CINITY_PTS.length < 2) return lw * v;
    var pts = CINITY_PTS, i;
    /* 峰值白位置：编码首次到达 1.0 的档位（曲线在高光处钳位） */
    var sMax = pts[pts.length - 1][0];
    for (i = 0; i < pts.length; i++) { if (pts[i][1] >= 0.999) { sMax = pts[i][0]; break; } }
    var stops;
    if (v <= pts[0][1]) {
      var a0 = pts[0], b0 = pts[1];
      var slope = (b0[0] - a0[0]) / (b0[1] - a0[1]);
      stops = a0[0] + (v - a0[1]) * slope;
    } else {
      stops = pts[pts.length - 1][0];
      for (i = 1; i < pts.length; i++) {
        if (pts[i][1] >= v) {
          var a = pts[i - 1], b = pts[i];
          var t = b[1] > a[1] ? (v - a[1]) / (b[1] - a[1]) : 0;
          stops = a[0] + t * (b[0] - a[0]);
          break;
        }
      }
    }
    return lw * Math.pow(2, stops - sMax);
  }

  var PQ_M1 = 2610 / 16384, PQ_M2 = 2523 / 4096 * 128;
  var PQ_C1 = 3424 / 4096, PQ_C2 = 2413 / 4096 * 32, PQ_C3 = 2392 / 4096 * 32;

  function pqEotf(v) {
    var p = Math.pow(Math.max(v, 0), 1 / PQ_M2);
    var num = Math.max(p - PQ_C1, 0);
    var den = PQ_C2 - PQ_C3 * p;
    if (den <= 0) return 10000;
    return 10000 * Math.pow(num / den, 1 / PQ_M1);
  }

  /* 纯幂函数 EOTF 的幂指数：键与 layouts/partials/colour-figure.html 的下拉表一一对应。
     自定义模式（custom）用输入的 γ，不走这张表。 */
  var EOTF_GAMMA = {
    gamma18: 1.8,
    gamma1961: 1.961,
    gamma563: 563 / 256,
    gamma22: 2.2,
    gamma2222: 20 / 9,
    gamma235: 2.35,
    gamma24: 2.4,
    gamma26: 2.6,
    gamma28: 2.8
  };
  /* 自定义 γ 的允许区间：太小的幂指数在 0 附近斜率发散，太大只是把暗部压平 */
  var CUSTOM_GAMMA_MIN = 0.1, CUSTOM_GAMMA_MAX = 5;

  function clampGamma(g) {
    if (!isFinite(g)) return 2.2;
    return Math.min(Math.max(g, CUSTOM_GAMMA_MIN), CUSTOM_GAMMA_MAX);
  }

  function initEOTF(fig) {
    /* HLG 的 OETF / OOTF / 黑位抬升统一取自 hlg-ootf.js（页面在同一次加载里注入） */
    var OOTF = window.HlgOotf;
    if (!OOTF) { console.error('[eotf] 缺少 hlg-ootf.js'); return; }
    var chart = fig.querySelector('.c-chart');
    var svg = fig.querySelector('svg');
    var tip = fig.querySelector('.c-tip');
    var sel = fig.querySelector('.c-eotf-sel');
    var cdata = parseData(fig);
    if (cdata && cdata.cinityCurve && cdata.cinityCurve.length) {
      CINITY_PTS = cdata.cinityCurve.map(function (p) { return [p[0], p[1]]; });
    } else { CINITY_PTS = null; }
    var lwInput = fig.querySelector('.c-eotf-lw');
    var lbInput = fig.querySelector('.c-eotf-lb');
    var gInput = fig.querySelector('.c-eotf-g');
    var logBox = fig.querySelector('.c-eotf-log');
    var familyBox = fig.querySelector('.c-eotf-family');
    var familyAxisSel = fig.querySelector('.c-eotf-faxis');
    var hlgGroup = fig.querySelector('.c-eotf-group--hlg');
    var hlgReadout = fig.querySelector('.c-eotf-hlg');
    var hlgGammaOut = fig.querySelector('.c-eotf-hlg-g b');
    var hlgBetaWrap = fig.querySelector('.c-eotf-hlg-b');
    var hlgBetaOut = fig.querySelector('.c-eotf-hlg-b b');
    var xSel = fig.querySelector('.c-eotf-xmode');
    var bitSel = fig.querySelector('.c-eotf-bits');
    var rangeSel = fig.querySelector('.c-eotf-range');
    var M = { l: 66, b: 46, t: 16, r: 18 };
    var geo = null;

    var en = fig.closest('[data-lang]').dataset.lang === 'en';
    var warning = document.createElement('p');
    warning.setAttribute('role', 'status');
    warning.hidden = true;
    fig.insertBefore(warning, chart);

    // Preserve the last valid plot while the user is editing either endpoint.
    function validateLevels(p) {
      var badWhite = !lwInput.disabled && !(lwInput.valueAsNumber >= 1 && lwInput.valueAsNumber <= 10000);
      var max = Number(lbInput.max);
      if (p.type === 'hlg') max = Math.min(max, OOTF.lbMax(p.lw));
      var badBlack = !lbInput.disabled && !badWhite &&
        (!window.DisplayLevels.validLevels(p.type, p.lw, lbInput.valueAsNumber) || lbInput.valueAsNumber > max);
      var message = '';
      if (badWhite) message = en ? 'Peak white must be 1–10,000 cd/m².' : '峰值白须在 1–10 000 cd/m² 之间。';
      if (badBlack) {
        var bound = max >= p.lw ? '< ' + p.lw : '≤ ' + (Math.floor(max * 100) / 100);
        message = '0 ≤ Lb ' + bound + ' cd/m²';
      }
      lwInput.setCustomValidity(badWhite ? message : '');
      lbInput.setCustomValidity(badBlack ? message : '');
      warning.hidden = !message;
      warning.textContent = message ? message + (en ? ' Plot unchanged.' : ' 图表未更新。') : '';
      if (message) hide();
      return !message;
    }

    /* 量化范围：以 8 / 10 / 12 bit 的常见定义给出 */
    var RANGES = {
      full: { 8: [0, 255], 10: [0, 1023], 12: [0, 4095] },
      legal: { 8: [16, 235], 10: [64, 940], 12: [256, 3760] },
      smpte: { 8: [1, 254], 10: [4, 1019], 12: [16, 4079] }
    };

    function params() {
      var bits = bitSel ? parseInt(bitSel.value, 10) : 10;
      var range = rangeSel ? rangeSel.value : 'full';
      var mm = (RANGES[range] || RANGES.full)[bits];
      return {
        type: sel ? sel.value : 'srgb',
        lw: lwInput ? Math.max(parseFloat(lwInput.value) || 100, 0.01) : 100,
        lb: lbInput ? Math.max(parseFloat(lbInput.value) || 0, 0) : 0,
        log: logBox ? logBox.checked : false,
        family: familyBox ? familyBox.checked : false,
        familyAxis: familyAxisSel ? familyAxisSel.value : 'rel',
        gamma: clampGamma(gInput ? parseFloat(gInput.value) : 2.2),
        xmode: xSel ? xSel.value : 'norm',
        bits: bits,
        range: range,
        codeMax: Math.pow(2, bits) - 1,
        codeMin: mm[0],
        codeTop: mm[1]
      };
    }

    /* HLG（BT.2100）：逆 OETF → OOTF 的中性轴退化式 L = L_w·E^γ。
       γ 随峰值白变化（表 5 注 5f）；L_B > 0 时先做表 5 HLG Reference EOTF 栏的 β 信号偏移，
       L_B = 0 时 β = 0，与无抬升版本逐位相同。公式本体在 hlg-ootf.js。 */
    function hlgEotf(v, lw, lb) {
      return OOTF.eotf(v, lw, lb);
    }

    function eotf(type, v, lw, lb, gam) {
      if (type === 'pq') return pqEotf(v);
      if (type === 'hlg') return hlgEotf(v, lw, lb);
      if (type === 'cinity') return cinityEotf(v, lw);
      if (type === 'srgb') {
        var r = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        return lw * r;
      }
      if (type === 'bt1886') return window.DisplayLevels.bt1886(v, lw, lb);
      /* 纯幂函数：custom 用输入的 γ，其余查 EOTF_GAMMA */
      var power = type === 'custom' ? gam : (EOTF_GAMMA[type] || 2.2);
      return lw * Math.pow(Math.max(v, 0), power);
    }

    /* 码值 → 归一化信号；范围外裁切 */
    function codeToSignal(code, p) {
      var v = (code - p.codeMin) / (p.codeTop - p.codeMin);
      return v < 0 ? 0 : (v > 1 ? 1 : v);
    }

    function niceStep(raw) {
      var pw = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
      var n = raw / pw;
      var m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
      return m * pw;
    }

    /* 曲线在某个码值处的纵轴取值：家族相对模式下按各自峰值归一到 0–1 */
    function curveLum(p, cv, familyRel, V) {
      var L = eotf(p.type, V, cv.lw, cv.lb, p.gamma);
      return familyRel ? L / cv.lw : L;
    }

    function draw() {
      var p = params();
      if (!warning.hidden) return;
      var W = chart.clientWidth;
      if (W < 220) return;
      var plotW = W - M.l - M.r;
      var plotH = Math.max(170, Math.min(plotW * 0.78, 340));
      var H = M.t + plotH + M.b;
      chart.style.height = H + 'px';
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      svg.setAttribute('width', W);
      svg.setAttribute('height', H);
      while (svg.firstChild) svg.removeChild(svg.firstChild);

      /* 多峰值对比：五条参考曲线固定 L_B = 0，只让峰值白变化。
         相对亮度下五条都从 (0,0) 走到 (1,1)，γ(L_w) 的扇形差异最直观；
         绝对亮度下纵轴上限取 max(4000, 当前 L_w)。 */
      var familyOn = p.family && p.type === 'hlg';
      var familyRel = familyOn && p.familyAxis !== 'abs';
      var absolute = p.type === 'pq' || (familyOn && !familyRel);
      var yMax;
      if (p.type === 'pq') yMax = 10000;
      else if (familyOn && !familyRel) yMax = Math.max(HLG_FAMILY[HLG_FAMILY.length - 1], p.lw);
      else if (familyRel) yMax = 1;
      else yMax = p.lw;
      var yMin;
      if (!p.log) yMin = 0;
      else if (familyOn) yMin = 0.01;
      else {
        yMin = Math.max(0.01, absolute ? 0.005 : p.lw * 1e-4);
        /* 黑位抬升后 E' = 0 落在 L_B，比默认下限更暗时把纵轴放低，
           否则左端点会贴在底边上被裁掉 */
        if (p.type === 'hlg' && p.lb > 0) yMin = Math.max(0.01, Math.min(yMin, p.lb / 2));
      }
      var y0 = p.log ? Math.log10(yMin) : yMin;
      var y1 = p.log ? Math.log10(yMax) : yMax;
      var bottom = M.t + plotH;
      var codeMode = p.xmode === 'code';
      var xMax = codeMode ? p.codeMax : 1;

      var sx = function (v) { return M.l + v / xMax * plotW; };
      var sy = function (L) {
        var t = p.log ? Math.log10(Math.max(L, yMin)) : L;
        return M.t + (y1 - t) / (y1 - y0) * plotH;
      };
      var curves = familyOn
        ? HLG_FAMILY.map(function (lw) { return { lw: lw, lb: 0, main: Math.abs(lw - p.lw) < 0.5 }; })
        : [{ lw: p.lw, lb: p.lb, main: true }];
      geo = {
        sx: sx, sy: sy, plotW: plotW, plotH: plotH, H: H, p: p,
        yMax: yMax, yMin: yMin, xMax: xMax, codeMode: codeMode,
        curves: curves, familyOn: familyOn, familyRel: familyRel
      };

      var grid = svgEl('g', { 'class': 'c-grid' });
      var axis = svgEl('g', { 'class': 'c-axis' });
      var i;

      /* 横轴刻度 */
      var xTicks = [];
      if (codeMode) {
        var stepC = niceStep(p.codeMax / 5);
        for (var c = 0; c <= p.codeMax + 1e-9; c += stepC) xTicks.push(Math.round(c));
      } else {
        for (i = 0; i <= 10; i++) xTicks.push(i / 10);
      }
      xTicks.forEach(function (xv) {
        var X = sx(xv);
        grid.appendChild(svgEl('line', { x1: X, y1: bottom, x2: X, y2: sy(yMax) }));
        axis.appendChild(svgEl('line', { x1: X, y1: bottom, x2: X, y2: bottom + 4 }));
        var t = svgEl('text', { x: X, y: H - M.b + 20, 'text-anchor': 'middle' });
        t.textContent = codeMode ? String(xv) : xv.toFixed(1);
        axis.appendChild(t);
      });

      /* 纵轴刻度 */
      var yTicks = [];
      if (p.log) {
        for (var e = Math.ceil(Math.log10(yMin)); e <= Math.log10(yMax) + 1e-9; e++) yTicks.push(Math.pow(10, e));
      } else {
        var stepY = niceStep(yMax / 5);
        for (var vv = 0; vv <= yMax + 1e-9; vv += stepY) yTicks.push(vv);
      }
      yTicks.forEach(function (L) {
        var y = sy(L);
        if (y < M.t - 1 || y > bottom + 1) return;
        grid.appendChild(svgEl('line', { x1: sx(0), y1: y, x2: sx(xMax), y2: y }));
        axis.appendChild(svgEl('line', { x1: sx(0) - 4, y1: y, x2: sx(0), y2: y }));
        var t2 = svgEl('text', { x: sx(0) - 9, y: y + 4, 'text-anchor': 'end' });
        t2.textContent = String(Math.round(L * 100) / 100);
        axis.appendChild(t2);
      });
      svg.appendChild(grid);
      svg.appendChild(axis);

      /* 合法范围边界（码值模式且非全范围时） */
      if (codeMode && (p.codeMin > 0 || p.codeTop < p.codeMax)) {
        var mark = svgEl('g', { 'class': 'c-ref' });
        [p.codeMin, p.codeTop].forEach(function (cv) {
          mark.appendChild(svgEl('line', {
            x1: sx(cv), y1: sy(yMax), x2: sx(cv), y2: bottom, 'stroke-dasharray': '3 4'
          }));
        });
        svg.appendChild(mark);
      }

      /* 曲线 */
      var N = 240;
      curves.forEach(function (cv, ci) {
        var d = '';
        for (i = 0; i <= N; i++) {
          var xv2 = xMax * i / N;
          var V = codeMode ? codeToSignal(xv2, p) : xv2;
          var L2 = curveLum(p, cv, familyRel, V);
          if (L2 > yMax * 1.0001) break;
          d += (d ? 'L' : 'M') + sx(xv2).toFixed(1) + ',' + sy(L2).toFixed(1);
        }
        if (!d) return;
        if (!familyOn) {
          svg.appendChild(svgEl('path', { d: d, 'class': 'c-curve' }));
          return;
        }
        var attrs = { d: d, 'class': 'c-fam' + (cv.main ? ' is-main' : ''), stroke: HLG_FAMILY_COLORS[ci] };
        svg.appendChild(svgEl('path', attrs));
      });

      svg.appendChild(svgEl('rect', { x: sx(0), y: sy(yMax), width: plotW, height: plotH, fill: 'none', 'class': 'c-frame' }));

      var lx = svgEl('text', { x: sx(0) + plotW / 2, y: H - 6, 'text-anchor': 'middle', 'class': 'c-axtitle' });
      lx.textContent = codeMode
        ? UI.xCode.replace('{b}', String(p.bits)).replace('{m}', String(p.codeMax))
        : UI.xNorm;
      svg.appendChild(lx);
      var ly = svgEl('text', {
        x: 17, y: sy(yMax) + plotH / 2, 'text-anchor': 'middle', 'class': 'c-axtitle',
        transform: 'rotate(-90 17 ' + (sy(yMax) + plotH / 2) + ')'
      });
      ly.textContent = familyRel ? UI.yRel : UI.yLum;
      svg.appendChild(ly);

      /* 家族图例：左上角（HLG 曲线在低码值处贴近 0，这一块始终空着） */
      if (familyOn) {
        var legend = svgEl('g', { 'class': 'c-legend' });
        var rows = svgEl('g', {});
        curves.forEach(function (cv, ci) {
          var ry = sy(yMax) + 16 + ci * 13;
          rows.appendChild(svgEl('line', {
            x1: sx(0) + 8, y1: ry - 3.5, x2: sx(0) + 22, y2: ry - 3.5,
            stroke: HLG_FAMILY_COLORS[ci], 'stroke-width': cv.main ? 2.6 : 1.6
          }));
          var t = svgEl('text', { x: sx(0) + 27, y: ry, 'class': 'c-legend-t' });
          t.textContent = cv.lw + ' cd/m² · γ ' + OOTF.gamma(cv.lw).toFixed(2);
          rows.appendChild(t);
        });
        legend.appendChild(rows);
        svg.appendChild(legend);
        try {
          var bb = rows.getBBox();
          legend.insertBefore(svgEl('rect', {
            x: bb.x - 6, y: bb.y - 5, width: bb.width + 12, height: bb.height + 10, 'class': 'c-legend-bg'
          }), rows);
        } catch (e) { /* 量不到就不画底板，图例文字照常显示 */ }
      }

      var cross = svgEl('g', { 'class': 'c-cross', opacity: '0' });
      cross.appendChild(svgEl('line', { x1: 0, y1: sy(yMax), x2: 0, y2: bottom, 'class': 'c-crossline' }));
      var nDots = familyOn ? curves.length : 1;
      var dots = [];
      for (i = 0; i < nDots; i++) {
        var dot = svgEl('circle', { cx: 0, cy: 0, r: 3.4, 'class': 'c-crossdot' });
        if (familyOn) dot.setAttribute('fill', HLG_FAMILY_COLORS[i]);
        cross.appendChild(dot);
        dots.push(dot);
      }
      svg.appendChild(cross);
      geo.cross = cross;
      geo.dots = dots;
    }

    function hide() {
      tip.style.opacity = '0';
      if (geo) geo.cross.setAttribute('opacity', '0');
    }

    function onMove(ev) {
      if (!warning.hidden) return;
      if (!geo) return;
      var box = chart.getBoundingClientRect();
      var px = ev.clientX - box.left, py = ev.clientY - box.top;
      if (px < M.l || px > M.l + geo.plotW || py < M.t || py > M.t + geo.plotH) { hide(); return; }
      var xv = (px - M.l) / geo.plotW * geo.xMax;
      var p = geo.p;
      var V = geo.codeMode ? codeToSignal(xv, p) : xv;
      var cx = geo.sx(xv);
      geo.cross.setAttribute('opacity', '1');
      geo.cross.children[0].setAttribute('x1', cx);
      geo.cross.children[0].setAttribute('x2', cx);
      var rows = '';
      geo.curves.forEach(function (cv, ci) {
        var L = curveLum(p, cv, geo.familyRel, V);
        var dot = geo.dots[ci];
        if (dot) { dot.setAttribute('cx', cx); dot.setAttribute('cy', geo.sy(L)); }
        if (!geo.familyOn) return;
        rows += '<span class="c-tip-row"><span class="c-tip-k">' + cv.lw + ' cd/m²</span>' +
          (geo.familyRel ? (L * 100).toFixed(2) + '%' : L.toFixed(2) + ' cd/m²') + '</span>';
      });
      var head = geo.codeMode
        ? '<span class="c-tip-row"><span class="c-tip-k">' + UI.tipCode + '</span>' + Math.round(xv) + '</span>' +
          '<span class="c-tip-row"><span class="c-tip-k">' + UI.tipNorm + '</span>' + V.toFixed(3) + '</span>'
        : '<span class="c-tip-row"><span class="c-tip-k">' + UI.tipCode + '</span>' + V.toFixed(3) + '</span>';
      if (geo.familyOn) {
        tip.innerHTML = head + rows;
      } else {
        var L1 = curveLum(p, geo.curves[0], false, V);
        tip.innerHTML = head + '<span class="c-tip-row"><span class="c-tip-k">' + UI.tipLum + '</span>' + L1.toFixed(2) + ' cd/m²</span>';
      }
      tip.style.opacity = '1';
      var tw = tip.offsetWidth, th = tip.offsetHeight;
      var left = px + 16, top = py - th - 12;
      if (left + tw > box.width) left = px - tw - 16;
      if (top < 0) top = py + 18;
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }

    /* γ / β 读数与 HLG 专属控件的显隐统一收敛在这里，避免切换曲线时残留旧状态 */
    function syncControls() {
      var p = params();
      var isHlg = p.type === 'hlg';
      var familyOn = isHlg && p.family;
      /* 多峰值对比固定 L_B = 0，家族模式下黑位输入框不起作用，一并禁用 */
      if (lbInput) lbInput.disabled = (p.type !== 'bt1886' && !isHlg) || familyOn;
      if (lwInput) lwInput.disabled = p.type === 'pq';
      if (gInput) gInput.disabled = p.type !== 'custom';
      if (familyBox) {
        if (!isHlg) familyBox.checked = false;
        familyBox.disabled = !isHlg;
      }
      if (hlgGroup) hlgGroup.hidden = !isHlg;
      var valid = validateLevels(p);
      if (hlgReadout) hlgReadout.hidden = !isHlg || !valid;
      if (isHlg && hlgGammaOut) hlgGammaOut.textContent = OOTF.gamma(p.lw).toFixed(2);
      if (hlgBetaWrap) {
        var showBeta = isHlg && !familyOn && p.lb > 0;
        hlgBetaWrap.hidden = !showBeta;
        if (showBeta && hlgBetaOut) hlgBetaOut.textContent = OOTF.beta(p.lw, p.lb).toFixed(3);
      }
      if (familyAxisSel) {
        familyAxisSel.disabled = !familyOn;
        var faxis = familyAxisSel.closest('.c-eotf-fax');
        if (faxis) faxis.classList.toggle('is-off', !familyOn);
      }
      var codeMode = p.xmode === 'code';
      if (bitSel) bitSel.disabled = !codeMode;
      if (rangeSel) rangeSel.disabled = !codeMode;
      var xGroup = fig.querySelector('.c-eotf-group--x');
      if (xGroup) xGroup.classList.toggle('is-off', !codeMode);
    }

    [sel, xSel, bitSel, rangeSel, familyBox, familyAxisSel].forEach(function (el) {
      if (el) el.addEventListener('change', function () { syncControls(); draw(); hide(); });
    });
    [lwInput, lbInput, gInput].forEach(function (el) {
      /* 峰值白 / 黑位同时驱动 γ 与 β 读数，所以这里也要走一遍 syncControls */
      if (el) el.addEventListener('input', function () { syncControls(); draw(); });
    });
    /* 手动 γ 超出区间时曲线按钳位值画，离开输入框后把数值也写回钳位值，避免显示与曲线不一致 */
    if (gInput) gInput.addEventListener('change', function () {
      gInput.value = String(clampGamma(parseFloat(gInput.value)));
      syncControls();
      draw();
    });
    if (logBox) logBox.addEventListener('change', function () { draw(); });
    chart.addEventListener('mousemove', onMove);
    chart.addEventListener('mouseleave', hide);

    syncControls();
    draw();
    new ResizeObserver(function () { draw(); }).observe(chart);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
