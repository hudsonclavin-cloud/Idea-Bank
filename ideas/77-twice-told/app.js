/*
 * app.js — the page for "Twice Told". Everything that decides an outcome lives in
 * twicetold.js; this file draws, listens and formats. Three rules it keeps:
 *   1. Work is capped: one town per input event, ensembles in slices of about 14 ms with a
 *      Stop button, and the eight small towns at most every 400 ms.
 *   2. Nothing large flashes: a change that would repaint more than about an eighth of the
 *      town is shown at most once every 400 ms, whatever asked for it (slider, held key,
 *      fast taps, buttons). Small changes are shown at once.
 *   3. With "reduce motion" set, nothing animates: the spread is shown finished.
 */
(function () {
  'use strict';
  const T = window.TwiceTold;
  const R = window.TwiceToldResults || null;
  const $ = (id) => document.getElementById(id);
  const mq = (q) => (window.matchMedia ? window.matchMedia(q) : { matches: false, addEventListener() {} });
  const reduceQ = mq('(prefers-reduced-motion: reduce)');
  const darkQ = mq('(prefers-color-scheme: dark)');

  const SIZES = [8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256];
  const TIES = [0, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1];
  const EASY = [0, 0.01, 0.02, 0.05, 0.1, 0.2, 0.3];
  const NEVERS = [0, 0.01, 0.02, 0.05, 0.1];
  const NEVER_TARGET = 0.9; // with households that never believe, "tipped" means nine in ten of the rest
  const SWEEP = [8, 16, 32, 64, 128];
  const MANY = 200;
  const LARGE_GAP_MS = 400;     // at most 2.5 large repaints a second
  const LARGE_FRACTION = 0.125; // "large" = more than an eighth of the town changes
  const SLICE_MS = 14;

  const PLAIN = { need: 2, wiring: 'grid', wrap: false, ties: 0, easy: 0, never: 0, target: 1 };
  const S = {
    opts: Object.assign({ L: 32 }, PLAIN),
    townNo: 1, town: null, tip: null, k: 0, view: null,
    guess: null, seenFullMin: Infinity, seenNotMax: -1, maxSeenK: 0, found: false, hand: [],
    many: null, manyRun: null, sizeGuess: null, sizeRuns: [], sizesRun: null, sizesDone: false,
    thumbs: [], anim: null, board: { B: 8, seeds: new Set(), cursor: 0 },
  };
  const debug = { largePaints: [], largeBoardPaints: [], paints: 0, S };
  window.__twiceTold = debug;

  // ------------------------------------------------------------------ formatting

  function pct(x, digits) {
    const v = 100 * x;
    if (digits === undefined) digits = v >= 99.95 ? 0 : v < 0.995 ? 2 : 1;
    return v.toFixed(digits) + '%';
  }
  const int = (n) => Math.round(n).toLocaleString('en-US');
  function ordinal(n) {
    const t = n % 100, u = n % 10;
    return int(n) + (t >= 11 && t <= 13 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th');
  }
  const plural = (n, one, many) => (n === 1 ? one : many);
  function isPlain(o) { return o.need === 2 && o.wiring === 'grid' && !o.wrap && o.ties === 0 && o.easy === 0 && o.never === 0 && o.target === 1; }
  function sameRule(a, b) {
    const na = T.normalise(Object.assign({ L: 32 }, a)), nb = T.normalise(Object.assign({ L: 32 }, b));
    return na.need === nb.need && na.wiring === nb.wiring && na.wrap === nb.wrap && na.ties === nb.ties && na.easy === nb.easy && na.never === nb.never && na.target === nb.target;
  }
  function refSeries(opts) {
    if (!R) return null;
    for (const s of R.series) if (sameRule(s.opts, opts)) return s;
    return null;
  }
  function refRow(key, L) {
    if (!R) return null;
    const s = R.series.find((x) => x.key === key);
    return s ? s.rows.find((r) => r.L === L) || null : null;
  }
  function describeRule(o) {
    const bits = [];
    if (o.need !== 2) bits.push('it takes ' + ['', 'one neighbour', 'two', 'three neighbours', 'four neighbours'][o.need]);
    if (o.wiring === 'diag') bits.push('six neighbours each');
    if (o.wrap) bits.push('no edges');
    if (o.ties > 0) bits.push(pct(o.ties, 0) + ' of links rewired');
    if (o.easy > 0 && o.need > 1) bits.push(pct(o.easy, 0) + ' believe on the first telling');
    if (o.never > 0) bits.push(pct(o.never, 0) + ' never believe');
    return bits.length ? bits.join(', ') : 'the plain town';
  }

  // ------------------------------------------------------------------ colours

  let PAL = null;
  function hexToRgb(h) {
    h = h.trim().replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function loadPalette() {
    const cs = getComputedStyle(document.documentElement);
    const v = (name, fallback) => (cs.getPropertyValue(name) || '').trim() || fallback;
    const none = hexToRgb(v('--cell-none', '#efe9db')), first = hexToRgb(v('--cell-first', '#1c2b5e'));
    const early = hexToRgb(v('--cell-early', '#c98a2b')), late = hexToRgb(v('--cell-late', '#ead9ad'));
    const never = hexToRgb(v('--cell-never', '#8d8678'));
    const ramp = [];
    for (let i = 0; i < 64; i++) {
      const t = i / 63;
      ramp.push([0, 1, 2].map((j) => Math.round(early[j] + (late[j] - early[j]) * t)));
    }
    PAL = {
      none, first, ramp, never,
      ink: v('--ink', '#23201b'), muted: v('--muted', '#6b6457'), rule: v('--rule', '#d6cdbb'),
      accent: v('--accent', '#1f3a7a'), guess: v('--guess', '#a3401c'), ref: v('--ref', '#8b8372'),
      bg: v('--bg', '#f6f2e9'), panel: v('--panel', '#ece6d8'), grid: v('--grid-line', '#d9d0bd'),
    };
  }

  // ------------------------------------------------------------------ canvas helpers

  /** Size a canvas's backing store to its CSS box and return a context scaled to CSS pixels. */
  function prep(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(40, Math.round(canvas.clientWidth)), h = Math.max(40, Math.round(canvas.clientHeight));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }
  const FONT = '12px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

  const offs = new Map();
  function offscreen(L) {
    let o = offs.get(L);
    if (!o) {
      const c = document.createElement('canvas');
      c.width = L; c.height = L;
      const x = c.getContext('2d');
      o = { c, x, img: x.createImageData(L, L) };
      offs.set(L, o);
    }
    return o;
  }

  /** Draw a town from a `when` array, showing households convinced up to round `upTo`. */
  function paintTown(canvas, town, when, rounds, upTo, gridLines) {
    const L = town.L, N = town.N, o = offscreen(L), d = o.img.data;
    const span = Math.max(1, rounds - 1);
    for (let c = 0, p = 0; c < N; c++, p += 4) {
      const w = when[c];
      let col;
      if (w === 0) col = PAL.first;
      else if (w > 0 && w <= upTo) col = PAL.ramp[Math.min(63, Math.round(63 * (w - 1) / span))];
      else col = town.need[c] === T.NEVER ? PAL.never : PAL.none;
      d[p] = col[0]; d[p + 1] = col[1]; d[p + 2] = col[2]; d[p + 3] = 255;
    }
    o.x.putImageData(o.img, 0, 0);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.max(40, Math.round(canvas.clientWidth * dpr));
    if (canvas.width !== size || canvas.height !== size) { canvas.width = size; canvas.height = size; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(o.c, 0, 0, L, L, 0, 0, size, size);
    if (gridLines && L <= 48) {
      ctx.strokeStyle = PAL.grid; ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 1; i < L; i++) {
        const q = Math.round(i * size / L) + 0.5;
        ctx.moveTo(q, 0); ctx.lineTo(q, size); ctx.moveTo(0, q); ctx.lineTo(size, q);
      }
      ctx.stroke();
    }
  }

  // ------------------------------------------------------------------ the paint limiter

  /**
   * A gate for repaints. request(large, paint): a small change is painted at once; a large one
   * at once only if the last large one was at least LARGE_GAP_MS ago, otherwise when that
   * time is up, and then paint() draws whatever is wanted by then. times[] is for the tests.
   */
  function makeLimiter(times) {
    let last = -1e9, timer = null;
    const stamp = () => { last = performance.now(); times.push(last); if (times.length > 400) times.splice(0, 200); };
    return {
      pending: () => timer !== null,
      request(large, paint) {
        const now = performance.now();
        if (!large || now - last >= LARGE_GAP_MS) {
          if (timer) { clearTimeout(timer); timer = null; }
          if (large) stamp();
          paint();
        } else if (!timer) {
          timer = setTimeout(() => { timer = null; stamp(); paint(); }, LARGE_GAP_MS - (now - last) + 1);
        }
      },
    };
  }
  /** How many entries differ between what is shown and what is wanted (all of them if the sizes differ). */
  function differing(shownMask, wanted) {
    if (!shownMask || shownMask.length !== wanted.length) return wanted.length;
    let d = 0;
    for (let c = 0; c < wanted.length; c++) if (wanted[c] !== shownMask[c]) d++;
    return d;
  }

  const shown = { mask: null };
  const townGate = makeLimiter(debug.largePaints);

  function wantedMask() {
    const v = S.view, N = S.town.N, m = new Uint8Array(N);
    for (let c = 0; c < N; c++) { const w = v.when[c]; m[c] = (w === 0 || (w > 0 && w <= v.upTo)) ? 1 : 0; }
    return m;
  }
  function paintNow() {
    const v = S.view;
    paintTown($('town'), S.town, v.when, v.rounds, v.upTo, true);
    shown.mask = wantedMask();
    debug.paints++;
  }
  /** For the tests: is the canvas showing what the model says it should, with nothing waiting? */
  debug.settled = () => !!S.view && !!shown.mask && !townGate.pending() && differing(shown.mask, wantedMask()) === 0;
  /** Show S.view on the town canvas, now if the change is small, else no sooner than the gap allows. */
  function requestPaint() {
    if (!S.view || !PAL) return;
    townGate.request(differing(shown.mask, wantedMask()) > LARGE_FRACTION * S.town.N, paintNow);
  }

  // ------------------------------------------------------------------ the town

  const sliderToShare = (v) => (v / 1000) * (v / 1000);
  const shareToSlider = (s) => Math.round(1000 * Math.sqrt(Math.max(0, Math.min(1, s))));

  function buildTown() {
    S.town = T.buildTown(Object.assign({}, S.opts, { seed: S.townNo }));
    S.tip = T.tipping(S.town, true);
    // the whole staircase, up to everyone who can be convinced (the same thing unless a target below 1 is in force)
    S.curve = S.town.opts.target === 1 ? S.tip.curve : T.tipping(S.town, true, 1).curve;
    S.seenFullMin = Infinity; S.seenNotMax = -1; S.maxSeenK = 0; S.found = false;
    S.k = Math.min(S.town.M, Math.round(sliderToShare(Number($('share').value)) * S.town.N));
  }

  function stopAnim() {
    if (S.anim) { cancelAnimationFrame(S.anim.raf); S.anim = null; }
    if (S.view) S.view.upTo = Infinity;
  }

  /** Recompute everything that depends on the number of first believers, and show it. */
  function update() {
    stopAnim();
    const town = S.town, N = town.N, k = S.k;
    const r = T.spread(town, k, true);
    S.view = { when: r.when, rounds: r.rounds, believers: r.believers, full: r.full, tipped: r.tipped, upTo: Infinity, state: r.state };
    if (r.tipped) S.seenFullMin = Math.min(S.seenFullMin, k); else S.seenNotMax = Math.max(S.seenNotMax, k);
    if (k > S.maxSeenK) S.maxSeenK = k;

    $('shareOut').textContent = k === 0 ? 'none' : int(k) + ' of ' + int(N) + ' (' + pct(k / N) + ')';
    const M = town.M, stubborn = N > M;
    let line;
    if (k === 0) line = 'No first believers yet, so nobody believes.';
    else if (!stubborn) {
      if (r.full) line = '<b>' + int(k) + '</b> believed first. In the end <b>everyone</b> believes, after ' + int(r.rounds) + plural(r.rounds, ' round', ' rounds') + ' of talk.';
      else line = '<b>' + int(k) + '</b> believed first. In the end <b>' + int(r.believers) + '</b> believe (' + pct(r.believers / N) + ')' + (r.tipped ? ', which counts as tipped here.' : ', and then nothing more can happen.');
    } else {
      line = '<b>' + int(k) + '</b> believed first. In the end <b>' + int(r.believers) + '</b> believe: ' + pct(r.believers / M) + ' of the ' + int(M) + ' who can be convinced. ' +
        (r.full ? 'That is all of them.' : r.tipped ? 'Nine in ten counts as tipped here, so this town has tipped.' : 'Nine in ten would count as tipped; this town has not.');
    }
    S.outcomeLine = line;
    $('outcome').innerHTML = line;
    $('town').setAttribute('aria-label', 'The town from above, ' + town.L + ' by ' + town.L + ' households. ' + $('outcome').textContent);

    // What must hold, checked on this very town.
    const o = S.opts;
    const h = T.exposedHistory(town, r.when);
    let mon = 'Exposed sides: ' + int(h.start) + ' at the start, ' + int(h.end) + ' at the end';
    const ruleHolds = o.need >= 2 && o.wiring === 'grid' && !town.mixed;
    if (ruleHolds) mon += h.maxRise <= 0 ? ', never rising.' : '. <strong class="fp-bad">Check failed: they rose by ' + h.maxRise + ' in one round.</strong>';
    else mon += ' (with these settings they are allowed to rise).';
    if (isPlain(o) && k > 0) {
      const b = T.blocks(town, r.state);
      if (b.allRectangles && T.isSettled(town, r.state)) mon += ' The believers end in ' + int(b.count) + plural(b.count, ' block, a rectangle', ' blocks, all rectangles') + '; the largest is ' + b.largest.w + ' × ' + b.largest.h + '.';
      else mon += ' <strong class="fp-bad">Check failed: a block is not a rectangle.</strong>';
    }
    $('monitor').innerHTML = mon;

    // Found by hand means closed in on: the reader has seen this town one first believer short
    // of tipping and at it. An overshoot only brackets the tipping point, and showFound() then
    // says where it must lie, not what it is.
    if (!S.found && S.seenFullMin - S.seenNotMax === 1) {
      S.found = true;
      S.hand.push({ no: S.townNo, share: S.tip.kStar / N, L: town.L });
    }
    showFound();
    requestPaint();
    drawStair();
    drawHist();
    saySlider();
    scheduleThumbs();
  }

  /** The found line is announced to screen readers, so it is rewritten only when it changes. */
  function sayFound(html) {
    const el = $('found');
    if (S.foundText !== html) { el.innerHTML = html; S.foundText = html; }
    el.hidden = html === '';
    listHand();
  }
  function showFound() {
    const N = S.town.N, M = S.town.M;
    if (!S.found) {
      // Seen on both sides but not closed in on: give the bracket, never the answer.
      const lo = S.seenNotMax, hi = S.seenFullMin;
      if (hi === Infinity || lo < 0) { sayFound(''); return; }
      sayFound('This town had not tipped with <b>' + (lo === 0 ? 'no' : int(lo)) + '</b> first ' + plural(lo, 'believer', 'believers') + ' and had with <b>' + int(hi) +
        '</b>, so it tips somewhere above ' + int(lo) + ' and no higher than ' + int(hi) + '. Close in on it: the slider gets you near, and <em>− one</em> and <em>+ one</em> take you to the household.');
      return;
    }
    const ks = S.tip.kStar, share = ks / N, everyone = S.town.opts.target === 1 && M === N;
    let s = 'This town tips at its <b>' + ordinal(ks) + '</b> first believer: <b>' + pct(share) + '</b> of the town. ';
    if (ks <= 1) s += 'One is enough.';
    else if (everyone) s += 'With ' + int(ks - 1) + ', ' + pct(S.tip.before / N) + ' believe in the end and it stops there. One more household and everyone does.';
    else s += 'With ' + int(ks - 1) + ', ' + pct(S.tip.before / M) + ' of those who can be convinced believe in the end; with one more, ' + pct(S.tip.curve[ks] / M) + ' do.';
    if (S.guess !== null) {
      const g = S.guess, ratio = g / share;
      s += ' <span class="you">You guessed ' + pct(g, 0) + ': ';
      if (ratio > 1.25) s += (ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)) + ' times what it took.';
      else if (ratio < 0.8) s += 'this town needed ' + (1 / ratio).toFixed(1) + ' times that.';
      else s += 'close, for this town.';
      s += '</span>';
    }
    if (S.hand.length === 1) s += ' Was that the rule’s tipping point, or only this town’s? Try <em>Another town</em>.';
    sayFound(s);
  }
  function listHand() {
    const el = $('handList');
    if (!S.hand.length) { el.hidden = true; return; }
    const items = S.hand.slice(-8).map((h) => 'town ' + h.no + (h.L !== S.opts.L ? ' (' + h.L + ' across)' : '') + ' at ' + pct(h.share));
    el.textContent = 'Found by hand so far: ' + items.join(', ') + '.' + (S.hand.length >= 2 ? ' Every town has its own.' : '');
    el.hidden = false;
  }

  function setK(k, fromSlider) {
    k = Math.max(0, Math.min(S.town.M, Math.round(k)));
    S.k = k;
    if (!fromSlider) $('share').value = String(shareToSlider(k / S.town.N));
    update();
  }

  function startWatch() {
    if (!S.view) return;
    const v = S.view;
    if (reduceQ.matches || v.rounds === 0) {
      stopAnim();
      $('outcome').innerHTML = S.outcomeLine + (v.rounds === 0 ? ' Nobody was convinced, so there is nothing to watch.' : ' (Not animated, because your device asks for reduced motion.)');
      return;
    }
    stopAnim();
    const dur = Math.max(1500, Math.min(7000, v.rounds * 45));
    const anim = { t0: performance.now(), dur, raf: 0 };
    S.anim = anim;
    v.upTo = 0;
    requestPaint();
    const tick = (now) => {
      if (S.anim !== anim) return;
      const f = Math.min(1, (now - anim.t0) / dur);
      v.upTo = f >= 1 ? Infinity : Math.floor(f * v.rounds);
      requestPaint();
      if (f >= 1) S.anim = null; else anim.raf = requestAnimationFrame(tick);
    };
    anim.raf = requestAnimationFrame(tick);
  }

  // ------------------------------------------------------------------ this town's staircase

  function drawStair() {
    const canvas = $('stair');
    if (!canvas || !PAL || !S.town) return;
    const { ctx, w, h } = prep(canvas);
    const N = S.town.N, ks = S.tip.kStar, curve = S.curve;
    const padL = 40, padR = 10, padT = 8, padB = 22;
    const pw = w - padL - padR, ph = h - padT - padB;
    const xmax = Math.min(1, Math.max(0.02, 1.15 * S.maxSeenK / N));
    const X = (s) => padL + pw * Math.min(1, s / xmax), Y = (f) => padT + ph * (1 - f);
    ctx.font = FONT; ctx.fillStyle = PAL.muted; ctx.strokeStyle = PAL.rule; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const f of [0, 0.5, 1]) { ctx.moveTo(padL, Math.round(Y(f)) + 0.5); ctx.lineTo(w - padR, Math.round(Y(f)) + 0.5); }
    ctx.stroke();
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (const f of [0, 0.5, 1]) ctx.fillText(pct(f, 0), padL - 6, Y(f));
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText('0', padL, h - padB + 5);
    ctx.textAlign = 'right';
    ctx.fillText(pct(xmax) + ' believed first', w - padR, h - padB + 5);
    // the first believers themselves
    ctx.strokeStyle = PAL.muted; ctx.setLineDash([4, 4]); ctx.beginPath();
    ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(xmax), Y(xmax)); ctx.stroke(); ctx.setLineDash([]);
    // the staircase, as far as explored. Until the reader has closed in on the tipping point,
    // the stretch between the most first believers seen not to tip the town (lo) and the
    // fewest seen to tip it (hi) is left blank and shaded: the cliff is somewhere in there,
    // and the chart must not give away what the hunt is for.
    const upto = S.maxSeenK;
    debug.stairGap = null;
    if (upto > 0) {
      const gap = !S.found && S.seenFullMin <= upto;
      const lo = gap ? Math.max(0, S.seenNotMax) : upto, hi = gap ? S.seenFullMin : upto + 1;
      debug.stairGap = gap ? [lo, hi] : null;
      if (gap) {
        ctx.globalAlpha = 0.16; ctx.fillStyle = PAL.guess;
        ctx.fillRect(X(lo / N), padT, Math.max(2, X(hi / N) - X(lo / N)), ph);
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = PAL.accent; ctx.lineWidth = 2; ctx.beginPath();
      ctx.moveTo(X(0), Y(0));
      const stride = Math.max(1, Math.floor(upto / 600));
      let prev = 0, pen = true;
      for (let k = 1; k <= upto; k++) {
        const f = (k < curve.length ? curve[k] : S.town.M) / N;
        if (k > lo && k < hi) pen = false;                       // inside the blank stretch
        else if (!pen) { ctx.moveTo(X(k / N), Y(f)); pen = true; } // pick the line up again at hi
        else if (k % stride === 0 || k === upto || k === lo || k === ks || k === ks - 1) {
          ctx.lineTo(X(k / N), Y(prev)); ctx.lineTo(X(k / N), Y(f));
        }
        prev = f;
      }
      ctx.stroke();
    }
    // where the slider is
    const fNow = S.view ? S.view.believers / N : 0;
    ctx.fillStyle = PAL.guess; ctx.beginPath(); ctx.arc(X(S.k / N), Y(fNow), 4.5, 0, 2 * Math.PI); ctx.fill();
  }

  // ------------------------------------------------------------------ two hundred towns

  function manyOptsKey() { return JSON.stringify(S.opts); }

  function startMany() {
    stopMany();
    const job = T.ensemble(S.opts, MANY, 1);
    S.many = { job, key: manyOptsKey(), summary: null, stopped: false };
    $('stopMany').hidden = false; $('runMany').disabled = true;
    let lastDraw = 0;
    S.manyRun = runChunked(job, () => {
      $('progMany').textContent = job.done + ' of ' + job.n + ' towns';
      const now = performance.now();
      if (now - lastDraw > 350) { lastDraw = now; S.many.summary = job.summary(); drawHist(); }
    }, () => finishMany(false));
  }
  function finishMany(stopped) {
    if (!S.many) return;
    S.manyRun = null;
    S.many.stopped = stopped;
    S.many.summary = S.many.job.done ? S.many.job.summary() : null;
    $('stopMany').hidden = true; $('runMany').disabled = false;
    $('progMany').textContent = stopped ? 'stopped after ' + S.many.job.done + ' towns' : '';
    drawHist(); sayMany(); saySlider();
  }
  function stopMany() {
    if (S.manyRun) { S.manyRun.stop(); finishMany(true); }
  }

  function sayMany() {
    const el = $('manySaid'), m = S.many;
    if (!m || !m.summary) { el.textContent = 'Nothing measured yet.'; return; }
    const s = m.summary, L = S.opts.L;
    let t = 'Half of these ' + s.n + ' towns have tipped by <b>' + pct(s.median) + '</b> first believers (95% interval for that median: ' + pct(s.lo) + ' to ' + pct(s.hi) + '). ';
    t += 'One in ten has tipped by ' + pct(s.q10) + ', and one in ten holds out past ' + pct(s.q90) + '. ';
    t += 'In the median town ' + pct(s.before.median) + (S.opts.never > 0 ? ' of those who can be convinced' : '') + ' believed in the end with one first believer fewer.';
    if (S.guess !== null) t += ' <span class="you">You guessed ' + pct(S.guess, 0) + '.</span>';
    const ref = refSeries(S.opts), row = ref && ref.rows.find((r) => r.L === L);
    if (row) t += ' The long run of ' + int(row.n) + ' such towns, made in advance, gives ' + pct(row.median, 2) + ' (' + pct(row.lo, 2) + ' to ' + pct(row.hi, 2) + ').';
    el.innerHTML = t;
  }
  function saySlider() {
    const el = $('atShare'), m = S.many;
    if (!el) return;
    if (!m || !m.summary || !S.town) { el.textContent = ''; return; }
    const s = m.summary, share = S.k / S.town.N;
    let c = 0; while (c < s.n && s.sorted[c] <= share + 1e-12) c++;
    el.textContent = 'At the ' + pct(share) + ' on the slider, ' + c + ' of ' + s.n + ' have tipped.';
  }

  function drawHist() {
    const canvas = $('hist');
    if (!canvas || !PAL) return;
    const { ctx, w, h } = prep(canvas);
    const m = S.many, s = m && m.summary;
    const padL = 12, padR = 12, padT = 40, padB = 26;
    const pw = w - padL - padR, ph = h - padT - padB;
    ctx.font = FONT;
    if (!s) {
      ctx.fillStyle = PAL.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('Press the button: one dot will land here for every town.', w / 2, h / 2);
      return;
    }
    const share = S.town ? S.k / S.town.N : 0;
    let xmax = Math.max(s.max * 1.12, 0.01);
    if (S.found && S.tip) xmax = Math.max(xmax, 1.05 * S.tip.kStar / S.town.N);
    xmax = Math.min(1, xmax);
    const X = (v) => padL + pw * Math.min(1, v / xmax);
    // axis
    ctx.strokeStyle = PAL.rule; ctx.lineWidth = 1; ctx.beginPath();
    ctx.moveTo(padL, padT + ph + 0.5); ctx.lineTo(w - padR, padT + ph + 0.5); ctx.stroke();
    ctx.fillStyle = PAL.muted; ctx.textBaseline = 'top';
    const step = niceStep(xmax, w < 480 ? 4 : 7);
    for (let v = 0; v <= xmax + 1e-9; v += step) {
      const x = X(v);
      ctx.textAlign = v === 0 ? 'left' : 'center';
      ctx.fillText(pct(v, step < 0.0095 ? 1 : 0), x, padT + ph + 6);
      ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, padT + ph); ctx.lineTo(Math.round(x) + 0.5, padT + ph + 4); ctx.stroke();
    }
    // interval for the median, and the median
    ctx.globalAlpha = 0.18; ctx.fillStyle = PAL.accent;
    ctx.fillRect(X(s.lo), padT, Math.max(2, X(s.hi) - X(s.lo)), ph);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = PAL.accent; ctx.lineWidth = 2; ctx.beginPath();
    ctx.moveTo(X(s.median), padT); ctx.lineTo(X(s.median), padT + ph); ctx.stroke();
    // dots
    const bins = Math.max(12, Math.min(60, Math.floor(pw / 9)));
    const counts = new Int32Array(bins);
    let maxc = 1;
    for (let i = 0; i < s.n; i++) { const b = Math.min(bins - 1, Math.floor(bins * s.sorted[i] / xmax)); counts[b]++; if (counts[b] > maxc) maxc = counts[b]; }
    const bw = pw / bins, r = Math.max(1.2, Math.min(bw / 2 - 0.6, ph / (2 * maxc)));
    const fill = new Int32Array(bins);
    for (let i = 0; i < s.n; i++) {
      const v = s.sorted[i], b = Math.min(bins - 1, Math.floor(bins * v / xmax));
      const cy = padT + ph - r - fill[b] * 2 * r; fill[b]++;
      ctx.fillStyle = v <= share + 1e-12 ? PAL.accent : PAL.ref;
      ctx.beginPath(); ctx.arc(padL + (b + 0.5) * bw, cy, r, 0, 2 * Math.PI); ctx.fill();
    }
    // the slider's share
    ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.beginPath();
    ctx.moveTo(X(share), padT); ctx.lineTo(X(share), padT + ph); ctx.stroke(); ctx.setLineDash([]);
    // labels along the top
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = PAL.accent; ctx.textAlign = X(s.median) > w - 110 ? 'right' : 'left';
    ctx.fillText('median ' + pct(s.median), X(s.median) + (ctx.textAlign === 'left' ? 5 : -5), padT - 8);
    if (S.guess !== null) {
      ctx.fillStyle = PAL.guess;
      if (S.guess <= xmax) {
        const gx = X(S.guess);
        ctx.beginPath(); ctx.moveTo(gx, padT + ph); ctx.lineTo(gx - 5, padT + ph + 9); ctx.lineTo(gx + 5, padT + ph + 9); ctx.fill();
      } else {
        ctx.textAlign = 'right';
        ctx.fillText('your guess, ' + pct(S.guess, 0) + ', is off the chart →', w - padR, 12); // its own line, above the median's label
      }
    }
  }
  function niceStep(range, target) {
    const raw = range / target, pow = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / pow;
    return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pow;
  }

  // ------------------------------------------------------------------ eight other towns

  let thumbTimer = null, lastThumbs = -1e9;
  function scheduleThumbs() {
    // Eight more towns cost eight times one town. Small towns: at most every 400 ms while the
    // slider moves. Big towns: only once the slider has rested for 400 ms.
    const big = S.town && S.town.N > 20000;
    if (thumbTimer) { if (!big) return; clearTimeout(thumbTimer); }
    const wait = big ? LARGE_GAP_MS : Math.max(0, LARGE_GAP_MS - (performance.now() - lastThumbs));
    thumbTimer = setTimeout(() => { thumbTimer = null; lastThumbs = performance.now(); drawThumbs(); }, wait);
  }
  function drawThumbs() {
    const box = $('thumbs');
    if (!box || !PAL || !S.town) return;
    const key = manyOptsKey();
    if (S.thumbs.key !== key) {
      S.thumbs = [];
      S.thumbs.key = key;
      for (let i = 0; i < 8; i++) S.thumbs.push(T.buildTown(Object.assign({}, S.opts, { seed: 1001 + i })));
    }
    const share = S.k / S.town.N;
    let tipped = 0;
    for (let i = 0; i < 8; i++) {
      const town = S.thumbs[i];
      const r = T.spread(town, Math.round(share * town.N), true);
      if (r.tipped) tipped++;
      paintTown(box.children[i], town, r.when, r.rounds, Infinity, false);
    }
    $('thumbsHead').textContent = 'Eight other towns, all at the ' + pct(share) + ' on the slider: ' +
      (tipped === 0 ? 'none has tipped.' : tipped === 8 ? 'all eight have tipped.' : tipped + ' of 8 ' + plural(tipped, 'has', 'have') + ' tipped.');
  }

  // ------------------------------------------------------------------ slices

  /** Work through an ensemble job without freezing the page. */
  function runChunked(job, onProgress, onDone) {
    let stopped = false, timer = 0;
    const tick = () => {
      if (stopped) return;
      const t0 = performance.now();
      let fin = false;
      do { fin = job.step(1); } while (!fin && performance.now() - t0 < SLICE_MS);
      onProgress(job);
      if (fin) onDone(job); else timer = setTimeout(tick, 0);
    };
    timer = setTimeout(tick, 0);
    return { stop() { stopped = true; clearTimeout(timer); } };
  }

  // ------------------------------------------------------------------ every size

  function startSizes() {
    stopSizes();
    const sizes = SWEEP.slice();
    if ($('big').checked) sizes.push(256);
    S.sizeRuns = []; S.sizesDone = false;
    S.sizesKey = JSON.stringify(Object.assign({}, S.opts, { L: 0 }));
    $('stopSizes').hidden = false; $('runSizes').disabled = true;
    let i = 0, lastDraw = 0;
    const next = () => {
      if (i >= sizes.length) { S.sizesRun = null; finishSizes(false); return; }
      const L = sizes[i++];
      const job = T.ensemble(Object.assign({}, S.opts, { L }), L >= 256 ? 100 : MANY, 1);
      const entry = { L, job, summary: null };
      S.sizeRuns.push(entry);
      S.sizesRun = runChunked(job, () => {
        $('progSizes').textContent = L + ' × ' + L + ': ' + job.done + ' of ' + job.n + ' towns';
        const now = performance.now();
        if (now - lastDraw > 350) { lastDraw = now; entry.summary = job.summary(); drawSizes(); }
      }, () => { entry.summary = job.summary(); drawSizes(); next(); });
    };
    next();
  }
  function finishSizes(stopped) {
    for (const e of S.sizeRuns) if (e.job.done) e.summary = e.job.summary();
    S.sizeRuns = S.sizeRuns.filter((e) => e.summary);
    S.sizesDone = true;
    $('stopSizes').hidden = true; $('runSizes').disabled = S.sizeGuess === null;
    $('progSizes').textContent = stopped ? 'stopped' : '';
    if (S.sizeGuess) $('sizeSaid').textContent = 'Your guess: ' + { larger: 'a larger share', same: 'the same share', smaller: 'a smaller share' }[S.sizeGuess] + '.';
    drawSizes(); saySizes();
  }
  function stopSizes() {
    if (S.sizesRun) { S.sizesRun.stop(); S.sizesRun = null; finishSizes(true); }
  }

  function saySizes() {
    const el = $('sizesSaid');
    const runs = S.sizeRuns.filter((e) => e.summary);
    // The theorem paragraph is about the plain town. It shows only while a sweep of the plain
    // town is what is on screen, never under a result for a town the knobs have changed.
    $('theorem').hidden = !(isPlain(S.opts) && runs.length > 0);
    if (!runs.length) { el.textContent = ''; return; }
    let t = runs.map((e) => e.L + ' × ' + e.L + ': <b>' + pct(e.summary.median) + '</b>').join(' · ') + '. ';
    const a = runs[0].summary, b = runs[runs.length - 1].summary;
    if (runs.length >= 2) {
      const falls = b.hi < a.lo, rises = b.lo > a.hi;
      const verdict = falls ? 'smaller' : rises ? 'larger' : 'same';
      if (isPlain(S.opts)) {
        t += falls ? 'Every time the town grows, it takes a smaller share to tip it. ' : 'These few towns do not settle it; the long run does. ';
      } else {
        const c = runs[runs.length - 2].summary;
        const settling = runs.length >= 3 && Math.abs(b.median - c.median) < 0.05 * c.median;
        t += 'With this town (' + describeRule(S.opts) + ') the tipping share ' +
          (falls ? 'falls' : rises ? 'rises' : 'does not clearly move') + ' as the town grows, from ' + pct(a.median) + ' to ' + pct(b.median) +
          (settling && (falls || rises) ? ', and it barely moves over the last doubling' : '') + '. ';
      }
      if (S.sizeGuess && isPlain(S.opts)) {
        const said = { larger: 'a larger share', same: 'the same share', smaller: 'a smaller share' }[S.sizeGuess];
        t += '<span class="you">You said ' + said + (S.sizeGuess === verdict ? ': right.' : '.') + '</span>';
      }
    }
    el.innerHTML = t;
    if (isPlain(S.opts)) {
      const big = runs[runs.length - 1], r256 = refRow('plain', 256), r1024 = refRow('plain', 1024);
      let ls = 'Measured here, it is nowhere near: ' + (big.summary.median * Math.log(big.L)).toFixed(3) + ' for your towns ' + big.L + ' across';
      if (r256 && r1024) ls += ', and in the long run ' + (r256.dens * Math.log(256)).toFixed(3) + ' at 256 across and ' + (r1024.dens * Math.log(1024)).toFixed(3) + ' at 1,024';
      $('lambdaSaid').textContent = ls + '.';
    }
  }

  function drawSizes() {
    const canvas = $('sizes');
    if (!canvas || !PAL) return;
    const { ctx, w, h } = prep(canvas);
    ctx.font = FONT;
    const padL = 46, padR = 14, padT = 14, padB = 30;
    const pw = w - padL - padR, ph = h - padT - padB;
    if (S.sizeGuess === null) {
      ctx.fillStyle = PAL.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('Make your guess first.', w / 2, h / 2);
      return;
    }
    const plain = R && R.series.find((s) => s.key === 'plain');
    const own = refSeries(S.opts);
    const runs = S.sizeRuns.filter((e) => e.summary);
    const showRef = S.sizesDone;
    const theorem = showRef && isPlain(S.opts);
    const lmin = Math.log(6), lmax = Math.log(showRef && isPlain(S.opts) ? 1400 : 340);
    // The share axis is logarithmic: equal steps up are equal ratios.
    let lo = 0.03, hi = 0.3;
    const see = (v) => { if (v > 0) { if (v < lo) lo = v; if (v > hi) hi = v; } };
    for (const e of runs) { see(e.summary.q10); see(e.summary.q90); }
    if (showRef) for (const s of [plain, own]) if (s) for (const r of s.rows) if (Math.log(r.L) <= lmax) see(r.median);
    if (theorem) see(T.holroydLeading(8));
    lo = Math.max(1e-5, lo / 1.25); hi = Math.min(1, hi * 1.15);
    const X = (L) => padL + pw * (Math.log(L) - lmin) / (lmax - lmin);
    const Y = (v) => padT + ph * (1 - (Math.log(Math.max(v, lo)) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)));
    // axes
    ctx.strokeStyle = PAL.rule; ctx.lineWidth = 1; ctx.fillStyle = PAL.muted;
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    const decades = Math.log10(hi / lo);
    const mant = decades > 3.2 ? [1] : decades > 1.7 ? [1, 3] : [1, 2, 3, 5, 7];
    ctx.beginPath();
    for (let e = -5; e <= 0; e++) {
      for (const m of mant) {
        const v = m * Math.pow(10, e);
        if (v < lo * 1.0001 || v > hi) continue;
        const y = Math.round(Y(v)) + 0.5;
        ctx.moveTo(padL, y); ctx.lineTo(w - padR, y);
        ctx.fillText(pct(v, v < 0.00095 ? 2 : v < 0.0095 ? 1 : 0), padL - 6, y);
      }
    }
    ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const L of [8, 16, 32, 64, 128, 256, 512, 1024]) {
      if (Math.log(L) > lmax) continue;
      if (w < 480 && (L === 16 || L === 64 || L === 512)) continue;
      ctx.fillText(L === 1024 ? '1,024' : String(L), X(L), h - padB + 6);
    }
    ctx.textAlign = 'right';
    ctx.fillText('side of town →', w - padR, h - 12);

    function line(points, colour, dash, width) {
      ctx.strokeStyle = colour; ctx.lineWidth = width || 1.5; ctx.setLineDash(dash || []); ctx.beginPath();
      points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.stroke(); ctx.setLineDash([]);
    }
    function squares(series, colour) {
      const pts = series.rows.filter((r) => Math.log(r.L) <= lmax).map((r) => [X(r.L), Y(r.median)]);
      line(pts, colour, [], 1);
      ctx.fillStyle = PAL.bg; ctx.strokeStyle = colour; ctx.lineWidth = 1.5;
      for (const p of pts) { ctx.fillRect(p[0] - 3.5, p[1] - 3.5, 7, 7); ctx.strokeRect(p[0] - 3.5, p[1] - 3.5, 7, 7); }
    }
    const ninth = showRef && S.opts.ties === 1 && S.opts.need === 2 && S.opts.wiring === 'grid';
    if (showRef) {
      if (theorem) {
        const pts = [];
        for (let i = 0; i <= 60; i++) { const L = Math.exp(Math.log(7) + (lmax - Math.log(7)) * i / 60); pts.push([X(L), Y(T.holroydLeading(L))]); }
        line(pts, PAL.guess, [2, 4], 2);
      }
      if (plain) squares(plain, PAL.ref);
      if (own && own !== plain) squares(own, PAL.muted);
      if (ninth) line([[padL, Y(1 / 9)], [w - padR, Y(1 / 9)]], PAL.guess, [2, 4], 2);
    }
    // the reader's own towns
    for (const e of runs) {
      const s = e.summary, x = X(e.L);
      ctx.strokeStyle = PAL.accent; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, Y(s.q10)); ctx.lineTo(x, Y(s.q90)); ctx.stroke();
      ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(x, Y(s.q25)); ctx.lineTo(x, Y(s.q75)); ctx.stroke();
      ctx.fillStyle = PAL.bg; ctx.beginPath(); ctx.arc(x, Y(s.median), 4.5, 0, 2 * Math.PI); ctx.fill();
      ctx.strokeStyle = PAL.accent; ctx.lineWidth = 2; ctx.stroke();
    }
    let cap = 'Each mark is a set of towns of one size, run just now: the ring is the median tipping share, the thick bar the middle half of towns, the thin bar the middle 80%. The share axis is logarithmic, so equal steps up are equal ratios.';
    if (showRef) {
      cap += ' Hollow grey squares are the plain town’s long run made in advance (up to 4,000 towns a size, and sizes too big to run here).';
      if (own && own !== plain) cap += ' Darker squares are the long run for the town as you have changed it.';
      if (theorem) cap += ' The dotted line is the leading term of Holroyd’s theorem, π²/(18 ln side).';
      if (ninth) cap += ' The dotted line is 1/9, exact for a large town wired at random.';
    }
    $('sizesCap').textContent = cap;
  }

  // ------------------------------------------------------------------ the proof board

  function buildBoard() {
    const B = S.board.B, box = $('board');
    box.innerHTML = '';
    box.style.gridTemplateColumns = 'repeat(' + B + ', minmax(0, 1fr))';
    for (let c = 0; c < B * B; c++) {
      const b = document.createElement('button');
      b.type = 'button'; b.tabIndex = c === 0 ? 0 : -1; b.dataset.c = String(c);
      box.appendChild(b); // a plain toggle button: aria-pressed and its label are set in updateBoard()
    }
    S.board.seeds = new Set(); S.board.cursor = 0;
    S.board.town = T.buildTown({ L: B, seed: 1 });
    box.setAttribute('aria-label', 'A small town of ' + B + ' by ' + B + ' households, one button each. Space or enter adds or removes a first believer; arrow keys move between households.');
    boardShown.mask = null;
    for (const el of document.querySelectorAll('.js-b')) el.textContent = B + ' × ' + B;
    for (const el of document.querySelectorAll('.js-bn')) el.textContent = String(B);
    for (const el of document.querySelectorAll('.js-b4')) el.textContent = String(4 * B);
    updateBoard();
  }
  const boardShown = { mask: null };
  const boardGate = makeLimiter(debug.largeBoardPaints);
  function paintBoard() {
    const bd = S.board, r = bd.result, cells = $('board').children, n = bd.B * bd.B;
    const mask = new Uint8Array(n);
    for (let c = 0; c < n; c++) {
      const w = r.when[c];
      cells[c].className = w === 0 ? 'first' : w > 0 ? (w > r.rounds / 2 ? 'came late' : 'came') : '';
      mask[c] = w >= 0 ? 1 : 0;
    }
    boardShown.mask = mask;
  }
  function updateBoard() {
    const bd = S.board, B = bd.B, town = bd.town, seeds = Array.from(bd.seeds);
    const r = T.spreadFrom(town, seeds, seeds.length, true);
    bd.result = r;
    const cells = $('board').children;
    const want = new Uint8Array(B * B);
    for (let c = 0; c < B * B; c++) {
      const w = r.when[c], el = cells[c];
      want[c] = w >= 0 ? 1 : 0;
      el.setAttribute('aria-pressed', w === 0 ? 'true' : 'false');
      el.setAttribute('aria-label', 'Row ' + (Math.floor(c / B) + 1) + ', column ' + (c % B + 1) + ': ' + (w === 0 ? 'first believer' : w > 0 ? 'convinced' : 'not convinced'));
    }
    // Colours go through the same gate as the town: a tap that flips much of the board is
    // shown at most every 400 ms, however fast the taps or the held key.
    boardGate.request(differing(boardShown.mask, want) > LARGE_FRACTION * B * B, paintBoard);
    const n = seeds.length;
    const first = new Uint8Array(B * B); for (const c of seeds) first[c] = 1;
    const ex0 = T.exposedSides(town, first), ex1 = T.exposedSides(town, r.state);
    let t = '<b>' + n + '</b> first ' + plural(n, 'believer', 'believers') + '. ';
    if (n === 0) t += 'Tap a square to add one.';
    else {
      t += r.full ? 'In the end <b>everyone</b> believes. ' : 'In the end <b>' + r.believers + '</b> of ' + B * B + ' believe. ';
      t += 'Exposed sides: ' + ex0 + ' at the start, ' + ex1 + ' at the end; a town where everyone believes shows ' + 4 * B + '. ';
      if (r.full) t += n === B ? 'That is the fewest possible.' : 'It can be done with ' + B + '.';
      else if (ex0 < 4 * B) t += 'You started with fewer than ' + 4 * B + ', and the count never rises, so this could not have worked.';
      else t += 'Enough sides to start with, but in the wrong places.';
    }
    $('boardSaid').innerHTML = t;
  }
  function boardToggle(c) {
    const s = S.board.seeds;
    if (s.has(c)) s.delete(c); else s.add(c);
    updateBoard();
  }
  function boardFocus(c) {
    const cells = $('board').children, B = S.board.B;
    c = Math.max(0, Math.min(B * B - 1, c));
    cells[S.board.cursor].tabIndex = -1;
    S.board.cursor = c;
    cells[c].tabIndex = 0; cells[c].focus();
  }

  // ------------------------------------------------------------------ the knobs

  function setSeg(id, value) {
    for (const b of $(id).children) {
      const on = b.dataset.v === String(value);
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  function syncKnobs() {
    const o = S.opts;
    $('size').value = String(SIZES.indexOf(o.L)); $('sizeOut').textContent = o.L + ' × ' + o.L + ' (' + int(o.L * o.L) + ' households)';
    setSeg('need', o.need); setSeg('wiring', o.wiring); setSeg('wrap', o.wrap ? 1 : 0);
    $('ties').value = String(TIES.indexOf(o.ties)); $('tiesOut').textContent = o.ties === 0 ? 'none' : pct(o.ties, 0);
    $('easy').value = String(EASY.indexOf(o.easy)); $('easyOut').textContent = o.easy === 0 ? 'none' : pct(o.easy, 0);
    $('never').value = String(NEVERS.indexOf(o.never)); $('neverOut').textContent = o.never === 0 ? 'none' : pct(o.never, 0);
    $('legendNever').hidden = o.never === 0;
    $('guessQ').textContent = 'This town is ' + o.L + ' × ' + o.L + ': ' + int(o.L * o.L) + ' households.';
    $('guessAsk').textContent = 'What share of the town has to believe first for ' + (o.never > 0 ? 'nine in ten of those who can be convinced' : 'everyone') + ' to end up believing?';
    $('runMany').textContent = 'Tip ' + MANY + ' towns of this size';
    let note = isPlain(o) ? '' : 'Now: ' + describeRule(o) + '.';
    if (S.town && o.ties > 0) note += ' ' + int(S.town.tiesMade) + ' of this town’s ' + int(S.town.links) + ' links now run somewhere else (they are not drawn).';
    if (o.easy > 0 && o.need === 1) note += ' Everyone already believes on the first telling, so the easy believers change nothing.';
    if (o.never > 0) note += ' With households that never believe, “everyone” cannot happen, so a town here counts as tipped once nine in ten of the rest believe.';
    $('knobSaid').textContent = note;
  }
  /** A rule or size changed: rebuild the town and forget what was measured for the old one. */
  function optsChanged() {
    stopMany(); stopSizes();
    S.many = null;
    // The sweep runs the same sizes whatever the size knob says, so it outlives a change of
    // size alone. Any change to the rule throws it away, and the theorem paragraph with it.
    if (JSON.stringify(Object.assign({}, S.opts, { L: 0 })) !== S.sizesKey) { S.sizeRuns = []; S.sizesDone = false; }
    $('progMany').textContent = ''; $('progSizes').textContent = '';
    buildTown();
    syncKnobs();
    sayMany(); saySizes(); drawSizes();
    update();
  }

  // ------------------------------------------------------------------ words filled from the long run

  function fillProse() {
    if (!R) return;
    const row = (key, L) => refRow(key, L);
    const p = (r) => (r ? pct(r.median) : '?');
    const a128 = row('plain', 128), a256 = row('plain', 256);
    $('tiesSaid').textContent = 'With only 2% of them rewired the tipping share levels off: ' + p(row('ties002', 128)) + ' at 128 across, ' + p(row('ties002', 256)) + ' at 256 and ' + p(row('ties002', 512)) +
      ' at 512, where the plain grid gives ' + p(a128) + ', ' + p(a256) + ' and ' + p(row('plain', 512)) + '. With half rewired it is ' + p(row('ties050', 256)) + ' at 256, and with all of them, in a town without edges, ' + p(row('ties100wrap', 256)) + '.';
    const e20 = row('easy020', 256);
    $('easySaid').textContent = 'If one household in twenty believes on the first telling, the tipping share at 256 across falls from ' + p(a256) + ' to ' + p(row('easy005', 256)) +
      '. At one in five the median town tips at about its ' + (e20 ? ordinal(Math.round(e20.median * 65536)) : 'tenth') + ' first believer, ' + p(e20) + ' of the town.';
    $('diagSaid').textContent = 'Then any two neighbouring first believers convince the whole town, and the tipping share falls like one over the side: ' + p(row('diag', 16)) + ' at 16 across, ' + p(row('diag', 256)) +
      ' at 256. Rewire that town at random and it takes ' + p(row('diagties100wrap', 64)) + ' at 64 across and ' + p(row('diagties100wrap', 256)) + ' at 256, and stops falling there.';
    const nb = R.neighbourhood || [];
    const lat = nb.find((x) => x.households === 121 && !x.ties), rew = nb.find((x) => x.households === 121 && x.ties);
    if (lat && rew) $('nbhdSaid').textContent = 'start one household and its six neighbours believing in a town of 121, and all ' + lat.full + ' of ' + lat.n + ' clustered towns go over completely, against ' + rew.full + ' of ' + rew.n + ' rewired ones.';

    // the table
    const cols = [16, 32, 64, 128, 256, 512, 1024];
    $('resultsHead').innerHTML = '<tr><th scope="col">Town</th>' + cols.map((L) => '<th scope="col">' + (L === 1024 ? '1,024' : L) + ' across</th>').join('') + '</tr>';
    const p2 = (r) => (r ? pct(r.median, 1) : '?');
    // Two decimals here: the claim that follows is that each doubling takes off less than the last
    // (6.62, 6.36, 6.22), and at one decimal those steps look equal.
    const p3 = (r) => (r ? pct(r.median, 2) : '?');
    $('neverSaid').textContent = 'With one household in a hundred that never believes, it takes ' + p3(row('never001', 256)) + ' of a town 256 across for nine in ten of the rest to believe, ' + p3(row('never001', 512)) + ' at 512 across and ' +
      p3(row('never001', 1024)) + ' at 1,024, where the plain town needs ' + p3(row('plain90', 256)) + ', ' + p3(row('plain90', 512)) + ' and ' + p3(row('plain90', 1024)) + ' for the same. With one in twenty it takes ' + p2(row('never005', 256)) + ' at 256 across.';
    const b = (r) => (r ? pct(r.before, 1) : '?');
    $('neverCliffSaid').textContent = 'one first believer short of nine in ten, the median town 256 across already has ' + b(row('never001', 256)) + ' of the rest believing, where the plain town has ' + b(row('plain90', 256)) +
      '. The town comes round gradually, and “tipped” is wherever the bar is put.';
    const st = (R.stubborn || []).find((x) => x.L === 256 && !x.wrap);
    $('neverAllSaid').textContent = 'Insist on all of the rest and the share rises with the size of the town instead, from ' + p2(row('never001all', 32)) + ' at 32 across to ' + p2(row('never001all', 256)) +
      ' at 256. That is not blocks finding it harder to grow. One first believer short, the median town 256 across has all but ' + (st ? int(st.leftMedian) : 'a few') +
      ' of the households that can be convinced already believing. It is waiting for those last few: households that stubborn neighbours and the edge of town have cut off, which can only start from a first believer of their own, and a bigger town has more of them. Ask for 99.9% of the rest and the share falls as the town grows again, from ' +
      p2(row('never001most', 32)) + ' at 32 across to ' + p2(row('never001most', 256)) + ' at 256.';
    const keys = ['plain', 'wrap', 'ties002', 'ties010', 'ties100wrap', 'easy005', 'easy020', 'plain90', 'never001', 'never001most', 'never001all', 'never001wrapall', 'diag', 'diagties100wrap', 'need3'];
    $('resultsBody').innerHTML = keys.map((key) => {
      const s = R.series.find((x) => x.key === key);
      if (!s) return '';
      return '<tr><td>' + s.label + '</td>' + cols.map((L) => {
        const r = s.rows.find((x) => x.L === L);
        return '<td>' + (r ? pct(r.median, 2) + '<br><small>' + (100 * r.lo).toFixed(2) + '–' + (100 * r.hi).toFixed(2) + '</small>' : '') + '</td>';
      }).join('') + '</tr>';
    }).join('');
  }

  function checkFingerprint() {
    const el = $('fingerSaid');
    if (!el) return;
    let fp = '';
    try { fp = T.fingerprint(); } catch (e) { fp = 'error'; }
    debug.fingerprint = fp;
    if (!R) { el.textContent = 'This browser’s check value is ' + fp + '.'; return; }
    el.innerHTML = fp === R.fingerprint
      ? '<span class="fp-ok">This browser builds exactly the towns the tests do</span> (check value ' + fp + ').'
      : '<span class="fp-bad">This browser builds different towns from the tests</span> (check value ' + fp + ', expected ' + R.fingerprint + '). What you measure here is still measured, but it will not match the quoted numbers town for town.';
  }

  // ------------------------------------------------------------------ wiring up

  /** The first guess is about the plain town on screen, so the slider and every knob that
   *  would change that town stay locked until the guess is made. */
  function knobControls() {
    const list = ['size', 'ties', 'easy', 'never', 'resetTown'].map($);
    for (const id of ['need', 'wiring', 'wrap']) for (const b of $(id).children) list.push(b);
    return list;
  }
  function unlockHunt() {
    for (const id of ['share', 'less', 'more', 'watch', 'another']) $(id).disabled = false;
    for (const el of knobControls()) el.disabled = false;
    $('knobLock').hidden = true;
  }

  function init() {
    loadPalette();
    const thumbs = $('thumbs');
    for (let i = 0; i < 8; i++) { const c = document.createElement('canvas'); c.setAttribute('aria-hidden', 'true'); thumbs.appendChild(c); }
    const at = document.createElement('p'); at.className = 'said'; at.id = 'atShare'; at.setAttribute('aria-live', 'polite');
    $('manySaid').after(at);

    $('guessChips').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      S.guess = Number(b.dataset.v);
      for (const x of $('guessChips').children) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }
      $('guessSaid').textContent = 'Your guess: ' + pct(S.guess, 0) + '. Now raise the slider slowly and watch for the moment the town goes over.';
      unlockHunt(); showFound(); drawHist(); sayMany();
    });
    $('share').addEventListener('input', () => setK(sliderToShare(Number($('share').value)) * S.town.N, true));
    $('less').addEventListener('click', () => setK(S.k - 1));
    $('more').addEventListener('click', () => setK(S.k + 1));
    $('watch').addEventListener('click', startWatch);
    $('another').addEventListener('click', () => { S.townNo++; buildTown(); update(); });

    $('runMany').addEventListener('click', startMany);
    $('stopMany').addEventListener('click', stopMany);

    $('sizeChips').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      S.sizeGuess = b.dataset.v;
      for (const x of $('sizeChips').children) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }
      $('sizeSaid').textContent = 'Your guess: ' + b.textContent + '. Measuring…';
      $('runSizes').disabled = false;
      startSizes();
    });
    $('runSizes').addEventListener('click', startSizes);
    $('stopSizes').addEventListener('click', stopSizes);

    // proof board
    $('board').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const c = Number(b.dataset.c);
      $('board').children[S.board.cursor].tabIndex = -1; S.board.cursor = c; b.tabIndex = 0;
      boardToggle(c);
    });
    $('board').addEventListener('keydown', (e) => {
      const B = S.board.B, c = S.board.cursor;
      const move = { ArrowLeft: c % B > 0 ? -1 : 0, ArrowRight: c % B < B - 1 ? 1 : 0, ArrowUp: c >= B ? -B : 0, ArrowDown: c < B * (B - 1) ? B : 0 }[e.key];
      if (move !== undefined) { e.preventDefault(); if (move) boardFocus(c + move); }
    });
    $('boardClear').addEventListener('click', () => { S.board.seeds.clear(); updateBoard(); });
    $('boardShow').addEventListener('click', () => {
      const B = S.board.B; S.board.seeds.clear();
      for (let i = 0; i < B; i++) S.board.seeds.add(i * B + i);
      updateBoard();
    });
    let scatterNo = 0;
    $('boardScatter').addEventListener('click', () => {
      const B = S.board.B, t = T.buildTown({ L: B, seed: 5000 + (++scatterNo) });
      S.board.seeds = new Set(Array.from(t.order.subarray(0, B)));
      updateBoard();
    });
    $('boardSize').addEventListener('change', () => { S.board.B = Number($('boardSize').value) || 8; buildBoard(); });

    // knobs
    $('size').addEventListener('input', () => { S.opts.L = SIZES[Number($('size').value)] || 32; optsChanged(); });
    $('ties').addEventListener('input', () => { S.opts.ties = TIES[Number($('ties').value)] || 0; optsChanged(); });
    $('easy').addEventListener('input', () => { S.opts.easy = EASY[Number($('easy').value)] || 0; optsChanged(); });
    $('never').addEventListener('input', () => { S.opts.never = NEVERS[Number($('never').value)] || 0; S.opts.target = S.opts.never > 0 ? NEVER_TARGET : 1; optsChanged(); });
    const seg = (id, apply) => $(id).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; apply(b.dataset.v); optsChanged(); });
    seg('need', (v) => { S.opts.need = Number(v); });
    seg('wiring', (v) => { S.opts.wiring = v; });
    seg('wrap', (v) => { S.opts.wrap = v === '1'; });
    $('resetTown').addEventListener('click', () => { Object.assign(S.opts, PLAIN, { L: 32 }); optsChanged(); });

    const redrawAll = () => { loadPalette(); if (S.view) { paintNow(); drawStair(); drawHist(); drawSizes(); drawThumbs(); } };
    let resizeRaf = 0;
    const onResize = () => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(redrawAll); };
    window.addEventListener('resize', onResize);
    if (darkQ.addEventListener) darkQ.addEventListener('change', redrawAll);

    for (const el of knobControls()) el.disabled = true; // until the first guess (the HTML says so too)
    buildTown();
    syncKnobs();
    fillProse();
    buildBoard();
    update();
    drawSizes();
    setTimeout(checkFingerprint, 60);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
