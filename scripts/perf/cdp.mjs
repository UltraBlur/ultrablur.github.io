#!/usr/bin/env node
/* 极简 Chrome DevTools Protocol 客户端（零依赖，用 Node 内置 WebSocket）。
   只实现性能基线需要的部分：启动 Chrome、创建浏览器上下文、导航、
   执行 JS、截图、读资源计时。 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const CHROME = process.env.CHROME_BIN
  || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

export async function launch({ width = 1440, height = 900, dpr = 1, userDataDir = null, extraArgs = [] } = {}) {
  const dir = userDataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'perf-chrome-'));
  const portFile = path.join(dir, 'DevToolsActivePort');
  try { fs.unlinkSync(portFile); } catch { /* 首次启动没有这个文件 */ }

  const args = [
    '--headless=new',
    // 本机 Chrome 的 renderer 沙箱在受限 shell 里起不来（Inspector.targetCrashed），
    // 只影响这个测量用实例；CHROME_NO_SANDBOX=0 可关掉。
    ...(process.env.CHROME_NO_SANDBOX === '0' ? [] : ['--no-sandbox']),
    '--remote-debugging-port=0',
    `--user-data-dir=${dir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-sync',
    '--metrics-recording-only',
    '--no-pings',
    '--disable-features=Translate,OptimizationHints,MediaRouter',
    '--enable-unsafe-swiftshader',       // WebGL 走 SwiftShader，保证无 GPU 也一致
    '--use-angle=swiftshader',
    '--force-device-scale-factor=' + dpr,
    `--window-size=${width},${height}`,
    '--hide-scrollbars',
    ...extraArgs,
    'about:blank',
  ];
  const child = spawn(CHROME, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d.toString(); });

  const deadline = Date.now() + 20000;
  let port = null;
  while (Date.now() < deadline) {
    if (fs.existsSync(portFile)) {
      const txt = fs.readFileSync(portFile, 'utf8').trim().split('\n');
      if (txt[0]) { port = Number(txt[0]); break; }
    }
    await sleep(80);
  }
  if (!port) {
    child.kill('SIGKILL');
    throw new Error('Chrome 未能在 20 s 内启动：\n' + stderr.slice(-2000));
  }
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const conn = new Connection(version.webSocketDebuggerUrl);
  await conn.open();
  return { child, port, dir, conn, version };
}

class Connection {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Set();
  }

  open() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', (e) => reject(new Error('CDP 连接失败：' + (e.message || 'unknown'))));
      ws.addEventListener('message', (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.id != null) {
          const p = this.pending.get(msg.id);
          if (!p) return;
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message + ' (' + JSON.stringify(msg.error.data || {}) + ')'));
          else p.resolve(msg.result);
          return;
        }
        for (const l of this.listeners) l(msg);
      });
    });
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  send(method, params = {}, sessionId = undefined) {
    const id = ++this.seq;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() { try { this.ws.close(); } catch { /* 已关闭 */ } }
}

export class Session {
  constructor(conn, sessionId) { this.conn = conn; this.id = sessionId; this.consoleErrors = []; }

  send(method, params) { return this.conn.send(method, params, this.id); }

  async init() {
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Log.enable').catch(() => {});
    this.conn.on((msg) => {
      if (msg.sessionId !== this.id) return;
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        this.consoleErrors.push('exception: ' + (d.exception?.description || d.text));
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.consoleErrors.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        this.consoleErrors.push('log: ' + (msg.params.entry.url || '') + ' ' + msg.params.entry.text);
      }
    });
  }

  async setViewport(width, height, dpr = 1, mobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: dpr, mobile,
      screenWidth: width, screenHeight: height,
    });
  }

  async goto(url, { timeout = 45000 } = {}) {
    let off;
    let timer;
    try {
      const loaded = new Promise((resolve) => {
        off = this.conn.on((msg) => {
          if (msg.sessionId === this.id && msg.method === 'Page.loadEventFired') resolve('load');
        });
        timer = setTimeout(() => resolve('timeout'), timeout);
      });
      const navigation = this.send('Page.navigate', { url }).then(({ errorText }) => {
        if (errorText) throw new Error('页面导航失败：' + errorText);
        return loaded;
      });
      return await Promise.race([navigation, loaded.then((state) => state === 'timeout' ? state : navigation)]);
    } finally {
      clearTimeout(timer);
      off();
    }
  }

  async eval(expression, { awaitPromise = false } = {}) {
    const r = await this.send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise, userGesture: true,
    });
    if (r.exceptionDetails) {
      throw new Error('页面求值失败：' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    }
    return r.result.value;
  }

  /** 轮询直到 fn 为真，再等一帧，返回耗时（毫秒）。不满足则返回 null。 */
  async waitFor(fnExpr, { timeout = 8000, interval = 30 } = {}) {
    const started = Date.now();
    const script = `(function(){ try { return !!(${fnExpr}); } catch (e) { return false; } })()`;
    while (Date.now() - started < timeout) {
      if (await this.eval(script)) {
        await this.eval('new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ r(true); }); }); })', { awaitPromise: true });
        return Date.now() - started;
      }
      await sleep(interval);
    }
    return null;
  }

  /** 滚动到元素可见，再按容器边界截图。取**第一个已渲染**的匹配项：
      模型总览页的四个标签页里只有一个是显示的，隐藏面板里的 <svg> 尺寸为 0。
      找不到可渲染元素或截图失败都抛错（调用方记失败）。 */
  async screenshotElement(selector, file) {
    const sel = JSON.stringify(selector);
    const scrolled = await this.eval(`(function () {
      var els = document.querySelectorAll(${sel});
      for (var i = 0; i < els.length; i++) {
        var r = els[i].getBoundingClientRect();
        if (r.width > 0 && r.height > 0) { els[i].scrollIntoView({ block: 'center', inline: 'nearest' }); return true; }
      }
      return false;
    })()`);
    if (!scrolled) throw new Error('没有可渲染的匹配元素 ' + selector);
    await this.eval('new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(function () { r(true); }); }); })', { awaitPromise: true });
    const box = await this.eval(`(function () {
      var els = document.querySelectorAll(${sel});
      for (var i = 0; i < els.length; i++) {
        var r = els[i].getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          return { x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height };
        }
      }
      return null;
    })()`);
    if (!box || !(box.w > 0 && box.h > 0)) throw new Error('元素尺寸为 0：' + selector);
    const shot = await this.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: { x: box.x, y: box.y, width: box.w, height: box.h, scale: 1 },
    });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    return file;
  }

  async screenshot(file, { fullPage = false } = {}) {
    let clip;
    if (fullPage) {
      const m = await this.send('Page.getLayoutMetrics');
      const w = Math.ceil(m.cssContentSize.width), h = Math.ceil(m.cssContentSize.height);
      clip = { x: 0, y: 0, width: w, height: h, scale: 1 };
    }
    const shot = await this.send('Page.captureScreenshot',
      clip ? { format: 'png', captureBeyondViewport: true, clip } : { format: 'png' });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    return file;
  }
}

export async function newContext(conn) {
  const { browserContextId } = await conn.send('Target.createBrowserContext', { disposeOnDetach: true });
  const { targetId } = await conn.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await conn.send('Target.attachToTarget', { targetId, flatten: true });
  const s = new Session(conn, sessionId);
  await s.init();
  return { session: s, browserContextId, targetId };
}

export async function closeContext(conn, ctx) {
  try { await conn.send('Target.disposeBrowserContext', { browserContextId: ctx.browserContextId }); } catch { /* 已释放 */ }
}

/* 页面内的统一采集：FCP/LCP/资源计时/长任务。导航后立刻注入观察者，
   paint 与 LCP 用 buffered 补齐。 */
export const IN_PAGE_COLLECTOR = `
window.__perf = { lcp: 0, cls: 0, long: [], paints: {} };
try {
  new PerformanceObserver(function (list) {
    list.getEntries().forEach(function (e) { window.__perf.paints[e.name] = e.startTime; });
  }).observe({ type: 'paint', buffered: true });
} catch (err) {}
try {
  new PerformanceObserver(function (list) {
    var e = list.getEntries(); var last = e[e.length - 1];
    if (last) window.__perf.lcp = last.startTime;
  }).observe({ type: 'largest-contentful-paint', buffered: true });
} catch (err) {}
try {
  new PerformanceObserver(function (list) {
    list.getEntries().forEach(function (e) {
      if (!e.hadRecentInput) window.__perf.cls += e.value;
    });
  }).observe({ type: 'layout-shift', buffered: true });
} catch (err) {}
try {
  new PerformanceObserver(function (list) {
    list.getEntries().forEach(function (e) {
      window.__perf.long.push({ start: e.startTime, dur: e.duration });
    });
  }).observe({ type: 'longtask', buffered: true });
} catch (err) {}
true;
`;

export const IN_PAGE_SNAPSHOT = `
(function () {
  var nav = performance.getEntriesByType('navigation')[0] || {};
  var res = performance.getEntriesByType('resource');
  var paints = Object.assign({}, window.__perf && window.__perf.paints);
  performance.getEntriesByType('paint').forEach(function (p) { paints[p.name] = p.startTime; });
  var byType = {};
  var totalTransfer = 0, totalEncoded = 0, totalDecoded = 0;
  res.forEach(function (r) {
    totalTransfer += r.transferSize || 0;
    totalEncoded += r.encodedBodySize || 0;
    totalDecoded += r.decodedBodySize || 0;
    var t = r.initiatorType || 'other';
    byType[t] = byType[t] || { n: 0, transfer: 0, encoded: 0 };
    byType[t].n += 1;
    byType[t].transfer += r.transferSize || 0;
    byType[t].encoded += r.encodedBodySize || 0;
  });
  var html = performance.getEntriesByType('resource').filter(function (r) {
    return r.initiatorType === 'navigation' || /document$/.test(r.name);
  });
  return {
    url: location.href,
    domContentLoaded: nav.domContentLoadedEventEnd || 0,
    load: nav.loadEventEnd || 0,
    fcps: paints['first-contentful-paint'] ?? null,
    fcpFallback: paints['first-paint'] ?? null,
    responseStart: nav.responseStart ?? null,
    domInteractive: nav.domInteractive ?? null,
    lcp: window.__perf ? window.__perf.lcp : null,
    cls: window.__perf ? window.__perf.cls : null,
    longTasks: window.__perf ? window.__perf.long : [],
    requests: res.length + 1,
    transferSize: totalTransfer + (nav.transferSize || 0),
    encodedBodySize: totalEncoded + (nav.encodedBodySize || 0),
    decodedBodySize: totalDecoded + (nav.decodedBodySize || 0),
    documentEncoded: nav.encodedBodySize || 0,
    documentTransfer: nav.transferSize || 0,
    byInitiator: byType,
    resources: res.map(function (r) {
      return { name: r.name, initiator: r.initiatorType, transfer: r.transferSize || 0,
               encoded: r.encodedBodySize || 0, decoded: r.decodedBodySize || 0,
               duration: r.duration };
    })
  };
})()
`;
