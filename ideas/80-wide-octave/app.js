/* The Octave That Isn't Two: the page. All the numbers come from octave.js (window.WideOctave).
 * Sound: nothing is created until a button is pressed; every live gain change is a slow
 * setTargetAtTime; the output goes through a bounded soft clipper (no compressor: see the README). */
(function () {
  'use strict';
  const W = window.WideOctave;
  const S = W.SAFETY;
  const $ = (id) => document.getElementById(id);
  const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const MAXP = 8;           // partials per string the page can play
  const PLOT_SECONDS = 3;

  const state = {
    mode: 'free', noteIdx: 3, B: 0.002, N: 2, stiffRatio: 1, cents: 0,
    lowerOn: true, upperOn: true, playing: false, volume: S.defaultVolume,
    myst: null, locked: false, mystCount: 0, history: [],
    sine: { base: 440, cents: 0, trials: [] },
  };

  /* ---------- remembered settings (a convenience; the page works without them) ---------- */
  function load() {
    try {
      const h = JSON.parse(localStorage.getItem('wo80.history') || '[]');
      if (Array.isArray(h)) state.history = h.filter((e) => e && Number.isFinite(e.err)).slice(-60);
      const t = JSON.parse(localStorage.getItem('wo80.sine') || '[]');
      if (Array.isArray(t)) state.sine.trials = t.filter((e) => Number.isFinite(e)).slice(-60);
    } catch (e) { /* no storage */ }
  }
  function save() {
    try {
      localStorage.setItem('wo80.history', JSON.stringify(state.history.slice(-60)));
      localStorage.setItem('wo80.sine', JSON.stringify(state.sine.trials.slice(-60)));
    } catch (e) { /* no storage */ }
  }

  /* ---------- formatting ---------- */
  function fmtC(x, d) { const v = Math.abs(x).toFixed(d == null ? 1 : d); return (x < 0 && Number(v) !== 0 ? '−' : '+') + v; }
  function fmtRate(hz) {
    if (hz < 0.02) return 'not beating';
    return hz.toFixed(2) + ' beats per second' + (hz > 15 ? ' (too fast to hear as separate beats: a rough buzz)' : '');
  }

  /* ---------- the spec the page is showing ---------- */
  function currentSpec() {
    if (state.mode === 'myst' && state.myst) {
      return { F: state.myst.note.hz, B: state.myst.B, stiffRatio: 1, N: 2, p: 2, q: 1, cents: state.cents, lowerOn: true, upperOn: true };
    }
    return {
      F: W.NOTES[state.noteIdx].hz, B: state.B, stiffRatio: state.stiffRatio, N: state.N, p: 2, q: 1,
      cents: state.cents, lowerOn: state.lowerOn, upperOn: state.upperOn,
    };
  }

  /* ---------- audio ---------- */
  const A = { armed: false, ctx: null, master: null, bus: null, strings: [], pair: null, pairTimer: null, lastPair: 0, trailing: null, failed: false };

  function ensureAudio() {
    if (A.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { A.failed = true; return false; }
    try {
      const ctx = new AC();
      const master = ctx.createGain(); master.gain.value = 0;
      const clip = ctx.createWaveShaper(); clip.curve = W.softClipCurve(2049);
      const bus = ctx.createGain();
      bus.connect(master); master.connect(clip); clip.connect(ctx.destination);
      A.ctx = ctx; A.master = master; A.bus = bus;
      for (let s = 0; s < 2; s++) {
        const str = { gain: ctx.createGain(), osc: [], pg: [], quiet: [] };
        str.gain.gain.value = 0;
        str.gain.connect(bus);
        for (let i = 0; i < MAXP; i++) {
          const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 100;
          const g = ctx.createGain(); g.gain.value = 0;
          o.connect(g); g.connect(str.gain); o.start();
          str.osc.push(o); str.pg.push(g); str.quiet.push(-Infinity);
        }
        A.strings.push(str);
      }
      master.gain.setTargetAtTime(W.masterGain(state.volume), ctx.currentTime, 0.08);
      return true;
    } catch (e) { A.failed = true; A.ctx = null; return false; }
  }
  function resumeAudio() { try { if (A.ctx && A.ctx.state === 'suspended') { const p = A.ctx.resume(); if (p && p.catch) p.catch(function () {}); } } catch (e) { /* ignore */ } }

  /* push the current spec to the oscillators with slow ramps.
   * A partial that has been inaudible for at least half a second (never used, or switched off long enough
   * ago to have decayed to nothing) first has its frequency set straight to the target, so that it does not
   * glide up from an old value while its gain rises: that glide was an audible sweep at every start. The
   * gains still only ever move by slow setTargetAtTime. */
  const QUIET_JUMP = 0.5;
  function syncVoices() {
    if (!A.ctx) return;
    const now = A.ctx.currentTime, tc = S.minTimeConstant;
    const st = W.stringsOf(currentSpec());
    const lists = [st.lower, st.upper];
    const on = [state.mode === 'myst' ? true : state.lowerOn, state.mode === 'myst' ? true : state.upperOn];
    for (let s = 0; s < 2; s++) {
      const str = A.strings[s];
      const wanted = state.playing && on[s];
      for (let i = 0; i < MAXP; i++) {
        const p = lists[s][i];
        if (p && wanted) {
          if (str.quiet[i] !== null && now - str.quiet[i] >= QUIET_JUMP) str.osc[i].frequency.value = p.freq;
          str.quiet[i] = null;
        } else if (str.quiet[i] === null) str.quiet[i] = now;
        if (p) {
          str.osc[i].frequency.setTargetAtTime(p.freq, now, tc);
          str.pg[i].gain.setTargetAtTime(p.amp, now, tc);
        } else {
          str.pg[i].gain.setTargetAtTime(0, now, tc);
        }
      }
      str.gain.gain.setTargetAtTime(wanted ? 1 : 0, now, 0.06);   // after the jumps: the string is still silent while they happen
    }
  }
  function onMaster() {
    if (A.ctx) A.master.gain.setTargetAtTime(W.masterGain(state.volume), A.ctx.currentTime, 0.08);
  }
  function stopBench() {
    state.playing = false;
    if (A.ctx) {
      const now = A.ctx.currentTime;
      for (const str of A.strings) str.gain.gain.setTargetAtTime(0, now, 0.05);
    }
    updatePlayUi();
  }
  function stopPair() {
    if (A.pair) {
      const p = A.pair; A.pair = null;
      try { p.g.gain.setTargetAtTime(0, A.ctx.currentTime, 0.03); p.src.stop(A.ctx.currentTime + 0.4); } catch (e) { /* already stopped */ }
    }
    clearTimeout(A.pairTimer);
    setToneHighlight(0);
  }
  function stopAll() { A.armed = false; clearTimeout(A.trailing); A.trailing = null; stopBench(); stopPair(); updateStopbar(); updateReplayUi(); }
  function updateStopbar() { $('stopbar').hidden = !(state.playing || A.pair); }

  function updatePlayUi() {
    const b = $('play');
    b.textContent = state.playing ? 'Stop' : (state.mode === 'myst' ? 'Play the mystery string' : 'Play both strings');
    b.setAttribute('aria-pressed', String(state.playing));
    updateStopbar();
    if (state.playing) startCursor(); else stopCursor();
  }

  function togglePlay() {
    A.armed = false; clearTimeout(A.trailing); A.trailing = null; updateReplayUi();   // attention has moved to the bench
    if (state.playing) { stopBench(); return; }
    if (!ensureAudio()) { $('benchReadout').textContent = 'This browser has no Web Audio, so there is nothing to play. The curves and the table still show every beat.'; return; }
    stopPair();
    resumeAudio();
    state.playing = true;
    syncVoices();
    updatePlayUi();
  }

  /* ---------- the two successive pure tones ---------- */
  function setToneHighlight(n) {
    const a = $('tone1'), b = $('tone2');
    if (a) a.style.fontWeight = n === 1 ? '700' : '400';
    if (b) b.style.fontWeight = n === 2 ? '700' : '400';
  }
  function playPairNow() {
    if (!ensureAudio()) { $('sineStats').textContent = 'This browser has no Web Audio; the numbers above are all there is.'; return; }
    stopBench(); stopPair(); resumeAudio();
    const sr = A.ctx.sampleRate;
    const data = W.renderTonePair(state.sine.base, state.sine.cents, sr);
    const buf = A.ctx.createBuffer(1, data.length, sr);
    buf.getChannelData(0).set(data);
    const src = A.ctx.createBufferSource(); src.buffer = buf;
    const g = A.ctx.createGain();
    src.connect(g); g.connect(A.bus);
    src.start();
    A.pair = { src, g };
    setToneHighlight(1);
    A.pairTimer = setTimeout(function () { setToneHighlight(2); }, 1350);
    setTimeout(function () { if (A.pair && A.pair.src === src) { A.pair = null; setToneHighlight(0); updateStopbar(); } }, 2500);
    updateStopbar();
  }
  /* from a play button: starts the sound and arms "play after each change" */
  function playPairPressed() { A.armed = true; updateReplayUi(); playPair(); }
  /* the replay state is always said in words, with a way to turn it off, because the sound itself stops after 2.35 s */
  function updateReplayUi() {
    const on = A.armed && $('autoPlay').checked;
    $('replayState').textContent = on
      ? 'Replay is on: moving the slider, a nudge or the lower-tone choice plays the pair again.'
      : 'Replay is off: nothing in this section plays until you press Play the pair.';
    $('replayOff').hidden = !on;
  }
  /* from a slider, nudge or select: replays only once the pair has been played on purpose and not stopped since */
  function replayIfArmed() { if (A.armed && $('autoPlay').checked) playPair(); }
  function playPair() {
    const now = Date.now();
    if (now - A.lastPair < 300) {
      if (!A.trailing) A.trailing = setTimeout(function () { A.trailing = null; A.lastPair = Date.now(); playPairNow(); }, 300 - (now - A.lastPair));
      return;
    }
    A.lastPair = now;
    playPairNow();
  }

  /* ---------- the picture ---------- */
  /* Every plot is drawn in a viewBox as wide as the box it sits in, so that its text is drawn at its own
   * size (12 px) on a phone as on a desktop, instead of being shrunk with the drawing. */
  const FALLBACK_W = 600;
  function plotWidth(id) {
    const el = $(id);
    const w = el ? el.clientWidth : 0;
    return w >= 240 ? Math.min(Math.round(w), 900) : FALLBACK_W;
  }
  let benchW = FALLBACK_W, sineW = FALLBACK_W;
  function envPath(pr, W_) {
    const top = 8, bot = 56, n = 900;
    const hi = pr.ampA + pr.ampB;
    let d = '';
    for (let i = 0; i <= n; i++) {
      const t = PLOT_SECONDS * i / n;
      const y = bot - (bot - top) * (W.pairEnvelope(pr, t) / hi);
      d += (i ? 'L' : 'M') + (W_ * i / n).toFixed(1) + ' ' + y.toFixed(2);
    }
    return d;
  }
  function plotSvg(pr, still, idx, W_) {
    let grid = '';
    for (let s = 0; s <= PLOT_SECONDS; s++) {
      const x = W_ * s / PLOT_SECONDS;
      grid += '<line class="grid" x1="' + x + '" y1="4" x2="' + x + '" y2="60"/><text x="' + x + '" y="74" text-anchor="' + (s === 0 ? 'start' : s === PLOT_SECONDS ? 'end' : 'middle') + '">' + s + ' s</text>';
    }
    return '<svg class="plot" viewBox="0 0 ' + W_ + ' 80" role="img" aria-label="Loudness of pair ' + pr.k + ' over three seconds: ' + (still ? 'steady' : 'rising and falling ' + pr.hz.toFixed(2) + ' times a second') + '">' +
      grid + '<path class="curve' + (still ? ' still' : '') + '" d="' + envPath(pr, W_) + '"/>' +
      '<line class="cursor" data-cursor="' + idx + '" x1="0" y1="4" x2="0" y2="60" visibility="hidden"/></svg>';
  }
  /* Pair numbers as text: 1 / 1,2 / 1-3 (a run of three or more is a range). */
  function pairLabel(ks) {
    ks = ks.slice().sort(function (a, b) { return a - b; });
    if (ks.length >= 3 && ks[ks.length - 1] - ks[0] === ks.length - 1) return ks[0] + '–' + ks[ks.length - 1];
    return ks.join(',');
  }

  function renderPicture() {
    const sp = currentSpec();
    const prs = W.pairs(sp);
    const hidden = state.mode === 'myst' && !state.locked;     // numbers that would give the answer away
    const hidePic = state.mode === 'myst' && !state.locked && $('hidePic').checked;
    benchW = plotWidth('picture');
    let rows = '';
    if (hidePic) {
      rows = '<p class="hint">The picture is hidden. Tune by ear, then lock it in.</p>';
    } else {
      prs.forEach(function (pr, i) {
        const still = pr.hz < 0.02;
        rows += '<div class="beat-row"><p class="beat-cap">Pair ' + pr.k + ': partial ' + pr.a + ' of the lower string against partial ' + pr.b +
          ' of the upper' + (hidden ? '' : ' (' + pr.fa.toFixed(1) + ' and ' + pr.fb.toFixed(1) + ' Hz)') + '. <b>' + fmtRate(pr.hz) + '</b></p>' + plotSvg(pr, still, i, benchW) + '</div>';
      });
    }
    $('beatRows').innerHTML = rows;

    // where each pair goes quiet, on a cents axis
    const strip = $('nullStrip'), table = $('pairTable'), snaps = $('snaps');
    if (hidden) { strip.innerHTML = ''; table.innerHTML = ''; snaps.innerHTML = ''; }
    else {
      const B1 = sp.B, B2 = W.clamp(sp.B * sp.stiffRatio, 0, 0.05);
      const lo = -20, hi = 60, X = function (c) { return 20 + (c - lo) / (hi - lo) * (benchW - 40); };
      let svg = '<svg class="plot" viewBox="0 0 ' + benchW + ' 96" role="img" aria-label="A cents axis from minus 20 to plus 60. Each marked tick is where one or more pairs of partials stop beating, numbered underneath; the thick line is where the upper string is now.">';
      for (let c = lo; c <= hi; c += 10) svg += '<line class="grid" x1="' + X(c) + '" y1="18" x2="' + X(c) + '" y2="58"/><text x="' + X(c) + '" y="92" text-anchor="middle">' + (c > 0 ? '+' : c < 0 ? '−' : '') + Math.abs(c) + '</text>';
      svg += '<line class="zero" x1="' + X(0) + '" y1="14" x2="' + X(0) + '" y2="62"/><text x="' + X(0) + '" y="11" text-anchor="middle">pure 2:1</text>';
      const nulls = prs.map(function (pr) { return W.nullCents(2, 1, pr.k, B1, B2); });
      // ticks closer than a label's width share one label under them (a four-times-as-stiff upper string puts them all at one place)
      const onScale = [];
      let offHtml = '';
      prs.forEach(function (pr, i) {
        if (nulls[i] >= lo && nulls[i] <= hi) onScale.push({ k: pr.k, nc: nulls[i] });
        else offHtml += '<span class="hint">Pair ' + pr.k + ' is silent at ' + fmtC(nulls[i], 0) + ' cents, off this scale.</span>';
      });
      onScale.sort(function (a, b) { return a.nc - b.nc; });
      const groups = [];
      onScale.forEach(function (t) {
        const g = groups[groups.length - 1];
        if (g && X(t.nc) - X(g.members[0].nc) < 26) g.members.push(t); else groups.push({ members: [t] });
      });
      groups.forEach(function (g) {
        g.members.forEach(function (m) { svg += '<line class="tick" x1="' + X(m.nc) + '" y1="22" x2="' + X(m.nc) + '" y2="54"/>'; });
        const mid = (X(g.members[0].nc) + X(g.members[g.members.length - 1].nc)) / 2;
        svg += '<text class="tick-label" x="' + mid.toFixed(1) + '" y="72" text-anchor="middle">' + pairLabel(g.members.map(function (m) { return m.k; })) + '</text>';
      });
      svg += '<line class="now" x1="' + X(W.clamp(sp.cents, lo, hi)) + '" y1="16" x2="' + X(W.clamp(sp.cents, lo, hi)) + '" y2="60"/></svg>';
      // one jump button per distinct place
      let snapHtml = '';
      const places = [];
      onScale.slice().sort(function (a, b) { return a.k - b.k; }).forEach(function (t) {
        const hit = places.find(function (q) { return Math.abs(q.nc - t.nc) < 0.005; });
        if (hit) hit.ks.push(t.k); else places.push({ nc: t.nc, ks: [t.k] });
      });
      places.forEach(function (q) {
        const ks = q.ks;
        snapHtml += '<button type="button" class="btn small" data-snap="' + q.nc.toFixed(4) + '">Silence pair' + (ks.length > 1 ? 's ' + pairLabel(ks) + ' together' : ' ' + ks[0]) + ' (' + fmtC(q.nc) + ')</button>';
      });
      snapHtml += offHtml;
      strip.innerHTML = '<h3>Where each pair goes quiet</h3>' + svg;
      snaps.innerHTML = snapHtml;
      let t = '<table><thead><tr><th>Pair</th><th>Gap now (cents)</th><th>Beats per second</th><th>Silent at (cents)</th></tr></thead><tbody>';
      prs.forEach(function (pr, i) {
        t += '<tr><td>' + pr.k + ' (' + pr.a + ' vs ' + pr.b + ')</td><td>' + fmtC(pr.cents, 2) + '</td><td>' + (pr.hz < 0.02 ? '0' : pr.hz.toFixed(2)) + '</td><td>' + fmtC(nulls[i], 2) + '</td></tr>';
      });
      table.innerHTML = t + '</tbody></table>';
    }
    if (!hidePic && prs.length) renderReadout(prs, sp, hidden);
    else if (hidePic) $('benchReadout').textContent = '';
    if (state.playing) startCursor();
  }

  function renderReadout(prs, sp, hidden) {
    let msg = '';
    if (!sp.lowerOn || !sp.upperOn) msg = 'One string is muted, so you would hear no beating; the curves show what both strings together would do. ';
    const still = prs.filter(function (p) { return p.hz < 0.02; }).map(function (p) { return p.k; });
    const beating = prs.filter(function (p) { return p.hz >= 0.02; });
    if (hidden) {
      msg += beating.length ? 'Fastest beat now: ' + Math.max.apply(null, beating.map(function (p) { return p.hz; })).toFixed(2) + ' per second.' : 'No pair is beating.';
    } else if (!beating.length) {
      msg += 'Every pair is silent at this setting.';
      if (prs.length > 1 && sp.B > 0 && Math.abs(sp.stiffRatio - 4) < 1e-9) msg += ' This happens here because the upper string is four times as stiff, which puts every pair\u2019s silent place in the same spot. With two equally stiff strings each pair goes quiet in a different place.';
    }
    else if (still.length) msg += 'Pair ' + still.join(' and ') + ' is silent here; the rest still beat, the fastest at ' + Math.max.apply(null, beating.map(function (p) { return p.hz; })).toFixed(2) + ' per second.';
    else msg += 'Every pair beats; the slowest at ' + Math.min.apply(null, beating.map(function (p) { return p.hz; })).toFixed(2) + ' per second.';
    $('benchReadout').textContent = msg;
  }

  /* a moving cursor, only while playing and only when motion is allowed */
  let raf = 0;
  function startCursor() {
    if (reduceMotion || raf) return;
    const tick = function () {
      const x = ((performance.now() / 1000) % PLOT_SECONDS) / PLOT_SECONDS * benchW;
      document.querySelectorAll('[data-cursor]').forEach(function (l) { l.setAttribute('x1', x); l.setAttribute('x2', x); l.setAttribute('visibility', 'visible'); });
      raf = state.playing ? requestAnimationFrame(tick) : 0;
    };
    raf = requestAnimationFrame(tick);
  }
  function stopCursor() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    document.querySelectorAll('[data-cursor]').forEach(function (l) { l.setAttribute('visibility', 'hidden'); });
  }

  /* ---------- controls ---------- */
  function setCents(c, exact) {
    state.cents = W.clamp(exact ? c : Math.round(c * 10) / 10, -20, 60);
    $('cents').value = state.cents; $('centsOut').textContent = fmtC(state.cents);
    syncVoices(); renderPicture();
  }
  function refreshStringUi() {
    $('bOut').textContent = String(Math.round(state.B * 1e4));
    const b = Math.round(state.B * 1e4);
    $('bHint').textContent = b === 0 ? 'An ideal string: every partial is an exact multiple.' :
      'B = ' + state.B.toFixed(4) + '. Reported piano values run from about 0.0001 in the middle of the keyboard to about 0.01 at the top; this knob goes to 0.01.';
  }
  function setMode(m) {
    stopAll();
    state.mode = m;
    $('modeFree').classList.toggle('on', m === 'free'); $('modeFree').setAttribute('aria-pressed', String(m === 'free'));
    $('modeMyst').classList.toggle('on', m === 'myst'); $('modeMyst').setAttribute('aria-pressed', String(m === 'myst'));
    $('stringControls').hidden = m === 'myst';
    $('mystPanel').hidden = m !== 'myst';
    $('lowOn').closest('label').hidden = m === 'myst'; $('upOn').closest('label').hidden = m === 'myst';
    if (m === 'myst') newMystery(); else { setCents(state.cents); }
    updatePlayUi();
    renderPicture();
  }
  function newMystery() {
    stopBench();
    state.mystCount++;
    const seed = (Math.floor(Math.random() * 2147483647) ^ (state.mystCount * 2654435761)) >>> 0;
    state.myst = W.mystery(seed); state.locked = false;
    $('lockIn').disabled = false; $('mystResult').textContent = '';
    setCents(state.myst.startCents);
    $('mystStats').textContent = 'Lower note ' + state.myst.note.name + '. Two partials per string.';
    renderHistory();
  }
  function renderHistory() {
    const by = function (ear) { return state.history.filter(function (h) { return !!h.ear === ear; }).map(function (h) { return Math.abs(h.err); }); };
    const parts = [];
    [[true, 'by ear'], [false, 'by eye']].forEach(function (p) {
      const xs = by(p[0]);
      if (xs.length) parts.push(p[1] + ': ' + xs.length + ' locked in, mean error ' + (xs.reduce(function (a, b) { return a + b; }, 0) / xs.length).toFixed(2) + ' cents, largest ' + Math.max.apply(null, xs).toFixed(2));
    });
    const base = state.myst ? 'Lower note ' + state.myst.note.name + '. Two partials per string. ' : '';
    $('mystStats').textContent = base + (parts.length ? 'Your past mystery strings (stored in this browser only), ' + parts.join('; ') + '.' : '');
  }
  function lockIn() {
    if (!state.myst || state.locked) return;
    const err = state.cents - state.myst.nullCents;
    const sp = currentSpec();
    const pr = W.pairs(sp)[0];
    const ear = $('hidePic').checked;
    state.locked = true; $('lockIn').disabled = true;
    state.history.push({ err: err, ear: ear }); save();
    $('mystResult').textContent = 'You stopped at ' + fmtC(state.cents) + ' cents. The beat-free place was ' + fmtC(state.myst.nullCents, 2) + ' cents (stiffness B = ' + state.myst.B.toFixed(5) + '), so you were ' + Math.abs(err).toFixed(2) + ' cents ' + (err < 0 ? 'low' : 'high') + (Math.abs(err) < 0.005 ? '' : '; at that distance the pair beats ' + pr.hz.toFixed(2) + ' times a second') + '. Tuned ' + (ear ? 'by ear' : 'with the picture') + '.';
    renderPicture(); renderHistory();
  }

  /* ---------- the sine octave ---------- */
  function renderSine() {
    const s = state.sine;
    $('sCentsOut').textContent = fmtC(s.cents);
    const f2 = 2 * s.base * Math.pow(2, s.cents / 1200);
    $('toneNow').innerHTML = '<span id="tone1">First tone ' + s.base.toFixed(1) + ' Hz</span> &rarr; <span id="tone2">second tone ' + f2.toFixed(1) + ' Hz</span> (2:1 would be ' + (2 * s.base).toFixed(1) + ' Hz)';
    sineW = plotWidth('sineStrip');
    const lo = -30, hi = 50, X = function (c) { return 20 + (c - lo) / (hi - lo) * (sineW - 40); };
    let svg = '<svg class="plot" viewBox="0 0 ' + sineW + ' 112" role="img" aria-label="Your chosen octave settings as dots on a cents axis; the dashed line is exactly 2:1.">';
    for (let c = lo; c <= hi; c += 10) svg += '<line class="grid" x1="' + X(c) + '" y1="14" x2="' + X(c) + '" y2="80"/><text x="' + X(c) + '" y="100" text-anchor="middle">' + (c > 0 ? '+' : c < 0 ? '−' : '') + Math.abs(c) + '</text>';
    svg += '<line class="zero" x1="' + X(0) + '" y1="10" x2="' + X(0) + '" y2="82"/>';
    // dots stack upward in one-cent columns; a tall column is squeezed to fit the drawing and labelled with its count
    const counts = {};
    s.trials.forEach(function (c) { const key = Math.round(c); counts[key] = (counts[key] || 0) + 1; });
    const seen = {};
    s.trials.forEach(function (c) {
      const key = Math.round(c);
      const j = seen[key] = (seen[key] || 0) + 1;
      const step = counts[key] > 1 ? Math.min(11, 44 / (counts[key] - 1)) : 11;
      svg += '<circle class="dot" cx="' + X(W.clamp(c, lo, hi)).toFixed(1) + '" cy="' + (74 - (j - 1) * step).toFixed(1) + '" r="5"/>';
    });
    Object.keys(counts).forEach(function (key) {
      if (counts[key] > 5) svg += '<text class="dot-count" x="' + X(W.clamp(Number(key), lo, hi)).toFixed(1) + '" y="12" text-anchor="middle">×' + counts[key] + '</text>';
    });
    const sm = W.summarize(s.trials);
    if (sm.n >= 2) svg += '<line class="mean" x1="' + X(sm.mean) + '" y1="12" x2="' + X(sm.mean) + '" y2="80"/>';
    svg += '<line class="now" x1="' + X(s.cents) + '" y1="84" x2="' + X(s.cents) + '" y2="90"/></svg>';
    $('sineStrip').innerHTML = svg;
    if (!sm.n) $('sineStats').textContent = 'Your settings will appear here.';
    else $('sineStats').textContent = sm.n + ' setting' + (sm.n > 1 ? 's' : '') + ': mean ' + fmtC(sm.mean) + ' cents from 2:1' + (sm.n > 1 ? ', spread (standard deviation) ' + sm.sd.toFixed(1) + ' cents, from ' + fmtC(sm.min) + ' to ' + fmtC(sm.max) : '') + '. A handful of settings is a rough guide to how you chose today, on this device and these headphones.';
    setToneHighlight(0);
  }
  function setSine(c, replay) {
    state.sine.cents = W.clamp(Math.round(c * 2) / 2, -30, 50);
    $('sCents').value = state.sine.cents;
    renderSine();
    if (replay) replayIfArmed();
  }

  /* ---------- wiring ---------- */
  function init() {
    load();
    const sel = $('note');
    W.NOTES.forEach(function (n, i) { const o = document.createElement('option'); o.value = String(i); o.textContent = n.name + ' (' + n.hz + ' Hz)'; sel.appendChild(o); });
    sel.value = String(state.noteIdx);
    $('vol').value = String(Math.round(state.volume * 100)); $('volOut').textContent = String(Math.round(state.volume * 100));
    $('cents').value = '0'; $('sCents').value = '0';

    sel.addEventListener('change', function () { state.noteIdx = Number(sel.value); syncVoices(); renderPicture(); });
    $('nparts').addEventListener('change', function () { state.N = Number($('nparts').value); syncVoices(); renderPicture(); });
    $('stiffRatio').addEventListener('change', function () { state.stiffRatio = Number($('stiffRatio').value); syncVoices(); renderPicture(); });
    $('bval').addEventListener('input', function () { state.B = Number($('bval').value) * 1e-4; refreshStringUi(); syncVoices(); renderPicture(); });
    $('cents').addEventListener('input', function () { state.cents = Number($('cents').value); $('centsOut').textContent = fmtC(state.cents); syncVoices(); renderPicture(); });
    $('lowOn').addEventListener('change', function () { state.lowerOn = $('lowOn').checked; syncVoices(); renderPicture(); });
    $('upOn').addEventListener('change', function () { state.upperOn = $('upOn').checked; syncVoices(); renderPicture(); });
    $('vol').addEventListener('input', function () { state.volume = Number($('vol').value) / 100; $('volOut').textContent = $('vol').value; onMaster(); });
    $('play').addEventListener('click', togglePlay);
    $('stopAll').addEventListener('click', stopAll);
    $('snapPure').addEventListener('click', function () { setCents(0); });
    $('modeFree').addEventListener('click', function () { if (state.mode !== 'free') setMode('free'); });
    $('modeMyst').addEventListener('click', function () { if (state.mode !== 'myst') setMode('myst'); });
    $('newMyst').addEventListener('click', function () { newMystery(); renderPicture(); });
    $('lockIn').addEventListener('click', lockIn);
    $('hidePic').addEventListener('change', renderPicture);
    $('snaps').addEventListener('click', function (e) { const b = e.target.closest('[data-snap]'); if (b) setCents(Number(b.getAttribute('data-snap')), true); });
    document.querySelectorAll('[data-nudge]').forEach(function (b) { b.addEventListener('click', function () { setCents(state.cents + Number(b.getAttribute('data-nudge'))); }); });

    $('sineBase').addEventListener('change', function () { state.sine.base = Number($('sineBase').value); renderSine(); replayIfArmed(); });
    $('sCents').addEventListener('input', function () { state.sine.cents = Number($('sCents').value); renderSine(); });
    $('sCents').addEventListener('change', replayIfArmed);
    document.querySelectorAll('[data-snudge]').forEach(function (b) { b.addEventListener('click', function () { setSine(state.sine.cents + Number(b.getAttribute('data-snudge')), true); }); });
    $('playPair').addEventListener('click', playPairPressed);
    $('autoPlay').addEventListener('change', updateReplayUi);
    $('replayOff').addEventListener('click', function () { A.armed = false; clearTimeout(A.trailing); A.trailing = null; updateReplayUi(); });
    $('accept').addEventListener('click', function () { state.sine.trials.push(state.sine.cents); save(); setSine(W.sineStart(Math.random()), false); });
    $('clearSine').addEventListener('click', function () { state.sine.trials = []; save(); renderSine(); });

    // quiet whenever the page is not in front
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { stopAll(); try { if (A.ctx && A.ctx.state === 'running') A.ctx.suspend(); } catch (e) { /* ignore */ } }
    });
    window.addEventListener('pagehide', stopAll);

    state.sine.cents = W.sineStart(Math.random());
    $('sCents').value = state.sine.cents;
    // the plots are drawn at the width of their box: redraw (never re-sound) when the box changes size
    let resizeTimer = 0;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (Math.abs(plotWidth('picture') - benchW) >= 4) renderPicture();
        if (Math.abs(plotWidth('sineStrip') - sineW) >= 4) renderSine();
      }, 150);
    });
    refreshStringUi(); updatePlayUi(); renderPicture(); renderSine(); renderHistory(); updateReplayUi();
  }
  init();
})();
