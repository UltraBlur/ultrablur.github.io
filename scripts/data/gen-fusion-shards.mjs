#!/usr/bin/env node
/* 把 data/davinci-fusion-single-node.json 拆成「按配置按需加载」的清单与分片。
 *
 * 产物落在 static/data/fusion/：
 *   manifest.json                版本、支持范围、每个分片的指纹 URL
 *   <family>/<key>.<ver>.json    每个分片只含一个表键，结构与原表局部一致
 *
 * 拆法（对应 assets/js/lib/fusion-single.js 的 curveFor / outCodeAt 分支）：
 *   gammas / adaptGrid / dstGrid / w203 / dstPQOut / outCode / outClog3 /
 *   outCode203 / outCodeD48                按输入 gamma 拆（每个 gid 一份）
 *   outCodeS / outCode203S / outCodeD48S   按输入峰值 src 拆
 *   outCodeA / outCodeD48A                 按 Adaptation 拆
 *   outCodeAS / outCodeD48AS               按 (src, adaptation) 拆（最大两族）
 *
 * 用法：node scripts/data/gen-fusion-shards.mjs [--check]
 *   --check  只校验现有产物是否与源表同步（不写盘），不同步时退出码 1。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const SRC = path.join(root, 'data/davinci-fusion-single-node.json');
const OUT = path.join(root, 'static/data/fusion');

const checkMode = process.argv.includes('--check');

// 公开分支保留了相同的静态整表，也可以独立检查清单、维度和分片。
const sourceBytes = fs.readFileSync(checkMode && !fs.existsSync(SRC)
  ? path.join(root, 'static/data/davinci-fusion-single-node.json') : SRC);
const sourceSha = crypto.createHash('sha256').update(sourceBytes).digest('hex');
const version = sourceSha.slice(0, 16);
const table = JSON.parse(sourceBytes.toString('utf8'));

/* 每个表族按哪个维度拆：gid（输入 gamma）/ src（输入峰值）/ adapt（Adaptation）/ src-adapt */
const FAMILIES = {
  gammas: 'gid',
  adaptGrid: 'gid',
  dstGrid: 'gid',
  w203: 'gid',
  dstPQOut: 'gid',
  outCode: 'gid',
  outClog3: 'gid',
  outCode203: 'gid',
  outCodeD48: 'gid',
  outCodeS: 'src',
  outCode203S: 'src',
  outCodeD48S: 'src',
  outCodeA: 'adapt',
  outCodeD48A: 'adapt',
  outCodeAS: 'src-adapt',
  outCodeD48AS: 'src-adapt',
};

const shards = Object.create(null);   // "family/key" -> 相对 URL
const shapes = {};
const files = new Map();              // 相对路径 -> 内容

/* 同族分片的各层键与采样长度一致。由源表推导，供浏览器在合并前校验。 */
function dimensions(node) {
  if (Array.isArray(node)) {
    if (!node.length || !node.every(Number.isFinite)) throw new Error('无效采样');
    return [node.length];
  }
  const keys = Object.keys(node).sort();
  if (!keys.length) throw new Error('空表');
  const child = dimensions(node[keys[0]]);
  for (const k of keys.slice(1)) {
    if (JSON.stringify(dimensions(node[k])) !== JSON.stringify(child)) throw new Error('分片网格不一致');
  }
  return [keys, ...child];
}

function emit(family, key, payload) {
  const shape = dimensions(key.split('|').reduce((node, k) => node[k], payload[family]));
  if (shapes[family] && JSON.stringify(shapes[family]) !== JSON.stringify(shape)) {
    throw new Error(family + ' 分片结构不一致');
  }
  shapes[family] = shape;
  const rel = `${family}/${key}.${version}.json`;
  files.set(rel, JSON.stringify(payload));
  shards[`${family}/${key}`] = `/data/fusion/${rel}`;
}

for (const [family, by] of Object.entries(FAMILIES)) {
  const node = table[family];
  if (!node) continue;
  for (const [k1, v1] of Object.entries(node)) {
    if (by === 'src-adapt') {
      for (const [k2, v2] of Object.entries(v1)) {
        emit(family, `${k1}|${k2}`, { [family]: { [k1]: { [k2]: v2 } } });
      }
    } else {
      emit(family, k1, { [family]: { [k1]: v1 } });
    }
  }
}

/* 支持范围：`has` 里每条都是原表中真实存在的路径（层级与原表一致，用 | 连接）。
   界面据此决定能不能选，加载器据此决定 curveFor / outCodeAt 会命中哪一张表。 */
function presence(family, keyOf) {
  const node = table[family] || {};
  const out = [];
  for (const gid of Object.keys(node)) {
    for (const src of Object.keys(node[gid] || {})) {
      for (const tail of keyOf(node[gid][src]) || []) out.push(`${gid}|${src}|${tail}`.replace(/\|$/, ''));
    }
  }
  return out.sort();
}

const manifest = {
  version,
  source_sha256: sourceSha,
  adapt: table.adapt,
  dst: table.dst,
  gammas: Object.keys(table.gammas || {}),
  srcGrid: table.srcGrid,
  has: {
    /* 输出码值的基准表：outCodeAt 的守卫条件就是它的存在性 */
    outCode: Object.keys(table.outCode || {}).sort(),
    /* gammas[gid][src] 与 adaptGrid[gid][src] 一律存在；后者的 Adaptation 网格写在键里 */
    gammas: presence('gammas', () => ['']),
    adaptGrid: presence('adaptGrid', (v) => Object.keys((v && v['100']) || {}).map((a) => a)),
    /* dstGrid 只有 d = 48；dstPQOut 只有 gid = pq2100 且 d = 203 / 1000 */
    dstGrid: presence('dstGrid', (v) => Object.keys((v && v['9']) || {}).map((d) => d)),
    w203: presence('w203', (v) => (v && v['100'] && v['100']['9'] ? [''] : [])),
    dstPQOut: presence('dstPQOut', (v) => Object.keys((v && v['9']) || {}).map((d) => d)),
  },
  shapes,
  shards,
};

const manifestText = JSON.stringify(manifest, null, 1) + '\n';
const manifestPath = path.join(OUT, 'manifest.json');

if (checkMode) {
  let bad = 0;
  if (!fs.existsSync(manifestPath)) {
    console.error('✗ 缺少 static/data/fusion/manifest.json，先运行 node scripts/data/gen-fusion-shards.mjs');
    process.exit(1);
  }
  const cur = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (JSON.stringify(cur) !== JSON.stringify(manifest)) {
    console.error('✗ 分片清单与源表不一致');
    bad++;
  }
  if (cur.source_sha256 !== sourceSha) {
    console.error(`✗ 分片与源表不同步：manifest ${String(cur.source_sha256).slice(0, 12)}… ≠ 源表 ${sourceSha.slice(0, 12)}…`);
    bad++;
  }
  for (const [rel, text] of files) {
    const f = path.join(OUT, rel);
    if (!fs.existsSync(f)) { console.error('✗ 缺少分片 ' + rel); bad++; continue; }
    if (fs.readFileSync(f, 'utf8') !== text) { console.error('✗ 分片内容过期 ' + rel); bad++; }
  }
  const stale = fs.existsSync(OUT)
    ? fs.readdirSync(OUT, { recursive: true }).map(String)
      .map((n) => n.split(path.sep).join('/'))
      .filter((n) => n.endsWith('.json') && n !== 'manifest.json' && !files.has(n))
    : [];
  for (const rel of stale) { console.error('✗ 残留分片 ' + rel); bad++; }
  if (bad) { console.error(`分片检查失败：${bad} 项`); process.exit(1); }
  console.log(`分片与源表同步（${files.size} 个分片，版本 ${version}）`);
  process.exit(0);
}

fs.rmSync(OUT, { recursive: true, force: true });
for (const [rel, text] of files) {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
}
fs.writeFileSync(manifestPath, manifestText);

const total = [...files.values()].reduce((s, t) => s + Buffer.byteLength(t), 0);
console.log(`写入 ${files.size} 个分片 + manifest.json（版本 ${version}）`);
console.log(`分片合计 ${(total / 1024).toFixed(0)} KB，源表 ${(sourceBytes.length / 1024 / 1024).toFixed(2)} MB`);
