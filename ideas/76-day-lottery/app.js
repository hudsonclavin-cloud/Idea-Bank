/*
 * app.js — the page for The Day Lottery. All physics is in model.js (window.DayLottery); this
 * file draws, paces the work and words the results.
 *
 * Pacing rules (so a phone stays responsive and nothing flashes):
 *   - one requestAnimationFrame loop; every kind of stepping gets a time budget per frame;
 *   - results are drawn incrementally (a finished run adds one line and one stripe);
 *   - a chart is wiped only when something new starts on it, and each of the three chart areas
 *     (run of many, watched planet, cliff) refuses a new wipe for CLEAR_COOLDOWN ms after its
 *     last one, whatever asked for it (button, key held down, fast taps, a slider being dragged);
 *     a refused start is not lost, it happens once when the wait is over;
 *   - with prefers-reduced-motion the orbit picture is a still multiple exposure and results
 *     arrive in a few coarse updates.
 */
(function () {
  'use strict';
  const M = window.DayLottery;
  const $ = function (id) { return document.getElementById(id); };
  const mqReduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const now = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };

  const CLEAR_COOLDOWN = 700; // ms between wipes of the same chart area
  const FRAME_BUDGET = 11; // ms of stepping per frame for runs of many
  const WATCH_BUDGET = 3; // ms per frame for the single watched planet
  const TWO_PI = M.TWO_PI;

  const PRESETS = {
    mercury: { e: 0.206, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 1.75 },
    mercuryQ: { e: 0.206, alpha: 1.2e-4, kappa: 2.5e-6, law: 1, x0: 1.75 }, // this law needs a weaker tide before its odds settle
    fast: { e: 0.206, alpha: 1.2e-4, kappa: 2.5e-6, law: 0, x0: 2.25 },
    slow: { e: 0.206, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 0.25 },
    round: { e: 0.02, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 1.75 },
    stretched: { e: 0.28, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 1.75 },
  };

  const S = {
    params: M.sanitize(PRESETS.mercury),
    preset: 'mercury',
    runs: 400,
    seed: 0,
    prediction: null,
    sameSpin: false, // the next run of many gives every planet exactly the same starting spin
    ens: null, ensRunning: false, ensT0: 0, ensDrawn: 0, ensTallyAt: 0, ensOrder: null, stale: false,
    spag: null, // geometry of the run-of-many chart
    watch: null,
    viewer: null,
    sweep: null,
    lastClear: { ens: -1e9, watch: -1e9, sweep: -1e9 },
    clears: [], // time of every wipe, kept for the tests
    replayCursor: {},
  };

  // ------------------------------------------------------------ small helpers

  let palette = null;
  function colors() {
    if (palette) return palette;
    const cs = getComputedStyle(document.documentElement);
    const g = function (n) { return cs.getPropertyValue(n).trim() || '#888'; };
    palette = {
      bg: g('--bg'), ink: g('--ink'), muted: g('--muted'), faint: g('--faint'), line: g('--line'),
      accent: g('--accent'), free: g('--c-free'), p1: g('--c-p1'), p2: g('--c-p2'), other: g('--c-other'),
      undecided: g('--c-undecided'), star: g('--star'),
    };
    return palette;
  }
  function keyColor(key) {
    const c = colors();
    if (key === 'free') return c.free;
    if (key === 'undecided') return c.undecided;
    if (key === 'p1') return c.p1;
    if (key === 'p1.5') return c.accent;
    if (key === 'p2') return c.p2;
    return c.other;
  }
  function keyName(key) {
    if (key === 'free') return 'Not locked';
    if (key === 'undecided') return 'Undecided';
    return 'Locked ' + M.resonanceName(Number(key.slice(1)));
  }
  function keyBlurb(key) {
    if (key === 'p1') return 'one face to the star';
    if (key === 'p1.5') return 'three turns per two orbits, as the real Mercury';
    if (key === 'p2') return 'two turns per orbit';
    if (key === 'p0.5') return 'one turn per two orbits';
    if (key === 'free') return 'coasting to a spin that is no tidy ratio';
    if (key === 'undecided') return 'the run\'s tests could not tell before it gave up';
    return Math.round(Number(key.slice(1)) * 2) + ' turns per two orbits';
  }
  function pct(v, d) {
    return (100 * v).toFixed(d === undefined ? 1 : d) + '%';
  }
  function sig(v, n) {
    v = Number(v);
    if (!(v > 0) || v >= 0.001) return v.toPrecision(n);
    const ex = Math.floor(Math.log(v) / Math.LN10 + 1e-9);
    const m = (v / Math.pow(10, ex)).toPrecision(n).replace(/\.0+$/, '');
    const sup = '⁰¹²³⁴⁵⁶⁷⁸⁹';
    return m + ' × 10⁻' + String(-ex).split('').map(function (ch) { return sup[Number(ch)]; }).join('');
  }
  function group(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  /** Sunrise to sunrise, in orbits, for a planet turning x times per orbit. */
  function solarDay(x) {
    const d = Math.abs(x - 1);
    if (d < 1e-4) return 'never (the Sun stays over one side)';
    const v = 1 / d;
    return (v >= 100 ? group(v) : v.toFixed(v >= 10 ? 1 : 2)) + ' orbits';
  }

  /** Size a canvas to its box at device resolution; returns { ctx, w, h } in CSS pixels. */
  function fit(canvas) {
    const box = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(50, Math.floor(box.width));
    const h = Math.max(30, Math.floor(box.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: h };
  }
  function font(ctx, px, weight) {
    ctx.font = (weight || '') + ' ' + px + 'px ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif';
  }

  /** The half-integer spins that can hold a planet at this eccentricity, within [lo, hi]. */
  function resonancesIn(P, lo, hi) {
    const out = [];
    for (let p2 = Math.ceil(2 * lo); p2 <= Math.floor(2 * hi); p2++) {
      if (p2 <= 0) continue;
      if (M.libFreq(p2 / 2, P.e, P.alpha) > 1e-6) out.push(p2 / 2);
    }
    return out;
  }
  function spinRange(P, xeq) {
    const lo = Math.min(P.x0, xeq);
    const hi = Math.max(P.x0, xeq);
    let ylo = lo - 0.12;
    let yhi = hi + 0.12;
    // make room for a resonance just beyond the balance point (the planet may be caught there)
    const near = Math.round(2 * xeq) / 2;
    if (Math.abs(near - xeq) < 0.2) {
      ylo = Math.min(ylo, near - 0.08);
      yhi = Math.max(yhi, near + 0.08);
    }
    return [ylo, yhi];
  }

  // ------------------------------------------------------------ controls

  function setParams(p, presetName) {
    S.params = M.sanitize(p);
    S.preset = presetName || null;
    syncControls();
    paramsChanged();
  }
  function syncControls() {
    const P = S.params;
    $('eIn').value = String(P.e);
    $('aIn').value = String(Math.log(P.alpha) / Math.LN10);
    $('kIn').value = String(Math.log(P.kappa) / Math.LN10);
    $('xIn').value = String(P.x0);
    const radios = document.querySelectorAll('input[name="law"]');
    for (let i = 0; i < radios.length; i++) radios[i].checked = Number(radios[i].value) === P.law;
    showOutputs();
  }
  function showOutputs() {
    const P = S.params;
    $('eOut').textContent = P.e.toFixed(3);
    $('aOut').textContent = sig(P.alpha, 2);
    $('kOut').textContent = sig(P.kappa, 2);
    $('xOut').textContent = P.x0.toFixed(2) + ' turns per orbit';
    const chips = document.querySelectorAll('#presets .chip');
    for (let i = 0; i < chips.length; i++) chips[i].setAttribute('aria-pressed', chips[i].dataset.preset === S.preset ? 'true' : 'false');
  }
  function readControls() {
    const law = document.querySelector('input[name="law"]:checked');
    S.params = M.sanitize({
      e: Number($('eIn').value),
      alpha: M.pow10(Number($('aIn').value)),
      kappa: M.pow10(Number($('kIn').value)),
      x0: Number($('xIn').value),
      law: law ? Number(law.value) : 0,
    });
    S.preset = null;
    showOutputs();
    paramsChanged();
  }
  function paramsChanged() {
    renderTheory();
    drawDays();
    updatePredictText();
    if (S.ens) {
      S.stale = true;
      document.querySelector('.lottery').classList.add('stale');
      if (!S.ensRunning) $('ensStatus').textContent = 'The settings have changed since this run. Run again to see the new planet.';
    }
    $('runBtn').textContent = 'Run ' + group(S.runs) + ' planets';
    if (S.watch && !S.watch.replay) scheduleWatchRestart();
  }
  let watchTimer = 0;
  function scheduleWatchRestart() {
    // restart the watched planet once the sliders have been still for a moment
    clearTimeout(watchTimer);
    watchTimer = setTimeout(function () { startWatch(S.watch ? S.watch.seed : 1, null); }, 350);
  }

  function renderTheory() {
    const P = S.params;
    const pr = M.predict(P);
    const el = $('theory');
    let html = '<p><b>What the slow-tide formula expects</b> (Goldreich and Peale\'s 1966 argument' + (P.law === 1 ? ', applied here to the constant-Q torque' : '') + '; the simulation does not use it):</p><table>';
    for (let i = 0; i < pr.rows.length; i++) {
      const r = pr.rows[i];
      const name = r.key === 'free' ? 'Not locked, coasting to ' + pr.xeq.toFixed(3) + ' turns per orbit' : keyName(r.key);
      html += '<tr><td>' + name + '</td><td class="num">' + (r.prob > 0.9995 ? 'all' : r.prob < 0.0005 ? '<0.1%' : pct(r.prob)) + '</td></tr>';
    }
    html += '</table>';
    html += '<p>Balance point of this tide: <b>' + pr.xeq.toFixed(3) + '</b> turns per orbit. The planet is ' + (pr.from > 0 ? 'braked down' : 'spun up') + ' towards it.</p>';
    if (pr.eta > 0.15) {
      html += '<p class="warn">This tide is strong for the weakest resonance in play: in one circuit it removes ' + pct(pr.eta, 0) + ' of that resonance\'s depth (the formula assumes a few per cent at most). Expect the simulation to catch fewer planets there than the formula says; weaken the tide to see them agree.</p>';
    }
    const steps = P.steps;
    html += '<p>Stepping: ' + steps + ' steps per orbit.</p>';
    el.innerHTML = html;
  }

  function updatePredictText() {
    const P = S.params;
    const q = $('predictQ');
    const n = group(S.runs);
    const spread = S.sameSpin ? 'each with its long axis pointing a different way and its spin exactly the same' : 'each with its long axis pointing a different way and its spin a shade different (within ' + (M.DEFAULTS.jitter / 2).toFixed(2) + ' turns per orbit)';
    if (S.preset === 'mercury') {
      q.innerHTML = n + ' Mercurys start out turning 1¾ times per orbit, ' + spread + '. The tide brakes every one of them for as long as it takes. <strong>Where do most of them end up?</strong>';
    } else {
      q.innerHTML = n + ' planets with the settings in step 4 start out turning ' + P.x0.toFixed(2) + ' times per orbit, ' + spread + '. The tide works on every one of them for as long as it takes. <strong>Where do most of them end up?</strong>';
    }
  }

  // ------------------------------------------------------------ prediction

  function choose(v) {
    S.prediction = v;
    const btns = document.querySelectorAll('#choices .choice');
    let label = '';
    for (let i = 0; i < btns.length; i++) {
      const on = btns[i].dataset.v === v;
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) label = btns[i].querySelector('b').textContent;
    }
    $('predictNote').textContent = 'Your prediction: “' + label + '”. Now run it.';
    if (S.ens && !S.ensRunning && !S.stale) renderVerdict();
  }

  // ------------------------------------------------------------ the run of many

  function canClear(area) {
    return now() - S.lastClear[area] >= CLEAR_COOLDOWN;
  }
  function noteClear(area) {
    S.lastClear[area] = now();
    S.clears.push({ t: S.lastClear[area], area: area });
    if (S.clears.length > 400) S.clears.splice(0, 200);
  }
  let ensTimer = 0;
  function startEnsemble() {
    if (S.ensRunning) return false;
    if (!canClear('ens')) {
      clearTimeout(ensTimer);
      ensTimer = setTimeout(startEnsemble, CLEAR_COOLDOWN - (now() - S.lastClear.ens) + 5);
      return false;
    }
    noteClear('ens');
    S.seed++;
    $('seedOut').textContent = String(S.seed);
    const P = M.sanitize(Object.assign({}, S.params, { jitter: S.sameSpin ? 0 : M.DEFAULTS.jitter }));
    S.ens = M.createEnsemble(P, S.runs, S.seed);
    S.ensRunning = true;
    S.ensT0 = now();
    S.ensDrawn = 0;
    S.ensTallyAt = 0;
    S.stale = false;
    S.replayCursor = {};
    document.querySelector('.lottery').classList.remove('stale');
    // stripes: order of the starting long-axis angle, folded to 0–180°
    const n = S.ens.runs;
    const ang = new Float64Array(n);
    const idx = new Array(n);
    for (let i = 0; i < n; i++) {
      let a = M.initialState(P, M.mixSeed(S.seed, i)).th0;
      if (a < 0) a += M.PI;
      ang[i] = a;
      idx[i] = i;
    }
    idx.sort(function (a, b) { return ang[a] - ang[b] || a - b; });
    S.ensOrder = new Int32Array(n);
    for (let r = 0; r < n; r++) S.ensOrder[idx[r]] = r;
    S.spag = null;
    drawSpagFrame();
    drawBarcodeFrame();
    $('spagLabels').textContent = '';
    $('tally').textContent = '';
    $('verdict').textContent = '';
    $('caveat').textContent = '';
    $('barNote').textContent = '';
    $('runBtn').disabled = true;
    $('stopBtn').disabled = false;
    $('ensStatus').classList.remove('warn');
    $('ensStatus').textContent = 'Following ' + group(n) + ' planets…';
    $('progFill').style.width = '0%';
    return true;
  }
  function stopEnsemble() {
    if (!S.ensRunning) return;
    S.ensRunning = false;
    finishEnsemble(true);
  }
  function finishEnsemble(stopped) {
    const ens = S.ens;
    drawNewTraces(true);
    renderTally(true);
    $('runBtn').disabled = false;
    $('stopBtn').disabled = true;
    $('runBtn').textContent = 'Run ' + group(S.runs) + ' more (new seed)';
    const secs = ((now() - S.ensT0) / 1000).toFixed(1);
    $('progFill').style.width = (100 * ens.finished / ens.runs).toFixed(1) + '%';
    $('ensStatus').textContent = (stopped ? 'Stopped after ' + group(ens.finished) + ' of ' + group(ens.runs) + ' planets' : group(ens.finished) + ' planets followed to their endings') +
      ' in ' + secs + ' s (' + group(ens.steps / 1e6) + ' million steps). Seed ' + S.seed + ': the same seed and settings give exactly these planets again.';
    renderBarNote();
    renderVerdict();
  }
  function ensembleFrame(budget) {
    const ens = S.ens;
    const t0 = now();
    let done = false;
    do {
      done = ens.advance(40000);
    } while (!done && now() - t0 < budget);
    const coarse = mqReduced.matches ? 1000 : 180;
    if (done || now() - S.ensTallyAt > coarse) {
      S.ensTallyAt = now();
      drawNewTraces(false);
      renderTally(false);
      $('progFill').style.width = (100 * ens.finished / ens.runs).toFixed(1) + '%';
      if (!done) {
        const el = (now() - S.ensT0) / 1000;
        const eta = ens.finished > 3 ? el * (ens.runs - ens.finished) / ens.finished : NaN;
        $('ensStatus').textContent = group(ens.finished) + ' of ' + group(ens.runs) + ' planets settled' + (eta === eta ? ', about ' + Math.max(1, Math.round(eta)) + ' s to go' : '') + '.';
      }
    }
    if (done) {
      S.ensRunning = false;
      finishEnsemble(false);
    }
  }

  // --- the chart of every run

  function spagGeometry() {
    const c = fit($('spag'));
    const P = S.ens ? S.ens.params : S.params;
    const xeq = M.equilibriumSpin(P.e, P.law);
    const yr = spinRange(P, xeq);
    return { ctx: c.ctx, w: c.w, h: c.h, l: 44, r: 12, t: 10, b: 26, y0: yr[0], y1: yr[1], tMax: S.spag ? S.spag.tMax : 0, P: P, xeq: xeq };
  }
  function sx(g, t) { return g.l + (g.w - g.l - g.r) * t / g.tMax; }
  function sy(g, x) { return g.t + (g.h - g.t - g.b) * (g.y1 - x) / (g.y1 - g.y0); }
  function drawSpinAxes(g, withTime, noLabel) {
    const ctx = g.ctx;
    const c = colors();
    ctx.clearRect(0, 0, g.w, g.h);
    font(ctx, 11);
    ctx.textBaseline = 'middle';
    const res = resonancesIn(g.P, g.y0, g.y1);
    ctx.lineWidth = 1;
    for (let i = 0; i < res.length; i++) {
      const y = Math.round(sy(g, res[i])) + 0.5;
      ctx.strokeStyle = c.line;
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(g.l, y); ctx.lineTo(g.w - g.r, y); ctx.stroke();
      ctx.fillStyle = c.muted;
      ctx.textAlign = 'right';
      ctx.fillText(M.resonanceName(res[i]), g.l - 6, y);
    }
    const ye = Math.round(sy(g, g.xeq)) + 0.5;
    ctx.strokeStyle = c.faint;
    ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(g.l, ye); ctx.lineTo(g.w - g.r, ye); ctx.stroke();
    ctx.setLineDash([]);
    let clash = false;
    for (let i = 0; i < res.length; i++) if (Math.abs(sy(g, res[i]) - ye) < 12) clash = true;
    if (!clash) {
      ctx.fillStyle = c.faint;
      ctx.textAlign = 'right';
      ctx.fillText(g.xeq.toFixed(2), g.l - 6, ye);
    }
    if (!noLabel) {
      ctx.save();
      ctx.translate(11, g.t + (g.h - g.t - g.b) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = c.muted;
      ctx.fillText('spin, turns per orbit', 0, 0);
      ctx.restore();
    }
    if (withTime && g.tMax > 0) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = c.muted;
      const span = g.tMax;
      let stepT = Math.pow(10, Math.floor(Math.log(span / 4) / Math.LN10));
      if (span / stepT > 10) stepT *= 5;
      else if (span / stepT > 5) stepT *= 2;
      for (let t = 0; t <= span; t += stepT) {
        const x = sx(g, t);
        ctx.fillRect(Math.round(x), g.h - g.b, 1, 4);
        if (x > g.l + 14 && x < g.w - 78) ctx.fillText(group(t), x, g.h - 8);
      }
      ctx.textAlign = 'right';
      ctx.fillText('orbits', g.w - g.r, g.h - 8);
    }
  }
  /**
   * What a finished planet does after the run stopped following it, drawn to the right edge:
   * a locked one stays on its resonance (solid, in its colour); a free one coasts to its limit
   * (dotted: an exponential through the last points of its trace, not simulated).
   */
  function drawAfter(g, tr, alpha) {
    const ctx = g.ctx;
    const n = tr.t.length;
    if (tr.key === 'undecided' || !(g.tMax > tr.orbits)) return;
    ctx.strokeStyle = keyColor(tr.key);
    if (tr.key !== 'free') {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(sx(g, tr.orbits), sy(g, tr.end));
      ctx.lineTo(g.w - g.r, sy(g, tr.end));
      ctx.stroke();
    } else {
      const tn = tr.t[n - 1];
      const xn = tr.x[n - 1];
      const j = Math.max(0, n - 7);
      let k = 0;
      if (n > 2 && (tr.x[j] - tr.end) * (xn - tr.end) > 0 && Math.abs(xn - tr.end) > 1e-4) k = Math.log((tr.x[j] - tr.end) / (xn - tr.end)) / (tn - tr.t[j]);
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1;
      ctx.setLineDash([1.5, 3.5]);
      ctx.beginPath();
      ctx.moveTo(sx(g, tn), sy(g, xn));
      for (let s = 1; s <= 24; s++) {
        const t = tn + (g.tMax - tn) * s / 24;
        ctx.lineTo(sx(g, t), sy(g, k > 0 ? tr.end + (xn - tr.end) * Math.exp(-k * (t - tn)) : (s === 1 ? xn : tr.end)));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }
  function drawSpagFrame() {
    const g = spagGeometry();
    drawSpinAxes(g, false);
  }
  function drawTrace(g, tr) {
    const ctx = g.ctx;
    // the way there, the same grey for every planet: nothing marks the ones that will be caught
    ctx.strokeStyle = keyColor('free');
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < tr.t.length; i++) {
      const x = sx(g, tr.t[i]);
      const y = sy(g, tr.x[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (tr.key !== 'free' && tr.key !== 'undecided') {
      ctx.fillStyle = keyColor(tr.key);
      ctx.beginPath(); ctx.arc(sx(g, tr.orbits), sy(g, tr.end), 2.2, 0, TWO_PI); ctx.fill();
    }
    drawAfter(g, tr, tr.key === 'free' ? 0.16 : 0.85);
  }
  function spagLabels() {
    const ens = S.ens;
    const box = $('spagLabels');
    if (!ens || !S.spag || !ens.finished) { box.textContent = ''; return; }
    const g = spagGeometry();
    const rows = ens.table();
    let html = '';
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.kind === 'undecided') continue;
      let y;
      let text;
      if (r.kind === 'locked') {
        y = sy(g, r.p) - 17;
        text = group(r.count) + ' held at ' + M.resonanceName(r.p);
      } else {
        y = sy(g, g.xeq) - 17;
        text = group(r.count) + ' coasting to ' + g.xeq.toFixed(2);
      }
      html += '<span style="top:' + Math.max(0, y).toFixed(0) + 'px;color:' + keyColor(r.key) + '">' + text + '</span>';
    }
    box.innerHTML = html;
  }
  function drawNewTraces(force) {
    const ens = S.ens;
    if (!ens || !ens.finished) return;
    const fresh = ens.newlyFinished;
    let need = 0;
    for (let i = 0; i < fresh.length; i++) need = Math.max(need, ens.traces[fresh[i]].orbits);
    let redrawAll = force || !S.spag;
    if (!S.spag) {
      if (ens.finished < Math.min(8, ens.runs) && !force) return; // wait for a few to set the time axis
      S.spag = { tMax: 0 };
    }
    if (need > S.spag.tMax) {
      let m = 0;
      for (let i = 0; i < ens.runs; i++) if (ens.traces[i]) m = Math.max(m, ens.traces[i].orbits);
      S.spag.tMax = m * 1.25;
      redrawAll = true;
    }
    const g = spagGeometry();
    if (redrawAll) {
      drawSpinAxes(g, true);
      for (let i = 0; i < ens.runs; i++) if (ens.traces[i] && ens.traces[i].key === 'free') drawTrace(g, ens.traces[i]);
      for (let i = 0; i < ens.runs; i++) if (ens.traces[i] && ens.traces[i].key !== 'free') drawTrace(g, ens.traces[i]);
      drawBarcodeFrame();
      for (let i = 0; i < ens.runs; i++) if (ens.outcomes[i]) drawStripe(i);
    } else {
      for (let i = 0; i < fresh.length; i++) {
        drawTrace(g, ens.traces[fresh[i]]);
        drawStripe(fresh[i]);
      }
    }
    fresh.length = 0;
    spagLabels();
    $('spagCap').textContent = 'Each line is one planet: its spin, in turns per orbit, against time. Every planet is grey on the way. A dot marks where one was caught, and its coloured line runs on along the resonance that holds it. A run stops following a planet once its fate is settled; the dotted grey tails are its coast to the tide\'s balance point (the dashed rule), extrapolated, not simulated.';
  }

  // --- stripes

  let barGeom = null;
  function drawBarcodeFrame() {
    const c = fit($('barcode'));
    barGeom = c;
    c.ctx.clearRect(0, 0, c.w, c.h);
  }
  function drawStripe(i) {
    if (!barGeom || !S.ens || !S.ens.outcomes[i]) return;
    const n = S.ens.runs;
    const r = S.ensOrder[i];
    const x0 = Math.floor(barGeom.w * r / n);
    const x1 = Math.max(x0 + 1, Math.floor(barGeom.w * (r + 1) / n));
    const key = S.ens.outcomes[i].key;
    barGeom.ctx.globalAlpha = key === 'free' ? 0.55 : 1;
    barGeom.ctx.fillStyle = keyColor(key);
    barGeom.ctx.fillRect(x0, 0, x1 - x0, barGeom.h);
    barGeom.ctx.globalAlpha = 1;
  }

  // --- the tally

  const tallyRows = {};
  function renderTally(final) {
    const ens = S.ens;
    const box = $('tally');
    if (!ens || !ens.finished) return;
    const n = ens.finished;
    const pr = M.predict(ens.params);
    const theory = {};
    for (let i = 0; i < pr.rows.length; i++) theory[pr.rows[i].key] = pr.rows[i].prob;
    const rows = ens.table();
    const seen = {};
    for (let i = 0; i < rows.length; i++) seen[rows[i].key] = true;
    // outcomes the formula expects but no run has reached yet are shown too, with a count of zero
    for (const key of Object.keys(theory)) {
      if (!seen[key] && theory[key] >= 0.001) {
        const ci = M.wilson(0, n);
        rows.push({ key: key, kind: key === 'free' ? 'free' : 'locked', p: key === 'free' ? null : Number(key.slice(1)), count: 0, share: 0, lo: ci[0], hi: ci[1] });
      }
    }
    const rank = function (r) { return r.kind === 'locked' ? -r.p : r.kind === 'free' ? 100 : 200; };
    rows.sort(function (a, b) { return rank(a) - rank(b); });
    const keep = {};
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      keep[r.key] = true;
      let el = tallyRows[r.key];
      if (!el || el.parentNode !== box) {
        el = document.createElement('button');
        el.type = 'button';
        el.className = 'tally-row';
        el.dataset.key = r.key;
        el.innerHTML = '<span class="tally-head"><span class="tally-name"><span class="swatch"></span><span class="nm"></span></span><span class="tally-num"></span></span>' +
          '<span class="tally-bar"><span class="tally-fill"></span><span class="tally-ci"></span><span class="tally-th"></span></span><span class="tally-sub"></span>';
        el.querySelector('.swatch').style.background = keyColor(r.key);
        el.querySelector('.tally-fill').style.background = keyColor(r.key);
        tallyRows[r.key] = el;
      }
      if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
      el.querySelector('.nm').textContent = keyName(r.key) + ' — ' + keyBlurb(r.key);
      el.querySelector('.tally-num').textContent = group(r.count) + ' of ' + group(n) + ' · ' + pct(r.share) + ' (95% interval ' + pct(r.lo) + ' to ' + pct(r.hi) + ')';
      el.querySelector('.tally-fill').style.width = pct(r.share, 2);
      const ci = el.querySelector('.tally-ci');
      ci.style.left = pct(r.lo, 2);
      ci.style.width = pct(Math.max(0.002, r.hi - r.lo), 2);
      const th = el.querySelector('.tally-th');
      if (theory[r.key] !== undefined) {
        th.style.display = '';
        th.style.left = 'calc(' + pct(theory[r.key], 2) + ' - 1px)';
      } else th.style.display = 'none';
      let sub = '';
      if (r.kind === 'locked') {
        sub = 'Sunrise to sunrise: ' + solarDay(r.p) + '. ';
        sub += theory[r.key] !== undefined ? 'Slow-tide formula: ' + pct(theory[r.key]) + ' (the upright mark).' : 'The slow-tide formula does not expect this ending.';
      } else if (r.kind === 'free') {
        sub = r.count ? freeSummary(ens, pr.xeq) + ' ' : '';
        sub += 'Tide balance by formula: ' + pr.xeq.toFixed(3) + (theory.free !== undefined ? '; expected share ' + pct(theory.free) + '.' : '.');
      } else {
        sub = undecidedSummary(ens);
      }
      if (final && r.count) sub += ' Tap to replay one.';
      el.querySelector('.tally-sub').textContent = sub;
      el.disabled = !r.count;
    }
    for (const key of Object.keys(tallyRows)) {
      if (!keep[key] && tallyRows[key].parentNode === box) box.removeChild(tallyRows[key]);
    }
  }

  /**
   * The undecided row. It says which tests these planets did not pass and what their spins were
   * over the last orbit, and nothing about what they were doing: "undecided" is a limit of the
   * run's tests, not a finding that a spin was still changing.
   */
  function undecidedSummary(ens) {
    let lo = Infinity;
    let hi = -Infinity;
    let olo = Infinity;
    let ohi = -Infinity;
    for (let k = 0; k < ens.runs; k++) {
      const o = ens.outcomes[k];
      if (!o || o.kind !== 'undecided') continue;
      if (o.x < lo) lo = o.x;
      if (o.x > hi) hi = o.x;
      if (o.orbits < olo) olo = o.orbits;
      if (o.orbits > ohi) ohi = o.orbits;
    }
    if (!(hi >= lo)) return '';
    return 'The run\'s tests could not tell how these planets ended before it stopped following them, after ' +
      (ohi > olo ? group(olo) + ' to ' + group(ohi) : group(olo)) + ' orbits (16 braking times and more): none passed the test for being locked, the test for a spin at rest, or the last-resort test for a steady average spin. ' +
      'Over their last orbit they turned between ' + lo.toFixed(3) + ' and ' + hi.toFixed(3) + ' times. That is a limit of these tests and says nothing more about what the planets were doing.';
  }

  /** A weaker resonance's name if x sits on a quarter- or sixth-integer spin (5:4, 7:6 …), else null. */
  function weakName(x) {
    for (const d of [4, 6]) {
      const k = Math.round(x * d);
      if (Math.abs(x - k / d) < 0.002 && (k * 2) % d !== 0) return k + ':' + d;
    }
    return null;
  }
  /**
   * Did a planet that is not locked end at the tide's balance point, or within 0.005 of it? One
   * followed to the end at a quarter- or sixth-integer spin more than 0.003 away does not count:
   * it is named as that weaker resonance.
   */
  function nearBalance(o, xeq) {
    const followed = o.how === 'settled' || o.how === 'steady'; // not extrapolated
    return Math.abs(o.x - xeq) < 0.005 && !(weakName(o.x) && followed && Math.abs(o.x - xeq) > 0.003);
  }
  /** Where the planets that are not locked ended up, in words. */
  function freeSummary(ens, xeq) {
    let nb = 0;
    let lo = Infinity;
    let hi = -Infinity;
    const weak = {};
    const weakAvg = {}; // the same spins, reached by the last-resort test (how === 'steady')
    let other = 0;
    let olo = Infinity;
    let ohi = -Infinity;
    let avg = 0; // how many of the planets counted here were passed by the last-resort test
    for (let k = 0; k < ens.runs; k++) {
      const o = ens.outcomes[k];
      if (!o || o.kind !== 'free') continue;
      const name = weakName(o.x);
      if (o.how === 'steady') avg++;
      if (nearBalance(o, xeq)) {
        nb++;
        if (o.x < lo) lo = o.x;
        if (o.x > hi) hi = o.x;
      } else if (name && o.how === 'settled') weak[name] = (weak[name] || 0) + 1;
      else if (name && o.how === 'steady') weakAvg[name] = (weakAvg[name] || 0) + 1;
      else {
        other++;
        if (o.x < olo) olo = o.x;
        if (o.x > ohi) ohi = o.x;
      }
    }
    const span = function (a, b) { return b - a < 0.0005 ? a.toFixed(3) : a.toFixed(3) + '–' + b.toFixed(3); };
    const parts = [];
    if (nb) parts.push(group(nb) + ' at or coasting to ' + span(lo, hi) + ' turns per orbit (sunrise to sunrise ' + solarDay(0.5 * (lo + hi)) + ')');
    for (const name of Object.keys(weak)) parts.push(group(weak[name]) + ' resting on ' + name + ', a weaker, higher-order resonance the formula ignores');
    for (const name of Object.keys(weakAvg)) parts.push(group(weakAvg[name]) + ' averaging ' + name + ', a weaker, higher-order resonance the formula ignores');
    if (other) parts.push(group(other) + ' steady at ' + span(olo, ohi) + ', short of the balance point');
    let text = parts.join('; ') + '.';
    if (avg) {
      const st = M.STEADY;
      text += ' For ' + group(avg) + ' of these the spin given is an average: ' + (avg === 1 ? 'it' : 'they') + ' did not pass the test for a spin at rest, but ' + (avg === 1 ? 'its' : 'their') +
        ' average spin over each of the run\'s last ' + st.blocks + ' stretches of ' + group(st.block) + ' orbits was the same to within ' + st.tol + ' turns per orbit.';
    }
    return text;
  }

  function renderVerdict() {
    const ens = S.ens;
    const el = $('verdict');
    if (!ens || !ens.finished) { el.textContent = ''; $('caveat').textContent = ''; return; }
    const rows = ens.table();
    let top = rows[0];
    for (let i = 1; i < rows.length; i++) if (rows[i].count > top.count) top = rows[i];
    const n = ens.finished;
    const cnt = function (key) { return ens.tally[key] || 0; };
    let text = '';
    if (S.prediction) {
      const split = top.share < 0.6;
      const right = S.prediction === 'split' ? split : (!split && S.prediction === top.key);
      text += right ? 'You called it. ' : 'Not what you predicted. ';
    }
    const undText = function (k) { return (k === 1 ? ' is' : ' are') + ' undecided: the run\'s tests could not tell how ' + (k === 1 ? 'it' : 'they') + ' ended before it stopped following ' + (k === 1 ? 'it' : 'them') + ' (the Undecided row says which tests). '; };
    if (top.key === 'undecided') text += group(top.count) + ' of ' + group(n) + undText(top.count);
    else text += group(top.count) + ' of ' + group(n) + ' ended ' + (top.key === 'free' ? 'not locked at all' : keyName(top.key).toLowerCase()) + '. ';
    const P = ens.params;
    const xeq = M.equilibriumSpin(P.e, P.law);
    if (top.key === 'free') {
      // only the planets the Not locked row counts as at or near the balance point are said to be coasting to it
      let near = 0;
      for (let k = 0; k < ens.runs; k++) if (ens.outcomes[k] && ens.outcomes[k].kind === 'free' && nearBalance(ens.outcomes[k], xeq)) near++;
      const where = 'about ' + xeq.toFixed(2) + ' turns per orbit, the one spin at which this tide\'s push near closest approach, where the star sweeps across the sky faster than the planet turns, cancels its braking over the rest of the orbit';
      if (near === top.count) text += 'They are coasting to ' + where + '. ';
      else if (near > 0) text += group(near) + ' of them are at or coasting to ' + where + '; the other ' + group(top.count - near) + ' ended at other spins, which the Not locked row lists. ';
      else text += 'They did not end at the spin where this tide\'s push and its braking cancel (' + xeq.toFixed(2) + ' turns per orbit); the Not locked row lists where they ended. ';
    }
    if (!cnt('p1') && xeq > 1.03 && P.x0 > xeq) {
      text += 'None ended with one face to the star, and under this tide law none could on an orbit this stretched: braking stops at ' + xeq.toFixed(2) + ', well short of one turn per orbit. ';
    }
    if (cnt('p1.5') && top.key !== 'p1.5') {
      const w = M.wilson(cnt('p1.5'), n);
      text += group(cnt('p1.5')) + ' (' + pct(cnt('p1.5') / n) + ', 95% interval ' + pct(w[0]) + ' to ' + pct(w[1]) + ') were caught on the way down at three turns per two orbits, which is where the real Mercury is. ';
    }
    if (cnt('undecided') && top.key !== 'undecided') text += group(cnt('undecided')) + undText(cnt('undecided'));
    text += P.jitter > 0
      ? 'Nothing differed between them but the starting angle and a small spread in starting spin: each began within ' + (P.jitter / 2).toFixed(2) + ' turns per orbit of ' + P.x0.toFixed(2) + '.'
      : 'Nothing differed between them but the starting angle: every one began at exactly ' + P.x0.toFixed(2) + ' turns per orbit, so the share caught here is that of one exact spin, which need not be the lottery\'s odds.';
    el.textContent = text;
    $('caveat').textContent = 'This is the answer of one textbook tide law on a fixed orbit, not the odds for a real planet. For Mercury, tide laws fitted to how rock flexes, which this page does not simulate, are reported to make three turns per two orbits the likeliest ending or a certain one, and under them the balance point these planets coast to is not a stable resting place (Makarov 2012; Noyelles and others 2014). And where this page\'s tide law was run on an orbit left free to wander, most of the planets that ended at 3:2 were caught not at their first meeting with the resonance but at a later one (Correia and Laskar 2004).';
  }

  /** Under the stripes: how bunched this run's endings are along the strip, as counted. */
  function renderBarNote() {
    const ens = S.ens;
    const el = $('barNote');
    if (!ens || !ens.finished) { el.textContent = ''; return; }
    const g = M.stripGroups(ens.outcomes);
    const P = ens.params;
    const chance = Math.round(g.shuffled);
    let text = P.jitter > 0
      ? 'In this run the starting spins were spread over ' + (P.x0 - P.jitter / 2).toFixed(2) + ' to ' + (P.x0 + P.jitter / 2).toFixed(2) + ' turns per orbit. '
      : 'In this run every planet started at exactly ' + P.x0.toFixed(4) + ' turns per orbit. ';
    if (g.caught === 0) text += 'No planet was held by a resonance, so the strip is one colour.';
    else if (g.caught === g.n) text += 'Every planet was held by a resonance, so there is nothing to bunch.';
    else {
      text += 'The ' + group(g.caught) + ' planets held by a resonance fall into ' + group(g.groups) + ' unbroken group' + (g.groups === 1 ? '' : 's') + ' of neighbours along the strip; dealt out at random they would make about ' + group(chance) + '. ';
      // how far below chance, in standard deviations of the number of groups on a ring
      const k = g.caught;
      const n = g.n;
      const sd = n > 2 ? Math.sqrt(k * (k - 1) * (n - k) * (n - k - 1) / ((n - 1) * (n - 1) * (n - 2))) : 0;
      const bunched = sd > 0 && (g.shuffled - g.groups) / sd >= 3;
      if (P.jitter > 0) text += bunched ? 'That is fewer groups than chance would make, even with the spread in spin.' : 'Tick the box and run again to see the same strip with every planet at exactly one spin.';
      else if (bunched && g.groups <= 0.6 * g.shuffled) text += 'At one exact spin the starting angle decides the ending, band by band. Which bands depends on the exact spin (for the Mercury preset a change of 0.0001 turns per orbit moves them to other angles; README, section Q), so the share caught at one exact spin is not the lottery\'s odds.';
      else if (bunched) text += 'That is fewer groups than chance would make: at one exact spin the endings are bunched by starting angle here too, if less sharply than at the Mercury preset. The share caught at one exact spin is not the lottery\'s odds.';
      else text += 'That is no different from chance with this many planets. If there are bands at these settings they are finer than this strip can show; either way the share caught at one exact spin need not be the lottery\'s odds.';
    }
    el.textContent = text;
  }

  function replay(key) {
    const ens = S.ens;
    if (!ens) return;
    const list = [];
    for (let i = 0; i < ens.runs; i++) if (ens.outcomes[i] && ens.outcomes[i].key === key) list.push(i);
    if (!list.length) return;
    const k = (S.replayCursor[key] || 0) % list.length;
    S.replayCursor[key] = k + 1;
    const i = list[k];
    startWatch(M.mixSeed(ens.seed, i), { params: ens.params, index: i, key: key });
    const target = $('watchH');
    if (target && target.scrollIntoView) target.scrollIntoView({ block: 'start', behavior: 'auto' });
  }

  // ------------------------------------------------------------ one watched planet

  function startWatch(seed, replayInfo) {
    clearTimeout(watchTimer);
    if (!canClear('watch')) {
      watchTimer = setTimeout(function () { startWatch(seed, replayInfo); }, CLEAR_COOLDOWN - (now() - S.lastClear.watch) + 5);
      return false;
    }
    noteClear('watch');
    const P = replayInfo ? replayInfo.params : S.params;
    const run = M.createRun(P, seed, { strobe: true });
    const keff = P.kappa * M.tideOmega(P.e);
    const xeq = M.equilibriumSpin(P.e, P.law);
    // a guess at how long the planet takes, to set the pace and the time axis (the axis grows if it is wrong)
    const guess = Math.max(2000, (Math.log(Math.max(1.5, Math.abs(P.x0 - xeq) / 0.12)) + 0.5) / (keff * TWO_PI));
    S.watch = {
      run: run, seed: seed, params: P, xeq: xeq, replay: replayInfo || null,
      tMax: guess * 1.15, pace: guess / 14, // orbits per second: a typical planet takes about 14 s to watch
      carry: 0, last: now(), paused: false,
      strobeDrawn: 0, traceRef: null, traceDrawn: 0, roAt: 0, doneShown: false,
      post: null, // after a capture: the same planet followed on, to show its rocking die down
    };
    S.viewer = null;
    drawWatchFrame();
    $('pauseBtn').textContent = 'Pause';
    $('pauseBtn').setAttribute('aria-pressed', 'false');
    $('watchHint').textContent = replayInfo
      ? 'Replaying planet ' + (replayInfo.index + 1) + ' of the last run of many, which ended ' + keyName(replayInfo.key).toLowerCase() + '. Tap the row again for another like it.'
      : 'After a run of many planets, tap a row of the results to replay one planet that ended that way. Same seed, same planet, same ending.';
    return true;
  }
  function watchGeometry() {
    const c = fit($('trace'));
    const W = S.watch;
    const yr = spinRange(W.params, W.xeq);
    const split = Math.round(c.h * 0.56);
    return {
      ctx: c.ctx, w: c.w, h: split, fullH: c.h, l: 44, r: 12, t: 8, b: 8, y0: yr[0], y1: yr[1], tMax: W.tMax, P: W.params, xeq: W.xeq,
      st: split + 6, sb: c.h - 24, // the band of dots
    };
  }
  function drawWatchFrame() {
    const g = watchGeometry();
    const ctx = g.ctx;
    const c = colors();
    ctx.clearRect(0, 0, g.w, g.fullH);
    drawSpinAxes(g, false, true);
    // band of dots
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 1;
    ctx.strokeRect(g.l + 0.5, g.st + 0.5, g.w - g.l - g.r - 1, g.sb - g.st - 1);
    const mid = Math.round((g.st + g.sb) / 2) + 0.5;
    ctx.beginPath(); ctx.moveTo(g.l, mid); ctx.lineTo(g.w - g.r, mid); ctx.stroke();
    font(ctx, 10);
    ctx.fillStyle = c.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('+90°', g.l - 6, g.st + 6);
    ctx.fillText('at star', g.l - 6, mid);
    ctx.fillText('−90°', g.l - 6, g.sb - 6);
    // time axis
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    font(ctx, 11);
    let stepT = Math.pow(10, Math.floor(Math.log(g.tMax / 4) / Math.LN10));
    if (g.tMax / stepT > 10) stepT *= 5;
    else if (g.tMax / stepT > 5) stepT *= 2;
    for (let t = 0; t <= g.tMax; t += stepT) {
      const x = sx(g, t);
      ctx.fillRect(Math.round(x), g.sb, 1, 4);
      if (x > g.l + 14 && x < g.w - 78) ctx.fillText(group(t), x, g.fullH - 6);
    }
    ctx.textAlign = 'right';
    ctx.fillText('orbits', g.w - g.r, g.fullH - 6);
    S.watch.geom = g;
    S.watch.strobeDrawn = 0;
    S.watch.traceRef = null;
    S.watch.traceDrawn = 0;
    S.watch.doneShown = false;
  }
  function drawWatchData() {
    const W = S.watch;
    const run = W.run;
    if (watchOrbit(W) > W.tMax) {
      if (!canClear('watch')) return; // wait; the data keeps accumulating
      noteClear('watch');
      W.tMax *= 1.6;
      drawWatchFrame();
    }
    const g = W.geom;
    const ctx = g.ctx;
    // spin trace (the model halves its trace when it fills; then redraw the line from the start)
    if (W.traceRef !== run.traceT) {
      if (W.traceRef) drawSpinAxes(g, false, true); // wipes the top band only; the same line is drawn again below
      W.traceRef = run.traceT;
      W.traceDrawn = 0;
    }
    const key = run.done ? run.outcome.key : null;
    ctx.strokeStyle = colors().ink;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    const n = run.traceT.length;
    let i = Math.max(0, W.traceDrawn - 1);
    ctx.moveTo(sx(g, run.traceT[i]), sy(g, run.traceX[i]));
    for (i = i + 1; i < n; i++) ctx.lineTo(sx(g, run.traceT[i]), sy(g, run.traceX[i]));
    ctx.stroke();
    W.traceDrawn = n;
    // dots: direction of the long axis at each periapsis
    const st = run.strobe;
    const span = g.sb - g.st - 4;
    const total = st.length;
    const stride = Math.max(1, Math.floor(total / 40000));
    // grey while it slips; its outcome's colour from the orbit the hold began
    let heldFrom = Infinity;
    if (key && key !== 'free' && key !== 'undecided') {
      heldFrom = run.outcome.orbits - Math.max(64, Math.ceil(8 / M.libFreq(run.outcome.p, W.params.e, W.params.alpha)));
    }
    ctx.globalAlpha = 0.75;
    for (let k = W.strobeDrawn; k < total; k += stride) {
      const x = sx(g, k + 1);
      const y = g.st + 2 + span * (0.5 - st[k] / Math.PI);
      ctx.fillStyle = k >= heldFrom ? keyColor(key) : colors().muted;
      ctx.fillRect(x, y, 1.2, 1.2);
    }
    ctx.globalAlpha = 1;
    W.strobeDrawn = total;
  }
  function watchOrbit(W) {
    return W.post ? W.post.base + W.post.sp.orbit : W.run.orbit;
  }
  /**
   * A run ends as soon as a planet has been held for eight libration periods. For the planet
   * being watched we keep stepping the same equations for four more braking times, so the
   * picture can show what "caught" means: the rocking about the star's direction dying down.
   */
  function postStart(W) {
    const P = W.params;
    const run = W.run;
    const sp = M.createSpinner({ e: P.e, alpha: P.alpha, kappa: P.kappa, law: P.law, steps: P.steps, th: run.th, w: run.w });
    const keff = P.kappa * M.tideOmega(P.e);
    const p = run.outcome.p;
    W.post = {
      sp: sp, base: run.orbit, left: Math.min(400000, Math.ceil(4 / (keff * TWO_PI))),
      centre: M.hansen(p, P.e) < 0 ? M.PI / 2 : 0, // which way the long axis settles at closest approach
      span: Math.max(40, Math.ceil(2 / M.libFreq(p, P.e, P.alpha))), // two libration periods, in orbits
      winTurns: sp.turnsTotal(), winOrbit: 0, amp0: NaN, done: false,
    };
    W.post.amp0 = rocking(W);
  }
  function postPeri(sp) {
    const W = S.watch;
    const Q = W.post;
    let a = sp.th;
    if (a > M.PI / 2) a -= M.PI;
    else if (a <= -M.PI / 2) a += M.PI;
    W.run.strobe.push(a);
    if (sp.orbit - Q.winOrbit >= 64) {
      const T = sp.turnsTotal();
      W.run.traceT.push(Q.base + sp.orbit);
      W.run.traceX.push((T - Q.winTurns) / (sp.orbit - Q.winOrbit));
      Q.winTurns = T;
      Q.winOrbit = sp.orbit;
    }
  }
  /** Largest swing of the long axis away from where it settles, over the last two libration periods (degrees). */
  function rocking(W) {
    const st = W.run.strobe;
    const Q = W.post;
    let m = 0;
    for (let k = Math.max(0, st.length - Q.span); k < st.length; k++) {
      let d = Math.abs(st[k] - Q.centre);
      if (d > M.PI / 2) d = M.PI - d;
      if (d > m) m = d;
    }
    return m * 180 / M.PI;
  }
  function watchFrame() {
    const W = S.watch;
    if (!W) return;
    const run = W.run;
    const t = now();
    const dt = Math.min(0.1, (t - W.last) / 1000);
    W.last = t;
    if (run.done && run.outcome.kind === 'locked' && !W.post) postStart(W);
    const Q = W.post;
    const active = !run.done || (Q && !Q.done);
    if (!W.paused && active) {
      const N = run.tab.N;
      const t0 = now();
      if (mqReduced.matches) {
        // no time-lapse: work through it as fast as the budget allows, and draw once at the end
        while (!run.done && now() - t0 < WATCH_BUDGET + 4) run.advance(N * 64);
        while (Q && !Q.done && now() - t0 < WATCH_BUDGET + 4) {
          const take = Math.min(Q.left, 256);
          Q.sp.step(N * take, postPeri);
          Q.left -= take;
          if (Q.left <= 0) { Q.done = true; W.roAt = 0; }
        }
      } else {
        W.carry += W.pace * (Q ? 6 : 1) * dt; // the long settling after a capture is shown six times faster
        let orbits = Math.floor(W.carry);
        W.carry -= orbits;
        while (orbits > 0 && now() - t0 < WATCH_BUDGET) {
          if (!run.done) {
            const take = Math.min(orbits, 16);
            run.advance(N * take);
            orbits -= take;
          } else if (Q && !Q.done) {
            const take = Math.min(orbits, Q.left, 64);
            Q.sp.step(N * take, postPeri);
            Q.left -= take;
            orbits -= take;
            if (Q.left <= 0) { Q.done = true; W.roAt = 0; }
          } else break;
        }
      }
      const finished = run.done && (!W.post || W.post.done);
      if (!mqReduced.matches || finished) drawWatchData();
    }
    if (t - W.roAt > 250 || (run.done && !W.doneShown)) {
      W.roAt = t;
      const x = run.done && run.outcome.kind === 'locked' ? run.outcome.p : run.spinNow();
      $('roSpin').textContent = x.toFixed(3);
      $('roOrbit').textContent = group(watchOrbit(W));
      // true of every planet still being followed, whatever it is doing (one slipping steadily
      // past a weaker resonance is followed to the end of its run with its average spin unchanged)
      let state = W.paused ? 'paused' : 'still being followed: none of the run\'s tests for an ending has passed yet';
      let day = 'not settled yet';
      if (run.done) {
        const o = run.outcome;
        if (!W.doneShown) {
          W.doneShown = true;
          drawWatchData();
          if (o.kind === 'free') drawAfter(W.geom, { t: run.traceT, x: run.traceX, key: o.key, end: o.x, orbits: o.orbits }, 0.7);
        }
        if (o.kind === 'locked') {
          const P2 = W.post;
          state = 'locked ' + M.resonanceName(o.p) + ' after ' + group(o.orbits) + ' orbits. ';
          if (P2) {
            state += P2.done
              ? 'At each closest approach its long axis rocked ' + P2.amp0.toFixed(0) + '° either side of its resting direction when it was caught; the tide has damped that to ' + rocking(W).toFixed(0) + '°.'
              : 'Its long axis now rocks ' + rocking(W).toFixed(0) + '° either side of its resting direction at each closest approach, and the tide is slowly damping that.';
          }
          day = solarDay(o.p);
        } else if (o.kind === 'free') {
          const r = freeReadout(o, W.xeq);
          state = r.state;
          day = r.day;
        } else state = 'undecided: after ' + group(o.orbits) + ' orbits the run gave up without its tests being able to tell how this planet ended';
      }
      $('roDay').textContent = day;
      $('roState').textContent = state;
    }
  }

  /** Words for a watched planet that ended not locked, by how its run ended and where. */
  function freeReadout(o, xeq) {
    if (o.how === 'extrapolated') {
      return {
        state: 'not locked. No resonance is left in its way, so the run stopped following it; it is coasting to ' + o.x.toFixed(3),
        day: solarDay(o.x) + ', once it gets there',
      };
    }
    // followed to the end
    const name = weakName(o.x);
    if (o.how === 'steady') {
      // the last resort: it never passed the test for a spin at rest, but its long averages agree
      const st = M.STEADY;
      return {
        state: 'steady on average: it did not pass the test for a spin at rest in ' + group(o.orbits) + ' orbits, but its average spin over each of the last ' + st.blocks + ' stretches of ' + group(st.block) +
          ' orbits was the same to within ' + st.tol + ': ' + o.x.toFixed(3) + ' turns per orbit' + (name ? ', which is ' + name + ', a weaker, higher-order resonance' : '') + ' (the tally counts it as not locked)',
        day: solarDay(o.x) + ', on average',
      };
    }
    const after = ' after ' + group(o.orbits) + ' orbits, followed to the end';
    if (name && Math.abs(o.x - xeq) > 0.003) {
      return { state: 'at rest on ' + name + ', a weaker, higher-order resonance, at ' + o.x.toFixed(3) + ' turns per orbit' + after + ' (the tally counts it as not locked)', day: solarDay(o.x) };
    }
    if (Math.abs(o.x - xeq) < 0.002) {
      return { state: 'not locked: settled at ' + o.x.toFixed(3) + ', where this tide\'s push and its braking cancel,' + after, day: solarDay(o.x) };
    }
    return { state: 'not locked: settled at ' + o.x.toFixed(3) + ' turns per orbit, ' + Math.abs(o.x - xeq).toFixed(3) + ' from the tide\'s balance point at ' + xeq.toFixed(3) + ',' + after, day: solarDay(o.x) };
  }
  /** The caption under the orbit picture must describe what is drawn: slow motion, or eight stills. */
  function setOrbitCaption() {
    $('orbitCap').textContent = mqReduced.matches
      ? 'The planet at its present spin, as eight stills of one orbit (this device asks for reduced motion, so the picture does not move; it is redrawn every second and a half while the planet is still being braked). The oval\'s stretch is exaggerated a thousand times or more.'
      : 'The planet at its present spin, slowed down so you can see it turn: one orbit takes about five seconds here. The oval\'s stretch is exaggerated a thousand times or more.';
  }

  // --- the slow-motion picture of the orbit

  function viewerSync() {
    const W = S.watch;
    const P = W.params;
    const src = W.post ? W.post.sp : W.run; // the planet's state at its latest closest approach
    const sp = M.createSpinner({ e: P.e, alpha: P.alpha, kappa: P.kappa, law: P.law, steps: P.steps, th: src.th, w: src.w });
    // start every loop on an even orbit, so a planet held at 3:2 (which faces the other way on
    // alternate orbits) picks up exactly where the last loop left off
    if (watchOrbit(W) % 2 === 1) sp.step(sp.N);
    S.viewer = { sp: sp, acc: 0, orbits: 0, e: P.e, run: W.run, stamp: -2 };
  }
  function drawOrbit(dt) {
    const W = S.watch;
    if (!W) return;
    const still = mqReduced.matches;
    if (still) {
      // a still picture, refreshed every 1.5 s while the planet is still being braked
      const stamp = W.run.done && (!W.post || W.post.done) ? -1 : Math.floor(now() / 1500);
      if (S.viewer && S.viewer.run === W.run && S.viewer.stamp === stamp) return;
      viewerSync();
      S.viewer.stamp = stamp;
    } else if (!S.viewer || S.viewer.run !== W.run || S.viewer.orbits >= 2) viewerSync();
    const V = S.viewer;
    const c = fit($('orbit'));
    const ctx = c.ctx;
    const col = colors();
    const e = V.e;
    const b = Math.sqrt(1 - e * e);
    const s = Math.min((c.w - 50) / 2, (c.h - 46) / (2 * b));
    const cx = c.w / 2;
    const cy = c.h / 2 - 6;
    const starX = cx + e * s; // periapsis is to the right of the star
    ctx.clearRect(0, 0, c.w, c.h);
    ctx.strokeStyle = col.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, s, s * b, 0, 0, TWO_PI);
    ctx.stroke();
    ctx.fillStyle = col.star;
    ctx.beginPath(); ctx.arc(starX, cy, 6, 0, TWO_PI); ctx.fill();
    const R = Math.max(9, Math.min(15, s * 0.11));
    function planetAt(Mean, theta, alpha) {
      const o = M.orbitPoint(Mean, e);
      const px = starX + s * o.r * M.dcos(o.f);
      const py = cy - s * o.r * M.dsin(o.f);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-theta);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = col.muted;
      ctx.beginPath(); ctx.ellipse(0, 0, R * 1.35, R * 0.8, 0, 0, TWO_PI); ctx.fill();
      ctx.fillStyle = col.accent;
      ctx.beginPath(); ctx.arc(R * 1.35 - 3.5, 0, 3, 0, TWO_PI); ctx.fill();
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    const sp = V.sp;
    if (still) {
      // a multiple exposure of one orbit from the planet's present state: eight stills
      const N = sp.N;
      const temp = M.createSpinner({ e: e, alpha: sp.alpha, kappa: sp.kappa, law: sp.law, steps: N, th: sp.th, w: sp.w });
      for (let k = 0; k < 8; k++) {
        planetAt(temp.j * temp.h, temp.th, 0.85);
        temp.step(N / 8);
      }
    } else {
      V.acc += sp.N * dt / 5; // one orbit in about five seconds
      while (V.acc >= 1) {
        sp.step(1);
        V.acc -= 1;
        if (sp.j === 0) V.orbits++;
      }
      planetAt((sp.j + V.acc) * sp.h, sp.th + sp.w * sp.h * V.acc, 1);
    }
    font(ctx, 11);
    ctx.fillStyle = col.faint;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(still ? 'eight stills of one orbit, at the present spin' : 'slow motion, at the present spin', 8, c.h - 8);
  }

  // ------------------------------------------------------------ the cliff

  const SWEEP_FACTORS = [0.8, 0.88, 0.94, 0.98, 1.0, 1.02, 1.06, 1.12, 1.2];
  function startSweep() {
    if (!canClear('sweep') || (S.sweep && S.sweep.running)) return false;
    const P = S.params;
    const ec = M.lockThreshold(P.alpha, P.law);
    const status = $('sweepStatus');
    if (!(ec > 0.004) || ec * 1.2 > M.LIMITS.e[1]) {
      status.textContent = 'With these settings the edge is at eccentricity ' + ec.toFixed(3) + ', outside what this page can sweep.';
      return false;
    }
    noteClear('sweep');
    const pts = [];
    for (let i = 0; i < SWEEP_FACTORS.length; i++) pts.push({ e: ec * SWEEP_FACTORS[i], ens: null, done: false });
    S.sweep = { ec: ec, pts: pts, at: 0, running: true, t0: now(), params: P, seed: S.seed + 1000, drawnAt: 0 };
    $('sweepBtn').disabled = true;
    $('sweepStop').disabled = false;
    status.textContent = 'Sweeping…';
    drawCliff();
    return true;
  }
  function sweepFrame(budget) {
    const W = S.sweep;
    const pt = W.pts[W.at];
    if (!pt.ens) {
      pt.ens = M.createEnsemble({ e: pt.e, alpha: W.params.alpha, kappa: W.params.kappa, law: W.params.law, x0: 1.2 }, 40, W.seed + W.at, { keepTraces: false });
    }
    const t0 = now();
    let done = false;
    do {
      done = pt.ens.advance(40000);
    } while (!done && now() - t0 < budget);
    if (done) {
      pt.done = true;
      W.at++;
    }
    const total = W.pts.length * 40;
    let fin = 0;
    for (let i = 0; i < W.pts.length; i++) if (W.pts[i].ens) fin += W.pts[i].ens.finished;
    $('sweepFill').style.width = (100 * fin / total).toFixed(1) + '%';
    if (done || now() - W.drawnAt > 400) {
      W.drawnAt = now();
      drawCliff();
      $('sweepStatus').textContent = fin + ' of ' + total + ' planets settled.';
    }
    if (W.at >= W.pts.length) endSweep(false);
  }
  function endSweep(stopped) {
    const W = S.sweep;
    if (!W) return;
    W.running = false;
    $('sweepBtn').disabled = false;
    $('sweepStop').disabled = true;
    drawCliff();
    let below = 0;
    let belowN = 0;
    let above = 0;
    let aboveN = 0;
    let und = 0;
    let undEdge = 0;
    let grip = Infinity; // torque needed to hold 1:1 over the most the star's grip can supply, at best
    for (let i = 0; i < W.pts.length; i++) {
      const pt = W.pts[i];
      grip = Math.min(grip, M.gripRatio(1, pt.e, W.params.alpha, W.params.kappa, W.params.law));
      if (!pt.ens || !pt.ens.finished) continue;
      und += pt.ens.tally.undecided || 0;
      if (SWEEP_FACTORS[i] === 1) undEdge += pt.ens.tally.undecided || 0;
      if (SWEEP_FACTORS[i] < 1) { below += pt.ens.tally.p1 || 0; belowN += pt.ens.finished; }
      if (SWEEP_FACTORS[i] > 1) { above += pt.ens.tally.p1 || 0; aboveN += pt.ens.finished; }
    }
    let text = (stopped ? 'Stopped. ' : '') + 'Below the predicted edge (' + W.ec.toFixed(4) + '): ' + below + ' of ' + belowN + ' locked. Above it: ' + above + ' of ' + aboveN + '.';
    if (grip >= 1) {
      text += ' The predicted edge assumes a slow tide, and this one is too strong for this shape: at every eccentricity swept, holding the planet at one turn per orbit would take at least ' + grip.toFixed(1) +
        ' times the torque that the star\'s pull on a planet this round can supply. So no lock is to be expected here, and the edge is not to blame. Weaken the tide or make the planet more egg-shaped.';
    }
    if (und) {
      text += ' For ' + und + ' the run\'s tests could not tell an ending before it stopped following them' + (undEdge === und ? ', all of them at the predicted edge itself.' : '.');
    }
    $('sweepStatus').textContent = text;
  }
  function drawCliff() {
    const c = fit($('cliffC'));
    const ctx = c.ctx;
    const col = colors();
    ctx.clearRect(0, 0, c.w, c.h);
    const W = S.sweep;
    const P = W ? W.params : S.params;
    const ec = W ? W.ec : M.lockThreshold(P.alpha, P.law);
    const l = 44;
    const r = 14;
    const t = 12;
    const b = 30;
    const e0 = ec * 0.74;
    const e1 = ec * 1.26;
    const X = function (e) { return l + (c.w - l - r) * (e - e0) / (e1 - e0); };
    const Y = function (v) { return t + (c.h - t - b) * (1 - v); };
    font(ctx, 11);
    ctx.strokeStyle = col.line;
    ctx.fillStyle = col.muted;
    ctx.lineWidth = 1;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (const v of [0, 0.5, 1]) {
      const y = Math.round(Y(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(l, y); ctx.lineTo(c.w - r, y); ctx.stroke();
      ctx.fillText(pct(v, 0), l - 6, y);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (let i = 0; i < SWEEP_FACTORS.length; i += (c.w < 520 ? 4 : 2)) {
      const e = ec * SWEEP_FACTORS[i];
      ctx.fillText(e.toFixed(4), X(e), c.h - 10);
    }
    ctx.textAlign = 'right';
    // theory: a step at the edge
    ctx.strokeStyle = col.faint;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(X(e0), Y(1)); ctx.lineTo(X(ec), Y(1)); ctx.lineTo(X(ec), Y(0)); ctx.lineTo(X(e1), Y(0));
    ctx.stroke();
    ctx.setLineDash([]);
    if (!W) return;
    for (let i = 0; i < W.pts.length; i++) {
      const pt = W.pts[i];
      if (!pt.ens || !pt.ens.finished) continue;
      const n = pt.ens.finished;
      const k = pt.ens.tally.p1 || 0;
      const ci = M.wilson(k, n);
      const x = X(pt.e);
      ctx.strokeStyle = col.ink;
      ctx.beginPath(); ctx.moveTo(x, Y(ci[0])); ctx.lineTo(x, Y(ci[1])); ctx.stroke();
      ctx.fillStyle = pt.done ? keyColor('p1') : col.faint;
      ctx.beginPath(); ctx.arc(x, Y(k / n), 4.5, 0, TWO_PI); ctx.fill();
      const u = pt.ens.tally.undecided || 0;
      if (u) {
        ctx.strokeStyle = keyColor('undecided');
        ctx.beginPath(); ctx.arc(x, Y(u / n), 4.5, 0, TWO_PI); ctx.stroke();
      }
    }
    $('cliffCap').textContent = 'Share of runs ending locked 1:1 against eccentricity (filled dots, with 95% intervals; a red ring is the share left undecided). The dashed line is the slow-tide theory: every planet locks below ' + ec.toFixed(4) + ' and none above.';
  }

  // ------------------------------------------------------------ the days

  function drawDays() {
    const P = S.params;
    const xeq = M.equilibriumSpin(P.e, P.law);
    const grid = $('dayGrid');
    const list = [
      { x: 1, title: 'Locked 1:1', key: 'p1' },
      { x: 1.5, title: 'Locked 3:2', key: 'p1.5' },
      { x: xeq, title: 'Not locked, at ' + xeq.toFixed(3), key: 'free' },
    ];
    while (grid.children.length < list.length) {
      const d = document.createElement('div');
      d.className = 'day';
      d.innerHTML = '<h3></h3><div class="canvas-wrap"><canvas role="img"></canvas></div><p></p>';
      grid.appendChild(d);
    }
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const d = grid.children[i];
      d.querySelector('h3').textContent = item.title;
      const cv = d.querySelector('canvas');
      const c = fit(cv);
      const ctx = c.ctx;
      const col = colors();
      ctx.clearRect(0, 0, c.w, c.h);
      const pad = 6;
      ctx.strokeStyle = col.line;
      ctx.lineWidth = 1;
      for (let k = 0; k <= 4; k++) {
        const x = Math.round(pad + (c.w - 2 * pad) * k / 4) + 0.5;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, c.h); ctx.stroke();
      }
      // the Sun's direction in the planet's sky: f − x·M, wrapped to one turn
      ctx.strokeStyle = keyColor(item.key);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      const n = 480;
      let prev = NaN;
      let lo = Infinity;
      let hi = -Infinity;
      let back = 0;
      for (let k = 0; k <= n; k++) {
        const Mt = 4 * TWO_PI * k / n;
        const orbit = Math.floor(Mt / TWO_PI);
        const o = M.orbitPoint(Mt - orbit * TWO_PI, P.e);
        const ang = (o.f + orbit * TWO_PI) - item.x * Mt; // radians, unwrapped
        if (ang < lo) lo = ang;
        if (ang > hi) hi = ang;
        if (o.fdot > item.x) back++;
        let u = ang / TWO_PI + 0.5;
        u -= Math.floor(u);
        const X = pad + (c.w - 2 * pad) * k / n;
        const Y = c.h - 8 - (c.h - 16) * (1 - u);
        if (prev === prev && Math.abs(u - prev) < 0.5) ctx.lineTo(X, Y);
        else ctx.moveTo(X, Y);
        prev = u;
      }
      ctx.stroke();
      cv.setAttribute('aria-label', 'Where the Sun is in the sky over four orbits for a planet turning ' + item.x.toFixed(3) + ' times per orbit.');
      const share = back / (n + 1);
      let text = '';
      if (Math.abs(item.x - 1) < 1e-9) {
        const rock = (hi - lo) / 2 * 180 / Math.PI;
        text = rock < 0.5 ? 'The Sun hangs over one spot and does not move.' : 'The Sun hangs over one spot and rocks ' + rock.toFixed(0) + '° either way, once per orbit. Most of the day side never sees it set.';
      } else {
        text = 'Sunrise to sunrise: ' + solarDay(item.x) + '. ';
        text += share > 0.001 ? 'Around closest approach the Sun runs backwards for ' + pct(share, 0) + ' of each orbit.' : 'The Sun never turns back.';
      }
      d.querySelector('p').textContent = text;
    }
  }

  // ------------------------------------------------------------ the loop and the wiring

  let lastFrame = now();
  function frame() {
    const t = now();
    const dt = Math.min(0.1, (t - lastFrame) / 1000);
    lastFrame = t;
    try {
      const both = S.ensRunning && S.sweep && S.sweep.running;
      if (S.ensRunning) ensembleFrame(both ? FRAME_BUDGET / 2 : FRAME_BUDGET);
      if (S.sweep && S.sweep.running) sweepFrame(both ? FRAME_BUDGET / 2 : FRAME_BUDGET);
      watchFrame();
      if (S.watch && !S.watch.paused) drawOrbit(dt);
    } catch (err) {
      S.ensRunning = false;
      if (S.sweep) S.sweep.running = false;
      $('ensStatus').classList.add('warn');
      $('ensStatus').textContent = 'The simulation stopped with an error: ' + err.message;
      if (window.console) console.error(err);
    }
    window.requestAnimationFrame(frame);
  }

  let resizeTimer = 0;
  function redrawAll() {
    palette = null;
    if (S.ens && S.ens.finished) {
      S.ens.newlyFinished.length = 0;
      drawNewTraces(true);
      for (const key of Object.keys(tallyRows)) {
        tallyRows[key].querySelector('.swatch').style.background = keyColor(key);
        tallyRows[key].querySelector('.tally-fill').style.background = keyColor(key);
      }
    } else if (S.ens) {
      drawSpagFrame();
      drawBarcodeFrame();
    } else drawSpagFrame();
    if (S.watch) {
      drawWatchFrame();
      drawWatchData();
      S.viewer = null;
    }
    drawCliff();
    drawDays();
  }

  function init() {
    const choices = document.querySelectorAll('#choices .choice');
    for (let i = 0; i < choices.length; i++) {
      choices[i].setAttribute('aria-pressed', 'false');
      choices[i].addEventListener('click', function () { choose(this.dataset.v); });
    }
    $('runBtn').addEventListener('click', function () { startEnsemble(); });
    $('stopBtn').addEventListener('click', stopEnsemble);
    $('runsSel').addEventListener('change', function () {
      S.runs = Number(this.value) || 400;
      $('runBtn').textContent = 'Run ' + group(S.runs) + ' planets';
      updatePredictText();
    });
    $('tally').addEventListener('click', function (ev) {
      let el = ev.target;
      while (el && el !== this && !(el.dataset && el.dataset.key)) el = el.parentNode;
      if (el && el.dataset && el.dataset.key && !el.disabled) replay(el.dataset.key);
    });
    $('watchBtn').addEventListener('click', function () {
      startWatch(((S.watch ? S.watch.seed : 0) + 1) >>> 0, null);
    });
    $('pauseBtn').addEventListener('click', function () {
      if (!S.watch) return;
      S.watch.paused = !S.watch.paused;
      S.watch.roAt = 0;
      this.textContent = S.watch.paused ? 'Resume' : 'Pause';
      this.setAttribute('aria-pressed', S.watch.paused ? 'true' : 'false');
    });
    const presets = document.querySelectorAll('#presets .chip');
    for (let i = 0; i < presets.length; i++) {
      presets[i].addEventListener('click', function () { setParams(PRESETS[this.dataset.preset], this.dataset.preset); });
    }
    for (const id of ['eIn', 'aIn', 'kIn', 'xIn']) $(id).addEventListener('input', readControls);
    const radios = document.querySelectorAll('input[name="law"]');
    for (let i = 0; i < radios.length; i++) radios[i].addEventListener('change', readControls);
    $('sameSpin').addEventListener('change', function () {
      S.sameSpin = !!this.checked;
      updatePredictText();
      if (S.ens) {
        S.stale = true;
        document.querySelector('.lottery').classList.add('stale');
        if (!S.ensRunning) $('ensStatus').textContent = 'The settings have changed since this run. Run again to see the new planets.';
      }
    });
    if (mqReduced.addEventListener) mqReduced.addEventListener('change', setOrbitCaption);
    $('sweepBtn').addEventListener('click', function () { startSweep(); });
    $('sweepStop').addEventListener('click', function () { if (S.sweep && S.sweep.running) endSweep(true); });
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(redrawAll, 200);
    });
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: light)');
      const onScheme = function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(redrawAll, 200); };
      if (mq.addEventListener) mq.addEventListener('change', onScheme);
    }
    S.sameSpin = !!$('sameSpin').checked;
    setOrbitCaption();
    syncControls();
    renderTheory();
    updatePredictText();
    drawSpagFrame();
    drawBarcodeFrame();
    drawCliff();
    drawDays();
    startWatch(1, null);
    window.requestAnimationFrame(frame);
  }

  window.__dayLottery = { S: S, startEnsemble: startEnsemble, startWatch: startWatch, startSweep: startSweep, setParams: setParams, freeReadout: freeReadout, renderTally: renderTally, renderVerdict: renderVerdict, CLEAR_COOLDOWN: CLEAR_COOLDOWN };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
