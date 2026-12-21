/* 变换代码生成器界面：所有控件收敛到一个 applyState()，生成结果只来自 TransformCodegen。
   状态与 URL 同步的字段见 SCHEMA 注释；自定义原色用 CustomGamut 的编码串携带。 */
(function () {
  'use strict';
  var host = document.querySelector('[data-tgen]');
  if (!host) return;
  var raw = document.getElementById('tgen-data');
  if (!raw) return;

  var cfg = JSON.parse(raw.textContent);
  var TA = window.TransferAnalytic;
  var G = window.TransformCodegen;
  var CG = window.CustomGamut;
  var TS = window.ToolState;
  if (!TA || !G) return;

  var lang = cfg.lang === 'en' ? 'en' : 'zh';
  var S = cfg.strings || {};
  var EN = lang === 'en';

  /* ---------------- 空间与曲线清单 ---------------- */
  var spaces = (cfg.spaces || []).filter(function (s) { return s.matrix && s.primaries && (s.category === 'Scene Referred' || s.category === 'Display Referred'); });
  var bySlug = {};
  spaces.forEach(function (s) { bySlug[s.slug] = s; });

  var DEFAULT_TF = {
    'apple-log': 'apple-log', 'apple-log2': 'apple-log2',
    'arri-logc3': 'arri-logc3', 'arri-logc4': 'arri-logc4',
    'blackmagic-film-gen5': 'blackmagic-film-gen5',
    'canon-cinema-gamut-log3': 'canon-log3', 'canon-cinema-gamut-log2': 'canon-log2',
    'canon-cinema-gamut-log1': 'canon-log1', 'canon-p3-log2': 'canon-log2',
    'canon-p3-log1': 'canon-log1', 'canon-rec2020-log3': 'canon-log3',
    'dji-dlog': 'dji-dlog', 'flog': 'flog', 'flog2': 'flog2',
    'fujifilm-flog2c': 'fujifilm-flog2c', 'nikon-nlog': 'nikon-nlog',
    'vlog': 'vlog', 'log3g10': 'log3g10', 'red-logfilm': 'red-logfilm',
    'sony-slog': 'sony-slog', 'sony-slog2': 'sony-slog2', 'slog3': 'slog3',
    'sony-slog3-venice': 'slog3', 'slog3-cine': 'slog3',
    'sony-slog3-cine-venice': 'slog3',
    'oppo-log': 'oppo-log', 'oppo-log2': 'oppo-log2', 'xiaomi-milog': 'xiaomi-milog',
    'aces2065-1': 'linear', 'acescg': 'linear', 'acescc': 'acescc', 'acescct': 'acescct',
    'davinci-intermediate': 'davinci-intermediate',
    'tlog-egamut': 'tlog-egamut', 'tlog-egamut2': 'tlog-egamut',
    'primaries-srgb-rec709': 'srgb', 'primaries-rec2020': 'pq',
    'primaries-p3-d65': 'bt1886', 'primaries-p3-dci': 'bt1886',
    'primaries-adobe-rgb': 'power', 'primaries-prophoto': 'power',
    'primaries-apple-rgb': 'power', 'primaries-colormatch-rgb': 'power',
    'primaries-smpte-c': 'bt1886', 'primaries-pal-ebu': 'bt1886',
    'primaries-ntsc-1953': 'power',
    'cinity-rgb-d65': 'cinity-log'
  };

  var CURVES = TA.list();
  var CURVES_FULL = CURVES.concat([{ id: 'custom-log', label: { zh: '通用分段对数（自定义）', en: 'Generic piecewise log (custom)' }, kind: 'scene', group: 'custom', arity: 1 }]);
  var byTf = {};
  CURVES_FULL.forEach(function (c) { byTf[c.id] = c; });

  var GROUP_NAMES = {
    camera: { zh: '相机 Log', en: 'Camera log' },
    aces: { zh: 'ACES', en: 'ACES' },
    working: { zh: '工作空间', en: 'Working spaces' },
    broadcast: { zh: '广电 OETF', en: 'Broadcast OETF' },
    neutral: { zh: '线性', en: 'Linear' },
    display: { zh: '显示 EOTF', en: 'Display EOTF' },
    custom: { zh: '自定义', en: 'Custom' }
  };
  var SPACE_GROUP = {
    camera: { zh: '相机色域', en: 'Camera gamuts' },
    aces: { zh: 'ACES', en: 'ACES' },
    working: { zh: '工作空间', en: 'Working spaces' },
    'display-gamut': { zh: '显示原色', en: 'Display primaries' },
    film: { zh: '胶片', en: 'Film' }
  };

  var WHITE_PRESETS = {
    D65: [0.3127, 0.3290],
    D60: [0.32168, 0.33767],
    D50: [0.3457, 0.3585],
    'P3-DCI': [0.314, 0.351],
    C: [0.31006, 0.31616],
    E: [1 / 3, 1 / 3]
  };

  var PARAM_DEFAULTS = {
    lw: 100, lb: 0, gamma: 2.4, ei: 800,
    cut: 0.010591, a: 5.555556, b: 0.052272, c: 0.24719,
    d: 0.385537, e: 5.367655, f: 0.092809, base: 10
  };

  /* ---------------- 元素 ---------------- */
  function panel(side) { return host.querySelector('.c-tgen-panel[data-side="' + side + '"]'); }
  var els = {};
  ['src', 'dst'].forEach(function (side) {
    var p = panel(side);
    els[side] = {
      panel: p,
      modes: p.querySelectorAll('.c-tgen-mode button'),
      preset: p.querySelector('.c-tgen-preset'),
      custom: p.querySelector('.c-tgen-custom'),
      gamut: p.querySelector('.c-tgen-gamut'),
      tf: p.querySelector('.c-tgen-tf'),
      params: p.querySelector('.c-tgen-params'),
      cname: p.querySelector('.c-tgen-cname'),
      primx: p.querySelectorAll('.c-tgen-primx'),
      primy: p.querySelectorAll('.c-tgen-primy'),
      wpreset: p.querySelector('.c-tgen-wpreset'),
      wx: p.querySelector('.c-tgen-wx'),
      wy: p.querySelector('.c-tgen-wy'),
      ctf: p.querySelector('.c-tgen-ctf'),
      cparams: p.querySelector('.c-tgen-cparams'),
      ckind: p.querySelector('.c-tgen-ckind')
    };
  });
  var ui = {
    fmt: host.querySelectorAll('.c-tgen-fmt button'),
    cat: host.querySelector('.c-tgen-cat'),
    prec: host.querySelector('.c-tgen-prec'),
    clamp: host.querySelector('.c-tgen-clamp'),
    warn: host.querySelector('.c-tgen-warn'),
    matrix: host.querySelector('.c-tgen-matrix tbody'),
    matrixNote: host.querySelector('.c-tgen-matrixnote'),
    samples: host.querySelector('.c-tgen-samples tbody'),
    code: host.querySelector('.c-tgen-code'),
    filename: host.querySelector('.c-tgen-filename'),
    fltNote: host.querySelector('.c-tgen-fltnote'),
    swap: host.querySelector('.c-tgen-swap'),
    copy: host.querySelector('.c-tgen-copy'),
    download: host.querySelector('.c-tgen-download')
  };

  /* ---------------- 状态 ---------------- */
  function defaultSide(slug, tf) {
    return {
      mode: 'preset',
      slug: slug,
      tf: tf,
      params: objectAssign({}, PARAM_DEFAULTS),
      custom: {
        name: 'Custom',
        primaries: [[0.64, 0.33], [0.30, 0.60], [0.15, 0.06]],
        white: [0.3127, 0.3290],
        tf: 'linear',
        params: objectAssign({}, PARAM_DEFAULTS),
        kind: 'scene'
      }
    };
  }
  function objectAssign(target) {
    for (var i = 1; i < arguments.length; i++) {
      var src = arguments[i];
      if (!src) continue;
      Object.keys(src).forEach(function (k) { target[k] = src[k]; });
    }
    return target;
  }

  var state = {
    fmt: 'ctl',
    cat: 'bradford',
    prec: 9,
    clamp: 'none',
    src: defaultSide('arri-logc4', 'arri-logc4'),
    dst: defaultSide('acescg', 'linear')
  };
  var filenameDirty = false;

  /* ---------------- 下拉填充 ---------------- */
  function addOpt(sel, value, text) {
    var o = document.createElement('option');
    o.value = value;
    o.textContent = text;
    sel.appendChild(o);
  }
  function addGroup(sel, text) {
    var g = document.createElement('optgroup');
    g.label = text;
    sel.appendChild(g);
    return g;
  }
  function addGroupOpt(g, value, text) {
    var o = document.createElement('option');
    o.value = value;
    o.textContent = text;
    g.appendChild(o);
  }
  function labelOf(entry) {
    return EN ? (entry.label.en || entry.label.zh) : entry.label.zh;
  }

  ['src', 'dst'].forEach(function (side) {
    var e = els[side];
    var groups = {};
    spaces.forEach(function (s) {
      var kind = s.kind || 'camera';
      var gname = (SPACE_GROUP[kind] || { zh: kind, en: kind })[lang];
      if (!groups[kind]) groups[kind] = addGroup(e.gamut, gname);
      addGroupOpt(groups[kind], s.slug, s.title);
    });

    [e.tf, e.ctf].forEach(function (sel) {
      var gs = {};
      CURVES_FULL.forEach(function (c) {
        var gname = (GROUP_NAMES[c.group] || { zh: c.group, en: c.group })[lang];
        if (!gs[c.group]) gs[c.group] = addGroup(sel, gname);
        addGroupOpt(gs[c.group], c.id, labelOf(c) + (c.id === 'hlg' ? ' · 3ch' : ''));
      });
    });

    addOpt(e.wpreset, 'D65', 'D65');
    addOpt(e.wpreset, 'D60', 'D60 (ACES)');
    addOpt(e.wpreset, 'D50', 'D50');
    addOpt(e.wpreset, 'P3-DCI', 'P3-DCI');
    addOpt(e.wpreset, 'E', 'E');
    addOpt(e.wpreset, 'custom', EN ? 'Custom' : '自定义');
  });

  /* ---------------- 参数面板 ---------------- */
  function paramKeys(tfId, kind) {
    switch (tfId) {
      case 'linear': return kind === 'display' ? ['lw'] : [];
      case 'srgb': case 'cinity-log': return ['lw'];
      case 'power': return ['gamma', 'lw'];
      case 'bt1886': return ['lw', 'lb'];
      case 'hlg': return ['lw', 'lb'];
      case 'arri-logc3': return ['ei'];
      case 'custom-log': return ['cut', 'a', 'b', 'c', 'd', 'e', 'f', 'base'];
      default: return [];
    }
  }
  function paramLabel(key) {
    var map = {
      lw: S.lw, lb: S.lb, gamma: S.gamma, ei: S.ei,
      cut: S.cut, a: S.a, b: S.b, c: S.c, d: S.d, e: S.e, f: S.f, base: S.base
    };
    return map[key] || key;
  }

  function buildParams(box, tfId, kind, params) {
    box.innerHTML = '';
    var keys = paramKeys(tfId, kind);
    if (!keys.length) return;
    keys.forEach(function (key) {
      var l = document.createElement('label');
      l.className = 'c-cvt-param';
      l.appendChild(document.createTextNode(paramLabel(key) + ' '));
      var input;
      if (key === 'ei') {
        input = document.createElement('select');
        Object.keys(cfg.logc || {}).sort(function (a, b) { return +a - +b; }).forEach(function (ei) {
          addOpt(input, ei, 'EI ' + ei);
        });
      } else {
        input = document.createElement('input');
        input.type = 'number';
        input.step = key === 'lw' || key === 'lb' ? '10' : '0.0001';
        if (key === 'ei') input.min = '1';
      }
      input.className = 'c-tgen-param';
      input.setAttribute('data-key', key);
      input.value = String(params[key]);
      input.addEventListener('input', function () {
        params[key] = key === 'ei' ? parseInt(input.value, 10) : parseFloat(input.value);
        applyState();
      });
      input.addEventListener('change', function () {
        params[key] = key === 'ei' ? parseInt(input.value, 10) : parseFloat(input.value);
        applyState();
      });
      l.appendChild(input);
      if (key === 'lw' || key === 'lb') l.appendChild(document.createTextNode(' cd/m²'));
      box.appendChild(l);
    });
    if (tfId === 'custom-log') {
      /* 接缝提示：两段在 cut 处不连续时给出非阻断提醒 + 一键对齐 e / f */
      var hint = document.createElement('p');
      hint.className = 'c-tgen-gap';
      box.appendChild(hint);
      var align = document.createElement('button');
      align.type = 'button';
      align.className = 'c-btn c-tgen-align';
      align.textContent = EN ? 'Align e, f (C0)' : '对齐 e、f（C⁰）';
      align.addEventListener('click', function () {
        var params = box.__ownerParams;
        if (!params) return;
        var cut = params.cut, a = params.a, b = params.b, c = params.c,
          d = params.d, e = params.e, base = params.base;
        var target = c * Math.log(a * cut + b) / Math.log(base) + d;
        params.f = target - e * cut;
        syncForm();
        applyState();
      });
      box.appendChild(align);
    }
  }

  function buildSideParams(side) {
    var e = els[side];
    var st = state[side];
    if (st.mode === 'preset') {
      buildParams(e.params, st.tf, kindOfSlug(st.slug), st.params);
      e.params.__ownerParams = st.params;
    } else {
      buildParams(e.cparams, st.custom.tf, st.custom.kind, st.custom.params);
      e.cparams.__ownerParams = st.custom.params;
    }
  }
  function kindOfSlug(slug) {
    var s = bySlug[slug];
    return s && s.category === 'Display Referred' ? 'display' : 'scene';
  }

  /* ---------------- 渲染 ---------------- */
  function syncForm() {
    ui.fmt.forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-fmt') === state.fmt); });
    ui.cat.value = state.cat;
    ui.prec.value = String(state.prec);
    ui.clamp.value = state.clamp;
    ui.fltNote.hidden = state.fmt !== 'fltransform';

    ['src', 'dst'].forEach(function (side) {
      var e = els[side];
      var st = state[side];
      e.modes.forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-mode') === st.mode); });
      e.preset.hidden = st.mode !== 'preset';
      e.custom.hidden = st.mode !== 'custom';
      if (st.mode === 'preset') {
        e.gamut.value = st.slug;
        e.tf.value = st.tf;
      } else {
        e.cname.value = st.custom.name;
        st.custom.primaries.forEach(function (p, i) {
          e.primx[i].value = String(p[0]);
          e.primy[i].value = String(p[1]);
        });
        e.wx.value = String(st.custom.white[0]);
        e.wy.value = String(st.custom.white[1]);
        e.ckind.value = st.custom.kind;
        e.ctf.value = st.custom.tf;
        var match = 'custom';
        Object.keys(WHITE_PRESETS).forEach(function (k) {
          var w = WHITE_PRESETS[k];
          if (Math.abs(w[0] - st.custom.white[0]) < 1e-6 && Math.abs(w[1] - st.custom.white[1]) < 1e-6) match = k;
        });
        e.wpreset.value = match;
      }
    });
    buildSideParams('src');
    buildSideParams('dst');
  }

  function sideSpec(side) {
    var st = state[side];
    if (st.mode === 'preset') {
      var s = bySlug[st.slug];
      if (!s) return null;
      var p = objectAssign({}, st.params);
      p.logcEI = cfg.logc || null;
      return {
        mode: 'preset',
        slug: s.slug,
        name: s.title,
        kind: kindOfSlug(st.slug),
        primaries: s.primaries,
        white: s.white,
        whiteName: s.whiteName,
        matrix: s.matrix,
        tf: st.tf,
        tfParams: p
      };
    }
    var c = st.custom;
    var cp = objectAssign({}, c.params);
    cp.kind = c.kind;
    cp.logcEI = cfg.logc || null;
    var tf = c.tf || 'linear';
    return {
      mode: 'custom',
      slug: '',
      name: c.name || S.customName,
      kind: c.kind,
      primaries: c.primaries,
      white: c.white,
      whiteName: whiteNameOf(c.white),
      matrix: null,
      tf: tf,
      tfParams: cp
    };
  }
  function whiteNameOf(w) {
    var name = '';
    Object.keys(WHITE_PRESETS).forEach(function (k) {
      var p = WHITE_PRESETS[k];
      if (Math.abs(p[0] - w[0]) < 1e-6 && Math.abs(p[1] - w[1]) < 1e-6) name = k;
    });
    return name;
  }

  function applyState() {
    var srcSpec = sideSpec('src');
    var dstSpec = sideSpec('dst');
    if (!srcSpec || !dstSpec) return;
    var spec = {
      format: state.fmt,
      src: srcSpec,
      dst: dstSpec,
      cat: state.cat,
      options: {
        precision: state.prec,
        clampOutput: state.clamp === 'out'
      }
    };
    var res = G.generate(spec);

    /* 告警 */
    ui.warn.hidden = true;
    ui.warn.textContent = '';
    var messages = [];
    if (!res.ok) {
      messages.push(res.error === 'degenerate_primaries' ? S.degenerate : (S.unknownTf || 'error'));
    } else {
      res.warnings.forEach(function (w) { messages.push(EN ? w.en : w.zh); });
    }
    if (messages.length) {
      ui.warn.hidden = false;
      ui.warn.textContent = messages.join('；');
    }
    if (!res.ok) {
      ui.matrix.innerHTML = '';
      ui.samples.innerHTML = '';
      ui.code.textContent = '';
      ui.matrixNote.textContent = '';
      writeUrl();
      return;
    }

    /* 矩阵 */
    ui.matrix.innerHTML = '';
    for (var r = 0; r < 3; r++) {
      var tr = document.createElement('tr');
      for (var c = 0; c < 3; c++) {
        var td = document.createElement('td');
        td.textContent = res.matrix[r * 3 + c].toFixed(state.prec);
        tr.appendChild(td);
      }
      ui.matrix.appendChild(tr);
    }
    ui.matrixNote.textContent = res.isIdentityMatrix ? S.identity
      : res.catApplied ? ''
        : (state.cat === 'none'
          ? (EN ? 'No chromatic adaptation (disabled).' : '未做白点适应（已选择不做）。')
          : (EN ? 'White points match, no chromatic adaptation needed.' : '两端白点相同，无需白点适应。'));

    /* 测试点 */
    ui.samples.innerHTML = '';
    var names = { black: S.black, grey18: S.grey18, white: S.white };
    res.samples.forEach(function (s) {
      var tr = document.createElement('tr');
      var th = document.createElement('th');
      th.textContent = names[s.id] || s.id;
      tr.appendChild(th);
      [s.input, s.output].forEach(function (arr) {
        var td = document.createElement('td');
        td.textContent = arr.map(function (v) { return (+v).toFixed(5); }).join(', ');
        tr.appendChild(td);
      });
      ui.samples.appendChild(tr);
    });

    /* 自定义分段对数的接缝提示 */
    ['src', 'dst'].forEach(function (side) {
      var st = state[side];
      var isCustomLog = st.mode === 'preset'
        ? st.tf === 'custom-log'
        : st.custom.tf === 'custom-log';
      var box = st.mode === 'preset' ? els[side].params : els[side].cparams;
      var hint = box.querySelector('.c-tgen-gap');
      var align = box.querySelector('.c-tgen-align');
      if (!isCustomLog || !hint) return;
      var p = box.__ownerParams;
      var entry = TA.byId('custom-log');
      var c = entry.continuity.call(entry, p);
      var gapAbs = Math.abs(c.gap);
      hint.textContent = (EN
        ? 'Discontinuity at cut: ' + c.gap.toExponential(2)
        : 'cut 处两段相差 ' + c.gap.toExponential(2));
      hint.classList.toggle('is-bad', gapAbs > 1e-6);
      if (align) align.hidden = gapAbs <= 1e-6;
    });

    /* 代码与文件名 */
    ui.code.textContent = res.code;
    if (!filenameDirty) ui.filename.value = res.filename;

    writeUrl();
  }

  /* ---------------- URL 同步 ---------------- */
  var DEF = {
    fmt: 'ctl', cat: 'bradford', prec: 9, clamp: 'none',
    src: 'arri-logc4', stf: 'arri-logc4',
    dst: 'acescg', dtf: 'linear',
    smode: 'preset', dmode: 'preset',
    sc: '', dc: '', sctf: 'linear', dctf: 'linear',
    sk: 'scene', dk: 'scene',
    slw: 100, slb: 0, sgamma: 2.4, sei: 800,
    dlw: 100, dlb: 0, dgamma: 2.4, dei: 800
  };
  var gamutValues = spaces.map(function (s) { return s.slug; });
  var tfValues = CURVES_FULL.map(function (c) { return c.id; });
  var SCHEMA = {
    fmt: { type: 'string', values: ['ctl', 'dctl', 'fltransform'], default: DEF.fmt },
    cat: { type: 'string', values: ['bradford', 'cat02', 'cat16', 'von-kries', 'sharp', 'none'], default: DEF.cat },
    prec: { type: 'string', values: ['6', '9', '12'], default: String(DEF.prec) },
    clamp: { type: 'string', values: ['none', 'out'], default: DEF.clamp },
    src: { type: 'string', values: gamutValues, default: DEF.src },
    stf: { type: 'string', values: tfValues, default: DEF.stf },
    dst: { type: 'string', values: gamutValues, default: DEF.dst },
    dtf: { type: 'string', values: tfValues, default: DEF.dtf },
    smode: { type: 'string', values: ['preset', 'custom'], default: DEF.smode },
    dmode: { type: 'string', values: ['preset', 'custom'], default: DEF.dmode },
    sc: { type: 'string', default: DEF.sc },
    dc: { type: 'string', default: DEF.dc },
    sctf: { type: 'string', values: tfValues, default: DEF.sctf },
    dctf: { type: 'string', values: tfValues, default: DEF.dctf },
    sk: { type: 'string', values: ['scene', 'display'], default: DEF.sk },
    dk: { type: 'string', values: ['scene', 'display'], default: DEF.dk },
    slw: { type: 'number', default: DEF.slw, min: 1, max: 10000 },
    slb: { type: 'number', default: DEF.slb, min: 0, max: 10000 },
    sgamma: { type: 'number', default: DEF.sgamma, min: 0.05, max: 10 },
    sei: { type: 'number', default: DEF.sei, min: 1, max: 100000 },
    dlw: { type: 'number', default: DEF.dlw, min: 1, max: 10000 },
    dlb: { type: 'number', default: DEF.dlb, min: 0, max: 10000 },
    dgamma: { type: 'number', default: DEF.dgamma, min: 0.05, max: 10 },
    dei: { type: 'number', default: DEF.dei, min: 1, max: 100000 }
  };

  function writeUrl() {
    if (!TS) return;
    var out = {
      fmt: state.fmt, cat: state.cat, prec: String(state.prec), clamp: state.clamp,
      src: state.src.slug, stf: state.src.tf, dst: state.dst.slug, dtf: state.dst.tf,
      smode: state.src.mode, dmode: state.dst.mode,
      /* 自定义定义只在自定义模式下写进 URL，默认状态保持干净 */
      sc: (CG && state.src.mode === 'custom') ? CG.encode({ primaries: state.src.custom.primaries, white: state.src.custom.white }) : '',
      dc: (CG && state.dst.mode === 'custom') ? CG.encode({ primaries: state.dst.custom.primaries, white: state.dst.custom.white }) : '',
      sctf: state.src.custom.tf, dctf: state.dst.custom.tf,
      sk: state.src.custom.kind, dk: state.dst.custom.kind,
      slw: state.src.params.lw, slb: state.src.params.lb,
      sgamma: state.src.params.gamma, sei: state.src.params.ei,
      dlw: state.dst.params.lw, dlb: state.dst.params.lb,
      dgamma: state.dst.params.gamma, dei: state.dst.params.ei
    };
    try { TS.write(SCHEMA, out); } catch (e) { /* file:// 下 location 不可写也照常工作 */ }
  }

  function readUrl() {
    if (!TS) return;
    var s = TS.parse(SCHEMA, window.location.search);
    state.fmt = s.fmt;
    state.cat = s.cat;
    state.prec = parseInt(s.prec, 10);
    state.clamp = s.clamp;
    if (bySlug[s.src]) { state.src.slug = s.src; state.src.tf = s.stf; }
    if (bySlug[s.dst]) { state.dst.slug = s.dst; state.dst.tf = s.dtf; }
    state.src.mode = s.smode;
    state.dst.mode = s.dmode;
    /* 只有目的地是已知空间时才采纳这条曲线，避免空格子空间配一条不存在的曲线 */
    state.src.params.lw = s.slw; state.src.params.lb = s.slb;
    state.src.params.gamma = s.sgamma; state.src.params.ei = s.sei;
    state.dst.params.lw = s.dlw; state.dst.params.lb = s.dlb;
    state.dst.params.gamma = s.dgamma; state.dst.params.ei = s.dei;
    if (s.sc && CG) {
      var def = CG.decode(s.sc);
      if (def) { state.src.custom.primaries = def.primaries; state.src.custom.white = def.white; }
    }
    if (s.dc && CG) {
      var def2 = CG.decode(s.dc);
      if (def2) { state.dst.custom.primaries = def2.primaries; state.dst.custom.white = def2.white; }
    }
    state.src.custom.tf = s.sctf;
    state.dst.custom.tf = s.dctf;
    state.src.custom.kind = s.sk;
    state.dst.custom.kind = s.dk;
  }

  /* ---------------- 事件 ---------------- */
  ui.fmt.forEach(function (b) {
    b.addEventListener('click', function () {
      state.fmt = b.getAttribute('data-fmt');
      syncForm();
      applyState();
    });
  });
  ui.cat.addEventListener('change', function () { state.cat = ui.cat.value; applyState(); });
  ui.prec.addEventListener('change', function () { state.prec = parseInt(ui.prec.value, 10); applyState(); });
  ui.clamp.addEventListener('change', function () { state.clamp = ui.clamp.value; applyState(); });

  ['src', 'dst'].forEach(function (side) {
    var e = els[side];
    e.modes.forEach(function (b) {
      b.addEventListener('click', function () {
        state[side].mode = b.getAttribute('data-mode');
        syncForm();
        applyState();
      });
    });
    e.gamut.addEventListener('change', function () {
      state[side].slug = e.gamut.value;
      var def = DEFAULT_TF[(bySlug[e.gamut.value] || {}).baseSlug || e.gamut.value];
      state[side].tf = def || 'linear';
      if (def === 'power') {
        state[side].params.gamma = e.gamut.value === 'primaries-prophoto' ? 1.8 : 563 / 256;
      }
      syncForm();
      applyState();
    });
    e.tf.addEventListener('change', function () {
      state[side].tf = e.tf.value;
      syncForm();
      applyState();
    });
    e.ctf.addEventListener('change', function () {
      state[side].custom.tf = e.ctf.value;
      syncForm();
      applyState();
    });
    e.ckind.addEventListener('change', function () {
      state[side].custom.kind = e.ckind.value;
      syncForm();
      applyState();
    });
    e.cname.addEventListener('input', function () {
      state[side].custom.name = e.cname.value;
      applyState();
    });
    e.primx.forEach(function (inp) {
      inp.addEventListener('input', function () { readPrimaries(side); });
    });
    e.primy.forEach(function (inp) {
      inp.addEventListener('input', function () { readPrimaries(side); });
    });
    e.wpreset.addEventListener('change', function () {
      var v = e.wpreset.value;
      if (v !== 'custom' && WHITE_PRESETS[v]) {
        state[side].custom.white = WHITE_PRESETS[v].slice();
        syncForm();
      }
      applyState();
    });
    [e.wx, e.wy].forEach(function (inp) {
      inp.addEventListener('input', function () {
        var x = parseFloat(e.wx.value), y = parseFloat(e.wy.value);
        if (isFinite(x) && isFinite(y)) state[side].custom.white = [x, y];
        applyState();
      });
    });
  });

  function readPrimaries(side) {
    var e = els[side];
    var prim = [];
    for (var i = 0; i < 3; i++) {
      var x = parseFloat(e.primx[i].value), y = parseFloat(e.primy[i].value);
      prim.push([isFinite(x) ? x : 0, isFinite(y) ? y : 0]);
    }
    state[side].custom.primaries = prim;
    applyState();
  }

  if (ui.swap) {
    ui.swap.addEventListener('click', function () {
      var tmp = state.src;
      state.src = state.dst;
      state.dst = tmp;
      filenameDirty = false;
      syncForm();
      applyState();
    });
  }
  if (ui.copy) {
    ui.copy.addEventListener('click', function () {
      var text = ui.code.textContent;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          var old = ui.copy.textContent;
          ui.copy.textContent = S.copied;
          setTimeout(function () { ui.copy.textContent = old; }, 1500);
        }, function () { window.alert(S.copyFail); });
      } else {
        window.alert(S.copyFail);
      }
    });
  }
  if (ui.download) {
    ui.download.addEventListener('click', function () {
      var blob = new Blob([ui.code.textContent + '\n'], { type: 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = ui.filename.value || 'transform.txt';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });
  }
  if (ui.filename) {
    ui.filename.addEventListener('input', function () { filenameDirty = true; });
  }

  /* ---------------- 初始 ---------------- */
  readUrl();
  syncForm();
  applyState();
})();
