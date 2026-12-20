/* Fusion 实测表分片的状态机。
 *
 * 为什么单独一层：分片是共享资源，两条同配置曲线可能同时等在同一个请求上。
 * 「Promise 存在」只说明请求已经发出，不代表数据已到；用它判断就绪会让后来的
 * 曲线在共享分片还没回来时提前进入 ready，画出部分数据算出的近似结果。
 * 这里把「已发出」「已校验并合并」分开记，所有就绪判断只看后者。
 *
 * 职责边界：
 *   - 本模块只管请求去重、合并、每条曲线的状态与版本，不碰 DOM；
 *   - 配置 → 需要哪几片由 assets/js/lib/fusion-shards.js 的纯函数给出；
 *   - 表怎么插值仍是 assets/js/lib/fusion-single.js 的 curveFor / outCodeAt。
 *
 * 状态：idle（还没开始）→ loading → ready / error。配置变化回 idle，
 * 重试也回 idle 并立刻重新进入 loading。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FusionLoader = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * @param {object} opts
   * @param {object} opts.manifest  构建期生成的清单（version / has / shards）
   * @param {object} opts.shards    assets/js/lib/fusion-shards.js
   * @param {Function} [opts.fetch] 取数实现，默认全局 fetch
   * @param {Function} [opts.onChange] 状态变化回调 (curveId, status)
   */
  function create(opts) {
    opts = opts || {};
    var manifest = opts.manifest || null;
    var FSH = opts.shards;
    var fetchImpl = opts.fetch || (typeof fetch === 'function' ? fetch : null);
    var onChange = opts.onChange || function () {};

    var table = {};        /* 已合并的表（可能是部分） */
    var promises = {};     /* shard id -> 进行中的 Promise（只用于去重） */
    var done = {};         /* shard id -> true（已取回、已校验、已合并） */
    var curves = {};
    var failed = {};       /* 失败后重试时绕过可能损坏的 HTTP 缓存 */
    var pending = new Map();   /* 一轮内每条曲线只保留最后的计划 */

    function shardUrl(id) {
      return (manifest && manifest.shards && manifest.shards[id]) || null;
    }

    function stateOf(id) {
      var st = curves[id];
      if (!st) {
        st = curves[id] = {
          status: 'idle', version: 0, error: null, removed: false
        };
      }
      return st;
    }

    function setStatus(st, id, status, error) {
      var changed = st.status !== status || st.error !== (error || null);
      st.status = status;
      st.error = error || null;
      if (changed) onChange(id, status);
    }

    /* 取一片。成功才算 done；失败只移除自己的 Promise，其他分片与其他曲线不受影响。 */
    function load(id) {
      if (done[id]) return Promise.resolve();
      if (promises[id]) return promises[id];
      var url = shardUrl(id);
      if (!url) return Promise.reject(new Error('missing shard ' + id));
      if (!fetchImpl) return Promise.reject(new Error('fetch unavailable'));
      var p = Promise.resolve().then(function () {
        return fetchImpl(url, { credentials: 'same-origin', cache: failed[id] ? 'reload' : 'default' });
      }).then(function (r) {
        if (!r || !r.ok) throw new Error('shard ' + id + ' HTTP ' + (r ? r.status : '?'));
        return r.json();
      }).then(function (payload) {
        if (!FSH.validate(manifest, id, payload)) {
          throw new Error('shard ' + id + ' has invalid data');
        }
        FSH.merge(table, payload);
        delete failed[id];
        done[id] = true;
      });
      promises[id] = p;
      function release() { delete promises[id]; }
      p.then(release, function () { failed[id] = true; release(); });
      return p;
    }

    function plan(cfg) {
      return FSH.plan(manifest, cfg);
    }

    /** 当前配置所需分片，全部「已校验并合并」才算就绪。 */
    function isReady(id) {
      var st = curves[id];
      return !!(st && !st.removed && st.status === 'ready');
    }

    function ensure(id, cfg) {
      var st = stateOf(id);
      pending.delete(id);
      var version = ++st.version;
      if (st.removed) return;
      if (!manifest || !FSH) {
        setStatus(st, id, 'error', new Error('fusion manifest missing'));
        return;
      }
      var p = plan(cfg);
      if (p.missing && p.missing.length) {
        setStatus(st, id, 'error', new Error('missing shard ' + p.missing[0]));
        return;
      }
      var need = p.ids.filter(function (x) { return !done[x]; });
      if (!need.length) {
        setStatus(st, id, 'ready', null);
        return;
      }
      // 在途请求可能在下一轮定时器前失败，订阅时就要记住对应的 Promise。
      var joined = need.map(function (key) { return promises[key]; });

      /* 同一批订阅者先全部挂到共享请求上，再处理结果，包括立即拒绝的请求。 */
      if (!pending.size) setTimeout(flush, 0);
      pending.set(id, function () {
        var requests = need.map(function (key, i) { return joined[i] || load(key); });
        Promise.all(requests).then(function () {
          if (!st.removed && st.version === version) setStatus(st, id, 'ready', null);
        }, function (err) {
          if (!st.removed && st.version === version) setStatus(st, id, 'error', err || new Error('shard failed'));
        });
      });
      setStatus(st, id, 'loading', null);
    }

    function flush() {
      pending.forEach(function (start) { start(); });
      pending.clear();
    }

    /** 配置变化：换版本、回 idle。下一次 ensure 会重新算需要的分片。 */
    function invalidate(id) {
      var st = stateOf(id);
      pending.delete(id);
      st.version++;
      st.error = null;
      st.status = 'idle';
    }

    /** 用户点重试：同样换版本，并立刻进入 loading（不等重绘）。 */
    function retry(id, cfg) {
      ensure(id, cfg);
    }

    /** 删除曲线：只丢弃它自己的状态，共享请求与已成功的分片都留着。 */
    function remove(id) {
      var st = curves[id];
      if (!st) return;
      st.removed = true;
      pending.delete(id);
      delete curves[id];
    }

    function statusOf(id) {
      var st = curves[id];
      return st && !st.removed ? st.status : 'idle';
    }

    function errorOf(id) {
      var st = curves[id];
      return st && !st.removed ? st.error : null;
    }

    return {
      table: function () { return table; },
      ensure: ensure,
      retry: retry,
      remove: remove,
      invalidate: invalidate,
      isReady: isReady,
      status: statusOf,
      error: errorOf,
      plan: plan,
      /* 测试与诊断用 */
      _done: done,
      _promises: promises
    };
  }

  return { create: create };
});
