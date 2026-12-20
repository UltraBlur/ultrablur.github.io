/* Fusion 分片状态机自检：共享请求的就绪、失败、重试与删除。
   核心回归：两条同配置曲线共用一次请求时，后来的那条不能在数据回来之前就 ready
   （旧实现把「Promise 已存在」当成「已取回」，A 还在 loading 时 B 已经 ready，
   共享分片 404 后 A error / B 仍 ready）。

   运行：node tests/fusion-loader.test.mjs */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const FSH = require(path.join(root, 'assets/js/lib/fusion-shards.js'));
const LOADER = require(path.join(root, 'assets/js/lib/fusion-loader.js'));
const model = path.join(root, 'assets/js/lib/fusion-single.js');
const FUSION = existsSync(model) ? require(model) : null;

const SHARD_DIR = path.join(root, 'static/data/fusion');
const manifest = JSON.parse(readFileSync(path.join(SHARD_DIR, 'manifest.json'), 'utf8'));
const FULL = JSON.parse(readFileSync(path.join(root, 'static/data/davinci-fusion-single-node.json'), 'utf8'));

const urlToId = new Map(Object.entries(manifest.shards).map(([id, url]) => [url, id]));

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fails.push(name + (extra === undefined ? '' : '  →  ' + extra));
}

function shardPayload(id) {
  const rel = manifest.shards[id].replace('/data/fusion/', '');
  return JSON.parse(readFileSync(path.join(SHARD_DIR, rel), 'utf8'));
}

/* 可控 fetch：每个分片一个 deferred，测试决定何时成功 / 失败 */
function makeFetch() {
  const log = [];
  const defs = new Map();
  const impl = (url) => {
    const id = urlToId.get(url);
    if (!id) return Promise.reject(new Error('unexpected url ' + url));
    log.push(id);
    let d;
    const p = new Promise((resolve, reject) => { d = { resolve, reject }; });
    defs.set(id, d);
    return p.then(() => ({ ok: true, json: () => Promise.resolve(shardPayload(id)) }));
  };
  impl.log = log;
  impl.defs = defs;
  impl.ok = (id) => { defs.get(id).resolve(); };
  impl.fail = (id) => { defs.get(id).reject(new Error('boom ' + id)); };
  impl.reset = () => { log.length = 0; defs.clear(); };
  return impl;
}

function makeLoader(fetchImpl, manifestOverride) {
  const changes = [];
  const loader = LOADER.create({
    manifest: manifestOverride || manifest,
    shards: FSH,
    fetch: fetchImpl,
    onChange: (id, status) => changes.push(id + ':' + status),
  });
  loader.changes = changes;
  return loader;
}

/* 让 0 ms 的合并定时器与 Promise 链都跑完 */
const drain = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

const CFG = {
  default: { gamma: 'pq2100', src: 1000, dst: 100, adapt: 9, w203: false, outGamma: 'gamma22' },
  d48: { gamma: 'pq2100', src: 1000, dst: 48, adapt: 9, w203: false, outGamma: 'gamma22' },
  d48a18: { gamma: 'pq2100', src: 1000, dst: 48, adapt: 18, w203: false, outGamma: 'gamma22' },
};

/* ---------- 1. 同配置双曲线：都在等，一起就绪 ---------- */

{
  const fetchImpl = makeFetch();
  const L = makeLoader(fetchImpl);
  L.ensure('A', CFG.default);
  await drain();
  L.ensure('B', CFG.default);
  await drain();

  ok('A 在请求未完成时是 loading', L.status('A') === 'loading', L.status('A'));
  ok('B 在请求未完成时也是 loading（旧实现这里就 ready 了）', L.status('B') === 'loading', L.status('B'));
  ok('A 未就绪', !L.isReady('A'));
  ok('B 未就绪', !L.isReady('B'));
  ok('同配置只发一次请求', fetchImpl.log.length === 2, fetchImpl.log.join(','));

  fetchImpl.ok('outCode/pq2100');
  await drain();
  ok('只回来一片时两条都还在等', L.status('A') === 'loading' && L.status('B') === 'loading',
    L.status('A') + '/' + L.status('B'));
  fetchImpl.ok('gammas/pq2100');
  await drain();
  ok('两片到齐后 A ready', L.status('A') === 'ready', L.status('A'));
  ok('两片到齐后 B ready', L.status('B') === 'ready', L.status('B'));
  ok('每条分片只请求一次', fetchImpl.log.length === 2, fetchImpl.log.join(','));
  assert.deepEqual(L.table().gammas.pq2100, FULL.gammas.pq2100);
  if (FUSION) ok('数值与整表一致',
    Object.is(FUSION.toneAt(L.table(), CFG.default, 0.37), FUSION.toneAt(FULL, CFG.default, 0.37)));
}

/* ---------- 2. 共享分片 404：两条都报错 ---------- */

{
  const fetchImpl = makeFetch();
  const L = makeLoader(fetchImpl);
  L.ensure('A', CFG.default);
  await drain();
  L.ensure('B', CFG.default);
  await drain();
  fetchImpl.ok('gammas/pq2100');
  await drain();
  fetchImpl.fail('outCode/pq2100');
  await drain();

  ok('共享分片失败后 A 报错', L.status('A') === 'error', L.status('A'));
  ok('共享分片失败后 B 也报错', L.status('B') === 'error', L.status('B'));
  ok('A 未就绪', !L.isReady('A'));
  ok('B 未就绪', !L.isReady('B'));
  ok('失败信息可读', /boom/.test(String(L.error('A') && L.error('A').message)), String(L.error('A')));

  /* 3. 两条分别点重试：成功分片不重发，只补失败的那一片 */
  const before = fetchImpl.log.length;
  L.retry('A', CFG.default);
  L.retry('B', CFG.default);
  await drain();
  ok('重试只重发失败的分片', fetchImpl.log.length === before + 1, fetchImpl.log.join(','));
  ok('重试后立刻进入 loading', L.status('A') === 'loading' && L.status('B') === 'loading',
    L.status('A') + '/' + L.status('B'));
  fetchImpl.ok('outCode/pq2100');
  await drain();
  ok('重试成功后 A ready', L.status('A') === 'ready', L.status('A'));
  ok('重试成功后 B ready', L.status('B') === 'ready', L.status('B'));
  if (FUSION) ok('重试后数值仍与整表一致',
    Object.is(FUSION.toneAt(L.table(), CFG.default, 0.5), FUSION.toneAt(FULL, CFG.default, 0.5)));
}

/* ---------- 4. 部分共享：只失败 A 独有的一片，B 不受影响 ---------- */

{
  const fetchImpl = makeFetch();
  const L = makeLoader(fetchImpl);
  L.ensure('A', CFG.default);      // outCode + gammas
  await drain();
  L.ensure('B', CFG.d48);          // outCode + outCodeD48 + dstGrid
  await drain();
  ok('共享分片只发一次', fetchImpl.log.filter((x) => x === 'outCode/pq2100').length === 1,
    fetchImpl.log.join(','));

  fetchImpl.ok('outCode/pq2100');
  fetchImpl.ok('outCodeD48/pq2100');
  fetchImpl.ok('dstGrid/pq2100');
  await drain();
  fetchImpl.fail('gammas/pq2100');
  await drain();

  ok('只失败 A 独有分片时 A 报错', L.status('A') === 'error', L.status('A'));
  ok('只失败 A 独有分片时 B 仍就绪', L.status('B') === 'ready', L.status('B'));
  if (FUSION) ok('B 的数值正确',
    Object.is(FUSION.toneAt(L.table(), CFG.d48, 0.42), FUSION.toneAt(FULL, CFG.d48, 0.42)));
}

/* ---------- 5. 反向：共享分片失败，两条都报错 ---------- */

{
  const fetchImpl = makeFetch();
  const L = makeLoader(fetchImpl);
  L.ensure('A', CFG.default);
  await drain();
  L.ensure('B', CFG.d48);
  await drain();
  fetchImpl.ok('gammas/pq2100');
  fetchImpl.ok('outCodeD48/pq2100');
  fetchImpl.ok('dstGrid/pq2100');
  await drain();
  fetchImpl.fail('outCode/pq2100');
  await drain();
  ok('共享分片失败时 A 报错', L.status('A') === 'error', L.status('A'));
  ok('共享分片失败时 B 也报错', L.status('B') === 'error', L.status('B'));
}

/* ---------- 6. 快速切换 100 → 48 → 100，旧响应最后到达 ---------- */

{
  const fetchImpl = makeFetch();
  const L = makeLoader(fetchImpl);
  L.ensure('A', CFG.default);
  await drain();
  L.invalidate('A');
  L.ensure('A', CFG.d48);
  L.invalidate('A');
  L.ensure('A', CFG.default);
  await drain();
  ok('连切两次后只留最后一组请求', fetchImpl.log.length <= 3, fetchImpl.log.join(','));

  /* 让所有在飞的分片都成功；旧版本的响应不得覆盖新配置 */
  for (const id of [...new Set(fetchImpl.log)]) {
    const d = fetchImpl.defs.get(id);
    if (d) d.resolve();
  }
  await drain();
  ok('最终状态为 ready', L.status('A') === 'ready', L.status('A'));
  if (FUSION) for (const x of [0, 0.18, 0.5, 0.73, 1]) {
    ok('切换后影调与整表一致 x=' + x,
      Object.is(FUSION.toneAt(L.table(), CFG.default, x), FUSION.toneAt(FULL, CFG.default, x)),
      String(FUSION.toneAt(L.table(), CFG.default, x)) + ' vs ' + String(FUSION.toneAt(FULL, CFG.default, x)));
    ok('切换后码值与整表一致 x=' + x,
      Object.is(FUSION.outCodeAt(L.table(), CFG.default, x), FUSION.outCodeAt(FULL, CFG.default, x)));
  }
}

/* ---------- 7. 共享请求期间删除一条曲线 ---------- */

{
  const fetchImpl = makeFetch();
  const L = makeLoader(fetchImpl);
  L.ensure('A', CFG.default);
  await drain();
  L.ensure('B', CFG.default);
  await drain();
  L.remove('A');
  ok('删除后 A 不再有状态', L.status('A') === 'idle', L.status('A'));
  fetchImpl.ok('outCode/pq2100');
  fetchImpl.ok('gammas/pq2100');
  await drain();
  ok('删除 A 后 B 仍能完成', L.status('B') === 'ready', L.status('B'));
  ok('已删除的曲线不会被恢复', L.status('A') === 'idle', L.status('A'));
  ok('共享请求没有被删除动作中止', fetchImpl.log.length === 2, fetchImpl.log.join(','));
}

/* ---------- 8. 清单缺项要报错，不能当成「不支持」 ---------- */

{
  const broken = JSON.parse(JSON.stringify(manifest));
  delete broken.shards['gammas/pq2100'];
  const fetchImpl = makeFetch();
  const L = makeLoader(fetchImpl, broken);
  L.ensure('A', CFG.default);
  await drain();
  ok('清单缺项时状态为 error', L.status('A') === 'error', L.status('A'));
  ok('清单缺项时给出缺失的分片名', /gammas\/pq2100/.test(String(L.error('A') && L.error('A').message)),
    String(L.error('A')));
  ok('清单缺项时不发请求', fetchImpl.log.length === 0, fetchImpl.log.join(','));
}

/* ---------- 9. 未添加 Fusion 时零请求；回切不重下 ---------- */

{
  const fetchImpl = makeFetch();
  const L = makeLoader(fetchImpl);
  ok('未添加曲线时没有请求', fetchImpl.log.length === 0);

  L.ensure('A', CFG.default);
  await drain();
  for (const id of ['outCode/pq2100', 'gammas/pq2100']) fetchImpl.ok(id);
  await drain();
  const after = fetchImpl.log.length;

  L.invalidate('A');
  L.ensure('A', CFG.d48);
  await drain();
  for (const id of ['outCodeD48/pq2100', 'dstGrid/pq2100']) fetchImpl.ok(id);
  await drain();
  const after2 = fetchImpl.log.length;

  L.invalidate('A');
  L.ensure('A', CFG.default);
  await drain();
  ok('回切已加载配置不重新下载', fetchImpl.log.length === after2, `${after2} → ${fetchImpl.log.length}`);
  ok('回切后就绪', L.status('A') === 'ready', L.status('A'));
  if (FUSION) ok('回切后数值与整表一致',
    Object.is(FUSION.toneAt(L.table(), CFG.default, 0.6), FUSION.toneAt(FULL, CFG.default, 0.6)));
}

/* ---------- 10. 只有影调表的配置：影调可用，码值走合法回退 ---------- */

{
  /* 纯 1D 之外的组合里，clog3 + Adaptation≠9 在 outCodeAt 里是 null（没有实测表） */
  const cfg = { gamma: 'pq2100', src: 1000, dst: 100, adapt: 18, w203: false, outGamma: 'clog3' };
  const plan = FSH.plan(manifest, cfg);
  ok('该配置只需影调表', plan.ids.length === 1, plan.ids.join(','));
  const fetchImpl = makeFetch();
  const L = makeLoader(fetchImpl);
  L.ensure('A', cfg);
  await drain();
  fetchImpl.ok(plan.ids[0]);
  await drain();
  ok('只有影调表时也进入 ready', L.status('A') === 'ready', L.status('A'));
  if (FUSION) ok('影调与整表一致',
    Object.is(FUSION.toneAt(L.table(), cfg, 0.3), FUSION.toneAt(FULL, cfg, 0.3)));
  if (FUSION) ok('码值按整表语义回退为 null',
    FUSION.outCodeAt(L.table(), cfg, 0.3) === FUSION.outCodeAt(FULL, cfg, 0.3));
}

/* ---------- 11. 默认与特殊配置逐点对照（含 null 语义） ---------- */

{
  const fetchImpl = makeFetch();
  const L = makeLoader(fetchImpl);
  const cfgs = [CFG.default, CFG.d48, CFG.d48a18];
  cfgs.forEach((cfg, i) => L.ensure('c' + i, cfg));
  await drain();
  for (const id of [...new Set(fetchImpl.log)]) {
    const d = fetchImpl.defs.get(id);
    if (d) d.resolve();
  }
  await drain();
  assert.deepEqual(L.table().outCodeD48A[18], FULL.outCodeD48A[18]);
  let diff = 0;
  if (FUSION) for (const cfg of cfgs) {
    for (const x of [0, 0.05, 0.18, 0.5, 0.731, 0.9, 1]) {
      if (!Object.is(FUSION.toneAt(L.table(), cfg, x), FUSION.toneAt(FULL, cfg, x))) diff++;
      if (!Object.is(FUSION.outCodeAt(L.table(), cfg, x), FUSION.outCodeAt(FULL, cfg, x))) diff++;
    }
  }
  if (FUSION) ok('默认与特殊配置逐点一致（含 null）', diff === 0, String(diff));
  ok('三条曲线全部就绪', cfgs.every((c, i) => L.isReady('c' + i)));
}

/* 即时失败必须与慢请求一样共享；只有显式重试才能再次取数。 */
for (const bad of [() => ({}), () => [], () => ({ gammas: { pq2100: {} } }),
  () => shardPayload('gammas/hlg'),
  () => { const v = shardPayload('gammas/pq2100'); delete v.gammas.pq2100[400]; return v; },
  () => { const v = shardPayload('gammas/pq2100'); v.gammas.pq2100[1000][4] = null; return v; },
  () => { const v = shardPayload('gammas/pq2100'); v.gammas.pq2100[1000].pop(); return v; },
  () => Promise.reject(new Error('network'))]) {
  let attempts = 0;
  const cacheModes = [];
  const L = makeLoader(async (url, options) => {
    const id = urlToId.get(url);
    if (id === 'gammas/pq2100') cacheModes.push(options.cache);
    if (id === 'gammas/pq2100' && ++attempts === 1) return { ok: true, json: bad };
    return { ok: true, json: () => shardPayload(id) };
  });
  for (const id of ['A', 'B']) L.ensure(id, CFG.default);
  await drain();
  ok('同轮快速失败只发一次请求', attempts === 1, attempts);
  ok('两条曲线都报错', ['A', 'B'].every(id => L.status(id) === 'error'));
  ok('未写入坏分片', !L.table().gammas && !L._done['gammas/pq2100']);
  for (const id of ['A', 'B']) L.retry(id, CFG.default);
  await drain();
  assert.deepEqual(cacheModes, ['default', 'reload']);
  ok('一次重试恢复两条曲线', attempts === 2 && L.isReady('A') && L.isReady('B'));
}

/* 第二位订阅者加入后、合并定时器执行前，已有请求就失败。 */
{
  const fetchImpl = makeFetch();
  const L = makeLoader(fetchImpl);
  L.ensure('A', CFG.default);
  await drain();
  L.ensure('B', CFG.default);
  fetchImpl.fail('gammas/pq2100');
  fetchImpl.ok('outCode/pq2100');
  await drain();
  ok('加入时在途的请求不会被自动重发', fetchImpl.log.length === 2);
  ok('在途请求立即失败后两条曲线收到同一错误',
    L.status('A') === 'error' && L.error('A') === L.error('B'));
}

/* 每种特殊输出路径均需检查缺项。 */
for (const [id, cfg] of [
  ['outCode203/pq2100', { w203: true }], ['outCode203S/100', { w203: true, src: 100 }],
  ['outCodeD48/pq2100', CFG.d48], ['outCodeD48A/18', CFG.d48a18],
  ['outCodeD48S/200', { dst: 48, src: 200 }], ['outCodeD48AS/200|18', { dst: 48, src: 200, adapt: 18 }],
  ['outCodeA/18', { adapt: 18 }], ['outClog3/pq2100', { outGamma: 'clog3' }],
  ['outCodeS/400', { src: 400 }], ['outCodeAS/400|18', { src: 400, adapt: 18 }],
]) {
  const broken = structuredClone(manifest);
  delete broken.shards[id];
  const fetchImpl = makeFetch();
  const L = makeLoader(fetchImpl, broken);
  L.ensure('A', { ...CFG.default, ...cfg });
  await drain();
  ok('缺失分片 ' + id, L.status('A') === 'error' && L.error('A').message.includes(id) && !fetchImpl.log.length);
}
ok('实测 Adaptation 网格可以选择', FSH.support(manifest, CFG.default).adapt);
ok('无实测的配置不虚构分片', FSH.plan(manifest, { ...CFG.default, adapt: 99 }).missing.length === 0);

/* 公开数据也能独立核对每一份分片，无需额外计算模块。 */
const rebuilt = { adapt: manifest.adapt, dst: manifest.dst, srcGrid: manifest.srcGrid };
for (const id of Object.keys(manifest.shards)) {
  const payload = shardPayload(id);
  assert.ok(FSH.validate(manifest, id, payload), id);
  FSH.merge(rebuilt, payload);
}
assert.deepEqual(rebuilt, FULL);

console.log(pass + ' passed, ' + fails.length + ' failed');
if (fails.length) {
  fails.forEach((f) => console.log('  ✗ ' + f));
  process.exit(1);
}
