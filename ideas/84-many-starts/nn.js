/*
 * nn.js — a small multilayer network trained by full-batch gradient descent, written from
 * scratch, pure and DOM-free. It runs as a classic browser script (window.NN) and as a CommonJS
 * module for the node:test suite, and it is deterministic: the same seed and settings give the
 * same bits in Node and in a browser.
 *
 * How that is arranged. Everything the model does is built from + - * / and sqrt, which the
 * language defines to the last bit, plus Math.floor / Math.round / Math.imul / shifts, which are
 * exact too. Math.exp, Math.tanh, Math.sin and Math.cos are NOT specified to the last bit, so
 * this file has its own (exp, tanh, sigmoid, sin, cos below), each checked against the built-in
 * ones in the tests. Random numbers come from a seeded generator (sfc32) and the "normal"
 * deviates are sums of twelve uniforms. Math.random is never called.
 *
 * THE MODEL. A network of `depth` hidden layers, each `width` wide, from `inDim` inputs
 * to ONE output that is linear (no squashing). Targets are -1 (class A) and +1 (class B). The
 * loss is half the mean squared error,
 *
 *     L(w) = 1/(2N) * sum_i ( f(x_i; w) - y_i )^2,
 *
 * and training is plain full-batch gradient descent, w <- w - lr * grad L(w), with the gradient
 * from backpropagation. No momentum, no minibatches, no regularisation, no normalisation. These
 * choices are what make the exact statements in the tests possible (see nn.test.mjs).
 *
 * Parameters live in one flat Float64Array `p`; layer l has a weight matrix W (out x in,
 * row-major, so row j holds the weights INTO neuron j) followed by a bias vector b (out).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.NN = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  // ------------------------------------------------------------------ exact-arithmetic maths
  var LN2_HI = 6.93147180369123816490e-01;
  var LN2_LO = 1.90821492927058770002e-10;
  var LOG2E = 1.44269504088896338700;
  var PI = 3.141592653589793;
  var TWO_PI = 6.283185307179586;
  var HALF_PI_HI = 1.5707963267948966;
  var HALF_PI_LO = 6.123233995736766e-17;

  var INV_FACT = [1];
  (function () { for (var n = 1; n < 40; n++) INV_FACT[n] = INV_FACT[n - 1] / n; })();
  var P2 = {}; // exact powers of two, built by repeated doubling
  (function () {
    var v = 1, k;
    for (k = 0; k <= 1023; k++) { P2[k] = v; v = v * 2; }
    v = 1;
    for (k = 0; k >= -1022; k--) { P2[k] = v; v = v / 2; }
  })();

  // e^x from basic operations. Relative error below 1e-15 for |x| <= 700.
  function exp(x) {
    if (x !== x) return x;
    if (x > 700) return Infinity;
    if (x < -700) return 0;
    var k = Math.floor(x * LOG2E + 0.5);
    var r = (x - k * LN2_HI) - k * LN2_LO; // |r| <= 0.35
    var s = INV_FACT[14];
    for (var n = 13; n >= 0; n--) s = s * r + INV_FACT[n];
    return s * P2[k];
  }
  function tanh(x) {
    if (x > 20) return 1;
    if (x < -20) return -1;
    if (x === 0) return x;
    var ax = x < 0 ? -x : x;
    var t;
    if (ax < 0.125) { // series, to avoid cancellation in 1 - 2/(e^2x+1)
      var x2 = x * x;
      t = x * (1 + x2 * (-1 / 3 + x2 * (2 / 15 + x2 * (-17 / 315 + x2 * (62 / 2835 + x2 * (-1382 / 155925 + x2 * (21844 / 6081075 + x2 * (-929569 / 638512875))))))));
      return t;
    }
    var e = exp(2 * ax);
    t = 1 - 2 / (e + 1);
    return x < 0 ? -t : t;
  }
  function sigmoid(x) {
    if (x >= 0) { if (x > 40) return 1; return 1 / (1 + exp(-x)); }
    if (x < -40) return 0;
    var e = exp(x);
    return e / (1 + e);
  }
  function sincos(x, wantCos) {
    var n = Math.round(x / HALF_PI_HI);
    var r = (x - n * HALF_PI_HI) - n * HALF_PI_LO; // |r| <= pi/4
    var q = ((n % 4) + 4) % 4;
    var r2 = r * r, s, c, k;
    // Horner for sin: r - r^3/3! + r^5/5! ...  built as r * (1 - r2/3! + r2^2/5! - ...)
    var ps = 0; for (k = 17; k >= 1; k -= 2) ps = (((k - 1) / 2) % 2 === 0 ? INV_FACT[k] : -INV_FACT[k]) + r2 * ps;
    s = r * ps;
    var pc = 0; for (k = 16; k >= 0; k -= 2) pc = ((k / 2) % 2 === 0 ? INV_FACT[k] : -INV_FACT[k]) + r2 * pc;
    c = pc;
    var sn, cs;
    if (q === 0) { sn = s; cs = c; } else if (q === 1) { sn = c; cs = -s; } else if (q === 2) { sn = -s; cs = -c; } else { sn = -c; cs = s; }
    return wantCos ? cs : sn;
  }
  function sin(x) { return sincos(x, false); }
  function cos(x) { return sincos(x, true); }

  // ------------------------------------------------------------------ seeded randomness
  // sfc32 (Chris Doty-Humphrey), seeded through a mixing function; 32-bit integer ops only.
  function rng(seed) {
    var a = 0x9E3779B9 | 0, b = 0x243F6A88 | 0, c = 0xB7E15162 | 0, d = (seed | 0) ^ 0x5851F42D;
    function next32() {
      var t = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      c = (c + t) | 0;
      return t >>> 0;
    }
    for (var i = 0; i < 20; i++) next32();
    return {
      u: function () { return next32() / 4294967296; },
      // sum of twelve uniforms minus six: mean 0, variance exactly 1, tails cut at +-6
      g: function () { var s = 0; for (var i = 0; i < 12; i++) s += next32() / 4294967296; return s - 6; },
      int: function (n) { return Math.floor((next32() / 4294967296) * n); }
    };
  }

  // ------------------------------------------------------------------ data sets
  // Plane coordinates run roughly from -1 to +1 in both directions. Class A has label -1, class B +1.
  var DATASETS = ['circles', 'moons', 'spiral', 'xor', 'iris'];
  var DEFAULT_NOISE = { circles: 0.07, moons: 0.09, spiral: 0.03, xor: 0.13, iris: 0 };
  function getIris() { return root.IRIS_DATA || (typeof require === 'function' ? require('./iris.js') : null); }

  // n points (n/2 per class, in pairs so the classes stay balanced), from a data seed.
  function makeData(name, n, seed, noise) {
    var r = rng(seed * 7919 + 17), X = new Float64Array(2 * n), y = new Float64Array(n);
    if (noise === undefined || noise === null) noise = DEFAULT_NOISE[name] === undefined ? 0 : DEFAULT_NOISE[name];
    var i, t, a, k, c;
    if (name === 'iris') return irisData2d();
    for (i = 0; i < n; i++) {
      c = i % 2; // 0 = A, 1 = B
      y[i] = c === 0 ? -1 : 1;
      var px = 0, py = 0;
      if (name === 'circles') {
        a = TWO_PI * r.u();
        var rad = c === 0 ? 0.42 : 0.92;
        px = rad * cos(a); py = rad * sin(a);
      } else if (name === 'moons') {
        t = PI * r.u();
        if (c === 0) { px = cos(t) - 0.5; py = sin(t) - 0.25; } else { px = 0.5 - cos(t); py = 0.25 - sin(t); }
        px *= 0.66; py *= 0.78;
      } else if (name === 'spiral') {
        t = 0.12 + 0.88 * r.u();
        a = TWO_PI * 1.15 * t + (c === 0 ? 0 : PI);
        px = 0.95 * t * cos(a); py = 0.95 * t * sin(a);
      } else if (name === 'xor') {
        var sx = r.u() < 0.5 ? -1 : 1;
        var sy = c === 0 ? sx : -sx; // class A: same sign (-1,-1 or +1,+1); class B: opposite signs
        px = 0.55 * sx; py = 0.55 * sy;
      } else throw new Error('unknown dataset ' + name);
      X[2 * i] = px + noise * r.g();
      X[2 * i + 1] = py + noise * r.g();
    }
    return { X: X, y: y, n: n, inDim: 2 };
  }

  // Iris, versicolor (A) against virginica (B). 2-d: petal length and petal width mapped to the plane.
  function irisData2d() {
    var d = getIris(), n = d.rows.length, X = new Float64Array(2 * n), y = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      X[2 * i] = (d.rows[i][2] - 4.9) / 2.2;      // petal length 3.0..6.9 -> about -0.9..+0.9
      X[2 * i + 1] = (d.rows[i][3] - 1.6) / 0.9;  // petal width 1.0..2.5 -> about -0.7..+1.0
      y[i] = d.rows[i][4] === 0 ? -1 : 1;
    }
    return { X: X, y: y, n: n, inDim: 2 };
  }
  // The same flowers with all four measurements, each standardised to mean 0, sd 1 over the 100 flowers.
  function irisData4d() {
    var d = getIris(), n = d.rows.length, X = new Float64Array(4 * n), y = new Float64Array(n), k, i;
    for (k = 0; k < 4; k++) {
      var m = 0, s = 0;
      for (i = 0; i < n; i++) m += d.rows[i][k];
      m /= n;
      for (i = 0; i < n; i++) s += (d.rows[i][k] - m) * (d.rows[i][k] - m);
      s = Math.sqrt(s / n);
      for (i = 0; i < n; i++) X[4 * i + k] = (d.rows[i][k] - m) / s;
    }
    for (i = 0; i < n; i++) y[i] = d.rows[i][4] === 0 ? -1 : 1;
    return { X: X, y: y, n: n, inDim: 4 };
  }

  // ------------------------------------------------------------------ the network
  var ACTS = ['tanh', 'relu', 'sigmoid'];

  function create(cfg) {
    var inDim = cfg.inDim || 2, width = cfg.width, depth = cfg.depth, act = cfg.act || 'tanh';
    var sizes = [inDim], l;
    for (l = 0; l < depth; l++) sizes.push(width);
    sizes.push(1);
    var layers = [], off = 0;
    for (l = 0; l < sizes.length - 1; l++) {
      var fi = sizes[l], fo = sizes[l + 1];
      layers.push({ fin: fi, fout: fo, wOff: off, bOff: off + fi * fo });
      off += fi * fo + fo;
    }
    var net = { cfg: { inDim: inDim, width: width, depth: depth, act: act, seed: cfg.seed | 0 }, sizes: sizes, layers: layers, p: new Float64Array(off), ws: null, wss: null };
    initWeights(net, cfg.seed | 0, cfg.initScale === undefined ? 1 : cfg.initScale);
    return net;
  }

  // Glorot/He-style: weights ~ N(0, gain / fan_in) with gain 1 for tanh and sigmoid, 2 for ReLU (1 for the output
  // layer); biases ~ N(0, 0.1^2). (Biases of exactly 0 would put a ReLU neuron with no active inputs exactly on its kink.)
  function initWeights(net, seed, scale) {
    var r = rng(seed * 104729 + 5), act = net.cfg.act, gain = act === 'relu' ? 2 : 1;
    scale = scale === undefined ? 1 : scale; // multiplies every weight's standard deviation (1 = the recipe above)
    net.p.fill(0);
    for (var l = 0; l < net.layers.length; l++) {
      var L = net.layers[l], sd = Math.sqrt((l === net.layers.length - 1 ? 1 : gain) / L.fin), i;
      for (i = 0; i < L.fin * L.fout; i++) net.p[L.wOff + i] = scale * sd * r.g();
      for (i = 0; i < L.fout; i++) net.p[L.bOff + i] = 0.1 * r.g();
    }
  }

  function clone(net) {
    return { cfg: net.cfg, sizes: net.sizes, layers: net.layers, p: new Float64Array(net.p), ws: null, wss: null };
  }

  function workspace(net, N) {
    if (!net.wss) net.wss = {};
    var ws = net.wss[N];
    if (!ws) {
      var a = [], d = [];
      for (var l = 0; l < net.sizes.length; l++) { a.push(new Float64Array(N * net.sizes[l])); d.push(new Float64Array(N * net.sizes[l])); }
      ws = net.wss[N] = { N: N, a: a, d: d, Ra: null, Rz: null, Rd: null, S: null, U: null };
    }
    net.ws = ws;
    return ws;
  }

  function activate(act, buf, len) {
    var i;
    if (act === 'tanh') for (i = 0; i < len; i++) buf[i] = tanh(buf[i]);
    else if (act === 'relu') for (i = 0; i < len; i++) { if (buf[i] < 0) buf[i] = 0; }
    else for (i = 0; i < len; i++) buf[i] = sigmoid(buf[i]);
  }

  // Forward pass for N points (rows of X, inDim wide). Fills net.ws.a; returns the output array (N).
  function forward(net, X, N) {
    var ws = workspace(net, N), a = ws.a, p = net.p, L, l, n, j, i, s, fi, fo, ain, aout, wo, bo;
    a[0].set(X.subarray ? X.subarray(0, N * net.sizes[0]) : X);
    for (l = 0; l < net.layers.length; l++) {
      L = net.layers[l]; fi = L.fin; fo = L.fout; ain = a[l]; aout = a[l + 1]; wo = L.wOff; bo = L.bOff;
      for (n = 0; n < N; n++) {
        for (j = 0; j < fo; j++) {
          s = p[bo + j];
          var base = wo + j * fi, ib = n * fi;
          for (i = 0; i < fi; i++) s += ain[ib + i] * p[base + i];
          aout[n * fo + j] = s;
        }
      }
      if (l < net.layers.length - 1) activate(net.cfg.act, aout, N * fo);
    }
    return a[a.length - 1];
  }

  // Loss and gradient (into g, a Float64Array the length of p). Returns the loss.
  function lossGrad(net, X, y, N, g) {
    var out = forward(net, X, N), ws = net.ws, a = ws.a, d = ws.d, p = net.p;
    var nl = net.layers.length, l, n, j, i, s = 0, e;
    for (n = 0; n < N; n++) { e = out[n] - y[n]; s += e * e; d[nl][n] = e / N; }
    var loss = s / (2 * N);
    g.fill(0);
    for (l = nl - 1; l >= 0; l--) {
      var L = net.layers[l], fi = L.fin, fo = L.fout, ain = a[l], dout = d[l + 1], din = d[l], wo = L.wOff, bo = L.bOff;
      if (l > 0) din.fill(0, 0, N * fi);
      for (n = 0; n < N; n++) {
        var ib = n * fi;
        for (j = 0; j < fo; j++) {
          var dj = dout[n * fo + j];
          if (dj === 0) continue;
          g[bo + j] += dj;
          var base = wo + j * fi;
          for (i = 0; i < fi; i++) {
            g[base + i] += dj * ain[ib + i];
            if (l > 0) din[ib + i] += dj * p[base + i];
          }
        }
      }
      if (l > 0) { // through the activation of layer l (post-activation values are in ain)
        var act = net.cfg.act, len = N * fi, k;
        if (act === 'tanh') for (k = 0; k < len; k++) din[k] *= 1 - ain[k] * ain[k];
        else if (act === 'relu') for (k = 0; k < len; k++) { if (!(ain[k] > 0)) din[k] = 0; }
        else for (k = 0; k < len; k++) din[k] *= ain[k] * (1 - ain[k]);
      }
    }
    return loss;
  }

  function lossOnly(net, X, y, N) {
    var out = forward(net, X, N), s = 0, e;
    for (var n = 0; n < N; n++) { e = out[n] - y[n]; s += e * e; }
    return s / (2 * N);
  }
  function accuracy(net, X, y, N) {
    var out = forward(net, X, N), c = 0;
    for (var n = 0; n < N; n++) if ((out[n] >= 0 ? 1 : -1) === y[n]) c++;
    return c / N;
  }

  // ------------------------------------------------------------------ training
  var DIVERGED_LOSS = 1e9; // a loss this large (or not finite) is called divergence

  // A run of full-batch gradient descent that can be advanced a few steps at a time (so a page can keep
  // drawing while it works). cfg: dataset, n, dataSeed, noise, width, depth, act, lr, steps, seed, [data] (a ready data
  // object), [test] (null for none), [net] (a ready network), [every] (sample the loss every that many steps).
  function makeRunner(cfg) {
    var data = cfg.data || makeData(cfg.dataset, cfg.n || 100, cfg.dataSeed === undefined ? 1 : cfg.dataSeed, cfg.noise);
    var test = cfg.test === undefined ? (cfg.dataset && cfg.dataset !== 'iris' && !cfg.data ? makeData(cfg.dataset, cfg.testN || 200, (cfg.dataSeed === undefined ? 1 : cfg.dataSeed) + 1000, cfg.noise) : null) : cfg.test;
    var net = cfg.net || create({ inDim: data.inDim, width: cfg.width, depth: cfg.depth, act: cfg.act, seed: cfg.seed, initScale: cfg.initScale });
    var g = new Float64Array(net.p.length), lr = cfg.lr, steps = cfg.steps, every = cfg.every || 0, p = net.p;
    var R = { net: net, data: data, test: test, k: 0, steps: steps, done: false, diverged: false, divStep: -1, curve: [], first: null, minLoss: Infinity, rises: 0, prevLoss: Infinity, _res: null };
    R.advance = function (n) {
      var i, loss, stop = Math.min(steps, R.k + n);
      while (R.k < stop && !R.done) {
        loss = lossGrad(net, data.X, data.y, data.n, g);
        if (every && R.k % every === 0) R.curve.push(loss);
        if (R.first === null) R.first = loss;
        if (!(loss < DIVERGED_LOSS)) { R.diverged = true; R.divStep = R.k; R.done = true; break; }
        if (loss < R.minLoss) R.minLoss = loss;
        if (loss > R.prevLoss) R.rises++;
        R.prevLoss = loss;
        for (i = 0; i < p.length; i++) p[i] -= lr * g[i];
        R.k++;
      }
      if (R.k >= steps) R.done = true;
      return R.done;
    };
    R.result = function () {
      if (R._res) return R._res;
      var fin = R.diverged ? NaN : lossOnly(net, data.X, data.y, data.n), div = R.diverged, dstep = R.divStep;
      if (!div && !(fin < DIVERGED_LOSS)) { div = true; dstep = steps; }
      R._res = {
        initialLoss: R.first, finalLoss: div ? Infinity : fin, minLoss: R.minLoss,
        trainAcc: div ? NaN : accuracy(net, data.X, data.y, data.n),
        testAcc: (!div && test) ? accuracy(net, test.X, test.y, test.n) : NaN,
        diverged: div, divStep: dstep, rises: R.rises, curve: R.curve, net: net
      };
      return R._res;
    };
    return R;
  }
  function trainRun(cfg) { var R = makeRunner(cfg); R.advance(cfg.steps); return R.result(); }

  // ------------------------------------------------------------------ curvature
  // Hessian-vector product H v by Pearlmutter's R-operator (Neural Computation 6(1), 1994): the forward pass and the
  // backward pass are each differentiated along v, which gives H v exactly (to rounding), with no step size. Where the
  // activation has a kink (ReLU) the second derivative of the activation is taken as 0, which is its value everywhere else.
  function hvp(net, X, y, N, v, out) {
    var n = net.p.length, i, l, nn, j, k;
    var scratch = net.hvpScratch && net.hvpScratch.length === n ? net.hvpScratch : (net.hvpScratch = new Float64Array(n));
    lossGrad(net, X, y, N, scratch);
    var ws = net.ws, a = ws.a, d = ws.d, p = net.p, nl = net.layers.length, act = net.cfg.act;
    if (!ws.Ra) {
      ws.Ra = []; ws.Rz = []; ws.Rd = [];
      for (l = 0; l < net.sizes.length; l++) { ws.Ra.push(new Float64Array(N * net.sizes[l])); ws.Rz.push(new Float64Array(N * net.sizes[l])); ws.Rd.push(new Float64Array(N * net.sizes[l])); }
      ws.S = new Float64Array(N * Math.max.apply(null, net.sizes)); ws.U = new Float64Array(N * Math.max.apply(null, net.sizes));
    }
    var Ra = ws.Ra, Rz = ws.Rz, Rd = ws.Rd, S = ws.S, U = ws.U;
    Ra[0].fill(0);
    for (l = 0; l < nl; l++) {
      var L = net.layers[l], fi = L.fin, fo = L.fout, wo = L.wOff, bo = L.bOff;
      for (nn = 0; nn < N; nn++) {
        for (j = 0; j < fo; j++) {
          var rz = v[bo + j], base = wo + j * fi, ib = nn * fi;
          for (i = 0; i < fi; i++) rz += a[l][ib + i] * v[base + i] + Ra[l][ib + i] * p[base + i];
          Rz[l + 1][nn * fo + j] = rz;
          if (l < nl - 1) {
            var av = a[l + 1][nn * fo + j];
            Ra[l + 1][nn * fo + j] = (act === 'tanh' ? 1 - av * av : act === 'relu' ? (av > 0 ? 1 : 0) : av * (1 - av)) * rz;
          }
        }
      }
    }
    for (nn = 0; nn < N; nn++) Rd[nl][nn] = Rz[nl][nn] / N;
    out.fill(0);
    for (l = nl - 1; l >= 0; l--) {
      var M = net.layers[l], mi = M.fin, mo = M.fout, mwo = M.wOff, mbo = M.bOff;
      if (l > 0) { S.fill(0, 0, N * mi); U.fill(0, 0, N * mi); }
      for (nn = 0; nn < N; nn++) {
        var ib2 = nn * mi;
        for (j = 0; j < mo; j++) {
          var dj = d[l + 1][nn * mo + j], rdj = Rd[l + 1][nn * mo + j];
          out[mbo + j] += rdj;
          var b2 = mwo + j * mi;
          for (i = 0; i < mi; i++) {
            out[b2 + i] += rdj * a[l][ib2 + i] + dj * Ra[l][ib2 + i];
            if (l > 0) { S[ib2 + i] += v[b2 + i] * dj + p[b2 + i] * rdj; U[ib2 + i] += p[b2 + i] * dj; }
          }
        }
      }
      if (l > 0) {
        var len = N * mi;
        for (k = 0; k < len; k++) {
          var ak = a[l][k], d1, d2;
          if (act === 'tanh') { d1 = 1 - ak * ak; d2 = -2 * ak * d1; }
          else if (act === 'relu') { d1 = ak > 0 ? 1 : 0; d2 = 0; }
          else { d1 = ak * (1 - ak); d2 = d1 * (1 - 2 * ak); }
          Rd[l][k] = S[k] * d1 + U[k] * d2 * Rz[l][k];
        }
      }
    }
    return out;
  }

  // The same product by central differences of the backpropagated gradient (an independent check on hvp above):
  //   H v ~ ( g(w + e v) - g(w - e v) ) / 2e with e = eps / |v|. The error is O(e^2) for a smooth loss.
  function hvpFD(net, X, y, N, v, out, eps) {
    var n = net.p.length, i, nv = 0;
    for (i = 0; i < n; i++) nv += v[i] * v[i];
    nv = Math.sqrt(nv);
    var e = (eps || 1e-5) / (nv || 1);
    var w0 = new Float64Array(net.p), gp = new Float64Array(n), gm = new Float64Array(n);
    for (i = 0; i < n; i++) net.p[i] = w0[i] + e * v[i];
    lossGrad(net, X, y, N, gp);
    for (i = 0; i < n; i++) net.p[i] = w0[i] - e * v[i];
    lossGrad(net, X, y, N, gm);
    net.p.set(w0);
    for (i = 0; i < n; i++) out[i] = (gp[i] - gm[i]) / (2 * e);
    return out;
  }

  // Symmetric eigen-decomposition by cyclic Jacobi rotations. A is a k x k array of rows (destroyed).
  // Returns {vals, vecs} with vecs[c] the c-th eigenvector (as a column index into rows).
  function jacobiEig(A, k) {
    var V = [], i, j, sweep, p, q;
    for (i = 0; i < k; i++) { V.push(new Float64Array(k)); V[i][i] = 1; }
    for (sweep = 0; sweep < 60; sweep++) {
      var off = 0;
      for (p = 0; p < k; p++) for (q = p + 1; q < k; q++) off += A[p][q] * A[p][q];
      if (off < 1e-30) break;
      for (p = 0; p < k; p++) {
        for (q = p + 1; q < k; q++) {
          if (Math.abs(A[p][q]) < 1e-300) continue;
          var theta = (A[q][q] - A[p][p]) / (2 * A[p][q]);
          var t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
          var c = 1 / Math.sqrt(t * t + 1), s = t * c;
          for (i = 0; i < k; i++) { var aip = A[i][p], aiq = A[i][q]; A[i][p] = c * aip - s * aiq; A[i][q] = s * aip + c * aiq; }
          for (i = 0; i < k; i++) { var api = A[p][i], aqi = A[q][i]; A[p][i] = c * api - s * aqi; A[q][i] = s * api + c * aqi; }
          for (i = 0; i < k; i++) { var vip = V[i][p], viq = V[i][q]; V[i][p] = c * vip - s * viq; V[i][q] = s * vip + c * viq; }
        }
      }
    }
    var vals = new Float64Array(k);
    for (i = 0; i < k; i++) vals[i] = A[i][i];
    return { vals: vals, V: V };
  }

  // Largest eigenvalue (the algebraically largest, which is the one that limits gradient descent) of a symmetric
  // operator, by Lanczos with full reorthogonalisation. mv(v, out) applies the operator. Returns {lambda, vec, resid, steps}.
  function lanczos(mv, n, steps, seed) {
    var r = rng(seed === undefined ? 3 : seed), Q = [], alpha = [], beta = [], i, j, k;
    var v = new Float64Array(n), w = new Float64Array(n), nv = 0;
    for (i = 0; i < n; i++) { v[i] = r.g(); nv += v[i] * v[i]; }
    nv = Math.sqrt(nv);
    for (i = 0; i < n; i++) v[i] /= nv;
    var m = Math.min(steps, n), used = 0, bprev = 0;
    for (k = 0; k < m; k++) {
      Q.push(new Float64Array(v)); used = k + 1;
      mv(v, w);
      var a = 0;
      for (i = 0; i < n; i++) a += w[i] * v[i];
      alpha.push(a);
      for (j = 0; j <= k; j++) { var d = 0, q = Q[j]; for (i = 0; i < n; i++) d += w[i] * q[i]; for (i = 0; i < n; i++) w[i] -= d * q[i]; }
      for (j = 0; j <= k; j++) { var d2 = 0, q2 = Q[j]; for (i = 0; i < n; i++) d2 += w[i] * q2[i]; for (i = 0; i < n; i++) w[i] -= d2 * q2[i]; }
      var b = 0;
      for (i = 0; i < n; i++) b += w[i] * w[i];
      b = Math.sqrt(b);
      beta.push(b);
      if (b < 1e-12 * (Math.abs(a) + 1e-300) || b === 0) break;
      for (i = 0; i < n; i++) v[i] = w[i] / b;
    }
    var T = [];
    for (i = 0; i < used; i++) { T.push(new Float64Array(used)); T[i][i] = alpha[i]; if (i + 1 < used) { T[i][i + 1] = beta[i]; T[i + 1] = T[i + 1] || new Float64Array(used); } }
    for (i = 0; i < used - 1; i++) T[i + 1][i] = beta[i];
    var eg = jacobiEig(T, used), best = 0;
    for (i = 1; i < used; i++) if (eg.vals[i] > eg.vals[best]) best = i;
    var vec = new Float64Array(n);
    for (j = 0; j < used; j++) { var cj = eg.V[j][best], qj = Q[j]; for (i = 0; i < n; i++) vec[i] += cj * qj[i]; }
    var nn = 0;
    for (i = 0; i < n; i++) nn += vec[i] * vec[i];
    nn = Math.sqrt(nn);
    for (i = 0; i < n; i++) vec[i] /= nn;
    // residual |A vec - lambda vec| measured directly
    var av = new Float64Array(n), rs = 0, lam = eg.vals[best];
    mv(vec, av);
    var rq = 0;
    for (i = 0; i < n; i++) rq += av[i] * vec[i];
    for (i = 0; i < n; i++) { var dd = av[i] - rq * vec[i]; rs += dd * dd; }
    return { lambda: rq, ritz: lam, vec: vec, resid: Math.sqrt(rs), steps: used };
  }

  // The sharpness: the largest eigenvalue of the Hessian of the loss at the net's current weights.
  function sharpness(net, X, y, N, opts) {
    opts = opts || {};
    var n = net.p.length;
    return lanczos(function (v, out) { hvp(net, X, y, N, v, out); }, n, opts.steps || 24, opts.seed);
  }

  // ------------------------------------------------------------------ gradient flow and the invariants
  // Integrate dw/dt = -grad L(w) with classical fourth-order Runge-Kutta, step h, from the net's weights, for time T.
  // Returns a new net (the input is not changed).
  function flow(net, X, y, N, T, h) {
    var m = clone(net), n = m.p.length, steps = Math.round(T / h), s, i;
    var k1 = new Float64Array(n), k2 = new Float64Array(n), k3 = new Float64Array(n), k4 = new Float64Array(n), w = new Float64Array(n), tmp = new Float64Array(n);
    for (s = 0; s < steps; s++) {
      w.set(m.p);
      lossGrad(m, X, y, N, k1);
      for (i = 0; i < n; i++) m.p[i] = w[i] - 0.5 * h * k1[i];
      lossGrad(m, X, y, N, k2);
      for (i = 0; i < n; i++) m.p[i] = w[i] - 0.5 * h * k2[i];
      lossGrad(m, X, y, N, k3);
      for (i = 0; i < n; i++) m.p[i] = w[i] - h * k3[i];
      lossGrad(m, X, y, N, k4);
      for (i = 0; i < n; i++) m.p[i] = w[i] - h * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]) / 6;
    }
    return m;
  }

  // For a ReLU network, scaling a hidden neuron's incoming weights and bias by c and its outgoing weights by 1/c
  // leaves the function unchanged, and gradient flow conserves (|incoming|^2 + bias^2) - |outgoing|^2 for that neuron.
  // Returns one number per hidden neuron, layer by layer.
  function neuronBalances(net) {
    var out = [], p = net.p, l, j, i, s;
    for (l = 0; l < net.layers.length - 1; l++) {
      var A = net.layers[l], B = net.layers[l + 1];
      for (j = 0; j < A.fout; j++) {
        s = p[A.bOff + j] * p[A.bOff + j];
        for (i = 0; i < A.fin; i++) s += p[A.wOff + j * A.fin + i] * p[A.wOff + j * A.fin + i];
        for (i = 0; i < B.fout; i++) s -= p[B.wOff + i * B.fin + j] * p[B.wOff + i * B.fin + j];
        out.push(s);
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ one point, step by step
  // Everything backpropagation does for ONE data point (x, target t), with that point's own loss l = (f - t)^2 / 2.
  // Returns pre-activations z, activations a, deltas dz (dl/dz at every layer, including the output) and the
  // per-point gradient gw (same layout as net.p). The batch gradient is the mean of these over the data
  // (tested against lossGrad, which is written separately).
  function traceOne(net, x, t) {
    var nl = net.layers.length, l, i, j, p = net.p, act = net.cfg.act;
    var a = [], z = [], dz = [];
    for (l = 0; l < net.sizes.length; l++) { a.push(new Float64Array(net.sizes[l])); z.push(new Float64Array(net.sizes[l])); dz.push(new Float64Array(net.sizes[l])); }
    for (i = 0; i < net.sizes[0]; i++) a[0][i] = x[i];
    for (l = 0; l < nl; l++) {
      var L = net.layers[l];
      for (j = 0; j < L.fout; j++) {
        var s = p[L.bOff + j];
        for (i = 0; i < L.fin; i++) s += a[l][i] * p[L.wOff + j * L.fin + i];
        z[l + 1][j] = s;
        a[l + 1][j] = l < nl - 1 ? (act === 'tanh' ? tanh(s) : act === 'relu' ? (s > 0 ? s : 0) : sigmoid(s)) : s;
      }
    }
    var out = a[nl][0], err = out - t, gw = new Float64Array(p.length);
    dz[nl][0] = err;
    for (l = nl - 1; l >= 0; l--) {
      var M = net.layers[l];
      for (j = 0; j < M.fout; j++) {
        gw[M.bOff + j] = dz[l + 1][j];
        for (i = 0; i < M.fin; i++) gw[M.wOff + j * M.fin + i] = dz[l + 1][j] * a[l][i];
      }
      if (l > 0) {
        for (i = 0; i < M.fin; i++) {
          var sum = 0;
          for (j = 0; j < M.fout; j++) sum += dz[l + 1][j] * p[M.wOff + j * M.fin + i];
          var ai = a[l][i];
          dz[l][i] = sum * (act === 'tanh' ? 1 - ai * ai : act === 'relu' ? (ai > 0 ? 1 : 0) : ai * (1 - ai));
        }
      }
    }
    return { a: a, z: z, dz: dz, gw: gw, out: out, err: err, loss: 0.5 * err * err };
  }

  // ------------------------------------------------------------------ checks that the page and the tests share
  // Compare backprop with central finite differences on `count` randomly chosen parameters.
  // Each row: index, backprop value, finite-difference value, and the error scaled so that it is relative for big
  // gradients and absolute for small ones: |a - b| / max(1e-3, |a|, |b|).
  function gradCheck(net, X, y, N, count, seed, h) {
    var g = new Float64Array(net.p.length), r = rng(seed === undefined ? 11 : seed), rows = [], k, idx, w0, lp, lm, fd, bp, step = h || 1e-5;
    lossGrad(net, X, y, N, g);
    var used = {};
    for (k = 0; k < Math.min(count, net.p.length); k++) {
      do { idx = r.int(net.p.length); } while (used[idx]);
      used[idx] = 1;
      w0 = net.p[idx];
      net.p[idx] = w0 + step; lp = lossOnly(net, X, y, N);
      net.p[idx] = w0 - step; lm = lossOnly(net, X, y, N);
      net.p[idx] = w0;
      fd = (lp - lm) / (2 * step); bp = g[idx];
      rows.push({ index: idx, backprop: bp, fd: fd, err: Math.abs(bp - fd) / Math.max(1e-3, Math.abs(bp), Math.abs(fd)) });
    }
    return rows;
  }

  // The kick test. At the net's current weights find the sharpest direction v (unit) and curvature lambda, then run
  // gradient descent twice for `steps` steps: from the weights, and from the weights moved by eps along v. Return, for
  // each step, the signed coordinate of the gap along v. Near a minimum the gap is multiplied by (1 - lr * lambda) at every
  // step, so it shrinks if lr * lambda < 2 and grows if it is above 2.
  function kick(net, X, y, N, lr, steps, eps, sh) {
    sh = sh || sharpness(net, X, y, N, { steps: 30 });
    var v = sh.vec, n = v.length, a = clone(net), b = clone(net), ga = new Float64Array(n), gb = new Float64Array(n), i, t;
    var e = eps || 1e-6;
    for (i = 0; i < n; i++) b.p[i] += e * v[i];
    var proj = [], dist = [], loss = [];
    for (t = 0; t <= steps; t++) {
      var pr = 0, d2 = 0;
      for (i = 0; i < n; i++) { var df = b.p[i] - a.p[i]; pr += df * v[i]; d2 += df * df; }
      proj.push(pr); dist.push(Math.sqrt(d2));
      if (t === steps) break;
      lossGrad(a, X, y, N, ga); lossGrad(b, X, y, N, gb);
      for (i = 0; i < n; i++) { a.p[i] -= lr * ga[i]; b.p[i] -= lr * gb[i]; }
    }
    // The 1 - lr*lambda line assumes the curvature stays where it was while the test runs. So measure it again at the end of
    // the base run: lamDrift is its relative change. Near a minimum it is tiny; away from one it is not, and then the line
    // is not expected to hold (NaN if the base run left the finite range).
    var lamEnd = NaN;
    if (lossOnly(a, X, y, N) < DIVERGED_LOSS) lamEnd = sharpness(a, X, y, N, { steps: 24 }).lambda;
    return { lambda: sh.lambda, lr: lr, factor: 1 - lr * sh.lambda, proj: proj, dist: dist, vec: v, eps: e, lamEnd: lamEnd, lamDrift: lamEnd / sh.lambda - 1 };
  }

  // Wilson score interval for k successes in n trials (default 95%).
  function wilson(k, n, z) {
    z = z || 1.959964;
    if (n === 0) return [0, 1];
    var p = k / n, z2 = z * z, den = 1 + z2 / n, c = (p + z2 / (2 * n)) / den;
    var h = z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / den;
    return [Math.max(0, c - h), Math.min(1, c + h)];
  }

  // A 16-hex-digit fingerprint of the parameters' exact bits (two FNV-1a hashes over the little-endian bytes).
  function fingerprint(net) {
    var buf = new ArrayBuffer(8), dv = new DataView(buf), h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x9e3779b9, i, k;
    for (i = 0; i < net.p.length; i++) {
      dv.setFloat64(0, net.p[i], true);
      for (k = 0; k < 8; k++) {
        var by = dv.getUint8(k);
        h1 = Math.imul(h1 ^ by, 0x01000193) >>> 0;
        h2 = Math.imul(h2 ^ by, 0x85ebca6b) >>> 0; h2 = (h2 ^ (h2 >>> 13)) >>> 0;
      }
    }
    function hex(n) { var s = n.toString(16); while (s.length < 8) s = '0' + s; return s; }
    return hex(h1) + hex(h2);
  }

  // XOR with two ReLU hidden units, solved exactly. For inputs (+-s, +-s): hidden units relu(c (x1 + x2)) and
  // relu(-c (x1 + x2)), output 1 - h1 - h2. With c = 1/s the four corners give outputs -1, +1, +1, -1 exactly
  // (class A = same signs = -1, class B = opposite signs = +1).
  function xorExact(s) {
    var c = 1 / s, net = create({ width: 2, depth: 1, act: 'relu', seed: 0 }), L0 = net.layers[0], L1 = net.layers[1];
    net.p.fill(0);
    net.p[L0.wOff + 0] = c; net.p[L0.wOff + 1] = c; net.p[L0.wOff + 2] = -c; net.p[L0.wOff + 3] = -c;
    net.p[L1.wOff + 0] = -1; net.p[L1.wOff + 1] = -1; net.p[L1.bOff] = 1;
    return net;
  }

  // ------------------------------------------------------------------ pictures
  // Evaluate the whole network over a G x G grid covering [-ext, ext]^2 (row 0 at the top, y decreasing).
  // Returns {acts: [layer][neuron] -> Float32Array(G*G), out: Float32Array(G*G)} for hidden neurons and the output.
  // Only valid for 2-input networks.
  function gridPictures(net, G, ext, into) {
    var X = new Float64Array(G * G * 2), i, j;
    for (j = 0; j < G; j++) for (i = 0; i < G; i++) {
      X[2 * (j * G + i)] = -ext + 2 * ext * (i + 0.5) / G;
      X[2 * (j * G + i) + 1] = ext - 2 * ext * (j + 0.5) / G;
    }
    var out = forward(net, X, G * G), a = net.ws.a, acts = [], l, k, nl = net.layers.length;
    var res = into || { acts: [], out: new Float32Array(G * G), G: G };
    for (l = 1; l < net.sizes.length - 1; l++) {
      var fo = net.sizes[l], layer = res.acts[l - 1] || (res.acts[l - 1] = []);
      for (k = 0; k < fo; k++) {
        var img = layer[k] || (layer[k] = new Float32Array(G * G));
        for (i = 0; i < G * G; i++) img[i] = a[l][i * fo + k];
      }
    }
    for (i = 0; i < G * G; i++) res.out[i] = out[i];
    return res;
  }

  // ------------------------------------------------------------------ colour and the display governor
  // Colour of a field value v (the network's output; -1 is class A, +1 is class B) in each theme,
  // as piecewise-linear stops in sRGB.
  var PALETTE = {
    dark: [[-1.6, [255, 170, 84]], [-1.0, [235, 104, 66]], [-0.5, [126, 52, 76]], [0, [28, 26, 56]], [0.5, [28, 82, 124]], [1.0, [40, 160, 200]], [1.6, [118, 236, 226]]],
    light: [[-1.6, [207, 74, 38]], [-1.0, [230, 120, 78]], [-0.5, [243, 190, 160]], [0, [244, 240, 232]], [0.5, [168, 208, 224]], [1.0, [84, 160, 198]], [1.6, [26, 98, 146]]]
  };
  var VMAX = 1.6;
  function colorAt(theme, v) {
    var st = PALETTE[theme] || PALETTE.dark, i;
    if (!(v > -VMAX)) v = -VMAX; if (v > VMAX) v = VMAX;
    for (i = 0; i < st.length - 1; i++) {
      if (v <= st[i + 1][0]) {
        var t = (v - st[i][0]) / (st[i + 1][0] - st[i][0]), a = st[i][1], b = st[i + 1][1];
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      }
    }
    return st[st.length - 1][1].slice();
  }
  function relLuminance(rgb) {
    function lin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  }

  // The display governor: every field value that reaches the screen moves toward its target through a first-order
  // low-pass (time constant tau) whose speed is also capped (maxRate, in field units per second). Whatever the network
  // does, a pixel cannot change colour faster than this. The largest flash count found by search through it is 2.5 a second (nn.test.mjs); that is a search, not a bound.
  var GOV = { tau: 0.18, maxRate: 0.6 };
  function govStep(disp, target, dt, tau, maxRate) {
    var a = dt / (tau + dt), cap = maxRate * dt, i, d, m;
    for (i = 0; i < disp.length; i++) {
      var t = target[i];
      if (t > VMAX) t = VMAX; else if (t < -VMAX) t = -VMAX; else if (t !== t) t = 0;
      d = (t - disp[i]) * a;
      if (d > cap) d = cap; else if (d < -cap) d = -cap;
      disp[i] += d;
    }
  }

  return {
    exp: exp, tanh: tanh, sigmoid: sigmoid, sin: sin, cos: cos, rng: rng,
    DATASETS: DATASETS, ACTS: ACTS, DEFAULT_NOISE: DEFAULT_NOISE, DIVERGED_LOSS: DIVERGED_LOSS,
    makeData: makeData, irisData2d: irisData2d, irisData4d: irisData4d,
    create: create, initWeights: initWeights, clone: clone, forward: forward, lossGrad: lossGrad, lossOnly: lossOnly,
    accuracy: accuracy, trainRun: trainRun, makeRunner: makeRunner, hvp: hvp, hvpFD: hvpFD, lanczos: lanczos, jacobiEig: jacobiEig, sharpness: sharpness,
    flow: flow, neuronBalances: neuronBalances, gridPictures: gridPictures,
    traceOne: traceOne, gradCheck: gradCheck, kick: kick, wilson: wilson, fingerprint: fingerprint, xorExact: xorExact,
    PALETTE: PALETTE, VMAX: VMAX, colorAt: colorAt, relLuminance: relLuminance, GOV: GOV, govStep: govStep
  };
});
