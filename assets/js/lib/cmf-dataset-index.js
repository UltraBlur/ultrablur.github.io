/*
 * 观察者研究数据集的内部索引：检索、多维过滤、排序、1 nm 懒缓存。
 *
 * 设计口径：
 * - 这是纯函数模块，浏览器挂 window.CmfDatasetIndex，Node 测试直接 require()。
 * - 一个数据集只建一次索引；records 里已由构建脚本预拼好 tokens 与 metrics，
 *   所以检索是逐条字符串包含判断，不需要正则或逐字段拼接。
 * - resolve1nm 把 5 nm 存储的记录按需转成 401 点 1 nm 曲线并缓存，复用
 *   cmf-math.js 的 resampleCmf，之后的积分/评估走与标准观察者完全相同的代码路径。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CmfDatasetIndex = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    var idx = (sorted.length - 1) * p;
    var lo = Math.floor(idx), hi = Math.ceil(idx);
    return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }

  function createIndex(dataset) {
    if (!dataset || !dataset.records) throw new Error('createIndex: 缺少 records');
    var records = dataset.records;
    var byId = {};
    var tokens = [];
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      byId[r.id] = r;
      /* 预先小写合并，检索时只做一次 indexOf */
      tokens.push(((r.tokens || '') + ' ' + (r.zh || '') + ' ' + (r.en || '') + ' ' + (r.code || '')).toLowerCase());
    }

    var duvSorted = records.map(function (r) { return r.metrics ? r.metrics.d65Duv : 0; })
      .slice().sort(function (a, b) { return a - b; });
    var omfSorted = records.map(function (r) { return r.metrics ? r.metrics.omfLaser : 0; })
      .slice().sort(function (a, b) { return a - b; });

    var facets = (dataset.summary && dataset.summary.facets) || {};
    var counts = { fov: {}, ageBucket: {}, group: {} };
    records.forEach(function (r) {
      counts.fov[r.fov] = (counts.fov[r.fov] || 0) + 1;
      counts.ageBucket[r.ageBucket] = (counts.ageBucket[r.ageBucket] || 0) + 1;
      counts.group[r.group] = (counts.group[r.group] || 0) + 1;
    });

    return {
      meta: dataset.meta,
      summary: dataset.summary,
      grid: dataset.meta.grid,
      records: records,
      byId: byId,
      tokens: tokens,
      facets: {
        fov: facets.fov || Object.keys(counts.fov),
        ageBuckets: facets.ageBuckets || Object.keys(counts.ageBucket),
        groups: facets.groups || Object.keys(counts.group),
        ageRange: facets.ageRange || null,
        counts: counts
      },
      stats: {
        duvP90: percentile(duvSorted, 0.9),
        duvP50: percentile(duvSorted, 0.5),
        duvMax: duvSorted.length ? duvSorted[duvSorted.length - 1] : 0,
        omfP90: percentile(omfSorted, 0.9),
        omfP50: percentile(omfSorted, 0.5),
        omfMax: omfSorted.length ? omfSorted[omfSorted.length - 1] : 0
      },
      /* 1 nm 懒缓存：id -> 401 点 {id,x,y,z} */
      cache1nm: {}
    };
  }

  /* 中位带：d65Duv 落在中位数 ±25% 区间内的记录 */
  function isMedianBand(index, r) {
    var d = r.metrics ? r.metrics.d65Duv : 0;
    var lo = index.stats.duvP50 * 0.75;
    var hi = index.stats.duvP50 * 1.25;
    return d >= lo && d <= hi;
  }

  /*
   * filter:
   *   q        关键词（空格分词，AND 匹配，大小写无关）
   *   fov      'all' | '2°' | '10°' | …
   *   ageBucket 'all' | '20-29' | …
   *   group    'all' | …
   *   outlier  'all' | 'median' | 'top10'
   *   sort     'idx' | 'age-asc' | 'age-desc' | 'duv-desc' | 'omf-desc'
   * 返回 { total, matched, items }
   */
  function query(index, filter) {
    filter = filter || {};
    var terms = String(filter.q || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
    var out = [];
    var records = index.records;

    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (filter.fov && filter.fov !== 'all' && r.fov !== filter.fov) continue;
      if (filter.ageBucket && filter.ageBucket !== 'all' && r.ageBucket !== filter.ageBucket) continue;
      if (filter.group && filter.group !== 'all' && r.group !== filter.group) continue;

      if (filter.outlier === 'median' && !isMedianBand(index, r)) continue;
      if (filter.outlier === 'top10' && !(r.metrics && r.metrics.d65Duv >= index.stats.duvP90)) continue;

      if (terms.length) {
        var hay = index.tokens[i];
        var hit = true;
        for (var k = 0; k < terms.length; k++) {
          if (hay.indexOf(terms[k]) === -1) { hit = false; break; }
        }
        if (!hit) continue;
      }
      out.push(r);
    }

    var sort = filter.sort || 'idx';
    if (sort === 'age-asc') out.sort(function (a, b) { return (a.age || 0) - (b.age || 0) || a.idx - b.idx; });
    else if (sort === 'age-desc') out.sort(function (a, b) { return (b.age || 0) - (a.age || 0) || a.idx - b.idx; });
    else if (sort === 'duv-desc') out.sort(function (a, b) { return (b.metrics ? b.metrics.d65Duv : 0) - (a.metrics ? a.metrics.d65Duv : 0) || a.idx - b.idx; });
    else if (sort === 'omf-desc') out.sort(function (a, b) { return (b.metrics ? b.metrics.omfLaser : 0) - (a.metrics ? a.metrics.omfLaser : 0) || a.idx - b.idx; });
    else out.sort(function (a, b) { return a.idx - b.idx; });

    return { total: records.length, matched: out.length, items: out };
  }

  /*
   * 取某条记录的 1 nm 曲线（懒缓存）。CmfMath 由调用方注入，避免本模块依赖
   * cmf-math.js 的加载顺序（Node 测试里也是显式传进去）。
   */
  function resolve1nm(index, id, CmfMath, dstGrid) {
    if (index.cache1nm[id]) return index.cache1nm[id];
    var r = index.byId[id];
    if (!r) return null;
    var set = { id: r.id, zh: r.zh, en: r.en, fov: r.fov, x: r.x, y: r.y, z: r.z };
    var grid = dstGrid || { start: 380, end: 780, step: 1, count: 401 };
    var resampled = CmfMath.resampleCmf(set, index.grid, grid);
    /* resampleCmf 在网格相同时返回原对象，这里包一层保证带 id/元数据 */
    var out = {
      id: r.id,
      zh: r.zh,
      en: r.en,
      fov: r.fov,
      age: r.age,
      fromDataset: index.meta.id,
      x: resampled.x,
      y: resampled.y,
      z: resampled.z
    };
    index.cache1nm[id] = out;
    return out;
  }

  /* 批量取 1 nm 曲线，保持传入顺序 */
  function resolveMany(index, ids, CmfMath, dstGrid) {
    return ids.map(function (id) { return resolve1nm(index, id, CmfMath, dstGrid); }).filter(Boolean);
  }

  /* 解码内联数据集负载（支持明文 JSON 或 gzip-base64，供自包含单页构建复用） */
  function decodePayload(text, encoding) {
    if (!encoding || encoding === 'json') {
      return Promise.resolve().then(function () { return JSON.parse(text); });
    }
    if (encoding === 'gzip-base64') {
      if (typeof DecompressionStream !== 'function' || typeof atob !== 'function') {
        return Promise.reject(new Error('DecompressionStream not supported'));
      }
      var clean = String(text || '').replace(/\s+/g, '');
      var bin = atob(clean);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).json();
    }
    return Promise.reject(new Error('Unsupported encoding: ' + encoding));
  }

  return {
    createIndex: createIndex,
    query: query,
    resolve1nm: resolve1nm,
    resolveMany: resolveMany,
    percentile: percentile,
    decodePayload: decodePayload
  };
});
