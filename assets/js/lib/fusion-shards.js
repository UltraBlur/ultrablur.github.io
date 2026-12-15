/* Fusion 单节点实测表的「配置 → 需要哪几张表」映射。
 *
 * 原表 9.0 MB，一次性下载会拖慢第一次添加 Fusion 曲线。构建期按表族拆成
 * static/data/fusion/ 下的分片，本模块只回答两个问题：
 *   1. 当前配置会用到哪一张影调表、哪一张输出码值表（与 fusion-single.js 的
 *      curveFor / outCodeAt 分支一一对应，顺序不变）；
 *   2. 界面上的 Adaptation / 显示峰值 / 203 白 / PQ 输出能不能选。
 *
 * 表本身仍由 fusion-single.js 的 curveFor / toneAt / outCodeAt 计算，这里不重复
 * 任何插值逻辑；分片按原结构合并回去，因此两条路径的数值严格相等。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FusionShards = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* 输入峰值里除 1000 之外的实测网格（outCodeAt 写死的那一组） */
  var SMALL_SRCS = [100, 200, 400, 2000, 4000, 10000];

  /* 与 fusion-single.js 一致的默认值：两边各自独立归一，避免改一处漏一处 */
  function normalise(cfg) {
    cfg = cfg || {};
    var og = cfg.outGamma || 'linear';
    if (og === 'pq') og = 'pq2100';
    return {
      gamma: cfg.gamma || 'pq2100',
      outGamma: og,
      src: cfg.src != null ? Number(cfg.src) : 1000,
      dst: cfg.dst != null ? Number(cfg.dst) : 100,
      adapt: cfg.adapt != null ? Number(cfg.adapt) : 9,
      w203: !!cfg.w203
    };
  }

  function has(manifest, family, key) {
    var list = manifest && manifest.has && manifest.has[family];
    return !!(list && list.indexOf(key) >= 0);
  }

  function shardUrl(manifest, id) {
    return (manifest && manifest.shards && manifest.shards[id]) || null;
  }

  /* 影调表：curveFor 的分支顺序（203 > D>100 的 PQ 输出 > D>100 > A≠9 > 基准） */
  function toneShard(manifest, cfg) {
    var c = normalise(cfg);
    var gid = c.gamma;
    var key = gid + '|' + c.src;
    if (c.w203 && c.adapt === 9 && c.dst === 100 && has(manifest, 'w203', key)) {
      return 'w203/' + gid;
    }
    if (c.dst !== 100 && c.adapt === 9 && c.outGamma === 'pq2100' &&
        has(manifest, 'dstPQOut', key + '|' + c.dst)) {
      return 'dstPQOut/' + gid;
    }
    if (c.dst !== 100 && has(manifest, 'dstGrid', key + '|' + c.dst)) {
      return 'dstGrid/' + gid;
    }
    if (c.dst !== 100) return null;
    if (c.adapt !== 9 && has(manifest, 'adaptGrid', key + '|' + c.adapt)) {
      return 'adaptGrid/' + gid;
    }
    if (has(manifest, 'gammas', key)) return 'gammas/' + gid;
    return null;
  }

  /* 输出码值表：outCodeAt 的分支。基准表 outCode 是它的守卫条件
     （`if (!table || !table.outCode) return null`），所以永远一起取。 */
  function outShards(manifest, cfg) {
    var c = normalise(cfg);
    var gid = c.gamma;
    var base = 'outCode/' + gid;
    if (!shardUrl(manifest, base)) return [];
    var ids = [base];
    function add(id) { if (id && shardUrl(manifest, id) && ids.indexOf(id) < 0) ids.push(id); }

    if (c.w203) {
      if (c.dst !== 100 || c.adapt !== 9) return [];
      add(c.src === 1000 ? 'outCode203/' + gid : 'outCode203S/' + c.src);
      return ids;
    }
    if (c.dst === 48) {
      if (c.src === 1000) {
        add(c.adapt === 9 ? 'outCodeD48/' + gid : 'outCodeD48A/' + c.adapt);
      } else if (SMALL_SRCS.indexOf(c.src) >= 0) {
        add(c.adapt === 9 ? 'outCodeD48S/' + c.src : 'outCodeD48AS/' + c.src + '|' + c.adapt);
      }
      return ids;
    }
    if (c.dst === 100) {
      if (c.src === 1000) {
        if (c.outGamma === 'clog3') {
          if (c.adapt !== 9) return [];
          add('outClog3/' + gid);
        } else if (c.adapt !== 9) {
          add('outCodeA/' + c.adapt);
        }
      } else if (SMALL_SRCS.indexOf(c.src) >= 0) {
        add(c.adapt === 9 ? 'outCodeS/' + c.src : 'outCodeAS/' + c.src + '|' + c.adapt);
      }
      return ids;
    }
    return [];
  }

  /* 当前配置的完整计划：
       ids          需要取的分片（去重、保持稳定顺序）
       missing      清单里应该有不存在的条目（构建/部署不一致，要报错而不是当成不支持）
       unsupported  源表里没有这一档影调表（合法的「—」，不是错误）
     判定只看「原表里有没有这条路径」，不看分片是否已经取回——后者是加载器的事。 */
  function plan(manifest, cfg) {
    var c = normalise(cfg);
    var gid = c.gamma;
    var key = gid + '|' + c.src;
    var tone = toneShard(manifest, c);
    var ids = outShards(manifest, c).slice();
    if (tone && ids.indexOf(tone) < 0) ids.push(tone);

    var missing = [];
    if (tone && !shardUrl(manifest, tone)) missing.push(tone);
    /* 基准表 outCode 是 outCodeAt 的守卫：原表有这个 gamma 却没有基准分片，
       是清单缺项，不能悄悄当成「回退到标准编码」。 */
    if (has(manifest, 'outCode', gid) && !shardUrl(manifest, 'outCode/' + gid)) {
      missing.push('outCode/' + gid);
    }
    return { ids: ids, missing: missing, unsupported: !tone, key: key };
  }

  /* 一次取齐当前配置所需的全部表（去重、保持稳定顺序） */
  function needed(manifest, cfg) {
    return plan(manifest, cfg).ids;
  }

  /* 界面能选什么：与原 fusionControls 的四个判断一一对应 */
  function support(manifest, cfg) {
    var c = normalise(cfg);
    var key = c.gamma + '|' + c.src;
    var pqAny = (manifest && manifest.has && manifest.has.dstPQOut) || [];
    return {
      adapt: has(manifest, 'adaptGrid', key),
      dst: has(manifest, 'dstGrid', key + '|48'),
      w203: has(manifest, 'w203', key),
      pqOut: c.gamma === 'pq2100' && c.adapt === 9 && !c.w203 &&
        (c.outGamma === 'pq2100' || c.outGamma === 'pq') &&
        pqAny.some(function (k) { return k.indexOf(c.gamma + '|' + c.src + '|') === 0; })
    };
  }

  /* 分片 → 原结构：按原表的嵌套层级合并，数组是叶子 */
  function merge(target, payload) {
    if (!payload || typeof payload !== 'object') return target;
    Object.keys(payload).forEach(function (k) {
      var v = payload[k];
      if (Array.isArray(v) || v === null || typeof v !== 'object') {
        target[k] = v;
        return;
      }
      if (!target[k] || typeof target[k] !== 'object' || Array.isArray(target[k])) target[k] = {};
      merge(target[k], v);
    });
    return target;
  }

  return {
    SMALL_SRCS: SMALL_SRCS,
    normalise: normalise,
    toneShard: toneShard,
    outShards: outShards,
    needed: needed,
    plan: plan,
    support: support,
    merge: merge
  };
});
