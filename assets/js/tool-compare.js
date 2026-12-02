/* 色域比对：两个空间的 xy / CIE 1976 u′v′ 色域多边形、白点与面积；可叠 Pointer's Gamut。
   A / B 都可以选「自定义色域」：原色 + 白点由用户输入，色域取原色凸包。 */
(function () {
  'use strict';
  var host = document.querySelector('[data-compare]');
  if (!host) return;
  var cfg = JSON.parse(document.getElementById('compare-data').textContent);
  var spaces = cfg.spaces || [];
  if (!spaces.length) return;

  var isEn = cfg.lang === 'en';
  var CG = window.CustomGamut || null;
  var CM = window.ColourModels || null;
  var CUSTOM_SLUG = 'custom';
  var NONE_SLUG = 'none';
  var CUSTOM_TITLE = isEn ? 'Custom gamut' : '自定义色域';
  var PTR = cfg.pointer && cfg.pointer.hull && cfg.pointer.hull.length > 2 ? cfg.pointer : null;
  var COL_A = '#1f5f8b';
  var COL_B = '#b06a00';
  var COL_P = '#b03a4a';

  var svg = host.querySelector('svg');
  var table = host.querySelector('tbody');
  var thead = host.querySelector('thead tr');
  var diagButtons = host.querySelectorAll('[data-cmp-diag] button');
  var selA = document.getElementById('cmp-a');
  var selB = document.getElementById('cmp-b');
  var chkPtr = document.getElementById('cmp-pointer');
  var chkBg = document.getElementById('cmp-bg');
  var note = host.querySelector('.c-cmp-note');
  var legend = host.querySelector('.c-cmp-legend');
  var swapBtn = document.getElementById('cmp-swap');
  var btnSvg = document.getElementById('cmp-svg');
  var btnPng = document.getElementById('cmp-png');
  var customPanel = host.querySelector('[data-cmp-custom]');
  var customSlot = host.querySelector('[data-cmp-custom-slot]');
  var customRows = document.getElementById('cmp-custom-rows');
  var customStatus = host.querySelector('[data-cmp-custom-status]');
  var customN = document.getElementById('cmp-custom-n');
  var customPreset = document.getElementById('cmp-custom-wpreset');
  var customWx = document.getElementById('cmp-custom-wx');
  var customWy = document.getElementById('cmp-custom-wy');
  var customFrom = document.getElementById('cmp-custom-from');

  var C = window.Chart2D;
  var G = window.Geom2D;
  var clip = G.clipPolygon;
  var polyArea = G.polygonArea;
  var W = 640, H = 560, M = { l: 56, r: 24, t: 24, b: 48 };
  var S = null;

  /* ---------- 色度图投影（CIE 1931 xy / CIE 1976 u′v′） ----------

     xy → u′v′ 在 D(x, y) = -2x + 12y + 3 > 0 的半平面内是射影变换：
     直线段仍映射为直线段、绕序不变、凸性保持，所以原色多边形逐点映射后
     可直接交给 clipPolygon / polygonArea，无需加密采样。射影变换不保面积比，
     面积与占比必须在目标平面上重算，不能复用另一平面的结果。
     D ≤ 0 的点位于无穷远奇异线之外，u′v′ 平面里没有有限像，一律拒绝。 */
  var DIAG_XY = 'xy';
  var DIAG_UV = 'uv';
  var UV_EPS = 1e-3;
  var curDiag = DIAG_XY;

  function uvDen(p) { return -2 * p[0] + 12 * p[1] + 3; }

  function projectPoint(p, diag) {
    if (!p) return null;
    if (diag !== DIAG_UV) return [+p[0], +p[1]];
    if (!CM || !isFinite(p[0]) || !isFinite(p[1])) return null;
    if (!(uvDen(p) > UV_EPS)) return null;
    return CM.xyToUv(p[0], p[1]);
  }

  function projectList(pts, diag) {
    var out = [];
    for (var i = 0; i < pts.length; i++) {
      var q = projectPoint(pts[i], diag);
      if (!q) return null;
      out.push(q);
    }
    return out;
  }

  /* 返回 { ok, space }；uv 模式下任一顶点不可投影即 ok=false */
  function projectSpace(space, diag) {
    if (diag !== DIAG_UV) return { ok: true, space: space };
    var primaries = projectList(space.primaries, diag);
    var points = projectList(space.points || space.primaries, diag);
    var white = projectPoint(space.white, diag);
    if (!primaries || !points || !white) return { ok: false };
    return {
      ok: true,
      space: {
        slug: space.slug,
        title: space.title,
        custom: space.custom,
        primaries: primaries,
        points: points,
        white: white
      }
    };
  }

  var LOCUS_XY = (window.CIE1931_LOCUS || []).slice();
  var LOCUS_UV = CM ? projectList(LOCUS_XY, DIAG_UV) : null;
  var PTR_HULL_UV = PTR && CM ? projectList(PTR.hull, DIAG_UV) : null;

  function diagName() { return curDiag === DIAG_UV ? 'CIE 1976 u′v′' : 'CIE 1931 xy'; }

  function uvSingularMsg() {
    return isEn
      ? 'Primary or white point crosses the CIE 1976 u′v′ singularity (-2x + 12y + 3 ≤ 0); cannot project to u′v′.'
      : '原色或白点落在 CIE 1976 u′v′ 奇异半平面（-2x + 12y + 3 ≤ 0），无法投影到 u′v′';
  }

  function syncDiagButtons() {
    for (var i = 0; i < diagButtons.length; i++) {
      var on = diagButtons[i].getAttribute('data-diag') === curDiag;
      diagButtons[i].classList.toggle('is-on', on);
      diagButtons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  var WHITE_PRESETS = {
    d65: [0.3127, 0.3290],
    d50: [0.3457, 0.3585],
    dci: [0.3140, 0.3510],
    c: [0.31006, 0.31616]
  };

  var customDef = CG ? CG.defaultDef() : null;

  function pct(v) { return (v * 100).toFixed(1) + '%'; }
  function share(part, whole) { return whole > 0 ? pct(part / whole) : '—'; }

  /* ---------- 状态与空间解析 ---------- */

  function fillSelect(sel, allowNone) {
    if (allowNone) {
      var noneOpt = document.createElement('option');
      noneOpt.value = NONE_SLUG;
      noneOpt.textContent = isEn ? 'None' : '无';
      sel.appendChild(noneOpt);
    }
    spaces.forEach(function (s) {
      var o = document.createElement('option');
      o.value = s.slug;
      o.textContent = s.title;
      sel.appendChild(o);
    });
    if (!CG) return;
    var group = document.createElement('optgroup');
    group.label = isEn ? 'Custom' : '自定义';
    var o = document.createElement('option');
    o.value = CUSTOM_SLUG;
    o.textContent = isEn ? 'Custom gamut…' : '自定义色域…';
    group.appendChild(o);
    sel.appendChild(group);
  }
  fillSelect(selA, false);
  fillSelect(selB, true);

  function pick(slug, fallback) {
    return spaces.filter(function (s) { return s.slug === slug; })[0] ? slug : fallback;
  }
  var DEF_A = pick('primaries-srgb-rec709', spaces[0].slug);
  var DEF_B = pick('primaries-p3-d65', spaces[3] ? spaces[3].slug : spaces[1].slug);
  var selectable = spaces.map(function (s) { return s.slug; });
  if (CG) selectable = selectable.concat([CUSTOM_SLUG]);
  var selectableB = selectable.concat([NONE_SLUG]);
  var QS = window.ToolState ? {
    a: { type: 'string', values: selectable, default: DEF_A },
    b: { type: 'string', values: selectableB, default: DEF_B },
    ptr: { type: 'bool', default: true },
    mp: { type: 'string', default: CG ? CG.encode(CG.defaultDef()) : '' },
    diag: { type: 'string', values: [DIAG_XY, DIAG_UV], default: DIAG_XY },
    bg: { type: 'bool', default: false }
  } : null;
  var q = QS ? window.ToolState.parse(QS, window.location.search) : { a: DEF_A, b: DEF_B, ptr: true, mp: '', diag: DIAG_XY, bg: false };
  curDiag = q.diag === DIAG_UV ? DIAG_UV : DIAG_XY;
  if (CG && q.mp) {
    var initial = CG.decode(q.mp);
    if (validDef(initial)) customDef = initial;
  }
  /* 只带 a 的深链（条目页入口）如果恰好等于 B 的默认值，换一个 B，
     否则会变成「自己比自己」。显式带 b 的链接尊重用户选择。 */
  if (QS && !new URLSearchParams(window.location.search).has('b') && q.a === q.b) {
    q.b = q.a === DEF_A ? DEF_B : DEF_A;
    if (q.b === q.a) {
      var alt = spaces.filter(function (s) { return s.slug !== q.a; })[0];
      if (alt) q.b = alt.slug;
    }
  }
  selA.value = q.a;
  selB.value = q.b;
  if (chkPtr) chkPtr.checked = q.ptr;
  if (chkBg) chkBg.checked = q.bg;

  /* ---------- 自定义色域定义 ---------- */

  function customActive() {
    return !!CG && (selA.value === CUSTOM_SLUG || selB.value === CUSTOM_SLUG);
  }

  function spaceOf(slug) {
    if (slug === CUSTOM_SLUG && CG) {
      var hull = CG.convexHull(customDef.primaries);
      if (hull.length < 3 || !(polyArea(hull) > 1e-10)) return null;
      return {
        slug: CUSTOM_SLUG,
        title: CUSTOM_TITLE,
        primaries: hull,
        points: customDef.primaries,
        white: customDef.white,
        custom: true
      };
    }
    return spaces.filter(function (s) { return s.slug === slug; })[0] || null;
  }

  /* URL 里的自定义定义可能来自手改或旧链接：退化三角形直接回落默认定义 */
  function validDef(def) {
    if (!def || !CG) return false;
    var hull = CG.convexHull(def.primaries);
    return hull.length >= 3 && polyArea(hull) > 1e-10;
  }

  function num(text) {
    var s = String(text == null ? '' : text).trim().replace(',', '.');
    if (!s) return NaN;
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }

  function centroid(primaries) {
    var sx = 0, sy = 0;
    primaries.forEach(function (p) { sx += p[0]; sy += p[1]; });
    return [sx / primaries.length, sy / primaries.length];
  }

  /* 读面板并校验；返回 { primaries, white, hull, area, inside } 或 { error } */
  function readCustom() {
    if (!CG || !customRows) return { error: isEn ? 'Custom gamut unavailable' : '自定义色域不可用' };
    var rows = customRows.querySelectorAll('.c-cmp-custom-pri');
    var primaries = [];
    for (var i = 0; i < rows.length; i++) {
      var ix = rows[i].querySelector('[data-x]');
      var iy = rows[i].querySelector('[data-y]');
      var x = num(ix && ix.value);
      var y = num(iy && iy.value);
      if (!isFinite(x)) return { error: isEn ? 'Row ' + (i + 1) + ': x is not a number' : '第 ' + (i + 1) + ' 行：x 不是数字' };
      if (!isFinite(y)) return { error: isEn ? 'Row ' + (i + 1) + ': y is not a number' : '第 ' + (i + 1) + ' 行：y 不是数字' };
      if (Math.abs(x) > CG.LIMIT || Math.abs(y) > CG.LIMIT) {
        return { error: isEn ? 'Row ' + (i + 1) + ': coordinate outside ±' + CG.LIMIT
          : '第 ' + (i + 1) + ' 行：坐标超出 ±' + CG.LIMIT };
      }
      primaries.push([x, y]);
    }
    var wx = num(customWx && customWx.value);
    var wy = num(customWy && customWy.value);
    if (!isFinite(wx)) return { error: isEn ? 'White x is not a number' : '白点 x 不是数字' };
    if (!isFinite(wy)) return { error: isEn ? 'White y is not a number' : '白点 y 不是数字' };
    if (Math.abs(wx) > CG.LIMIT || Math.abs(wy) > CG.LIMIT) {
      return { error: isEn ? 'White point outside ±' + CG.LIMIT : '白点坐标超出 ±' + CG.LIMIT };
    }
    if (!(wy > 0)) return { error: isEn ? 'White y must be greater than 0' : '白点 y 必须大于 0' };
    var hull = CG.convexHull(primaries);
    var area = hull.length >= 3 ? polyArea(hull) : 0;
    if (!(area > 1e-10)) {
      return { error: isEn ? 'Primaries are collinear or coincident; no gamut' : '原色共线或重合，无法构成色域' };
    }
    return {
      primaries: primaries,
      white: [wx, wy],
      hull: hull,
      area: area,
      inside: CG.polygonContains(hull, [wx, wy])
    };
  }

  function statusFor(r) {
    if (!customStatus) return;
    var uv = curDiag === DIAG_UV;
    var area = r.area;
    if (uv) {
      var hullUv = projectList(r.hull, DIAG_UV);
      var whiteUv = projectPoint(r.white, DIAG_UV);
      if (!hullUv || !whiteUv) { setCustomError(uvSingularMsg()); return; }
      area = polyArea(hullUv);
    }
    var parts = [];
    parts.push(isEn ? r.primaries.length + ' primaries' : r.primaries.length + ' 原色');
    if (r.hull.length !== r.primaries.length) {
      parts.push(isEn ? r.hull.length + ' on hull' : '边界 ' + r.hull.length + ' 顶点');
    }
    parts.push((uv ? (isEn ? 'u′v′ area ' : 'u′v′ 面积 ') : (isEn ? 'xy area ' : 'xy 面积 ')) + pct(area));
    parts.push(r.inside ? (isEn ? 'white inside' : '白点在色域内')
      : (isEn ? '⚠ white outside gamut' : '⚠ 白点不在色域内'));
    customStatus.textContent = parts.join(' · ');
    customStatus.className = 'c-cmp-custom-status' + (r.inside ? '' : ' is-warn');
  }

  function setCustomError(msg) {
    if (!customStatus) return;
    customStatus.textContent = msg;
    customStatus.className = 'c-cmp-custom-status is-error';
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

  /* 每行：序号 + x + y；行数变化时保留已有输入 */
  function renderCustomRows(primaries) {
    if (!customRows) return;
    customRows.innerHTML = '';
    primaries.forEach(function (p, i) {
      var row = document.createElement('label');
      row.className = 'c-cmp-custom-pri';
      var idx = document.createElement('span');
      idx.className = 'c-cmp-custom-idx';
      idx.textContent = 'P' + (i + 1);
      var ix = document.createElement('input');
      ix.type = 'text';
      ix.setAttribute('inputmode', 'decimal');
      ix.setAttribute('data-x', '1');
      ix.value = Number(p[0]).toFixed(4);
      ix.setAttribute('aria-label', 'P' + (i + 1) + ' x');
      var iy = document.createElement('input');
      iy.type = 'text';
      iy.setAttribute('inputmode', 'decimal');
      iy.setAttribute('data-y', '1');
      iy.value = Number(p[1]).toFixed(4);
      iy.setAttribute('aria-label', 'P' + (i + 1) + ' y');
      row.appendChild(idx);
      row.appendChild(ix);
      row.appendChild(iy);
      customRows.appendChild(row);
      ix.addEventListener('input', onCustomInput);
      iy.addEventListener('input', onCustomInput);
    });
  }

  function renderPanel(def) {
    if (!def) return;
    if (customN) customN.value = String(Math.max(3, Math.min(8, def.primaries.length)));
    renderCustomRows(def.primaries);
    if (customWx) customWx.value = Number(def.white[0]).toFixed(4);
    if (customWy) customWy.value = Number(def.white[1]).toFixed(4);
    if (customPreset) customPreset.value = matchPreset(def.white);
    var r = {
      primaries: def.primaries,
      white: def.white,
      hull: CG.convexHull(def.primaries),
      area: polyArea(CG.convexHull(def.primaries)),
      inside: false
    };
    r.inside = CG.polygonContains(r.hull, def.white);
    statusFor(r);
  }

  function customSlotLabel() {
    var slots = [];
    if (selA.value === CUSTOM_SLUG) slots.push('A');
    if (selB.value === CUSTOM_SLUG) slots.push('B');
    if (!slots.length) return CUSTOM_TITLE;
    if (isEn) {
      return CUSTOM_TITLE + ' (' + slots.join(' and ') +
        (slots.length > 1 ? ', same primaries' : '') + ')';
    }
    return CUSTOM_TITLE + '（' + slots.join('、') +
      (slots.length > 1 ? '，共用同一组原色' : '') + '）';
  }

  function syncCustomPanel(force) {
    if (!customPanel) return;
    var active = customActive();
    var wasHidden = customPanel.hidden;
    customPanel.hidden = !active;
    if (!active) return;
    if (customSlot) customSlot.textContent = customSlotLabel();
    if (force || wasHidden) renderPanel(customDef);
  }

  function onCustomInput() {
    if (!CG) return;
    var r = readCustom();
    if (r.error) { setCustomError(r.error); return; }
    customDef = { primaries: r.primaries.map(function (p) { return p.slice(); }), white: r.white.slice() };
    if (customPreset) customPreset.value = matchPreset(r.white);
    statusFor(r);
    draw();
    persist();
  }

  /* ---------- 绘图与表格 ---------- */

  function cell(tr, text, cls) {
    var td = document.createElement('td');
    td.textContent = text;
    if (cls) td.className = cls;
    tr.appendChild(td);
    return td;
  }
  function swatchCell(tr, color, label) {
    var td = document.createElement('td');
    if (color) {
      var dot = document.createElement('span');
      dot.className = 'c-cmp-dot';
      dot.style.background = color;
      td.appendChild(dot);
    }
    td.appendChild(document.createTextNode(label));
    tr.appendChild(td);
    return td;
  }
  function row() {
    var tr = document.createElement('tr');
    table.appendChild(tr);
    return tr;
  }

  function header(showPtr, hasB) {
    thead.innerHTML = '';
    var uv = curDiag === DIAG_UV;
    var ths = [isEn ? 'Space' : '空间',
      uv ? (isEn ? 'Area in u′v′' : 'u′v′ 面积') : (isEn ? 'Area in xy' : 'xy 面积'),
      isEn ? 'White' : '白点'];
    if (showPtr) ths.push(isEn ? 'Pointer coverage' : 'Pointer 覆盖率');
    if (hasB) ths.push(isEn ? 'Overlap' : '交集');
    ths.forEach(function (text) {
      var th = document.createElement('th');
      th.textContent = text;
      thead.appendChild(th);
    });
  }

  function renderLegend(a, b, showPtr) {
    if (!legend) return;
    legend.innerHTML = '';
    function item(color, label, kind) {
      var span = document.createElement('span');
      span.className = 'c-cmp-legend-item';
      span.setAttribute('role', 'listitem');
      var key = document.createElement('span');
      key.className = 'c-cmp-key' + (kind ? ' c-cmp-key--' + kind : '');
      key.style.setProperty('--c', color);
      key.setAttribute('aria-hidden', 'true');
      span.appendChild(key);
      span.appendChild(document.createTextNode(label));
      legend.appendChild(span);
    }
    item(COL_A, 'A · ' + a.title);
    if (b) item(COL_B, 'B · ' + b.title);
    if (showPtr) item(COL_P, PTR.title, 'dash');
    if (b) item('#333', isEn ? 'Overlap' : '交集', 'dot');
  }

  /* space 与 hull 都必须是当前色度图平面上的坐标 */
  function pointerCoverage(space, hull) {
    var inter = polyArea(clip(space.primaries, hull));
    return {
      ofPointer: inter / polyArea(hull),
      inside: inter / polyArea(space.primaries)
    };
  }

  function pointerNote() {
    if (curDiag === DIAG_UV) {
      return isEn
        ? "Pointer's Gamut: real surface colours (CIE 1931 2° observer, CIE illuminant C) projected onto CIE 1976 u′v′; data after Pointer (1980)."
        : "Pointer's Gamut：CIE 1931 2° 观察者、CIE C 光源下的表面色在 CIE 1976 u′v′ 上的投影；数据来自 Pointer (1980)。";
    }
    return isEn
      ? "Pointer's Gamut: real surface colours (CIE 1931 2° observer, CIE illuminant C) projected onto xy; data after Pointer (1980)."
      : "Pointer's Gamut：CIE 1931 2° 观察者、CIE C 光源下的表面色在 xy 上的投影；数据来自 Pointer (1980)。";
  }

  function backgroundNote() {
    return isEn
      ? 'Chromaticity background is an indicative sRGB preview (negatives clamped, max-normalised); colours outside sRGB show approximate hue only.'
      : '马蹄形背景为 sRGB 示意着色（负值截断并按最大通道归一化），超 sRGB 区域仅作色相方位参考。';
  }

  /* 底部说明按开关显示：Pointer 与背景着色各自一段，两句都开时分两行 */
  function renderNote(showPtr, showBg) {
    if (!note) return;
    note.hidden = !showPtr && !showBg;
    note.textContent = '';
    var parts = [];
    if (showPtr) parts.push(pointerNote());
    if (showBg) parts.push(backgroundNote());
    parts.forEach(function (text, i) {
      if (i) note.appendChild(document.createElement('br'));
      note.appendChild(document.createTextNode(text));
    });
  }

  /* ---------- 马蹄形示意着色位图 ----------

     离屏 canvas 只在开关首次打开、且当前色度图还没缓存时生成一次：位图坐标是
     光谱轨迹自身的包围盒，与视口无关，所以切换 A/B、极端虚原色或缩放视口时
     只需按新比例尺改 <image> 的位置与尺寸，不必重算像素。 */
  var FILL_PX = 320;
  var fillCache = { xy: null, uv: null };

  function getLocusFill(diag, locus) {
    if (fillCache[diag]) return fillCache[diag];
    if (!C || !C.chromaticityToSrgb || !C.locusBounds) return null;
    var bounds = C.locusBounds(locus);
    if (!bounds) return null;
    var canvas = document.createElement('canvas');
    canvas.width = FILL_PX;
    canvas.height = FILL_PX;
    var ctx = canvas.getContext ? canvas.getContext('2d') : null;
    if (!ctx || !ctx.createImageData) return null;
    var img = ctx.createImageData(FILL_PX, FILL_PX);
    var spanX = bounds.maxX - bounds.minX;
    var spanY = bounds.maxY - bounds.minY;
    for (var py = 0; py < FILL_PX; py++) {
      var v = bounds.maxY - (py + 0.5) / FILL_PX * spanY;
      for (var px = 0; px < FILL_PX; px++) {
        var u = bounds.minX + (px + 0.5) / FILL_PX * spanX;
        var rgb = C.chromaticityToSrgb(u, v, diag, CM);
        var o = (py * FILL_PX + px) * 4;
        if (!rgb) { img.data[o + 3] = 0; continue; }
        img.data[o] = rgb[0];
        img.data[o + 1] = rgb[1];
        img.data[o + 2] = rgb[2];
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    var href;
    try { href = canvas.toDataURL('image/png'); } catch (e) { return null; }
    if (!href) return null;
    fillCache[diag] = { href: href, bounds: bounds };
    return fillCache[diag];
  }

  function drawSpace(space, color, width) {
    if (!space.custom) {
      C.addTriangle(svg, S, space, color, width);
      return;
    }
    C.addPolygon(svg, S, space.primaries, color, width, { fillOpacity: 0.12 });
    space.points.forEach(function (p) {
      svg.appendChild(C.el('circle', { cx: S.sx(p[0]), cy: S.sy(p[1]), r: 2.6, fill: color }));
    });
    var w = space.white;
    svg.appendChild(C.el('circle', {
      cx: S.sx(w[0]), cy: S.sy(w[1]), r: 3, fill: 'none', stroke: color, 'stroke-width': 1.5
    }));
  }

  function draw() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var a = spaceOf(selA.value);
    var hasB = selB.value !== NONE_SLUG;
    var b = hasB ? spaceOf(selB.value) : null;
    if (!a || (hasB && !b)) return;
    var uv = curDiag === DIAG_UV;
    var pa = projectSpace(a, curDiag);
    var pb = b ? projectSpace(b, curDiag) : null;
    if (!pa.ok || (pb && !pb.ok)) {
      /* 自定义原色跨奇异线：宁可不画，也不画畸变多边形 */
      setCustomError(uvSingularMsg());
      thead.innerHTML = '';
      table.innerHTML = '';
      if (legend) legend.innerHTML = '';
      if (note) note.hidden = true;
      var fail = C.el('text', { x: W / 2, y: H / 2, 'font-size': 12, 'text-anchor': 'middle', fill: COL_P });
      fail.textContent = uvSingularMsg();
      svg.appendChild(fail);
      svg.setAttribute('aria-label', diagName() + ' · ' + (isEn ? 'cannot project' : '无法投影'));
      return;
    }
    a = pa.space;
    b = pb ? pb.space : null;
    var locus = uv ? LOCUS_UV : LOCUS_XY;
    var ptrHull = uv ? PTR_HULL_UV : (PTR ? PTR.hull : null);
    var showPtr = !!(PTR && ptrHull && chkPtr && chkPtr.checked);
    var showBg = !!(chkBg && chkBg.checked);
    renderNote(showPtr, showBg);
    svg.setAttribute('aria-label', (isEn ? 'Gamut comparison (' + diagName() + '): '
      : '色域比对（' + diagName() + '）：') + a.title + (b ? ' / ' + b.title : ''));

    var inter = b ? clip(a.primaries, b.primaries) : [];
    var interArea = inter.length > 2 ? polyArea(inter) : 0;
    var areaA = polyArea(a.primaries);
    var areaB = b ? polyArea(b.primaries) : 0;

    /* 视口随所选色域自适应：光谱轨迹 + 两侧原色/白点全部纳入，x/y 同一像素密度 */
    var pts = (locus || []).slice();
    pts = pts.concat(a.points || a.primaries);
    if (b) pts = pts.concat(b.points || b.primaries);
    if (a.white) pts.push(a.white);
    if (b && b.white) pts.push(b.white);
    var dom = C.computeDomain(pts, W, H, M, { locus: locus });
    S = C.makeScales(W, H, M, dom);

    var fill = null;
    if (showBg) {
      var cachedFill = getLocusFill(curDiag, locus);
      if (cachedFill) {
        fill = { href: cachedFill.href, bounds: cachedFill.bounds, clipId: 'cmp-locus-clip', opacity: 0.45 };
      }
    }
    C.addLocus(svg, S, locus, fill);
    C.addGrid(svg, S, W, H, M, dom, { xLabel: uv ? 'u′' : 'x', yLabel: uv ? 'v′' : 'y' });
    if (showPtr) C.addPolygon(svg, S, ptrHull, COL_P, 2, { fillOpacity: 0.07, dash: '6 4' });
    if (b) drawSpace(b, COL_B, 1.5);
    drawSpace(a, COL_A, 2);
    if (b && inter.length > 2) {
      C.addPolygon(svg, S, inter, '#333', 1.2, { fillOpacity: 0, dash: '1 3' });
    }

    renderLegend(a, b, showPtr);
    header(showPtr, !!b);
    table.innerHTML = '';

    var pairs = [[a, COL_A, 'A']];
    if (b) pairs.push([b, COL_B, 'B']);
    pairs.forEach(function (pair) {
      var tr = row();
      var nameTd = swatchCell(tr, pair[1], pair[2] + ' · ' + pair[0].title);
      if (pair[0].custom) {
        var sub = document.createElement('span');
        sub.className = 'c-cmp-sub';
        sub.textContent = (isEn ? pair[0].points.length + ' primaries, custom input'
          : pair[0].points.length + ' 原色，自定义输入');
        nameTd.appendChild(sub);
      }
      cell(tr, pct(polyArea(pair[0].primaries)));
      cell(tr, pair[0].white[0].toFixed(4) + ', ' + pair[0].white[1].toFixed(4));
      if (showPtr) {
        var cov = pointerCoverage(pair[0], ptrHull);
        var td = document.createElement('td');
        td.textContent = pct(cov.ofPointer);
        var sub2 = document.createElement('span');
        sub2.className = 'c-cmp-sub';
        sub2.textContent = isEn
          ? ' (' + pct(cov.inside) + ' inside)'
          : '（自身 ' + pct(cov.inside) + ' 在内）';
        td.appendChild(sub2);
        tr.appendChild(td);
      }
      if (b) cell(tr, '—', 'c-cmp-na');
    });

    if (showPtr) {
      var trP = row();
      swatchCell(trP, COL_P, PTR.title);
      cell(trP, pct(polyArea(ptrHull)));
      cell(trP, isEn ? 'C illuminant' : 'C 光源');
      cell(trP, '100.0%');
      if (b) cell(trP, '—', 'c-cmp-na');
    }

    if (b) {
      var trI = row();
      cell(trI, isEn ? 'Overlap' : '交集');
      cell(trI, '—', 'c-cmp-na');
      cell(trI, '—', 'c-cmp-na');
      if (showPtr) cell(trI, '—', 'c-cmp-na');
      var tdI = cell(trI, pct(interArea));
      var subI = document.createElement('span');
      subI.className = 'c-cmp-sub';
      subI.textContent = isEn
        ? share(interArea, areaA) + ' of A · ' + share(interArea, areaB) + ' of B'
        : '占 A ' + share(interArea, areaA) + ' · 占 B ' + share(interArea, areaB);
      tdI.appendChild(subI);
    }
    labelCells();

    /* 自定义面板面积随当前平面重算（含 uv 奇异线拦截） */
    if (customActive() && customStatus) {
      var cur = readCustom();
      if (!cur.error) statusFor(cur);
    }
  }

  function labelCells() {
    var labels = [];
    for (var i = 0; i < thead.children.length; i++) labels.push(thead.children[i].textContent.trim());
    var rows = table.querySelectorAll('tr');
    for (var r = 0; r < rows.length; r++) {
      for (var c = 0; c < rows[r].children.length; c++) {
        rows[r].children[c].setAttribute('data-label', labels[c] || '');
      }
    }
  }

  function state() {
    return {
      a: selA.value,
      b: selB.value,
      ptr: chkPtr ? chkPtr.checked : true,
      mp: customActive() && CG ? CG.encode(customDef) : '',
      diag: curDiag,
      bg: chkBg ? chkBg.checked : false
    };
  }

  function persist() {
    if (QS) window.ToolState.write(QS, state());
  }

  function syncSwap() {
    if (swapBtn) swapBtn.disabled = selB.value === NONE_SLUG;
  }

  function apply(next) {
    selA.value = next.a;
    selB.value = next.b;
    if (chkPtr) chkPtr.checked = next.ptr;
    if (chkBg) chkBg.checked = next.bg;
    curDiag = next.diag === DIAG_UV ? DIAG_UV : DIAG_XY;
    syncDiagButtons();
    syncSwap();
    if (CG && next.mp) {
      var d = CG.decode(next.mp);
      if (validDef(d)) customDef = d;
    }
    syncCustomPanel(true);
    draw();
  }

  function changed() {
    syncSwap();
    syncCustomPanel();
    draw();
    persist();
  }

  function inlineStyles(source, clone) {
    var src = source.querySelectorAll('*');
    var dst = clone.querySelectorAll('*');
    var props = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-opacity', 'stroke-width',
      'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family',
      'font-size', 'font-weight', 'font-style', 'letter-spacing', 'text-anchor', 'dominant-baseline'];
    for (var i = 0; i < src.length && i < dst.length; i++) {
      /* <defs> / <clipPath> 里的节点只定义几何：给它们套 computed style 会污染导出裁切 */
      if (src[i].closest && src[i].closest('defs')) continue;
      var cs = window.getComputedStyle(src[i]);
      var style = '';
      for (var j = 0; j < props.length; j++) {
        var v = cs.getPropertyValue(props[j]);
        if (props[j] === 'font-family') v = 'sans-serif';
        if (v && v !== 'normal' && v !== 'auto') style += props[j] + ':' + v + ';';
      }
      if (style) dst[i].setAttribute('style', style);
    }
  }

  function fileName() {
    var name = 'gamut-compare-' + selA.value;
    if (selB.value !== NONE_SLUG) name += '-vs-' + selB.value;
    return name + (curDiag === DIAG_UV ? '-uv' : '');
  }

  function svgString() {
    var a = spaceOf(selA.value);
    var hasB = selB.value !== NONE_SLUG;
    var b = hasB ? spaceOf(selB.value) : null;
    var clone = svg.cloneNode(true);
    inlineStyles(svg, clone);
    clone.removeAttribute('class');
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', W);
    clone.setAttribute('height', H);
    clone.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    var title = C.el('title', {});
    title.textContent = (isEn ? 'Gamut comparison (' + diagName() + '): '
      : '色域比对（' + diagName() + '）：') +
      (a ? a.title : selA.value) + (hasB ? ' / ' + (b ? b.title : selB.value) : '');
    clone.insertBefore(title, clone.firstChild);
    var bg = C.el('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff' });
    clone.insertBefore(bg, clone.firstChild);
    var headBg = C.el('rect', { x: 0, y: 0, width: W, height: 18, fill: '#fff' });
    clone.appendChild(headBg);
    var head = C.el('text', { x: M.l, y: 14, 'font-size': 11, 'font-family': 'sans-serif', fill: '#444' });
    head.appendChild(document.createTextNode(diagName() + ' · '));
    var ta = C.el('tspan', { fill: COL_A });
    ta.textContent = 'A';
    head.appendChild(ta);
    head.appendChild(document.createTextNode(': ' + (a ? a.title : selA.value)));
    if (hasB) {
      head.appendChild(document.createTextNode(' · '));
      var tb = C.el('tspan', { fill: COL_B });
      tb.textContent = 'B';
      head.appendChild(tb);
      head.appendChild(document.createTextNode(': ' + (b ? b.title : selB.value)));
    }
    clone.appendChild(head);
    var showPtr = !!(PTR && chkPtr && chkPtr.checked);
    if (showPtr || hasB) {
      var foot = C.el('text', { x: W - M.r, y: H - 3, 'font-size': 9, 'text-anchor': 'end', 'font-family': 'sans-serif', fill: '#777' });
      if (showPtr) {
        var tp = C.el('tspan', { fill: COL_P });
        tp.textContent = PTR ? PTR.title : "Pointer's Gamut";
        foot.appendChild(tp);
        foot.appendChild(document.createTextNode(hasB ? ' dashed · ' : ' dashed'));
      }
      if (hasB) {
        var to = C.el('tspan', { fill: '#333' });
        to.textContent = isEn ? 'Overlap' : '交集';
        foot.appendChild(to);
        foot.appendChild(document.createTextNode(isEn ? ' dotted' : ' 虚线'));
      }
      clone.appendChild(foot);
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
  }

  function save(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function exportSvg() {
    save(new Blob([svgString()], { type: 'image/svg+xml;charset=utf-8' }), fileName() + '.svg');
  }

  function exportPng() {
    var url = URL.createObjectURL(new Blob([svgString()], { type: 'image/svg+xml;charset=utf-8' }));
    var img = new Image();
    img.onload = function () {
      try {
        var scale = 2;
        var canvas = document.createElement('canvas');
        canvas.width = W * scale;
        canvas.height = H * scale;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(function (blob) {
          if (blob) save(blob, fileName() + '.png');
          URL.revokeObjectURL(url);
        }, 'image/png');
      } catch (e) {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = function () { URL.revokeObjectURL(url); };
    img.src = url;
  }

  /* ---------- 控件 ---------- */

  if (CG && customN) {
    customN.addEventListener('change', function () {
      var r = readCustom();
      var base = r.error ? customDef : { primaries: r.primaries, white: r.white };
      var prim = base.primaries.map(function (p) { return p.slice(); });
      var n = Math.max(3, Math.min(8, parseInt(customN.value, 10) || 3));
      while (prim.length < n) prim.push(centroid(prim));
      customDef = { primaries: prim.slice(0, n), white: base.white.slice() };
      renderPanel(customDef);
      draw();
      persist();
    });
  }
  if (CG && customPreset) {
    customPreset.addEventListener('change', function () {
      var p = WHITE_PRESETS[customPreset.value];
      if (!p) return;
      if (customWx) customWx.value = p[0].toFixed(4);
      if (customWy) customWy.value = p[1].toFixed(4);
      onCustomInput();
    });
  }
  if (CG && customWx) customWx.addEventListener('input', onCustomInput);
  if (CG && customWy) customWy.addEventListener('input', onCustomInput);
  if (CG && customFrom) {
    customFrom.addEventListener('change', function () {
      var s = spaces.filter(function (x) { return x.slug === customFrom.value; })[0];
      customFrom.value = '';
      if (!s) return;
      customDef = {
        primaries: s.primaries.map(function (p) { return p.slice(); }),
        white: (s.white || CG.defaultDef().white).slice()
      };
      renderPanel(customDef);
      draw();
      persist();
    });
  }

  if (swapBtn) {
    swapBtn.addEventListener('click', function () {
      if (selB.value === NONE_SLUG) return;
      var a = selA.value;
      selA.value = selB.value;
      selB.value = a;
      syncSwap();
      syncCustomPanel();
      draw();
      persist();
    });
  }
  if (btnSvg) btnSvg.addEventListener('click', exportSvg);
  if (btnPng) btnPng.addEventListener('click', exportPng);

  for (var bi = 0; bi < diagButtons.length; bi++) {
    (function (btn) {
      btn.addEventListener('click', function () {
        var d = btn.getAttribute('data-diag');
        if (d === curDiag) return;
        curDiag = d === DIAG_UV ? DIAG_UV : DIAG_XY;
        syncDiagButtons();
        syncCustomPanel();
        draw();
        persist();
      });
    })(diagButtons[bi]);
  }

  selA.addEventListener('change', changed);
  selB.addEventListener('change', changed);
  if (chkPtr) chkPtr.addEventListener('change', changed);
  if (chkBg) chkBg.addEventListener('change', changed);
  window.addEventListener('popstate', function () {
    if (QS) apply(window.ToolState.parse(QS, window.location.search));
  });

  syncDiagButtons();
  syncSwap();
  syncCustomPanel();
  draw();
})();
