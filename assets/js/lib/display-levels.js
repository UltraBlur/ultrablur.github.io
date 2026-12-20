/* Reference display levels in cd/m². The HLG black lift uses the low inverse-OETF branch. */
(function (root) {
  'use strict';
  var hlg = typeof module !== 'undefined' && module.exports ? require('./hlg-ootf.js') : root.HlgOotf;
  function validLevels(id, lw, lb, lamb) {
    return Number.isFinite(lw) && Number.isFinite(lb) && lb >= 0 && lb < lw &&
      (id !== 'hlg' || lb <= hlg.lbMax(lw, lamb));
  }
  // BT.1886 Annex 1, interpolated in the power domain to avoid dividing by the span.
  function bt1886(v, lw, lb) {
    if (!validLevels('bt1886', lw, lb)) return NaN;
    var black = Math.pow(lb, 1 / 2.4);
    return Math.pow(Math.max(0, black + v * (Math.pow(lw, 1 / 2.4) - black)), 2.4);
  }
  var api = { validLevels: validLevels, bt1886: bt1886 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DisplayLevels = api;
})(typeof window !== 'undefined' ? window : globalThis);
