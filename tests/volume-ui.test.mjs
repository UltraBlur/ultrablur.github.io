/* 色体积前端控制器事件级自检（Node DOM/WebGL mock）：
   覆盖 B 手填/退化拦截、C 分享链接往返与冷启动、D 透视双指缩放、E 单次应用、
   F 缓存与按需调度/dt 旋转、以及图例/说明/键盘交互。
   运行：node tests/volume-ui.test.mjs */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fails.push(name + (extra === undefined ? '' : '  →  ' + extra));
}
function near(a, b, tol = 1e-6) { return Math.abs(a - b) <= tol; }

/* 极简 DOM + WebGL mock，足以驱动 assets/js/colour-volume.js */
function createEnv(initialSearch = '', lang = 'zh') {
  const elementsById = new Map();
  const listeners = new Map();
  const windowListeners = new Map();
  const rafQueue = [];
  let replaceCount = 0;
  let currentUrl = 'https://example.com/tools/gamut-volume/' + initialSearch + (initialSearch ? '&voldebug=1' : '?voldebug=1');

  function makeEl(tag, id = '') {
    const elListeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      children: [],
      options: [],
      attributes: {},
      style: {},
      hidden: false,
      disabled: false,
      checked: false,
      value: '',
      _text: '',
      clientWidth: 800,
      clientHeight: 500,
      width: 800,
      height: 500,
      offsetWidth: 36,
      offsetHeight: 14,
      parentNode: null,
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        contains(c) { return this._set.has(c); }
      },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
      removeAttribute(k) { delete this.attributes[k]; },
      appendChild(c) {
        if (typeof c === 'string') { this._text += c; return c; }
        if (c && c.nodeType === 3) { this._text += c.textContent; return c; }
        c.parentNode = this;
        this.children.push(c);
        if (this.tagName === 'SELECT' && c.tagName === 'OPTION') this.options.push(c);
        return c;
      },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); const j = this.options.indexOf(c); if (j >= 0) this.options.splice(j, 1); },
      addEventListener(ev, fn) { if (!elListeners.has(ev)) elListeners.set(ev, []); elListeners.get(ev).push(fn); },
      dispatchEvent(ev) {
        ev.target = ev.target || el;
        ev.preventDefault = ev.preventDefault || (() => {});
        const list = elListeners.get(ev.type) || [];
        for (const fn of list) fn(ev);
      },
      setPointerCapture() {},
      querySelector(sel) { return queryOne(el, sel); },
      querySelectorAll(sel) { return queryAll(el, sel); }
    };
    Object.defineProperty(el, 'textContent', {
      get() { return this._text; },
      set(v) { this._text = String(v); }
    });
    Object.defineProperty(el, 'innerHTML', {
      get() { return ''; },
      set(v) { if (v === '') { el.children = []; el.options = []; } }
    });
    if (id) elementsById.set(id, el);
    return el;
  }

  function matchSel(el, sel) {
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    if (sel.startsWith('.')) return el.className.split(/\s+/).includes(sel.slice(1));
    if (sel.startsWith('[') && sel.endsWith(']')) {
      const inner = sel.slice(1, -1);
      const eq = inner.indexOf('=');
      if (eq < 0) return el.getAttribute(inner) !== null;
      const k = inner.slice(0, eq);
      const val = inner.slice(eq + 1).replace(/^["']|["']$/g, '');
      return el.getAttribute(k) === val;
    }
    return el.tagName.toLowerCase() === sel.toLowerCase();
  }

  function walk(rootEl, fn) {
    for (const c of rootEl.children) {
      fn(c);
      walk(c, fn);
    }
  }

  function queryAll(rootEl, sel) {
    const parts = sel.trim().split(/\s+/);
    const out = [];
    if (parts.length === 1) {
      walk(rootEl, (c) => { if (matchSel(c, parts[0])) out.push(c); });
      return out;
    }
    // simple descendant chain
    let pools = [rootEl];
    for (const p of parts) {
      const next = [];
      for (const base of pools) {
        walk(base, (c) => { if (matchSel(c, p)) next.push(c); });
      }
      pools = next;
    }
    return pools;
  }

  function queryOne(rootEl, sel) {
    const all = queryAll(rootEl, sel);
    return all[0] || null;
  }

  const rootDoc = makeEl('div');
  const pageEl = makeEl('div'); pageEl.className = 'c-page'; pageEl.setAttribute('data-lang', lang);
  rootDoc.appendChild(pageEl);

  const cfgData = {
    spaces: [
      { slug: 'primaries-srgb-rec709', title: 'sRGB / Rec.709', white: [0.3127, 0.329], primaries: [[0.64, 0.33], [0.30, 0.60], [0.15, 0.06]], matrix: [[0.412390799266, 0.357584339384, 0.180480788402], [0.212639005872, 0.715168678768, 0.072192315361], [0.019330818716, 0.119194779795, 0.950532152250]] },
      { slug: 'primaries-rec2020', title: 'Rec.2020', white: [0.3127, 0.329], primaries: [[0.708, 0.292], [0.170, 0.797], [0.131, 0.046]], matrix: [[0.6369580483, 0.1446169036, 0.1688809752], [0.2627002120, 0.6779980715, 0.0593017165], [0.0000000000, 0.0280726930, 1.0609850577]] }
    ],
    srgbMatrix: [[0.412390799266, 0.357584339384, 0.180480788402], [0.212639005872, 0.715168678768, 0.072192315361], [0.019330818716, 0.119194779795, 0.950532152250]],
    pointer: { lch: [[15, 10, 0], [15, 10, 120], [15, 10, 240], [50, 20, 0], [50, 20, 120], [50, 20, 240], [90, 10, 0], [90, 10, 120], [90, 10, 240]] },
    munsell: { points: [[0.31, 0.33, 20], [0.40, 0.35, 40]] },
    locus: { points: [[0.17, 0.005, 0.01], [0.07, 0.83, 0.7], [0.73, 0.26, 0.2]] },
    defaultPrimary: 'primaries-srgb-rec709',
    ui: { error: 'WebGL error' }
  };
  const volDataEl = makeEl('script', 'volume-data');
  volDataEl.textContent = JSON.stringify(cfgData);
  pageEl.appendChild(volDataEl);

  const host = makeEl('div'); host.setAttribute('data-volume', '1');
  pageEl.appendChild(host);

  function addSelect(id, optsList, defVal) {
    const s = makeEl('select', id);
    optsList.forEach(([val, txt, note]) => {
      const o = makeEl('option');
      o.value = val;
      o.textContent = txt;
      if (note) o.setAttribute('data-note', note);
      s.appendChild(o);
    });
    s.value = defVal;
    host.appendChild(s);
    return s;
  }

  addSelect('vol-space', [['primaries-srgb-rec709', 'sRGB / Rec.709'], ['primaries-rec2020', 'Rec.2020'], ['custom-multi', '自定义多基色…'], ['rgbw-sim', 'RGBW 驱动模拟…']], 'primaries-srgb-rec709');
  addSelect('vol-coord', [
    ['xyz', 'XYZ'], ['xyy', 'xyY'], ['uvy', "u'v'Y", 'uvy note'], ['lab', 'CIE Lab（各空间参考白）'],
    ['luv', 'CIE Luv（各空间参考白）'], ['oklab', 'Oklab'], ['ipt', 'IPT', 'IPT note'],
    ['sucs', 'sUCS', 'sucs note'], ['cam02', 'CAM02-UCS'], ['cam16', 'CAM16-UCS'],
    ['jmh', 'Hellwig JMh', 'JMh note'], ['ictcp', 'ICtCp'], ['ycbcr709', 'YCbCr (BT.709)', '709 note'],
    ['ycbcr2020', 'YCbCr (BT.2020 PQ)', '2020 note'], ['jzazbz', 'JzAzBz'], ['zcam', 'ZCAM', 'ZCAM note']
  ], 'lab');
  addSelect('vol-lum', [['48', '48'], ['100', '100'], ['203', '203'], ['1000', '1000']], '100');
  const lumWrap = makeEl('label'); lumWrap.setAttribute('data-vol-lum', '1'); lumWrap.hidden = true; host.appendChild(lumWrap);
  const coordNote = makeEl('p', 'vol-coord-note'); coordNote.setAttribute('data-vol-coord-note', '1'); coordNote.hidden = true; host.appendChild(coordNote);

  const customPanel = makeEl('div'); customPanel.setAttribute('data-vol-custom', '1'); customPanel.hidden = true; host.appendChild(customPanel);
  addSelect('vol-custom-n', [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6'], ['7', '7'], ['8', '8']], '4');
  addSelect('vol-custom-ymode', [['auto', 'auto'], ['manual', 'manual']], 'auto');
  const wg = makeEl('span'); wg.setAttribute('data-vol-white-group', '1'); customPanel.appendChild(wg);
  const wLabel = makeEl('span'); wLabel.setAttribute('data-vol-white-label', '1'); wLabel.textContent = '目标白点'; wg.appendChild(wLabel);
  const wpresetSel = addSelect('vol-custom-wpreset', [
    ['d65', 'D65'], ['d50', 'D50'], ['dci', 'DCI'], ['c', 'C'], ['sum', '基色全开（W = Σ）'], ['custom', '自定义…']
  ], 'd65');
  wg.appendChild(wpresetSel);
  const sumOpt = wpresetSel.options.find((o) => o.value === 'sum');
  sumOpt.setAttribute('data-vol-sum-opt', '1');
  sumOpt.hidden = true;
  sumOpt.disabled = true;
  const whiteXyWrap = makeEl('span'); whiteXyWrap.setAttribute('data-vol-white-xy', '1'); whiteXyWrap.hidden = true; wg.appendChild(whiteXyWrap);
  const wx = makeEl('input', 'vol-custom-wx'); wx.value = '0.3127'; whiteXyWrap.appendChild(wx);
  const wy = makeEl('input', 'vol-custom-wy'); wy.value = '0.3290'; whiteXyWrap.appendChild(wy);
  const whiteYWrap = makeEl('label'); whiteYWrap.setAttribute('data-vol-white-y-wrap', '1'); whiteYWrap.hidden = true; wg.appendChild(whiteYWrap);
  const wyv = makeEl('input', 'vol-custom-wyv'); wyv.value = '1.0000'; whiteYWrap.appendChild(wyv);
  const rowsEl = makeEl('div', 'vol-custom-rows'); customPanel.appendChild(rowsEl);
  const resetSplitBtn = makeEl('button', 'vol-custom-reset-split'); resetSplitBtn.hidden = true; customPanel.appendChild(resetSplitBtn);
  const normBtn = makeEl('button', 'vol-custom-normalize'); normBtn.hidden = true; customPanel.appendChild(normBtn);
  const statusEl = makeEl('span'); statusEl.setAttribute('data-vol-custom-status', '1'); customPanel.appendChild(statusEl);
  const primTa = makeEl('textarea', 'vol-custom-primaries'); customPanel.appendChild(primTa);
  const exRgbBtn = makeEl('button', 'vol-custom-ex-rgb'); customPanel.appendChild(exRgbBtn);
  const exRgbwBtn = makeEl('button', 'vol-custom-ex-rgbw'); customPanel.appendChild(exRgbwBtn);
  const ex1pBtn = makeEl('button', 'vol-custom-ex-1p'); customPanel.appendChild(ex1pBtn);
  const ex2pBtn = makeEl('button', 'vol-custom-ex-2p'); customPanel.appendChild(ex2pBtn);
  const parseBtn = makeEl('button', 'vol-custom-parse'); customPanel.appendChild(parseBtn);

  /* RGBW 驱动模拟面板：与自定义多基色面板并列、互斥显隐 */
  const rgbwPanel = makeEl('div'); rgbwPanel.setAttribute('data-vol-rgbw', '1'); rgbwPanel.hidden = true; host.appendChild(rgbwPanel);
  addSelect('vol-rgbw-base', [
    ['primaries-srgb-rec709', 'sRGB / Rec.709'], ['primaries-p3-d65', 'Display P3'], ['primaries-rec2020', 'Rec.2020']
  ], 'primaries-srgb-rec709');
  addSelect('vol-rgbw-mode', [
    ['poynton', '白角尖锥', 'poynton note'], ['additive', '加色替代', 'additive note'],
    ['gain-clip', '增益削顶', 'gain-clip note'], ['min-add', '直接叠加', 'min-add note']
  ], 'poynton');
  addSelect('vol-rgbw-ref', [['clo', 'CLO'], ['wlo', 'WLO']], 'clo');
  const rgbwEnvChk = makeEl('input', 'vol-rgbw-env'); rgbwEnvChk.checked = true; rgbwPanel.appendChild(rgbwEnvChk);
  const rgbwBeta = makeEl('input', 'vol-rgbw-beta'); rgbwBeta.value = '0.50'; rgbwPanel.appendChild(rgbwBeta);
  const rgbwBetaVal = makeEl('span', 'vol-rgbw-beta-val'); rgbwPanel.appendChild(rgbwBetaVal);
  const rgbwStatus = makeEl('span'); rgbwStatus.setAttribute('data-vol-rgbw-status', '1'); rgbwPanel.appendChild(rgbwStatus);
  // 面板里的控件放进 panel，便于 [data-vol-rgbw] 显隐断言
  for (const id of ['vol-rgbw-base', 'vol-rgbw-mode', 'vol-rgbw-ref']) {
    rgbwPanel.appendChild(elementsById.get(id));
  }

  const gridChk = makeEl('input', 'vol-grid'); gridChk.checked = true; host.appendChild(gridChk);
  const ptrChk = makeEl('input', 'vol-ov-pointer'); ptrChk.checked = false; host.appendChild(ptrChk);
  const munChk = makeEl('input', 'vol-ov-munsell'); munChk.checked = false; host.appendChild(munChk);
  const locChk = makeEl('input', 'vol-ov-locus'); locChk.checked = true; host.appendChild(locChk);
  const xyfWrap = makeEl('label'); xyfWrap.setAttribute('data-vol-xy-floor', '1'); xyfWrap.hidden = true; host.appendChild(xyfWrap);
  const xyfChk = makeEl('input', 'vol-xy-floor'); xyfChk.checked = false; xyfWrap.appendChild(xyfChk);
  const ptsWrap = makeEl('div'); ptsWrap.setAttribute('data-vol-points', '1'); ptsWrap.hidden = true; host.appendChild(ptsWrap);
  const ptsChk = makeEl('input', 'vol-points'); ptsChk.checked = false; ptsWrap.appendChild(ptsChk);
  addSelect('vol-ref', [['', '无'], ['primaries-srgb-rec709', 'sRGB / Rec.709'], ['primaries-rec2020', 'Rec.2020'], ['custom-multi', '自定义多基色']], '');
  const condBox = makeEl('div'); condBox.setAttribute('data-vol-cond', '1'); condBox.hidden = true; host.appendChild(condBox);
  addSelect('vol-surround', [['average', 'Average'], ['dim', 'Dim'], ['dark', 'Dark']], 'average');
  addSelect('vol-la', [['0.05', '5%'], ['0.1', '10%'], ['0.2', '20%'], ['0.4', '40%']], '0.2');
  addSelect('vol-bg', [['0.1', '10%'], ['0.2', '20%'], ['0.4', '40%']], '0.2');
  addSelect('vol-proj', [['persp', 'Perspective'], ['ortho', 'Orthographic']], 'ortho');
  const autoChk = makeEl('input', 'vol-auto'); autoChk.checked = false; host.appendChild(autoChk);
  const rhChk = makeEl('input', 'vol-rh'); rhChk.checked = false; host.appendChild(rhChk);
  const topBtn = makeEl('button', 'vol-top'); host.appendChild(topBtn);
  const resetBtn = makeEl('button', 'vol-reset'); host.appendChild(resetBtn);

  const stage = makeEl('div'); stage.className = 'c-vol-stage'; host.appendChild(stage);
  const uniforms = new Map();
  const shaders = [];
  const glMock = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
    ARRAY_BUFFER: 5, ELEMENT_ARRAY_BUFFER: 6, STATIC_DRAW: 7, DEPTH_TEST: 8,
    LEQUAL: 9, CULL_FACE: 10, BACK: 11, COLOR_BUFFER_BIT: 12, DEPTH_BUFFER_BIT: 13,
    FLOAT: 14, UNSIGNED_SHORT: 15, TRIANGLES: 16, BLEND: 17, SRC_ALPHA: 18,
    ONE_MINUS_SRC_ALPHA: 19, LINES: 20, POINTS: 21,
    createShader() { return {}; }, shaderSource(_shader, source) { shaders.push(source); }, compileShader() {}, getShaderParameter() { return true; },
    createProgram() { return {}; }, attachShader() {}, linkProgram() {}, getProgramParameter() { return true; },
    getAttribLocation() { return 0; }, getUniformLocation(_prog, name) { return name; },
    isContextLost() { return false; },
    createBuffer() { return {}; }, bindBuffer() {}, bufferData() {}, viewport() {},
    clearColor() {}, clear() {}, enable() {}, disable() {}, depthFunc() {}, cullFace() {},
    depthMask() {},
    blendFunc() {}, useProgram() {}, uniformMatrix4fv() {}, uniform1f(name, value) { uniforms.set(name, value); },
    enableVertexAttribArray() {}, disableVertexAttribArray() {}, vertexAttribPointer() {},
    vertexAttrib4fv() {}, drawElements() {}, drawArrays() {}
  };
  const canvas = makeEl('canvas');
  canvas.getContext = () => glMock;
  stage.appendChild(canvas);
  const labelsEl = makeEl('div'); labelsEl.className = 'c-vol-labels'; stage.appendChild(labelsEl);
  const fallbackEl = makeEl('p'); fallbackEl.className = 'c-vol-fallback'; fallbackEl.hidden = true; stage.appendChild(fallbackEl);
  const legendEl = makeEl('ul'); legendEl.className = 'c-vol-legend'; legendEl.setAttribute('data-vol-legend', '1'); host.appendChild(legendEl);
  const ptrNote = makeEl('p'); ptrNote.setAttribute('data-vol-pointer', '1'); ptrNote.hidden = true; host.appendChild(ptrNote);

  const documentMock = {
    getElementById(id) { return elementsById.get(id) || null; },
    querySelector(sel) { return queryOne(rootDoc, sel); },
    querySelectorAll(sel) { return queryAll(rootDoc, sel); },
    createElement(tag) { return makeEl(tag); },
    createTextNode(text) { return { nodeType: 3, textContent: String(text) }; }
  };

  const GeomBase = require(path.join(root, 'assets/js/colour-volume-geom.js'));
  let buildSurfaceCalls = 0;
  let buildMultiCalls = 0;
  let latestSurface = null;
  const GeomSpy = Object.assign({}, GeomBase, {
    buildSurface(...args) {
      buildSurfaceCalls++;
      latestSurface = GeomBase.buildSurface(...args);
      return latestSurface;
    },
    buildMultiSurface() { buildMultiCalls++; return GeomBase.buildMultiSurface.apply(GeomBase, arguments); }
  });
  const Models = require(path.join(root, 'assets/js/colour-models.js'));
  const JMh = require(path.join(root, 'assets/js/lib/aces-jmh.js'));

  const windowMock = {
    devicePixelRatio: 1,
    location: {
      get search() { return new URL(currentUrl).search; },
      get href() { return currentUrl; },
      set href(v) { currentUrl = v; }
    },
    history: {
      replaceState(_s, _t, href) {
        replaceCount++;
        currentUrl = 'https://example.com' + href;
      },
      pushState(_s, _t, href) {
        currentUrl = 'https://example.com' + href;
      }
    },
    ColourVolumeGeom: GeomSpy,
    ColourModels: Models,
    AcesJMh: JMh,
    ColourVolumeCoordNotes: { eab: 'Eab test note' },
    addEventListener(ev, fn) { if (!windowListeners.has(ev)) windowListeners.set(ev, []); windowListeners.get(ev).push(fn); },
    requestAnimationFrame(fn) { rafQueue.push(fn); return rafQueue.length; },
    performance: { now: () => 1000 },
    document: documentMock,
    URL,
    URLSearchParams
  };

  const tsCode = readFileSync(path.join(root, 'assets/js/lib/tool-state.js'), 'utf8');
  const code = readFileSync(path.join(root, 'assets/js/colour-volume.js'), 'utf8');
  const ctx = vm.createContext(Object.assign({}, windowMock, {
    Math, Number, Array, Object, String, Boolean, Map, Set, Float32Array, Float64Array, Uint16Array, JSON, isFinite, parseFloat, parseInt, Error
  }));
  ctx.window = ctx;
  vm.runInContext(tsCode, ctx);
  vm.runInContext(code, ctx);

  return {
    el: (id) => elementsById.get(id),
    canvas,
    host,
    uniforms,
    shaders,
    labelsEl,
    legendEl,
    coordNote,
    lumWrap,
    condBox,
    statusEl,
    rgbwPanel,
    rgbwStatus,
    windowMock: ctx,
    getUrl: () => currentUrl,
    getReplaceCount: () => replaceCount,
    resetCounters: () => { replaceCount = 0; buildSurfaceCalls = 0; buildMultiCalls = 0; },
    getCounts: () => ({ replaceCount, buildSurfaceCalls, buildMultiCalls }),
    getSurface: () => latestSurface,
    flushRaf: (ts) => { const fns = rafQueue.splice(0, rafQueue.length); fns.forEach((f) => f(ts)); },
    rafLen: () => rafQueue.length,
    firePopstate: (search) => {
      currentUrl = 'https://example.com/tools/gamut-volume/' + search;
      (windowListeners.get('popstate') || []).forEach((fn) => fn({}));
    }
  };
}

/* ---------- 1. E: 点击应用只触发一次重建与写回 ---------- */
/* ---------- 1. E: 切换白点预设即时生效，且只触发一次重建与写 URL ---------- */
{
  const env = createEnv();
  env.el('vol-space').value = 'custom-multi';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  env.resetCounters();
  env.el('vol-custom-wpreset').value = 'd50';
  env.el('vol-custom-wpreset').dispatchEvent({ type: 'change', target: env.el('vol-custom-wpreset') });
  const c = env.getCounts();
  ok('E：切换白点预设即时触发一次 buildMultiSurface', c.buildMultiCalls === 1, JSON.stringify(c));
  ok('E：切换白点预设即时触发一次 replaceState 并写入 D50',
    c.replaceCount === 1 && new URL(env.getUrl()).searchParams.get('mp').includes('0.3457,0.3585'),
    env.getUrl());
}

/* ---------- 2. B: 非法手填负权重 / 全零 / 三点重合不应用，保留上次有效绘图 ---------- */
{
  const env = createEnv();
  // 先应用一个有效自定义 3 基色（手动模式）
  env.el('vol-space').value = 'custom-multi';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  env.el('vol-custom-n').value = '3';
  env.el('vol-custom-n').dispatchEvent({ type: 'change', target: env.el('vol-custom-n') });
  env.el('vol-custom-ymode').value = 'manual';
  env.el('vol-custom-ymode').dispatchEvent({ type: 'change', target: env.el('vol-custom-ymode') });
  const rows = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  const goodP = [[0.64, 0.33, 0.4], [0.30, 0.60, 0.8], [0.15, 0.06, 0.2]];
  rows.forEach((r, i) => {
    r.querySelector('[data-x]').value = String(goodP[i][0]);
    r.querySelector('[data-y]').value = String(goodP[i][1]);
    r.querySelector('[data-yv]').value = String(goodP[i][2]);
  });
  rows[2].querySelector('[data-yv]').dispatchEvent({ type: 'change', target: rows[2].querySelector('[data-yv]') });
  const goodUrl = env.getUrl();
  ok('B：合法手动 ΣY=1.4 即时生效', env.statusEl.textContent.includes('ΣY = 1.400'), env.statusEl.textContent);

  // 填入负值 [-0.1, 0.7, 0.4]
  let rows2 = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  rows2[0].querySelector('[data-yv]').value = '-0.1';
  rows2[1].querySelector('[data-yv]').value = '0.7';
  rows2[2].querySelector('[data-yv]').value = '0.4';
  env.resetCounters();
  rows2[0].querySelector('[data-yv]').dispatchEvent({ type: 'change', target: rows2[0].querySelector('[data-yv]') });
  ok('B：手填负 Y 被拒绝并提示未应用', env.statusEl.textContent.includes('未应用'), env.statusEl.textContent);
  ok('B：手填负 Y 不重建、不覆盖 URL', env.getCounts().buildMultiCalls === 0 && env.getUrl() === goodUrl);

  // 填入全零 [0, 0, 0]
  rows2.forEach((r) => { r.querySelector('[data-yv]').value = '0'; });
  rows2[0].querySelector('[data-yv]').dispatchEvent({ type: 'change', target: rows2[0].querySelector('[data-yv]') });
  ok('B：全零 Y 被拒绝并提示未应用', env.statusEl.textContent.includes('未应用') && env.getUrl() === goodUrl, env.statusEl.textContent);

  // 填入三点重合 (0.3, 0.3)
  env.el('vol-custom-ymode').value = 'auto';
  env.el('vol-custom-ymode').dispatchEvent({ type: 'change', target: env.el('vol-custom-ymode') });
  const autoUrl = env.getUrl();
  rows2 = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  rows2.forEach((r) => { r.querySelector('[data-x]').value = '0.3'; r.querySelector('[data-y]').value = '0.3'; });
  rows2[0].querySelector('[data-x]').dispatchEvent({ type: 'change', target: rows2[0].querySelector('[data-x]') });
  ok('B：三点重合被拒绝并保留原 URL', env.statusEl.textContent.includes('未应用') && env.getUrl() === autoUrl, env.statusEl.textContent);
}

/* ---------- 3. C: 分享链接往返（空 lay / ref=custom-multi / LUM & COND / popstate） ---------- */
{
  const env = createEnv();
  // 关闭全部叠加层
  env.el('vol-ov-locus').checked = false;
  env.el('vol-ov-locus').dispatchEvent({ type: 'change', target: env.el('vol-ov-locus') });
  const emptyUrl = env.getUrl();
  ok('C.1：关闭全部叠加层后 URL 含 lay=', emptyUrl.includes('lay='), emptyUrl);

  // 冷启动：空 lay 保持全关，无 lay 保持默认 locus
  const coldEmpty = createEnv('?lay=');
  ok('C.1：?lay= 冷启动后光谱轨迹仍关闭', coldEmpty.el('vol-ov-locus').checked === false);
  const coldLegacy = createEnv('');
  ok('C.1：无 lay 旧链接默认开启光谱轨迹', coldLegacy.el('vol-ov-locus').checked === true);

  // 自定义主空间 + 切回内置空间 + 设自定义为参考色域
  env.el('vol-space').value = 'custom-multi';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  env.el('vol-custom-n').value = '3';
  env.el('vol-custom-n').dispatchEvent({ type: 'change', target: env.el('vol-custom-n') });
  const rows = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  const wide = [[0.70, 0.29], [0.16, 0.80], [0.12, 0.05]];
  rows.forEach((r, i) => { r.querySelector('[data-x]').value = String(wide[i][0]); r.querySelector('[data-y]').value = String(wide[i][1]); });
  rows[2].querySelector('[data-x]').dispatchEvent({ type: 'change', target: rows[2].querySelector('[data-x]') });
  env.el('vol-space').value = 'primaries-srgb-rec709';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  env.el('vol-ref').value = 'custom-multi';
  env.el('vol-ref').dispatchEvent({ type: 'change', target: env.el('vol-ref') });
  const refUrl = new URL(env.getUrl());
  ok('C.2：仅参考层为 custom-multi 时仍写入 mp', refUrl.searchParams.get('ref') === 'custom-multi' && !!refUrl.searchParams.get('mp'), refUrl.search);

  // 冷启动带 ref=custom-multi & mp
  const coldRef = createEnv(refUrl.search);
  ok('C.2：冷启动恢复参考层为 custom-multi', coldRef.el('vol-ref').value === 'custom-multi');
  ok('C.2：冷启动恢复自定义原色（含 0.7000）', coldRef.el('vol-custom-rows').querySelector('[data-x]').value === '0.7000');

  // C.3: LUM & COND 读写与 popstate 恢复
  env.el('vol-coord').value = 'cam16';
  env.el('vol-coord').dispatchEvent({ type: 'change', target: env.el('vol-coord') });
  env.el('vol-lum').value = '1000';
  env.el('vol-lum').dispatchEvent({ type: 'change', target: env.el('vol-lum') });
  env.el('vol-surround').value = 'dark';
  env.el('vol-surround').dispatchEvent({ type: 'change', target: env.el('vol-surround') });
  env.el('vol-la').value = '0.4';
  env.el('vol-la').dispatchEvent({ type: 'change', target: env.el('vol-la') });
  env.el('vol-bg').value = '0.1';
  env.el('vol-bg').dispatchEvent({ type: 'change', target: env.el('vol-bg') });
  const condUrl = new URL(env.getUrl());
  ok('C.3：LUM 与 COND 写入 URL',
    condUrl.searchParams.get('lum') === '1000' &&
    condUrl.searchParams.get('sur') === 'dark' &&
    condUrl.searchParams.get('la') === '0.4' &&
    condUrl.searchParams.get('bg') === '0.1',
    condUrl.search);

  const coldCond = createEnv(condUrl.search);
  ok('C.3：冷启动恢复 LUM 与 COND 控件',
    coldCond.el('vol-lum').value === '1000' &&
    coldCond.el('vol-surround').value === 'dark' &&
    coldCond.el('vol-la').value === '0.4' &&
    coldCond.el('vol-bg').value === '0.1');

  coldCond.firePopstate('?coord=cam02&lum=48&sur=dim&la=0.05&bg=0.4');
  ok('C.3：popstate 同步恢复 LUM 与 COND',
    coldCond.el('vol-coord').value === 'cam02' &&
    coldCond.el('vol-lum').value === '48' &&
    coldCond.el('vol-surround').value === 'dim' &&
    coldCond.el('vol-la').value === '0.05' &&
    coldCond.el('vol-bg').value === '0.4');
}

/* ---------- 4. D: 透视模式双指缩放更新 dist ---------- */
{
  const env = createEnv('?proj=persp');
  env.flushRaf(16);
  const before = env.windowMock.__volState();
  env.canvas.dispatchEvent({ type: 'pointerdown', pointerId: 1, clientX: 100, clientY: 100 });
  env.canvas.dispatchEvent({ type: 'pointerdown', pointerId: 2, clientX: 200, clientY: 100 });
  // 两指间距从 100 拉大到 200（放大 2 倍）
  env.canvas.dispatchEvent({ type: 'pointermove', pointerId: 2, clientX: 300, clientY: 100 });
  const after = env.windowMock.__volState();
  ok('D：透视模式双指张开时 zoom 翻倍且 dist 同步减半',
    near(after.zoom, before.zoom * 2, 1e-6) && near(after.dist, after.fitDist / after.zoom, 1e-6) && after.dist < before.dist,
    `before=(z:${before.zoom},d:${before.dist}) after=(z:${after.zoom},d:${after.dist})`);
}

/* ---------- 5. F: 缓存命中与按需刷新 / dt 旋转 ---------- */
{
  const env = createEnv();
  env.flushRaf(16);
  ok('F：静止时不再空转排队 rAF', env.rafLen() === 0, 'rafLen=' + env.rafLen());

  env.resetCounters();
  env.el('vol-ov-pointer').checked = true;
  env.el('vol-ov-pointer').dispatchEvent({ type: 'change', target: env.el('vol-ov-pointer') });
  env.el('vol-grid').checked = false;
  env.el('vol-grid').dispatchEvent({ type: 'change', target: env.el('vol-grid') });
  env.el('vol-ref').value = 'primaries-rec2020';
  env.el('vol-ref').dispatchEvent({ type: 'change', target: env.el('vol-ref') });
  ok('F：切换叠加层/网格/参考色域不重建主色体几何',
    env.getCounts().buildSurfaceCalls === 0,
    'buildSurfaceCalls=' + env.getCounts().buildSurfaceCalls);

  // 自动旋转按 dt 推进（100ms 跳变钳位）
  env.flushRaf(32);
  env.el('vol-auto').checked = true;
  env.el('vol-auto').dispatchEvent({ type: 'change', target: env.el('vol-auto') });
  env.flushRaf(1000);
  const yaw0 = env.windowMock.__volState().yaw;
  env.flushRaf(1050); // dt = 0.05s
  const yaw1 = env.windowMock.__volState().yaw;
  env.flushRaf(5000); // 模拟后台切回，dt 应被钳到 0.1s
  const yaw2 = env.windowMock.__volState().yaw;
  ok('F：自动旋转按 dt 匀速推进且切后台钳位在 0.1s',
    near(yaw1 - yaw0, 0.21 * 0.05, 1e-6) && near(yaw2 - yaw1, 0.21 * 0.1, 1e-6),
    `d1=${(yaw1 - yaw0).toFixed(6)}, d2=${(yaw2 - yaw1).toFixed(6)}`);
}

/* ---------- 6. 第二阶段：图例、坐标说明显隐与键盘操作 ---------- */
{
  const env = createEnv();
  env.flushRaf(16);
  const legText1 = env.legendEl.children.map((li) => li.textContent).join(' | ');
  ok('图例：默认显示实体与光谱轨迹', legText1.includes('实体 · sRGB / Rec.709') && legText1.includes('光谱轨迹'), legText1);

  env.el('vol-ref').value = 'primaries-rec2020';
  env.el('vol-ref').dispatchEvent({ type: 'change', target: env.el('vol-ref') });
  const legText2 = env.legendEl.children.map((li) => li.textContent).join(' | ');
  ok('图例：选参考色域后同步显示线框条目', legText2.includes('线框 · Rec.2020'), legText2);

  ok('说明：Lab 下隐藏坐标说明', env.coordNote.hidden === true && env.coordNote.textContent === '');
  env.el('vol-coord').value = 'jmh';
  env.el('vol-coord').dispatchEvent({ type: 'change', target: env.el('vol-coord') });
  ok('说明：切到 JMh 时显示独立说明', env.coordNote.hidden === false && env.coordNote.textContent.includes('JMh'));
  env.el('vol-coord').value = 'lab';
  env.el('vol-coord').dispatchEvent({ type: 'change', target: env.el('vol-coord') });
  ok('说明：切回 Lab 时再次隐藏说明', env.coordNote.hidden === true && env.coordNote.textContent === '');

  /* 新坐标：白点亮度控件的显隐（只对绝对亮度体系开放） */
  const lumFor = (coord) => {
    env.el('vol-coord').value = coord;
    env.el('vol-coord').dispatchEvent({ type: 'change', target: env.el('vol-coord') });
    return env.lumWrap.hidden;
  };
  ok('白点亮度：YCbCr (BT.2020 PQ) 显示 vol-lum', lumFor('ycbcr2020') === false);
  ok('白点亮度：YCbCr (BT.709) 隐藏 vol-lum', lumFor('ycbcr709') === true);
  ok('白点亮度：u\'v\'Y 隐藏 vol-lum', lumFor('uvy') === true);
  ok('白点亮度：sUCS 隐藏 vol-lum', lumFor('sucs') === true);
  ok('白点亮度：ICtCp 仍显示 vol-lum', lumFor('ictcp') === false);
  ok('白点亮度：Lab 隐藏 vol-lum', lumFor('lab') === true);

  /* 新坐标的 data-note 能落到 #vol-coord-note 上 */
  env.el('vol-coord').value = 'ycbcr709';
  env.el('vol-coord').dispatchEvent({ type: 'change', target: env.el('vol-coord') });
  ok('说明：YCbCr (BT.709) 显示自己的 data-note',
    env.coordNote.hidden === false && env.coordNote.textContent === '709 note', env.coordNote.textContent);
  env.el('vol-coord').value = 'lab';
  env.el('vol-coord').dispatchEvent({ type: 'change', target: env.el('vol-coord') });

  const beforeK = env.windowMock.__volState();
  env.canvas.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  env.canvas.dispatchEvent({ type: 'keydown', key: '+' });
  const afterK = env.windowMock.__volState();
  ok('键盘：方向键旋转与 + 键放大生效',
    afterK.yaw > beforeK.yaw && afterK.zoom > beforeK.zoom,
    `yaw ${beforeK.yaw}->${afterK.yaw}, zoom ${beforeK.zoom}->${afterK.zoom}`);
}

/* ---------- 7. xyY 底部 1931 xy 马蹄形图：显隐、联动、URL 往返 ---------- */
{
  const env = createEnv();
  env.flushRaf(16);
  const wrap = env.windowMock.document.querySelector('[data-vol-xy-floor]');
  const legend = () => env.legendEl.children.map((li) => li.textContent).join(' | ');
  ok('马蹄形：默认 Lab 下控件隐藏', wrap.hidden === true);
  ok('马蹄形：默认 Lab 下没有图例条目', !legend().includes('马蹄形'), legend());

  const setCoord = (coord) => {
    env.el('vol-coord').value = coord;
    env.el('vol-coord').dispatchEvent({ type: 'change', target: env.el('vol-coord') });
  };
  setCoord('xyy');
  ok('马蹄形：切到 xyY 后控件出现', wrap.hidden === false);
  ok('马蹄形：xyY 下未勾选时没有图例条目', !legend().includes('马蹄形'), legend());

  const before = env.windowMock.__volState();
  env.el('vol-xy-floor').checked = true;
  env.el('vol-xy-floor').dispatchEvent({ type: 'change', target: env.el('vol-xy-floor') });
  env.flushRaf(32);
  const after = env.windowMock.__volState();
  ok('马蹄形：勾选后图例出现条目', legend().includes('底部 1931 xy 马蹄形图'), legend());
  ok('马蹄形：勾选写入 URL xyf=1', new URL(env.getUrl()).searchParams.get('xyf') === '1', env.getUrl());
  ok('马蹄形：勾选不改变相机参数',
    near(after.fitDist, before.fitDist, 1e-9) && near(after.fitHalfH, before.fitHalfH, 1e-9) &&
    near(after.dist, before.dist, 1e-9) && near(after.zoom, before.zoom, 1e-9),
    `before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);

  setCoord('lab');
  ok('马蹄形：切回 Lab 控件隐藏且条目消失', wrap.hidden === true && !legend().includes('马蹄形'), legend());
  setCoord('xyy');
  ok('马蹄形：状态保留——切回 xyY 自动恢复条目',
    wrap.hidden === false && legend().includes('底部 1931 xy 马蹄形图'), legend());

  const cold = createEnv('?coord=xyy&xyf=1');
  cold.flushRaf(16);
  const coldLegend = cold.legendEl.children.map((li) => li.textContent).join(' | ');
  ok('马蹄形：?coord=xyy&xyf=1 冷启动自动勾选',
    cold.el('vol-xy-floor').checked === true && cold.windowMock.document.querySelector('[data-vol-xy-floor]').hidden === false);
  ok('马蹄形：冷启动图例可见', coldLegend.includes('底部 1931 xy 马蹄形图'), coldLegend);

  const coldLab = createEnv('?coord=lab&xyf=1');
  ok('马蹄形：非 xyY 下即使 xyf=1 控件仍隐藏',
    coldLab.windowMock.document.querySelector('[data-vol-xy-floor]').hidden === true);
}

/* ---------- 8. 纵深轴手性开关（vol-rh）：默认 2D 对齐、切换锁相机、URL 往返 ---------- */
{
  const env = createEnv();
  env.flushRaf(16);
  ok('纵深轴：默认未勾选（2D 俯视对齐）', env.el('vol-rh').checked === false);
  const before = env.windowMock.__volState();
  env.el('vol-rh').checked = true;
  env.el('vol-rh').dispatchEvent({ type: 'change', target: env.el('vol-rh') });
  env.flushRaf(32);
  const after = env.windowMock.__volState();
  ok('纵深轴：勾选写入 URL rh=1', new URL(env.getUrl()).searchParams.get('rh') === '1', env.getUrl());
  ok('纵深轴：切换不改变相机参数',
    near(after.yaw, before.yaw, 1e-9) && near(after.pitch, before.pitch, 1e-9) &&
    near(after.dist, before.dist, 1e-9) && near(after.zoom, before.zoom, 1e-9));

  const cold = createEnv('?coord=xyy&rh=1');
  cold.flushRaf(16);
  ok('纵深轴：?rh=1 冷启动自动勾选', cold.el('vol-rh').checked === true);
}


/* ---------- 8. 1/2 基色、参考白模式与 Yw ---------- */
{
  const env = createEnv();
  env.el('vol-space').value = 'custom-multi';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  const modeSel = env.el('vol-custom-ymode');
  const autoOpt = modeSel.options.find((o) => o.value === 'auto');
  const nSel = env.el('vol-custom-n');
  const setN = (v) => { nSel.value = v; nSel.dispatchEvent({ type: 'change', target: nSel }); };

  ok('N 切换：4 基色时 auto 可选', autoOpt.disabled === false, String(autoOpt.disabled));
  /* 清空 Y，验证 <3 基色时的手动兜底填 1/N */
  env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri').forEach((r) => {
    r.querySelector('[data-yv]').value = '';
  });
  setN('1');
  ok('N=1：自动切到全手动并禁用 auto', modeSel.value === 'manual' && autoOpt.disabled === true,
    `${modeSel.value} / ${autoOpt.disabled}`);
  const row1 = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri')[0];
  ok('N=1：Y 默认 1/N', row1 && row1.querySelector('[data-yv]').value === '1.000000',
    row1 && row1.querySelector('[data-yv]').value);

  setN('2');
  ok('N=2：仍为手动且 auto 仍禁用', modeSel.value === 'manual' && autoOpt.disabled === true);
  setN('3');
  ok('N=3：auto 恢复可选（当前口径不强制切回）', autoOpt.disabled === false && modeSel.value === 'manual');
}

{
  const env = createEnv();
  env.el('vol-space').value = 'custom-multi';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  const nSel = env.el('vol-custom-n');
  const modeSel = env.el('vol-custom-ymode');
  const wpreset = env.el('vol-custom-wpreset');
  const sumOpt = wpreset.options.find((o) => o.value === 'sum');
  const wLabel = env.windowMock.document.querySelector('[data-vol-white-label]');
  const xyWrap = env.windowMock.document.querySelector('[data-vol-white-xy]');
  const yWrap = env.windowMock.document.querySelector('[data-vol-white-y-wrap]');

  ok('默认 auto/d65：标签为目标白点、sum 隐藏/禁用、xy 与 Yw 均隐藏',
    wLabel.textContent === '目标白点' && sumOpt.hidden === true && sumOpt.disabled === true &&
    xyWrap.hidden === true && yWrap.hidden === true,
    `label=${wLabel.textContent} sum=${sumOpt.hidden}/${sumOpt.disabled} xy=${xyWrap.hidden} y=${yWrap.hidden}`);

  wpreset.value = 'custom';
  wpreset.dispatchEvent({ type: 'change', target: wpreset });
  ok('auto 选 custom：展开 xy 输入框、Yw 仍隐藏', xyWrap.hidden === false && yWrap.hidden === true);

  wpreset.value = 'd65';
  wpreset.dispatchEvent({ type: 'change', target: wpreset });
  ok('auto 选回 d65：xy 输入框收起', xyWrap.hidden === true);

  // 切到 manual 后 sum 可用、标签切为参考白、Yw 展开
  modeSel.value = 'manual'; modeSel.dispatchEvent({ type: 'change', target: modeSel });
  ok('manual/d65：标签为参考白、sum 选项可见/可用、xy 隐藏、Yw 显示',
    wLabel.textContent === '参考白' && sumOpt.hidden === false && sumOpt.disabled === false &&
    xyWrap.hidden === true && yWrap.hidden === false && env.el('vol-custom-normalize').hidden === false);

  wpreset.value = 'sum'; wpreset.dispatchEvent({ type: 'change', target: wpreset });
  ok('manual 选 sum：xy 与 Yw 均隐藏', xyWrap.hidden === true && yWrap.hidden === true);
  ok('manual 选 sum：状态栏标明 Σ', env.statusEl.textContent.includes('参考白 = 基色全开'), env.statusEl.textContent);

  // 切回 auto 后 sum 隐藏/禁用且自动离开 sum
  modeSel.value = 'auto'; modeSel.dispatchEvent({ type: 'change', target: modeSel });
  ok('切回 auto：sum 隐藏/禁用且自动离开 sum',
    sumOpt.hidden === true && sumOpt.disabled === true && wpreset.value !== 'sum' &&
    wLabel.textContent === '目标白点' && yWrap.hidden === true,
    `val=${wpreset.value} sum=${sumOpt.hidden}/${sumOpt.disabled}`);

  // manual 下每行独立 Y 滑块：默认 0-1，拖动仅改当前行，输入 2.5 自动扩量程
  nSel.value = '3'; nSel.dispatchEvent({ type: 'change', target: nSel });
  modeSel.value = 'manual'; modeSel.dispatchEvent({ type: 'change', target: modeSel });
  const mRows = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  ok('manual 模式：每行滑块可见且默认 max === 1，无联动 data-lo/hi',
    mRows.every((r) => {
      const rng = r.querySelector('[data-yrange]');
      return rng.hidden === false && rng.disabled === false && rng.max === '1' &&
        rng.getAttribute('data-lo') === null && rng.getAttribute('data-hi') === null;
    }));
  const yBefore0 = parseFloat(mRows[0].querySelector('[data-yv]').value);
  const yBefore2 = parseFloat(mRows[2].querySelector('[data-yv]').value);
  const rng1 = mRows[1].querySelector('[data-yrange]');
  env.resetCounters();
  rng1.value = '0.8';
  rng1.dispatchEvent({ type: 'input', target: rng1 });
  ok('manual 拖动第 2 行滑块 input：仅该行 Y 变为 0.8 且其余行不变，实时重算不写 URL',
    near(parseFloat(mRows[1].querySelector('[data-yv]').value), 0.8, 1e-6) &&
    near(parseFloat(mRows[0].querySelector('[data-yv]').value), yBefore0, 1e-6) &&
    near(parseFloat(mRows[2].querySelector('[data-yv]').value), yBefore2, 1e-6) &&
    env.getCounts().buildMultiCalls === 1 && env.getCounts().replaceCount === 0);
  rng1.dispatchEvent({ type: 'change', target: rng1 });
  ok('manual 拖动第 2 行滑块 change：写入 URL', env.getCounts().replaceCount === 1);

  const yv0 = mRows[0].querySelector('[data-yv]');
  const rng0 = mRows[0].querySelector('[data-yrange]');
  yv0.value = '2.5';
  yv0.dispatchEvent({ type: 'input', target: yv0 });
  ok('manual 输入 Y=2.5：滑块 max 自动扩至 2.5 且 value 不被截断',
    rng0.max === '2.5' && parseFloat(rng0.value) === 2.5,
    `max=${rng0.max} val=${rng0.value}`);
  yv0.dispatchEvent({ type: 'change', target: yv0 });
  ok('manual 输入 Y=2.5 change：URL 写入 2.5000',
    new URL(env.getUrl()).searchParams.get('mp').includes('2.5000'),
    env.getUrl());
}

{
  const env = createEnv();
  env.el('vol-space').value = 'custom-multi';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  const nSel = env.el('vol-custom-n');
  nSel.value = '1'; nSel.dispatchEvent({ type: 'change', target: nSel });
  const row = () => env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri')[0];
  row().querySelector('[data-x]').value = '0.1702';
  row().querySelector('[data-y]').value = '0.7965';
  row().querySelector('[data-yv]').value = '1';
  row().querySelector('[data-yv]').dispatchEvent({ type: 'change', target: row().querySelector('[data-yv]') });
  const urlOk = env.getUrl();

  env.el('vol-custom-wyv').value = '0';
  env.el('vol-custom-wyv').dispatchEvent({ type: 'change', target: env.el('vol-custom-wyv') });
  ok('Yw：0 被拦截并保留上次绘图', env.statusEl.textContent.includes('未应用') && env.getUrl() === urlOk,
    env.statusEl.textContent);

  env.el('vol-custom-wyv').value = '2';
  env.el('vol-custom-wyv').dispatchEvent({ type: 'change', target: env.el('vol-custom-wyv') });
  ok('Yw=2：即时生效并写入 URL', new URL(env.getUrl()).searchParams.get('mp').includes(',2.0000'),
    env.getUrl());
  ok('Yw=2：状态栏写明参考白 Yw', env.statusEl.textContent.includes('Yw = 2.0000'), env.statusEl.textContent);
}

{
  const oneSum = createEnv('?space=custom-multi&mp=0.1702,0.7965*sum*1');
  ok('冷启动 sum/1 基色：基色数 = 1', oneSum.el('vol-custom-n').value === '1');
  ok('冷启动 sum/1 基色：手动 + wpreset=sum',
    oneSum.el('vol-custom-ymode').value === 'manual' && oneSum.el('vol-custom-wpreset').value === 'sum');
  ok('冷启动 sum：xy 与 Yw 均隐藏',
    oneSum.windowMock.document.querySelector('[data-vol-white-xy]').hidden === true &&
    oneSum.windowMock.document.querySelector('[data-vol-white-y-wrap]').hidden === true);

  const twoYw = createEnv('?space=custom-multi&mp=0.4599,0.4106_0.3127,0.3290*0.3127,0.3290,2*0.5,0.5');
  ok('冷启动 2 基色 + Yw=2：基色数 = 2', twoYw.el('vol-custom-n').value === '2');
  ok('冷启动 2 基色 + Yw=2：wpreset=d65、xy 隐藏、Yw 回填 2.0000',
    twoYw.el('vol-custom-wpreset').value === 'd65' &&
    twoYw.windowMock.document.querySelector('[data-vol-white-xy]').hidden === true &&
    twoYw.el('vol-custom-wyv').value === '2.0000');
  ok('冷启动 2 基色 + Yw=2：两行 Y 都是 0.5',
    twoYw.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri').map((r) => r.querySelector('[data-yv]').value)
      .every((v) => v === '0.500000'));
}

/* ---------- 9. 批量粘贴 1/2 基色、auto 不足 3 合法行拦截、低维 xyY 下 K 标签 ---------- */
{
  const env = createEnv();
  env.el('vol-space').value = 'custom-multi';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  const modeSel = env.el('vol-custom-ymode');
  const autoOpt = modeSel.options.find((o) => o.value === 'auto');
  const nSel = env.el('vol-custom-n');
  const sumOpt = env.el('vol-custom-wpreset').options.find((o) => o.value === 'sum');

  // 批量粘贴 1 个基色
  env.el('vol-custom-primaries').value = 'G 0.1702 0.7965';
  env.el('vol-custom-parse').dispatchEvent({ type: 'click' });
  const rows1 = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  ok('批量粘贴 1 基色：N=1 且自动切到 manual',
    nSel.value === '1' && modeSel.value === 'manual' && autoOpt.disabled === true && sumOpt.hidden === false,
    `n=${nSel.value} mode=${modeSel.value} autoDis=${autoOpt.disabled}`);
  ok('批量粘贴 1 基色：填入坐标与默认 Y=1',
    rows1.length === 1 && rows1[0].querySelector('[data-x]').value === '0.1702' &&
    rows1[0].querySelector('[data-yv]').value === '1.000000');

  // 批量粘贴 2 个基色
  env.el('vol-custom-primaries').value = 'P1 0.4599 0.4106\nP2 0.3127 0.3290';
  env.el('vol-custom-parse').dispatchEvent({ type: 'click' });
  const rows2 = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  ok('批量粘贴 2 基色：N=2 且自动切到 manual',
    nSel.value === '2' && modeSel.value === 'manual' && autoOpt.disabled === true,
    `n=${nSel.value} mode=${modeSel.value}`);
  ok('批量粘贴 2 基色：两行默认 Y=0.5',
    rows2.length === 2 && rows2.every((r) => r.querySelector('[data-yv]').value === '0.500000'));

  // N=3, mode=auto 下仅 2 行合法坐标点应用，应被明确拦截并保留上次有效绘图
  nSel.value = '3';
  nSel.dispatchEvent({ type: 'change', target: nSel });
  modeSel.value = 'auto';
  modeSel.dispatchEvent({ type: 'change', target: modeSel });
  const rows3 = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  rows3[0].querySelector('[data-x]').value = '0.64';
  rows3[0].querySelector('[data-y]').value = '0.33';
  rows3[1].querySelector('[data-x]').value = '0.30';
  rows3[1].querySelector('[data-y]').value = '0.60';
  rows3[2].querySelector('[data-x]').value = '0.15';
  rows3[2].querySelector('[data-y]').value = '0.06';
  rows3[2].querySelector('[data-y]').dispatchEvent({ type: 'change', target: rows3[2].querySelector('[data-y]') });
  const validUrl = env.getUrl();

  const rows3After = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  rows3After[2].querySelector('[data-x]').value = '0.9';
  rows3After[2].querySelector('[data-y]').value = '0.9';
  env.resetCounters();
  rows3After[2].querySelector('[data-y]').dispatchEvent({ type: 'change', target: rows3After[2].querySelector('[data-y]') });
  ok('auto 模式合法基色不足 3 个：被拦截提示并保留原 URL',
    env.statusEl.textContent.includes('未应用') &&
    env.statusEl.textContent.includes('至少需要 3 个合法基色') &&
    env.getCounts().buildMultiCalls === 0 &&
    env.getUrl() === validUrl,
    env.statusEl.textContent);

  // 低维 K 标签在 xyY 下存在，且 actualWhiteOf 正常输出
  const low1Xyy = createEnv('?space=custom-multi&coord=xyy&mp=0.1702,0.7965*0.3127,0.3290*1');
  const lbls1 = low1Xyy.labelsEl.children.map((el) => el.textContent).filter(Boolean);
  ok('1 基色/xyY：顶点标签包含 K 与 P1', lbls1.includes('K') && lbls1.includes('P1'), lbls1.join(','));
  ok('1 基色/手动：状态栏由 actualWhiteOf 正常写入 Σ (x, y) 与 ΣY',
    low1Xyy.statusEl.textContent.includes('0.1702') && low1Xyy.statusEl.textContent.includes('ΣY = 1.000'),
    low1Xyy.statusEl.textContent);

  const low2Xyy = createEnv('?space=custom-multi&coord=xyy&mp=0.4599,0.4106_0.3127,0.3290*0.3127,0.3290*0.5,0.5');
  const lbls2 = low2Xyy.labelsEl.children.map((el) => el.textContent).filter(Boolean);
  ok('2 基色/xyY：顶点标签包含 K、P1、P2、Σ',
    lbls2.includes('K') && lbls2.includes('P1') && lbls2.includes('P2') && lbls2.includes('Σ'),
    lbls2.join(','));
}

/* ---------- 10. 行内联动 Y 滑块、锁通道、重置分配、通道命名与 *p / *a URL 冷启动 ---------- */
{
  const env = createEnv();
  env.el('vol-space').value = 'custom-multi';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  const rows4 = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  ok('4 基色默认命名：R, G, B, C',
    rows4.map((r) => r.querySelector('[data-name]').value).join(',') === 'R,G,B,C');
  ok('4 基色 auto：行内滑块与重置按钮可见、锁按钮隐藏',
    rows4.every((r) => r.querySelector('[data-yrange]').hidden === false && r.querySelector('[data-ylock]').hidden === true) &&
    env.el('vol-custom-reset-split').hidden === false);

  // 拖动第 4 行滑块（input 不重建 DOM、不写 URL；change 写 *a URL）
  const rowRef = rows4[0];
  const r3 = rows4[3].querySelector('[data-yrange]');
  const lo3 = parseFloat(r3.getAttribute('data-lo'));
  const hi3 = parseFloat(r3.getAttribute('data-hi'));
  const targetY3 = (lo3 + hi3) / 2;
  env.resetCounters();
  r3.value = String(targetY3);
  r3.dispatchEvent({ type: 'input', target: r3 });
  const rowsAfterDrag = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  const ys4 = rowsAfterDrag.map((r) => parseFloat(r.querySelector('[data-yv]').value));
  const sum4 = ys4.reduce((a, b) => a + b, 0);
  ok('4 基色滑块联动：不重建 DOM 行、ΣY ≈ 1 且只写一次几何',
    rowsAfterDrag[0] === rowRef && near(sum4, 1, 1e-4) && near(ys4[3], targetY3, 1e-3) &&
    env.getCounts().buildMultiCalls === 1 && env.getCounts().replaceCount === 0,
    `sum=${sum4.toFixed(6)} counts=${JSON.stringify(env.getCounts())}`);

  r3.dispatchEvent({ type: 'change', target: r3 });
  const mpUrl4 = new URL(env.getUrl()).searchParams.get('mp');
  ok('4 基色滑块松手 change：URL 写入 *a 前缀', mpUrl4 && mpUrl4.includes('*a'), env.getUrl());

  // N=3 auto 隐藏滑块与重置按钮且 Y 输入框 disabled
  env.el('vol-custom-n').value = '3';
  env.el('vol-custom-n').dispatchEvent({ type: 'change', target: env.el('vol-custom-n') });
  const rows3 = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  ok('3 基色 auto：隐藏滑块、锁按钮与重置按钮且 Y 只读',
    rows3.every((r) => r.querySelector('[data-yrange]').hidden === true &&
      r.querySelector('[data-ylock]').hidden === true &&
      r.querySelector('[data-yv]').disabled === true) &&
    env.el('vol-custom-reset-split').hidden === true);

  // 5 基色：锁 1 个通道再拖另一个通道
  env.el('vol-custom-n').value = '5';
  env.el('vol-custom-n').dispatchEvent({ type: 'change', target: env.el('vol-custom-n') });
  const p5 = [[0.64, 0.33], [0.30, 0.60], [0.15, 0.06], [0.3127, 0.3290], [0.068, 0.351]];
  const p5Rows = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  p5Rows.forEach((r, i) => {
    r.querySelector('[data-x]').value = String(p5[i][0]);
    r.querySelector('[data-y]').value = String(p5[i][1]);
  });
  p5Rows[4].querySelector('[data-y]').dispatchEvent({ type: 'change', target: p5Rows[4].querySelector('[data-y]') });
  const rows5 = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  ok('5 基色 auto：显示锁按钮', rows5.every((r) => r.querySelector('[data-ylock]').hidden === false));

  const lockBtn3 = rows5[3].querySelector('[data-ylock]');
  const lockedY3 = parseFloat(rows5[3].querySelector('[data-yv]').value);
  lockBtn3.dispatchEvent({ type: 'click' });
  ok('5 基色锁通道：最多锁 1 个，其余锁按钮禁用',
    lockBtn3.getAttribute('aria-pressed') === 'true' &&
    rows5[0].querySelector('[data-ylock]').disabled === true);

  const r0 = rows5[0].querySelector('[data-yrange]');
  const lo0 = parseFloat(r0.getAttribute('data-lo'));
  const hi0 = parseFloat(r0.getAttribute('data-hi'));
  const target0 = (lo0 + hi0) / 2;
  r0.value = String(target0);
  r0.dispatchEvent({ type: 'input', target: r0 });
  r0.dispatchEvent({ type: 'change', target: r0 });
  const ys5 = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri').map((r) => parseFloat(r.querySelector('[data-yv]').value));
  const sum5 = ys5.reduce((a, b) => a + b, 0);
  ok('5 基色锁一拖另一：被锁通道不变、ΣY ≈ 1 且 URL 含 *a',
    near(ys5[3], lockedY3, 1e-6) && near(ys5[0], target0, 1e-3) && near(sum5, 1, 1e-4) &&
    new URL(env.getUrl()).searchParams.get('mp').includes('*a'),
    `y3=${ys5[3]} vs ${lockedY3}, sum=${sum5}`);

  // 重置分配按钮清空锁定、清除 *a
  env.el('vol-custom-reset-split').dispatchEvent({ type: 'click' });
  const rows5Reset = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  ok('重置分配：清空锁定且 URL 移除 *a',
    rows5Reset.every((r) => r.querySelector('[data-ylock]').getAttribute('aria-pressed') === 'false') &&
    !new URL(env.getUrl()).searchParams.get('mp').includes('*a'),
    env.getUrl());

  // 批量粘贴保留名称，无名称自动推断
  env.el('vol-custom-primaries').value = 'Red 0.64 0.33\n0.30 0.60\nBlue 0.15 0.06';
  env.el('vol-custom-parse').dispatchEvent({ type: 'click' });
  const parsedNames = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri').map((r) => r.querySelector('[data-name]').value);
  ok('批量粘贴：保留自定义名称并自动推断空名称',
    parsedNames[0] === 'Red' && parsedNames[1] === 'G' && parsedNames[2] === 'Blue',
    JSON.stringify(parsedNames));

  // 示例按钮带真实通道名并体现在 1D/2D 顶点标签
  env.el('vol-custom-ex-1p').dispatchEvent({ type: 'click' });
  env.el('vol-coord').value = 'xyy';
  env.el('vol-coord').dispatchEvent({ type: 'change', target: env.el('vol-coord') });
  const lbl1p = env.labelsEl.children.map((el) => el.textContent).filter(Boolean);
  ok('单基色示例：1D 标签含 532nm', lbl1p.includes('532nm'), lbl1p.join(','));

  env.el('vol-custom-ex-2p').dispatchEvent({ type: 'click' });
  const lbl2p = env.labelsEl.children.map((el) => el.textContent).filter(Boolean);
  ok('双色温示例：2D 标签含 2700K 与 6500K', lbl2p.includes('2700K') && lbl2p.includes('6500K'), lbl2p.join(','));

  // 旧 *p URL 冷启动兼容
  const coldP = createEnv('?space=custom-multi&mp=0.6400,0.3300_0.3000,0.6000_0.1500,0.0600_0.3127,0.3290*0.3127,0.3290*p3,0.2500');
  const coldPy = coldP.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri').map((r) => parseFloat(r.querySelector('[data-yv]').value));
  ok('旧 *p URL 冷启动：保持 auto 模式并精确还原第 4 基色 Y=0.25',
    coldP.el('vol-custom-ymode').value === 'auto' && near(coldPy[3], 0.25, 1e-4) &&
    near(coldPy.reduce((a, b) => a + b, 0), 1, 1e-4),
    JSON.stringify(coldPy));

  // 新 *a URL 冷启动恢复
  const coldA = createEnv('?space=custom-multi&mp=0.6400,0.3300_0.3000,0.6000_0.1500,0.0600_0.3127,0.3290_0.0680,0.3510*0.3127,0.3290*a0.1500,0.4500,0.0500,0.2000,0.1500');
  const coldAy = coldA.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri').map((r) => parseFloat(r.querySelector('[data-yv]').value));
  const coldAr = coldA.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri').map((r) => parseFloat(r.querySelector('[data-yrange]').value));
  ok('新 *a URL 冷启动：保持 auto 模式并精确还原所有滑块位置',
    coldA.el('vol-custom-ymode').value === 'auto' &&
    near(coldAy[0], 0.15, 1e-4) && near(coldAy[1], 0.45, 1e-4) && near(coldAy[3], 0.2, 1e-4) &&
    near(coldAr[1], 0.45, 1e-4),
    JSON.stringify(coldAy));
}


/* ---------- 11. RGBW 驱动模拟：面板切换、实时重算、包络与 URL ---------- */
{
  const env = createEnv();
  env.flushRaf(16);
  const legend = () => env.legendEl.children.map((li) => li.textContent).join(' | ');

  ok('RGBW：默认不显示面板', env.rgbwPanel.hidden === true, String(env.rgbwPanel.hidden));
  env.el('vol-space').value = 'rgbw-sim';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  env.flushRaf(32);
  ok('RGBW：选中后面板显示、自定义多基色面板隐藏',
    env.rgbwPanel.hidden === false &&
    env.windowMock.document.querySelector('[data-vol-custom]').hidden === true);
  ok('RGBW：状态栏分别给出参考白、驱动白与四通道全开 Y',
    env.rgbwStatus.textContent.includes('参考白 Y = 1.00') &&
    env.rgbwStatus.textContent.includes('驱动白 Y = 1.50') &&
    env.rgbwStatus.textContent.includes('独立全开 Y = 1.50') &&
    env.rgbwStatus.textContent.includes('poynton note'),
    env.rgbwStatus.textContent);
  ok('RGBW：URL 写入 space=rgbw-sim 与 rgbw 参数',
    new URL(env.getUrl()).searchParams.get('space') === 'rgbw-sim' &&
    new URL(env.getUrl()).searchParams.get('rgbw') === 'primaries-srgb-rec709,poynton,0.50,clo,1',
    env.getUrl());
  let st = env.windowMock.__volState();
  ok('RGBW：几何建出且是当前主空间',
    st.primary === 'rgbw-sim' && st.missing === 0 && st.wlo === 1.5, JSON.stringify(st));
  ok('RGBW：包络线框已上传',
    env.windowMock.__vol.layers.some((l) => l.key === 'overlayRgbwEnv'),
    JSON.stringify(env.windowMock.__vol.layers));
  ok('RGBW：图例有实体与包络条目',
    legend().includes('实体 · RGBW 驱动模拟') && legend().includes('理论硬件包络'), legend());

  /* 切算法：WLO 与几何即时变化 */
  env.el('vol-rgbw-mode').value = 'additive';
  env.el('vol-rgbw-mode').dispatchEvent({ type: 'change', target: env.el('vol-rgbw-mode') });
  env.flushRaf(48);
  st = env.windowMock.__volState();
  ok('RGBW：切到加色替代后 WLO = 1.00 且几何重建',
    st.wlo === 1 && env.rgbwStatus.textContent.includes('驱动白 Y = 1.00') &&
    env.rgbwStatus.textContent.includes('独立全开 Y = 1.50') &&
    env.el('vol-rgbw-ref').options[1].textContent.includes('Y = 1.00') &&
    new URL(env.getUrl()).searchParams.get('rgbw').includes('additive'),
    JSON.stringify(st) + ' / ' + env.getUrl());
  ok('RGBW：加色替代状态栏带自己的特征句',
    env.rgbwStatus.textContent.includes('additive note'), env.rgbwStatus.textContent);

  /* 参考白标尺 */
  env.el('vol-rgbw-ref').value = 'wlo';
  env.el('vol-rgbw-ref').dispatchEvent({ type: 'change', target: env.el('vol-rgbw-ref') });
  ok('RGBW：参考白标尺写入 URL',
    new URL(env.getUrl()).searchParams.get('rgbw').includes(',wlo,'), env.getUrl());

  /* β 滑块：input 实时重算不写 URL，change 落盘 */
  env.resetCounters();
  const beta = env.el('vol-rgbw-beta');
  beta.value = '0.40';
  beta.dispatchEvent({ type: 'input', target: beta });
  beta.value = '0.30';
  beta.dispatchEvent({ type: 'input', target: beta });
  ok('RGBW：同帧多个 input 先排队', env.getCounts().buildSurfaceCalls === 0);
  env.flushRaf(56);
  ok('RGBW：拖 β 实时重算且不写 URL',
    env.getCounts().buildSurfaceCalls === 1 && env.getCounts().replaceCount === 0 &&
    env.windowMock.__volState().rgbw.beta === 0.3,
    JSON.stringify(env.getCounts()));
  ok('RGBW：拖 β 时读数同步', env.el('vol-rgbw-beta-val').textContent === 'β = 0.30',
    env.el('vol-rgbw-beta-val').textContent);
  beta.dispatchEvent({ type: 'change', target: beta });
  ok('RGBW：松手后 β 写入 URL',
    new URL(env.getUrl()).searchParams.get('rgbw').includes('0.30') &&
    env.getCounts().buildSurfaceCalls === 1 && env.getCounts().replaceCount === 1, env.getUrl());

  for (const value of ['0.35', '0.70', '0.55']) {
    beta.value = value;
    beta.dispatchEvent({ type: 'input' });
    env.flushRaf(58);
  }
  ok('RGBW：动态包络缓存固定为一条', env.windowMock.__volState().rgbwEnvelopeCacheEntries === 1);
  beta.value = '0.60';
  beta.dispatchEvent({ type: 'input' });
  beta.dispatchEvent({ type: 'change' });
  env.flushRaf(60);
  ok('RGBW：帧前 change 应用并保存最后 β',
    env.windowMock.__volState().rgbw.beta === 0.6 &&
    new URL(env.getUrl()).searchParams.get('rgbw').includes('0.60'));

  /* 包络开关：只改画不画，不动相机 */
  const before = env.windowMock.__volState();
  env.el('vol-rgbw-env').checked = false;
  env.el('vol-rgbw-env').dispatchEvent({ type: 'change', target: env.el('vol-rgbw-env') });
  env.flushRaf(64);
  const after = env.windowMock.__volState();
  ok('RGBW：取消包络后图例条目消失并写入 env=0',
    !legend().includes('包络') && new URL(env.getUrl()).searchParams.get('rgbw').endsWith(',0'),
    legend() + ' / ' + env.getUrl());
  ok('RGBW：包络开关不改变相机',
    near(after.fitDist, before.fitDist, 1e-9) && near(after.fitHalfH, before.fitHalfH, 1e-9) &&
    near(after.dist, before.dist, 1e-9) && near(after.zoom, before.zoom, 1e-9),
    `before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);

  /* 切回自定义多基色：两块面板互斥 */
  env.el('vol-space').value = 'custom-multi';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  ok('RGBW：切回自定义多基色后两块面板互换',
    env.rgbwPanel.hidden === true &&
    env.windowMock.document.querySelector('[data-vol-custom]').hidden === false);
}

/* ---------- 12. RGBW 冷启动与坏链接兜底 ---------- */
{
  const cold = createEnv('?space=rgbw-sim&rgbw=primaries-rec2020,gain-clip,0.30,wlo,0');
  cold.flushRaf(32);
  ok('RGBW 冷启动：控件逐项还原',
    cold.el('vol-rgbw-base').value === 'primaries-rec2020' &&
    cold.el('vol-rgbw-mode').value === 'gain-clip' &&
    near(parseFloat(cold.el('vol-rgbw-beta').value), 0.3, 1e-9) &&
    cold.el('vol-rgbw-ref').value === 'wlo' &&
    cold.el('vol-rgbw-env').checked === false,
    `${cold.el('vol-rgbw-base').value}/${cold.el('vol-rgbw-mode').value}/${cold.el('vol-rgbw-beta').value}/${cold.el('vol-rgbw-ref').value}/${cold.el('vol-rgbw-env').checked}`);
  ok('RGBW 冷启动：面板可见、状态栏驱动白 Y = 1.30',
    cold.rgbwPanel.hidden === false && cold.rgbwStatus.textContent.includes('驱动白 Y = 1.30'),
    cold.rgbwStatus.textContent);
  ok('RGBW 冷启动：基底与算法生效、包络关闭',
    cold.windowMock.__volState().rgbw.base === 'primaries-rec2020' &&
    cold.windowMock.__volState().rgbw.mode === 'gain-clip' &&
    !cold.windowMock.__vol.layers.some((l) => l.key === 'overlayRgbwEnv'),
    JSON.stringify(cold.windowMock.__volState().rgbw));

  /* 坏链接：未知基底 / 算法 / 越界 β / 未知标尺都退回默认，不抛错 */
  const bad = createEnv('?space=rgbw-sim&rgbw=bogus,nope,9,xx,1');
  bad.flushRaf(32);
  ok('RGBW 坏链接：基底 / 算法 / β / 标尺逐项兜底',
    bad.el('vol-rgbw-base').value === 'primaries-srgb-rec709' &&
    bad.el('vol-rgbw-mode').value === 'poynton' &&
    near(parseFloat(bad.el('vol-rgbw-beta').value), 2, 1e-9) &&
    bad.el('vol-rgbw-ref').value === 'clo',
    `${bad.el('vol-rgbw-base').value}/${bad.el('vol-rgbw-mode').value}/${bad.el('vol-rgbw-beta').value}/${bad.el('vol-rgbw-ref').value}`);
}

/* ---------- 13. Part A：大尺度色体的相机与裁剪面 ---------- */
{
  const env = createEnv();
  env.el('vol-coord').value = 'xyz';
  env.el('vol-coord').dispatchEvent({ type: 'change', target: env.el('vol-coord') });
  env.el('vol-space').value = 'custom-multi';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  env.el('vol-custom-ymode').value = 'manual';
  env.el('vol-custom-ymode').dispatchEvent({ type: 'change', target: env.el('vol-custom-ymode') });
  const rows = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  /* 先给一版尺度正常的色体（ΣY = 1），再把 W 的 Y 拉到 50 */
  const P = [[0.64, 0.33, 0.2], [0.30, 0.60, 0.7], [0.15, 0.06, 0.1], [0.3127, 0.329, 0.1]];
  rows.forEach((r, i) => {
    r.querySelector('[data-x]').value = String(P[i][0]);
    r.querySelector('[data-y]').value = String(P[i][1]);
    r.querySelector('[data-yv]').value = String(P[i][2]);
  });
  rows[3].querySelector('[data-yv]').dispatchEvent({ type: 'change', target: rows[3].querySelector('[data-yv]') });
  env.flushRaf(48);

  /* 先放大到 2×：接着色体尺度剧变时，补偿不能把 zoom 顶死在 2 上 */
  const zoomBase = env.windowMock.__volState();
  env.windowMock.__volSet({ dist: zoomBase.fitDist / 2 });
  ok('Part A：缩放前置条件成立（zoom = 2）',
    near(env.windowMock.__volState().zoom, 2, 1e-9), String(env.windowMock.__volState().zoom));

  rows[3].querySelector('[data-yv]').value = '50';
  rows[3].querySelector('[data-yv]').dispatchEvent({ type: 'change', target: rows[3].querySelector('[data-yv]') });
  env.flushRaf(64);
  const stZoom = env.windowMock.__volState();
  ok('Part A：色体尺度剧变后 zoom 回到 1（不把画幅顶穿）',
    near(stZoom.zoom, 1, 1e-12) && near(stZoom.dist, stZoom.fitDist, 1e-9),
    `zoom=${stZoom.zoom} dist=${stZoom.dist} fitDist=${stZoom.fitDist}`);

  const st = env.windowMock.__volState();
  const bbox = env.windowMock.__vol.bbox;
  const corners = [];
  for (let c = 0; c < 8; c++) {
    corners.push([bbox[(c & 1) ? 1 : 0][0], bbox[(c & 2) ? 1 : 0][1], bbox[(c & 4) ? 1 : 0][2]]);
  }
  const cp = Math.cos(st.pitch), sp = Math.sin(st.pitch);
  const dir = [cp * Math.sin(st.yaw), sp, cp * Math.cos(st.yaw)];
  function depthRange(s2) {
    let lo = Infinity, hi = -Infinity;
    for (const q of corners) {
      const d = (q[0] - s2.fitCenter[0]) * dir[0] + (q[1] - s2.fitCenter[1]) * dir[1] +
        (q[2] - s2.fitCenter[2]) * dir[2];
      lo = Math.min(lo, s2.camDist - d);
      hi = Math.max(hi, s2.camDist - d);
    }
    return { lo, hi };
  }
  ok('Part A：自定义 Y=50 的色体外接半径 > 20', st.fitRadius > 20, String(st.fitRadius));
  ok('Part A：正交相机距离 = 2.5 × 半径（> 2 ×）',
    st.camDist >= st.fitRadius * 2 - 1e-9 && near(st.camDist, Math.max(3.4, st.fitRadius * 2.5), 1e-9),
    `camDist=${st.camDist} r=${st.fitRadius}`);
  const orthoDepth = depthRange(st);
  ok('Part A：正交近 / 远裁剪面完整包住所有顶点',
    st.near < orthoDepth.lo && st.far > orthoDepth.hi && st.near === 0.05,
    `near=${st.near} far=${st.far} depth=[${orthoDepth.lo.toFixed(2)}, ${orthoDepth.hi.toFixed(2)}]`);

  /* 旋转视角不改变取景中心，顶点仍全部落在裁剪面内 */
  env.windowMock.__volSet({ yaw: 1.05, pitch: 0.5 });
  env.flushRaf(64);
  const stR = env.windowMock.__volState();
  ok('Part A：旋转后取景中心不变（绕色体中心转）',
    near(stR.fitCenter[0], st.fitCenter[0], 1e-12) &&
    near(stR.fitCenter[1], st.fitCenter[1], 1e-12) &&
    near(stR.fitCenter[2], st.fitCenter[2], 1e-12));
  const cpR = Math.cos(stR.pitch), spR = Math.sin(stR.pitch);
  const dirR = [cpR * Math.sin(stR.yaw), spR, cpR * Math.cos(stR.yaw)];
  let loR = Infinity, hiR = -Infinity;
  for (const q of corners) {
    const d = (q[0] - stR.fitCenter[0]) * dirR[0] + (q[1] - stR.fitCenter[1]) * dirR[1] +
      (q[2] - stR.fitCenter[2]) * dirR[2];
    loR = Math.min(loR, stR.camDist - d);
    hiR = Math.max(hiR, stR.camDist - d);
  }
  ok('Part A：旋转后顶点仍不撞穿裁剪面', stR.near < loR && stR.far > hiR,
    `near=${stR.near} far=${stR.far} depth=[${loR.toFixed(2)}, ${hiR.toFixed(2)}]`);

  /* 透视：取消 d <= 12 硬上限 */
  env.el('vol-proj').value = 'persp';
  env.el('vol-proj').dispatchEvent({ type: 'change', target: env.el('vol-proj') });
  env.flushRaf(80);
  const stP = env.windowMock.__volState();
  const cpP = Math.cos(stP.pitch), spP = Math.sin(stP.pitch);
  const dirP = [cpP * Math.sin(stP.yaw), spP, cpP * Math.cos(stP.yaw)];
  let loP = Infinity, hiP = -Infinity;
  for (const q of corners) {
    const d = (q[0] - stP.fitCenter[0]) * dirP[0] + (q[1] - stP.fitCenter[1]) * dirP[1] +
      (q[2] - stP.fitCenter[2]) * dirP[2];
    loP = Math.min(loP, stP.camDist - d);
    hiP = Math.max(hiP, stP.camDist - d);
  }
  ok('Part A：透视距离超过旧上限 12 且 > 外接半径',
    stP.fitDist > 12 && stP.fitDist > stP.fitRadius,
    `fitDist=${stP.fitDist} r=${stP.fitRadius}`);
  ok('Part A：透视近 / 远裁剪面完整包住所有顶点',
    stP.near < loP && stP.far > hiP,
    `near=${stP.near.toFixed(2)} far=${stP.far.toFixed(2)} depth=[${loP.toFixed(2)}, ${hiP.toFixed(2)}]`);
}

/* ---------- 12. 三维光谱轨迹自动关闭与屏蔽（无确认参考白 / 标尺不一致） ---------- */
{
  const env = createEnv('?voldebug=1&space=primaries-srgb-rec709&coord=lab');
  const locChk = env.el('vol-ov-locus');
  ok('光谱轨迹默认在 sRGB/Lab 可用且勾选',
    locChk.disabled === false && locChk.checked === true &&
    env.windowMock.__volState().locusValid === true);

  // 切到 RGBW WLO（Yw = 1.5 ≠ 1）→ 自动关闭并禁用，图例移除，图层清零
  env.el('vol-space').value = 'rgbw-sim';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  ok('RGBW CLO (Yw=1) 下光谱轨迹仍可用', locChk.disabled === false && locChk.checked === true);

  env.el('vol-rgbw-ref').value = 'wlo';
  env.el('vol-rgbw-ref').dispatchEvent({ type: 'change', target: env.el('vol-rgbw-ref') });
  ok('RGBW WLO (Yw=1.5) 下自动关闭并屏蔽光谱轨迹开关',
    locChk.disabled === true && locChk.checked === false &&
    env.windowMock.__volState().locusValid === false &&
    env.windowMock.__volState().locusReason === 'white-scale' &&
    !env.windowMock.__vol.layers.some((l) => l.key === 'overlayLocus'));

  // 切到自定义多基色 manual Y → 仍禁用
  env.el('vol-space').value = 'custom-multi';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  ok('自定义多基色 auto/D65 恢复可用并还原用户原勾选态',
    locChk.disabled === false && locChk.checked === true &&
    env.windowMock.__volState().locusValid === true);

  env.el('vol-custom-ymode').value = 'manual';
  env.el('vol-custom-ymode').dispatchEvent({ type: 'change', target: env.el('vol-custom-ymode') });
  ok('自定义多基色 manual-Y 自动关闭并屏蔽光谱轨迹开关',
    locChk.disabled === true && locChk.checked === false &&
    env.windowMock.__volState().locusReason === 'manual-y' &&
    !env.windowMock.__vol.layers.some((l) => l.key === 'overlayLocus'));

  // 切回 sRGB：自动解锁并恢复勾选
  env.el('vol-space').value = 'primaries-srgb-rec709';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  ok('切回 sRGB/Lab 后自动解锁并恢复原勾选态',
    locChk.disabled === false && locChk.checked === true &&
    env.windowMock.__vol.layers.some((l) => l.key === 'overlayLocus'));
}

{
  const env = createEnv('?coord=xyz');
  const version = () => env.host.getAttribute('data-vol-state-version');
  const drawn = () => env.host.getAttribute('data-vol-rendered-version');
  ok('首次有效帧绘制前未标记就绪', Number(version()) > 0 && !drawn());
  env.flushRaf(16);
  ok('XYZ：反射法线 Z 与渲染手系同步',
    env.shaders.some((src) => src.includes('aNor.z * uZSign')) && env.uniforms.get('uZSign') === -1);
  ok('首次有效帧绘制后提交状态版本', drawn() === version());
  function normalDots() {
    const { pos, nor } = env.getSurface();
    const row = 31;
    const centre = 3 * (4 * row * row + 15 * row + 15); // B = 0 at R = G = 0.5
    const normal = Array.from(nor.subarray(centre, centre + 3));
    normal[2] *= env.uniforms.get('uZSign');
    return [row, 1].map((step) => {
      const tangent = normal.map((_, i) => pos[centre + 3 * step + i] - pos[centre + i]);
      return tangent.reduce((sum, component, i) => sum + component * normal[i], 0) / Math.hypot(...tangent);
    });
  }
  ok('XYZ：默认左手系 B=0 法线垂直于两条网格边', normalDots().every((d) => near(d, 0, 3e-6)));
  const hand = env.el('vol-rh');
  for (const checked of [true, false]) {
    hand.checked = checked;
    hand.dispatchEvent({ type: 'change' });
    ok('手系改变后等待新版本绘制', drawn() !== version());
    env.flushRaf(32);
    ok('XYZ：手系切换后法线反射一致', env.uniforms.get('uZSign') === (checked ? 1 : -1));
    ok('手系改变后的绘制标记对应当前版本', drawn() === version());
    ok('XYZ：切换手系后 B=0 法线仍垂直于两条网格边', normalDots().every((d) => near(d, 0, 3e-6)));
  }
}

{
  const env = createEnv('?coord=xyz');
  env.canvas.clientWidth = env.canvas.clientHeight = 374;
  for (const rightHanded of [false, true]) {
    const hand = env.el('vol-rh');
    hand.checked = rightHanded;
    hand.dispatchEvent({ type: 'change' });
    env.flushRaf(32);
    const names = env.labelsEl.children.filter(el => el.className.includes('is-axis-name') && el.textContent);
    ok('窄屏 XYZ 的三个轴名在画布内，右手系=' + rightHanded, names.length === 3 && names.every(el => {
      const x = parseFloat(el.style.left), y = parseFloat(el.style.top);
      return el.style.opacity === '1' && x >= el.offsetWidth / 2 && x <= 374 - el.offsetWidth / 2 &&
        y >= el.offsetHeight / 2 && y <= 374 - el.offsetHeight / 2;
    }), names.map(el => el.textContent + '=' + el.style.left + ',' + el.style.top).join(' '));
  }
}

console.log(`${pass} passed, ${fails.length} failed`);
if (fails.length) {
  fails.forEach((f) => console.log('  ✗ ' + f));
  process.exit(1);
}
