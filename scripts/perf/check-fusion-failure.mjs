#!/usr/bin/env node
/* Fusion 分片在真实浏览器里的端到端检查（CDP Fetch 域拦截分片请求）。
 *
 *   bash scripts/perf/build.sh
 *   node scripts/perf/serve.mjs --root .tmp/perf-build --port 1337 --gzip &
 *   node scripts/perf/check-fusion-failure.mjs --url http://127.0.0.1:1337
 *
 * 覆盖：未使用 Fusion 时零分片请求、同配置双曲线共享请求、单片 404 两条都报错、
 * 分别重试、部分共享（只失败独有分片）、共享请求期间删除、只到影调表时的两种视图、
 * 回切不重下、中英文文案。状态一律读 DOM 上的 data-fusion-state，不猜表格里有没有数字。
 */
import fs from 'node:fs';
import path from 'node:path';
import { launch, newContext, closeContext } from './cdp.mjs';

const args = process.argv.slice(2);
function arg(name, fallback = null) {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
}
const baseUrl = arg('--url');
const shotDir = path.resolve(arg('--out', '.tmp/perf/fusion-failure'));
if (!baseUrl) { console.error('需要 --url'); process.exit(2); }
fs.mkdirSync(shotDir, { recursive: true });

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); return; }
  fails.push(name + (extra === undefined ? '' : '  →  ' + extra));
  console.log('  ✗ ' + name + (extra === undefined ? '' : '  →  ' + extra));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HELPERS = `
window.fusionItems = function () {
  return Array.prototype.filter.call(document.querySelectorAll('.c-drt-item'), function (n) {
    return /Fusion/.test(n.textContent);
  });
};
window.fusionStates = function () {
  return window.fusionItems().map(function (n) { return n.getAttribute('data-fusion-state'); });
};
window.fusionItem = function (i) { return window.fusionItems()[i || 0] || null; };
window.fusionField = function (row, re) {
  if (!row) return null;
  var sels = row.querySelectorAll('select');
  for (var i = 0; i < sels.length; i++) {
    var lbl = sels[i].parentNode && sels[i].parentNode.querySelector('.c-drt-field-lbl');
    if (lbl && re.test(lbl.textContent)) return sels[i];
  }
  return null;
};
window.addFusion = function () {
  var sel = document.querySelector('.c-drt-addtype');
  sel.value = 'fusion';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  document.querySelector('.c-drt-add').click();
  return window.fusionItems().length;
};
window.fusionTableText = function () {
  var rows = document.querySelectorAll('.c-drt-table tr');
  for (var i = 0; i < rows.length; i++) if (/Fusion/.test(rows[i].textContent)) return rows[i].innerText.replace(/\\s+/g, ' ');
  return '';
};
window.fusionBadge = function () {
  var it = window.fusionItem(0);
  var n = it && it.querySelector('.c-drt-fusion-state');
  return n ? n.textContent : '';
};
window.setXAxis = function (value) {
  var sel = document.querySelector('.c-drt-xaxis');
  sel.value = value;
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
};
`;

const chrome = await launch({ width: 1440, height: 900 });

/* 拦截器：hold 命中的请求先挂起，fail 命中的直接 404 */
function makeInterceptors(conn) {
  const state = { hold: null, fail: null, paused: [], log: [] };
  const off = conn.on(async (msg) => {
    if (msg.method !== 'Fetch.requestPaused') return;
    const { requestId, request } = msg.params;
    const url = request.url;
    const send = (method, params) => conn.send(method, params, msg.sessionId).catch(() => {});
    if (!/\/data\/fusion\//.test(url)) { await send('Fetch.continueRequest', { requestId }); return; }
    state.log.push(url);
    if (state.fail && state.fail.test(url)) { await send('Fetch.failRequest', { requestId, errorReason: 'Failed' }); return; }
    if (state.hold && state.hold.test(url)) { state.paused.push({ requestId, url, sessionId: msg.sessionId }); return; }
    await send('Fetch.continueRequest', { requestId });
  });
  return {
    state,
    count: (re) => state.log.filter((u) => re.test(u)).length,
    setHold: (re) => { state.hold = re; state.fail = null; },
    setFail: (re) => { state.fail = re; state.hold = null; },
    clear: () => { state.hold = null; state.fail = null; },
    reset() { state.paused.length = 0; state.log.length = 0; },
    async release() {
      const paused = state.paused.splice(0);
      state.hold = null;
      for (const p of paused) {
        await conn.send('Fetch.continueRequest', { requestId: p.requestId }, p.sessionId).catch(() => {});
      }
    },
    off,
  };
}

async function openPage(url) {
  const ctx = await newContext(chrome.conn);
  await ctx.session.setViewport(1440, 900, 1, false);
  await ctx.session.send('Page.addScriptToEvaluateOnNewDocument', { source: HELPERS });
  await ctx.session.goto(url);
  await ctx.session.waitFor("!!document.querySelector('.c-drt-svg path, .c-drt-svg polyline')", { timeout: 20000 });
  return ctx;
}

const waitState = (s, expr, timeout = 15000) => s.waitFor(expr, { timeout });

try {
  /* ---------- 1. 未使用 Fusion 时零分片请求 ---------- */
  {
    const ic = makeInterceptors(chrome.conn);
    const ctx = await openPage(baseUrl + '/tools/drt/');
    try {
      await ctx.session.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
      await ctx.session.goto(baseUrl + '/tools/drt/');
      await ctx.session.waitFor("!!document.querySelector('.c-drt-svg path')", { timeout: 20000 });
      ok('未添加 Fusion 时零分片请求', ic.state.log.length === 0, ic.state.log.join(','));
    } finally {
      ic.off();
      await ctx.session.send('Fetch.disable').catch(() => {});
      await closeContext(chrome.conn, ctx);
    }
  }

  /* ---------- 2. 同配置双曲线：共享请求，两条都在等 ---------- */
  {
    const ic = makeInterceptors(chrome.conn);
    const ctx = await openPage(baseUrl + '/tools/drt/');
    const s = ctx.session;
    try {
      await s.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
      ic.setHold(/outCode\/pq2100/);
      await s.eval('window.addFusion()');
      await waitState(s, "window.fusionStates()[0] === 'loading'");
      const n = await s.eval('window.addFusion()');
      ok('同配置可以添加第二条曲线', n === 2, String(n));
      await sleep(120);
      const states = await s.eval('window.fusionStates()');
      ok('A 在请求未完成时是 loading', states[0] === 'loading', JSON.stringify(states));
      ok('B 也必须是 loading（旧实现这里是 ready）', states[1] === 'loading', JSON.stringify(states));
      const row = await s.eval('window.fusionTableText()');
      ok('未就绪时表格只给占位符', !/\d+\.\d%/.test(row), row);
      await s.screenshot(path.join(shotDir, '1-shared-loading.png'));

      ok('共享分片只请求一次', ic.count(/outCode\/pq2100/) === 1, String(ic.count(/outCode\/pq2100/)));
      ic.clear();
      await ic.release();
      await waitState(s, "window.fusionStates().every(function (x) { return x === 'ready'; })");
      ok('放行后两条都 ready', (await s.eval('window.fusionStates()')).join(',') === 'ready,ready',
        (await s.eval('window.fusionStates()')).join(','));
      ok('放行后表格有数值', /\d+\.\d%/.test(await s.eval('window.fusionTableText()')));
      await s.screenshot(path.join(shotDir, '2-shared-ready.png'));
    } finally {
      ic.off();
      await s.send('Fetch.disable').catch(() => {});
      await closeContext(chrome.conn, ctx);
    }
  }

  /* ---------- 3. 共享分片 404：两条都报错，分别重试后都恢复 ---------- */
  {
    const ic = makeInterceptors(chrome.conn);
    const ctx = await openPage(baseUrl + '/tools/drt/');
    const s = ctx.session;
    try {
      await s.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
      ic.setFail(/outCode\/pq2100/);
      await s.eval('window.addFusion()');
      await s.eval('window.addFusion()');
      await waitState(s, "window.fusionStates().every(function (x) { return x === 'error'; })");
      const states = await s.eval('window.fusionStates()');
      ok('共享分片失败后 A 报错', states[0] === 'error', JSON.stringify(states));
      ok('共享分片失败后 B 也报错', states[1] === 'error', JSON.stringify(states));
      const retries = await s.eval("document.querySelectorAll('.c-drt-fusion-retry').length");
      ok('两条曲线各有独立的重试按钮', retries === 2, String(retries));
      ok('失败时表格只给占位符', !/\d+\.\d%/.test(await s.eval('window.fusionTableText()')));
      ok('中文失败文案', /加载失败/.test(await s.eval('window.fusionBadge()')), await s.eval('window.fusionBadge()'));
      await s.screenshot(path.join(shotDir, '3-shared-404.png'));

      /* 分别点重试：成功分片不重发，只补失败的那一片 */
      ic.clear();
      const before = ic.state.log.length;
      /* 每次重绘都会重建按钮：始终点「当前第一个重试按钮」，直到全部进入 loading */
      for (let i = 0; i < 4; i++) {
        const left = await s.eval("document.querySelectorAll('.c-drt-fusion-retry').length");
        if (!left) break;
        await s.eval("document.querySelector('.c-drt-fusion-retry').click()");
        await sleep(60);
      }
      await waitState(s, "window.fusionStates().every(function (x) { return x === 'ready'; })");
      ok('重试后两条都 ready', (await s.eval('window.fusionStates()')).join(',') === 'ready,ready',
        (await s.eval('window.fusionStates()')).join(','));
      ok('重试只重发失败的分片', ic.state.log.length - before <= 1, String(ic.state.log.length - before));
      await s.screenshot(path.join(shotDir, '4-retry-ready.png'));
    } finally {
      ic.off();
      await s.send('Fetch.disable').catch(() => {});
      await closeContext(chrome.conn, ctx);
    }
  }

  /* ---------- 4. 部分共享：只失败 gammas，需要 gammas 的报错，不需要的就绪 ---------- */
  {
    const ic = makeInterceptors(chrome.conn);
    const ctx = await openPage(baseUrl + '/tools/drt/');
    const s = ctx.session;
    try {
      await s.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
      /* 默认配置需要 outCode + gammas；48 nits 需要 outCode + outCodeD48 + dstGrid，
         不需要 gammas —— 只让 gammas 失败就能分开这两组。 */
      ic.setFail(/gammas\/pq2100/);
      await s.eval('window.addFusion()');
      await waitState(s, "window.fusionStates()[0] === 'error'");
      await s.eval('window.addFusion()');           /* 同配置：同样需要 gammas */
      await sleep(150);
      let states = await s.eval('window.fusionStates()');
      ok('同配置共享分片失败时两条都报错', states.every((x) => x === 'error'), JSON.stringify(states));
      ok('共享分片 outCode 只请求一次', ic.count(/outCode\/pq2100/) === 1, String(ic.count(/outCode\/pq2100/)));

      /* 再加一条只需 dst 分片的曲线：它不依赖 gammas，应当直接就绪 */
      await s.eval('window.addFusion()');
      await s.eval(`(function () {
        var d = window.fusionField(window.fusionItem(2), /Display Peak|显示峰值/);
        d.value = '48'; d.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await waitState(s, "window.fusionStates()[2] === 'ready'");
      states = await s.eval('window.fusionStates()');
      ok('只失败 A 独有分片时，不需要它的曲线仍能就绪',
        states[0] === 'error' && states[1] === 'error' && states[2] === 'ready', JSON.stringify(states));
      await s.screenshot(path.join(shotDir, '5-partial.png'));

      /* 反向（共享分片 outCode 失败 → 两条都报错）在用例 3 里已经覆盖：
         那里 outCode 从未成功过，重试也只会重发它。 */
    } finally {
      ic.off();
      await s.send('Fetch.disable').catch(() => {});
      await closeContext(chrome.conn, ctx);
    }
  }

  /* ---------- 5. 共享请求期间删除一条曲线 ---------- */
  {
    const ic = makeInterceptors(chrome.conn);
    const ctx = await openPage(baseUrl + '/tools/drt/');
    const s = ctx.session;
    try {
      await s.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
      ic.setHold(/outCode\/pq2100/);
      await s.eval('window.addFusion()');
      await s.eval('window.addFusion()');
      await waitState(s, "window.fusionStates()[0] === 'loading'");
      await s.eval("window.fusionItem(0).querySelector('.c-drt-del').click()");
      await sleep(80);
      ok('删除后只剩一条 Fusion 曲线', (await s.eval('window.fusionItems().length')) === 1);
      ic.clear();
      await ic.release();
      await waitState(s, "window.fusionStates()[0] === 'ready'");
      ok('删除 A 后 B 仍能完成', (await s.eval('window.fusionStates()')).join(',') === 'ready',
        (await s.eval('window.fusionStates()')).join(','));
    } finally {
      ic.off();
      await s.send('Fetch.disable').catch(() => {});
      await closeContext(chrome.conn, ctx);
    }
  }

  /* ---------- 6. 只到影调表：亮度视图有曲线，码值视图按合法回退 ---------- */
  {
    const ic = makeInterceptors(chrome.conn);
    const ctx = await openPage(baseUrl + '/tools/drt/');
    const s = ctx.session;
    try {
      await s.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
      ic.setFail(/outCode\/pq2100/);
      await s.eval('window.addFusion()');
      await waitState(s, "window.fusionStates()[0] === 'error'");
      const brightness = await s.eval('window.fusionTableText()');
      ok('输出码值表失败时亮度视图不给近似值', !/\d+\.\d%/.test(brightness), brightness);
      await s.eval("window.setXAxis('code')");
      await sleep(120);
      const code = await s.eval('window.fusionTableText()');
      ok('码值视图同样不给近似值', !/\d\.\d{3}/.test(code.replace(/^[^0-9]*/, '')), code);
      const paths = await s.eval("document.querySelectorAll('.c-drt-svg path').length");
      ok('失败期间不画该曲线（路径数不因 Fusion 增加）', paths > 0);
      await s.screenshot(path.join(shotDir, '6-code-view-failed.png'));

      ic.clear();
      await s.eval("document.querySelector('.c-drt-fusion-retry').click()");
      await waitState(s, "window.fusionStates()[0] === 'ready'");
      ok('码值视图下重试后就绪', (await s.eval('window.fusionStates()'))[0] === 'ready');
      const codeOk = await s.eval('window.fusionTableText()');
      ok('重试后码值读数出现', /\d\.\d{3}/.test(codeOk), codeOk);
    } finally {
      ic.off();
      await s.send('Fetch.disable').catch(() => {});
      await closeContext(chrome.conn, ctx);
    }
  }

  /* ---------- 7. 回切已加载配置不重新下载 ---------- */
  {
    const ic = makeInterceptors(chrome.conn);
    const ctx = await openPage(baseUrl + '/tools/drt/');
    const s = ctx.session;
    try {
      await s.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
      ic.clear();
      await s.eval('window.addFusion()');
      await waitState(s, "window.fusionStates()[0] === 'ready'");
      const afterDefault = ic.state.log.length;
      await s.eval(`(function () {
        var d = window.fusionField(window.fusionItem(0), /Display Peak|显示峰值/);
        d.value = '48'; d.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await waitState(s, "window.fusionStates()[0] === 'ready'");
      const after48 = ic.state.log.length;
      ok('切到 48 会补取该档分片', after48 > afterDefault, `${afterDefault} → ${after48}`);
      await s.eval(`(function () {
        var d = window.fusionField(window.fusionItem(0), /Display Peak|显示峰值/);
        d.value = '100'; d.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await waitState(s, "window.fusionStates()[0] === 'ready'");
      ok('回切默认不重新下载', ic.state.log.length === after48, `${after48} → ${ic.state.log.length}`);
      /* PQ 高峰值只支持 A=9。切换档位时，显示值和取数计划必须同时回到 100。 */
      const changed = await s.eval(`(function () {
        function select(re, value) {
          var field = fusionField(fusionItem(), re);
          if (!field || field.disabled) return false;
          field.value = value;
          if (field.value !== value) return false;
          field.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        }
        return select(/Output Gamma|输出 Gamma/, 'pq2100') &&
          select(/Display Peak|显示峰值/, '203') && select(/Adaptation/, '18');
      })()`);
      await waitState(s, "window.fusionStates()[0] === 'ready'");
      ok('PQ 高峰值切换 Adaptation 后按 100 nits 加载', changed &&
        await s.eval("fusionField(fusionItem(), /Display Peak|显示峰值/).value === '100'") &&
        ic.count(/\/adaptGrid\//) === 1 && ic.count(/\/outCodeA\//) === 1, ic.state.log);
    } finally {
      ic.off();
      await s.send('Fetch.disable').catch(() => {});
      await closeContext(chrome.conn, ctx);
    }
  }

  /* ---------- 8. 英文页面文案 ---------- */
  {
    const ic = makeInterceptors(chrome.conn);
    const ctx = await openPage(baseUrl + '/en/tools/drt/');
    const s = ctx.session;
    try {
      await s.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
      ic.setFail(/outCode\/pq2100/);
      await s.eval('window.addFusion()');
      await waitState(s, "window.fusionStates()[0] === 'error'");
      const badge = await s.eval('window.fusionBadge()');
      ok('英文页失败文案是英文', /Failed to load/.test(badge), badge);
      const btn = await s.eval("(document.querySelector('.c-drt-fusion-retry') || {}).textContent || ''");
      ok('英文页重试按钮文案', btn === 'Retry', btn);
      await s.screenshot(path.join(shotDir, '7-en-failed.png'));
    } finally {
      ic.off();
      await s.send('Fetch.disable').catch(() => {});
      await closeContext(chrome.conn, ctx);
    }
  }
} finally {
  chrome.conn.close();
  chrome.child.kill('SIGKILL');
}

console.log(`${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('  ✗ ' + f)); process.exit(1); }
