/*
 * extras.js: the slow-motion walk, the ceiling panels, the checks, the self-test and the limits text. Everything here reads
 * the same network as the lab (App.S.net) and uses nn.js for every number it shows.
 */
(function () {
  'use strict';
  var App = window.App;
  if (!App) return;
  var NN = App.NN, S = App.S, $ = App.$, fmt = App.fmt, fmtSig = App.fmtSig, clamp = App.clamp, C = App.C;
  var reduce = function () { return App.reduce; };
  function pct(x) { return (100 * x).toFixed(0) + '%'; }
  function later(fn, ms) { window.setTimeout(fn, ms || 0); }

  // ================================================================== the slow-motion walk
  var W = { stage: 0, anim: 1, pt: 0, play: false, playT: 0, snap: null, net: null, tr: null, gB: null, lossB: 0, after: null, lossA: 0, drop1: 0, edge: -1, contrib: null, fb: null, fa: null, stamp: -1, key: '' };
  var STAGES = 5;

  function walkKey() { return [S.width, S.depth, S.act, S.seed, S.dataset, S.data.n, S.lr].join('|'); }
  function walkPrepare() {
    var d = S.data; if (d.n < 2) { W.net = null; return; }
    W.pt = clamp(W.pt, 0, d.n - 1);
    W.net = NN.clone(S.net); W.stamp = S.step; W.key = walkKey();
    var net = W.net, x = [d.X[2 * W.pt], d.X[2 * W.pt + 1]];
    W.tr = NN.traceOne(net, x, d.y[W.pt]);
    W.gB = new Float64Array(net.p.length);
    W.lossB = NN.lossGrad(net, d.X, d.y, d.n, W.gB);
    W.after = NN.clone(net);
    var g2 = 0, i;
    for (i = 0; i < net.p.length; i++) { W.after.p[i] -= S.lr * W.gB[i]; g2 += W.gB[i] * W.gB[i]; }
    W.lossA = NN.lossOnly(W.after, d.X, d.y, d.n);
    W.drop1 = S.lr * g2; W.g2 = g2;
    var best = 0, bm = 0;
    for (i = 0; i < net.p.length; i++) { var m = Math.abs(W.gB[i]); if (m > bm && isWeightIndex(net, i)) { bm = m; best = i; } }
    W.edge = best;
    W.contrib = new Float64Array(d.n);
    for (var q = 0; q < d.n; q++) W.contrib[q] = NN.traceOne(net, [d.X[2 * q], d.X[2 * q + 1]], d.y[q]).gw[best];
    W.fb = Float32Array.from(NN.gridPictures(net, 40, App.EXT).out); W.fieldDirty = true; if (!W.disp || W.disp.length !== W.fb.length) W.disp = null;
    W.fa = Float32Array.from(NN.gridPictures(W.after, 40, App.EXT).out);
    W.maxGw = 0; W.maxGB = 0; W.maxDelta = 0;
    for (i = 0; i < net.p.length; i++) { W.maxGw = Math.max(W.maxGw, Math.abs(W.tr.gw[i])); W.maxGB = Math.max(W.maxGB, Math.abs(W.gB[i])); }
    W.maxGw = W.maxGw || 1; W.maxGB = W.maxGB || 1;
    W.maxDz = 1e-12; for (var l = 1; l < W.tr.dz.length; l++) for (i = 0; i < W.tr.dz[l].length; i++) W.maxDz = Math.max(W.maxDz, Math.abs(W.tr.dz[l][i]));
  }
  function isWeightIndex(net, idx) { for (var l = 0; l < net.layers.length; l++) { var L = net.layers[l]; if (idx >= L.wOff && idx < L.bOff) return true; } return false; }
  function locate(net, idx) { // which edge a parameter index is
    for (var l = 0; l < net.layers.length; l++) { var L = net.layers[l]; if (idx >= L.wOff && idx < L.bOff) { var o = idx - L.wOff; return { l: l, j: Math.floor(o / L.fin), i: o % L.fin, bias: false }; } if (idx >= L.bOff && idx < L.bOff + L.fout) return { l: l, j: idx - L.bOff, i: -1, bias: true }; }
    return null;
  }
  function ensureWalk() { if (!W.net || W.key !== walkKey() || W.stamp !== S.step) walkPrepare(); }
  function a2v(a, act) { return act === 'tanh' ? a : act === 'sigmoid' ? 2 * a - 1 : Math.min(a, 1.5); }

  var lastStageAt = -1e9;
  function goStage(st, instant) {
    var nowS = performance.now(); if (nowS - lastStageAt < 220) return; lastStageAt = nowS; // stage changes repaint the network: at most about four a second
    App.pause(); W.play = false; $('wPlay').setAttribute('aria-pressed', 'false'); $('wPlay').textContent = 'Play';
    ensureWalk();
    W.stage = clamp(st, 0, STAGES - 1); W.anim = (reduce() || instant) ? 1 : 0;
    walkText(); drawWalk(); stagePills();
  }
  function stagePills() {
    var bs = $('stages').querySelectorAll('button');
    for (var i = 0; i < bs.length; i++) { if (i === W.stage) bs[i].setAttribute('aria-current', 'step'); else bs[i].removeAttribute('aria-current'); bs[i].className = i < W.stage ? 'done' : ''; }
    $('wBack').disabled = W.stage === 0; $('wNext').disabled = W.stage === STAGES - 1;
  }
  function walkText() {
    var el = $('walkText'), d = S.data;
    if (!W.net) { el.innerHTML = '<p>Add some points first.</p>'; return; }
    var tr = W.tr, x1 = d.X[2 * W.pt], x2 = d.X[2 * W.pt + 1], y = d.y[W.pt], f = tr.out, e = tr.err, cls = y > 0 ? 'B' : 'A';
    var N = '<span class="num">', E = '</span>', act = S.act === 'relu' ? 'ReLU' : S.act, html = '';
    $('ptLabel').textContent = 'point ' + (W.pt + 1) + ' of ' + d.n + ' (class ' + cls + ')';
    $('snapNote').textContent = 'network as it was at step ' + W.stamp.toLocaleString() + (S.running ? ' (updates when you pause)' : '');
    if (W.stage === 0) {
      html = '<h3>1 &middot; Forward: the point goes in</h3><p>Point ' + (W.pt + 1) + ' is at (' + N + fmt(x1) + ', ' + fmt(x2) + E + ') and belongs to class ' + cls + ', which the network should answer with ' + N + fmt(y, 0) + E + '. Each neuron multiplies what it receives by its weights, adds its bias, and squashes the total with ' + act + '; its output goes to the next layer. Neuron colour is its output: blue is high, orange is low.</p>' +
        '<p>The last neuron has no squashing. It says ' + N + 'f = ' + fmt(f) + E + (Math.abs(f - y) < 0.3 ? ': close to the target.' : (f * y > 0 ? ': on the right side, but not close.' : ': on the wrong side.')) + '</p>';
    } else if (W.stage === 1) {
      html = '<h3>2 &middot; Loss: how wrong is it?</h3><p>The error for this point is e = f &minus; y = ' + N + fmt(f) + ' &minus; (' + fmt(y, 0) + ') = ' + fmt(e) + E + '. Its loss is the square of that, halved:</p><div class="eq">&ell; = &frac12;e&sup2; = ' + fmt(tr.loss, 3) + '</div>' +
        '<p>Training cares about all ' + d.n + ' points at once. Their average is the number on the loss curve: <span class="num">L = ' + fmt(W.lossB, 3) + '</span>. Squaring means big errors count far more than small ones.</p>';
    } else if (W.stage === 2) {
      var w = locate(W.net, W.edge);
      html = '<h3>3 &middot; Backward: who is to blame?</h3><p>Start at the answer, where the blame is simply e = ' + N + fmt(e) + E + '. Each neuron then asks how much it contributed: its blame is the sum of (weight &times; blame of the neuron it feeds), times how steeply its own squashing was changing, which is the chain rule applied one layer at a time. The blame on a weight is its neuron&rsquo;s blame times the output of the neuron it comes from.</p>' +
        '<p>Colours show which way each quantity wants to move: <b style="color:var(--b)">blue</b> up, <b style="color:var(--a)">orange</b> down. Thickness is how strongly. This is only point ' + (W.pt + 1) + '&rsquo;s opinion; the next step averages everyone&rsquo;s.</p>';
    } else if (W.stage === 3) {
      var mean = 0; for (var q = 0; q < d.n; q++) mean += W.contrib[q]; mean /= d.n;
      html = '<h3>4 &middot; Average: every point votes</h3><p>The loss is an average over all ' + d.n + ' points, so its gradient is the average of all ' + d.n + ' gradients. The strip below shows the one weight with the largest gradient: each bar is one point&rsquo;s push on it, and the dashed line, ' + N + fmt(mean, 4) + E + ', is their mean and the weight&rsquo;s share of the real gradient. (This is checked in the tests: the mean of the separately computed per-point gradients equals the batch gradient to 14 digits.)</p>';
    } else {
      html = '<h3>5 &middot; Update: step downhill</h3><p>Every weight moves against its gradient by the learning rate: <span class="num">w &larr; w &minus; &eta; &middot; g</span>, here &eta; = ' + N + fmtSig(S.lr) + E + '. Lines show how much each weight moves; the small picture shows the decision boundary before (solid) and after (dashed).</p>' +
        '<p>Loss before <span class="num">' + fmt(W.lossB, 4) + '</span>, after <span class="num">' + fmt(W.lossA, 4) + '</span>. The first-order rule says a small step lowers the loss by &eta;|g|&sup2; = <span class="num">' + fmtSig(W.drop1) + '</span>; it actually fell by <span class="num">' + fmtSig(W.lossB - W.lossA) + '</span>. The difference is curvature, and it is what the ceiling is about.</p>' + (W.lossB - W.lossA < 1e-3 * W.lossB ? '<p class="hint">This step is tiny because the network has nearly settled. <button type="button" class="linkbtn" id="wFresh">Start again from fresh weights</button> to see a bigger one.</p>' : '');
    }
    el.innerHTML = html;
    var fr = $('wFresh'); if (fr) fr.addEventListener('click', function () { App.resetNet(); S.needDraw = true; later(function () { walkPrepare(); W.stage = 0; W.anim = reduce() ? 1 : 0; walkText(); drawWalk(); stagePills(); }, 30); });
  }

  var walkCv = null;
  function drawWalk() {
    var cv = $('walkNet'); if (!W.net) { var f0 = App.fit(cv, 120); f0.ctx.clearRect(0, 0, f0.w, 120); return; }
    var net = W.net, L = net.sizes.length, wCss = cv.getBoundingClientRect().width || 600, maxN = 0, i, j, l, k;
    for (i = 0; i < L; i++) maxN = Math.max(maxN, net.sizes[i]);
    var hNet = Math.round(clamp(wCss * 0.5, 250, 380)), strip = 92, f = App.fit(cv, hNet + strip), ctx = f.ctx, w = f.w, h = f.h;
    ctx.clearRect(0, 0, w, h);
    var padX = 46, padY = 18, r = clamp((hNet - 2 * padY) / maxN / 2 - 3, 7, 23), t = W.anim, st = W.stage, tr = W.tr, p = net.p, act = S.act;
    var pos = [];
    for (l = 0; l < L; l++) { var col = [], x = padX + (w - 2 * padX) * (L === 1 ? 0 : l / (L - 1)), tot = net.sizes[l] * 2 * r + (net.sizes[l] - 1) * 6, y0 = padY + (hNet - 2 * padY - tot) / 2; for (k = 0; k < net.sizes[l]; k++) col.push([x, y0 + r + k * (2 * r + 6)]); pos.push(col); }
    // how far the sweep has got: forward goes left to right in stage 0; backward goes right to left in stage 2
    var prog = st === 0 ? t * (L - 1) : st === 2 ? t * (L - 1) : 99;
    function layerAlpha(lay) { if (st === 0) return clamp(prog - lay + 0.6, 0, 1); if (st === 2) return clamp(prog - (L - 1 - lay) + 0.6, 0, 1); return 1; }
    var scale = 3.2 / Math.sqrt(Math.max(1, net.sizes[1] / 3));
    ctx.lineCap = 'round';
    // edges
    var maxD = 1e-12; if (st === 4) for (i = 0; i < p.length; i++) maxD = Math.max(maxD, Math.abs(W.gB[i]) * S.lr);
    for (l = 0; l < net.layers.length; l++) {
      var Ly = net.layers[l];
      for (j = 0; j < Ly.fout; j++) for (i = 0; i < Ly.fin; i++) {
        var idx = Ly.wOff + j * Ly.fin + i, wv = p[idx], a, wd, col2, al;
        if (st <= 1) { a = Math.abs(wv); col2 = wv >= 0 ? C.b : C.a; wd = clamp(0.35 + scale * a, 0.35, 6.5); al = (0.14 + 0.62 * Math.min(1, a / 1.4)) * Math.min(layerAlpha(l), layerAlpha(l + 1) + 0.3); }
        else {
          var gv; // signed "which way the weight wants to go" (minus the gradient), normalised
          if (st === 2) gv = -tr.gw[idx] / W.maxGw; else if (st === 3) gv = (-tr.gw[idx] / W.maxGw) * (1 - t) + (-W.gB[idx] / W.maxGB) * t; else gv = -W.gB[idx] * S.lr / maxD;
          col2 = gv >= 0 ? C.b : C.a; wd = clamp(0.35 + 5.5 * Math.abs(gv), 0.35, 6.5);
          al = (0.14 + 0.78 * Math.min(1, Math.abs(gv) * 1.2)) * (st === 2 ? Math.min(layerAlpha(l), layerAlpha(l + 1) + 0.3) : 1);
          if (st === 4) { // ghost of the old weight
            ctx.globalAlpha = 0.18; ctx.strokeStyle = C.muted; ctx.lineWidth = clamp(0.35 + scale * Math.abs(wv), 0.35, 6.5);
            ctx.beginPath(); ctx.moveTo(pos[l][i][0] + r, pos[l][i][1]); ctx.lineTo(pos[l + 1][j][0] - r, pos[l + 1][j][1]); ctx.stroke();
          }
        }
        ctx.globalAlpha = clamp(al, 0, 1); ctx.strokeStyle = col2; ctx.lineWidth = wd;
        ctx.beginPath(); ctx.moveTo(pos[l][i][0] + r, pos[l][i][1]); ctx.lineTo(pos[l + 1][j][0] - r, pos[l + 1][j][1]); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    // travelling pulses (not under reduced motion)
    if (!reduce() && (st === 0 || st === 2) && t < 1) {
      var lead = st === 0 ? prog : (L - 1) - prog, ll = Math.floor(lead), fr = lead - ll;
      if (ll >= 0 && ll < L - 1) {
        ctx.fillStyle = C.ink; ctx.globalAlpha = 0.9;
        for (j = 0; j < net.sizes[ll + 1]; j++) for (i = 0; i < net.sizes[ll]; i++) {
          if (net.sizes[ll] * net.sizes[ll + 1] > 60 && (i + j) % 3) continue;
          var ax = pos[ll][i][0] + r, ay = pos[ll][i][1], bx = pos[ll + 1][j][0] - r, by = pos[ll + 1][j][1], q = st === 0 ? fr : 1 - fr;
          ctx.beginPath(); ctx.arc(ax + (bx - ax) * q, ay + (by - ay) * q, 2.2, 0, 6.2832); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }
    // nodes
    var showNum = r >= 15;
    ctx.font = '700 ' + Math.round(clamp(r * 0.6, 9, 12)) + 'px ui-monospace, Menlo, Consolas, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (l = 0; l < L; l++) {
      var ala = layerAlpha(l);
      for (k = 0; k < net.sizes[l]; k++) {
        var val, label = null, v;
        if (l === 0) { val = tr.a[0][k]; v = clamp(val, -1.3, 1.3); label = fmt(val, 2); }
        else if (st === 2 || (st === 3 && t < 1)) {
          var dz = tr.dz[l][k]; v = clamp(-dz / W.maxDz, -1, 1) * 1.15; label = fmt(dz, 2);
          if (st === 3) { var av = a2v(tr.a[l][k], act), mixv = v * (1 - t) + av * t; v = mixv; label = null; }
        } else { val = tr.a[l][k]; v = l === L - 1 ? clamp(val, -1.4, 1.4) : a2v(val, act); label = fmt(val, 2); }
        ctx.globalAlpha = ala;
        ctx.beginPath(); ctx.arc(pos[l][k][0], pos[l][k][1], r, 0, 6.2832); ctx.fillStyle = App.rgbOf(v); ctx.fill();
        ctx.lineWidth = l === L - 1 ? 2.5 : 1.2; ctx.strokeStyle = l === L - 1 ? C.ink : C.rule; ctx.stroke();
        if (showNum && label !== null) { var rgbi = App.lutIdx(v) * 3, lum = (0.3 * App.LUT[rgbi] + 0.59 * App.LUT[rgbi + 1] + 0.11 * App.LUT[rgbi + 2]); ctx.fillStyle = lum > 140 ? '#10122a' : '#f3f5ff'; ctx.fillText(label, pos[l][k][0], pos[l][k][1] + 0.5); }
        ctx.globalAlpha = 1;
      }
    }
    // labels
    ctx.fillStyle = C.muted; ctx.font = '600 11px system-ui, sans-serif'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'center';
    ctx.fillText('x₁', pos[0][0][0], pos[0][0][1] - r - 5); ctx.fillText('x₂', pos[0][1][0], pos[0][1][1] + r + 14);
    var o = pos[L - 1][0];
    ctx.textAlign = 'center'; ctx.fillStyle = C.ink; ctx.font = '700 12px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('f = ' + fmt(tr.out), o[0], o[1] - r - 8);
    ctx.fillStyle = C.muted; ctx.fillText('target ' + fmt(S.data.y[W.pt], 0), o[0], o[1] + r + 17);
    if (st === 1 && t > 0.2) { ctx.strokeStyle = C.bad; ctx.lineWidth = 3; ctx.globalAlpha = clamp(t * 1.4, 0, 1); ctx.beginPath(); ctx.arc(o[0], o[1], r + 6, 0, 6.2832); ctx.stroke(); ctx.globalAlpha = 1; }
    if (st === 3 || st === 2) { // mark the heaviest weight
      var e = locate(net, W.edge);
      if (e && !e.bias) { var ex = (pos[e.l][e.i][0] + pos[e.l + 1][e.j][0]) / 2, ey = (pos[e.l][e.i][1] + pos[e.l + 1][e.j][1]) / 2; if (st === 3) { ctx.strokeStyle = C.accent; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(ex, ey, 8, 0, 6.2832); ctx.stroke(); } }
    }
    // the strip
    var sy = hNet + 4, sh = strip - 10;
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.font = '600 12px system-ui, sans-serif'; ctx.fillStyle = C.muted;
    if (st === 3) {
      var n = S.data.n, bw = Math.max(1, (w - 2 * padX) / n - 1), mid = sy + sh / 2, mx = 1e-12, mean2 = 0, q;
      for (q = 0; q < n; q++) { mx = Math.max(mx, Math.abs(W.contrib[q])); mean2 += W.contrib[q]; } mean2 /= n;
      ctx.fillText('one weight, ' + n + ' point' + (n === 1 ? '' : 's') + ': each bar is a point’s push on it (blue up, orange down)', padX, sy + 8);
      for (q = 0; q < n; q++) {
        var hv = -W.contrib[q] / mx * (sh / 2 - 14) * Math.min(1, t * 1.5 + 0.0), bx2 = padX + q * ((w - 2 * padX) / n);
        ctx.fillStyle = hv >= 0 ? C.b : C.a; ctx.globalAlpha = q === W.pt ? 1 : 0.75; ctx.fillRect(bx2, hv >= 0 ? mid - hv : mid, bw, Math.abs(hv) || 0.5);
        if (q === W.pt) { ctx.globalAlpha = 1; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.strokeRect(bx2 - 1, Math.min(mid - hv, mid) - 1, bw + 2, Math.abs(hv) + 2); }
      }
      ctx.globalAlpha = 1; ctx.setLineDash([5, 4]); ctx.strokeStyle = C.ink; ctx.lineWidth = 2; var my = mid + mean2 / mx * (sh / 2 - 14) * Math.min(1, t * 1.5); ctx.beginPath(); ctx.moveTo(padX, my); ctx.lineTo(w - padX, my); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = C.rule; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(padX, mid); ctx.lineTo(w - padX, mid); ctx.stroke();
    } else if (st === 4) {
      var lb = W.lossB, la = W.lossA + (lb - W.lossA) * (1 - t), mxl = Math.max(lb, 1e-9), bwid = w - 2 * padX - 120;
      ctx.fillText('loss of all ' + S.data.n + ' points', padX, sy + 8);
      ctx.fillStyle = C.muted; ctx.globalAlpha = 0.45; ctx.fillRect(padX + 100, sy + 18, bwid * lb / mxl, 18); ctx.globalAlpha = 1; ctx.fillStyle = C.ink; ctx.fillText('before', padX, sy + 32);
      ctx.fillStyle = C.accent; ctx.fillRect(padX + 100, sy + 44, bwid * la / mxl, 18); ctx.fillStyle = C.ink; ctx.fillText('after', padX, sy + 58);
      ctx.textAlign = 'right'; ctx.fillText(fmt(lb, 4), w - padX, sy + 32); ctx.fillText(fmt(la, 4), w - padX, sy + 58);
    } else if (st === 1) {
      var mxl2 = Math.max(tr.loss, W.lossB, 1e-9) * 1.1, bw2 = w - 2 * padX - 200;
      ctx.fillText('this point', padX, sy + 32); ctx.fillText('average of all', padX, sy + 58);
      ctx.fillStyle = C.bad; ctx.globalAlpha = 0.8; ctx.fillRect(padX + 110, sy + 18, bw2 * tr.loss / mxl2 * Math.min(1, t * 1.3), 18); ctx.fillStyle = C.accent; ctx.fillRect(padX + 110, sy + 44, bw2 * W.lossB / mxl2 * Math.min(1, t * 1.3), 18); ctx.globalAlpha = 1;
      ctx.fillStyle = C.ink; ctx.textAlign = 'right'; ctx.fillText('ℓ = ' + fmt(tr.loss, 3), w - padX, sy + 32); ctx.fillText('L = ' + fmt(W.lossB, 3), w - padX, sy + 58);
    } else {
      ctx.fillText(st === 0 ? 'Neuron colour = its output for this point.' : 'Blue: wants to go up. Orange: wants to go down. Thicker: more strongly.', padX, sy + 24);
    }
    drawWalkField();
  }
  function drawWalkField() {
    var cv = $('walkField'), f = App.fit(cv), ctx = f.ctx, w = f.w, d = S.data; if (!W.fb) return;
    if (!W.disp) { W.disp = new Float32Array(W.fb.length); W.disp.set(W.fb); }
    var G = 40, vals = W.disp, i;
    if (!W.off) W.off = App.makeOff(G);
    App.paintGrid(W.off, vals, G);
    ctx.clearRect(0, 0, w, w); ctx.save(); App.rr(ctx, 0, 0, w, w, 10); ctx.clip(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(W.off, 0, 0, w, w);
    var dark = C.theme === 'dark';
    App.contour(ctx, W.disp, G, w, 0); ctx.strokeStyle = dark ? 'rgba(255,255,255,.95)' : 'rgba(20,20,40,.9)'; ctx.lineWidth = 1.8; ctx.stroke();
    if (W.stage === 4) { App.contour(ctx, W.fa, G, w, 0); ctx.setLineDash([4, 3]); ctx.strokeStyle = C.accent; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]); }
    var s = w / (2 * App.EXT);
    for (i = 0; i < d.n; i++) { var px = (d.X[2 * i] + App.EXT) * s, py = (App.EXT - d.X[2 * i + 1]) * s; ctx.beginPath(); ctx.arc(px, py, i === W.pt ? 5 : 2.6, 0, 6.2832); ctx.fillStyle = d.y[i] > 0 ? C.b : C.a; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = dark ? 'rgba(10,10,25,.9)' : 'rgba(255,255,255,.95)'; ctx.stroke(); }
    var px2 = (d.X[2 * W.pt] + App.EXT) * s, py2 = (App.EXT - d.X[2 * W.pt + 1]) * s;
    ctx.beginPath(); ctx.arc(px2, py2, 9, 0, 6.2832); ctx.lineWidth = 2.5; ctx.strokeStyle = dark ? '#fff' : '#111'; ctx.stroke();
    ctx.restore();
  }
  function walkFrame(now, dt) {
    if (W.fb) { // the little picture of the plane eases towards its target like every other colour on the page
      if (!W.disp) { W.disp = new Float32Array(W.fb.length); W.disp.set(W.fb); }
      var tg = W.fb;
      if (W.stage === 4) { if (!W.tgt) W.tgt = new Float32Array(W.fb.length); for (var i0 = 0; i0 < tg.length; i0++) W.tgt[i0] = W.fb[i0] + (W.fa[i0] - W.fb[i0]) * W.anim; tg = W.tgt; }
      var before = W.disp[0], moved = false;
      NN.govStep(W.disp, tg, dt, NN.GOV.tau * (reduce() ? 2 : 1), NN.GOV.maxRate * (reduce() ? 0.5 : 1));
      for (var i1 = 0; i1 < tg.length; i1 += 9) if (Math.abs(W.disp[i1] - tg[i1]) > 0.004) { moved = true; break; }
      if (moved || W.fieldDirty) { W.fieldDirty = false; drawWalkField(); }
    }
    if (!S.running && S.net && (W.stamp !== S.step || (W.key !== walkKey() && S.data.n > 1)) && !W.play && W.anim >= 1) { walkPrepare(); walkText(); drawWalk(); }
    if (W.anim < 1) { W.anim = Math.min(1, W.anim + dt / 1.3); drawWalk(); }
    if (W.play && !reduce()) { W.playT += dt; if (W.playT > 2.9) { W.playT = 0; if (W.stage < STAGES - 1) goStageKeepPlay(W.stage + 1); else { W.play = false; $('wPlay').setAttribute('aria-pressed', 'false'); $('wPlay').textContent = 'Play'; } } }
  }
  function goStageKeepPlay(st) { ensureWalk(); W.stage = st; W.anim = 0; walkText(); drawWalk(); stagePills(); }
  function pickPoint(i) { var d = S.data; if (d.n < 1) return; W.pt = ((i % d.n) + d.n) % d.n; App.pause(); walkPrepare(); W.anim = reduce() ? 1 : 0; walkText(); drawWalk(); stagePills(); }
  function bindWalk() {
    var bs = $('stages').querySelectorAll('button');
    for (var i = 0; i < bs.length; i++) bs[i].addEventListener('click', function () { goStage(+this.getAttribute('data-st')); });
    $('wNext').addEventListener('click', function () { goStage(W.stage + 1); });
    $('wBack').addEventListener('click', function () { goStage(W.stage - 1); });
    // Under reduced motion nothing advances by itself, so Play is switched off (and says so), not left as a button that does nothing.
    var mmq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    function playState() {
      var b = $('wPlay'), off = mmq ? mmq.matches : reduce();
      b.disabled = off; b.title = off ? 'Off while reduced motion is on: use Next and Back.' : '';
      if (off) { W.play = false; b.setAttribute('aria-pressed', 'false'); }
      b.textContent = off ? 'Play (off)' : (W.play ? 'Pause' : 'Play');
    }
    playState();
    if (mmq && mmq.addEventListener) mmq.addEventListener('change', playState);
    $('wPlay').addEventListener('click', function () {
      if (reduce()) { return; }
      W.play = !W.play; W.playT = 0; this.setAttribute('aria-pressed', W.play ? 'true' : 'false'); this.textContent = W.play ? 'Pause' : 'Play';
      if (W.play) { App.pause(); ensureWalk(); if (W.stage === STAGES - 1) { W.stage = 0; } W.anim = 0; walkText(); drawWalk(); stagePills(); }
    });
    $('wCommit').addEventListener('click', function () {
      App.pause(); ensureWalk(); if (!W.net) return;
      S.net.p.set(W.after.p); S.step++; S.dirtyPics = true; S.shDirty = true; S.hist.loss.push(W.lossB); S.hist.acc.push(NN.accuracy(W.net, S.data.X, S.data.y, S.data.n)); S.needDraw = true; App.forceDraw && (S.needDraw = true);
      W.stamp = -1; walkPrepare(); W.stage = 0; W.anim = reduce() ? 1 : 0; walkText(); drawWalk(); stagePills();
    });
    $('prevPt').addEventListener('click', function () { pickPoint(W.pt - 1); });
    $('nextPt').addEventListener('click', function () { pickPoint(W.pt + 1); });
    $('walkField').addEventListener('click', function (e) {
      var r = this.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width * 2 - 1) * App.EXT, y = (1 - (e.clientY - r.top) / r.height * 2) * App.EXT, d = S.data, best = 0, bd = 1e9;
      for (var i = 0; i < d.n; i++) { var dd = (d.X[2 * i] - x) * (d.X[2 * i] - x) + (d.X[2 * i + 1] - y) * (d.X[2 * i + 1] - y); if (dd < bd) { bd = dd; best = i; } }
      pickPoint(best);
    });
    $('shrink').addEventListener('click', function () { App.setSetting({ width: 3, depth: 1 }); });
    App.onReset.push(function () { W.net = null; if (W.stage !== undefined) later(function () { if (S.net) { walkPrepare(); walkText(); drawWalk(); stagePills(); } }); });
    App.onData.push(function () { W.net = null; later(function () { if (S.net && S.data.n > 1) { walkPrepare(); walkText(); drawWalk(); } }); });
    App.onTheme.push(function () { drawWalk(); drawCeil(); });
    App.onFrame.push(walkFrame);
  }

  // ================================================================== the ceiling: the edge chart, the bowl, the kick test
  var K = null, bowl = null;
  function drawEdge() {
    var cv = $('edge'), f = App.fit(cv, Math.round(clamp((cv.getBoundingClientRect().width || 400) * 0.62, 190, 260))), ctx = f.ctx, w = f.w, h = f.h, sh = S.sh;
    ctx.clearRect(0, 0, w, h);
    var padL = 36, padR = 10, padT = 10, padB = 24, n = sh.lam.length, i, mx = 3;
    var vals = []; for (i = 0; i < n; i++) vals.push(sh.lam[i] * (sh.lr ? sh.lr[i] : S.lr));
    for (i = 0; i < n; i++) mx = Math.max(mx, vals[i] * 1.08);
    mx = Math.min(mx, 8);
    var xmax = Math.max(S.step, 200);
    function X(s) { return padL + (w - padL - padR) * s / xmax; } function Y(v) { return padT + (h - padT - padB) * (1 - Math.min(v, mx) / mx); }
    ctx.font = '11px ui-monospace, Menlo, Consolas, monospace'; ctx.fillStyle = C.muted; ctx.textAlign = 'right'; ctx.lineWidth = 1;
    for (var g = 0; g <= mx; g += (mx > 5 ? 2 : 1)) { ctx.strokeStyle = C.rule; ctx.beginPath(); ctx.moveTo(padL, Y(g)); ctx.lineTo(w - padR, Y(g)); ctx.stroke(); ctx.fillText(String(g), padL - 5, Y(g) + 4); }
    // the unstable zone
    ctx.save(); ctx.beginPath(); ctx.rect(padL, padT, w - padL - padR, Y(2) - padT); ctx.clip();
    ctx.strokeStyle = C.bad; ctx.globalAlpha = 0.22; ctx.lineWidth = 1.5; for (var t = -h; t < w; t += 8) { ctx.beginPath(); ctx.moveTo(padL + t, Y(2)); ctx.lineTo(padL + t + 40, padT); ctx.stroke(); } ctx.restore();
    ctx.setLineDash([6, 4]); ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(padL, Y(2)); ctx.lineTo(w - padR, Y(2)); ctx.stroke(); ctx.setLineDash([]);
    ctx.textAlign = 'left'; ctx.fillStyle = C.ink; ctx.font = '700 11px system-ui, sans-serif'; ctx.fillText('ceiling: ηλ = 2', padL + 6, Y(2) - 6);
    ctx.fillStyle = C.muted; ctx.font = '11px ui-monospace, Menlo, Consolas, monospace'; ctx.textAlign = 'center'; ctx.fillText('step ' + xmax, w - padR - 30, h - 6); ctx.fillText('0', padL, h - 6);
    if (n) {
      ctx.strokeStyle = C.accent; ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.beginPath();
      for (i = 0; i < n; i++) { var x = X(sh.steps[i]), y = Y(vals[i]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); } ctx.stroke();
      ctx.fillStyle = C.accent; ctx.beginPath(); ctx.arc(X(sh.steps[n - 1]), Y(vals[n - 1]), 3.5, 0, 6.2832); ctx.fill();
    }
    ctx.save(); ctx.translate(10, padT + (h - padT - padB) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillStyle = C.muted; ctx.font = '600 11px system-ui, sans-serif'; ctx.fillText('η × sharpest curvature λ', 0, 0); ctx.restore();
    var cap = $('edgeCap');
    if (n >= 8 && S.step > 150) {
      var tail = vals.slice(-Math.min(n, 5)), s = 0; for (i = 0; i < tail.length; i++) s += tail[i]; var avg = s / tail.length;
      var near = Math.abs(avg - 2) < 0.12;
      cap.innerHTML = 'Learning rate &times; the loss&rsquo;s sharpest curvature, measured every few steps. Latest ' + fmt(vals[n - 1], 2) + ', average of the last ' + tail.length + ' readings ' + fmt(avg, 2) + '. ' + (near ? 'On this run the sharpness has risen until this product reached 2, the ceiling, and it is hovering there instead of blowing up: Cohen and colleagues (2021) call this the edge of stability.' : avg < 1.9 ? 'Still below the ceiling: the curvature may yet rise towards it as training goes on.' : avg > 2.12 ? 'Above the ceiling, where the loss usually spikes or blows up.' : '');
    }
  }
  function sliceBowl() {
    var d = S.data; if (!(S.lam > 0) || !S.shVec || d.n < 2) { bowl = null; return; }
    var net = S.net, v = S.shVec, w0 = new Float64Array(net.p), smax = Math.sqrt(2 * 0.45 / S.lam), M = 60, ss = [], ls = [], i, q;
    var work = NN.clone(net);
    for (q = 0; q <= M; q++) { var s = -smax + 2 * smax * q / M; for (i = 0; i < w0.length; i++) work.p[i] = w0[i] + s * v[i]; ss.push(s); ls.push(NN.lossOnly(work, d.X, d.y, d.n)); }
    var L0 = NN.lossOnly(net, d.X, d.y, d.n);
    bowl = { s: ss, L: ls, lam: S.lam, smax: smax, L0: L0 };
  }
  function drawBowl() {
    var cv = $('bowl'), f = App.fit(cv, Math.round(clamp((cv.getBoundingClientRect().width || 400) * 0.62, 190, 260))), ctx = f.ctx, w = f.w, h = f.h;
    ctx.clearRect(0, 0, w, h);
    if (!bowl) { ctx.fillStyle = C.muted; ctx.font = '14px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('measuring…', w / 2, h / 2); return; }
    var padL = 36, padR = 10, padT = 10, padB = 26, i, lo = Infinity, hi = 0;
    for (i = 0; i < bowl.L.length; i++) { lo = Math.min(lo, bowl.L[i]); hi = Math.max(hi, bowl.L[i]); }
    var base = Math.min(lo, bowl.L0), top = base + 0.5 * bowl.lam * bowl.smax * bowl.smax * 1.02;
    function X(s) { return padL + (w - padL - padR) * (s + bowl.smax) / (2 * bowl.smax); } function Y(v) { return padT + (h - padT - padB) * (1 - (Math.min(v, top) - base) / (top - base)); }
    ctx.strokeStyle = C.rule; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X(0), padT); ctx.lineTo(X(0), h - padB); ctx.moveTo(padL, h - padB); ctx.lineTo(w - padR, h - padB); ctx.stroke();
    // the parabola of the same curvature, through the loss at the centre
    ctx.setLineDash([5, 4]); ctx.strokeStyle = C.muted; ctx.lineWidth = 1.6; ctx.beginPath();
    for (i = 0; i <= 60; i++) { var s = -bowl.smax + 2 * bowl.smax * i / 60, y = Y(bowl.L0 + 0.5 * bowl.lam * s * s); if (i) ctx.lineTo(X(s), y); else ctx.moveTo(X(s), y); } ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = C.accent; ctx.lineWidth = 2.6; ctx.beginPath();
    for (i = 0; i < bowl.s.length; i++) { var yy = Y(bowl.L[i]); if (i) ctx.lineTo(X(bowl.s[i]), yy); else ctx.moveTo(X(bowl.s[i]), yy); } ctx.stroke();
    // twin-run markers (magnified): the measured gap along this direction, drawn on the parabola
    if (K && K.lam === bowl.lam) {
      var runs = [K.runs[1], K.runs[2]], cols = [C.good, C.bad];
      for (var r = 0; r < 2; r++) {
        var run = runs[r], s0 = bowl.smax * 0.8, prev = null; ctx.strokeStyle = cols[r]; ctx.fillStyle = cols[r]; ctx.lineWidth = 1.4; ctx.globalAlpha = 0.9;
        for (var t = 0; t < run.proj.length; t++) {
          var sv = s0 * run.proj[t] / run.proj[0]; if (Math.abs(sv) > bowl.smax) break;
          var px = X(sv), py = Y(bowl.L0 + 0.5 * bowl.lam * sv * sv);
          if (prev) { ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(px, py); ctx.stroke(); }
          ctx.beginPath(); ctx.arc(px, py, t === 0 ? 4.5 : 3, 0, 6.2832); ctx.fill(); prev = [px, py];
        }
        ctx.globalAlpha = 1;
      }
    }
    ctx.fillStyle = C.muted; ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('distance along the sharpest direction', (padL + w - padR) / 2, h - 8);
    var lx0 = Math.max(padL + 4, X(0) - 74); ctx.textAlign = 'left'; ctx.fillStyle = C.accent; ctx.fillText('\u2014 the real loss', lx0, padT + 34); ctx.fillStyle = C.muted; ctx.fillText('- - parabola, \u03bb = ' + fmtSig(bowl.lam), lx0, padT + 48);
    if (K && K.lam === bowl.lam) { ctx.fillStyle = C.good; ctx.fillText('\u25cf gap at 0.9\u00d7 ceiling', lx0, padT + 62); ctx.fillStyle = C.bad; ctx.fillText('\u25cf gap at 1.1\u00d7', lx0, padT + 76); }
  }
  function drawKickChart() {
    var cv = $('kickChart'), f = App.fit(cv, 230), ctx = f.ctx, w = f.w, h = f.h; ctx.clearRect(0, 0, w, h);
    if (!K) { ctx.fillStyle = C.muted; ctx.font = '14px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('Press the button to run the twin runs.', w / 2, h / 2); return; }
    var padL = 44, padR = 10, padT = 12, padB = 26, steps = K.runs[0].proj.length - 1, lo = 1e-16, hi = 1e-3, i, r;
    function X(t) { return padL + (w - padL - padR) * t / steps; }
    function Y(v) { return padT + (h - padT - padB) * (1 - (Math.log10(Math.max(v, lo)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))); }
    ctx.font = '11px ui-monospace, Menlo, Consolas, monospace'; ctx.fillStyle = C.muted; ctx.textAlign = 'right';
    for (var e = -16; e <= -4; e += 4) { ctx.strokeStyle = C.rule; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(padL, Y(Math.pow(10, e))); ctx.lineTo(w - padR, Y(Math.pow(10, e))); ctx.stroke(); ctx.fillText('1e' + e, padL - 5, Y(Math.pow(10, e)) + 4); }
    ctx.textAlign = 'center'; ctx.fillText('step', (padL + w - padR) / 2, h - 5);
    var cols = [C.b, C.good, C.bad];
    for (r = 0; r < 3; r++) {
      var run = K.runs[r]; ctx.strokeStyle = cols[r]; ctx.fillStyle = cols[r]; ctx.lineWidth = 1.4; ctx.setLineDash([4, 4]); ctx.beginPath();
      for (i = 0; i <= steps; i++) { var pv = Math.abs(run.proj[0]) * Math.pow(Math.abs(run.factor), i); if (i) ctx.lineTo(X(i), Y(pv)); else ctx.moveTo(X(i), Y(pv)); } ctx.stroke(); ctx.setLineDash([]);
      for (i = 0; i <= steps; i++) { ctx.beginPath(); ctx.arc(X(i), Y(Math.abs(run.proj[i])), 3, 0, 6.2832); ctx.fill(); }
    }
    ctx.textAlign = 'left'; ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = cols[0]; ctx.fillText('● 0.6× the ceiling', padL + 8, padT + 12); ctx.fillStyle = cols[1]; ctx.fillText('● 0.9×', padL + 8, padT + 26); ctx.fillStyle = cols[2]; ctx.fillText('● 1.1×', padL + 8, padT + 40);
    ctx.fillStyle = C.muted; ctx.fillText('dots measured, dashes (1 − ηλ)ᵗ', padL + 8, padT + 54);
  }
  function drawCeil() { drawEdge(); drawBowl(); drawKickChart(); }
  var KICK_DRIFT = 0.01; // the largest relative change in the curvature, over the test's own steps, that is still called a bowl
  function runKick() {
    App.pause(); var d = S.data; if (d.n < 4) return;
    var net = S.net, sh = NN.sharpness(net, d.X, d.y, d.n, { steps: 30 }), lim = 2 / sh.lambda, fs = [0.6, 0.9, 1.1], runs = [];
    if (!(sh.lambda > 0)) { $('kickTable').innerHTML = '<p class="hint">The loss has no upward curvature here (largest eigenvalue ' + fmtSig(sh.lambda) + '), so there is no ceiling to test.</p>'; return; }
    for (var i = 0; i < fs.length; i++) { var k = NN.kick(net, d.X, d.y, d.n, fs[i] * lim, 12, 1e-6, sh); k.f = fs[i]; var rs = []; for (var t = 1; t <= 8; t++) rs.push(k.proj[t + 1] / k.proj[t]); k.measured = rs.reduce(function (a, b) { return a + b; }, 0) / rs.length; runs.push(k); }
    K = { lam: sh.lambda, runs: runs, lim: lim, resid: sh.resid };
    S.lam = sh.lambda; S.shVec = sh.vec; sliceBowl();
    var g0 = new Float64Array(net.p.length); NN.lossGrad(net, d.X, d.y, d.n, g0); var gn = 0; for (i = 0; i < g0.length; i++) gn += g0[i] * g0[i]; gn = Math.sqrt(gn);
    var rows = '<table><thead><tr><th>× ceiling, η</th><th>1 − ηλ</th><th>measured</th><th>gap</th><th title="how much λ changed over the 12 steps of the test itself">λ drift</th></tr></thead><tbody>', away = 0;
    for (i = 0; i < runs.length; i++) {
      var r = runs[i], shrink = Math.abs(r.measured) < 1, predShrink = Math.abs(r.factor) < 1, moved = Math.abs(r.lamDrift) > KICK_DRIFT || !isFinite(r.lamDrift);
      if (moved) away++;
      rows += '<tr><td class="k0">' + r.f + '× <span class="eta">η ' + fmtSig(r.lr) + '</span></td><td>' + fmt(r.factor, 3) + '</td><td>' + fmt(r.measured, 3) + '</td><td><span class="' + (shrink ? 'ok' : 'no') + '">' + (shrink ? 'shrinks' : 'grows') + '</span>' +
        (shrink === predShrink ? '' : ' <span class="no" title="the line 1 − ηλ predicts the opposite">✗ line: ' + (predShrink ? 'shrinks' : 'grows') + '</span>') + '</td><td><span class="' + (moved ? 'no' : 'ok') + '">' + (isFinite(r.lamDrift) ? (r.lamDrift >= 0 ? '+' : '\u2212') + Math.abs(100 * r.lamDrift).toFixed(Math.abs(r.lamDrift) < 0.1 ? 1 : 0) + '%' : 'blew up') + '</span></td></tr>';
    }
    rows += '</tbody></table><p class="hint">λ = ' + fmtSig(sh.lambda) + ' (Lanczos on exact Hessian-vector products, residual ' + sh.resid.toExponential(0) + '), so the ceiling is 2/λ = ' + fmtSig(lim) + '. Per-step factors are averages over steps 2 to 9. The size of the gradient here is ' + fmtSig(gn) + ' (zero at a minimum).</p>' +
      '<p class="hint ' + (away ? 'warn' : '') + '">' + (away
        ? '<b>This network is not near a minimum.</b> The test measures the curvature λ again after its 12 steps, and it moved by more than ' + (100 * KICK_DRIFT) + '% (the last column): the loss is not a bowl here, so 1 − ηλ is not expected to hold, and the shrinks/grows labels can disagree with the line. Pause the run later (a few thousand steps in) and try again; even then some networks are still not near a minimum, which is why the gradient size and this column are shown.'
        : 'The curvature moved by less than ' + (100 * KICK_DRIFT) + '% during the test (the last column), so the loss behaved like a bowl over these steps. That is a check on this test, not a proof; the README gives how often the line was wrong with and without it.') + '</p>';
    $('kickTable').innerHTML = rows;
    drawCeil();
  }
  function hookSharpness() {
    var orig = App.measureSharpness;
    App.onFrame.push(function (now) {
      if (S.lamStamp !== S.sh.lam.length || S.lamStep !== S.step) { S.lamStamp = S.sh.lam.length; S.lamStep = S.step; edgeDirty = true; }
      if (edgeDirty && now - lastEdge > 400) { lastEdge = now; edgeDirty = false; drawEdge(); if (!S.running) { sliceBowlFresh(); drawBowl(); } }
    });
  }
  var edgeDirty = true, lastEdge = 0, bowlFor = -1;
  function sliceBowlFresh() { if (bowlFor === S.step + ':' + S.sh.lam.length) return; bowlFor = S.step + ':' + S.sh.lam.length; sliceBowl(); }

  // ================================================================== checks
  function paramName(net, idx) {
    var l = locate(net, idx); if (!l) return '#' + idx;
    var last = l.l === net.layers.length - 1;
    return l.bias ? 'bias of ' + (last ? 'the answer' : 'neuron ' + (l.j + 1) + ', layer ' + (l.l + 1)) : 'weight ' + (l.i + 1) + '→' + (last ? 'answer' : (l.j + 1)) + ', layer ' + (l.l + 1);
  }
  function check1() {
    var d = S.data; if (d.n < 2) return;
    var rows = NN.gradCheck(S.net, d.X, d.y, d.n, 12, 11), mx = 0, html = '<table><thead><tr><th>parameter</th><th>backprop</th><th>nudged both ways</th><th>error</th></tr></thead><tbody>';
    for (var i = 0; i < rows.length; i++) { var r = rows[i]; mx = Math.max(mx, r.err); html += '<tr><td>' + paramName(S.net, r.index) + '</td><td>' + r.backprop.toExponential(5) + '</td><td>' + r.fd.toExponential(5) + '</td><td>' + r.err.toExponential(1) + '</td></tr>'; }
    html += '</tbody></table><p>Largest scaled error <b>' + mx.toExponential(1) + '</b> against a tolerance of 1e-6: <span class="' + (mx < 1e-6 ? 'ok' : 'no') + '">' + (mx < 1e-6 ? 'agreed' : 'DISAGREED') + '</span>. Nudge size 1e-5; error = |a &minus; b| &divide; max(1e-3, |a|, |b|). The tests do this for 858 weights across every activation and depth.</p>';
    $('gcOut').innerHTML = html;
  }
  function check2() {
    App.pause(); var d = S.data, net = S.net; if (d.n < 2) return;
    var out = $('flOut'); out.innerHTML = 'Running…';
    later(function () {
      var lam = S.lam > 0 ? S.lam : 3, eta0 = Math.min(0.1, 0.4 / lam), T = 20 * eta0, etas = [eta0, eta0 / 2, eta0 / 4, eta0 / 8], P = 20, i, k, q;
      // the flow, by fourth-order Runge-Kutta, with its loss at P+1 times
      var cur = NN.clone(net), refL = [NN.lossOnly(cur, d.X, d.y, d.n)];
      for (k = 0; k < P; k++) { cur = NN.flow(cur, d.X, d.y, d.n, T / P, T / P / 10); refL.push(NN.lossOnly(cur, d.X, d.y, d.n)); }
      var Lref = refL[P], ref = cur, errs = [], rows = [];
      for (i = 0; i < etas.length; i++) {
        var m = NN.clone(net), g = new Float64Array(m.p.length), K2 = Math.round(T / etas[i]), per = K2 / P, e = [0];
        for (k = 0; k < K2; k++) { NN.lossGrad(m, d.X, d.y, d.n, g); for (q = 0; q < m.p.length; q++) m.p[q] -= etas[i] * g[q]; if ((k + 1) % per === 0) e.push(Math.abs(NN.lossOnly(m, d.X, d.y, d.n) - refL[e.length])); }
        var wd = 0; for (q = 0; q < m.p.length; q++) wd = Math.max(wd, Math.abs(m.p[q] - ref.p[q]));
        errs.push(e); rows.push({ eta: etas[i], dL: Math.abs(NN.lossOnly(m, d.X, d.y, d.n) - Lref), wd: wd, steps: K2 });
      }
      drawFlow(errs, T);
      var html = '<table><thead><tr><th>η</th><th>steps</th><th>weights off by</th><th>ratio</th><th>loss off by</th></tr></thead><tbody>';
      for (i = 0; i < rows.length; i++) html += '<tr><td>' + fmtSig(rows[i].eta) + '</td><td>' + rows[i].steps + '</td><td>' + rows[i].wd.toExponential(2) + '</td><td>' + (i ? fmt(rows[i - 1].wd / rows[i].wd, 2) : '–') + '</td><td>' + rows[i].dL.toExponential(2) + '</td></tr>';
      html += '</tbody></table><p>Each row follows the same stretch of training (time T = ' + fmtSig(T) + ' = steps &times; &eta;) and is compared with the gradient-flow path computed by a fourth-order Runge&ndash;Kutta integrator. The chart shows how far each run’s loss is from the flow’s, as time passes. For a smooth activation the ratio sits at 2: halve &eta;, halve the error. ' + (S.act === 'relu' ? 'ReLU has kinks, so the ratios here are ragged.' : '') + '</p>';
      out.innerHTML = html;
    }, 20);
  }
  function drawFlow(errs, T) {
    var cv = $('flowChart'), f = App.fit(cv, 190), ctx = f.ctx, w = f.w, h = f.h, padL = 46, padR = 8, padT = 10, padB = 22, i, k;
    ctx.clearRect(0, 0, w, h);
    var hi = 0; for (i = 0; i < errs.length; i++) for (k = 0; k < errs[i].length; k++) hi = Math.max(hi, errs[i][k]);
    hi = hi || 1e-12;
    function X(t) { return padL + (w - padL - padR) * t; } function Y(v) { return padT + (h - padT - padB) * (1 - v / (hi * 1.08)); }
    ctx.strokeStyle = C.rule; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(padL, h - padB); ctx.lineTo(w - padR, h - padB); ctx.stroke();
    var cols = [C.a, C.accent, C.b, C.good], names = ['η', 'η/2', 'η/4', 'η/8'];
    for (i = 0; i < errs.length; i++) {
      var c = errs[i]; ctx.strokeStyle = cols[i]; ctx.fillStyle = cols[i]; ctx.lineWidth = 2; ctx.beginPath();
      for (k = 0; k < c.length; k++) { var x = X(k / (c.length - 1)), y = Y(c[k]); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); } ctx.stroke();
      ctx.textAlign = 'left'; ctx.font = '11px system-ui, sans-serif'; ctx.fillText('● ' + names[i], padL + 8 + i * 52, padT + 12);
    }
    ctx.fillStyle = C.muted; ctx.font = '11px ui-monospace, Menlo, Consolas, monospace'; ctx.textAlign = 'right'; ctx.fillText(hi.toExponential(1), padL - 4, padT + 10); ctx.fillText('0', padL - 4, h - padB);
    ctx.textAlign = 'center'; ctx.fillText('time →   (height: how far the loss is from the gradient-flow loss)', (padL + w - padR) / 2, h - 6);
  }
  function check3Table() {
    var net = NN.xorExact(1), X = new Float64Array([1, 1, -1, -1, 1, -1, -1, 1]), y = new Float64Array([-1, -1, 1, 1]), o = NN.forward(net, X, 4), g = new Float64Array(net.p.length), L = NN.lossGrad(net, X, y, 4, g);
    var html = '<table><thead><tr><th>(x<sub>1</sub>, x<sub>2</sub>)</th><th>ReLU(x<sub>1</sub>+x<sub>2</sub>)</th><th>ReLU(&minus;x<sub>1</sub>&minus;x<sub>2</sub>)</th><th>f</th><th>target</th></tr></thead><tbody>';
    for (var i = 0; i < 4; i++) { var s = X[2 * i] + X[2 * i + 1]; html += '<tr><td>(' + fmt(X[2 * i], 0) + ', ' + fmt(X[2 * i + 1], 0) + ')</td><td>' + Math.max(0, s) + '</td><td>' + Math.max(0, -s) + '</td><td>' + fmt(o[i], 0) + '</td><td>' + fmt(y[i], 0) + '</td></tr>'; }
    var gm = 0; for (var q = 0; q < g.length; q++) gm = Math.max(gm, Math.abs(g[q]));
    html += '</tbody></table><p>Loss <b>' + L + '</b>, largest gradient component <b>' + gm + '</b>, computed by the same code that trains the lab.</p>';
    $('xorTbl').innerHTML = html;
  }
  function check3Load() {
    App.setSetting({ dataset: 'xor', act: 'relu', width: 2, depth: 1 }, function () {
      var ex = NN.xorExact(0.55); S.net.p.set(ex.p); S.dirtyPics = true; S.shDirty = true; S.needDraw = true;
      App.setStatus('good', 'The exact two-neuron XOR solution is loaded (scaled to this data\u2019s four clusters at \u00b10.55). Its loss on the noisy clusters is small but not zero, because the clusters have spread; on the four exact centres it is 0. Press Train and watch it stay put.');
      $('lab').scrollIntoView({ behavior: reduce() ? 'auto' : 'smooth', block: 'start' });
    });
  }
  function check3Run() {
    var X = new Float64Array([1, 1, -1, -1, 1, -1, -1, 1]), y = new Float64Array([-1, -1, 1, 1]), data = { X: X, y: y, n: 4, inDim: 2 };
    var out = $('xorOut'), seed = 1, ok = { relu: 0, tanh: 0 }, N = 60, btn = $('xorRun'); btn.disabled = true;
    function tick() {
      var t0 = performance.now();
      while (seed <= N && performance.now() - t0 < 12) {
        ['relu', 'tanh'].forEach(function (a) { var r = NN.trainRun({ data: data, test: null, width: 2, depth: 1, act: a, lr: 0.05, steps: 5000, seed: seed }); if (!r.diverged && r.finalLoss < 1e-6) ok[a]++; });
        seed++;
      }
      if (seed <= N) { out.textContent = 'running ' + (seed - 1) + ' of ' + N + '…'; later(tick); return; }
      btn.disabled = false;
      function ci(k) { var c = NN.wilson(k, N); return pct(c[0]) + '–' + pct(c[1]); }
      out.innerHTML = '<p>Two hidden units, ' + N + ' random starts, 5,000 steps of &eta; = 0.05 on the four corners. Reached a loss below 10<sup>&minus;6</sup>: <b>ReLU ' + ok.relu + ' of ' + N + '</b> (95% interval ' + ci(ok.relu) + '), <b>tanh ' + ok.tanh + ' of ' + N + '</b> (' + ci(ok.tanh) + '). The solution exists every time; finding it is the lottery. (A tanh pair can solve it too, just not with these integer weights. I did not look into why the remaining starts fail.)</p>';
    }
    tick();
  }
  var balAt = 0;
  function balances(now) {
    if (now - balAt < 600) return; balAt = now;
    var el = $('balOut'), net = S.net, i;
    if (S.act !== 'relu') { if (el.getAttribute('data-act') !== 'x') { el.setAttribute('data-act', 'x'); el.innerHTML = '<p>This check needs ReLU. <button type="button" class="linkbtn" id="toRelu">Switch the lab to ReLU</button>. (With tanh the same numbers drift freely: the tests show a drift of 0.13 over a unit of time against 2e-9 for ReLU.)</p>'; var b = $('toRelu'); if (b) b.addEventListener('click', function () { App.setSetting({ act: 'relu' }); }); } return; }
    el.setAttribute('data-act', 'r');
    var b0 = S.balance0, b1 = NN.neuronBalances(net), mx = 0, html = '<table><thead><tr><th>neuron</th><th>at the start</th><th>now</th><th>drift</th></tr></thead><tbody>';
    for (i = 0; i < b1.length; i++) mx = Math.max(mx, Math.abs(b1[i] - b0[i]));
    for (i = 0; i < Math.min(b1.length, 6); i++) html += '<tr><td>' + (i + 1) + '</td><td>' + fmt(b0[i], 4) + '</td><td>' + fmt(b1[i], 4) + '</td><td>' + (b1[i] - b0[i]).toExponential(1) + '</td></tr>';
    html += '</tbody></table><p>Largest drift over all ' + b1.length + ' neurons after ' + S.step + ' steps at &eta; = ' + fmtSig(S.lr) + ': <b>' + mx.toExponential(1) + '</b>. The balance of neuron <i>j</i> is (its incoming weights and bias)&sup2; &minus; (its outgoing weights)&sup2;. Under gradient flow it is constant; under steps it moves by an amount that halves when &eta; halves (the tests check that).</p>';
    el.innerHTML = html;
  }
  function lsErrors() {
    var d = NN.irisData4d(), m = 5, A = [], rhs = [], i, a, b;
    for (a = 0; a < m; a++) { A.push(new Array(m).fill(0)); rhs.push(0); }
    for (i = 0; i < d.n; i++) { var x = [d.X[4 * i], d.X[4 * i + 1], d.X[4 * i + 2], d.X[4 * i + 3], 1]; for (a = 0; a < m; a++) { rhs[a] += x[a] * d.y[i] / d.n; for (b = 0; b < m; b++) A[a][b] += x[a] * x[b] / d.n; } }
    var M = A.map(function (r, i2) { return r.concat([rhs[i2]]); });
    for (var c = 0; c < m; c++) { var p = c; for (var r = c + 1; r < m; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; var tmp = M[c]; M[c] = M[p]; M[p] = tmp; for (r = c + 1; r < m; r++) { var f = M[r][c] / M[c][c]; for (var k = c; k <= m; k++) M[r][k] -= f * M[c][k]; } }
    var w = new Array(m).fill(0); for (var r2 = m - 1; r2 >= 0; r2--) { var s = M[r2][m]; for (var k2 = r2 + 1; k2 < m; k2++) s -= M[r2][k2] * w[k2]; w[r2] = s / M[r2][r2]; }
    var err = 0; for (i = 0; i < d.n; i++) { var z = w[4]; for (a = 0; a < 4; a++) z += w[a] * d.X[4 * i + a]; if ((z >= 0 ? 1 : -1) !== d.y[i]) err++; }
    return err;
  }
  function check5() {
    var d = NN.irisData4d(), accs = [], seed = 1, N = 12, out = $('irisOut'), btn = $('irisGo'); btn.disabled = true; out.textContent = 'running…';
    function tick() {
      var t0 = performance.now();
      while (seed <= N && performance.now() - t0 < 12) { var r = NN.trainRun({ data: d, test: null, width: 4, depth: 1, act: 'tanh', lr: 0.1, steps: 3000, seed: seed }); accs.push(r.diverged ? 0 : r.trainAcc); seed++; }
      if (seed <= N) { later(tick); return; }
      btn.disabled = false; accs.sort(function (a, b) { return a - b; });
      out.innerHTML = '<p>Four inputs, one hidden layer of 4 tanh neurons, 3,000 steps of &eta; = 0.1, ' + N + ' seeds: training accuracy from <b>' + pct(accs[0]) + '</b> to <b>' + pct(accs[N - 1]) + '</b> (median ' + pct(0.5 * (accs[5] + accs[6])) + '). For comparison, the best straight line in the least-squares sense, which for two equal-sized classes is Fisher&rsquo;s own discriminant direction, gets ' + (100 - lsErrors()) + ' of 100 right, computed here from the same table. <button type="button" class="linkbtn" id="irisLab">Show the two-measurement version in the lab</button></p>';
      var b = $('irisLab'); if (b) b.addEventListener('click', function () { App.setSetting({ dataset: 'iris', width: 4, depth: 1, act: 'tanh', lr: 0.1 }); $('lab').scrollIntoView({ behavior: reduce() ? 'auto' : 'smooth', block: 'start' }); });
    }
    tick();
  }
  // reference trainings: the same three runs as nn.test.mjs, with the bits they must end on
  var REF = { tanh: '6601aed4be9e6da3', relu: 'd97bf9b8ca0cbd47', sigmoid: 'ff1aa987d8fddf5a' };
  App.REF = REF;
  function selfTest() {
    var ok = 0, lines = [];
    ['tanh', 'relu', 'sigmoid'].forEach(function (a) {
      var r = NN.trainRun({ dataset: 'spiral', n: 100, dataSeed: 3, width: 5, depth: 2, act: a, lr: 0.3, steps: 200, seed: 7 }), fp = NN.fingerprint(r.net), same = fp === REF[a];
      if (same) ok++;
      lines.push('<tr><td>' + a + '</td><td>' + fp + '</td><td>' + REF[a] + '</td><td><span class="' + (same ? 'ok' : 'no') + '">' + (same ? 'same' : 'differs') + '</span></td></tr>');
    });
    $('selfOut').innerHTML = '<table><thead><tr><th>activation</th><th>this browser</th><th>reference (Node)</th><th></th></tr></thead><tbody>' + lines.join('') + '</tbody></table><p>200 steps of a seeded spiral run, then a hash of every weight’s exact bits. ' + (ok === 3 ? 'This browser reproduces all three, bit for bit.' : 'This browser’s arithmetic differs somewhere; the pictures are still right, but numbers quoted in the README may not match to the last digit.') + '</p>';
    $('footSelf').innerHTML = ok === 3 ? 'Self-check: this browser reproduces the reference trainings bit for bit.' : 'Self-check: <b>this browser differs from the reference trainings</b>; see check 6.';
  }

  // ================================================================== what this leaves out
  function limitsText() {
    $('limitsText').innerHTML =
      '<h3>It is a toy, deliberately</h3><ul>' +
      '<li><b>Two inputs, one output, at most 48 neurons.</b> The pictures only exist because the input is a point on a plane. Real networks have thousands to millions of inputs and billions of weights, and their neurons cannot be drawn this way.</li>' +
      '<li><b>Plain full-batch gradient descent and nothing else.</b> Real training uses minibatches (so every step is a noisy estimate of the one you saw), momentum or Adam, weight decay, normalisation layers and learning-rate schedules. The ceiling 2/&lambda; is exact for the plain method here; the numbers for the others differ, and I have not measured them.</li>' +
      '<li><b>Squared error on targets of &plusmn;1, with a linear output.</b> Classification is usually trained with cross-entropy. With separable data that loss has no minimum (it keeps falling as the weights grow), so &ldquo;near a minimum&rdquo; would not mean what it means here.</li>' +
      '<li><b>100 training points, one fixed draw.</b> Drawing the 100 points afresh for every seed moved the learned count by at most 8 of 40 across the four cells I tried (width 3, rate 0.5: 15 became 23; the other three moved by 0, 2 and 2). So some of the lottery is in the data, and the map is a map of one draw.</li>' +
      '<li><b>&ldquo;Learned it&rdquo; is my definition:</b> at least 95% of the training points right after 1,500 steps (93% for the irises, where two measurements cap a straight line at 94%). It is a budget, not a ruling, and for tanh it does a lot of the work: in the default cell the share that learned it is 51% at 1,500 steps, 81% at 3,000, 93% at 6,000 and 97% at 12,000 (seeds 1 to 1,000; over seeds 1,001 to 6,000 it is 57% at 1,500 steps, so the rate depends a little on which seeds), so most of the seeds that miss are slow, not stuck. For ReLU in the same cell the shares are 37%, 48%, 54% and 58%: many of those are stuck (dead units). The left-hand cells of the map are short of steps too, not unable: for the spiral at width 8, a rate of 0.03 gets 3 of 40 in 1,500 steps and 39 of 40 in 6,000.</li>' +
      '<li><b>The weights start from a Gaussian scaled to the layer width, and that matters a great deal.</b> In the default cell (width 4, rate 0.25) multiplying every starting weight by 0.5 took the learned count from 26 of 40 to 0 of 40 within 1,500 steps (but to 40 of 40 given 12,000: smaller starts are slower, not stuck); doubling them gave 35 of 40 and quadrupling 22 of 40. The map is a map of one starting recipe, not of the architecture.</li>' +
      '<li><b>Single seeds in the high-rate cells hang on the last bit of rounding.</b> Moving every starting weight by about 1e-14 of itself changes the outcome of a few percent of seeds in the default cell and of more than one in ten at width 8 and rate 0.5. Another engine, or a browser whose arithmetic differs in the last bit, would show different seeds in those cells while the cell&rsquo;s share stayed about the same.</li></ul>' +
      '<h3>What the page does to what you see</h3><ul>' +
      '<li><b>The colours lag the network on purpose.</b> Every colour is eased towards its true value at a limited speed, so that, however wildly the network moves, the fastest flicker my search could provoke was 2.5 flashes a second (the usual limit is 3; that is a search, not a proof). The picture trails the numbers at every speed, by a second or more, and so does the decision boundary drawn on it, which is the contour of the eased colours; the rings round wrong points use the network&rsquo;s exact output. The numbers and the loss curve are exact.</li>' +
      '<li><b>The ceiling is a measurement,</b> from 18 steps of the Lanczos method on exact Hessian-vector products; its residual is shown in the kick-test table and is typically below 10<sup>&minus;6</sup>. It gives the largest eigenvalue only.</li></ul>' +
      '<h3>What real networks do differently</h3><ul>' +
      '<li>They are far wider than they need to be. In this lab, wider networks learn the spiral more reliably, and the map shows it; I have not tested how far that carries.</li>' +
      '<li>They are judged on data they were not trained on. This page shows accuracy on fresh points for the generated sets and nothing for the irises or your own points.</li>' +
      '<li>In practice the questions are often about cost and about behaviour on new inputs. This page only asks whether the network fits the points it is given.</li></ul>' +
      '<h3>Sources</h3><ul>' +
      '<li>Backpropagation: D. E. Rumelhart, G. E. Hinton and R. J. Williams, &ldquo;Learning representations by back-propagating errors&rdquo;, <i>Nature</i> 323, 533&ndash;536 (1986).</li>' +
      '<li>Hessian-vector products: B. A. Pearlmutter, &ldquo;Fast exact multiplication by the Hessian&rdquo;, <i>Neural Computation</i> 6(1), 147&ndash;160 (1994).</li>' +
      '<li>Edge of stability: J. Cohen, S. Kaur, Y. Li, J. Z. Kolter and A. Talwalkar, &ldquo;Gradient descent on neural networks typically occurs at the Edge of Stability&rdquo;, ICLR 2021.</li>' +
      '<li>The ReLU balance law: S. S. Du, W. Hu and J. D. Lee, &ldquo;Algorithmic regularization in learning deep homogeneous models: layers are automatically balanced&rdquo;, NeurIPS 2018.</li>' +
      '<li>Irises: R. A. Fisher, &ldquo;The use of multiple measurements in taxonomic problems&rdquo;, <i>Annals of Eugenics</i> 7(2), 179&ndash;188 (1936).</li>' +
      '<li>Two spirals as a benchmark: K. J. Lang and M. J. Witbrock, &ldquo;Learning to tell two spirals apart&rdquo;, <i>Proceedings of the 1988 Connectionist Models Summer School</i> (Morgan Kaufmann, 1989), 52&ndash;59. The spiral here is not theirs: it is smaller and easier.</li></ul>';
  }

  // ================================================================== start
  function init() {
    limitsText();
    bindWalk();
    $('kickGo').addEventListener('click', runKick);
    $('gcGo').addEventListener('click', check1);
    $('flGo').addEventListener('click', check2);
    $('xorLoad').addEventListener('click', check3Load);
    $('xorRun').addEventListener('click', check3Run);
    $('irisGo').addEventListener('click', check5);
    check3Table();
    App.onFrame.push(balances);
    hookSharpness();
    ensureWalk(); walkText(); drawWalk(); stagePills();
    drawCeil();
    later(selfTest, 200);
    window.addEventListener('resize', function () { drawWalk(); drawCeil(); });
  }
  // wait until app.js has finished its own start-up
  function boot() { if (App.S && App.S.net && App.S.data) init(); else later(boot, 20); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { later(boot, 0); }); else later(boot, 0);
})();
