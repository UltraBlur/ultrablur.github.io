/* 变换代码生成内核（纯函数，无 DOM）：
     spec → { ok, code, filename, matrix, isIdentityMatrix, catApplied, warnings, samples }

   管线固定为：输入解码（非线性 → 线性）→ 3×3 色域 + CAT 矩阵 → 输出编码（线性 → 非线性）。
   不做 DRT、tone mapping 或 gamut mapping；限幅只在显式勾选时生成。
   浏览器里挂在 window.TransformCodegen，Node 里可以 require（tests/transform-codegen.test.mjs）。 */
(function (root, factory) {
  var isNode = typeof module === 'object' && module.exports;
  var api = factory(
    isNode ? require('./transfer-analytic.js') : root.TransferAnalytic,
    isNode ? require('./cat.js') : root.CatTransforms
  );
  if (isNode) module.exports = api;
  else root.TransformCodegen = api;
})(typeof self !== 'undefined' ? self : this, function (TransferAnalytic, CatTransforms) {
  'use strict';

  var DEFAULTS = {
    format: 'ctl',
    cat: 'bradford',
    precision: 9,
    clampInput: false,
    clampOutput: false
  };

  var CAT_LABELS = {
    'bradford': { zh: 'Bradford', en: 'Bradford' },
    'cat02': { zh: 'CAT02', en: 'CAT02' },
    'cat16': { zh: 'CAT16', en: 'CAT16' },
    'von-kries': { zh: 'von Kries', en: 'von Kries' },
    'sharp': { zh: 'Sharp', en: 'Sharp' },
    'none': { zh: '不做白点适应', en: 'None' }
  };

  var EXT = { ctl: 'ctl', dctl: 'dctl', fltransform: 'fltransform' };

  /* ---------------- 小矩阵工具（与 cat.js 同口径） ---------------- */
  function flat(m) {
    if (!m) return null;
    if (m.length === 9) return m.slice();
    var out = [];
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) out.push(m[i][j]);
    return out;
  }
  function mul3(A, B) {
    var out = [];
    for (var i = 0; i < 3; i++) {
      for (var j = 0; j < 3; j++) {
        out.push(A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]);
      }
    }
    return out;
  }
  function mulv(A, v) {
    return [
      A[0] * v[0] + A[1] * v[1] + A[2] * v[2],
      A[3] * v[0] + A[4] * v[1] + A[5] * v[2],
      A[6] * v[0] + A[7] * v[1] + A[8] * v[2]
    ];
  }

  /* SMPTE RP 177：原色 xy + 白点 xy → RGB → XYZ（白点 Y = 1）。
     退化原色（行列式为 0 或解非有限）返回 null，由调用方转成 ok:false。 */
  function matrixFromPrimaries(primaries, whiteXY) {
    if (!primaries || primaries.length < 3 || !whiteXY) return null;
    var P = [
      primaries[0][0], primaries[1][0], primaries[2][0],
      primaries[0][1], primaries[1][1], primaries[2][1],
      1 - primaries[0][0] - primaries[0][1],
      1 - primaries[1][0] - primaries[1][1],
      1 - primaries[2][0] - primaries[2][1]
    ];
    if (!(whiteXY[1] > 0)) return null;
    var W = [whiteXY[0] / whiteXY[1], 1, (1 - whiteXY[0] - whiteXY[1]) / whiteXY[1]];
    var det = P[0] * (P[4] * P[8] - P[5] * P[7])
      - P[1] * (P[3] * P[8] - P[5] * P[6])
      + P[2] * (P[3] * P[7] - P[4] * P[6]);
    /* 三点共线时行列式为 0（浮点下可能是 1e-17 量级的残差），必须当成退化处理 */
    if (!isFinite(det) || Math.abs(det) < 1e-10) return null;
    var Pi = CatTransforms.inv3(P);
    if (!Pi) return null;
    var S = mulv(Pi, W);
    if (!S.every(function (v) { return isFinite(v); })) return null;
    return [
      P[0] * S[0], P[1] * S[1], P[2] * S[2],
      P[3] * S[0], P[4] * S[1], P[5] * S[2],
      P[6] * S[0], P[7] * S[1], P[8] * S[2]
    ];
  }

  function catMatrix(cat, srcWhite, dstWhite) {
    if (!cat || cat === 'none') return null;
    if (!srcWhite || !dstWhite) return null;
    return CatTransforms.matrix(cat, srcWhite, dstWhite);
  }

  function sameWhite(a, b) {
    if (!a || !b) return true;
    return Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
  }

  function isBt2020(primaries) {
    if (!primaries) return false;
    var ref = [[0.708, 0.292], [0.170, 0.797], [0.131, 0.046]];
    return ref.every(function (p, i) {
      return Math.abs(p[0] - primaries[i][0]) < 1e-4 && Math.abs(p[1] - primaries[i][1]) < 1e-4;
    });
  }

  function maxDiffFromIdentity(M) {
    var I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    var d = 0;
    for (var i = 0; i < 9; i++) d = Math.max(d, Math.abs(M[i] - I[i]));
    return d;
  }

  /* ---------------- 数字与矩阵写法 ---------------- */
  function num(v, precision, target) {
    var suffix = target === 'dctl' ? 'f' : '';
    return TransferAnalytic.formatNumber(v, precision, suffix);
  }

  function matrixExpr(M, row, vars, precision, target) {
    var parts = [];
    for (var j = 0; j < 3; j++) {
      var m = M[row * 3 + j];
      var term = num(m, precision, target) + ' * ' + vars[j];
      if (j === 0) parts.push(term);
      else parts.push((m < 0 ? '- ' : '+ ') + num(Math.abs(m), precision, target) + ' * ' + vars[j]);
    }
    return parts.join(' ');
  }

  /* ---------------- 曲线对象 ---------------- */
  function tfOf(side) {
    var params = {};
    Object.keys(side.tfParams || {}).forEach(function (k) { params[k] = side.tfParams[k]; });
    if (side.kind === 'display') {
      if (params.lw === undefined && side.lw !== undefined) params.lw = side.lw;
    }
    params.kind = side.kind;
    if (side.logcEI) params.logcEI = side.logcEI;
    return TransferAnalytic.instantiate(side.tf, params);
  }

  /* ---------------- 前向数值管线（测试点自检用） ---------------- */
  function pipeline(spec, tfS, tfD, M, opts) {
    var clampIn = !!opts.clampInput;
    var clampOut = !!opts.clampOutput;
    function run(rgb) {
      var lin;
      if (tfS.arity === 3) {
        lin = tfS.decodeRGB(clampIn ? rgb.map(clamp01) : rgb);
      } else {
        lin = rgb.map(function (v) {
          v = clampIn ? clamp01(v) : v;
          return tfS.decode(v);
        });
      }
      var xyz = mulv(M, lin);
      var out;
      if (tfD.arity === 3) {
        out = tfD.encodeRGB(xyz);
      } else {
        out = xyz.map(function (v) { return tfD.encode(v); });
      }
      return {
        input: rgb,
        linear: lin,
        mixed: xyz,
        output: clampOut ? out.map(clamp01) : out
      };
    }
    return run;
  }
  function clamp01(v) { return Math.min(Math.max(v, 0), 1); }

  /* ---------------- 三目标语言的代码发射 ---------------- */

  /* 输入解码语句：标量曲线用 helper，HLG 用内联向量块。
     返回 { helpers: {decode|encode}, body(lines, inVars, outVars) } 由各格式自己组织。 */
  /* 场景线性就是恒等：不要为它生成 helper，直接原样穿过 */
  function isLinearNoop(tf) {
    return tf && tf.id === 'linear' && tf.params && tf.params.k === 1;
  }

  /* 目标语言无关的 max / pow 组合（DCTL 必须走 _fmaxf / _powf） */
  function powExpr(target, base, exp) {
    if (target === 'dctl') return '_powf(' + base + ', ' + exp + ')';
    return 'pow(' + base + ', ' + exp + ')';
  }
  function maxExpr(target, a, b) {
    if (target === 'dctl') return '_fmaxf(' + a + ', ' + b + ')';
    return 'max(' + a + ', ' + b + ')';
  }

  function decodePlan(tf, precision, target, inVars, outVars, indent, helperName) {
    var pad = indent || '    ';
    var helper = helperName || 'decode_src';
    if (isLinearNoop(tf)) {
      return {
        useHelper: false,
        lines: outVars.map(function (o, i) { return pad + 'float ' + o + ' = ' + inVars[i] + ';'; })
      };
    }
    if (tf.arity !== 3) {
      return {
        useHelper: true,
        lines: outVars.map(function (o, i) {
          return pad + 'float ' + o + ' = ' + helper + '(' + inVars[i] + ');';
        })
      };
    }
    var luma = tf.entry.luma || [0.2627, 0.678, 0.0593];
    var p = tf.params;
    var beta = p.beta !== undefined ? p.beta : (p.lb || 0);
    var pre = 'sg' + (target === 'dctl' ? '' : '');
    var lines = [];
    inVars.forEach(function (v, i) {
      lines.push(pad + 'float ' + pre + i + ' = ' + tf.emitInverseOetf(target, v, precision) + ';');
    });
    lines.push(pad + 'float sY = ' + num(luma[0], precision, target) + ' * ' + pre + '0 + '
      + num(luma[1], precision, target) + ' * ' + pre + '1 + '
      + num(luma[2], precision, target) + ' * ' + pre + '2;');
    lines.push(pad + 'float sK = ' + num(p.alpha, precision, target)
      + ' * ' + powExpr(target, maxExpr(target, 'sY', target === 'dctl' ? '0.000001f' : '0.000001'),
        num(p.gamma - 1, precision, target)) + ';');
    outVars.forEach(function (o, i) {
      lines.push(pad + 'float ' + o + ' = ' + pre + i + ' * sK + ' + num(beta, precision, target) + ';');
    });
    return { useHelper: false, lines: lines };
  }

  function encodePlan(tf, precision, target, inVars, outVars, indent, helperName) {
    var pad = indent || '        ';
    var helper = helperName || 'encode_dst';
    if (isLinearNoop(tf)) {
      return {
        useHelper: false,
        lines: outVars.map(function (o, i) { return pad + 'float ' + o + ' = ' + inVars[i] + ';'; })
      };
    }
    if (tf.arity !== 3) {
      return {
        useHelper: true,
        lines: outVars.map(function (o, i) {
          return pad + 'float ' + o + ' = ' + helper + '(' + inVars[i] + ');';
        })
      };
    }
    var luma = tf.entry.luma || [0.2627, 0.678, 0.0593];
    var p = tf.params;
    var beta = p.beta !== undefined ? p.beta : (p.lb || 0);
    var lines = [];
    lines.push(pad + 'float dY = ' + num(luma[0], precision, target) + ' * ' + inVars[0] + ' + '
      + num(luma[1], precision, target) + ' * ' + inVars[1] + ' + '
      + num(luma[2], precision, target) + ' * ' + inVars[2] + ';');
    lines.push(pad + 'float dK = ' + powExpr(target,
      maxExpr(target, '(dY - ' + num(beta, precision, target) + ') / ' + num(p.alpha, precision, target),
        target === 'dctl' ? '0.000001f' : '0.000001'),
      num(1 / p.gamma - 1, precision, target)) + ' / ' + num(p.alpha, precision, target) + ';');
    outVars.forEach(function (o, i) {
      lines.push(pad + 'float ' + o + ' = ' + tf.emitOetf(target, '(' + inVars[i] + ' - '
        + num(beta, precision, target) + ') * dK', precision) + ';');
    });
    return { useHelper: false, lines: lines };
  }

  /* 通用头注释：三种格式共用 */
  function header(spec, info, matrix, note) {
    var L = [];
    L.push('Transform Code Generator — ultrablur.github.io/tools/transform-gen/');
    L.push('Source      : ' + spec.src.name + ' (' + (spec.src.whiteName || 'custom white') + ')');
    L.push('Transfer    : ' + labelOf(info.tfS) + ' (input decode, non-linear -> linear)');
    L.push('Destination : ' + spec.dst.name + ' (' + (spec.dst.whiteName || 'custom white') + ')');
    L.push('Transfer    : ' + labelOf(info.tfD) + ' (output encode, linear -> non-linear)');
    L.push('CAT         : ' + (info.catApplied
      ? (CAT_LABELS[spec.cat] ? CAT_LABELS[spec.cat].en : spec.cat) + ' (' + xy(info.srcWhite) + ' -> ' + xy(info.dstWhite) + ')'
      : 'none (white points match or adaptation disabled)'));
    L.push('Matrix      : ' + (note.identity
      ? 'identity, the 3x3 multiply is omitted'
      : '3x3 row-major, applied to linear RGB'));
    L.push('Reference   : scene-referred linear uses 0.18 = 18% grey; display-referred linear is cd/m2');
    L.push('              (PQ is absolute, 10000 cd/m2; other EOTFs use the reference white given below).');
    if (info.lwNote) L.push('White level : ' + info.lwNote);
    if (note.clampInput) L.push('Clamp       : input clamped to [0, 1] before decoding');
    if (note.clampOutput) L.push('Clamp       : output clamped to [0, 1]');
    return L;
  }

  function labelOf(tf) {
    return tf && tf.label ? (tf.label.en || tf.label.zh) : 'unknown';
  }
  function xy(w) {
    return w ? w[0].toFixed(4) + ', ' + w[1].toFixed(4) : 'n/a';
  }

  function commentBlock(lines, open, close) {
    return open + ' ' + lines.join('\n' + close + ' ') + ' ' + close;
  }

  /* ---- CTL ---- */
  function emitCTL(spec, info, opts) {
    var p = opts.precision;
    var L = [];
    L.push('/*');
    header(spec, info, info.matrix, opts).forEach(function (line) { L.push('   ' + line); });
    L.push('*/');
    L.push('');
    if (info.decPlan.useHelper) {
      L.push('float decode_src(float x)');
      L.push('{');
      L.push('    return ' + info.tfS.emitDecode('ctl', 'x', p) + ';');
      L.push('}');
      L.push('');
    }
    if (info.encPlan.useHelper) {
      L.push('float encode_dst(float x)');
      L.push('{');
      L.push('    return ' + info.tfD.emitEncode('ctl', 'x', p) + ';');
      L.push('}');
      L.push('');
    }
    L.push('void main(');
    L.push('    input varying float rIn,');
    L.push('    input varying float gIn,');
    L.push('    input varying float bIn,');
    L.push('    input varying float aIn,');
    L.push('    output varying float rOut,');
    L.push('    output varying float gOut,');
    L.push('    output varying float bOut,');
    L.push('    output varying float aOut');
    L.push(')');
    L.push('{');
    var inVars = ['rIn', 'gIn', 'bIn'];
    if (opts.clampInput) {
      inVars = ['rInC', 'gInC', 'bInC'];
      ['rIn', 'gIn', 'bIn'].forEach(function (v, i) {
        L.push('    float ' + inVars[i] + ' = min(max(' + v + ', 0.0), 1.0);');
      });
    }
    var dec = decodePlan(info.tfS, p, 'ctl', inVars, ['r', 'g', 'b'], '    ');
    dec.lines.forEach(function (l) { L.push(l); });
    L.push('');
    var lin = ['r', 'g', 'b'];
    if (!opts.identity) {
      L.push('    /* 3x3 colour space + CAT matrix (row-major) */');
      ['ro', 'go', 'bo'].forEach(function (v, i) {
        L.push('    float ' + v + ' = ' + matrixExpr(opts.matrix, i, lin, p, 'ctl') + ';');
      });
    } else {
      L.push('    /* identity matrix, the 3x3 multiply is omitted */');
      L.push('    float ro = r;');
      L.push('    float go = g;');
      L.push('    float bo = b;');
    }
    L.push('');
    var outVars = ['rOut', 'gOut', 'bOut'];
    var enc = encodePlan(info.tfD, p, 'ctl', ['ro', 'go', 'bo'], ['er', 'eg', 'eb'], '    ');
    enc.lines.forEach(function (l) { L.push(l); });
    outVars.forEach(function (v, i) {
      L.push('    ' + v + ' = ' + (opts.clampOutput ? 'min(max(' + ['er', 'eg', 'eb'][i] + ', 0.0), 1.0)' : ['er', 'eg', 'eb'][i]) + ';');
    });
    L.push('    aOut = aIn;');
    L.push('}');
    L.push('');
    return L.join('\n');
  }

  /* ---- DCTL ---- */
  function emitDCTL(spec, info, opts) {
    var p = opts.precision;
    var f = function (v) { return num(v, p, 'dctl'); };
    var L = [];
    L.push('/*');
    header(spec, info, info.matrix, opts).forEach(function (line) { L.push('   ' + line); });
    L.push('*/');
    L.push('');
    if (info.decPlan.useHelper) {
      L.push('__DEVICE__ float decode_src(float x)');
      L.push('{');
      L.push('    return ' + info.tfS.emitDecode('dctl', 'x', p) + ';');
      L.push('}');
      L.push('');
    }
    if (info.encPlan.useHelper) {
      L.push('__DEVICE__ float encode_dst(float x)');
      L.push('{');
      L.push('    return ' + info.tfD.emitEncode('dctl', 'x', p) + ';');
      L.push('}');
      L.push('');
    }
    L.push('__DEVICE__ float3 transform(int p_Width, int p_Height, int p_X, int p_Y, float p_R, float p_G, float p_B)');
    L.push('{');
    var inVars = ['p_R', 'p_G', 'p_B'];
    if (opts.clampInput) {
      inVars = ['rIn', 'gIn', 'bIn'];
      ['p_R', 'p_G', 'p_B'].forEach(function (v, i) {
        L.push('    float ' + inVars[i] + ' = _fminf(_fmaxf(' + v + ', 0.0f), 1.0f);');
      });
    }
    var dec = decodePlan(info.tfS, p, 'dctl', inVars, ['r', 'g', 'b'], '    ');
    dec.lines.forEach(function (l) { L.push(l); });
    L.push('');
    var lin = ['r', 'g', 'b'];
    if (!opts.identity) {
      L.push('    // 3x3 colour space + CAT matrix (row-major)');
      ['ro', 'go', 'bo'].forEach(function (v, i) {
        L.push('    float ' + v + ' = ' + matrixExpr(opts.matrix, i, lin, p, 'dctl') + ';');
      });
    } else {
      L.push('    // identity matrix, the 3x3 multiply is omitted');
      L.push('    float ro = r;');
      L.push('    float go = g;');
      L.push('    float bo = b;');
    }
    L.push('');
    var enc = encodePlan(info.tfD, p, 'dctl', ['ro', 'go', 'bo'], ['er', 'eg', 'eb'], '    ');
    enc.lines.forEach(function (l) { L.push(l); });
    var outs = ['er', 'eg', 'eb'].map(function (v) {
      return opts.clampOutput ? '_fminf(_fmaxf(' + v + ', 0.0f), 1.0f)' : v;
    });
    L.push('    return make_float3(' + outs.join(', ') + ');');
    L.push('}');
    L.push('');
    return L.join('\n');
  }

  /* ---- FilmLight .fltransform ---- */
  function emitFLT(spec, info, opts, reverseBody) {
    var p = opts.precision;
    var L = [];
    L.push('Name = "' + flQuote(spec.src.name + ' to ' + spec.dst.name) + '";');
    L.push('Type = "function";');
    L.push('InSpace = "' + flQuote(info.inSpace) + '";');
    L.push('OutSpace = "' + flQuote(info.outSpace) + '";');
    L.push('');
    L.push('/*');
    header(spec, info, info.matrix, opts).forEach(function (line) { L.push('   ' + line); });
    if (info.fltNoteEn || info.fltNote) L.push('   ' + (info.fltNoteEn || info.fltNote));
    L.push('*/');
    L.push('');
    L.push('Forward = R"GLSL(');
    var fwdHelpers = fltForwardHelpers(info, p);
    if (fwdHelpers.length) {
      fwdHelpers.forEach(function (h) { L.push(h); });
      L.push('');
    }
    L.push('vec4 fn(vec4 val)');
    L.push('{');
    var inVars = ['val.r', 'val.g', 'val.b'];
    if (opts.clampInput) {
      inVars = ['rIn', 'gIn', 'bIn'];
      ['val.r', 'val.g', 'val.b'].forEach(function (v, i) {
        L.push('    float ' + inVars[i] + ' = clamp(' + v + ', 0.0, 1.0);');
      });
    }
    var dec = decodePlan(info.tfS, p, 'glsl', inVars, ['r', 'g', 'b'], '    ');
    dec.lines.forEach(function (l) { L.push(l); });
    L.push('');
    var lin = ['r', 'g', 'b'];
    if (!opts.identity) {
      L.push('    // 3x3 colour space + CAT matrix (row-major)');
      ['ro', 'go', 'bo'].forEach(function (v, i) {
        L.push('    float ' + v + ' = ' + matrixExpr(opts.matrix, i, lin, p, 'glsl') + ';');
      });
    } else {
      L.push('    // identity matrix, the 3x3 multiply is omitted');
      L.push('    float ro = r;');
      L.push('    float go = g;');
      L.push('    float bo = b;');
    }
    L.push('');
    var enc = encodePlan(info.tfD, p, 'glsl', ['ro', 'go', 'bo'], ['er', 'eg', 'eb'], '    ');
    enc.lines.forEach(function (l) { L.push(l); });
    ['er', 'eg', 'eb'].forEach(function (v, i) {
      L.push('    float ' + ['rOut', 'gOut', 'bOut'][i] + ' = ' + v + ';');
    });
    if (opts.clampOutput) {
      ['rOut', 'gOut', 'bOut'].forEach(function (v) {
        L.push('    ' + v + ' = clamp(' + v + ', 0.0, 1.0);');
      });
    }
    L.push('    return vec4(rOut, gOut, bOut, val.a);');
    L.push('}');
    L.push(')GLSL";');
    L.push('');
    if (reverseBody) {
      L.push('Inverse = R"GLSL(');
      var invHelpers = fltInverseHelpers(info, p);
      if (invHelpers.length) {
        invHelpers.forEach(function (h) { L.push(h); });
        L.push('');
      }
      L.push('vec4 inv(vec4 val)');
      L.push('{');
      L.push(reverseBody);
      L.push('}');
      L.push(')GLSL";');
      L.push('');
    }
    return L.join('\n');
  }

  function flQuote(s) {
    return String(s).replace(/"/g, '\\"');
  }

  /* GLSL 反变换：输出编码处解码 → 逆矩阵 → 输入编码 */
  function emitFLTReverse(spec, info, opts) {
    var p = opts.precision;
    var L = [];
    var inVars = ['val.r', 'val.g', 'val.b'];
    var dec = decodePlan(info.tfD, p, 'glsl', inVars, ['r', 'g', 'b'], '    ', 'decode_dst');
    dec.lines.forEach(function (l) { L.push(l); });
    L.push('');
    var lin = ['r', 'g', 'b'];
    if (!opts.identity) {
      ['ro', 'go', 'bo'].forEach(function (v, i) {
        L.push('    float ' + v + ' = ' + matrixExpr(opts.inverse, i, lin, p, 'glsl') + ';');
      });
    } else {
      L.push('    float ro = r;');
      L.push('    float go = g;');
      L.push('    float bo = b;');
    }
    L.push('');
    var enc = encodePlan(info.tfS, p, 'glsl', ['ro', 'go', 'bo'], ['er', 'eg', 'eb'], '    ', 'encode_src');
    enc.lines.forEach(function (l) { L.push(l); });
    ['er', 'eg', 'eb'].forEach(function (v, i) {
      L.push('    float ' + ['rOut', 'gOut', 'bOut'][i] + ' = ' + v + ';');
    });
    L.push('    return vec4(rOut, gOut, bOut, val.a);');
    return L.join('\n');
  }

  /* GLSL 的 helper：放在对应 GLSL 块内 fn / inv 之前；正向用 decode_src / encode_dst，反向用 decode_dst / encode_src */
  function fltForwardHelpers(info, p) {
    var L = [];
    if (info.decPlan.useHelper) {
      L.push('float decode_src(float x) { return ' + info.tfS.emitDecode('glsl', 'x', p) + '; }');
    }
    if (info.encPlan.useHelper) {
      L.push('float encode_dst(float x) { return ' + info.tfD.emitEncode('glsl', 'x', p) + '; }');
    }
    return L;
  }

  function fltInverseHelpers(info, p) {
    var L = [];
    if (info.tfD.arity !== 3 && !isLinearNoop(info.tfD)) {
      L.push('float decode_dst(float x) { return ' + info.tfD.emitDecode('glsl', 'x', p) + '; }');
    }
    if (info.tfS.arity !== 3 && !isLinearNoop(info.tfS)) {
      L.push('float encode_src(float x) { return ' + info.tfS.emitEncode('glsl', 'x', p) + '; }');
    }
    return L;
  }

  /* ---------------- 文件名 ---------------- */
  function shortName(side) {
    if (side.fileName) return side.fileName;
    var base = side.sourceSpace || side.name || side.slug || 'space';
    base = String(base).replace(/\.fls(pace|1|2)$/i, '');
    var short = base.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (short) return short;
    return side.mode === 'custom' ? 'Custom' : 'space';
  }

  function filename(spec) {
    return shortName(spec.src) + '_to_' + shortName(spec.dst) + '.' + EXT[spec.format];
  }

  /* ---------------- 主入口 ---------------- */
  function generate(input) {
    var spec = normalize(input);
    var warnings = [];
    var opts = spec.options || {};
    var precision = typeof opts.precision === 'number' ? opts.precision : DEFAULTS.precision;
    var clampInput = !!opts.clampInput;
    var clampOutput = !!opts.clampOutput;

    if (['ctl', 'dctl', 'fltransform'].indexOf(spec.format) < 0) {
      return { ok: false, error: 'unknown_format', warnings: warnings };
    }

    /* 1. 两端线性矩阵 */
    var MS = flat(spec.src.matrix);
    if (!MS) MS = matrixFromPrimaries(spec.src.primaries, spec.src.white);
    var MD = flat(spec.dst.matrix);
    if (!MD) MD = matrixFromPrimaries(spec.dst.primaries, spec.dst.white);
    if (!MS || !MD) {
      warnings.push({ code: 'degenerate_primaries', zh: '原色组合退化，无法推出 RGB → XYZ 矩阵', en: 'Degenerate primaries: the RGB to XYZ matrix cannot be derived' });
      return { ok: false, error: 'degenerate_primaries', warnings: warnings };
    }
    var MDinv = CatTransforms.inv3(MD);
    if (!MDinv) {
      warnings.push({ code: 'degenerate_primaries', zh: '目标空间矩阵不可逆', en: 'The destination matrix is not invertible' });
      return { ok: false, error: 'degenerate_primaries', warnings: warnings };
    }

    /* 2. 白点适应 */
    var A = null;
    var catApplied = false;
    if (!sameWhite(spec.src.white, spec.dst.white) && spec.cat !== 'none') {
      A = catMatrix(spec.cat, spec.src.white, spec.dst.white);
      catApplied = !!A;
    }
    var M = mul3(MDinv, mul3(A || [1, 0, 0, 0, 1, 0, 0, 0, 1], MS));

    /* 3. 按精度取整，使页面矩阵表与生成代码完全一致 */
    var q = Math.pow(10, precision);
    M = M.map(function (v) { return Math.round(v * q) / q; });
    var identity = maxDiffFromIdentity(M) < 1e-7;

    /* 4. 曲线实例 */
    var tfS = tfOf(spec.src);
    var tfD = tfOf(spec.dst);
    if (!tfS || !tfD) {
      return { ok: false, error: 'unknown_transfer', warnings: warnings };
    }

    /* 5. 告警 */
    if (tfS.kind !== tfD.kind && tfS.kind !== 'neutral' && tfD.kind !== 'neutral') {
      warnings.push({
        code: 'mixed-reference',
        zh: '输入是场景参考、输出是显示参考（或反之）：本工具只做色域与白点换算，不含渲染变换，生成代码里线性值原样穿过矩阵。',
        en: 'Scene-referred on one side and display-referred on the other: this tool only performs colour space and white point conversion. No rendering transform is applied; the linear values pass through the matrix unchanged.'
      });
    }
    if (tfS.id === 'hlg' && !isBt2020(spec.src.primaries)) {
      warnings.push({ code: 'hlg-primaries', zh: 'HLG 按 BT.2020 亮度系数计算 OOTF，当前输入原色不是 BT.2020', en: 'HLG uses the BT.2020 luminance coefficients for its OOTF; the input primaries are not BT.2020' });
    }
    if (tfD.id === 'hlg' && !isBt2020(spec.dst.primaries)) {
      warnings.push({ code: 'hlg-primaries', zh: 'HLG 按 BT.2020 亮度系数计算 OOTF，当前输出原色不是 BT.2020', en: 'HLG uses the BT.2020 luminance coefficients for its OOTF; the output primaries are not BT.2020' });
    }
    if (clampOutput) {
      warnings.push({ code: 'clamp-output', zh: '输出限幅到 [0, 1]，超出部分的信息会被丢掉', en: 'Output is clamped to [0, 1]; values outside that range are lost' });
    }

    var fltNoteObj = fltNote(spec);
    var info = {
      tfS: tfS,
      tfD: tfD,
      srcWhite: spec.src.white,
      dstWhite: spec.dst.white,
      catApplied: catApplied,
      matrix: M,
      inverse: CatTransforms.inv3(M) || [1, 0, 0, 0, 1, 0, 0, 0, 1],
      lwNote: whiteLevelNote(spec, tfS, tfD),
      inSpace: filmLightSpace(spec.src),
      outSpace: filmLightSpace(spec.dst),
      fltNote: fltNoteObj ? fltNoteObj.zh : '',
      fltNoteEn: fltNoteObj ? fltNoteObj.en : ''
    };
    info.decPlan = { useHelper: tfS.arity !== 3 && !isLinearNoop(tfS) };
    info.encPlan = { useHelper: tfD.arity !== 3 && !isLinearNoop(tfD) };

    /* 6. 发射 */
    var code;
    var optsForEmit = {
      precision: precision,
      clampInput: clampInput,
      clampOutput: clampOutput,
      identity: identity,
      matrix: M,
      inverse: info.inverse
    };
    if (spec.format === 'ctl') code = emitCTL(spec, info, optsForEmit);
    else if (spec.format === 'dctl') code = emitDCTL(spec, info, optsForEmit);
    else {
      var reverseBody = emitFLTReverse(spec, info, optsForEmit);
      var flt = emitFLT(spec, info, optsForEmit, reverseBody);
      if (info.fltNote) {
        warnings.push({ code: 'fltransform-space', zh: info.fltNote, en: info.fltNoteEn || info.fltNote });
      }
      code = flt;
    }

    /* 7. 测试点 */
    var run = pipeline(spec, tfS, tfD, M, { clampInput: clampInput, clampOutput: clampOutput });
    /* 18% 灰：场景参考取 0.18；显示参考取参考白 lw 的 18%；PQ 是绝对亮度，
       与站内采样曲线同一口径（全量程 10000 cd/m² 的 18%）。 */
    var sceneScale = tfS.kind === 'display' ? (tfS.abs ? 10000 : (tfS.params.lw || 100)) : 1;
    var greyLinear = 0.18 * sceneScale;
    var greyCode = tfS.arity === 3 ? tfS.encodeRGB([greyLinear, greyLinear, greyLinear])
      : [tfS.encode(greyLinear), tfS.encode(greyLinear), tfS.encode(greyLinear)];
    var samples = [
      { id: 'black', input: [0, 0, 0] },
      { id: 'grey18', input: greyCode },
      { id: 'white', input: [1, 1, 1] }
    ].map(function (s) {
      var r = run(s.input);
      return { id: s.id, input: s.input, output: r.output, outputLinear: r.linear };
    });

    return {
      ok: true,
      code: code,
      filename: filename(spec),
      matrix: M,
      isIdentityMatrix: identity,
      catApplied: catApplied,
      warnings: warnings,
      samples: samples,
      tfS: { id: tfS.id, label: tfS.label, kind: tfS.kind },
      tfD: { id: tfD.id, label: tfD.label, kind: tfD.kind }
    };
  }

  function whiteLevelNote(spec, tfS, tfD) {
    var parts = [];
    [[spec.src, tfS], [spec.dst, tfD]].forEach(function (pair) {
      var side = pair[0], tf = pair[1];
      if (tf.kind !== 'display') return;
      if (tf.abs) parts.push(tf.label.en + ' (absolute, 10000 cd/m2)');
      else parts.push(tf.label.en + ' (' + (tf.params.lw || 100) + ' cd/m2)');
    });
    return parts.join('; ');
  }

  function filmLightSpace(side) {
    if (side.sourceSpace) return String(side.sourceSpace).replace(/\.flspace$/i, '');
    return side.name || side.slug || 'Custom';
  }

  function fltNote(spec) {
    var missing = [];
    if (!spec.src.sourceSpace) missing.push('source');
    if (!spec.dst.sourceSpace) missing.push('destination');
    if (!missing.length) return null;
    return {
      zh: 'InSpace / OutSpace 没有站内 .flspace 对应（' + missing.join(' / ')
        + ' 端是自定义或未登记空间），需在 Baselight 里换成实际可用的 .flspace 名称；'
        + 'GLSL 变换本身是完整的，可直接作为 function 类型使用。',
      en: 'InSpace / OutSpace has no matching .flspace on this site (' + missing.join(' / ')
        + ' side is a custom or unregistered colour space); replace it with an available .flspace name in Baselight. '
        + 'The GLSL transform itself is complete and ready to use as Type = "function".'
    };
  }

  /* ---------------- 规整输入 ---------------- */
  function normalize(input) {
    var src = input.src || {};
    var dst = input.dst || {};
    var out = {
      format: input.format || DEFAULTS.format,
      cat: input.cat || DEFAULTS.cat,
      options: input.options || {},
      src: normSide(src),
      dst: normSide(dst)
    };
    return out;
  }

  function normSide(s) {
    var side = {
      mode: s.mode || 'preset',
      slug: s.slug || '',
      name: s.name || s.slug || 'Unnamed',
      kind: s.kind === 'display' ? 'display' : 'scene',
      primaries: s.primaries || null,
      white: s.white || null,
      whiteName: s.whiteName || '',
      matrix: s.matrix || null,
      tf: s.tf || 'linear',
      tfParams: s.tfParams || {},
      sourceSpace: s.sourceSpace || '',
      fileName: s.fileName || ''
    };
    return side;
  }

  return {
    DEFAULTS: DEFAULTS,
    CAT_LABELS: CAT_LABELS,
    generate: generate,
    matrixFromPrimaries: matrixFromPrimaries,
    catMatrix: catMatrix,
    sameWhite: sameWhite,
    isBt2020: isBt2020,
    mul3: mul3,
    mulv: mulv,
    maxDiffFromIdentity: maxDiffFromIdentity,
    shortName: shortName,
    filename: filename
  };
});
