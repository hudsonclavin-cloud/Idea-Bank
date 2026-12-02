/*
 * app.js: the lab, the lottery and the plumbing. Everything about the network itself lives in nn.js; this file only draws it
 * and moves the sliders. extras.js adds the slow-motion walk, the ceiling panels, the checks and the limits text.
 *
 * Work per frame is capped: training steps get at most ~7 ms of a frame, the colour field is re-evaluated about eight times a
 * second and drawn at most 30 times a second, and every colour that reaches the screen passes through NN.govStep, which limits
 * how fast any pixel can change. That is a rate cap, not a proof against flashing: the largest flash count found in testing
 * was 2.5 a second (see the README), and the overlays (rings, contour lines) are not governed.
 */
(function () {
  'use strict';
  var NN = window.NN, ODDS = window.ODDS || null;
  var G = 64, TG = 32, EXT = 1.25, BUDGET = 1500, NSHEET = 24, THR = 0.95;
  var VMAX = NN.VMAX;
  var $ = function (id) { return document.getElementById(id); };
  var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var reduce = !!(mq && mq.matches);
  var App = window.App = { NN: NN, G: G, TG: TG, EXT: EXT, BUDGET: BUDGET, THR: THR, NSHEET: NSHEET, onFrame: [], onTheme: [], onReset: [], onData: [], reduce: reduce };

  var DS_NAME = { circles: 'the circles', moons: 'the two moons', spiral: 'the spiral', xor: 'XOR', iris: 'the irises', draw: 'your points' };
  var S = App.S = {
    dataset: 'spiral', width: 4, depth: 2, act: 'tanh', lr: 0.25, seed: 1, speed: 250,
    data: null, test: null, drawPts: [], brush: 'A',
    net: null, g: null, step: 0, running: false, stopAt: 0, carry: 0, div: null,
    hist: null, ghosts: [], pics: null, picsAt: 0, dirtyPics: true, ptOut: null,
    fieldD: null, thT: null, thD: null, thDead: null,
    sh: { steps: [], lam: [] }, shDirty: true, shNext: 0, shCost: 5, lam: NaN,
    guess: -1, skipped: false, verdict: null, sel: null, hover: null, balance0: null
  };

  // ---------------------------------------------------------------- small helpers
  function safe(fn) { try { return fn(); } catch (e) { return undefined; } }
  function fmt(x, d) { return (x >= 0 ? '' : '−') + Math.abs(x).toFixed(d === undefined ? 2 : d); }
  function fmtSig(x) { if (!isFinite(x)) return String(x); var a = Math.abs(x); return a === 0 ? '0' : a >= 100 ? x.toFixed(0) : a >= 10 ? x.toFixed(1) : a >= 1 ? x.toFixed(2) : a >= 0.01 ? x.toFixed(3) : x.toExponential(1); }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function pct(x) { return (100 * x).toFixed(0) + '%'; }
  function escapeText(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }).slice(0, 40); }
  App.fmt = fmt; App.fmtSig = fmtSig; App.clamp = clamp; App.safe = safe; App.$ = $;

  var C = App.C = {}, LUT = null;
  function currentTheme() {
    var t = document.documentElement.getAttribute('data-theme');
    if (t === 'dark' || t === 'light') return t;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function readColors() {
    var cs = getComputedStyle(document.documentElement);
    function v(n) { return cs.getPropertyValue(n).trim(); }
    C.ink = v('--ink'); C.muted = v('--muted'); C.rule = v('--rule'); C.accent = v('--accent'); C.a = v('--a'); C.b = v('--b');
    C.panel = v('--panel'); C.panel2 = v('--panel2'); C.bg = v('--bg'); C.good = v('--good'); C.bad = v('--bad'); C.theme = currentTheme();
    LUT = new Uint8ClampedArray(1024 * 3);
    for (var i = 0; i < 1024; i++) { var c = NN.colorAt(C.theme, -VMAX + 2 * VMAX * i / 1023); LUT[3 * i] = c[0]; LUT[3 * i + 1] = c[1]; LUT[3 * i + 2] = c[2]; }
    App.LUT = LUT;
  }
  App.readColors = readColors;
  function lutIdx(v) { var i = ((v + VMAX) / (2 * VMAX) * 1023 + 0.5) | 0; return i < 0 ? 0 : i > 1023 ? 1023 : i; }
  App.lutIdx = lutIdx;
  function rgbOf(v) { var i = lutIdx(v) * 3; return 'rgb(' + LUT[i] + ',' + LUT[i + 1] + ',' + LUT[i + 2] + ')'; }
  App.rgbOf = rgbOf;

  // canvas sized to its CSS width (and a given CSS height), drawing in CSS pixels
  function fit(cv, h) {
    var r = cv.getBoundingClientRect(), w = Math.max(40, Math.round(r.width)), dpr = Math.min(2, window.devicePixelRatio || 1);
    var hh = h || Math.max(40, Math.round(r.height));
    if (h) cv.style.height = h + 'px';
    var bw = Math.round(w * dpr), bh = Math.round(hh * dpr);
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: hh, dpr: dpr };
  }
  App.fit = fit;
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  App.rr = rr;
  function makeOff(n) { var c = document.createElement('canvas'); c.width = n; c.height = n; c._ctx = c.getContext('2d'); c._img = c._ctx.createImageData(n, n); return c; }
  function paintGrid(off, vals, n) {
    var d = off._img.data, i, k;
    for (i = 0; i < n * n; i++) { k = lutIdx(vals[i]) * 3; d[4 * i] = LUT[k]; d[4 * i + 1] = LUT[k + 1]; d[4 * i + 2] = LUT[k + 2]; d[4 * i + 3] = 255; }
    off._ctx.putImageData(off._img, 0, 0);
  }
  App.makeOff = makeOff; App.paintGrid = paintGrid;

  // marching squares: one iso-line of a G x G grid drawn as a path (caller sets the style and strokes)
  function contour(ctx, vals, n, size, level) {
    var s = size / n, i, j;
    ctx.beginPath();
    for (j = 0; j < n - 1; j++) {
      for (i = 0; i < n - 1; i++) {
        var a = vals[j * n + i] - level, b = vals[j * n + i + 1] - level, c = vals[(j + 1) * n + i + 1] - level, d = vals[(j + 1) * n + i] - level;
        var idx = (a > 0 ? 1 : 0) | (b > 0 ? 2 : 0) | (c > 0 ? 4 : 0) | (d > 0 ? 8 : 0);
        if (idx === 0 || idx === 15) continue;
        var x0 = (i + 0.5) * s, y0 = (j + 0.5) * s;
        var T = [x0 + s * a / (a - b), y0], R = [x0 + s, y0 + s * b / (b - c)], B = [x0 + s * d / (d - c), y0 + s], L = [x0, y0 + s * a / (a - d)];
        var segs;
        switch (idx) {
          case 1: case 14: segs = [[L, T]]; break;
          case 2: case 13: segs = [[T, R]]; break;
          case 3: case 12: segs = [[L, R]]; break;
          case 4: case 11: segs = [[R, B]]; break;
          case 6: case 9: segs = [[T, B]]; break;
          case 7: case 8: segs = [[L, B]]; break;
          case 5: segs = (a + b + c + d) > 0 ? [[L, B], [T, R]] : [[L, T], [R, B]]; break;
          default: segs = (a + b + c + d) > 0 ? [[L, T], [R, B]] : [[L, B], [T, R]]; break;
        }
        for (var q = 0; q < segs.length; q++) { ctx.moveTo(segs[q][0][0], segs[q][0][1]); ctx.lineTo(segs[q][1][0], segs[q][1][1]); }
      }
    }
  }
  App.contour = contour;

  // ---------------------------------------------------------------- data
  function pointsToData(pts) {
    var n = pts.length, X = new Float64Array(2 * n), y = new Float64Array(n);
    for (var i = 0; i < n; i++) { X[2 * i] = pts[i][0]; X[2 * i + 1] = pts[i][1]; y[i] = pts[i][2]; }
    return { X: X, y: y, n: n, inDim: 2 };
  }
  function dataToPoints(d) { var p = []; for (var i = 0; i < d.n; i++) p.push([d.X[2 * i], d.X[2 * i + 1], d.y[i]]); return p; }
  function loadData() {
    if (S.dataset === 'draw') { S.data = pointsToData(S.drawPts); S.test = null; }
    else { S.data = NN.makeData(S.dataset, 100, 1); S.test = S.dataset === 'iris' ? null : NN.makeData(S.dataset, 200, 1001); }
    S.ptOut = null;
    $('roTestK').textContent = S.test ? 'fresh points' : 'fresh points';
    for (var i = 0; i < App.onData.length; i++) App.onData[i]();
  }
  // "Learned it" means little if one colour is missing: every point is then right as soon as the answer leans that way.
  function bothClasses(d) { var a = 0, b = 0; for (var i = 0; i < d.n; i++) { if (d.y[i] > 0) b++; else a++; } return a >= 2 && b >= 2; }
  App.bothClasses = bothClasses;
  function thresholdFor() { return S.dataset === 'iris' ? 0.93 : THR; }
  App.thresholdFor = thresholdFor;

  // ---------------------------------------------------------------- the network and the run
  function pushGhost() {
    if (!S.hist || S.hist.loss.length < 30) return;
    var L = S.hist.loss, st = S.hist.stride, out = [], k = Math.max(1, Math.ceil(L.length / 300));
    for (var i = 0; i < L.length; i += k) out.push([i * st, L[i]]);
    S.ghosts.push(out); if (S.ghosts.length > 7) S.ghosts.shift();
  }
  function resetNet() {
    pushGhost();
    S.net = NN.create({ inDim: 2, width: S.width, depth: S.depth, act: S.act, seed: S.seed });
    S.g = new Float64Array(S.net.p.length);
    S.step = 0; S.div = null; S.running = false; S.stopAt = 0; S.carry = 0; S.verdict = null; S.sel = null;
    S.hist = { loss: [], acc: [], test: [], stride: 1 };
    S.sh = { steps: [], lam: [], lr: [] }; S.lam = NaN; S.shVec = null; S.shDirty = true; S.shNext = 0;
    S.balance0 = S.act === 'relu' ? NN.neuronBalances(S.net) : null;
    S.pics = null; S.dirtyPics = true;
    setStatus(null);
    updateTrainButton();
    for (var i = 0; i < App.onReset.length; i++) App.onReset[i]();
  }
  App.resetNet = resetNet;

  function histPush(loss, acc) {
    var h = S.hist;
    if (S.step % h.stride === 0) { h.loss.push(loss); h.acc.push(acc); }
    if (h.loss.length > 12000) {
      var nl = [], na = [];
      for (var i = 0; i < h.loss.length; i += 2) { nl.push(h.loss[i]); na.push(h.acc[i]); }
      h.loss = nl; h.acc = na; h.stride *= 2;
    }
  }
  function stepOnce() {
    var net = S.net, d = S.data, loss = NN.lossGrad(net, d.X, d.y, d.n, S.g), i;
    if (!(loss < NN.DIVERGED_LOSS)) {
      S.div = { step: S.step, loss: loss }; S.running = false; S.stopAt = 0;
      setStatus('bad', '<b>The loss blew up at step ' + S.step.toLocaleString() + '.</b> It passed 10<sup>9</sup>, so training stopped here and the picture is no longer meaningful. ' +
        'The learning rate ' + fmtSig(S.lr) + ' is too large for this network at this point; the ceiling shown under the slider is where this starts. Reset, or lower the rate and press Reset.');
      updateTrainButton();
      return false;
    }
    var out = net.ws.a[net.layers.length], ok = 0;
    for (i = 0; i < d.n; i++) if ((out[i] >= 0 ? 1 : -1) === d.y[i]) ok++;
    histPush(loss, ok / d.n);
    var p = net.p, g = S.g, lr = S.lr;
    for (i = 0; i < p.length; i++) p[i] -= lr * g[i];
    S.step++;
    S.dirtyPics = true; S.shDirty = true;
    if (S.step === BUDGET) onBudget();
    return true;
  }
  App.stepOnce = stepOnce;
  function trainChunk(dt) {
    var want = S.speed * dt + S.carry, n = Math.floor(want), t0 = performance.now(), done = 0;
    S.carry = want - n;
    if (S.stopAt) n = Math.min(n, S.stopAt - S.step);
    while (done < n) {
      if (!stepOnce()) return;
      done++;
      if ((done & 7) === 0 && performance.now() - t0 > 7) { S.carry = 0; break; }
    }
    if (S.stopAt && S.step >= S.stopAt) {
      S.running = false; S.stopAt = 0; S.shDirty = true; updateTrainButton();
      if (S.demo) setStatus('info', '<b>Preview finished</b> at step ' + S.step.toLocaleString() + ': that is what seed 1 had learned by then. Press <b>Train</b> to start your own run.');
    }
  }
  function onBudget() {
    var d = S.data, acc = NN.accuracy(S.net, d.X, d.y, d.n), loss = NN.lossOnly(S.net, d.X, d.y, d.n);
    S.verdict = { acc: acc, loss: loss, ok: acc >= thresholdFor() };
    updateVerdictLine();
    if (S.guess >= 0 && !sheet.running && !sheet.result) startSheet();
  }

  // ---------------------------------------------------------------- readouts and status
  function setStatus(kind, html) {
    var el = $('status');
    if (!kind) { el.hidden = true; el.className = 'status'; el.innerHTML = ''; return; }
    el.hidden = false; el.className = 'status ' + kind; el.innerHTML = html;
  }
  App.setStatus = setStatus;
  var lastRo = 0;
  function readouts(now) {
    if (now - lastRo < 120) return;
    lastRo = now;
    var d = S.data, net = S.net;
    $('roStep').textContent = S.step.toLocaleString();
    var h = S.hist;
    if (h.loss.length) $('roLoss').textContent = fmtSig(h.loss[h.loss.length - 1]);
    if (h.acc.length) $('roAcc').textContent = pct(h.acc[h.acc.length - 1]);
    if (S.test && !S.div) { var ta = NN.accuracy(net, S.test.X, S.test.y, S.test.n); $('roTest').textContent = pct(ta); }
    else $('roTest').textContent = S.test ? '–' : 'n/a';
  }
  function updateVerdictLine() {
    var v = S.verdict;
    if (!v) return;
    var el = $('fieldCap');
    el.innerHTML = 'After ' + BUDGET.toLocaleString() + ' steps this seed reached <b>' + pct(v.acc) + '</b> on its training points: ' + (v.ok ? '<span class="tag" style="color:var(--good)">learned it</span>' : '<span class="tag" style="color:var(--bad)">short of ' + pct(thresholdFor()) + ' by then</span>') + ' &middot; one seed is one ticket in a lottery, so run all 24 below.';
  }
  function fieldCaption() {
    var d = S.dataset, n = S.data.n, t = {
      circles: 'Circles: 100 points, class A inside, class B in a ring around it. No straight line separates them.',
      moons: 'Two moons: 100 points, two interlocking crescents.',
      spiral: 'Spiral: 100 points on two arms that wind round each other, about one and a quarter turns. A smaller, easier cousin of the two-spirals benchmark of Lang and Witbrock (1988), and still a hard case for a small network.',
      xor: 'XOR: four clusters; class A when both coordinates have the same sign, class B when they differ.',
      iris: 'Irises: 100 real flowers, Iris versicolor (A) and virginica (B), by petal length (across) and petal width (up). Fisher, 1936.',
      draw: 'Your points (' + n + '). Tap or drag to add, pick Erase to remove. The network keeps learning from whatever is here.'
    };
    $('fieldCap').innerHTML = t[d] + (S.test ? ' The accuracy on fresh points uses 200 more the network has never trained on.' : '');
    $('predQ').innerHTML = 'Before you press Train: out of 24 different random starts of this network, how many will reach ' + pct(thresholdFor()) + ' right on ' + DS_NAME[d] + ' within ' + BUDGET.toLocaleString() + ' steps?';
  }

  // ---------------------------------------------------------------- display arrays (governed) and pictures
  function ensureDisplay() {
    if (!S.fieldD) { S.fieldD = new Float32Array(G * G); S.fieldOff = makeOff(G); S.thOff = makeOff(TG); S.mini = makeOff(TG); }
    var net = S.net, nh = net.sizes.length - 2, l, k;
    if (!S.thT || S.thT.length !== nh || S.thT[0].length !== net.sizes[1]) {
      S.thT = []; S.thD = []; S.thDead = []; S.thMax = [];
      for (l = 0; l < nh; l++) { S.thT.push([]); S.thD.push([]); S.thDead.push([]); S.thMax.push([]); for (k = 0; k < net.sizes[l + 1]; k++) { S.thT[l].push(new Float32Array(TG * TG)); S.thD[l].push(new Float32Array(TG * TG)); S.thDead[l].push(false); S.thMax[l].push(0); } }
      S.thFresh = true;
    }
  }
  function updatePics() {
    var net = S.net;
    ensureDisplay();
    S.pics = NN.gridPictures(net, G, EXT, S.pics);
    var P = S.pics, l, k, i, j, act = S.act;
    if (S.fieldFresh !== false && !S.fieldInit) { S.fieldD.set(P.out); S.fieldInit = true; }
    for (l = 0; l < S.thT.length; l++) {
      for (k = 0; k < S.thT[l].length; k++) {
        var src = P.acts[l][k], T = S.thT[l][k], mx = 0;
        if (act === 'relu') { for (i = 0; i < src.length; i++) if (src[i] > mx) mx = src[i]; }
        S.thMax[l][k] = mx;
        S.thDead[l][k] = act === 'relu' && mx < 1e-9;
        for (j = 0; j < TG; j++) for (i = 0; i < TG; i++) {
          var a = src[(2 * j) * G + 2 * i];
          T[j * TG + i] = act === 'tanh' ? a : act === 'sigmoid' ? 2 * a - 1 : (mx > 1e-9 ? a / mx : 0);
        }
        if (S.thFresh) S.thD[l][k].set(T);
      }
    }
    S.thFresh = false;
    // which training points are on the wrong side
    var d = S.data, out = NN.forward(net, d.X, d.n);
    S.ptOut = S.ptOut && S.ptOut.length === d.n ? S.ptOut : new Float32Array(d.n);
    for (i = 0; i < d.n; i++) S.ptOut[i] = out[i];
    S.dirtyPics = false;
  }
  App.updatePics = updatePics;

  // ---------------------------------------------------------------- sharpness (the curvature the ceiling is made of)
  function measureSharpness(now) {
    var d = S.data, t0 = performance.now();
    var res = NN.sharpness(S.net, d.X, d.y, d.n, { steps: 18 });
    var cost = performance.now() - t0;
    S.shCost = cost;
    S.lam = res.lambda; S.lamResid = res.resid; S.shVec = res.vec;
    S.sh.steps.push(S.step); S.sh.lam.push(res.lambda); S.sh.lr.push(S.lr);
    if (S.sh.lam.length > 3000) { var ev = function (_, i) { return i % 2 === 0; }; S.sh.steps = S.sh.steps.filter(ev); S.sh.lam = S.sh.lam.filter(ev); S.sh.lr = S.sh.lr.filter(ev); }
    S.shDirty = false;
    S.shNext = now + Math.max(120, 8 * cost);
    updateCeil();
  }
  App.measureSharpness = function () { measureSharpness(performance.now()); };
  function updateCeil() {
    var lam = S.lam, tick = $('ceilTick'), zone = $('ceilZone'), txt = $('ceilTxt'), lo = -2.5, hi = 0.5;
    if (!(lam > 0)) { txt.textContent = 'The ceiling is measured as it trains.'; return; }
    var lim = 2 / lam, pos = clamp((Math.log10(lim) - lo) / (hi - lo), 0, 1);
    tick.style.left = (100 * pos) + '%'; zone.style.width = (100 * (1 - pos)) + '%';
    var ratio = S.lr / lim;
    txt.innerHTML = 'Ceiling now <b>' + fmtSig(lim) + '</b> (2 &divide; sharpest curvature ' + fmtSig(lam) + '). Your rate is <b>' + fmt(ratio, 2) + '&times;</b> the ceiling' +
      (ratio > 1.005 ? ': above it, a step overshoots the sharpest direction by more than it corrects.' : ratio > 0.9 ? ': just under it.' : '.');
    App.ceilLimit = lim;
  }

  // ---------------------------------------------------------------- drawing: the field
  var guideAlpha = 0.9;
  function drawField() {
    var cv = $('field'), f = fit(cv), ctx = f.ctx, w = f.w, d = S.data, i;
    ctx.clearRect(0, 0, w, w);
    ctx.save();
    rr(ctx, 0, 0, w, w, 12); ctx.clip();
    paintGrid(S.fieldOff, S.fieldD, G);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(S.fieldOff, 0, 0, w, w);
    var dark = C.theme === 'dark';
    // contour lines: the decision boundary (0) and where the answer is +-0.7
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    contour(ctx, S.fieldD, G, w, 0.7); ctx.strokeStyle = dark ? 'rgba(255,255,255,.18)' : 'rgba(20,20,40,.18)'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]); ctx.stroke();
    contour(ctx, S.fieldD, G, w, -0.7); ctx.stroke(); ctx.setLineDash([]);
    contour(ctx, S.fieldD, G, w, 0); ctx.strokeStyle = dark ? 'rgba(0,0,0,.45)' : 'rgba(255,255,255,.7)'; ctx.lineWidth = 4.5; ctx.stroke();
    ctx.strokeStyle = dark ? 'rgba(255,255,255,.95)' : 'rgba(20,20,40,.9)'; ctx.lineWidth = 2; ctx.stroke();
    // the points
    var s = w / (2 * EXT), r = Math.max(3.4, w / 120), n = d.n, out = S.ptOut;
    for (i = 0; i < n; i++) {
      var px = (d.X[2 * i] + EXT) * s, py = (EXT - d.X[2 * i + 1]) * s, cls = d.y[i] > 0;
      var wrong = out && out.length === n && ((out[i] >= 0 ? 1 : -1) !== d.y[i]);
      if (wrong) { ctx.beginPath(); ctx.arc(px, py, r + 3.2, 0, 6.2832); ctx.strokeStyle = dark ? '#ffffff' : '#111122'; ctx.globalAlpha = 0.85; ctx.lineWidth = 1.6; ctx.stroke(); ctx.globalAlpha = 1; }
      ctx.beginPath(); ctx.arc(px, py, r, 0, 6.2832);
      ctx.fillStyle = cls ? C.b : C.a; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = dark ? 'rgba(10,10,25,.9)' : 'rgba(255,255,255,.95)'; ctx.stroke();
    }
    if (S.hover && S.dataset === 'draw') {
      var hx = (S.hover[0] + EXT) * s, hy = (EXT - S.hover[1]) * s;
      ctx.beginPath(); ctx.arc(hx, hy, r + 5, 0, 6.2832); ctx.strokeStyle = S.brush === 'erase' ? C.bad : (S.brush === 'A' ? C.a : C.b); ctx.lineWidth = 2; ctx.stroke();
    }
    if (S.div) { ctx.strokeStyle = C.bad; ctx.lineWidth = 4; ctx.strokeRect(2, 2, w - 4, w - 4); ctx.font = '700 14px system-ui, sans-serif'; ctx.textAlign = 'center'; var tw = ctx.measureText('diverged: see the note above').width + 20; ctx.fillStyle = 'rgba(8,8,20,.78)'; rr(ctx, w / 2 - tw / 2, w - 38, tw, 26, 13); ctx.fill(); ctx.fillStyle = '#ff9a9a'; ctx.fillText('diverged: see the note above', w / 2, w - 20); }
    ctx.restore();
  }

  // ---------------------------------------------------------------- drawing: the network
  function netLayout(w, h) {
    var net = S.net, L = net.sizes.length, maxN = 0, i;
    for (i = 0; i < L; i++) maxN = Math.max(maxN, net.sizes[i]);
    var padX = 16, padY = 14, gap = 6;
    var sz = clamp((h - 2 * padY) / maxN - gap, 12, Math.min(54, (w - 2 * padX) / L * 0.62));
    var cols = [], x0 = padX + sz / 2, x1 = w - padX - sz / 2;
    for (i = 0; i < L; i++) cols.push(L === 1 ? w / 2 : x0 + (x1 - x0) * i / (L - 1));
    var pos = [];
    for (i = 0; i < L; i++) {
      var n = net.sizes[i], col = [], tot = n * sz + (n - 1) * gap, y0 = (h - tot) / 2;
      for (var k = 0; k < n; k++) col.push([cols[i], y0 + sz / 2 + k * (sz + gap)]);
      pos.push(col);
    }
    return { pos: pos, sz: sz };
  }
  App.netLayout = netLayout;
  var inImgs = null, inImgsTheme = '';
  function inputImages() {
    if (inImgs && inImgsTheme === C.theme) return inImgs;
    var a = [makeOff(TG), makeOff(TG)], v = new Float32Array(TG * TG);
    for (var q = 0; q < 2; q++) {
      for (var j = 0; j < TG; j++) for (var i = 0; i < TG; i++) v[j * TG + i] = q === 0 ? (i / (TG - 1) * 2 - 1) * 0.9 : (1 - j / (TG - 1) * 2) * 0.9;
      paintGrid(a[q], v, TG);
    }
    inImgs = a; inImgsTheme = C.theme; return a;
  }
  function drawThumb(ctx, off, x, y, sz, dead, ring) {
    ctx.save(); rr(ctx, x, y, sz, sz, Math.min(8, sz * 0.2)); ctx.clip();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(off, x, y, sz, sz);
    if (dead) { ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(x, y, sz, sz); ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x + sz * 0.25, y + sz * 0.25); ctx.lineTo(x + sz * 0.75, y + sz * 0.75); ctx.moveTo(x + sz * 0.75, y + sz * 0.25); ctx.lineTo(x + sz * 0.25, y + sz * 0.75); ctx.stroke(); }
    ctx.restore();
    rr(ctx, x, y, sz, sz, Math.min(8, sz * 0.2)); ctx.strokeStyle = ring || C.rule; ctx.lineWidth = ring ? 2.2 : 1; ctx.stroke();
  }
  App.drawThumb = drawThumb;
  function edgeStyle(ctx, wv, scale, dim) {
    var a = Math.abs(wv);
    ctx.strokeStyle = wv >= 0 ? C.b : C.a;
    ctx.lineWidth = clamp(0.35 + scale * a, 0.35, 7);
    ctx.globalAlpha = (0.16 + 0.7 * Math.min(1, a / 1.4)) * (dim ? 0.35 : 1);
  }
  App.edgeStyle = edgeStyle;
  function drawNet() {
    var cv = $('net'), net = S.net, maxN = 0, i, l, k, j;
    for (i = 0; i < net.sizes.length; i++) maxN = Math.max(maxN, net.sizes[i]);
    var wCss = cv.getBoundingClientRect().width || 400;
    var h = Math.round(clamp(wCss * 0.78, 250, 400));
    var f = fit(cv, h), ctx = f.ctx, w = f.w;
    ctx.clearRect(0, 0, w, h);
    var lay = netLayout(w, h), sz = lay.sz, pos = lay.pos, p = net.p;
    var scale = 2.6 / Math.sqrt(Math.max(1, net.sizes[1] / 4));
    ctx.lineCap = 'round';
    var sel = S.sel;
    for (l = 0; l < net.layers.length; l++) {
      var L = net.layers[l];
      for (j = 0; j < L.fout; j++) {
        var dim = sel && !(sel.l === l + 1 && sel.k === j);
        for (i = 0; i < L.fin; i++) {
          var wv = p[L.wOff + j * L.fin + i];
          edgeStyle(ctx, wv, scale, dim);
          ctx.beginPath(); ctx.moveTo(pos[l][i][0] + sz / 2, pos[l][i][1]); ctx.lineTo(pos[l + 1][j][0] - sz / 2, pos[l + 1][j][1]); ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
    var ins = inputImages();
    for (k = 0; k < 2; k++) drawThumb(ctx, ins[k], pos[0][k][0] - sz / 2, pos[0][k][1] - sz / 2, sz);
    for (l = 0; l < S.thD.length; l++) for (k = 0; k < S.thD[l].length; k++) {
      paintGrid(S.thOff, S.thD[l][k], TG);
      var ring = sel && sel.l === l + 1 && sel.k === k ? C.accent : null;
      drawThumb(ctx, S.thOff, pos[l + 1][k][0] - sz / 2, pos[l + 1][k][1] - sz / 2, sz, S.thDead[l][k], ring);
    }
    // the output
    var ol = net.sizes.length - 1;
    paintGrid(S.mini, S.thOut, TG);
    drawThumb(ctx, S.mini, pos[ol][0][0] - sz / 2, pos[ol][0][1] - sz / 2, sz, false, C.ink);
    ctx.fillStyle = C.muted; ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('x₁', pos[0][0][0], pos[0][0][1] - sz / 2 - 3);
    ctx.fillText('x₂', pos[0][1][0], pos[0][1][1] + sz / 2 + 12);
    ctx.fillText('answer', pos[ol][0][0], pos[ol][0][1] + sz / 2 + 12);
    App.netGeom = lay;
  }
  function selectNodeAt(x, y) {
    var lay = App.netGeom, net = S.net; if (!lay) return;
    for (var l = 1; l < net.sizes.length - 1; l++) for (var k = 0; k < net.sizes[l]; k++) {
      var p = lay.pos[l][k];
      if (Math.abs(x - p[0]) <= lay.sz / 2 + 2 && Math.abs(y - p[1]) <= lay.sz / 2 + 2) { S.sel = S.sel && S.sel.l === l && S.sel.k === k ? null : { l: l, k: k }; describeSel(); return; }
    }
    S.sel = null; describeSel();
  }
  function describeSel() {
    var cap = $('netCap'), sel = S.sel, net = S.net;
    if (!sel) { cap.innerHTML = 'Each square is one neuron, drawn as what it says at every point of the plane. The last square is the network&rsquo;s answer. Tap a neuron to see its weights.'; return; }
    var L = net.layers[sel.l - 1], p = net.p, parts = [], i;
    for (i = 0; i < L.fin; i++) parts.push(fmt(p[L.wOff + sel.k * L.fin + i], 2));
    var dead = S.thDead[sel.l - 1][sel.k];
    cap.innerHTML = 'Layer ' + sel.l + ', neuron ' + (sel.k + 1) + ': it adds up its inputs weighted by <span class="num">' + parts.join(', ') + '</span>, adds a bias of <span class="num">' + fmt(p[L.bOff + sel.k], 2) + '</span>, and squashes the sum with ' + (S.act === 'relu' ? 'ReLU' : S.act) + '.' + (dead ? ' <b>It is dead: it says zero everywhere in the picture, so no learning signal can reach its weights.</b>' : '');
  }

  // ---------------------------------------------------------------- drawing: loss and accuracy
  function drawLoss() {
    var cv = $('loss'), f = fit(cv, Math.round(clamp((cv.getBoundingClientRect().width || 400) * 0.5, 170, 230))), ctx = f.ctx, w = f.w, h = f.h;
    ctx.clearRect(0, 0, w, h);
    var padL = 40, padR = 10, padT = 8, hLoss = Math.round(h * 0.6), hAcc = h - hLoss - 22;
    var hist = S.hist, st = hist.stride, n = hist.loss.length;
    var xmax = Math.max(BUDGET * 1.05, (n - 1) * st, 10), i;
    var lo = 1e-4, hi = 1.5;
    for (i = 0; i < n; i++) { var v = hist.loss[i]; if (v > 0 && v < lo * 30 && v < lo) lo = v; }
    var minL = Infinity; for (i = 0; i < n; i++) if (hist.loss[i] > 0 && hist.loss[i] < minL) minL = hist.loss[i];
    if (minL < Infinity) lo = Math.min(lo, Math.pow(10, Math.floor(Math.log10(minL))));
    lo = Math.max(lo, 1e-9);
    var lLo = Math.log10(lo), lHi = Math.log10(hi);
    function X(s) { return padL + (w - padL - padR) * s / xmax; }
    function Y(v) { return padT + hLoss * (1 - (Math.log10(Math.max(v, lo)) - lLo) / (lHi - lLo)); }
    ctx.font = '11px ui-monospace, Menlo, Consolas, monospace'; ctx.fillStyle = C.muted; ctx.textAlign = 'right'; ctx.lineWidth = 1;
    for (var e = Math.ceil(lLo); e <= Math.floor(lHi); e++) {
      var yy = Y(Math.pow(10, e)); ctx.strokeStyle = C.rule; ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(w - padR, yy); ctx.stroke();
      ctx.fillText('1e' + e, padL - 5, yy + 4);
    }
    // the budget marker
    var bx = X(BUDGET); ctx.setLineDash([4, 4]); ctx.strokeStyle = C.muted; ctx.beginPath(); ctx.moveTo(bx, padT); ctx.lineTo(bx, padT + hLoss + hAcc + 18); ctx.stroke(); ctx.setLineDash([]);
    ctx.textAlign = 'center'; ctx.fillText('1,500', bx, h - 3);
    // ghosts
    ctx.lineWidth = 1.2; ctx.globalAlpha = 0.3; ctx.strokeStyle = C.muted;
    for (var g = 0; g < S.ghosts.length; g++) {
      var gh = S.ghosts[g]; ctx.beginPath();
      for (i = 0; i < gh.length; i++) { var gx = X(gh[i][0]), gy = Y(gh[i][1]); if (i) ctx.lineTo(gx, gy); else ctx.moveTo(gx, gy); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // this run: loss
    var k = Math.max(1, Math.floor(n / ((w - padL) * 1.5)));
    ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.strokeStyle = C.accent; ctx.beginPath();
    for (i = 0; i < n; i += k) { var x = X(i * st), y = Y(hist.loss[i]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
    if (n) { var lx = X((n - 1) * st), ly = Y(hist.loss[n - 1]); ctx.fillStyle = C.accent; ctx.beginPath(); ctx.arc(lx, ly, 3.5, 0, 6.2832); ctx.fill(); }
    // accuracy
    var y0 = padT + hLoss + 10, y1 = y0 + hAcc;
    function YA(a) { return y1 - (y1 - y0) * ((a - 0.4) / 0.6); }
    ctx.strokeStyle = C.rule; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(padL, y1); ctx.lineTo(w - padR, y1); ctx.stroke();
    var thr = thresholdFor(); ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(padL, YA(thr)); ctx.lineTo(w - padR, YA(thr)); ctx.strokeStyle = C.good; ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = C.muted; ctx.textAlign = 'right'; ctx.fillText(pct(thr), padL - 5, YA(thr) + 4); ctx.fillText('40%', padL - 5, y1 + 3);
    ctx.strokeStyle = C.b; ctx.lineWidth = 1.8; ctx.beginPath();
    for (i = 0; i < n; i += k) { var ax = X(i * st), ay = YA(Math.max(0.4, hist.acc[i])); if (i) ctx.lineTo(ax, ay); else ctx.moveTo(ax, ay); }
    ctx.stroke();
    ctx.fillStyle = C.muted; ctx.textAlign = 'left'; ctx.fillText('loss', padL + 4, padT + 11);
    ctx.textAlign = 'right'; ctx.fillText('accuracy', w - padR - 4, y0 + 11);
  }

  // ---------------------------------------------------------------- the frame loop
  var lastT = 0, lastDraw = 0, lastGov = 0;
  function govAll(dt) {
    var tau = NN.GOV.tau * (reduce ? 2 : 1), rate = NN.GOV.maxRate * (reduce ? 0.5 : 1), l, k, moving = false;
    NN.govStep(S.fieldD, S.pics.out, dt, tau, rate);
    var fd = S.fieldD, po = S.pics.out;
    for (var i = 0; i < fd.length; i += 7) if (Math.abs(fd[i] - clamp(po[i], -VMAX, VMAX)) > 0.003) { moving = true; break; }
    for (l = 0; l < S.thD.length; l++) for (k = 0; k < S.thD[l].length; k++) NN.govStep(S.thD[l][k], S.thT[l][k], dt, tau, rate);
    // the output thumbnail follows the field, sub-sampled
    if (!S.thOut) { S.thOut = new Float32Array(TG * TG); }
    for (var j = 0; j < TG; j++) for (var q = 0; q < TG; q++) S.thOut[j * TG + q] = S.fieldD[(2 * j) * G + 2 * q];
    return moving;
  }
  function frame(now) {
    window.requestAnimationFrame(frame);
    if (document.hidden) { lastT = now; return; }
    var dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    if (S.running && !S.div && !sheet.running) trainChunk(dt);
    if (sheet.running) sheetTick(9);
    if ((S.shDirty || S.running) && !sheet.running && now >= S.shNext && S.net && S.data.n > 3) measureSharpness(now);
    if (S.dirtyPics && now - S.picsAt > (S.running ? 110 : 40)) { updatePics(); S.picsAt = now; }
    if (!S.pics) return;
    var moving = false;
    if (now - lastGov >= 16) { var gdt = Math.min(0.1, (now - lastGov) / 1000); lastGov = now; moving = govAll(gdt); S.moving = moving; }
    for (var i = 0; i < App.onFrame.length; i++) App.onFrame[i](now, dt);
    readouts(now);
    if ((S.moving || S.running || S.needDraw) && now - lastDraw >= 33) { lastDraw = now; S.needDraw = false; drawAll(); }
  }
  function drawAll() { drawField(); drawNet(); drawLoss(); }
  App.drawAll = function () { S.needDraw = true; lastDraw = 0; };
  App.forceDraw = function () { if (S.pics) drawAll(); };

  // ---------------------------------------------------------------- controls
  function updateTrainButton() {
    var b = $('train');
    if (sheet.running) { b.textContent = 'Cancel the 24 starts'; b.disabled = false; return; }
    if (S.div) { b.textContent = 'Start over'; b.disabled = false; return; }
    b.disabled = false;
    if (reduce) { b.textContent = 'Train 150 steps'; return; }
    b.textContent = S.running ? 'Pause' : (S.step === 0 ? 'Train' : 'Resume');
  }
  function setRadio(groupId, attr, val) {
    var btns = $(groupId).querySelectorAll('button[' + attr + ']');
    for (var i = 0; i < btns.length; i++) btns[i].setAttribute('aria-checked', btns[i].getAttribute(attr) === String(val) ? 'true' : 'false');
  }
  function clearPrediction(keepVerdict) {
    S.guess = -1; S.skipped = false;
    setRadio('predChips', 'data-g', -99);
    $('predict').classList.remove('nudge');
    if (!keepVerdict) { sheet.result = null; $('verdict').innerHTML = ''; $('sheetTitle').textContent = NSHEET + ' starts of the network in the lab'; clearSheetCanvas(); }
    predHint();
  }
  function predHint() {
    var h = $('predHint');
    if (S.guess >= 0) { h.textContent = (S.running || S.step > 0 ? 'Guess noted. ' : 'Guess noted. Press Train; ') + 'After ' + BUDGET.toLocaleString() + ' steps all 24 starts are run and compared with it.'; return; }
    if (App.ceilLimit) h.textContent = 'A hint, not an answer: at its start this network has a ceiling of about ' + fmtSig(App.ceilLimit) + ' on the learning rate, and yours is ' + fmtSig(S.lr) + '.'; else h.textContent = '';
  }
  function changeSetup(what) {
    S.demo = false; S.touched = true;
    if (sheet.running) cancelSheet();
    clearPrediction();
    if (what === 'dataset' || what === 'data') { loadData(); fieldCaption(); }
    if (what !== 'lr') resetNet(); else { S.shDirty = true; updateCeil(); }
    S.dirtyPics = true; S.needDraw = true;
    $('width').value = S.width; $('oWidth').textContent = S.width; $('depth').value = S.depth; $('oDepth').textContent = S.depth;
    $('lr').value = Math.log10(S.lr).toFixed(2); $('oLr').textContent = fmtSig(S.lr); $('seed').value = S.seed;
    setRadio('act', 'data-act', S.act); setRadio('datasets', 'data-ds', S.dataset);
    $('drawTools').hidden = S.dataset !== 'draw';
    $('field').style.cursor = S.dataset === 'draw' ? 'crosshair' : 'default';
    $('field').style.touchAction = S.dataset === 'draw' ? 'none' : 'pan-y'; // only the drawing mode takes the finger away from page scrolling
  }
  // Rebuilding the network swaps every neuron's picture at once, so rebuilds are limited to a few per second whatever the
  // input (a held key on a slider, a double-tapped button): so a rebuild cannot repeat faster than about 2.5 times a second.
  var setupTimer = 0, setupLast = -1e9, pendingWhat = null, pendingDone = [];
  function scheduleSetup(what, done) {
    var now = performance.now();
    if (done) pendingDone.push(done);
    pendingWhat = (pendingWhat === 'dataset' || what === 'dataset') ? 'dataset' : (pendingWhat === 'net' || what === 'net') ? 'net' : what;
    if (setupTimer) return;
    var wait = Math.max(0, 400 - (now - setupLast));
    setupTimer = window.setTimeout(function () {
      setupTimer = 0; setupLast = performance.now(); var w = pendingWhat, cbs = pendingDone; pendingWhat = null; pendingDone = [];
      if (w) changeSetup(w);
      for (var i = 0; i < cbs.length; i++) cbs[i]();
    }, wait);
  }
  // programmatic change used by the other panels
  App.setSetting = function (patch, done) {
    var what = 'net';
    for (var k in patch) S[k] = patch[k];
    if ('dataset' in patch) {
      if (patch.dataset === 'draw' && !S.drawPts.length) S.drawPts = dataToPoints(S.data);
      what = 'dataset';
    } else if (Object.keys(patch).length === 1 && 'lr' in patch) what = 'lr';
    if (what === 'lr') { changeSetup(what); if (done) done(); } else scheduleSetup(what, done);
  };
  // A short preview on load so the page is alive while you read the top: seed 1 trains for 900 steps by itself. Any
  // control you touch discards it and starts again from step 0, so your own run (and your guess) begins clean.
  S.demo = false; S.touched = false;
  function startDemo() {
    if (reduce || S.touched || S.step !== 0 || S.running || document.hidden) return;
    S.demo = true; S.running = true; S.stopAt = 900; S.speed = 250;
    setStatus('info', '<b>Preview:</b> seed 1 is training by itself for 900 steps while you read. Press <b>Train</b> or touch any control to start your own run; it asks for a guess first.');
    updateTrainButton();
  }
  function endDemo() {
    S.touched = true;
    if (!S.demo) return;
    S.demo = false; S.running = false; S.stopAt = 0;
    resetNet(); S.needDraw = true;
  }
  function onTrain() {
    endDemo();
    if (S.div) { resetNet(); S.needDraw = true; return; }
    if (sheet.running) { cancelSheet(); return; }
    if (!bothClasses(S.data)) { setStatus('bad', 'Add at least two points of each colour first (tap on the plane with a brush selected). With one colour missing, \u201clearned it\u201d would mean nothing.'); return; }
    if (!S.running && S.guess < 0 && !S.skipped && S.step === 0 && !sheet.running) {
      S.skipped = true; // first press nudges, second press skips
      $('predict').classList.add('nudge');
      $('predHint').textContent = 'Pick a guess above, or press Train again to skip it. Guessing first is what makes the answer informative.';
      S.skipped = 'pending';
      return;
    }
    if (reduce) { S.running = true; S.stopAt = S.step + 150; S.speed = 2500; }
    else S.running = !S.running;
    updateTrainButton(); predHint();
  }
  App.pause = function () { S.running = false; S.stopAt = 0; updateTrainButton(); S.shDirty = true; };

  function bindControls() {
    var ds = $('datasets').querySelectorAll('button');
    for (var i = 0; i < ds.length; i++) ds[i].addEventListener('click', function () {
      var name = this.getAttribute('data-ds');
      if (name === S.dataset) return;
      if (name === 'draw' && !S.drawPts.length) S.drawPts = dataToPoints(S.data);
      S.dataset = name; scheduleSetup('dataset');
    });
    $('width').addEventListener('input', function () { S.width = +this.value; $('oWidth').textContent = S.width; scheduleSetup('net'); });
    $('depth').addEventListener('input', function () { S.depth = +this.value; $('oDepth').textContent = S.depth; scheduleSetup('net'); });
    $('lr').addEventListener('input', function () { S.lr = Math.pow(10, +this.value); $('oLr').textContent = fmtSig(S.lr); S.needDraw = true; clearPrediction(true); S.verdict = S.verdict; updateCeil(); });
    $('lr').addEventListener('change', function () { clearPrediction(); });
    $('seed').addEventListener('change', function () { S.seed = clamp(Math.round(+this.value) || 1, 1, 9999); scheduleSetup('net'); });
    $('newSeed').addEventListener('click', function () { S.seed = S.seed % 9999 + 1; $('seed').value = S.seed; scheduleSetup('net'); });
    var acts = $('act').querySelectorAll('button');
    for (i = 0; i < acts.length; i++) acts[i].addEventListener('click', function () { S.act = this.getAttribute('data-act'); setRadio('act', 'data-act', S.act); scheduleSetup('net'); });
    var sps = $('speed').querySelectorAll('button');
    for (i = 0; i < sps.length; i++) sps[i].addEventListener('click', function () { S.speed = +this.getAttribute('data-sp'); setRadio('speed', 'data-sp', S.speed); });
    $('train').addEventListener('click', onTrain);
    $('reset').addEventListener('click', function () { S.demo = false; S.touched = true; resetNet(); S.needDraw = true; });
    $('gotoWalk').addEventListener('click', function () { App.pause(); var w = $('walk'); if (w.scrollIntoView) w.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); });
    var gs = $('predChips').querySelectorAll('button');
    for (i = 0; i < gs.length; i++) gs[i].addEventListener('click', function () {
      S.guess = +this.getAttribute('data-g'); S.skipped = false; setRadio('predChips', 'data-g', S.guess); $('predict').classList.remove('nudge'); predHint();
    });
    var lastThemeAt = -1e9;
    $('theme').addEventListener('click', function () {
      if (performance.now() - lastThemeAt < 800) return; // a theme change repaints the whole page: at most about one a second
      lastThemeAt = performance.now();
      var next = currentTheme() === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      safe(function () { localStorage.setItem('manystarts.theme', next); });
      themeChanged();
    });
    if (window.matchMedia) { var m = window.matchMedia('(prefers-color-scheme: dark)'); if (m.addEventListener) m.addEventListener('change', themeChanged); }
    if (mq && mq.addEventListener) mq.addEventListener('change', function () { reduce = App.reduce = mq.matches; $('reduceNote').hidden = !reduce; updateTrainButton(); });
    $('reduceNote').hidden = !reduce;
    window.addEventListener('resize', function () { S.needDraw = true; });
    if (window.ResizeObserver) { var ro = new ResizeObserver(function () { S.needDraw = true; }); ro.observe($('field')); ro.observe($('net')); }
    bindField();
    bindNet();
    bindSheetMap();
  }
  function themeChanged() {
    readColors(); inImgs = null;
    for (var i = 0; i < App.onTheme.length; i++) App.onTheme[i]();
    S.needDraw = true; drawMapSoon(); if (sheet.result) redrawSheet();
  }

  // ---------------------------------------------------------------- the field: drawing your own points
  function evtToPlane(e) {
    var cv = $('field'), r = cv.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width * 2 - 1) * EXT, (1 - (e.clientY - r.top) / r.height * 2) * EXT];
  }
  function editPoints(x, y, mode) {
    var pts = S.drawPts, i;
    if (mode === 'erase') {
      var best = -1, bd = 0.09 * 0.09 * 2;
      for (i = 0; i < pts.length; i++) { var dd = (pts[i][0] - x) * (pts[i][0] - x) + (pts[i][1] - y) * (pts[i][1] - y); if (dd < bd) { bd = dd; best = i; } }
      if (best >= 0) pts.splice(best, 1); else return;
    } else {
      if (pts.length >= 300) { setStatus('bad', 'That is the most points the lab will hold (300), to keep every step quick.'); return; }
      pts.push([clamp(x, -EXT + 0.02, EXT - 0.02), clamp(y, -EXT + 0.02, EXT - 0.02), mode === 'B' ? 1 : -1]);
    }
    S.data = pointsToData(pts); S.test = null; S.ptOut = null; S.dirtyPics = true; S.needDraw = true; S.shDirty = true; S.verdict = null;
    if (S.net.ws) S.net.ws = null;
    fieldCaption();
    for (var q = 0; q < App.onData.length; q++) App.onData[q]();
  }
  function bindField() {
    var cv = $('field'), down = false, last = null;
    cv.addEventListener('pointerdown', function (e) {
      if (S.dataset !== 'draw') return;
      down = true; try { cv.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      var p = evtToPlane(e); last = p; editPoints(p[0], p[1], S.brush); e.preventDefault();
    });
    cv.addEventListener('pointermove', function (e) {
      var p = evtToPlane(e);
      if (S.dataset === 'draw') { S.hover = p; S.needDraw = true; }
      if (down && S.dataset === 'draw') { var dx = p[0] - last[0], dy = p[1] - last[1]; if (dx * dx + dy * dy > 0.0036) { last = p; editPoints(p[0], p[1], S.brush); } }
    });
    cv.addEventListener('pointerleave', function () { S.hover = null; S.needDraw = true; });
    var up = function () { down = false; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    var cur = [0, 0];
    cv.addEventListener('keydown', function (e) {
      if (S.dataset !== 'draw') return;
      var stepk = 0.06, used = true;
      if (e.key === 'ArrowLeft') cur[0] -= stepk; else if (e.key === 'ArrowRight') cur[0] += stepk; else if (e.key === 'ArrowUp') cur[1] += stepk; else if (e.key === 'ArrowDown') cur[1] -= stepk;
      else if (e.key === 'Enter' || e.key === ' ') editPoints(cur[0], cur[1], S.brush);
      else if (e.key === 'Delete' || e.key === 'Backspace') editPoints(cur[0], cur[1], 'erase');
      else used = false;
      if (used) { cur[0] = clamp(cur[0], -1.2, 1.2); cur[1] = clamp(cur[1], -1.2, 1.2); S.hover = cur.slice(); S.needDraw = true; e.preventDefault(); }
    });
    var br = $('drawTools').querySelectorAll('button[data-brush]');
    for (var i = 0; i < br.length; i++) br[i].addEventListener('click', function () {
      S.brush = this.getAttribute('data-brush');
      var all = $('drawTools').querySelectorAll('button[data-brush]');
      for (var k = 0; k < all.length; k++) all[k].setAttribute('aria-pressed', all[k] === this ? 'true' : 'false');
    });
    $('clearPts').addEventListener('click', function () { S.drawPts = []; S.data = pointsToData([]); S.ptOut = null; S.dirtyPics = true; S.needDraw = true; fieldCaption(); });
  }
  function bindNet() {
    var cv = $('net');
    cv.addEventListener('click', function (e) { var r = cv.getBoundingClientRect(); selectNodeAt(e.clientX - r.left, e.clientY - r.top); S.needDraw = true; });
  }

  // ---------------------------------------------------------------- the lottery: 24 starts
  var sheet = { running: false, cur: null, idx: 0, results: [], result: null, cells: null, cfg: null, off: null };
  var sheetCv = null, sheetLayout = null;
  function sheetGeom(w) {
    var cols = w >= 760 ? 8 : 6, rows = NSHEET / cols, gap = w >= 760 ? 10 : 6, cell = (w - gap * (cols - 1)) / cols;
    return { cols: cols, rows: rows, gap: gap, cell: cell, h: rows * cell + (rows - 1) * gap };
  }
  function clearSheetCanvas() { sheet.results = []; sheet.idx = 0; sheet.cells = null; drawSheet(); }
  function startSheet() {
    if (sheet.running) return;
    App.pause();
    var d = S.data;
    if (!bothClasses(d)) { setStatus('bad', 'Draw at least two points of each colour first.'); return; }
    sheet.cfg = { data: d, test: S.test, width: S.width, depth: S.depth, act: S.act, lr: S.lr, dataset: S.dataset, thr: thresholdFor(), key: [S.dataset, S.width, S.depth, S.act, S.lr, d.n].join('|') };
    sheet.running = true; sheet.cur = null; sheet.idx = 0; sheet.results = []; sheet.result = null; sheet.cells = [];
    updateTrainButton();
    $('sheetGo').hidden = true; $('sheetStop').hidden = false; $('sheetProg').hidden = false; $('sheetBar').style.width = '0%';
    $('verdict').innerHTML = ''; $('sheetTitle').textContent = 'Running 24 starts of ' + S.width + ' × ' + S.depth + ' ' + (S.act === 'relu' ? 'ReLU' : S.act) + ' on ' + DS_NAME[S.dataset] + '…';
    drawSheet();
  }
  function cancelSheet() {
    sheet.running = false; sheet.cur = null; $('sheetGo').hidden = false; $('sheetStop').hidden = true; $('sheetProg').hidden = true; updateTrainButton();
    $('sheetTitle').textContent = 'Cancelled after ' + sheet.results.length + ' of ' + NSHEET + ' starts';
  }
  function sheetTick(ms) {
    var t0 = performance.now(), c = sheet.cfg;
    while (sheet.running && performance.now() - t0 < ms) {
      if (!sheet.cur) {
        if (sheet.idx >= NSHEET) { finishSheet(); return; }
        sheet.cur = NN.makeRunner({ data: c.data, test: c.test, width: c.width, depth: c.depth, act: c.act, lr: c.lr, steps: BUDGET, seed: sheet.idx + 1 });
      }
      sheet.cur.advance(12);
      if (sheet.cur.done) {
        var r = sheet.cur.result(), pic = null;
        if (!r.diverged) pic = Float32Array.from(NN.gridPictures(r.net, TG, EXT).out);
        sheet.results.push({ seed: sheet.idx + 1, ok: !r.diverged && r.trainAcc >= c.thr, div: r.diverged, acc: r.trainAcc, test: r.testAcc, pic: pic });
        sheet.cur = null; sheet.idx++;
        $('sheetBar').style.width = (100 * sheet.idx / NSHEET) + '%';
        drawSheet();
      }
    }
  }
  function drawSheet() {
    var cv = $('sheet'); if (!S.fieldD) return;
    var w0 = cv.getBoundingClientRect().width || 600, geo = sheetGeom(w0), f = fit(cv, Math.round(geo.h)), ctx = f.ctx, w = f.w;
    geo = sheetGeom(w); ctx.clearRect(0, 0, w, geo.h);
    var off = sheet.off || (sheet.off = makeOff(TG)), n = sheet.results.length;
    for (var i = 0; i < NSHEET; i++) {
      var cx = (i % geo.cols) * (geo.cell + geo.gap), cy = Math.floor(i / geo.cols) * (geo.cell + geo.gap), r = sheet.results[i];
      ctx.save(); rr(ctx, cx, cy, geo.cell, geo.cell, 10); ctx.clip();
      if (r && r.pic) { paintGrid(off, r.pic, TG); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(off, cx, cy, geo.cell, geo.cell); }
      else if (r && r.div) { ctx.fillStyle = C.panel2; ctx.fillRect(cx, cy, geo.cell, geo.cell); ctx.strokeStyle = C.bad; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx + 12, cy + 12); ctx.lineTo(cx + geo.cell - 12, cy + geo.cell - 12); ctx.moveTo(cx + geo.cell - 12, cy + 12); ctx.lineTo(cx + 12, cy + geo.cell - 12); ctx.stroke(); }
      else { ctx.fillStyle = C.panel2; ctx.fillRect(cx, cy, geo.cell, geo.cell); if (sheet.running && i === n) { var pr = sheet.cur ? sheet.cur.k / BUDGET : 0; ctx.fillStyle = C.rule; ctx.fillRect(cx, cy + geo.cell - 4, geo.cell * pr, 4); } }
      ctx.restore();
      rr(ctx, cx + 0.5, cy + 0.5, geo.cell - 1, geo.cell - 1, 10); ctx.lineWidth = r ? 2.5 : 1; ctx.strokeStyle = r ? (r.ok ? C.good : r.div ? C.bad : C.muted) : C.rule; ctx.stroke();
      if (r) {
        var lab = r.div ? 'blew up' : pct(r.acc);
        ctx.font = '700 ' + (geo.cell > 90 ? 12 : 10) + 'px ui-monospace, Menlo, Consolas, monospace'; ctx.textAlign = 'left';
        var tw = ctx.measureText(lab).width + 8;
        ctx.fillStyle = 'rgba(8,8,20,.72)'; rr(ctx, cx + 5, cy + geo.cell - 20, tw, 15, 7); ctx.fill();
        ctx.fillStyle = r.ok ? '#79f0b5' : r.div ? '#ff9a9a' : '#e9ecf8'; ctx.fillText(lab, cx + 9, cy + geo.cell - 9);
      }
    }
  }
  function redrawSheet() { drawSheet(); }
  var BUCKETS = [[0, 2, 'almost none'], [3, 8, 'a few'], [9, 15, 'about half'], [16, 21, 'most'], [22, 24, 'nearly all']];
  function finishSheet() {
    sheet.running = false; $('sheetGo').hidden = false; $('sheetStop').hidden = true; $('sheetProg').hidden = true; updateTrainButton();
    var res = sheet.results, k = 0, dv = 0, best = 0, i;
    for (i = 0; i < res.length; i++) { if (res[i].ok) k++; if (res[i].div) dv++; else if (res[i].acc > best && !res[i].ok) best = res[i].acc; }
    var ci = NN.wilson(k, res.length), bucket = 0;
    for (i = 0; i < BUCKETS.length; i++) if (k >= BUCKETS[i][0] && k <= BUCKETS[i][1]) bucket = i;
    sheet.result = { k: k, n: res.length, div: dv, ci: ci, bucket: bucket };
    var c = sheet.cfg, html = '<p class="big">' + k + ' of ' + res.length + ' starts learned it.</p>';
    html += '<p>That is ' + pct(k / res.length) + ', and with only ' + res.length + ' starts the 95% interval is ' + pct(ci[0]) + ' to ' + pct(ci[1]) + '. ';
    if (dv) html += dv + ' blew up (the loss left the finite range). ';
    var short = res.length - k - dv;
    if (short > 0) html += short + ' ended short of ' + pct(c.thr) + (best ? ' (the best of those reached ' + pct(best) + ')' : '') + '. ';
    html += 'All ' + res.length + ' are the same network on the same points; only the random numbers they started from differ.</p>';
    if (S.guess >= 0) {
      var gb = BUCKETS[S.guess], hit = S.guess === bucket, near = Math.abs(S.guess - bucket) === 1;
      html += '<p>You guessed <b>' + gb[2] + '</b> (' + gb[0] + '&ndash;' + gb[1] + '). The answer, ' + k + ', falls in <b>' + BUCKETS[bucket][2] + '</b>: ' + (hit ? 'you called it.' : near ? 'one bucket away.' : 'not close, and that is how this is learned.') + '</p>';
      safe(function () {
        var t = JSON.parse(localStorage.getItem('manystarts.tally') || '{"n":0,"hit":0}'); t.n++; if (hit) t.hit++;
        localStorage.setItem('manystarts.tally', JSON.stringify(t));
        html += '<p class="hint">Across your guesses here you have called the right bucket ' + t.hit + ' time' + (t.hit === 1 ? '' : 's') + ' in ' + t.n + '.</p>';
      });
    }
    var cell = mapCellFor(c);
    if (cell) html += '<p class="hint">The odds map below has this exact setting: ' + cell + '</p>';
    $('sheetTitle').textContent = k + ' of ' + res.length + ' learned it';
    $('verdict').innerHTML = html;
  }
  function mapCellFor(c) {
    if (!ODDS || c.dataset === 'iris' || c.dataset === 'draw' || c.dataset === 'xor' || c.depth !== 2) return '';
    var key = c.dataset + '_' + c.act, m = ODDS.maps[key]; if (!m) return '';
    var wi = m.widths.indexOf(c.width), li = -1;
    for (var i = 0; i < m.lrs.length; i++) if (Math.abs(Math.log(m.lrs[i] / c.lr)) < 0.02) li = i;
    if (wi < 0 || li < 0) return '';
    var s = m.cells[wi][li], k = 0, x = 0; for (var q = 0; q < s.length; q++) { if (s[q] === '1') k++; if (s[q] === 'x') x++; }
    return 'width ' + c.width + ', learning rate ' + fmtSig(c.lr) + ': ' + k + ' of ' + s.length + ' learned it over seeds 1&ndash;' + s.length + (x ? ' (' + x + ' blew up)' : '') + '.';
  }

  // ---------------------------------------------------------------- the odds map
  var map = { key: 'spiral_tanh', sel: [2, 3], ceil: {}, live: null };
  var mapGeom = null;
  function drawMapSoon() { if (ODDS) drawMap(); }
  function drawMap() {
    var cv = $('map'), m = ODDS && ODDS.maps[map.key]; if (!m) return;
    var wcss = cv.getBoundingClientRect().width || 600, nW = m.widths.length, nL = m.lrs.length;
    var padL = 46, padB = 40, padT = 8, padR = 6, cw = (wcss - padL - padR) / nL, ch = clamp(cw * 0.62, 30, 52);
    var h = Math.round(padT + nW * ch + padB), f = fit(cv, h), ctx = f.ctx, w = f.w;
    cw = (w - padL - padR) / nL;
    ctx.clearRect(0, 0, w, h);
    mapGeom = { padL: padL, padT: padT, cw: cw, ch: ch, nW: nW, nL: nL };
    var dark = C.theme === 'dark', i, j;
    ctx.font = '600 12px ui-monospace, Menlo, Consolas, monospace'; ctx.textBaseline = 'middle';
    for (j = 0; j < nW; j++) {
      ctx.fillStyle = C.muted; ctx.textAlign = 'right'; ctx.fillText(String(m.widths[j]), padL - 8, padT + (j + 0.5) * ch);
      for (i = 0; i < nL; i++) {
        var s = m.cells[j][i], k = 0, x = 0, q;
        for (q = 0; q < s.length; q++) { if (s[q] === '1') k++; else if (s[q] === 'x') x++; }
        var p = k / s.length, px = padL + i * cw, py = padT + j * ch;
        // learned share: from the panel colour to the class-B colour
        var v = -0.02 + 1.62 * p; // palette: 0 = neutral ... 1.6 = bright blue
        ctx.fillStyle = rgbOf(v); ctx.fillRect(px + 1, py + 1, cw - 2, ch - 2);
        if (x > 0) {
          ctx.save(); ctx.beginPath(); ctx.rect(px + 1, py + 1, cw - 2, ch - 2); ctx.clip();
          ctx.globalAlpha = 0.25 + 0.65 * (x / s.length); ctx.strokeStyle = dark ? '#ff6b6b' : '#c43a3a'; ctx.lineWidth = 2;
          ctx.beginPath(); for (var t = -ch; t < cw + ch; t += 7) { ctx.moveTo(px + t, py + ch); ctx.lineTo(px + t + ch, py); } ctx.stroke(); ctx.restore(); ctx.globalAlpha = 1;
        }
        if (cw > 38) {
          ctx.textAlign = 'center'; ctx.fillStyle = p > 0.55 ? (dark ? '#06101f' : '#ffffff') : C.ink; ctx.font = '700 ' + (cw > 60 ? 13 : 11) + 'px ui-monospace, Menlo, Consolas, monospace';
          ctx.fillText(String(k), px + cw / 2, py + ch / 2);
        }
      }
    }
    ctx.textAlign = 'center'; ctx.font = '600 11px ui-monospace, Menlo, Consolas, monospace';
    for (i = 0; i < nL; i++) { ctx.fillStyle = C.muted; ctx.fillText(String(m.lrs[i]), padL + (i + 0.5) * cw, padT + nW * ch + 12); }
    ctx.fillStyle = C.muted; ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('learning rate (each column twice the last)', padL + (nL * cw) / 2, padT + nW * ch + 30);
    ctx.save(); ctx.translate(11, padT + nW * ch / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('neurons per layer', 0, 0); ctx.restore();
    // the median ceiling at the start
    var cc = map.ceil[map.key];
    if (cc) {
      ctx.save(); ctx.setLineDash([5, 4]); ctx.lineWidth = 2; ctx.strokeStyle = dark ? '#ffffff' : '#1c1a2b'; ctx.beginPath();
      var started = false;
      for (j = 0; j < nW; j++) {
        if (cc[j] === undefined) continue;
        var lx = padL + (Math.log2(cc[j] / m.lrs[0]) + 0.5) * cw, ly = padT + (j + 0.5) * ch;
        if (lx < padL) lx = padL; if (lx > w - padR) lx = w - padR;
        if (started) ctx.lineTo(lx, ly); else { ctx.moveTo(lx, ly); started = true; }
      }
      ctx.stroke(); ctx.restore();
    }
    // the current lab setting and the selection
    var lj = m.widths.indexOf(S.width), liIdx = -1;
    for (i = 0; i < nL; i++) if (Math.abs(Math.log(m.lrs[i] / S.lr)) < 0.02) liIdx = i;
    if (lj >= 0 && liIdx >= 0 && S.depth === 2 && (S.dataset + '_' + S.act) === map.key) {
      ctx.strokeStyle = C.accent; ctx.lineWidth = 2; ctx.setLineDash([3, 3]); ctx.strokeRect(padL + liIdx * cw + 3, padT + lj * ch + 3, cw - 6, ch - 6); ctx.setLineDash([]);
    }
    var sj = map.sel[0], si = map.sel[1];
    ctx.strokeStyle = dark ? '#ffffff' : '#1c1a2b'; ctx.lineWidth = 2.5; ctx.strokeRect(padL + si * cw + 1, padT + sj * ch + 1, cw - 2, ch - 2);
  }
  function describeCell() {
    var m = ODDS && ODDS.maps[map.key]; if (!m) return;
    var j = map.sel[0], i = map.sel[1], s = (map.live && map.live.j === j && map.live.i === i && map.live.str) || m.cells[j][i], k = 0, x = 0, q;
    for (q = 0; q < s.length; q++) { if (s[q] === '1') k++; else if (s[q] === 'x') x++; }
    var ci = NN.wilson(k, s.length), strip = '';
    for (q = 0; q < s.length; q++) strip += '<i class="' + (s[q] === '1' ? 'o1' : s[q] === 'x' ? 'ox' : '') + '" title="seed ' + (q + 1) + '"></i>';
    var wd = m.widths[j], lr = m.lrs[i];
    var html = '<p><b>' + wd + ' neurons per layer, learning rate ' + lr + ':</b> ' + k + ' of ' + s.length + ' learned it (' + pct(k / s.length) + '; 95% interval ' + pct(ci[0]) + ' to ' + pct(ci[1]) + ')' + (x ? ', ' + x + ' blew up' : '') + ', ' + (s.length - k - x) + ' ended short.</p>';
    html += '<div class="strip" aria-label="Outcome of each seed: green learned, red blew up, grey ended short">' + strip + '</div>';
    html += '<div class="btnrow"><button type="button" class="btn small" id="cellRun">Run these 40 here</button><button type="button" class="btn small" id="cellLoad">Put this setting in the lab</button> <span id="cellRunOut" class="hint"></span></div>';
    $('cellDetail').innerHTML = html;
    $('cellRun').addEventListener('click', runCellLive);
    $('cellLoad').addEventListener('click', function () {
      var parts = map.key.split('_');
      App.setSetting({ dataset: parts[0], act: parts[1], width: wd, depth: 2, lr: lr, seed: 1 });
      $('lab').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    });
    if (map.live && map.live.out && map.live.j === j && map.live.i === i) $('cellRunOut').innerHTML = map.live.out;
  }
  var cellJob = null;
  function runCellLive() {
    var m = ODDS.maps[map.key], j = map.sel[0], i = map.sel[1], parts = map.key.split('_');
    if (cellJob) return;
    var data = NN.makeData(parts[0], ODDS.n, ODDS.dataSeed), seed = 1, str = '', out = $('cellRunOut'), btn = $('cellRun'); btn.disabled = true;
    cellJob = { j: j, i: i };
    function tick() {
      if (!cellJob || cellJob.j !== j || cellJob.i !== i) { cellJob = null; return; }
      var t0 = performance.now();
      while (seed <= ODDS.seeds && performance.now() - t0 < 10) {
        var r = NN.makeRunner({ data: data, test: null, width: m.widths[j], depth: 2, act: parts[1], lr: m.lrs[i], steps: ODDS.steps, seed: seed });
        r.advance(ODDS.steps); var res = r.result();
        str += res.diverged ? 'x' : res.trainAcc >= ODDS.thr ? '1' : '0'; seed++;
      }
      if (seed <= ODDS.seeds) { out.textContent = 'running ' + (seed - 1) + ' of ' + ODDS.seeds + '…'; window.setTimeout(tick, 0); return; }
      cellJob = null;
      var same = str === m.cells[j][i];
      map.live = { j: j, i: i, str: str, out: same ? '<span class="ok">Identical to the bundled result, seed for seed.</span>' : '<span class="no">Differs from the bundled result in this browser (see the README). Single seeds in the high-rate cells hang on the last bit of rounding, so another engine can differ seed by seed while the cell\u2019s share stays about the same.</span>' };
      describeCell();
    }
    tick();
  }
  function bindSheetMap() {
    $('sheetGo').addEventListener('click', function () { clearPrediction(true); startSheet(); });
    $('sheetStop').addEventListener('click', cancelSheet);
    var cv = $('map');
    function pick(e) {
      if (!mapGeom) return; var r = cv.getBoundingClientRect(), x = e.clientX - r.left - mapGeom.padL, y = e.clientY - r.top - mapGeom.padT;
      var i = Math.floor(x / mapGeom.cw), j = Math.floor(y / mapGeom.ch);
      if (i >= 0 && i < mapGeom.nL && j >= 0 && j < mapGeom.nW) { map.sel = [j, i]; map.live = null; drawMap(); describeCell(); }
    }
    cv.addEventListener('click', pick);
    cv.addEventListener('keydown', function (e) {
      if (!mapGeom) return; var d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
      if (!d) return; e.preventDefault();
      map.sel = [clamp(map.sel[0] + d[0], 0, mapGeom.nW - 1), clamp(map.sel[1] + d[1], 0, mapGeom.nL - 1)]; map.live = null; drawMap(); describeCell();
    });
    var chips = $('mapSel').querySelectorAll('button');
    for (var i = 0; i < chips.length; i++) chips[i].addEventListener('click', function () {
      map.key = this.getAttribute('data-map'); setRadio('mapSel', 'data-map', map.key); map.live = null; drawMap(); describeCell(); computeCeilings();
    });
    window.addEventListener('resize', function () { drawMap(); drawSheet(); });
  }
  // median 2/lambda at the start, per width, for the map being shown (20 seeds each; a width at a time, so the page stays responsive)
  function computeCeilings() {
    var key = map.key, m = ODDS && ODDS.maps[key]; if (!m || map.ceil[key] && map.ceil[key].done) return;
    var parts = key.split('_'), data = NN.makeData(parts[0], ODDS.n, ODDS.dataSeed), arr = [], j = 0;
    map.ceil[key] = arr;
    function one() {
      if (map.key !== key && false) return;
      if (j >= m.widths.length) { arr.done = true; drawMap(); return; }
      var lam = [];
      for (var seed = 1; seed <= 20; seed++) { var net = NN.create({ width: m.widths[j], depth: 2, act: parts[1], seed: seed }); lam.push(NN.sharpness(net, data.X, data.y, data.n, { steps: 16 }).lambda); }
      lam.sort(function (a, b) { return a - b; });
      arr[j] = 2 / (0.5 * (lam[9] + lam[10])); j++;
      drawMap(); window.setTimeout(one, 0);
    }
    window.setTimeout(one, 30);
  }

  // ---------------------------------------------------------------- start
  function init() {
    var saved = safe(function () { return localStorage.getItem('manystarts.theme'); });
    if (saved === 'dark' || saved === 'light') document.documentElement.setAttribute('data-theme', saved);
    readColors();
    // a few settings can be given in the address: ?ds=moons&w=6&d=2&act=relu&lr=0.1&seed=3
    var q = new URLSearchParams(window.location.search || ''), urlNotes = [];
    // an explicit list, not DS_NAME[...]: ?ds=constructor or ?ds=toString would find an inherited property and leave no data set
    if (q.get('ds') !== null) {
      if (Object.prototype.hasOwnProperty.call(DS_NAME, q.get('ds'))) S.dataset = q.get('ds') === 'draw' ? 'spiral' : q.get('ds');
      else urlNotes.push('there is no data set called \u201c' + escapeText(q.get('ds')) + '\u201d (use circles, moons, spiral, xor or iris), so the spiral is shown');
    }
    function limited(name, label, lo, hi, round, positive) {
      var raw = q.get(name); if (!raw) return null;
      var v = +raw, c;
      if (!isFinite(v) || (positive && v <= 0)) { urlNotes.push(label + ' \u201c' + escapeText(raw) + '\u201d is not usable, so the default is kept'); return null; }
      if (round) v = Math.round(v);
      c = clamp(v, lo, hi);
      function nice(x) { return String(round ? x : Number(x.toPrecision(2))); }
      if (c !== v) urlNotes.push(label + ' ' + escapeText(raw) + ' is outside ' + nice(lo) + ' to ' + nice(hi) + ', so ' + nice(c) + ' is used');
      return c;
    }
    var qw = limited('w', 'the number of neurons', 1, 12, true); if (qw !== null) S.width = qw;
    var qd = limited('d', 'the number of layers', 1, 4, true); if (qd !== null) S.depth = qd;
    if (['tanh', 'relu', 'sigmoid'].indexOf(q.get('act')) >= 0) S.act = q.get('act');
    var qlr = limited('lr', 'the learning rate', Math.pow(10, -2.5), Math.pow(10, 0.5), false, true); if (qlr !== null) S.lr = qlr;
    var qs = limited('seed', 'the seed', 1, 9999, true); if (qs !== null) S.seed = qs;
    loadData(); fieldCaption();
    resetNet();
    changeSetup('lr');
    if (urlNotes.length) setStatus('info', '<b>About the address:</b> ' + urlNotes.join('; ') + '.');
    S.speed = reduce ? 2500 : 250;
    setRadio('speed', 'data-sp', reduce ? 250 : 250);
    bindControls();
    updateTrainButton();
    updatePics(); S.fieldD.set(S.pics.out);
    ensureDisplay(); govAll(1);
    describeSel();
    if (ODDS) { drawMap(); describeCell(); window.setTimeout(computeCeilings, 400); }
    drawSheet();
    S.needDraw = true;
    window.requestAnimationFrame(frame);
    S.touched = !!(window.location.search && window.location.search.length > 1); S.demo = false; // a link with settings in it is not given a preview
    window.setTimeout(startDemo, 900);
  }
  App.init = init;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
