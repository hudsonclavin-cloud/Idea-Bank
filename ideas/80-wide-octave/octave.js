/* The Wide Octave: the pure module. No DOM, no clock, no audio device.
 *
 * Everything the page claims about beats is computed here, and the same partial lists are
 * what the page's oscillators play and what the tests render to samples and measure.
 * Loads as a classic script (window.WideOctave) and with require().
 *
 * Model of a string (the standard stiff-string approximation, Fletcher 1964, J. Acoust. Soc.
 * Am. 36(1), 203-209): partial n of a string whose lowest partial is F sits at
 *     f(n) = n * F * sqrt((1 + B n^2) / (1 + B))
 * B = 0 is an ideal string with exact harmonics. B > 0 sharpens the upper partials.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WideOctave = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---- safety constants: the page and the tests both read these ---- */
  const SAFETY = {
    voiceGain: 0.5,        // each string's partial amplitudes sum to at most this
    masterMax: 0.3,        // the master gain at full slider; a hard ceiling by construction
    defaultVolume: 0.5,    // slider position (0..1) the page starts at
    rampSeconds: 0.08,     // raised-cosine fade at the start and end of every rendered tone
    minTimeConstant: 0.03, // every live gain change on the page is a setTargetAtTime at least this slow
    clipCeiling: 0.6,      // the soft clipper's asymptote (its output never reaches it)
    maxPartialHz: 10000,   // partials above this are dropped, never folded back down
    minHz: 40,
    maxHz: 4000,           // no note the page can ask for is above this
  };
  const ROLLOFF = 0.7;     // partial n has amplitude n^-0.7 before normalising

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function centsToRatio(c) { return Math.pow(2, c / 1200); }
  function ratioToCents(r) { return 1200 * Math.log2(r); }

  /* The volume slider (0..1) to a master gain. Quadratic, capped. */
  function masterGain(v) {
    const x = clamp(Number.isFinite(v) ? v : 0, 0, 1);
    return SAFETY.masterMax * x * x;
  }

  /* Raised-cosine fade used by every rendered tone: 0 before t = 0, 1 after `ramp` seconds. */
  function fadeIn(t, ramp) {
    if (!(t > 0)) return 0;
    if (t >= ramp) return 1;
    return 0.5 * (1 - Math.cos(Math.PI * t / ramp));
  }

  /* ---- strings ---- */
  function stretch(n, B) { return Math.sqrt((1 + B * n * n) / (1 + B)); }
  function partialFreq(F, B, n) { return n * F * stretch(n, B); }

  /* The partial list of a string: [{n, freq, amp}], amplitudes summing to at most voiceGain. */
  function partials(F, B, N) {
    F = clamp(F, SAFETY.minHz, SAFETY.maxHz);
    B = clamp(B, 0, 0.05);
    N = Math.max(1, Math.min(16, Math.round(N)));
    let total = 0;
    for (let n = 1; n <= N; n++) total += Math.pow(n, -ROLLOFF);
    const out = [];
    for (let n = 1; n <= N; n++) {
      const freq = partialFreq(F, B, n);
      if (freq > SAFETY.maxPartialHz) break;
      out.push({ n, freq, amp: SAFETY.voiceGain * Math.pow(n, -ROLLOFF) / total });
    }
    return out;
  }

  /* ---- an interval p:q between two strings ----
   * The upper string's lowest partial is placed (p/q) * 2^(cents/1200) above the lower
   * string's lowest partial. Partial k*p of the lower string is paired with partial k*q of the
   * upper one: for an ideal string they coincide at cents = 0, for a stiff one they do not. */
  function spec(o) {
    const s = Object.assign({
      F: 261.63, B: 0.002, stiffRatio: 1, p: 2, q: 1, cents: 0, N: 2,
      lowerOn: true, upperOn: true,
    }, o || {});
    s.F = clamp(s.F, SAFETY.minHz, SAFETY.maxHz / 4);
    s.B = clamp(s.B, 0, 0.05);
    s.stiffRatio = clamp(s.stiffRatio, 0.25, 8);
    s.cents = clamp(s.cents, -100, 100);
    return s;
  }
  function stringsOf(sp) {
    const s = spec(sp);
    const F2 = s.F * (s.p / s.q) * centsToRatio(s.cents);
    const B2 = clamp(s.B * s.stiffRatio, 0, 0.05);
    return {
      lower: partials(s.F, s.B, s.N),
      upper: partials(F2, B2, s.N),
      F2, B2, spec: s,
    };
  }

  /* The coincident-partial pairs and how far apart each pair is. */
  function pairs(sp) {
    const st = stringsOf(sp);
    const s = st.spec;
    const out = [];
    for (let k = 1; k * s.p <= s.N || k * s.q <= s.N; k++) {
      const a = k * s.p, b = k * s.q;
      const pa = st.lower.find((x) => x.n === a);
      const pb = st.upper.find((x) => x.n === b);
      if (!pa || !pb) continue;
      out.push({
        k, a, b, fa: pa.freq, fb: pb.freq, ampA: pa.amp, ampB: pb.amp,
        hz: Math.abs(pb.freq - pa.freq),            // beats per second
        signedHz: pb.freq - pa.freq,
        cents: ratioToCents(pb.freq / pa.freq),     // upper partial relative to lower, in cents
      });
    }
    return out;
  }

  /* The offset (cents above p/q) at which pair k is exactly beat-free. */
  function nullCents(p, q, k, B1, B2) {
    return ratioToCents(stretch(k * p, B1) / stretch(k * q, B2));
  }

  /* Beat envelope of one pair at time t (seconds): the amplitude of A cos + B cos. */
  function pairEnvelope(pr, t) {
    return Math.sqrt(pr.ampA * pr.ampA + pr.ampB * pr.ampB +
      2 * pr.ampA * pr.ampB * Math.cos(2 * Math.PI * pr.signedHz * t));
  }
  /* Modulation depth of one pair: (max - min) / (max + min) of its envelope. 0 means no beating. */
  function pairDepth(pr) {
    const hi = pr.ampA + pr.ampB, lo = Math.abs(pr.ampA - pr.ampB);
    return hi > 0 ? (hi - lo) / (hi + lo) : 0;
  }
  /* How noticeable the pair's beating is, as the plot and the table state it:
   * 0 when it is still (|signed Hz| under 0.02 Hz counts as still), else the beat rate. */
  function beatRate(pr) { return pr.hz < 0.02 ? 0 : pr.hz; }

  /* ---- rendering to samples (what the oscillators do, offline) ---- */
  function render(sp, sampleRate, seconds, opts) {
    const o = Object.assign({ ramp: SAFETY.rampSeconds }, opts || {});
    const st = stringsOf(sp);
    const lines = [];
    if (st.spec.lowerOn) for (const p of st.lower) lines.push(p);
    if (st.spec.upperOn) for (const p of st.upper) lines.push(p);
    const n = Math.round(sampleRate * seconds);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let sum = 0;
      for (const p of lines) sum += p.amp * Math.sin(2 * Math.PI * p.freq * t);
      out[i] = sum * fadeIn(t, o.ramp) * fadeIn(seconds - t, o.ramp);
    }
    return out;
  }

  /* Two successive pure tones: f for `dur`, a gap, then f * 2 * 2^(cents/1200). */
  function renderTonePair(f, cents, sampleRate, o) {
    const q = Object.assign({ dur: 1.0, gap: 0.35, ramp: 0.05, level: 0.5 }, o || {});
    f = clamp(f, SAFETY.minHz, 1000);
    cents = clamp(cents, -100, 100);
    const total = q.dur * 2 + q.gap;
    const n = Math.round(sampleRate * total);
    const out = new Float32Array(n);
    const f2 = clamp(2 * f * centsToRatio(cents), SAFETY.minHz, SAFETY.maxHz);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let v = 0;
      if (t < q.dur) v = Math.sin(2 * Math.PI * f * t) * fadeIn(t, q.ramp) * fadeIn(q.dur - t, q.ramp);
      else if (t >= q.dur + q.gap) {
        const u = t - q.dur - q.gap;
        v = Math.sin(2 * Math.PI * f2 * u) * fadeIn(u, q.ramp) * fadeIn(q.dur - u, q.ramp);
      }
      out[i] = q.level * v;
    }
    return out;
  }

  /* ---- the output stage ---- */
  /* WaveShaper curve: a soft clipper whose output magnitude is always below `ceiling`. */
  function softClipCurve(n, ceiling) {
    const c = ceiling == null ? SAFETY.clipCeiling : ceiling;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = c * Math.tanh(x / c);
    }
    return curve;
  }

  /* ---- the mystery string ---- */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const NOTES = [
    { name: 'A2', hz: 110 }, { name: 'C3', hz: 130.81 }, { name: 'A3', hz: 220 },
    { name: 'C4', hz: 261.63 }, { name: 'A4', hz: 440 },
  ];
  /* A hidden string: B between 0.0008 and 0.006 (log-uniform), a note, and a starting
   * offset 6 to 14 cents on one side of the true null, so the start never gives the answer away. */
  function mystery(seed) {
    const r = mulberry32(seed);
    const B = 0.0008 * Math.pow(0.006 / 0.0008, r());
    const note = NOTES[Math.floor(r() * NOTES.length)];
    const nul = nullCents(2, 1, 1, B, B);
    const side = r() < 0.5 ? -1 : 1;
    const start = nul + side * (6 + 8 * r());
    return { B, note, nullCents: nul, startCents: clamp(start, -40, 60) };
  }

  /* Where a pure-tone trial starts: uniform on [-25, +25] cents in half-cent steps, so the start
   * is centred on a pure 2:1 and cannot push a lazy listener's mean in either direction. */
  function sineStart(u) {
    return Math.round((clamp(u, 0, 1) * 50 - 25) * 2) / 2;
  }

  /* Summary of a list of numbers: n, mean, sample SD, min, max. */
  function summarize(xs) {
    const n = xs.length;
    if (!n) return { n: 0, mean: NaN, sd: NaN, min: NaN, max: NaN };
    const mean = xs.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1)) : NaN;
    return { n, mean, sd, min: Math.min(...xs), max: Math.max(...xs) };
  }

  return {
    SAFETY, ROLLOFF, NOTES,
    clamp, centsToRatio, ratioToCents, masterGain, fadeIn,
    stretch, partialFreq, partials, spec, stringsOf, pairs, nullCents,
    pairEnvelope, pairDepth, beatRate,
    render, renderTonePair, softClipCurve, mulberry32, mystery, sineStart, summarize,
  };
});
