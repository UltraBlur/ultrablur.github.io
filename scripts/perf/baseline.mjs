#!/usr/bin/env node
/* 性能基线：用 CDP 驱动 headless Chrome，对生产构建做可重复测量。
 *
 * 三种缓存场景必须分开，不能混成一句「冷启动」：
 *   cold   单页冷启动：每页每轮新建浏览器上下文，逐 URL 统计
 *   chain  首次连续访问：每轮新建上下文，四页连续访问；先按轮加总再取中位数
 *   warm   预热后重访：同一上下文先走完整个链，再正式测量，单独报缓存命中
 *
 *   bash scripts/perf/build.sh
 *   node scripts/perf/serve.mjs --root .tmp/perf-build --port 1333 --gzip \
 *        --log .tmp/perf/requests.ndjson &
 *   node scripts/perf/baseline.mjs --url http://127.0.0.1:1333 --out .tmp/perf/base --runs 5
 *
 * 流量按 Resource Timing 的**条目**统计（不是 URL 集合），同 URL 重试也计入；
 * 文档本身来自 navigation entry，不重复相加。超时与异常写进 failures，不静默排除。
 */
import fs from 'node:fs';
import path from 'node:path';
import { launch, newContext, closeContext, IN_PAGE_COLLECTOR, IN_PAGE_SNAPSHOT } from './cdp.mjs';

const args = process.argv.slice(2);
function arg(name, fallback = null) {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
}
const baseUrl = arg('--url');
const outDir = path.resolve(arg('--out', '.tmp/perf/baseline'));
const runs = Number(arg('--runs', '5'));
const only = (arg('--only', '') || '').split(',').filter(Boolean);
const want = (id) => only.length === 0 || only.includes(id);
if (!baseUrl) { console.error('需要 --url'); process.exit(2); }

fs.mkdirSync(path.join(outDir, 'shots'), { recursive: true });

const KNOWN_NOISE = [/favicon\.ico/];
const failures = [];

function stat(values) {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return { n: v.length, median: v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2, min: v[0], max: v[v.length - 1] };
}
const sum = (arr, pick) => arr.reduce((s, x) => s + (pick(x) || 0), 0);

/* ---------------- 场景 ---------------- */

const MODELS_PAGES = ['/models/', '/models/lab/', '/models/cam16/', '/en/models/lab/'];
/* 每个模型页要单独截的那张图：Lab 是 Munsell 等色相环，CAM16 是观看条件图 */
const MODEL_SHOT = {
  /* 总览页默认标签页里的图是色带 + 读数，没有 <svg>，按面板容器截 */
  '/models/': '[data-mv-panel]:not([hidden])',
  '/models/lab/': '[data-models-viz="munsell"] svg',
  '/en/models/lab/': '[data-models-viz="munsell"] svg',
  /* CAM16 页的观看条件图是 div 柱状图，不是 svg */
  '/models/cam16/': '[data-models-viz="cam"]',
};

function modelsScenario(page) {
  const id = 'models' + page.replace(/[^a-z0-9]+/gi, '-').replace(/-$/, '');
  return {
    id,
    url: page,
    readyExpr: "!!document.querySelector('[data-models-viz] svg') && document.querySelector('[data-models-viz] svg').childElementCount > 0",
    /* 首屏截图之外，再按容器截一张真正有图形的：Lab 取等色相环、CAM16 取观看条件图；
       总览页取当前标签页里的那一张（隐藏面板的 svg 尺寸为 0，会被跳过）。 */
    shotSelectors: {
      chart: MODEL_SHOT[page] || '[data-mv-panel]:not([hidden])',
    },
    probeExpr: `(function () {
      var svgs = document.querySelectorAll('[data-models-viz] svg');
      var first = svgs[0];
      var h1 = document.querySelector('h1');
      return {
        title: h1 ? h1.textContent.trim() : '',
        svgCount: svgs.length,
        paths: first ? first.childElementCount : 0,
        mounts: document.querySelectorAll('[data-mv-mounted]').length,
        loadError: document.querySelectorAll('.c-mv-loaderror').length,
        text: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 200)
      };
    })()`,
  };
}

const DRT_READY = "!!document.querySelector('.c-drt-svg path, .c-drt-svg polyline')";
/* 就绪判定：新构建把状态写在 data-fusion-state 上，优先用它；
   旧构建没有这个标记时退回到「表格该行的投影值列出现数字」——这是上一轮的
   判定方式，只用于对照旧构建，新构建永远走状态标记。 */
const FUSION_READY = `(function () {
  var items = document.querySelectorAll('.c-drt-item');
  for (var i = 0; i < items.length; i++) {
    if (!/Fusion/.test(items[i].textContent)) continue;
    if (items[i].hasAttribute('data-fusion-state')) {
      return items[i].getAttribute('data-fusion-state') === 'ready';
    }
    var rows = document.querySelectorAll('.c-drt-table tr');
    for (var j = 0; j < rows.length; j++) {
      if (!/Fusion/.test(rows[j].textContent)) continue;
      var tds = rows[j].querySelectorAll('td');
      for (var k = 2; k < tds.length; k++) if (/\\d/.test(tds[k].textContent)) return true;
    }
    return false;
  }
  return false;
})()`;

/* 每一步：先取快照 → 记 t0 → 执行 setup+click → 等就绪 → 再取快照 */
const DRT_STEPS = [
  {
    id: 'add-fusion',
    label: '添加 Fusion 曲线（pq2100 → gamma22, 1000→100, A9）',
    setup: `(function () {
      var sel = document.querySelector('.c-drt-addtype');
      sel.value = 'fusion';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`,
    click: '.c-drt-add',
    readyExpr: FUSION_READY,
  },
  {
    id: 'switch-dst-pq',
    label: '切到 48 nits / PQ 输出',
    setup: `(function () {
      var row = fusionItem();
      var oSel = fusionField(row, /Output Gamma|输出 Gamma/);
      var dSel = fusionField(row, /Display Peak|显示峰值/);
      if (!oSel || !dSel) return false;     /* 旧构建要等整表才渲染控件 */
      oSel.value = 'pq'; oSel.dispatchEvent(new Event('change', { bubbles: true }));
      row = fusionItem();                   /* buildList 会重建节点，必须重新查询 */
      dSel = fusionField(row, /Display Peak|显示峰值/);
      if (!dSel) return false;
      dSel.value = '48'; dSel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`,
    click: null,
    readyExpr: FUSION_READY,
  },
  {
    id: 'switch-adapt',
    label: '切到 Adaptation 18',
    setup: `(function () {
      var aSel = fusionField(fusionItem(), /Adaptation/);
      if (!aSel) return false;
      aSel.value = '18'; aSel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`,
    click: null,
    readyExpr: FUSION_READY,
  },
  {
    id: 'back-to-default',
    label: '回切默认（dst 100 / A 9）',
    setup: `(function () {
      var aSel = fusionField(fusionItem(), /Adaptation/);
      if (!aSel) return false;
      aSel.value = '9'; aSel.dispatchEvent(new Event('change', { bubbles: true }));
      var dSel = fusionField(fusionItem(), /Display Peak|显示峰值/);
      if (!dSel) return false;
      dSel.value = '100'; dSel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`,
    click: null,
    readyExpr: FUSION_READY,
  },
];

const DRT_HELPERS = `
window.fusionItem = function () {
  var items = document.querySelectorAll('.c-drt-item');
  for (var i = 0; i < items.length; i++) if (/Fusion/.test(items[i].textContent)) return items[i];
  return null;
};
window.fusionField = function (row, re) {
  if (!row) return null;
  var sels = row.querySelectorAll('select');
  for (var i = 0; i < sels.length; i++) {
    var lbl = sels[i].parentNode && sels[i].parentNode.querySelector('.c-drt-field-lbl');
    if (lbl && re.test(lbl.textContent)) return sels[i];
    if (!lbl && re.test((sels[i].parentNode && sels[i].parentNode.textContent) || '')) return sels[i];
  }
  return null;
};
window.drtProbe = function () {
  var names = [];
  var items = document.querySelectorAll('.c-drt-item-name');
  for (var i = 0; i < items.length; i++) names.push(items[i].textContent.trim());
  var t = document.querySelector('.c-drt-table');
  var fusionRow = null;
  var rows = document.querySelectorAll('.c-drt-table tr');
  for (var j = 0; j < rows.length; j++) if (/Fusion/.test(rows[j].textContent)) fusionRow = rows[j].innerText.replace(/\\s+/g, ' ');
  return {
    curves: names,
    fusionState: (document.querySelector('[data-fusion-state]') || {}).getAttribute
      ? document.querySelector('[data-fusion-state]').getAttribute('data-fusion-state') : null,
    fusionRow: fusionRow,
    table: t ? t.innerText.replace(/\\s+/g, ' ').slice(0, 320) : '',
    svgPaths: document.querySelectorAll('.c-drt-svg path, .c-drt-svg polyline').length,
    legend: Array.prototype.map.call(document.querySelectorAll('.c-drt-legend li'), function (n) {
      return n.textContent.trim();
    })
  };
};
`;

const DRT = {
  id: 'drt',
  url: '/tools/drt/',
  readyExpr: DRT_READY,
  probeExpr: 'window.drtProbe()',
  shotSelectors: { chart: '.c-drt-svg', legend: '.c-drt-legend', table: '.c-drt-table' },
};

const SHARED = [
  {
    id: 'gamut-volume', url: '/tools/gamut-volume/',
    readyExpr: "(function () { var c = document.querySelector('canvas'); return !!c && c.width > 0; })()",
    probeExpr: `({ canvas: !!document.querySelector('canvas'), text: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 160) })`,
  },
  {
    id: 'compare', url: '/tools/compare/',
    readyExpr: "!!document.querySelector('.c-cmp-svg path') && !!document.querySelector('.c-cmp-table tbody tr')",
    probeExpr: `({ rows: document.querySelectorAll('.c-cmp-table tbody tr').length, text: document.querySelector('.c-cmp-table') ? document.querySelector('.c-cmp-table').innerText.replace(/\\s+/g, ' ').slice(0, 200) : '' })`,
  },
  {
    id: 'inspector', url: '/tools/inspector/',
    readyExpr: "(function () { var c = document.querySelector('canvas'); return !!c && c.width > 0; })()",
    probeExpr: `({ canvas: !!document.querySelector('canvas'), text: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 160) })`,
  },
];

/* ---------------- 采集 ---------------- */

const COLLECTOR_SRC = IN_PAGE_COLLECTOR.replace(/\ntrue;\s*$/, '\n');

async function prepare(session, viewport) {
  await session.setViewport(viewport.w, viewport.h, viewport.dpr, viewport.mobile);
  await session.send('Page.addScriptToEvaluateOnNewDocument', { source: COLLECTOR_SRC + '\n' + DRT_HELPERS });
}

/* 缓存命中时 transferSize = 0 但 encodedBodySize 仍是资源大小：
   「完整下载次数」只数 transfer > 0 的条目，字节数两个都报。 */
function classify(resources) {
  const out = {
    munsellJsonDownloads: 0, munsellJsonTransfer: 0, munsellJsonEncoded: 0,
    munsellJs: 0, fusionData: 0, fusionDataTransfer: 0, js: 0, json: 0, cacheHits: 0,
  };
  for (const r of resources) {
    const name = r.name.split('?')[0];
    if (/munsell-points\.[0-9a-f]+\.json$/.test(name)) {
      out.munsellJsonEncoded += r.encoded || 0;
      out.munsellJsonTransfer += r.transfer || 0;
      if (r.transfer > 0) out.munsellJsonDownloads++;
    } else if (/munsell\.min\.[0-9a-f]+\.js$/.test(name)) {
      out.munsellJs++;
    }
    if (/\/data\/fusion\//.test(name)) { out.fusionData++; out.fusionDataTransfer += r.transfer || 0; }
    if (/\.js$/.test(name)) out.js++;
    if (/\.json$/.test(name)) out.json++;
    if (!r.transfer) out.cacheHits++;
  }
  return out;
}

async function visit(session, scenario, shotPath) {
  session.consoleErrors.length = 0;
  const t0 = Date.now();
  await session.goto(baseUrl + scenario.url);
  const navMs = Date.now() - t0;
  const waited = await session.waitFor(scenario.readyExpr, { timeout: 25000 });
  const readyMs = waited == null ? null : Date.now() - t0;
  await session.eval('document.fonts && document.fonts.ready ? document.fonts.ready.then(function(){return true}) : true', { awaitPromise: true }).catch(() => {});
  const snap = await session.eval(IN_PAGE_SNAPSHOT);
  const record = {
    url: scenario.url,
    navMs,
    readyMs,
    timedOut: readyMs == null,
    consoleErrors: session.consoleErrors.filter((e) => !KNOWN_NOISE.some((re) => re.test(e))),
    snap,
    probe: await session.eval(scenario.probeExpr).catch((e) => ({ error: String(e) })),
    kinds: classify(snap.resources || []),
    /* Resource Timing 的 resource 条目不含文档本身；若出现同名条目说明会重复相加 */
    documentAsResource: (snap.resources || []).some((r) => r.name === baseUrl + scenario.url),
  };
  if (shotPath) {
    await session.screenshot(shotPath).catch((e) => failures.push(`首屏截图失败 ${shotPath}: ${e.message}`));
    const dir = path.dirname(shotPath);
    for (const [name, sel] of Object.entries(scenario.shotSelectors || {})) {
      const file = path.join(dir, name + '-' + scenario.id + '.png');
      try {
        await session.screenshotElement(sel, file);
      } catch (e) {
        failures.push(`图表截图失败 ${file} (${sel}): ${e.message}`);
      }
    }
  }
  record.shots = shotPath ? path.dirname(shotPath) : null;
  return record;
}

async function runModels(session, label, shotsDir) {
  const pages = [];
  for (const p of MODELS_PAGES) {
    const sc = modelsScenario(p);
    pages.push(await visit(session, sc, shotsDir ? path.join(shotsDir, sc.id + '.png') : null));
  }
  return pages;
}

async function runDrt(session, shotsDir) {
  const initial = await visit(session, DRT, shotsDir ? path.join(shotsDir, 'drt-initial.png') : null);
  const steps = [];
  for (const step of DRT_STEPS) {
    /* 快照与起始时间必须在任何 change / click 之前：setup 本身就会触发请求 */
    const before = await session.eval(IN_PAGE_SNAPSHOT);
    const t0 = Date.now();
    let applied = true;
    if (step.setup) {
      applied = false;
      for (let attempt = 0; attempt < 120; attempt++) {
        applied = await session.eval(step.setup).catch(() => false);
        if (applied) break;
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    if (!applied) failures.push(`DRT ${step.id}: 控件在 6 s 内没有出现，操作无法执行`);
    if (step.click) await session.eval(`document.querySelector(${JSON.stringify(step.click)}).click()`);
    const waited = await session.waitFor(step.readyExpr, { timeout: 25000 });
    const elapsed = Date.now() - t0;
    await session.eval('document.fonts && document.fonts.ready ? document.fonts.ready.then(function(){return true}) : true', { awaitPromise: true }).catch(() => {});
    const after = await session.eval(IN_PAGE_SNAPSHOT);
    /* 按条目计：Resource Timing 数组只追加，切片就是这一步新产生的请求（同 URL 重试也计入） */
    const fresh = (after.resources || []).slice((before.resources || []).length);
    steps.push({
      id: step.id, label: step.label, elapsedMs: elapsed, timedOut: waited == null, applied,
      fresh: fresh.map((r) => ({ name: r.name, transfer: r.transfer, encoded: r.encoded })),
      freshTransfer: fresh.reduce((s, r) => s + (r.transfer || 0), 0),
      freshEncoded: fresh.reduce((s, r) => s + (r.encoded || 0), 0),
      kinds: classify(fresh),
      probe: await session.eval(DRT.probeExpr).catch((e) => ({ error: String(e) })),
    });
    if (shotsDir) {
      const base = path.join(shotsDir, 'drt-' + step.id);
      await session.screenshot(base + '.png').catch((e) => failures.push(`首屏截图失败 ${step.id}: ${e.message}`));
      for (const [name, sel] of Object.entries(DRT.shotSelectors)) {
        try {
          await session.screenshotElement(sel, base + '-' + name + '.png');
        } catch (e) {
          failures.push(`图表截图失败 ${base}-${name}.png (${sel}): ${e.message}`);
        }
      }
    }
  }
  const fusionInitial = (initial.snap.resources || []).filter((r) => /\/data\/fusion\//.test(r.name));
  return { initial, steps, fusionInitialRequests: fusionInitial.length };
}

async function runShared(session, shotsDir) {
  const pages = [];
  for (const s of SHARED) pages.push(await visit(session, s, shotsDir ? path.join(shotsDir, s.id + '.png') : null));
  return pages;
}

async function withContext(viewport, fn) {
  const ctx = await newContext(chrome.conn);
  try {
    await prepare(ctx.session, viewport);
    return await fn(ctx.session);
  } finally {
    await closeContext(chrome.conn, ctx);
  }
}

/* ---------------- 主流程 ---------------- */

const chrome = await launch({ width: 1440, height: 900 });
const VP = { desktop: { w: 1440, h: 900, dpr: 1, mobile: false }, mobile: { w: 390, h: 844, dpr: 2, mobile: true } };
const results = [];

try {
  for (let i = 1; i <= runs; i++) {
    const entry = { run: i, cold: {}, chain: {}, warm: {}, drt: null, shared: null };
    const shotBase = path.join(outDir, 'shots', `r${i}`);

    for (const [label, vp] of Object.entries(VP)) {
      if (!want('models-' + label)) continue;

      /* 单页冷启动：每页一个全新上下文 */
      const coldPages = [];
      for (const p of MODELS_PAGES) {
        const sc = modelsScenario(p);
        const rec = await withContext(vp, (s) => visit(s, sc, path.join(shotBase, 'cold-' + label, sc.id + '.png')));
        coldPages.push(rec);
        if (rec.timedOut) failures.push(`cold/${label}${p} 超时`);
      }
      entry.cold[label] = coldPages;

      /* 首次连续访问：一个上下文，四页连续 */
      entry.chain[label] = await withContext(vp, (s) => runModels(s, label, path.join(shotBase, 'chain-' + label)));

      /* 预热后重访：同一上下文先走一遍，再正式测量 */
      entry.warm[label] = await withContext(vp, async (s) => {
        await runModels(s, label, null);              // 预热，流量不计
        return runModels(s, label, path.join(shotBase, 'warm-' + label));
      });
    }

    if (want('drt')) entry.drt = await withContext(VP.desktop, (s) => runDrt(s, path.join(shotBase, 'drt')));
    if (want('shared')) entry.shared = await withContext(VP.desktop, (s) => runShared(s, path.join(shotBase, 'shared')));

    const stepTimeouts = (entry.drt ? entry.drt.steps.filter((x) => x.timedOut).map((x) => x.id) : []);
    if (stepTimeouts.length) failures.push(`run ${i}: DRT 步骤超时 ${stepTimeouts.join(',')}`);
    results.push(entry);
    console.error(`run ${i}/${runs} 完成${failures.length ? '（有失败）' : ''}`);
  }
} finally {
  chrome.conn.close();
  chrome.child.kill('SIGKILL');
}

fs.writeFileSync(path.join(outDir, 'runs.json'), JSON.stringify(results, null, 1));

/* ---------------- 汇总 ---------------- */

const lines = ['# 性能基线', '', `采集时间：${new Date().toISOString()}`, `运行次数：${runs}`, ''];
const fmt = (v) => (v == null ? 'N/A' : (Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)));

function tableFor(title, rows) {
  lines.push(`## ${title}`, '', '| 项目 | 中位数 | 最小 | 最大 | 样本 |', '|---|---|---|---|---|');
  for (const [name, values] of rows) {
    const s = stat(values);
    if (!s) { lines.push(`| ${name} | N/A | | | 0 |`); continue; }
    lines.push(`| ${name} | ${fmt(s.median)} | ${fmt(s.min)} | ${fmt(s.max)} | ${s.n} |`);
  }
  lines.push('');
}

for (const label of ['desktop', 'mobile']) {
  if (!want('models-' + label)) continue;
  const cold = results.flatMap((r) => r.cold[label] || []);
  const chain = results.map((r) => r.chain[label] || []);
  const warm = results.flatMap((r) => r.warm[label] || []);

  tableFor(`模型页 ${label} · 单页冷启动（每页每轮新上下文）`, [
    ['HTML encodedBodySize（B）', cold.map((p) => p.snap.documentEncoded)],
    ['HTML transferSize（B）', cold.map((p) => p.snap.documentTransfer)],
    ['页面总 transferSize（B）', cold.map((p) => p.snap.transferSize)],
    ['页面总 encodedBodySize（B）', cold.map((p) => p.snap.encodedBodySize)],
    ['请求数', cold.map((p) => p.snap.requests)],
    ['FCP (ms)', cold.map((p) => p.snap.fcps ?? p.snap.fcpFallback)],
    ['LCP (ms)', cold.map((p) => p.snap.lcp)],
    ['图形可用 (ms)', cold.map((p) => p.readyMs)],
  ]);

  tableFor(`模型页 ${label} · 首次连续访问（每轮四页加总）`, [
    ['四页总 transferSize（B）', chain.map((pages) => sum(pages, (p) => p.snap.transferSize))],
    ['四页总 encodedBodySize（B）', chain.map((pages) => sum(pages, (p) => p.snap.encodedBodySize))],
    ['四页总请求数', chain.map((pages) => sum(pages, (p) => p.snap.requests))],
    ['Munsell JSON 完整下载次数', chain.map((pages) => sum(pages, (p) => p.kinds.munsellJsonDownloads))],
    ['Munsell JSON 传输字节（B）', chain.map((pages) => sum(pages, (p) => p.kinds.munsellJsonTransfer))],
    ['Munsell JSON 编码字节（B）', chain.map((pages) => sum(pages, (p) => p.kinds.munsellJsonEncoded))],
    ['四页图形可用合计 (ms)', chain.map((pages) => sum(pages, (p) => p.readyMs))],
  ]);

  tableFor(`模型页 ${label} · 预热后重访（缓存命中）`, [
    ['HTML transferSize（B）', warm.map((p) => p.snap.documentTransfer)],
    ['页面总 transferSize（B）', warm.map((p) => p.snap.transferSize)],
    ['页面总 encodedBodySize（B）', warm.map((p) => p.snap.encodedBodySize)],
    ['请求数', warm.map((p) => p.snap.requests)],
    ['缓存命中条目数', warm.map((p) => p.kinds.cacheHits)],
    ['图形可用 (ms)', warm.map((p) => p.readyMs)],
  ]);

  const docDup = cold.concat(chain.flat(), warm).filter((p) => p.documentAsResource).length;
  lines.push(`文档重复计入的页面：${docDup}（应为 0）`, '');
}

if (want('drt')) {
  const drts = results.map((r) => r.drt).filter(Boolean);
  tableFor('DRT · Fusion（每轮新上下文）', [
    ['初始 Fusion 数据请求数', drts.map((d) => d.fusionInitialRequests)],
    ['初始页面 transferSize（B）', drts.map((d) => d.initial.snap.transferSize)],
    ['初始 FCP (ms)', drts.map((d) => d.initial.snap.fcps ?? d.initial.snap.fcpFallback)],
    ['初始 LCP (ms)', drts.map((d) => d.initial.snap.lcp)],
    ...DRT_STEPS.flatMap((s) => [
      [`${s.id} 耗时 (ms)`, drts.map((d) => (d.steps.find((x) => x.id === s.id) || {}).elapsedMs)],
      [`${s.id} 新增传输（B）`, drts.map((d) => (d.steps.find((x) => x.id === s.id) || {}).freshTransfer)],
      [`${s.id} 请求数`, drts.map((d) => ((d.steps.find((x) => x.id === s.id) || {}).fresh || []).length)],
    ]),
  ]);
}

if (want('shared')) {
  const shared = results.flatMap((r) => r.shared || []);
  tableFor('共享资源回归（每轮新上下文）', [
    ['页面总 transferSize（B）', shared.map((p) => p.snap.transferSize)],
    ['请求数', shared.map((p) => p.snap.requests)],
    ['FCP (ms)', shared.map((p) => p.snap.fcps ?? p.snap.fcpFallback)],
    ['图形可用 (ms)', shared.map((p) => p.readyMs)],
  ]);
}

/* 控制台错误与失败记录：都不静默 */
const consoleErrors = [...new Set(results.flatMap((r) => {
  const out = [];
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach(walk);
    if (Array.isArray(o.consoleErrors)) out.push(...o.consoleErrors.map((e) => '[' + (o.url || '') + '] ' + e));
    Object.values(o).forEach(walk);
  };
  walk(r);
  return out;
}))];
lines.push('## 控制台错误', '', consoleErrors.length ? consoleErrors.join('\n') : '无', '');
lines.push('## 失败记录', '', failures.length ? [...new Set(failures)].join('\n') : '无', '');

fs.writeFileSync(path.join(outDir, 'summary.md'), lines.join('\n'));
console.log('写入 ' + path.join(outDir, 'summary.md'));
if (failures.length) {
  console.error(`有 ${failures.length} 条失败记录，见 summary.md`);
  process.exitCode = 1;
}
