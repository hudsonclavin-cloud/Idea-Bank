/* Swing Weight: the page. Every number shown comes from core.js (window.SameOutside). */
(function () {
  'use strict';
  var S = window.SameOutside;
  var $ = function (s) { return document.querySelector(s); };
  var reduced = false;
  try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { reduced = false; }

  var DIAMS = [46, 48, 50, 52, 54, 56];
  var PIVOTS = [5, 6, 7, 8, 9, 10];
  var state = {
    slit: 3.4, ids: ['ganymede', 'earth', 'mars', 'moon'], D: 52, d: 10, amp: 15, speed: 0.25,
    t: 0, playing: false, which: 'earth', rot: { x: 1.0, z: 0.55 }, kit: null, sims: null, ens: null,
  };
  var TMAX = 12;
  var SAMPLE = 1 / 60;
  var MIN_PER_G = { wheel: 4.13, blade: 4.77, stand: 4.37, coupon: 4.86 };   // minutes per gram, scaled from PrusaSlicer runs of the default set

  function color(i) { return getComputedStyle(document.documentElement).getPropertyValue('--c' + (i % 8)).trim() || '#b4502a'; }
  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function fmt(x, n) { return Number(x).toFixed(n); }
  function el(tag, attrs, html) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  /* ------------------------------------------------------------ controls */
  function buildControls() {
    var box = $('#bodies');
    S.BODIES.forEach(function (b, i) {
      var lab = el('label', { class: 'chip' });
      var cb = el('input', { type: 'checkbox', value: b.id });
      cb.checked = state.ids.indexOf(b.id) >= 0;
      var sw = el('span', { class: 'sw' }); sw.style.background = color(i);
      var t = el('span', null, b.name + '<small>C/MR&sup2; ' + b.k + (b.sigma ? ' &plusmn; ' + b.sigma + (b.sigmaAssumed ? ' (my placeholder)' : '') : '') + '</small>');
      lab.appendChild(cb); lab.appendChild(sw); lab.appendChild(t);
      cb.addEventListener('change', onBodies);
      box.appendChild(lab);
    });
    var dsel = $('#diam'), psel = $('#pivot');
    DIAMS.forEach(function (v) { var o = el('option', { value: v }, v + ' mm'); if (v === state.D) o.selected = true; dsel.appendChild(o); });
    PIVOTS.forEach(function (v) { var o = el('option', { value: v }, v + ' mm'); if (v === state.d) o.selected = true; psel.appendChild(o); });
    var ssel = $('#slit');
    [3.2, 3.4, 3.6].forEach(function (v) { var o = el('option', { value: v }, v.toFixed(1) + ' mm'); if (v === state.slit) o.selected = true; ssel.appendChild(o); });
    ssel.addEventListener('change', function () { state.slit = +ssel.value; rebuild(); });
    dsel.addEventListener('change', function () { state.D = +dsel.value; rebuild(); });
    psel.addEventListener('change', function () { state.d = +psel.value; rebuild(); });
    $('#speed').addEventListener('change', function (e) { state.speed = +e.target.value; });
    $('#amp').addEventListener('change', function (e) { state.amp = +e.target.value; simulate(); drawAll(); });
    $('#go').addEventListener('click', onGo);
    $('#step').addEventListener('click', function () { setTime(Math.min(TMAX, state.t + 0.25)); });
    $('#reset').addEventListener('click', function () { state.playing = false; $('#go').textContent = 'Release'; setTime(0); });
    $('#tscrub').addEventListener('input', function (e) { state.playing = false; $('#go').textContent = 'Release'; setTime(+e.target.value); });
    $('#which').addEventListener('change', function (e) { state.which = e.target.value; drawLook(); });
    $('#run-ens').addEventListener('click', runEnsemble);
    if (reduced) { $('#step').hidden = false; $('#go').hidden = true; $('#speed').parentNode.hidden = true; }
  }

  function onBodies() {
    var ids = [];
    Array.prototype.forEach.call(document.querySelectorAll('#bodies input'), function (c) { if (c.checked) ids.push(c.value); });
    Array.prototype.forEach.call(document.querySelectorAll('#bodies input'), function (c) { c.disabled = !c.checked && ids.length >= 6; });
    state.ids = ids;
    rebuild();
  }

  /* ------------------------------------------------------------ the set */
  function rebuild() {
    var msg = $('#set-msg');
    var ids = state.ids.slice();
    if (ids.length < 2) { clearKit(); msg.textContent = 'Pick at least two worlds to compare.'; return; }
    var kit = S.kitParts(ids, { D: state.D, d: state.d, slit: state.slit });
    if (kit.error) { clearKit(); msg.textContent = kit.error + '. Try a different size or knife height.'; return; }
    msg.textContent = '';
    state.kit = kit;
    state.ens = null;
    if (!kit.wheels.some(function (w) { return w.body.id === state.which; })) state.which = kit.wheels[0].body.id;
    var wsel = $('#which'); wsel.innerHTML = '';
    kit.wheels.forEach(function (w) { var o = el('option', { value: w.body.id }, w.body.name); if (w.body.id === state.which) o.selected = true; wsel.appendChild(o); });
    simulate();
    drawAll();
  }

  /* No set to show (fewer than two worlds, or none reachable): empty everything that was drawn for the last set, so the page never
     offers downloads, tables or a swing that no longer match the checkboxes. */
  function clearKit() {
    state.kit = null; state.sims = null; state.ens = null; state.playing = false;
    $('#go').textContent = 'Release';
    ['#pace', '#checks', '#downloads', '#ens', '#sections'].forEach(function (s) { $(s).innerHTML = ''; });
    $('#which').innerHTML = '';
    ['#swing', '#traces', '#lead', '#mesh'].forEach(function (s) {
      var c = $(s), g = c.getContext && c.getContext('2d');
      if (g) { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.restore(); }
    });
  }

  function periodOf(w) { return S.periodRocker(w.k * w.p.R * w.p.R, w.d, S.EDGE_RADIUS); }

  function simulate() {
    var kit = state.kit; if (!kit) return;
    var th0 = state.amp * Math.PI / 180;
    state.sims = kit.wheels.map(function (w) {
      var r = S.integrateRocker(w.k * w.p.R * w.p.R, w.d, S.EDGE_RADIUS, th0, TMAX + 0.1, 4e-4, SAMPLE);
      return { samples: r.samples, cross: r.cross };
    });
  }

  function setTime(t) {
    state.t = t;
    $('#tscrub').value = t; $('#tout').textContent = fmt(t, 2) + ' s';
    drawSwing(); drawTraces(); drawPace();
  }

  var raf = 0, last = 0;
  function onGo() {
    if (state.playing) { state.playing = false; $('#go').textContent = 'Release'; return; }
    if (state.t >= TMAX - 1e-6) setTime(0);
    state.playing = true; $('#go').textContent = 'Pause'; last = 0;
    cancelAnimationFrame(raf); raf = requestAnimationFrame(tick);
  }
  function tick(ts) {
    if (!state.playing) return;
    if (!last) last = ts;
    var dt = Math.min(0.1, (ts - last) / 1000); last = ts;
    var t = state.t + dt * state.speed;
    if (t >= TMAX) { t = TMAX; state.playing = false; $('#go').textContent = 'Release'; }
    setTime(t);
    if (state.playing) raf = requestAnimationFrame(tick);
  }

  /* ------------------------------------------------------------ canvases */
  function fit(canvas) {
    // the logical (CSS pixel) height lives in data-h, because setting canvas.height rewrites the height attribute
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!canvas.dataset.h) canvas.dataset.h = canvas.getAttribute('height') || '200';
    var w = Math.max(240, Math.floor(canvas.clientWidth)), h = parseInt(canvas.dataset.h, 10);
    canvas.style.height = h + 'px';
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: h };
  }

  function thetaAt(sim, t) {
    var f = t / SAMPLE, i = Math.floor(f), a = sim.samples[Math.min(i, sim.samples.length - 1)], b = sim.samples[Math.min(i + 1, sim.samples.length - 1)];
    return a + (b - a) * (f - i);
  }

  function drawSwing() {
    var kit = state.kit; if (!kit || !state.sims) return;
    var c = $('#swing'), n = kit.wheels.length, R0 = kit.R, d0 = kit.d;
    var Wc = Math.max(240, Math.floor(c.clientWidth)), sc0 = Math.min((Wc / n - 14) / (2 * R0), 6);
    c.dataset.h = String(Math.ceil(12 + (R0 - d0) * sc0 + (R0 + d0) * sc0 + 46));
    var g = fit(c), ctx = g.ctx, W = g.w, H = g.h;
    ctx.clearRect(0, 0, W, H);
    var fg = css('--fg'), muted = css('--muted'), line = css('--line');
    var R = kit.R, d = kit.d;
    var colW = W / n, scale = sc0;
    var y0 = 12 + (R - d) * scale;
    ctx.strokeStyle = line; ctx.lineWidth = 1;
    ctx.fillStyle = muted; ctx.font = '12px system-ui, sans-serif'; ctx.textAlign = 'center';
    kit.wheels.forEach(function (w, i) {
      var th = thetaAt(state.sims[i], state.t);
      var cx = colW * (i + 0.5), pivotX = cx, pivotY = y0;
      // wheel centre of mass hangs d below the knife edge, swinging with the wheel
      var gx = pivotX + d * scale * Math.sin(th), gy = pivotY + d * scale * Math.cos(th);
      ctx.save();
      ctx.translate(gx, gy); ctx.rotate(-th);
      ctx.beginPath(); ctx.arc(0, 0, R * scale, 0, 2 * Math.PI);
      ctx.fillStyle = color(S.BODIES.findIndex(function (b) { return b.id === w.body.id; })); ctx.globalAlpha = 0.22; ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = color(S.BODIES.findIndex(function (b) { return b.id === w.body.id; })); ctx.lineWidth = 2; ctx.stroke();
      // the hub, the slot, and a mark on the rim so the rocking can be seen
      var hubR = w.p.Rp * scale;
      ctx.beginPath(); ctx.arc(0, 0, hubR, 0, 2 * Math.PI); ctx.lineWidth = 1; ctx.stroke();
      ctx.strokeStyle = fg; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, R * scale * 0.55); ctx.lineTo(0, R * scale); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(pivotX, pivotY, 3, 0, 2 * Math.PI); ctx.fill();
      ctx.beginPath(); ctx.moveTo(colW * i + 4, pivotY); ctx.lineTo(colW * (i + 1) - 4, pivotY); ctx.strokeStyle = fg; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = fg; ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillText(w.body.name, cx, H - 24);
      ctx.fillStyle = muted; ctx.font = '12px system-ui, sans-serif';
      var swings = state.sims[i].cross.filter(function (x) { return x <= state.t; }).length;
      ctx.fillText(swings + ' swings', cx, H - 8);
    });
  }

  function frame(ctx, W, H, L, Rm, T, B) { return { L: L, pw: W - L - Rm, T: T, ph: H - T - B, H: H }; }

  /* angle against time for the first three seconds, and how many swings each wheel is ahead of the slowest one */
  function drawTraces() {
    var kit = state.kit; if (!kit || !state.sims) return;
    var muted = css('--muted'), line = css('--line'), fg = css('--fg');
    var idx = function (w) { return S.BODIES.findIndex(function (b) { return b.id === w.body.id; }); };
    // 1. angles, 0 to 3 s
    var c = $('#traces'), g = fit(c), ctx = g.ctx, W = g.w, H = g.h;
    ctx.clearRect(0, 0, W, H);
    var f = frame(ctx, W, H, 40, 8, 10, 22), amp = state.amp * Math.PI / 180, TW = 3;
    ctx.strokeStyle = line; ctx.lineWidth = 1; ctx.fillStyle = muted; ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.beginPath(); ctx.moveTo(f.L, f.T + f.ph / 2); ctx.lineTo(f.L + f.pw, f.T + f.ph / 2); ctx.stroke();
    ctx.fillText('+' + state.amp + '\u00b0', f.L - 4, f.T + 8); ctx.fillText('0', f.L - 4, f.T + f.ph / 2 + 4); ctx.fillText('\u2212' + state.amp + '\u00b0', f.L - 4, f.T + f.ph);
    ctx.textAlign = 'center';
    for (var s = 0; s <= TW; s += 0.5) { var x = f.L + f.pw * s / TW; ctx.fillText(s + ' s', x, H - 6); }
    var N = Math.floor(TW / SAMPLE);
    kit.wheels.forEach(function (w, i) {
      ctx.beginPath();
      for (var k = 0; k <= N; k++) {
        var x2 = f.L + f.pw * (k * SAMPLE) / TW, y = f.T + f.ph / 2 - (state.sims[i].samples[k] / amp) * (f.ph / 2 - 2);
        if (k === 0) ctx.moveTo(x2, y); else ctx.lineTo(x2, y);
      }
      ctx.strokeStyle = color(idx(w)); ctx.lineWidth = 1.8; ctx.stroke();
    });
    if (state.t <= TW) { var xc = f.L + f.pw * state.t / TW; ctx.strokeStyle = fg; ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(xc, f.T); ctx.lineTo(xc, f.T + f.ph); ctx.stroke(); ctx.setLineDash([]); }
    // 2. swings ahead of the slowest wheel
    var c2 = $('#lead'), g2 = fit(c2), cx2 = g2.ctx, W2 = g2.w, H2 = g2.h;
    cx2.clearRect(0, 0, W2, H2);
    var f2 = frame(cx2, W2, H2, 40, 8, 10, 22);
    var Ts = kit.wheels.map(function (w) { return S.measuredPeriod(w.k * w.p.R * w.p.R, w.d, S.EDGE_RADIUS, amp, 8); });
    var slow = Math.max.apply(null, Ts), maxLead = Math.max(0.5, TMAX / Math.min.apply(null, Ts) - TMAX / slow);
    cx2.strokeStyle = line; cx2.lineWidth = 1; cx2.fillStyle = muted; cx2.font = '11px system-ui, sans-serif'; cx2.textAlign = 'right';
    cx2.beginPath(); cx2.moveTo(f2.L, f2.T + f2.ph); cx2.lineTo(f2.L + f2.pw, f2.T + f2.ph); cx2.stroke();
    cx2.fillText('0', f2.L - 4, f2.T + f2.ph); cx2.fillText(fmt(maxLead, 1), f2.L - 4, f2.T + 8);
    cx2.textAlign = 'center';
    for (s = 0; s <= TMAX; s += 2) { cx2.fillText(s + ' s', f2.L + f2.pw * s / TMAX, H2 - 6); }
    kit.wheels.forEach(function (w, i) {
      cx2.beginPath();
      cx2.moveTo(f2.L, f2.T + f2.ph);
      cx2.lineTo(f2.L + f2.pw, f2.T + f2.ph - f2.ph * ((TMAX / Ts[i] - TMAX / slow) / maxLead));
      cx2.strokeStyle = color(idx(w)); cx2.lineWidth = 2; cx2.stroke();
    });
    var xc2 = f2.L + f2.pw * state.t / TMAX;
    cx2.strokeStyle = fg; cx2.lineWidth = 1; cx2.setLineDash([4, 3]); cx2.beginPath(); cx2.moveTo(xc2, f2.T); cx2.lineTo(xc2, f2.T + f2.ph); cx2.stroke(); cx2.setLineDash([]);
  }

  function drawPace() {
    var kit = state.kit; if (!kit) return;
    var rows = kit.wheels.map(function (w, i) {
      var T = periodOf(w), Tn = state.sims ? S.measuredPeriod(w.k * w.p.R * w.p.R, w.d, S.EDGE_RADIUS, state.amp * Math.PI / 180, 8) : T;
      var swings = state.sims ? state.sims[i].cross.filter(function (x) { return x <= state.t; }).length : 0;
      var bi = S.BODIES.findIndex(function (b) { return b.id === w.body.id; });
      return '<tr><td><span class="swatch" style="background:' + color(bi) + '"></span>' + w.body.name + '</td><td class="num">' + fmt(w.k, 4) + '</td><td class="num">' + fmt(T * 1000, 1) + '</td><td class="num">' + fmt(Tn * 1000, 1) + '</td><td class="num">' + fmt(10 / Tn, 1) + '</td><td class="num">' + swings + '</td></tr>';
    }).join('');
    $('#pace').innerHTML = '<table><thead><tr><th>Wheel</th><th class="num">k from the mesh</th><th class="num">small-swing period (ms)</th><th class="num">period at ' + state.amp + '&deg; (ms)</th><th class="num">swings in 10 s</th><th class="num">swings so far</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="note small">Periods assume a printed knife edge of ' + S.EDGE_RADIUS + ' mm radius, which is a guess; it moves every period by the same amount and cannot change the order. Mass of each wheel: ' + fmt(kit.wheels[0].massG, 1) + ' g of solid PLA (equal to within ' + (function () { var r = 100 * (Math.max.apply(null, kit.wheels.map(function (w) { return w.mp.volume; })) / Math.min.apply(null, kit.wheels.map(function (w) { return w.mp.volume; })) - 1); return r < 0.001 ? 'less than 0.001' : fmt(r, 3); })() + '%).</p>';
  }

  /* ------------------------------------------------------------ the mesh and its sections */
  function drawLook() {
    var kit = state.kit; if (!kit) return;
    var w = kit.wheels.filter(function (x) { return x.body.id === state.which; })[0] || kit.wheels[0];
    drawMesh(w); drawSections(w);
  }

  function drawMesh(w) {
    var c = $('#mesh'), g = fit(c), ctx = g.ctx, W = g.w, H = g.h;
    ctx.clearRect(0, 0, W, H);
    var t = w.mesh.t, rx = state.rot.x, rz = state.rot.z;
    var cz = Math.cos(rz), sz = Math.sin(rz), cx = Math.cos(rx), sx = Math.sin(rx);
    var mid = [0, 0, w.p.Tc / 2];
    var scale = Math.min(W, H) / (2 * w.p.R * 1.18);
    var tris = [];
    for (var i = 0; i < t.length; i += 9) {
      var P = [];
      for (var k = 0; k < 3; k++) {
        var x = t[i + 3 * k] - mid[0], y = t[i + 3 * k + 1] - mid[1], z = t[i + 3 * k + 2] - mid[2];
        var x1 = x * cz - y * sz, y1 = x * sz + y * cz;
        var y2 = y1 * cx - z * sx, z2 = y1 * sx + z * cx;
        P.push([x1, y2, z2]);
      }
      var ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], uz = P[1][2] - P[0][2];
      var vx = P[2][0] - P[0][0], vy = P[2][1] - P[0][1], vz = P[2][2] - P[0][2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= l; ny /= l; nz /= l;
      // the camera looks along -y after rotation: a face is visible if its normal points towards +y... use y as depth
      if (ny > 0) continue;
      tris.push({ P: P, depth: (P[0][1] + P[1][1] + P[2][1]) / 3, shade: 0.28 + 0.72 * Math.max(0, 0.45 * nx + 0.35 * -ny + 0.82 * nz) });
    }
    tris.sort(function (a, b) { return b.depth - a.depth; });
    var base = css('--accent'), rgb = hexToRgb(base);
    tris.forEach(function (f) {
      ctx.beginPath();
      ctx.moveTo(W / 2 + f.P[0][0] * scale, H / 2 - f.P[0][2] * scale);
      ctx.lineTo(W / 2 + f.P[1][0] * scale, H / 2 - f.P[1][2] * scale);
      ctx.lineTo(W / 2 + f.P[2][0] * scale, H / 2 - f.P[2][2] * scale);
      ctx.closePath();
      var s = Math.min(1, f.shade);
      ctx.fillStyle = 'rgb(' + Math.round(rgb[0] * s) + ',' + Math.round(rgb[1] * s) + ',' + Math.round(rgb[2] * s) + ')';
      ctx.fill();
      ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.5; ctx.stroke();
    });
  }
  function hexToRgb(h) {
    var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h);
    if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
    var r = /(\d+)\D+(\d+)\D+(\d+)/.exec(h);
    return r ? [+r[1], +r[2], +r[3]] : [180, 80, 42];
  }

  function drawSections(w) {
    var p = w.p, R = p.R, n = p.n, Tc = p.Tc, W = 360, pad = 14, sc = (W - 2 * pad) / (2 * R);
    var rad = [], Hs = [], i;
    for (i = 0; i <= n; i++) rad.push(p.Rp + ((R - p.Rp) * i) / n);
    for (i = 1; i <= n; i++) Hs.push(i === n ? p.te : Math.max(p.te, p.te + (Tc - p.te) * (1 - Math.pow(i / n, p.b))));
    var hgt = Tc * sc + 2 * pad + 36;
    var X = function (x) { return pad + (x + R) * sc; }, Y = function (z) { return hgt - pad - 30 - z * sc; };
    var pts = [[0, Tc], [p.Rp, Tc]];
    for (i = 0; i < n; i++) { pts.push([rad[i], Hs[i]]); pts.push([rad[i + 1], Hs[i]]); }
    pts.push([R, 0]);
    var right = pts.map(function (q) { return [X(q[0]), Y(q[1])]; });
    var left = pts.slice().reverse().map(function (q) { return [X(-q[0]), Y(q[1])]; });
    var poly = right.concat(left).map(function (q) { return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' ');
    var sTop = p.slotTop / 2, sBot = p.slotBot / 2, s = sBot, sMid = sTop + (sBot - sTop) * Math.max(0, Math.min(1, p.ceilY / p.slotH));   // half width of the slot where the section cuts it (y = 0)
    var side = '<figure><svg viewBox="0 0 ' + W + ' ' + (hgt - 30).toFixed(0) + '" role="img" aria-label="Side section of the wheel through its centre">' +
      '<polygon points="' + poly + '" fill="' + css('--accent') + '" fill-opacity="0.35" stroke="' + css('--accent') + '" stroke-width="1.5"/>' +
      '<rect x="' + X(-sMid).toFixed(1) + '" y="' + Y(Tc).toFixed(1) + '" width="' + (2 * sMid * sc).toFixed(1) + '" height="' + (Tc * sc).toFixed(1) + '" fill="' + css('--card') + '" stroke="' + css('--fg') + '" stroke-width="1"/></svg>' +
      '<figcaption>Side section through the centre: ' + fmt(Tc, 1) + ' mm thick at the hub, ' + fmt(p.te, 1) + ' mm at the rim, ' + fmt(2 * R, 0) + ' mm across. The white block is the slot, cut through its middle.</figcaption></figure>';
    // plan view
    var PW = 360, ps = (PW - 2 * pad) / (2 * R), PH = PW;
    var Xp = function (x) { return pad + (x + R) * ps; }, Yp = function (y) { return PH / 2 - y * ps; };
    var rings = '';
    for (i = 0; i <= n; i += 1) {
      var pp = [];
      for (var j = 0; j < p.N; j++) { var q = S.sinCosTurns(j / p.N); pp.push(Xp(rad[i] * q[1]).toFixed(1) + ',' + Yp(rad[i] * q[0]).toFixed(1)); }
      rings += '<polygon points="' + pp.join(' ') + '" fill="none" stroke="' + css('--accent') + '" stroke-opacity="' + (i === 0 || i === n ? 1 : 0.45) + '" stroke-width="' + (i === 0 || i === n ? 1.5 : 0.8) + '"/>';
    }
    var cy = w.p.ceilY - w.d;
    var plan = '<figure><svg viewBox="0 0 ' + PW + ' ' + PH + '" role="img" aria-label="Plan view of the wheel with its slot and knife edge">' + rings +
      '<polygon points="' + S.slotPolygon(p, p.ceilY).map(function (q) { return Xp(q[0]).toFixed(1) + ',' + Yp(q[1]).toFixed(1); }).join(' ') + '" fill="' + css('--card') + '" stroke="' + css('--fg') + '"/>' +
      '<line x1="' + Xp(-sTop).toFixed(1) + '" x2="' + Xp(sTop).toFixed(1) + '" y1="' + Yp(p.ceilY).toFixed(1) + '" y2="' + Yp(p.ceilY).toFixed(1) + '" stroke="' + css('--bad') + '" stroke-width="3"/>' +
      '<circle cx="' + Xp(0).toFixed(1) + '" cy="' + Yp(cy).toFixed(1) + '" r="4" fill="' + css('--fg') + '"/></svg>' +
      '<figcaption><span class="bad">Red line</span>: the ceiling the knife edge rests on. <strong>Dot</strong>: the centre of mass, ' + fmt(w.d, 2) + ' mm below the ceiling.</figcaption></figure>';
    $('#sections').innerHTML = side + plan;
  }

  function installDrag() {
    var c = $('#mesh'), drag = null;
    c.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY, r: { x: state.rot.x, z: state.rot.z } }; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', function (e) {
      if (!drag) return;
      state.rot.z = drag.r.z + (e.clientX - drag.x) * 0.01;
      state.rot.x = Math.max(0.05, Math.min(1.55, drag.r.x - (e.clientY - drag.y) * 0.01));
      drawLook();
    });
    c.addEventListener('pointerup', function () { drag = null; });
    c.addEventListener('pointercancel', function () { drag = null; });
    c.addEventListener('keydown', function (e) {
      var step = 0.08, hit = true;
      if (e.key === 'ArrowLeft') state.rot.z -= step;
      else if (e.key === 'ArrowRight') state.rot.z += step;
      else if (e.key === 'ArrowUp') state.rot.x = Math.min(1.55, state.rot.x + step);
      else if (e.key === 'ArrowDown') state.rot.x = Math.max(0.05, state.rot.x - step);
      else hit = false;
      if (hit) { e.preventDefault(); drawLook(); }
    });
  }

  /* ------------------------------------------------------------ checks, ensemble, downloads */
  function drawChecks() {
    var kit = state.kit; if (!kit) return;
    var rows = [];
    kit.parts.forEach(function (p) {
      var er = S.edgeReport(p.mesh), ov = S.overhang(p.mesh), b = S.bounds(p.mesh), mp = S.massProps(p.mesh);
      var fits = b.size.every(function (x) { return x <= 180; });
      rows.push('<tr><td>' + p.name + (p.count > 1 ? ' &times;' + p.count : '') + '</td><td class="num">' + b.size.map(function (x) { return fmt(x, 1); }).join(' &times; ') + '</td><td class="num">' + fmt(mp.volume / 1000, 2) + '</td><td>' + (er.closed ? '<span class="ok">closed solid</span>' : '<span class="bad">NOT closed</span>') + '</td><td class="num">' + fmt(ov.worstDegFromVertical, 1) + '&deg;</td><td class="num">' + fmt(ov.flatCeilingArea, 0) + '</td><td>' + (fits && Math.abs(b.lo[2]) < 1e-6 ? '<span class="ok">on the bed, fits</span>' : '<span class="bad">check size</span>') + '</td></tr>');
    });
    var wheel = kit.wheels[0], ang = S.clearanceAngle(wheel.p);
    var list = '<table><thead><tr><th>Part</th><th class="num">size (mm)</th><th class="num">cm&sup3;</th><th>mesh</th><th class="num">steepest overhang</th><th class="num">flat ceilings (mm&sup2;)</th><th>bed</th></tr></thead><tbody>' + rows.join('') + '</tbody></table>';
    var mine = kit.wheels.map(function (w) { return w.k - w.body.k; });
    var maxErr = Math.max.apply(null, mine.map(Math.abs));
    var minWall = Math.min(wheel.p.te, wheel.p.Rp - Math.max.apply(null, S.slotPolygon(wheel.p, wheel.p.ceilY).map(function (q) { return Math.hypot(q[0], q[1]); })));
    var facts = '<ul><li>Largest difference between a wheel’s k read from its mesh and the literature value: <strong>' + maxErr.toExponential(1) + '</strong>.</li>' +
      '<li>Thinnest wall: ' + fmt(minWall, 1) + ' mm (rule: at least 0.8 mm). Edge thickness ' + fmt(wheel.p.te, 1) + ' mm.</li>' +
      '<li>The slot lets a wheel swing about ' + fmt(ang, 0) + '&deg; each way before its wall comes within 0.3 mm of the blade; the start angles offered stop at 20&deg;. The narrow ceiling lets a wheel yaw (hang crooked) by at most ' + fmt(Math.min.apply(null, kit.wheels.map(function (w) { return S.yawLimit(w.p, w.p.Tc); })), 0) + ' to ' + fmt(Math.max.apply(null, kit.wheels.map(function (w) { return S.yawLimit(w.p, w.p.Tc); })), 0) + '&deg; depending on the wheel.</li>' +
      '<li>The blade is ' + fmt(kit.bladeLen, 0) + ' mm long' + (kit.bladeLen > 176 ? ' <span class="bad">too long for a 180 mm bed</span>' : '') + '; the wheels need ' + fmt(kit.span, 0) + ' mm of it.</li></ul>';
    $('#checks').innerHTML = list + facts;
  }

  function runEnsemble() {
    var kit = state.kit; if (!kit) return;
    var btn = $('#run-ens'); btn.disabled = true;
    setTimeout(function () {
      var e = S.ensemble(kit, 400, 1);
      state.ens = e;
      var rows = e.pairs.map(function (p) {
        var a = kit.wheels[p.lo], b = kit.wheels[p.hi];
        var z = S.separation(a.body, b.body);
        return '<tr><td>' + a.body.name + ' → ' + b.body.name + '</td><td class="num">' + fmt(100 * (periodOf(b) / periodOf(a) - 1), 1) + '%</td><td class="num">' + fmt(100 * p.share, 1) + '%</td><td class="num">' + fmt(100 * p.gapMin, 1) + '%</td><td class="num">' + (z > 20 ? '&gt; 20' : fmt(z, 1)) + (a.body.sigmaAssumed || b.body.sigmaAssumed ? ' *' : '') + '</td><td class="num">' + fmt(S.swingsApart(periodOf(a), periodOf(b), 0.25), 0) + '</td></tr>';
      }).join('');
      $('#ens').innerHTML = '<table><thead><tr><th>Neighbours by k</th><th class="num">period gap as designed</th><th class="num">printed order kept</th><th class="num">smallest gap seen</th><th class="num">literature separation (&sigma;)</th><th class="num">swings to a quarter-swing lead</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        '<p class="note small">400 sets, each wheel with its own random errors: every outline off by N(0, ' + S.PRINT_SPREAD.sxy + ' mm), heights by N(0, ' + 100 * S.PRINT_SPREAD.sz + '%), the ceiling by N(0, ' + S.PRINT_SPREAD.sdc + ' mm), the wheel hanging anywhere within its yaw range, one shared knife edge of radius N(' + S.PRINT_SPREAD.rho + ', ' + S.PRINT_SPREAD.srho + ') mm. These spreads are my assumptions, not measurements. A negative smallest gap means one trial swapped the pair. The separation column is how many standard errors apart the two literature values are: below 2, the data themselves do not say which world is more centrally condensed. * Earth\'s error bar (0.0001) is my placeholder, not a published one, so a separation with Earth in it is only a guess.</p>';
      btn.disabled = false;
    }, 20);
  }

  function downloadBytes(name, bytes) {
    var blob = new Blob([bytes], { type: 'model/stl' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function drawDownloads() {
    var kit = state.kit; if (!kit) return;
    var total = 0, totalG = 0, rows = '';
    kit.parts.forEach(function (p, i) {
      var mp = S.massProps(p.mesh), g = mp.volume * S.PLA;
      var kind = p.name.indexOf('wheel') === 0 ? 'wheel' : p.name;
      var gram = kind === 'stand' ? g * 0.34 + 0.8 : kind === 'coupon' ? g * 0.8 : g * 1.012;      // stands print at 15% infill; PrusaSlicer used 1.2% more filament than the mesh's volume for the wheels
      var min = gram * MIN_PER_G[kind] * (kind === 'stand' ? 1 : 1);
      if (!p.optional) { total += min * p.count; totalG += gram * p.count; }
      rows += '<tr><td>' + p.name + (p.optional ? ' (optional)' : '') + '</td><td class="num">' + p.count + '</td><td class="num">' + fmt(gram, 1) + '</td><td class="num">' + Math.round(min) + ' min</td><td><button type="button" class="alt" data-i="' + i + '">Download STL</button></td></tr>';
    });
    $('#downloads').innerHTML = '<table><thead><tr><th>Part</th><th class="num">copies</th><th class="num">PLA each (g)</th><th class="num">time each</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="note">About <strong>' + fmt(totalG, 0) + ' g</strong> and <strong>' + fmt(total / 60, 1) + ' h</strong> for the whole set' + (total > 360 ? ' <span class="warn">(over the six hours: drop a world)</span>' : '') + ', not counting the coupon. Times are scaled from PrusaSlicer runs of the default set and are rough.</p>';
    Array.prototype.forEach.call(document.querySelectorAll('#downloads button'), function (b) {
      b.addEventListener('click', function () { var p = kit.parts[+b.getAttribute('data-i')]; downloadBytes(p.name + '.stl', S.stl(p.mesh, p.label)); });
    });
  }

  function drawAll() { setTime(state.t); drawLook(); drawChecks(); drawDownloads(); $('#ens').innerHTML = ''; }

  buildControls();
  installDrag();
  onBodies();
  window.addEventListener('resize', function () { drawSwing(); drawTraces(); drawLook(); });
  window.__swing = { state: state, S: S };
})();
