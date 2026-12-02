/* 共用 2D xy 图元：比例、网格、光谱轨迹、色域三角形 */
(function (root) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';

  function el(name, attrs) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  /* 域对象 { x0, x1, y0, y1 }；也接受旧签名 (x0, x1)，此时 x/y 共用同一范围 */
  function normalizeDom(domOrX0, maybeX1) {
    if (domOrX0 && typeof domOrX0 === 'object') {
      return { x0: +domOrX0.x0, x1: +domOrX0.x1, y0: +domOrX0.y0, y1: +domOrX0.y1 };
    }
    var x0 = +domOrX0, x1 = +maybeX1;
    return { x0: x0, x1: x1, y0: x0, y1: x1 };
  }

  function makeScales(W, H, M, domOrX0, maybeX1) {
    var d = normalizeDom(domOrX0, maybeX1);
    var plotW = W - M.l - M.r;
    var plotH = H - M.t - M.b;
    return {
      sx: function (x) { return M.l + (x - d.x0) / (d.x1 - d.x0) * plotW; },
      sy: function (y) { return H - M.b - (y - d.y0) / (d.y1 - d.y0) * plotH; }
    };
  }

  /* 光谱轨迹缺失时的兜底包围盒（CIE 1931 xy 的近似范围） */
  var LOCUS_FALLBACK = [[0, 0], [0.74, 0], [0.74, 0.84], [0, 0.84]];

  /* 由点集算等比自适应视口：光谱轨迹始终在内，四周留白，x/y 同一像素密度。
     opts.locus 可显式传入光谱轨迹；缺省读 window.CIE1931_LOCUS。 */
  function computeDomain(points, W, H, M, opts) {
    opts = opts || {};
    var locus = opts.locus || root.CIE1931_LOCUS;
    var pts = locus && locus.length >= 3 ? locus.slice() : LOCUS_FALLBACK.slice();
    (points || []).forEach(function (p) {
      if (!p) return;
      var x = +p[0], y = +p[1];
      if (isFinite(x) && isFinite(y)) pts.push([x, y]);
    });

    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    pts.forEach(function (p) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    });
    if (!isFinite(minX)) return { x0: 0, x1: 0.8, y0: 0, y1: 0.8 };

    var pad = Math.max(0.06, 0.05 * Math.max(maxX - minX, maxY - minY));
    var bx0 = minX - pad, bx1 = maxX + pad;
    var by0 = minY - pad, by1 = maxY + pad;

    var plotW = W - M.l - M.r;
    var plotH = H - M.t - M.b;
    var spanX = bx1 - bx0, spanY = by1 - by0;
    var scale = Math.min(plotW / spanX, plotH / spanY);
    var domW = plotW / scale;
    var domH = plotH / scale;
    var cx = (bx0 + bx1) / 2;
    var cy = (by0 + by1) / 2;
    return {
      x0: cx - domW / 2,
      x1: cx + domW / 2,
      y0: cy - domH / 2,
      y1: cy + domH / 2
    };
  }

  var NICE_STEPS = [0.1, 0.2, 0.25, 0.5, 1];

  /* 让每维网格线不超过 12 条；跨度更大时退回 1 */
  function niceStep(span) {
    span = Math.abs(+span);
    if (!isFinite(span) || span <= 0) return NICE_STEPS[0];
    for (var i = 0; i < NICE_STEPS.length; i++) {
      if (span / NICE_STEPS[i] <= 12) return NICE_STEPS[i];
    }
    return 1;
  }

  function tickLabel(v, step) {
    if (Math.abs(v) < 1e-9) v = 0;
    if (step === 0.25) return String(Math.round(v * 100) / 100);
    return v.toFixed(1);
  }

  /* domOrX0 为域对象时，maybeX1 可以是 step（旧签名），也可以是
     { step, xLabel, yLabel }（新签名）；x/y 轴名默认 'x' / 'y'。 */
  function addGrid(svg, s, W, H, M, domOrX0, maybeX1, maybeStep) {
    var dom, step, xLabel = 'x', yLabel = 'y';
    if (domOrX0 && typeof domOrX0 === 'object') {
      dom = normalizeDom(domOrX0);
      if (maybeX1 && typeof maybeX1 === 'object') {
        step = maybeX1.step;
        if (maybeX1.xLabel != null) xLabel = String(maybeX1.xLabel);
        if (maybeX1.yLabel != null) yLabel = String(maybeX1.yLabel);
      } else {
        step = maybeX1;
      }
    } else {
      dom = normalizeDom(domOrX0, maybeX1);
      step = maybeStep;
    }
    if (!(step > 0)) step = niceStep(Math.max(dom.x1 - dom.x0, dom.y1 - dom.y0));

    var x0 = dom.x0, x1 = dom.x1, y0 = dom.y0, y1 = dom.y1;

    for (var i = Math.ceil((x0 - 1e-9) / step); i * step <= x1 + 1e-9; i++) {
      var vx = Math.abs(i * step) < 1e-9 ? 0 : i * step;
      svg.appendChild(el('line', { x1: s.sx(vx), y1: s.sy(y0), x2: s.sx(vx), y2: s.sy(y1), stroke: '#eee' }));
      var tx = el('text', { x: s.sx(vx), y: s.sy(y0) + 16, 'font-size': 10, fill: '#999', 'text-anchor': 'middle' });
      tx.textContent = tickLabel(vx, step);
      svg.appendChild(tx);
    }
    for (var j = Math.ceil((y0 - 1e-9) / step); j * step <= y1 + 1e-9; j++) {
      var vy = Math.abs(j * step) < 1e-9 ? 0 : j * step;
      svg.appendChild(el('line', { x1: s.sx(x0), y1: s.sy(vy), x2: s.sx(x1), y2: s.sy(vy), stroke: '#eee' }));
      var ty = el('text', { x: s.sx(x0) - 8, y: s.sy(vy) + 3, 'font-size': 10, fill: '#999', 'text-anchor': 'end' });
      ty.textContent = tickLabel(vy, step);
      svg.appendChild(ty);
    }
    if (x0 < 0 && x1 > 0) {
      svg.appendChild(el('line', { x1: s.sx(0), y1: s.sy(y0), x2: s.sx(0), y2: s.sy(y1), stroke: '#d4d4d4' }));
    }
    if (y0 < 0 && y1 > 0) {
      svg.appendChild(el('line', { x1: s.sx(x0), y1: s.sy(0), x2: s.sx(x1), y2: s.sy(0), stroke: '#d4d4d4' }));
    }

    svg.appendChild(el('line', { x1: s.sx(x0), y1: s.sy(y0), x2: s.sx(x1), y2: s.sy(y0), stroke: '#bbb' }));
    svg.appendChild(el('line', { x1: s.sx(x0), y1: s.sy(y0), x2: s.sx(x0), y2: s.sy(y1), stroke: '#bbb' }));
    var lx = el('text', { x: s.sx((x0 + x1) / 2), y: H - 12, 'font-size': 11, fill: '#666', 'text-anchor': 'middle' });
    lx.textContent = xLabel;
    svg.appendChild(lx);
    var ly = el('text', { x: 14, y: s.sy((y0 + y1) / 2), 'font-size': 11, fill: '#666', 'text-anchor': 'middle',
      transform: 'rotate(-90 14 ' + s.sy((y0 + y1) / 2) + ')' });
    ly.textContent = yLabel;
    svg.appendChild(ly);
  }

  /* ---------- 色度 → sRGB 示意色 ----------

     口径：xyy / uvy（Y = 1）→ XYZ → 线性 sRGB → 负值截断 → 最大通道归一化
     → sRGB OETF → 8-bit。归一化抹掉了亮度，超 sRGB 的色度只保留色相方位，
     所以这是「示意预览」，不是可复现的颜色读数（与 colour-science 的画法一致）。 */
  function srgbEncode(v) {
    if (!(v > 0)) return 0;
    return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  }

  /* c1/c2 是 xy 或 u′v′；mode 为 'xy'（默认）或 'uv'；models 缺省取 root.ColourModels。
     返回 [r, g, b]（0–255 整数），色度未定义或非有限时返回 null。 */
  function chromaticityToSrgb(c1, c2, mode, models) {
    var M = models || root.ColourModels;
    if (!M || !M.xyyToXyz || !M.uvyToXyz || !M.xyzToLinearSrgb) return null;
    if (!isFinite(c1) || !isFinite(c2)) return null;
    if (!(c2 > 1e-6)) return null;   /* y 或 v′ 非正时色度无定义 */
    var xyz = mode === 'uv' ? M.uvyToXyz([c1, 1, c2]) : M.xyyToXyz([c1, c2, 1]);
    if (!xyz || !isFinite(xyz[0]) || !isFinite(xyz[1]) || !isFinite(xyz[2])) return null;
    var lin = M.xyzToLinearSrgb(xyz);
    var r = lin[0] > 0 ? lin[0] : 0;
    var g = lin[1] > 0 ? lin[1] : 0;
    var b = lin[2] > 0 ? lin[2] : 0;
    var m = Math.max(r, Math.max(g, b));
    if (!(m > 0)) return null;
    var enc = M.encodeSrgb || srgbEncode;
    return [
      Math.round(255 * enc(r / m)),
      Math.round(255 * enc(g / m)),
      Math.round(255 * enc(b / m))
    ];
  }

  /* 光谱轨迹包围盒：给离屏色块定一个世界坐标范围，返回 null 表示退化 */
  function locusBounds(locus) {
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    (locus || []).forEach(function (p) {
      if (!p || !isFinite(p[0]) || !isFinite(p[1])) return;
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    });
    if (!isFinite(minX) || !(maxX > minX) || !(maxY > minY)) return null;
    return { minX: minX, maxX: maxX, minY: minY, maxY: maxY };
  }

  /* customLocus：调用方已投影好的轨迹（如 CIE 1976 u′v′）；缺省读 window.CIE1931_LOCUS。
     fillOpts { href, bounds, clipId, opacity } 用于把离屏色块按轨迹裁切后铺在马蹄形内；
     不传时保持灰底多边形。 */
  function addLocus(svg, s, customLocus, fillOpts) {
    var locus = customLocus && customLocus.length >= 3 ? customLocus : root.CIE1931_LOCUS;
    if (!locus || locus.length < 3) return;
    var pts = locus.map(function (p) { return s.sx(p[0]) + ',' + s.sy(p[1]); }).join(' ');
    var b = fillOpts && fillOpts.href ? fillOpts.bounds : null;
    var w = b ? s.sx(b.maxX) - s.sx(b.minX) : 0;
    var h = b ? s.sy(b.minY) - s.sy(b.maxY) : 0;
    if (!(w > 0) || !(h > 0)) {
      svg.appendChild(el('polygon', { points: pts, fill: '#f2f2f2', stroke: '#d8d8d8', 'stroke-width': 1 }));
      return;
    }
    var clipId = fillOpts.clipId || 'chart2d-locus-clip';
    var defs = el('defs', {});
    var clip = el('clipPath', { id: clipId });
    clip.appendChild(el('polygon', { points: pts }));
    defs.appendChild(clip);
    svg.appendChild(defs);
    svg.appendChild(el('image', {
      href: fillOpts.href,
      x: s.sx(b.minX), y: s.sy(b.maxY),
      width: w, height: h,
      preserveAspectRatio: 'none',
      'clip-path': 'url(#' + clipId + ')',
      opacity: fillOpts.opacity == null ? 1 : fillOpts.opacity
    }));
    svg.appendChild(el('polygon', { points: pts, fill: 'none', stroke: '#c8c8c8', 'stroke-width': 1 }));
  }

  function addPolygon(svg, s, points, color, width, opts) {
    opts = opts || {};
    var pts = points.map(function (p) { return s.sx(p[0]) + ',' + s.sy(p[1]); }).join(' ');
    var attrs = {
      points: pts, fill: color, 'fill-opacity': opts.fillOpacity == null ? 0.08 : opts.fillOpacity,
      stroke: color, 'stroke-width': width
    };
    if (opts.dash) attrs['stroke-dasharray'] = opts.dash;
    svg.appendChild(el('polygon', attrs));
  }

  function addTriangle(svg, s, space, color, width) {
    var pts = space.primaries.map(function (p) { return s.sx(p[0]) + ',' + s.sy(p[1]); }).join(' ');
    svg.appendChild(el('polygon', { points: pts, fill: color, 'fill-opacity': 0.12, stroke: color, 'stroke-width': width }));
    space.primaries.forEach(function (p) {
      svg.appendChild(el('circle', { cx: s.sx(p[0]), cy: s.sy(p[1]), r: 3, fill: color }));
    });
    var w = space.white;
    svg.appendChild(el('circle', { cx: s.sx(w[0]), cy: s.sy(w[1]), r: 3, fill: 'none', stroke: color, 'stroke-width': 1.5 }));
  }

  var api = {
    el: el,
    makeScales: makeScales,
    computeDomain: computeDomain,
    niceStep: niceStep,
    chromaticityToSrgb: chromaticityToSrgb,
    locusBounds: locusBounds,
    addGrid: addGrid,
    addLocus: addLocus,
    addTriangle: addTriangle,
    addPolygon: addPolygon
  };
  root.Chart2D = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
