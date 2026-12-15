#!/usr/bin/env node
/* 静态服务：给性能基线用，模拟生产（GitHub Pages + 压缩 + 缓存头）。
 *
 * 用法：
 *   node scripts/perf/serve.mjs --root .tmp/perf-build --port 0 [--gzip] [--no-cache] [--log file]
 *
 * 输出一行 `SERVE <json>` 到 stdout，含实际端口；`--log` 时把每个请求
 * （状态码、字节、是否压缩、是否 304）按行写进去，便于核对缓存命中。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
function arg(name, fallback = null) {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
}
function flag(name) { return args.includes(name); }

const root = path.resolve(arg('--root', '.tmp/perf-build'));
const wantPort = Number(arg('--port', '0'));
const useGzip = !flag('--no-gzip');
const logPath = arg('--log', null);
const noCache = flag('--no-cache');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.bin': 'application/octet-stream',
  '.webmanifest': 'application/manifest+json', '.map': 'application/json; charset=utf-8',
};
const COMPRESSIBLE = /^(text\/|application\/(json|xml|manifest\+json|javascript)|image\/svg)/;

/* 指纹文件名（.abcdef123456.）与 /css/ /js/ 目录下的资源按 immutable 缓存，
   其余（HTML、data/*.json）走 GitHub Pages 的 max-age=600。 */
const IMMUTABLE = /\/[^/]+\.[0-9a-f]{16,}\.(?:js|css|woff2?|json|svg|png|webp)$/;

const logStream = logPath ? fs.createWriteStream(logPath, { flags: 'w' }) : null;
function log(entry) { if (logStream) logStream.write(JSON.stringify(entry) + '\n'); }

function resolveFile(urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const abs = path.join(root, p);
  if (!abs.startsWith(root)) return null;
  if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return abs;
  // 与 Hugo 一样：/foo → /foo/index.html
  const alt = path.join(abs, 'index.html');
  if (fs.existsSync(alt) && fs.statSync(alt).isFile()) return alt;
  // 也可省略 .html 后缀
  if (fs.existsSync(abs + '.html') && fs.statSync(abs + '.html').isFile()) return abs + '.html';
  return null;
}

const server = http.createServer((req, res) => {
  const started = process.hrtime.bigint();
  const file = resolveFile(req.url || '/');
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
    log({ url: req.url, status: 404, bytes: 9, ms: Number(process.hrtime.bigint() - started) / 1e6 });
    return;
  }
  const ext = path.extname(file).toLowerCase();
  const type = TYPES[ext] || 'application/octet-stream';
  const body = fs.readFileSync(file);
  const etag = `"${body.length.toString(16)}-${body.reduce((h, b) => (h * 31 + b) >>> 0, 7).toString(16)}"`;

  const headers = {
    'Content-Type': type,
    'Cache-Control': noCache ? 'no-store' : (IMMUTABLE.test(file) ? 'max-age=31536000, immutable' : 'max-age=600'),
    'ETag': etag,
    'Accept-Ranges': 'none',
  };
  // 条件请求：命中就 304（不传体）
  if (!noCache && req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    res.end();
    log({ url: req.url, status: 304, bytes: 0, type, ms: Number(process.hrtime.bigint() - started) / 1e6 });
    return;
  }

  const accept = String(req.headers['accept-encoding'] || '');
  const canGzip = useGzip && COMPRESSIBLE.test(type) && body.length > 1024 && /\bgzip\b/.test(accept);
  if (canGzip) {
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
    const gz = zlib.gzipSync(body, { level: 6 });
    headers['Content-Length'] = String(gz.length);
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : gz);
    log({ url: req.url, status: 200, bytes: gz.length, raw: body.length, gzip: true, type, ms: Number(process.hrtime.bigint() - started) / 1e6 });
    return;
  }
  headers['Content-Length'] = String(body.length);
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
  log({ url: req.url, status: 200, bytes: body.length, raw: body.length, gzip: false, type, ms: Number(process.hrtime.bigint() - started) / 1e6 });
});

server.listen(wantPort, '127.0.0.1', () => {
  const port = server.address().port;
  process.stdout.write('SERVE ' + JSON.stringify({
    port, root, gzip: useGzip, cache: !noCache, log: logPath,
    url: `http://127.0.0.1:${port}`,
  }) + '\n');
});

const shutdown = () => { try { logStream && logStream.end(); } finally { server.close(() => process.exit(0)); } };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

export { server };
void fileURLToPath;
