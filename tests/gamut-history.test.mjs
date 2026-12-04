/* 历史显示色域数值断言：SMPTE-C / PAL·EBU / NTSC 1953 / Apple RGB / ColorMatch RGB
 *
 * 检查：
 *   1. 中英页面成对，英文页只带 ref，不复制 primaries / whitePoint / matrix；
 *   2. data/colourspaces.yaml 的登记项与资料页原色、白点名一致，且都在 display-gamut；
 *   3. front matter 矩阵可逆，M·[1,1,1] 的 xy = whitePoint、Y = 1；
 *   4. 矩阵与「原色 + 白点」按站内算法重建的结果一致（12 位小数写入，容差 5e-12）；
 *   5. NTSC 1953 的 Y 行约等于 0.2989 / 0.5866 / 0.1145；
 *   6. 新增色域的「原色 + 白点」不与既有 display-gamut 重复，矩阵里没有 -0。
 * 运行：node tests/gamut-history.test.mjs */
import fs from 'node:fs';

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) pass++;
  else { fail++; console.log('FAIL ' + label + (extra ? '  ' + extra : '')); }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

const SLUGS = ['primaries-smpte-c', 'primaries-pal-ebu', 'primaries-ntsc-1953',
  'primaries-apple-rgb', 'primaries-colormatch-rgb'];
const WHITE_XY = {
  D65: [0.3127, 0.3290],
  D50: [0.3457, 0.3585],
  C: [0.31006, 0.31616]
};

function frontMatter(rel) {
  const text = fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
  const body = (text.match(/^\+\+\+\n([\s\S]*?)\n\+\+\+/m) || ['', ''])[1];
  const grab = (key) => {
    const m = body.match(new RegExp('^' + key + '\\s*=\\s*([^\\n]*)$', 'm'));
    if (!m) return null;
    try { return JSON.parse(m[1]); } catch (e) { return null; }
  };
  return {
    body,
    primaries: grab('primaries'),
    white: grab('whitePoint'),
    matrix: grab('matrix'),
    whiteName: (body.match(/^whiteName\s*=\s*"([^"]+)"/m) || [])[1] || '',
    ref: (body.match(/^ref\s*=\s*"([^"]+)"/m) || [])[1] || ''
  };
}

/* 站内算法：N·diag(S) = M，S = N⁻¹W，白点归一化到 Y = 1（见 AGENTS.md 与交接文档） */
function inv3(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-15) return null;
  return [
    [A / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [C / det, (b * g - a * h) / det, (a * e - b * d) / det]
  ];
}
function gamutMatrix(prim, w) {
  const N = [[0, 0, 0], [1, 1, 1], [0, 0, 0]];
  prim.forEach(([x, y], j) => {
    N[0][j] = x / y;
    N[2][j] = (1 - x - y) / y;
  });
  const W = [w[0] / w[1], 1, (1 - w[0] - w[1]) / w[1]];
  const Ni = inv3(N);
  if (!Ni) return null;
  const S = Ni.map((r) => r[0] * W[0] + r[1] * W[1] + r[2] * W[2]);
  return N.map((row) => row.map((v, j) => v * S[j]));
}

/* ---------- 1. 页面成对，英文页不复制数值 ---------- */
const pages = {};
for (const slug of SLUGS) {
  const zh = frontMatter(`content/colour/${slug}/index.md`);
  const en = frontMatter(`content/en/colour/${slug}/index.md`);
  pages[slug] = zh;
  ok(zh.primaries && zh.primaries.length === 3 && zh.matrix && zh.white && zh.whiteName,
    `${slug} 中文页有原色、白点与矩阵`);
  ok(en.ref === slug, `${slug} 英文页 ref 指向中文页`, en.ref);
  ok(!/^(primaries|whitePoint|matrix|whiteName)\s*=/m.test(en.body),
    `${slug} 英文页不复制数值字段`);
  ok(!!zh.primaries && zh.primaries.every((p) => p.length === 2 && p.every(Number.isFinite)),
    `${slug} 原色是 3×2 数值`);
  ok(WHITE_XY[zh.whiteName] &&
    near(zh.white[0], WHITE_XY[zh.whiteName][0], 1e-9) &&
    near(zh.white[1], WHITE_XY[zh.whiteName][1], 1e-9),
    `${slug} 白点 ${zh.whiteName} 与站内坐标一致`, JSON.stringify(zh.white));
}

/* ---------- 2. YAML 登记与页面一致 ---------- */
const yaml = fs.readFileSync(new URL('../data/colourspaces.yaml', import.meta.url), 'utf8');
const yamlEntries = new Map();
yaml.split(/\n(?=\s+- title:)/).forEach((block) => {
  const sm = block.match(/^\s+slug:\s*([A-Za-z0-9_-]+)\s*$/m);
  if (sm) yamlEntries.set(sm[1], block);
});
const blocks = {};
for (const slug of SLUGS) {
  const block = yamlEntries.get(slug);
  ok(!!block, `${slug} 已登记到 data/colourspaces.yaml`);
  if (!block) continue;
  blocks[slug] = block;
  ok(/group:\s*display-gamut/.test(block), `${slug} 归入 display-gamut`);
  const pm = block.match(/primaries:\s*\[\[([^\]]+)\],\s*\[([^\]]+)\],\s*\[([^\]]+)\]\]/);
  ok(!!pm, `${slug} YAML 有原色`);
  if (!pm) continue;
  const yprim = [1, 2, 3].map((k) => pm[k].split(',').map((v) => parseFloat(v)));
  ok(yprim.every((p, i) => near(p[0], pages[slug].primaries[i][0], 5e-5) &&
    near(p[1], pages[slug].primaries[i][1], 5e-5)), `${slug} YAML 原色 = 资料页原色`);
  ok(new RegExp('whiteName:\\s*' + pages[slug].whiteName + '\\s*$', 'm').test(block),
    `${slug} YAML 白点名 = 资料页白点名`);
}

/* ---------- 3/4. 矩阵自洽 + 与重建结果逐位一致 ---------- */
for (const slug of SLUGS) {
  const p = pages[slug];
  const M = p.matrix;
  ok(Array.isArray(M) && M.length === 3 && M.every((r) => Array.isArray(r) && r.length === 3),
    `${slug} 矩阵是 3×3`);
  const inv = inv3(M);
  ok(!!inv, `${slug} 矩阵可逆`);
  const sum = [0, 0, 0].map((_, i) => M[i][0] + M[i][1] + M[i][2]);
  const tot = sum[0] + sum[1] + sum[2];
  ok(near(sum[0] / tot, p.white[0], 2e-6) && near(sum[1] / tot, p.white[1], 2e-6),
    `${slug} M·[1,1,1] 的 xy = whitePoint`,
    `${(sum[0] / tot).toFixed(6)}, ${(sum[1] / tot).toFixed(6)}`);
  ok(near(sum[1], 1, 1e-9), `${slug} M·[1,1,1] 的 Y = 1`, String(sum[1]));

  const rebuilt = gamutMatrix(p.primaries, p.white);
  const bad = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    if (!near(M[i][j], rebuilt[i][j], 5e-12)) bad.push(`[${i}][${j}] ${M[i][j]} vs ${rebuilt[i][j]}`);
  }
  ok(bad.length === 0, `${slug} 矩阵与「原色 + 白点」重建结果一致`, bad.join('; '));
  ok(!/-0\.0{12}/.test(p.body), `${slug} 矩阵没有 -0.000000000000`);
}

/* ---------- 5. NTSC 1953 的 Y 行 ---------- */
const ntsc = pages['primaries-ntsc-1953'].matrix[1];
ok(near(ntsc[0], 0.2989, 1e-4) && near(ntsc[1], 0.5866, 1e-4) && near(ntsc[2], 0.1145, 1e-4),
  'NTSC 1953 的 Y 行 ≈ 0.2989 / 0.5866 / 0.1145', ntsc.join(', '));

/* ---------- 6. 与既有 display-gamut 去重 ---------- */
function keyOf(prim, white) {
  return prim.map((q) => q.map((v) => v.toFixed(5)).join(',')).join(';') +
    '|' + white.map((v) => v.toFixed(5)).join(',');
}
const seen = new Map();
for (const slug of SLUGS) seen.set(keyOf(pages[slug].primaries, pages[slug].white), slug);
{
  const existing = ['primaries-srgb-rec709', 'primaries-rec2020', 'primaries-p3-d65',
    'primaries-p3-dci', 'primaries-adobe-rgb', 'cinity-rgb-d65'];
  const clash = [];
  for (const slug of existing) {
    const p = frontMatter(`content/colour/${slug}/index.md`);
    const k = keyOf(p.primaries, p.white);
    if (seen.has(k)) clash.push(`${slug} = ${seen.get(k)}`);
  }
  ok(clash.length === 0, '新增色域与既有 display-gamut 不重复', clash.join(', '));
}

console.log(`\n${pass} 项通过，${fail} 项失败`);
if (fail) process.exit(1);
