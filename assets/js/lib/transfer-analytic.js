/* 官方解析传递函数登记表：一条公式同时驱动 JS 数值求值与三种目标语言的代码发射。
   浏览器里挂在 window.TransferAnalytic，Node 里可以 require（tests/transfer-analytic.test.mjs）。

   口径：
   - scene 参考：解码得场景线性，0.18 = 18% 灰（不分显示亮度）；
   - display 参考：解码得 cd/m²，1.0 码值 = 参考白亮度 lw（PQ 固定 10000 cd/m²）；
   - 所有曲线用官方解析式，采样曲线（data/curves.json）只作测试对照，不作生成来源。
   - 负底数不做静默修正：公式自身带 clamp 的按规范 clamp，不带的按规范原样发射。

   表达式内核（fx）是一个极小的 C 风格子集：数字、变量 x、参数名、+ - * /、
   比较、三元、函数调用（pow / exp / log / log2 / log10 / sqrt / min / max / clamp）。
   同一条字符串既被 JS 求值，也被三个目标语言发射，因此预览数值与导出代码不会漂移。 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TransferAnalytic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * 表达式内核
   * ------------------------------------------------------------------ */

  var NUM = /^(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/;
  var IDENT = /^[A-Za-z_][A-Za-z_0-9]*/;

  function lex(src) {
    var out = [];
    var i = 0;
    while (i < src.length) {
      var c = src[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
      var rest = src.slice(i);
      var m = NUM.exec(rest);
      if (m) { out.push({ t: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue; }
      m = IDENT.exec(rest);
      if (m) { out.push({ t: 'id', v: m[0] }); i += m[0].length; continue; }
      if (c === '<' || c === '>') {
        var two = rest.slice(0, 2);
        if (two === '<=' || two === '>=') { out.push({ t: 'op', v: two }); i += 2; continue; }
        out.push({ t: 'op', v: c }); i++; continue;
      }
      if ('+-*/(),?:'.indexOf(c) >= 0) { out.push({ t: 'op', v: c }); i++; continue; }
      throw new Error('fx: unexpected character "' + c + '" in ' + src);
    }
    return out;
  }

  function parse(src) {
    var tk = lex(src);
    var p = 0;
    function peek() { return tk[p] && tk[p].v; }
    function isOp(v) { return tk[p] && tk[p].t === 'op' && tk[p].v === v; }
    function eat(v) {
      if (!isOp(v)) throw new Error('fx: expected "' + v + '" at ' + p + ' in ' + src);
      p++;
    }
    function expr() {
      var c = cmp();
      if (isOp('?')) {
        eat('?');
        var a = expr();
        eat(':');
        var b = expr();
        return { t: 'cond', c: c, a: a, b: b };
      }
      return c;
    }
    function cmp() {
      var a = add();
      while (tk[p] && tk[p].t === 'op' && ['<', '<=', '>', '>='].indexOf(tk[p].v) >= 0) {
        var op = tk[p].v; p++;
        a = { t: 'bin', op: op, a: a, b: add() };
      }
      return a;
    }
    function add() {
      var a = mul();
      while (isOp('+') || isOp('-')) {
        var op = tk[p].v; p++;
        a = { t: 'bin', op: op, a: a, b: mul() };
      }
      return a;
    }
    function mul() {
      var a = unary();
      while (isOp('*') || isOp('/')) {
        var op = tk[p].v; p++;
        a = { t: 'bin', op: op, a: a, b: unary() };
      }
      return a;
    }
    function unary() {
      if (isOp('-')) { p++; return { t: 'neg', a: unary() }; }
      if (isOp('+')) { p++; return unary(); }
      return primary();
    }
    function primary() {
      var t = tk[p];
      if (!t) throw new Error('fx: unexpected end of ' + src);
      if (t.t === 'num') { p++; return { t: 'num', v: t.v }; }
      if (t.t === 'id') {
        p++;
        if (isOp('(')) {
          eat('(');
          var args = [];
          if (!isOp(')')) {
            args.push(expr());
            while (isOp(',')) { eat(','); args.push(expr()); }
          }
          eat(')');
          return { t: 'call', fn: t.v, args: args };
        }
        return { t: 'var', name: t.v };
      }
      if (isOp('(')) { eat('('); var e = expr(); eat(')'); return e; }
      throw new Error('fx: unexpected token "' + t.v + '" in ' + src);
    }
    var ast = expr();
    if (p !== tk.length) throw new Error('fx: trailing tokens in ' + src);
    return ast;
  }

  var JSMATH = {
    pow: Math.pow, exp: Math.exp, log: Math.log, log2: Math.log2,
    log10: Math.log10, sqrt: Math.sqrt, min: Math.min, max: Math.max,
    exp2: function (x) { return Math.pow(2, x); },
    clamp: function (x, lo, hi) { return Math.min(Math.max(x, lo), hi); }
  };

  function evaluate(ast, vars) {
    switch (ast.t) {
      case 'num': return ast.v;
      case 'var':
        if (!(ast.name in vars)) throw new Error('fx: no value for "' + ast.name + '"');
        return vars[ast.name];
      case 'neg': return -evaluate(ast.a, vars);
      case 'call': {
        var fn = JSMATH[ast.fn];
        if (!fn) throw new Error('fx: unknown function "' + ast.fn + '"');
        return fn.apply(null, ast.args.map(function (a) { return evaluate(a, vars); }));
      }
      case 'bin': {
        var a = evaluate(ast.a, vars), b = evaluate(ast.b, vars);
        switch (ast.op) {
          case '+': return a + b;
          case '-': return a - b;
          case '*': return a * b;
          case '/': return a / b;
          case '<': return a < b;
          case '<=': return a <= b;
          case '>': return a > b;
          case '>=': return a >= b;
        }
        break;
      }
      case 'cond': return evaluate(ast.c, vars) ? evaluate(ast.a, vars) : evaluate(ast.b, vars);
    }
    throw new Error('fx: bad node ' + ast.t);
  }

  /* ---- 目标语言：函数名映射与字面量写法 ---- */
  var TARGETS = {
    ctl: {
      fn: {
        pow: function (a) { return 'pow(' + a.join(', ') + ')'; },
        exp: function (a) { return 'exp(' + a[0] + ')'; },
        log: function (a) { return 'log(' + a[0] + ')'; },
        log2: function (a) { return '(log(' + a[0] + ') / log(2.0))'; },
        log10: function (a) { return '(log(' + a[0] + ') / log(10.0))'; },
        sqrt: function (a) { return 'sqrt(' + a[0] + ')'; },
        exp2: function (a) { return 'pow(2.0, ' + a[0] + ')'; },
        min: function (a) { return 'min(' + a.join(', ') + ')'; },
        max: function (a) { return 'max(' + a.join(', ') + ')'; },
        clamp: function (a) { return 'min(max(' + a[0] + ', ' + a[1] + '), ' + a[2] + ')'; }
      },
      floatSuffix: ''
    },
    dctl: {
      fn: {
        pow: function (a) { return '_powf(' + a.join(', ') + ')'; },
        exp: function (a) { return '_expf(' + a[0] + ')'; },
        log: function (a) { return '_logf(' + a[0] + ')'; },
        log2: function (a) { return '_log2f(' + a[0] + ')'; },
        log10: function (a) { return '_log10f(' + a[0] + ')'; },
        sqrt: function (a) { return '_sqrtf(' + a[0] + ')'; },
        exp2: function (a) { return '_powf(2.0f, ' + a[0] + ')'; },
        min: function (a) { return '_fminf(' + a.join(', ') + ')'; },
        max: function (a) { return '_fmaxf(' + a.join(', ') + ')'; },
        clamp: function (a) { return '_fminf(_fmaxf(' + a[0] + ', ' + a[1] + '), ' + a[2] + ')'; }
      },
      floatSuffix: 'f'
    },
    glsl: {
      fn: {
        pow: function (a) { return 'pow(' + a.join(', ') + ')'; },
        exp: function (a) { return 'exp(' + a[0] + ')'; },
        log: function (a) { return 'log(' + a[0] + ')'; },
        log2: function (a) { return 'log2(' + a[0] + ')'; },
        log10: function (a) { return '(log(' + a[0] + ') / log(10.0))'; },
        sqrt: function (a) { return 'sqrt(' + a[0] + ')'; },
        exp2: function (a) { return 'exp2(' + a[0] + ')'; },
        min: function (a) { return 'min(' + a.join(', ') + ')'; },
        max: function (a) { return 'max(' + a.join(', ') + ')'; },
        clamp: function (a) { return 'clamp(' + a[0] + ', ' + a[1] + ', ' + a[2] + ')'; }
      },
      floatSuffix: ''
    }
  };

  /* 数值字面量：去掉多余的 0，保留小数点；DCTL 加 f 后缀 */
  function fmtNumber(v, precision, suffix) {
    if (!isFinite(v)) return suffix ? '0.0f' : '0.0';
    var p = typeof precision === 'number' ? precision : 9;
    if (Math.abs(v) < Math.pow(10, -p - 2)) v = 0;
    var s = v.toFixed(p);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '');
    if (s.charAt(s.length - 1) === '.') s += '0';
    if (s === '-0.0') s = '0.0';
    return s + (suffix || '');
  }

  function emit(ast, target, sub, precision) {
    var T = TARGETS[target];
    if (!T) throw new Error('fx: unknown target ' + target);
    function subExpr(e) { return emit(e, target, sub, precision); }
    switch (ast.t) {
      case 'num': return fmtNumber(ast.v, precision, T.floatSuffix);
      case 'var':
        if (ast.name === 'x') return sub.x === undefined ? 'x' : sub.x;
        if (ast.name in sub) return sub[ast.name];
        throw new Error('fx: unbound "' + ast.name + '"');
      case 'neg': return '(-' + subExpr(ast.a) + ')';
      case 'bin': {
        var op = ast.op;
        /* 排版清理：`+ -0.5` 写成 `- 0.5`；乘 1 直接省略 */
        if (op === '+' && ast.b.t === 'num' && ast.b.v < 0) {
          return '(' + subExpr(ast.a) + ' - ' + fmtNumber(-ast.b.v, precision, T.floatSuffix) + ')';
        }
        if (op === '-' && ast.b.t === 'num' && ast.b.v < 0) {
          return '(' + subExpr(ast.a) + ' + ' + fmtNumber(-ast.b.v, precision, T.floatSuffix) + ')';
        }
        if (op === '*' && ast.a.t === 'num' && ast.a.v === 1) return subExpr(ast.b);
        if (op === '*' && ast.b.t === 'num' && ast.b.v === 1) return subExpr(ast.a);
        if (op === '/' && ast.b.t === 'num' && ast.b.v === 1) return subExpr(ast.a);
        var sa = subExpr(ast.a), sb = subExpr(ast.b);
        if (op === '+' && sb.charAt(0) === '-') return '(' + sa + ' - ' + sb.slice(1) + ')';
        if (op === '-' && sb.charAt(0) === '-') return '(' + sa + ' + ' + sb.slice(1) + ')';
        return '(' + sa + ' ' + op + ' ' + sb + ')';
      }
      case 'cond':
        return '(' + subExpr(ast.c) + ' ? ' + subExpr(ast.a) + ' : ' + subExpr(ast.b) + ')';
      case 'call': {
        var f = T.fn[ast.fn];
        if (!f) throw new Error('fx: no mapping for ' + ast.fn + ' on ' + target);
        return f(ast.args.map(subExpr));
      }
    }
    throw new Error('fx: bad node ' + ast.t);
  }

  /* ------------------------------------------------------------------ *
   * 曲线登记表
   * ------------------------------------------------------------------ */

  /* Log C V3 各 EI 的官方系数由 data/logcEI.yaml 提供；这里保留 EI 800 一份兜底，
     页面构建时会把整张表下发覆盖（见 layouts/colour/transform-gen.html）。 */
  var LOGC3_FALLBACK = {
    800: { cut: 0.010591, a: 5.555556, b: 0.052272, c: 0.247190, d: 0.385537, e: 5.367655, f: 0.092809 }
  };

  function num(v, d) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) ? n : d;
  }

  /* LogC3 解码的指数上限：与 site 采样脚本一致，避免码值越界时溢出成 inf */
  var LOG10_CAP = 37.5;

  var CURVES = [];
  function def(entry) { CURVES.push(entry); return entry; }

  /* ---------------- 线性 ---------------- */
  def({
    id: 'linear',
    label: { zh: '线性', en: 'Linear' },
    kind: 'neutral',
    group: 'neutral',
    source: '恒等变换',
    slugs: ['aces2065-1', 'acescg'],
    resolve: function (p) {
      var display = (p.kind === 'display');
      return { k: display ? num(p.lw, 100) : 1 };
    },
    decode: 'x * k',
    encode: 'x / k'
  });

  /* ---------------- 相机 Log ---------------- */
  def({
    id: 'arri-logc3',
    label: { zh: 'ARRI LogC3', en: 'ARRI LogC3' },
    kind: 'scene',
    group: 'camera',
    source: 'ARRI《ALEXA Log C Curve — Usage in VFX》(2017-03)',
    slugs: ['arri-logc3'],
    paramNote: 'ei',
    defaults: { ei: 800 },
    resolve: function (p) {
      var table = p.logcEI || LOGC3_FALLBACK;
      var ei = num(p.ei, 800);
      var row = table[ei] || table[String(ei)] || LOGC3_FALLBACK[800];
      var r = {
        cut: num(row.cut), a: num(row.a), b: num(row.b), c: num(row.c),
        d: num(row.d), e: num(row.e), f: num(row.f), clip: num(row.clip, 1)
      };
      r.cutCode = r.e * r.cut + r.f;
      return r;
    },
    encode: 'x < cut ? e * x + f : c * log10(a * x + b) + d',
    decode: 'x < cutCode ? (x - f) / e : (pow(10, min((x - d) / c, ' + LOG10_CAP + ')) - b) / a'
  });

  def({
    id: 'arri-logc4',
    label: { zh: 'ARRI LogC4', en: 'ARRI LogC4' },
    kind: 'scene',
    group: 'camera',
    source: 'ARRI《ARRI LogC4 Logarithmic Color Space Specification》(2023-05)',
    slugs: ['arri-logc4'],
    resolve: function () {
      var a = (Math.pow(2, 18) - 16) / 117.45;
      var b = (1023 - 95) / 1023;
      var b14 = b / 14;
      var c = 95 / 1023;
      var s = (7 * Math.log(2) * Math.pow(2, 7 - 14 * c / b)) / (a * b);
      var t = (Math.pow(2, -c / b14 + 6) - 64) / a;
      return { a: a, b14: b14, c: c, s: s, t: t };
    },
    encode: 'x >= t ? (log2(a * x + 64) - 6) * b14 + c : (x - t) / s',
    decode: 'x >= 0 ? (pow(2, (x - c) / b14 + 6) - 64) / a : x * s + t'
  });

  def({
    id: 'apple-log',
    label: { zh: 'Apple Log', en: 'Apple Log' },
    kind: 'scene',
    group: 'camera',
    source: 'Apple《Apple Log Profile White Paper》(2023)',
    slugs: ['apple-log'],
    resolve: function () {
      return {
        b: 0.00964052, c: 0.08550479, d: 0.69336945,
        e: 0.05641088, f: 47.28711236, o: 0.208555315954642,
        o2: Math.pow(0.208555315954642 / 47.28711236, 0.5) - 0.05641088
      };
    },
    encode: 'x <= -e ? 0 : x > o2 ? c * log2(x + b) + d : (x + e) * (x + e) * f',
    decode: 'x > o ? pow(2, (x - d) / c) - b : sqrt(max(x, 0) / f) - e'
  });

  def({
    id: 'apple-log2',
    label: { zh: 'Apple Log 2', en: 'Apple Log 2' },
    kind: 'scene',
    group: 'camera',
    source: 'Apple《Apple Log 2》(2025)',
    slugs: ['apple-log2'],
    resolve: function () {
      var R0 = -0.05641088, Rt = 0.01, c = 47.28711236;
      return {
        R0: R0, Rt: Rt, c: c, b: 0.00964052, g: 0.08550479, d: 0.69336945,
        Pt: c * (Rt - R0) * (Rt - R0)
      };
    },
    encode: 'x >= Rt ? g * log2(x + b) + d : x >= R0 ? c * (x - R0) * (x - R0) : 0',
    decode: 'x >= Pt ? pow(2, (x - d) / g) - b : x >= 0 ? sqrt(x / c) + R0 : R0'
  });

  def({
    id: 'blackmagic-film-gen5',
    label: { zh: 'Blackmagic Film Gen 5', en: 'Blackmagic Film Gen 5' },
    kind: 'scene',
    group: 'camera',
    source: 'Blackmagic Design《Blackmagic Film Generation 5》',
    slugs: ['blackmagic-film-gen5'],
    resolve: function () {
      var d = 8.283605932402494, linCut = 0.005, e = 0.09246575342465753;
      return {
        a: 0.08692876065491224, b: 0.005494072432257808,
        c: 0.5300133392291939, d: d, e: e,
        linCut: linCut, logCut: d * linCut + e
      };
    },
    encode: 'x > linCut ? a * log(x + b) + c : d * x + e',
    decode: 'x > logCut ? exp((x - c) / a) - b : (x - e) / d'
  });

  /* Canon Log 1 / 2 / 3：Cinema Gamut、P3+、Rec.2020 三种色域共用同一条曲线 */
  def({
    id: 'canon-log1',
    label: { zh: 'Canon Log 1', en: 'Canon Log 1' },
    kind: 'scene',
    group: 'camera',
    source: 'Canon《Canon Log Gamma》(2018)',
    slugs: ['canon-cinema-gamut-log1', 'canon-p3-log1'],
    resolve: function () {
      return { a: 10.1596, b: 0.529136, c: 0.0730597 };
    },
    encode: '(log(x * (a / 0.9) + 1) / log(10) * b + c) * 876 / 1023 + 64 / 1023',
    decode: 'pow(10, ((max(x, -2.5) * 1023 - 64) / 876 - c) / b) * (0.9 / a) - 0.9 / a'
  });

  def({
    id: 'canon-log2',
    label: { zh: 'Canon Log 2', en: 'Canon Log 2' },
    kind: 'scene',
    group: 'camera',
    source: 'Canon《Canon Log Gamma》(2018)',
    slugs: ['canon-cinema-gamut-log2', 'canon-p3-log2'],
    resolve: function () {
      return { a: 87.09937546, b: 0.281863093, c: 0.035388128 };
    },
    encode: '(log(max(x, -0.01) * (a / 0.9) + 1) / log(10) * b + c) * 876 / 1023 + 64 / 1023',
    decode: 'pow(10, ((min(x, 9) * 1023 - 64) / 876 - c) / b) * (0.9 / a) - 0.9 / a'
  });

  def({
    id: 'canon-log3',
    label: { zh: 'Canon Log 3', en: 'Canon Log 3' },
    kind: 'scene',
    group: 'camera',
    source: 'Canon《Canon Log 3》(2020)',
    slugs: ['canon-cinema-gamut-log3', 'canon-rec2020-log3'],
    resolve: function () {
      /* 解码先反标定（v = x·1023/876 − 64/876）再分段，分段门限按 v 处阈值反推回码值：
         v < 0.04076162 / 0.105357102 分别对应 x < t1 / t2。 */
      var t1 = (0.04076162 * 876 + 64) / 1023;
      var t2 = (0.105357102 * 876 + 64) / 1023;
      return {
        k: 14.98325, m: 2.3069815, t: 0.014,
        p: 0.0698866, q: 0.073059, r: 0.186268, s: 0.07623209,
        t1: t1, t2: t2
      };
    },
    encode: '((x / 0.9) < -t ? s - r * log(1 - k * (x / 0.9)) : (x / 0.9) < t ? m * (x / 0.9) + q : r * log(k * (x / 0.9) + 1) + p) * 876 / 1023 + 64 / 1023',
    decode: '(x < t1 ? -(pow(10, (s - (clamp(x, -12, 12) * 1023 / 876 - 64 / 876)) / 0.42889912) - 1) / k : x < t2 ? ((clamp(x, -12, 12) * 1023 / 876 - 64 / 876) - q) / m : (pow(10, ((clamp(x, -12, 12) * 1023 / 876 - 64 / 876) - p) / 0.42889912) - 1) / k) * 0.9'
  });

  def({
    id: 'dji-dlog',
    label: { zh: 'DJI D-Log', en: 'DJI D-Log' },
    kind: 'scene',
    group: 'camera',
    source: 'DJI《D-Log / D-Gamut》(2020)',
    slugs: ['dji-dlog'],
    resolve: function () { return {}; },
    encode: 'x <= 0.0078 ? 6.025 * x + 0.0929 : log(0.9892 * x + 0.0108) / log(10) * 0.256663 + 0.584555',
    decode: 'x <= 0.14 ? (x - 0.0929) / 6.025 : (pow(10, 3.89616 * x - 2.27752) - 0.0108) / 0.9892'
  });

  def({
    id: 'flog',
    label: { zh: 'FUJIFILM F-Log', en: 'FUJIFILM F-Log' },
    kind: 'scene',
    group: 'camera',
    source: 'FUJIFILM《F-Log Data Sheet》',
    slugs: ['flog'],
    resolve: function () {
      var e = 8.735631, f = 0.092864;
      return {
        a: 0.555556, b: 0.009468, c: 0.344676, d: 0.790453,
        e: e, f: f, t: (0.097813 - f) / e, tCode: 0.097813
      };
    },
    encode: 'x > t ? c * log10(a * x + b) + d : e * x + f',
    decode: 'x > tCode ? (pow(10, (x - d) / c) - b) / a : (x - f) / e'
  });

  def({
    id: 'flog2',
    label: { zh: 'FUJIFILM F-Log2', en: 'FUJIFILM F-Log2' },
    kind: 'scene',
    group: 'camera',
    source: 'FUJIFILM《F-Log2 Data Sheet》',
    slugs: ['flog2'],
    resolve: function () {
      var e = 8.799461, f = 0.092864;
      return {
        a: 5.555556, b: 0.064829, c: 0.245281, d: 0.384316,
        e: e, f: f, t: (0.092868 - f) / e, tCode: 0.092868
      };
    },
    encode: 'x > t ? c * log10(a * x + b) + d : e * x + f',
    decode: 'x > tCode ? (pow(10, (x - d) / c) - b) / a : (x - f) / e'
  });

  def({
    id: 'fujifilm-flog2c',
    label: { zh: 'FUJIFILM F-Log2 C', en: 'FUJIFILM F-Log2 C' },
    kind: 'scene',
    group: 'camera',
    source: 'FUJIFILM《F-Log2 C Data Sheet》',
    slugs: ['fujifilm-flog2c'],
    resolve: function () {
      return {
        a: 5.555556, b: 0.064829, c: 0.245281, d: 0.384316,
        e: 8.799461, f: 0.092864, t: 0.000889, tCode: 0.100686685370811
      };
    },
    encode: 'x > t ? c * log10(a * x + b) + d : e * x + f',
    decode: 'x > tCode ? (pow(10, (x - d) / c) - b) / a : (x - f) / e'
  });

  def({
    id: 'nikon-nlog',
    label: { zh: 'Nikon N-Log', en: 'Nikon N-Log' },
    kind: 'scene',
    group: 'camera',
    source: 'Nikon《N-Log Specification (En) 01》',
    slugs: ['nikon-nlog'],
    resolve: function () { return {}; },
    encode: 'x < 0.328 ? 650 * pow(max(x + 0.0075, 0), 1 / 3) / 1023 : (150 * log(x) + 619) / 1023',
    decode: 'x * 1023 < 452 ? pow(x * 1023 / 650, 3) - 0.0075 : exp((x * 1023 - 619) / 150)'
  });

  def({
    id: 'vlog',
    label: { zh: 'Panasonic V-Log', en: 'Panasonic V-Log' },
    kind: 'scene',
    group: 'camera',
    source: 'Panasonic《V-Log / V-Gamut》(2014)',
    slugs: ['vlog'],
    resolve: function () { return { c: 0.241514 / Math.log(10) }; },
    encode: 'x < 0.01 ? x * 5.6 + 0.125 : c * log(x + 0.00873) + 0.598206',
    decode: 'x < 0.181 ? (x - 0.125) / 5.6 : pow(10, (x - 0.598206) / 0.241514) - 0.00873'
  });

  def({
    id: 'log3g10',
    label: { zh: 'RED Log3G10', en: 'RED Log3G10' },
    kind: 'scene',
    group: 'camera',
    source: 'RED《Log3G10 / REDWideGamutRGB》白皮书',
    slugs: ['log3g10'],
    resolve: function () {
      return { a: 0.224282, b: 155.975327, c: 0.01, g: 15.1927 };
    },
    encode: 'x + c < 0 ? (x + c) * g : a * log10((x + c) * b + 1)',
    decode: 'x < 0 ? x / g - c : (pow(10, min(x, 8) / a) - 1) / b - c'
  });

  def({
    id: 'red-logfilm',
    label: { zh: 'REDlog Film（Cineon）', en: 'REDlog Film (Cineon)' },
    kind: 'scene',
    group: 'camera',
    source: 'Kodak Cineon 密度曲线',
    slugs: ['red-logfilm'],
    resolve: function () {
      return { a: 11.68432, b: 0.0926837, c: 0.6682185, d: 0.1273591, e: 0.0109 };
    },
    encode: 'x < 0 ? x * a + b : c + d * log(x + e)',
    decode: 'x < b ? (x - b) / a : exp(min((x - c) / d, 86.4)) - e'
  });

  def({
    id: 'sony-slog',
    label: { zh: 'Sony S-Log', en: 'Sony S-Log' },
    kind: 'scene',
    group: 'camera',
    source: 'Sony《S-Log / S-Gamut》',
    slugs: ['sony-slog'],
    resolve: function () {
      return { a: 4.7526042, b: 0.0881651, c: 0.6325803, d: 0.1607587, e: 0.0338256 };
    },
    encode: 'x < 0 ? x * a + b : c + d * log(x + e)',
    decode: 'x < b ? (x - b) / a : exp((min(x, 14) - c) / d) - e'
  });

  def({
    id: 'sony-slog2',
    label: { zh: 'Sony S-Log2', en: 'Sony S-Log2' },
    kind: 'scene',
    group: 'camera',
    source: 'Sony《S-Log2 / S-Gamut》',
    slugs: ['sony-slog2'],
    resolve: function () {
      return { a: 3.3637153, b: 0.0881651, c: 0.5770146, d: 0.1607587, e: 0.0477923 };
    },
    encode: 'x < 0 ? x * a + b : c + d * log(x + e)',
    decode: 'x < b ? (x - b) / a : exp((min(x, 14) - c) / d) - e'
  });

  def({
    id: 'slog3',
    label: { zh: 'Sony S-Log3', en: 'Sony S-Log3' },
    kind: 'scene',
    group: 'camera',
    source: 'Sony《S-Log3 / S-Gamut3》技术文档',
    slugs: ['slog3', 'sony-slog3-venice', 'slog3-cine', 'sony-slog3-cine-venice'],
    resolve: function () {
      return {
        a: 6.621943712, b: 0.09286412512, c: 0.5949227110,
        d: 0.1110146696, e: 0.01, t: 0.01125, tCode: 0.1673609919
      };
    },
    encode: 'x < t ? x * a + b : c + d * log(x + e)',
    decode: 'x < tCode ? (x - b) / a : exp(min((x - c) / d, 86.4)) - e'
  });

  def({
    id: 'oppo-log',
    label: { zh: 'OPPO O-Log', en: 'OPPO O-Log' },
    kind: 'scene',
    group: 'camera',
    source: 'OPPO《O-Log / O-Gamut》',
    slugs: ['oppo-log'],
    resolve: function () { return { g: 0.139, b: 0.019, d: 0.614 }; },
    encode: 'g * log(max(x + b, 0.000001)) + d',
    decode: 'exp((x - d) / g) - b'
  });

  def({
    id: 'oppo-log2',
    label: { zh: 'OPPO O-Log 2', en: 'OPPO O-Log 2' },
    kind: 'scene',
    group: 'camera',
    source: 'OPPO《O-Log 2 / O-Gamut》',
    slugs: ['oppo-log2'],
    resolve: function () { return { g: 0.0855, b: 0.0096, d: 0.693 }; },
    encode: 'g * log2(max(x + b, 0.000001)) + d',
    decode: 'pow(2, (x - d) / g) - b'
  });

  def({
    id: 'xiaomi-milog',
    label: { zh: 'Xiaomi Mi-Log', en: 'Xiaomi Mi-Log' },
    kind: 'scene',
    group: 'camera',
    source: 'Xiaomi《Mi-Log》',
    slugs: ['xiaomi-milog'],
    resolve: function () {
      var R0 = -0.09023729, Rt = 0.01974185, c = 18.10531998;
      return {
        R0: R0, Rt: Rt, c: c, g: 0.09271529, b: 0.01384578, d: 0.67291850,
        Pt: c * (Rt - R0) * (Rt - R0)
      };
    },
    encode: 'x >= Rt ? g * log2(x + b) + d : x >= R0 ? c * (x - R0) * (x - R0) : 0',
    decode: 'x >= Pt ? pow(2, (x - d) / g) - b : x >= 0 ? sqrt(x / c) + R0 : R0'
  });

  /* ---------------- 广电 OETF ---------------- */
  def({
    id: 'bt709-oetf',
    label: { zh: 'BT.709 OETF', en: 'BT.709 OETF' },
    kind: 'scene',
    group: 'broadcast',
    source: 'ITU-R BT.709-6',
    slugs: ['tf-bt709'],
    resolve: function () { return {}; },
    encode: 'x < 0.018 ? 4.5 * x : 1.099 * pow(max(x, 0), 0.45) - 0.099',
    decode: 'x < 0.081 ? x / 4.5 : pow((max(x, 0) + 0.099) / 1.099, 1 / 0.45)'
  });

  def({
    id: 'bt2020-oetf',
    label: { zh: 'BT.2020 OETF', en: 'BT.2020 OETF' },
    kind: 'scene',
    group: 'broadcast',
    source: 'ITU-R BT.2020-2',
    slugs: ['tf-bt2020'],
    resolve: function () { return {}; },
    encode: 'x < 0.018053968510807 ? 4.5 * x : 1.09929682680944 * pow(max(x, 0), 0.45) - 0.09929682680944',
    decode: 'x < 0.081242858298635 ? x / 4.5 : pow((max(x, 0) + 0.09929682680944) / 1.09929682680944, 1 / 0.45)'
  });

  /* ---------------- ACES ---------------- */
  def({
    id: 'acescc',
    label: { zh: 'ACEScc', en: 'ACEScc' },
    kind: 'scene',
    group: 'aces',
    source: 'ACES S-2014-003《ACEScc》',
    slugs: ['acescc'],
    resolve: function () { return { lo: 0.0000305176, off: 0.716894977 }; },
    encode: 'x > lo ? (log2(x) + 9.72) / 17.52 : x < -lo ? -(log2(-x) + 9.72) / 17.52 - off : x < 0 ? -(log2(0.0000152587890625 - x * 0.5) + 9.72) / 17.52 - off : (log2(0.0000152587890625 + x * 0.5) + 9.72) / 17.52',
    decode: 'x < -2.1848900319 ? -65503 : x < -0.415525114 ? -pow(2, (-x - off) * 17.52 - 9.72) : x < -0.3584474886 ? (0.0000152587890625 - pow(2, -((x + off) * 17.52) - 9.72)) * 2 : x < -0.301369863 ? (pow(2, x * 17.52 - 9.72) - 0.0000152587890625) * 2 : x < 1.467995 ? pow(2, x * 17.52 - 9.72) : 65503'
  });

  def({
    id: 'acescct',
    label: { zh: 'ACEScct', en: 'ACEScct' },
    kind: 'scene',
    group: 'aces',
    source: 'ACES S-2016-001《ACEScct》',
    slugs: ['acescct'],
    resolve: function () {
      return { xbrk: 0.0078125, ybrk: 0.155251141552511, A: 10.5402377416545, B: 0.0729055341958355 };
    },
    encode: 'x <= xbrk ? A * x + B : (log2(x) + 9.72) / 17.52',
    decode: 'x > ybrk ? pow(2, x * 17.52 - 9.72) : (x - B) / A'
  });

  /* ---------------- 工作空间 ---------------- */
  def({
    id: 'davinci-intermediate',
    label: { zh: 'DaVinci Intermediate', en: 'DaVinci Intermediate' },
    kind: 'scene',
    group: 'working',
    source: 'Blackmagic《DaVinci Wide Gamut / Intermediate》',
    slugs: ['davinci-intermediate'],
    resolve: function () {
      return {
        A: 0.0075, B: 7.0, C: 0.07329248, M: 10.44426855,
        linCut: 0.00262409, logCut: 0.02740668
      };
    },
    encode: 'x > linCut ? (log2(x + A) + B) * C : x * M',
    decode: 'x > logCut ? pow(2, x / C - B) - A : x / M'
  });

  def({
    id: 'tlog-egamut',
    label: { zh: 'FilmLight T-Log', en: 'FilmLight T-Log' },
    kind: 'scene',
    group: 'working',
    source: 'FilmLight《T-Log / E-Gamut》',
    slugs: ['tlog-egamut', 'tlog-egamut2'],
    resolve: function () {
      var w = 128, g = 16, o = 0.075;
      var b = 1 / (0.7107 + 1.2359 * Math.log(w * g));
      var gs = g / (1 - o);
      var C = b / gs;
      var a = 1 - b * Math.log(w + C);
      var y0 = a + b * Math.log(C);
      var s = (1 - o) / (1 - y0);
      return {
        o: o, C: C, y0: y0,
        A: 1 + (a - 1) * s, B: b * s, G: gs * s
      };
    },
    encode: 'x < 0 ? G * x + o : log(x + C) * B + A',
    decode: 'x < o ? (x - o) / G : exp((min(x, 1.86) - A) / B) - C'
  });

  /* ---------------- 显示 EOTF ---------------- */
  def({
    id: 'srgb',
    label: { zh: 'sRGB 分段', en: 'sRGB piecewise' },
    kind: 'display',
    group: 'display',
    source: 'IEC 61966-2-1',
    slugs: ['primaries-srgb-rec709'],
    defaults: { lw: 100 },
    resolve: function (p) { return { k: num(p.lw, 100) }; },
    encode: 'x <= 0.0031308 * k ? 12.92 * x / k : 1.055 * pow(max(x, 0) / k, 1 / 2.4) - 0.055',
    decode: 'k * (x <= 0.04045 ? x / 12.92 : pow((x + 0.055) / 1.055, 2.4))'
  });

  def({
    id: 'power',
    label: { zh: '纯幂函数 γ', en: 'Pure power γ' },
    kind: 'display',
    group: 'display',
    source: 'BT.1886 / EBU 等约定中的纯幂函数',
    slugs: ['tf-power', 'primaries-adobe-rgb', 'primaries-prophoto'],
    defaults: { gamma: 2.4, lw: 100 },
    resolve: function (p) {
      return { g: num(p.gamma, 2.4), k: num(p.lw, 100) };
    },
    encode: 'pow(max(x, 0) / k, 1 / g)',
    decode: 'k * pow(max(x, 0), g)'
  });

  def({
    id: 'bt1886',
    label: { zh: 'BT.1886 EOTF', en: 'BT.1886 EOTF' },
    kind: 'display',
    group: 'display',
    source: 'ITU-R BT.1886',
    slugs: ['tf-bt1886'],
    defaults: { lw: 100, lb: 0 },
    resolve: function (p) {
      var lw = num(p.lw, 100), lb = Math.min(num(p.lb, 0), Math.max(lw - 1e-6, 0));
      var g = 2.4;
      var w = Math.pow(lw, 1 / g), bl = Math.pow(Math.max(lb, 0), 1 / g);
      var a = Math.pow(w - bl, g);
      var b = bl / (w - bl);
      return { a: a, b: b };
    },
    encode: 'pow(max(x, 0) / a, 1 / 2.4) - b',
    decode: 'a * pow(max(x + b, 0), 2.4)'
  });

  def({
    id: 'pq',
    label: { zh: 'ST 2084（PQ）', en: 'ST 2084 (PQ)' },
    kind: 'display',
    group: 'display',
    abs: true,
    source: 'SMPTE ST 2084',
    slugs: ['st2084', 'primaries-rec2020'],
    resolve: function () {
      return {
        m1: 2610 / 16384, m2: (2523 / 4096) * 128,
        c1: 3424 / 4096, c2: (2413 / 4096) * 32, c3: (2392 / 4096) * 32
      };
    },
    encode: 'x <= 0 ? 0 : pow((c1 + c2 * pow(min(x, 10000) / 10000, m1)) / (1 + c3 * pow(min(x, 10000) / 10000, m1)), m2)',
    decode: 'x <= 0 ? 0 : c2 - c3 * pow(x, 1 / m2) <= 0 ? 10000 : 10000 * pow(max(pow(x, 1 / m2) - c1, 0) / (c2 - c3 * pow(x, 1 / m2)), 1 / m1)'
  });

  def({
    id: 'cinity-log',
    label: { zh: 'CINITY Log', en: 'CINITY Log' },
    kind: 'display',
    group: 'display',
    source: 'CINITY Log（0.01 nit flare / 100 nit white）',
    slugs: ['cinity-log', 'cinity-rgb-d65', 'cinity-rgb-d60'],
    defaults: { lw: 100 },
    resolve: function (p) {
      var e = 0.0001;
      var l0 = Math.log2(e), l1 = Math.log2(1 + e);
      return { e: e, l0: l0, l1: l1, k: num(p.lw, 100) };
    },
    encode: 'k <= 0 ? 0 : (log2(clamp(x / k, 0, 1) + e) - l0) / (l1 - l0)',
    decode: 'k * (pow(2, clamp(x, 0, 1) * (l1 - l0) + l0) - e)'
  });

  /* HLG 是唯一的三通道曲线：OOTF 的增益由一个共同的亮度系数给出。 */
  def({
    id: 'hlg',
    label: { zh: 'HLG（BT.2100）', en: 'HLG (BT.2100)' },
    kind: 'display',
    group: 'display',
    arity: 3,
    luma: [0.2627, 0.6780, 0.0593],
    source: 'ITU-R BT.2100 / BT.2390',
    slugs: ['hlg'],
    defaults: { lw: 100, lb: 0 },
    resolve: function (p) {
      var lw = num(p.lw, 100), lb = Math.min(num(p.lb, 0), Math.max(lw - 1e-6, 0));
      var v = Math.max(lw, 1);
      var gamma;
      if (v >= 400 && v <= 2000) gamma = 1.2 + 0.42 * Math.log10(v / 1000);
      else gamma = 1.2 * Math.pow(1.111, Math.log(v / 1000) / Math.LN2);
      return { lw: lw, lb: lb, beta: lb, alpha: lw - lb, gamma: gamma };
    },
    oetf: {
      encode: 'x <= 0.0833333333333333 ? sqrt(max(3 * x, 0)) : 0.17883277 * log(max(12 * x - 0.28466892, 0.000001)) + 0.55991073',
      decode: 'x <= 0.5 ? x * x / 3 : (exp((x - 0.55991073) / 0.17883277) + 0.28466892) / 12'
    }
  });

  /* ---------------- 自定义 ---------------- */
  def({
    id: 'custom-log',
    label: { zh: '通用分段对数（自定义）', en: 'Generic piecewise log (custom)' },
    kind: 'scene',
    group: 'custom',
    source: '用户输入的通用分段对数模板',
    slugs: [],
    defaults: { cut: 0.010591, a: 5.555556, b: 0.052272, c: 0.247190, d: 0.385537, e: 5.367655, f: 0.092809, base: 10 },
    resolve: function (p) {
      var r = {
        cut: num(p.cut, 0.010591), a: num(p.a, 5.555556), b: num(p.b, 0.052272),
        c: num(p.c, 0.247190), d: num(p.d, 0.385537), e: num(p.e, 5.367655),
        f: num(p.f, 0.092809), base: num(p.base, 10)
      };
      r.cutCode = r.e * r.cut + r.f;
      return r;
    },
    encode: 'x < cut ? e * x + f : c * log(a * x + b) / log(base) + d',
    decode: 'x < cutCode ? (x - f) / e : (pow(base, (x - d) / c) - b) / a',
    continuity: function (p) {
      var r = this.resolve(p);
      var left = r.e * r.cut + r.f;
      var right = r.c * Math.log(r.a * r.cut + r.b) / Math.log(r.base) + r.d;
      return { left: left, right: right, gap: right - left };
    }
  });

  /* ------------------------------------------------------------------ *
   * 实例化：把登记表条目变成可求值 / 可发射的曲线对象
   * ------------------------------------------------------------------ */

  var AST = {};
  CURVES.forEach(function (e) {
    if (e.encode) AST[e.id + ':encode'] = parse(e.encode);
    if (e.decode) AST[e.id + ':decode'] = parse(e.decode);
    if (e.oetf) {
      AST[e.id + ':oetf'] = parse(e.oetf.encode);
      AST[e.id + ':ioetf'] = parse(e.oetf.decode);
    }
  });

  function byId(id) {
    for (var i = 0; i < CURVES.length; i++) if (CURVES[i].id === id) return CURVES[i];
    return null;
  }

  function defaultsFor(e, params) {
    var out = {};
    var d = e.defaults || {};
    Object.keys(d).forEach(function (k) { out[k] = d[k]; });
    Object.keys(params || {}).forEach(function (k) { out[k] = params[k]; });
    return out;
  }

  /* 返回 { id, label, kind, abs, arity, source, params, decode(x), encode(x),
             decodeRGB(rgb), encodeRGB(rgb), emitDecode(target, xExpr, precision),
             emitEncode(target, xExpr, precision), luma } */
  function instantiate(id, params) {
    var e = byId(id);
    if (!e) return null;
    var p = defaultsFor(e, params || {});
    var c = e.resolve ? e.resolve(p) : {};
    var full = {};
    Object.keys(p).forEach(function (k) { full[k] = p[k]; });
    Object.keys(c).forEach(function (k) { full[k] = c[k]; });

    var api = {
      id: e.id,
      label: e.label,
      kind: e.kind,
      group: e.group,
      abs: !!e.abs,
      arity: e.arity || 1,
      source: e.source,
      slugs: e.slugs || [],
      params: full,
      entry: e,
      luma: e.luma || null
    };

    if (e.arity === 3) {
      var luma = e.luma || [0.2627, 0.678, 0.0593];
      var oetf = AST[e.id + ':oetf'];
      var ioetf = AST[e.id + ':ioetf'];
      var alpha = full.alpha, beta = full.lb, gamma = full.gamma;
      api.decodeRGB = function (rgb) {
        var x = rgb.map(function (v) { return evaluate(ioetf, { x: v }); });
        var Y = luma[0] * x[0] + luma[1] * x[1] + luma[2] * x[2];
        var k = alpha * Math.pow(Math.max(Y, 1e-6), gamma - 1);
        return x.map(function (v) { return v * k + beta; });
      };
      api.encodeRGB = function (rgb) {
        var Y = luma[0] * rgb[0] + luma[1] * rgb[1] + luma[2] * rgb[2];
        var g = Math.pow(Math.max((Y - beta) / alpha, 1e-6), 1 / gamma - 1) / alpha;
        return rgb.map(function (v) { return evaluate(oetf, { x: (v - beta) * g }); });
      };
      api.decode = function (x) { return api.decodeRGB([x, x, x])[0]; };
      api.encode = function (x) { return api.encodeRGB([x, x, x])[0]; };
      /* 单独的 OETF / 逆 OETF（HLG 的 OOTF 之外的标量部分），供测试与页面复用 */
      api.oetf = function (x) { return evaluate(oetf, { x: x }); };
      api.inverseOetf = function (x) { return evaluate(ioetf, { x: x }); };
      /* 代码发射：向量曲线的三段（OETF 逆 / 公共增益 / OETF）由 codegen 组装 */
      api.emitOetf = function (target, xExpr, precision) {
        return emit(oetf, target, { x: xExpr }, precision);
      };
      api.emitInverseOetf = function (target, xExpr, precision) {
        return emit(ioetf, target, { x: xExpr }, precision);
      };
      return api;
    }

    var dec = AST[e.id + ':decode'];
    var enc = AST[e.id + ':encode'];
    function subsFor(target, xExpr) {
      var s = { x: xExpr };
      var suffix = TARGETS[target].floatSuffix;
      Object.keys(full).forEach(function (k) { s[k] = fmtNumber(full[k], 12, suffix); });
      return s;
    }
    api.decode = function (x) {
      var env = { x: x };
      Object.keys(full).forEach(function (k) { env[k] = full[k]; });
      return evaluate(dec, env);
    };
    api.encode = function (x) {
      var env = { x: x };
      Object.keys(full).forEach(function (k) { env[k] = full[k]; });
      return evaluate(enc, env);
    };
    api.emitDecode = function (target, xExpr, precision) {
      return emit(dec, target, subsFor(target, xExpr), precision);
    };
    api.emitEncode = function (target, xExpr, precision) {
      return emit(enc, target, subsFor(target, xExpr), precision);
    };
    return api;
  }

  /* 列表元数据（页面下拉用），按组归类 */
  var GROUPS = [
    { id: 'camera', label: { zh: '相机 Log', en: 'Camera log' } },
    { id: 'aces', label: { zh: 'ACES', en: 'ACES' } },
    { id: 'working', label: { zh: '工作空间', en: 'Working spaces' } },
    { id: 'broadcast', label: { zh: '广电 OETF', en: 'Broadcast OETF' } },
    { id: 'neutral', label: { zh: '线性', en: 'Linear' } },
    { id: 'display', label: { zh: '显示 EOTF', en: 'Display EOTF' } },
    { id: 'custom', label: { zh: '自定义', en: 'Custom' } }
  ];

  function list() {
    return CURVES.filter(function (e) { return e.id !== 'custom-log'; }).map(function (e) {
      return { id: e.id, label: e.label, kind: e.kind, group: e.group, arity: e.arity || 1, abs: !!e.abs };
    });
  }

  return {
    CURVES: CURVES,
    GROUPS: GROUPS,
    list: list,
    byId: byId,
    instantiate: instantiate,
    formatNumber: fmtNumber,
    parseExpression: parse,
    evaluateExpression: evaluate,
    emitExpression: emit,
    logc3Fallback: LOGC3_FALLBACK
  };
});
