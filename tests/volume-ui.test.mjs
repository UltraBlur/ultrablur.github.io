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

  addSelect('vol-space', [['primaries-srgb-rec709', 'sRGB / Rec.709'], ['primaries-rec2020', 'Rec.2020'], ['custom-multi', '自定义多基色…']], 'primaries-srgb-rec709');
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
  addSelect('vol-custom-ymode', [['auto', 'auto'], ['manual', 'manual']], 'auto');
  addSelect('vol-custom-n', [['3', '3'], ['4', '4'], ['5', '5'], ['6', '6']], '4');
  const wg = makeEl('span'); wg.setAttribute('data-vol-white-group', '1'); customPanel.appendChild(wg);
  addSelect('vol-custom-wpreset', [['d65', 'D65'], ['d50', 'D50'], ['dci', 'DCI'], ['c', 'C'], ['custom', 'custom']], 'd65');
  const wx = makeEl('input', 'vol-custom-wx'); wx.value = '0.3127'; customPanel.appendChild(wx);
  const wy = makeEl('input', 'vol-custom-wy'); wy.value = '0.3290'; customPanel.appendChild(wy);
  const aw = makeEl('span'); aw.setAttribute('data-vol-actual-white', '1'); customPanel.appendChild(aw);
  const normBtn = makeEl('button', 'vol-custom-normalize'); customPanel.appendChild(normBtn);
  const pinWrap = makeEl('details'); pinWrap.setAttribute('data-vol-pin', '1'); customPanel.appendChild(pinWrap);
  addSelect('vol-custom-pinkey', [], '');
  const pinRange = makeEl('span'); pinRange.setAttribute('data-vol-pin-range', '1'); pinRange.hidden = true; customPanel.appendChild(pinRange);
  const pinVal = makeEl('input', 'vol-custom-pinval'); pinVal.value = '0'; pinRange.appendChild(pinVal);
  const pinRead = makeEl('span'); pinRead.setAttribute('data-vol-pinread', '1'); pinRange.appendChild(pinRead);
  const rowsEl = makeEl('div', 'vol-custom-rows'); customPanel.appendChild(rowsEl);
  const applyBtn = makeEl('button', 'vol-custom-apply'); customPanel.appendChild(applyBtn);
  const statusEl = makeEl('span'); statusEl.setAttribute('data-vol-custom-status', '1'); customPanel.appendChild(statusEl);
  const primTa = makeEl('textarea', 'vol-custom-primaries'); customPanel.appendChild(primTa);

  const gridChk = makeEl('input', 'vol-grid'); gridChk.checked = true; host.appendChild(gridChk);
  const ptrChk = makeEl('input', 'vol-ov-pointer'); ptrChk.checked = false; host.appendChild(ptrChk);
  const munChk = makeEl('input', 'vol-ov-munsell'); munChk.checked = false; host.appendChild(munChk);
  const locChk = makeEl('input', 'vol-ov-locus'); locChk.checked = true; host.appendChild(locChk);
  const ptsWrap = makeEl('div'); ptsWrap.setAttribute('data-vol-points', '1'); ptsWrap.hidden = true; host.appendChild(ptsWrap);
  const ptsChk = makeEl('input', 'vol-points'); ptsChk.checked = false; ptsWrap.appendChild(ptsChk);
  addSelect('vol-ref', [['', '无'], ['primaries-srgb-rec709', 'sRGB / Rec.709'], ['primaries-rec2020', 'Rec.2020'], ['custom-multi', '自定义多基色']], '');
  const condBox = makeEl('div'); condBox.setAttribute('data-vol-cond', '1'); condBox.hidden = true; host.appendChild(condBox);
  addSelect('vol-surround', [['average', 'Average'], ['dim', 'Dim'], ['dark', 'Dark']], 'average');
  addSelect('vol-la', [['0.05', '5%'], ['0.1', '10%'], ['0.2', '20%'], ['0.4', '40%']], '0.2');
  addSelect('vol-bg', [['0.1', '10%'], ['0.2', '20%'], ['0.4', '40%']], '0.2');
  addSelect('vol-proj', [['persp', 'Perspective'], ['ortho', 'Orthographic']], 'ortho');
  const autoChk = makeEl('input', 'vol-auto'); autoChk.checked = false; host.appendChild(autoChk);
  const topBtn = makeEl('button', 'vol-top'); host.appendChild(topBtn);
  const resetBtn = makeEl('button', 'vol-reset'); host.appendChild(resetBtn);

  const stage = makeEl('div'); stage.className = 'c-vol-stage'; host.appendChild(stage);
  const glMock = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
    ARRAY_BUFFER: 5, ELEMENT_ARRAY_BUFFER: 6, STATIC_DRAW: 7, DEPTH_TEST: 8,
    LEQUAL: 9, CULL_FACE: 10, BACK: 11, COLOR_BUFFER_BIT: 12, DEPTH_BUFFER_BIT: 13,
    FLOAT: 14, UNSIGNED_SHORT: 15, TRIANGLES: 16, BLEND: 17, SRC_ALPHA: 18,
    ONE_MINUS_SRC_ALPHA: 19, LINES: 20, POINTS: 21,
    createShader() { return {}; }, shaderSource() {}, compileShader() {}, getShaderParameter() { return true; },
    createProgram() { return {}; }, attachShader() {}, linkProgram() {}, getProgramParameter() { return true; },
    getAttribLocation() { return 0; }, getUniformLocation() { return {}; },
    createBuffer() { return {}; }, bindBuffer() {}, bufferData() {}, viewport() {},
    clearColor() {}, clear() {}, enable() {}, disable() {}, depthFunc() {}, cullFace() {},
    blendFunc() {}, useProgram() {}, uniformMatrix4fv() {}, uniform1f() {},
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
  const GeomSpy = Object.assign({}, GeomBase, {
    buildSurface() { buildSurfaceCalls++; return GeomBase.buildSurface.apply(GeomBase, arguments); },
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
    legendEl,
    coordNote,
    lumWrap,
    condBox,
    statusEl,
    windowMock: ctx,
    getUrl: () => currentUrl,
    getReplaceCount: () => replaceCount,
    resetCounters: () => { replaceCount = 0; buildSurfaceCalls = 0; buildMultiCalls = 0; },
    getCounts: () => ({ replaceCount, buildSurfaceCalls, buildMultiCalls }),
    flushRaf: (ts) => { const fns = rafQueue.splice(0, rafQueue.length); fns.forEach((f) => f(ts)); },
    rafLen: () => rafQueue.length,
    firePopstate: (search) => {
      currentUrl = 'https://example.com/tools/gamut-volume/' + search;
      (windowListeners.get('popstate') || []).forEach((fn) => fn({}));
    }
  };
}

/* ---------- 1. E: 点击应用只触发一次重建与写回 ---------- */
{
  const env = createEnv();
  env.el('vol-space').value = 'custom-multi';
  env.el('vol-space').dispatchEvent({ type: 'change', target: env.el('vol-space') });
  env.resetCounters();
  env.el('vol-custom-apply').dispatchEvent({ type: 'click' });
  const c = env.getCounts();
  ok('E：点一次应用只触发一次 buildMultiSurface', c.buildMultiCalls === 1, JSON.stringify(c));
  ok('E：点一次应用只触发一次 replaceState', c.replaceCount === 1, JSON.stringify(c));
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
  env.el('vol-custom-apply').dispatchEvent({ type: 'click' });
  const goodUrl = env.getUrl();
  ok('B：合法手动 ΣY=1.4 应用成功', env.statusEl.textContent.includes('ΣY = 1.400'), env.statusEl.textContent);

  // 填入负值 [-0.1, 0.7, 0.4]（applyCustom 重绘过表格，需重新取行）
  let rows2 = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  rows2[0].querySelector('[data-yv]').value = '-0.1';
  rows2[1].querySelector('[data-yv]').value = '0.7';
  rows2[2].querySelector('[data-yv]').value = '0.4';
  env.resetCounters();
  env.el('vol-custom-apply').dispatchEvent({ type: 'click' });
  ok('B：手填负 Y 被拒绝并提示未应用', env.statusEl.textContent.includes('未应用'), env.statusEl.textContent);
  ok('B：手填负 Y 不重建、不覆盖 URL', env.getCounts().buildMultiCalls === 0 && env.getUrl() === goodUrl);

  // 填入全零 [0, 0, 0]
  rows2.forEach((r) => { r.querySelector('[data-yv]').value = '0'; });
  env.el('vol-custom-apply').dispatchEvent({ type: 'click' });
  ok('B：全零 Y 被拒绝并提示未应用', env.statusEl.textContent.includes('未应用') && env.getUrl() === goodUrl, env.statusEl.textContent);

  // 填入三点重合 (0.3, 0.3)
  env.el('vol-custom-ymode').value = 'auto';
  env.el('vol-custom-ymode').dispatchEvent({ type: 'change', target: env.el('vol-custom-ymode') });
  const autoUrl = env.getUrl();
  rows2 = env.el('vol-custom-rows').querySelectorAll('.c-vol-custom-pri');
  rows2.forEach((r) => { r.querySelector('[data-x]').value = '0.3'; r.querySelector('[data-y]').value = '0.3'; });
  env.el('vol-custom-apply').dispatchEvent({ type: 'click' });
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
  env.el('vol-custom-apply').dispatchEvent({ type: 'click' });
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

console.log(`${pass} passed, ${fails.length} failed`);
if (fails.length) {
  fails.forEach((f) => console.log('  ✗ ' + f));
  process.exit(1);
}
