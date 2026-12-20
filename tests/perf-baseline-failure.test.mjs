/* Standalone Chrome integration test: node --test tests/perf-baseline-failure.test.mjs */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const baseline = fileURLToPath(new URL('../scripts/perf/baseline.mjs', import.meta.url));
const labPath = '/en/models/lab/';
const modelChart = '<svg width="80" height="80"><rect width="80" height="80" fill="blue"/></svg>';
const svg = '<svg class="c-cmp-svg" width="80" height="80"><polygon points="0,0 80,0 80,80"/></svg>';
const fixtures = {
  '/tools/gamut-volume/': '<div data-volume data-vol-state-version="2" data-vol-rendered-version="1">' +
    '<canvas width="80" height="80"></canvas><ul class="c-vol-legend"><li>sRGB</li></ul>' +
    '<span class="c-vol-label is-axis-name">L</span></div>',
  '/tools/inspector/': '<div data-inspector data-render-preview="2" data-render-complete="1">' +
    '<canvas id="ins-wheel"></canvas><canvas id="ins-plane"></canvas><input id="ins-hex" value="#aabbcc">' +
    '<table><tbody id="ins-coord"><tr><td class="c-ins-v">0.7</td></tr></tbody></table></div>',
  '/tools/drt/': '<svg class="c-drt-svg"></svg><table class="c-drt-table"></table>',
  '/tools/compare/': svg + '<table class="c-cmp-table"><tbody><tr><td>67.3%</td></tr></tbody></table>',
};

function getSection(summary, heading) {
  const section = summary.split('\n## ').find((line) => line.startsWith(heading + '\n'));
  assert.ok(section, 'Missing section ' + heading);
  return section;
}

function finish(child) {
  let output = '';
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, output }));
  });
}

test('Failed page never reduces the four-page performance total', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'perf-failure-'));
  let labVisits = 0;
  const server = createServer((req, res) => {
    let content = fixtures[req.url];
    if (req.url.startsWith('/models/') || req.url.startsWith('/en/models/')) {
      // Each round visits lab in order: cold, chain, warmup, warm.
      const failed = req.url === labPath && [2, 4, 7].includes(++labVisits);
      content = '<div data-models-viz="munsell" data-mv-panel>' +
        (failed ? '<svg width="80" height="80"></svg>' : modelChart) +
        '</div><div data-models-viz="cam">CAM16</div>';
    }
    res.writeHead(content ? 200 : 404, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end('<!doctype html><html><body>' + (content || '') + '</body></html>');
  });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { code, output } = await finish(spawn(process.execPath, [
      baseline, '--url', `http://127.0.0.1:${server.address().port}`,
      '--out', dir, '--runs', '2', '--only', 'models-desktop,drt,shared', '--ready-timeout-ms', '600',
    ], { stdio: ['ignore', 'pipe', 'pipe'] }));
    assert.equal(code, 1, output);
    assert.equal(labVisits, 8, output);
    const runs = JSON.parse(await readFile(join(dir, 'runs.json'), 'utf8'));
    assert.equal(runs[0].chain.desktop.find((p) => p.url === labPath).readyMs, null);
    assert.equal(runs[0].warm.desktop.find((p) => p.url === labPath).readyMs, null);
    assert.equal(runs[1].warmup.desktop.find((p) => p.url === labPath).readyMs, null);
    assert.ok(runs[1].warm.desktop.find((p) => p.url === labPath).readyMs > 0);
    assert.equal(runs[0].drt.initial.readyMs, null);
    assert.deepEqual(runs[0].drt.steps, []);
    assert.equal(runs[0].shared.find((p) => p.url.endsWith('/gamut-volume/')).readyMs, null);
    assert.ok(runs[0].shared.find((p) => p.url.endsWith('/compare/')).readyMs > 0);
    const inspector = runs[0].shared.find((p) => p.url.endsWith('/inspector/'));
    assert.equal(inspector.refinedMs, null);
    assert.match(inspector.failureReasons[0], /精细绘制超时/);

    const summary = await readFile(join(dir, 'summary.md'), 'utf8');
    const fullChain = runs[1].chain.desktop.reduce((total, page) => total + page.readyMs, 0);
    const chain = getSection(summary, '模型页 desktop · 首次连续访问 · 每轮四页合计');
    const total = chain.match(/\| 四页图形可用合计 \(ms\) \| (\S+) \| (\S+) \| (\S+) \| (\d+) \|/);
    assert.ok(total, chain);
    assert.deepEqual(total.slice(1).map(Number), [fullChain, fullChain, fullChain, 1]);
    assert.match(getSection(summary, '模型页 desktop · 预热后重访 · 每轮四页合计'),
      /\| 四页图形可用合计 \(ms\) \| N\/A \| \| \| 0 \|/);
    assert.match(getSection(summary, '模型页 desktop · 单页冷启动 · ' + labPath),
      /\| 图形可用 \(ms\) \| [^\n]+ \| 2 \|/);
    assert.match(getSection(summary, '共享资源回归 · /tools/inspector/'),
      /\| 精细绘制 \(ms\) \| N\/A \| \| \| 0 \|/);
    const failures = getSection(summary, '失败记录');
    for (const failed of [
      'run 1 chain/desktop /en/models/lab/',
      'run 1 warm/desktop /en/models/lab/',
      'run 2 warmup/desktop /en/models/lab/',
      'run 1 DRT 初始页 /tools/drt/',
      'run 1 shared /tools/gamut-volume/',
      'run 1 shared /tools/inspector/',
    ]) {
      assert.ok(failures.includes(failed), failures);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
