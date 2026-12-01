// Exact and deterministic checks of the spin–orbit model. From the repo root:
//   node --test ideas/76-day-lottery/model.test.mjs
// Statistical checks of many runs are in ensemble.test.mjs; the page is checked in page.test.mjs.
// Each test prints the numbers it measured; the README quotes the ones marked "README".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const M = createRequire(import.meta.url)('./model.js');
const log = (...a) => console.log('   ', ...a);
const TWO_PI = 2 * Math.PI;
const ARCSEC = 180 * 3600 / Math.PI;

// ---------------------------------------------------------------- helpers (test-side only)

function agm(a, b) {
  for (let i = 0; i < 40; i++) { const t = (a + b) / 2; b = Math.sqrt(a * b); a = t; }
  return a;
}
const ellipticK = (k) => Math.PI / (2 * agm(1, Math.sqrt(1 - k * k)));

/** Period (in radians of mean anomaly) of the resonant angle θ − pM, from its upward crossings of its mean. */
function librationPeriod(opts, p, amp, orbits) {
  const sp = M.createSpinner({ ...opts, th: amp, w: p });
  const g = [];
  sp.step(sp.N * orbits, (s) => { g.push(s.turns * TWO_PI + s.th - p * TWO_PI * s.orbit); });
  const mean = g.reduce((a, b) => a + b, 0) / g.length;
  const cr = [];
  for (let i = 1; i < g.length; i++) if (g[i - 1] < mean && g[i] >= mean) cr.push(i - 1 + (mean - g[i - 1]) / (g[i] - g[i - 1]));
  return TWO_PI * (cr[cr.length - 1] - cr[0]) / (cr.length - 1);
}

/** Period of the same angle on a circular orbit, sampled every step over many swings (for the pendulum test). */
function pendulumPeriod(alpha, steps, amp, swings) {
  const sp = M.createSpinner({ e: 0, alpha, steps, th: amp, w: 1 });
  let prev = amp;
  let t = 0;
  let first = NaN;
  let last = NaN;
  let count = 0;
  while (count <= swings) {
    sp.step(1);
    t += sp.h;
    const g = sp.turns * TWO_PI + sp.th - t;
    if (prev < 0 && g >= 0) {
      const tc = t - sp.h + sp.h * (0 - prev) / (g - prev);
      if (count === 0) first = tc;
      last = tc;
      count++;
    }
    prev = g;
  }
  return (last - first) / swings;
}

/** Amplitude (radians) of the once-per-orbit wobble of a planet resting in the p : 1 resonance, tide off. */
function forcedLibration(e, alpha, p, steps) {
  // find the resting state: average the state at periapsis over many libration periods, restart there, repeat
  let th = 0;
  let w = p;
  const lib = Math.round(1 / M.libFreq(p, e, alpha));
  for (let it = 0; it < 6; it++) {
    const sp = M.createSpinner({ e, alpha, steps, th, w });
    let sg = 0;
    let sw = 0;
    let n = 0;
    sp.step(sp.N * lib * 20, (s) => { sg += s.turns * TWO_PI + s.th - p * TWO_PI * s.orbit; sw += s.w; n++; });
    th = sg / n;
    w = sw / n;
  }
  const sp = M.createSpinner({ e, alpha, steps, th, w });
  const tot = 2 * sp.N;
  const gs = [];
  for (let i = 0; i < tot; i++) { sp.step(1); const t = (i + 1) * sp.h; gs.push([t, sp.turns * TWO_PI + sp.th - p * t]); }
  const mean = gs.reduce((a, b) => a + b[1], 0) / tot;
  let a1 = 0;
  let b1 = 0;
  for (const [t, g] of gs) { a1 += (g - mean) * Math.sin(t); b1 += (g - mean) * Math.cos(t); }
  return Math.hypot(a1, b1) * 2 / tot;
}

// ---------------------------------------------------------------- arithmetic and determinism

test('the model is built from basic arithmetic only, and its own sin, cos, atan, acos, exp are accurate', () => {
  const src = fs.readFileSync(path.join(here, 'model.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const banned = src.match(/Math\.(sin|cos|tan|exp|log|pow|atan2?|asin|acos|random|hypot|cbrt|sinh|cosh|tanh|log10|log2|log1p|expm1)\b|\bDate\b|performance\./g);
  assert.equal(banned, null, 'model.js must not call ' + banned);
  const used = [...new Set(src.match(/Math\.[a-zA-Z0-9]+/g))].sort();
  log('Math functions the model does use:', used.join(' '));
  assert.deepEqual(used, ['Math.abs', 'Math.ceil', 'Math.floor', 'Math.imul', 'Math.max', 'Math.min', 'Math.round', 'Math.sqrt']);

  let trig = 0;
  for (let i = 0; i < 200000; i++) {
    const x = (i - 100000) * 0.00417;
    trig = Math.max(trig, Math.abs(M.dsin(x) - Math.sin(x)), Math.abs(M.dcos(x) - Math.cos(x)));
  }
  let at = 0;
  for (let i = -3000; i <= 3000; i++) at = Math.max(at, Math.abs(M.datan(i * 0.01) - Math.atan(i * 0.01)));
  let ac = 0;
  for (let i = -1000; i <= 1000; i++) ac = Math.max(ac, Math.abs(M.dacos(i / 1000) - Math.acos(i / 1000)));
  let ex = 0;
  for (let i = -500; i <= 100; i++) ex = Math.max(ex, Math.abs(M.dexp(i * 0.01) / Math.exp(i * 0.01) - 1));
  // the inner loop's own sine, read back from one kick on a circular orbit with unit strength
  const tab = M.compile({ e: 0, alpha: 1, steps: 32 });
  let loop = 0;
  const th = new Float64Array(1);
  const w = new Float64Array(1);
  for (let i = 0; i < 100000; i++) {
    const a = (i - 50000) * 0.000731;
    th[0] = a;
    w[0] = 0;
    M.stepRange(tab, th, w, 1, 0, 1);
    loop = Math.max(loop, Math.abs(-w[0] / tab.A[0] - Math.sin(2 * a - tab.f2[0])));
  }
  log(`largest errors: sin/cos ${trig.toExponential(1)}, atan ${at.toExponential(1)}, acos ${ac.toExponential(1)}, exp (relative) ${ex.toExponential(1)}, inner-loop sine ${loop.toExponential(1)}`);
  assert.ok(trig < 1e-15 && at < 1e-15 && ac < 1e-13 && ex < 1e-12 && loop < 2e-15);
});

test('seeded generator: pinned first values, flat, and well-separated run seeds', () => {
  const r = M.makeRng(12345);
  const first = [r(), r(), r()];
  log('mulberry32(12345):', first.join(' '));
  assert.deepEqual(first, [0.9797282677609473, 0.3067522644996643, 0.484205421525985]);
  const g = M.makeRng(7);
  let sum = 0;
  const bins = new Array(10).fill(0);
  for (let i = 0; i < 100000; i++) { const v = g(); sum += v; bins[Math.floor(v * 10)]++; }
  assert.ok(Math.abs(sum / 100000 - 0.5) < 0.004);
  assert.ok(Math.min(...bins) > 9600 && Math.max(...bins) < 10400, bins.join(' '));
  const seen = new Set();
  for (let i = 0; i < 20000; i++) seen.add(M.mixSeed(1, i));
  assert.ok(seen.size > 19990, 'run seeds collide: ' + seen.size);
});

test('same seed, same planets: single runs, batches of eight, chunk sizes and the stepper all agree bit for bit', () => {
  const P = { e: 0.206, alpha: 1.2e-4, kappa: 4e-5, law: 0, x0: 1.75 };
  const a = M.runEnsemble(P, 24, 7);
  const b = M.createEnsemble(P, 24, 7, { keepTraces: false });
  while (!b.advance(1237)) { /* odd chunk size on purpose */ }
  assert.equal(a.digest(), b.digest());
  for (let i = 0; i < 24; i++) {
    const run = M.createRun(P, M.mixSeed(7, i));
    while (!run.done) run.advance(5000);
    assert.equal(run.outcome.key, a.outcomes[i].key);
    assert.equal(run.outcome.orbits, a.outcomes[i].orbits);
    assert.ok(Object.is(run.outcome.x, a.outcomes[i].x), `run ${i}: ${run.outcome.x} vs ${a.outcomes[i].x}`);
  }
  // a planet stepped one step at a time lands exactly where the batch stepper puts it
  for (const law of [0, 1]) {
    const tab = M.compile({ e: 0.3, alpha: 1e-3, kappa: 1e-4, law });
    const th = new Float64Array([0.3, -1.1, 2.9]);
    const w = new Float64Array([1.7, 0.4, 2.6]);
    const sps = [0, 1, 2].map((i) => M.createSpinner({ e: 0.3, alpha: 1e-3, kappa: 1e-4, law, th: th[i], w: w[i] }));
    for (let o = 0; o < 50; o++) {
      M.stepRange(tab, th, w, 3, 0, tab.N);
      for (let i = 0; i < 3; i++) { const k = Math.round(th[i] / TWO_PI); th[i] -= k * TWO_PI; }
    }
    for (let i = 0; i < 3; i++) {
      for (let s = 0; s < 50 * tab.N; s++) sps[i].step(1);
      assert.ok(Object.is(sps[i].th, th[i]) && Object.is(sps[i].w, w[i]), `law ${law}, planet ${i}`);
    }
  }
  // README: fingerprint of the page's opening experiment at 64 runs. This number must be the same
  // in Node and in any browser (page.test.mjs checks Chromium).
  const d = M.runEnsemble({}, 64, 1);
  log(`README: default settings, 64 runs, seed 1: ${d.table().map((r) => r.key + ' ' + r.count).join(', ')}; digest ${d.digest()}`);
  assert.equal(d.digest(), PINNED_DIGEST);
  assert.notEqual(M.runEnsemble({}, 64, 2).digest(), d.digest());
});
const PINNED_DIGEST = 2107282224;

test('out-of-range, missing and non-numeric settings are clamped to the documented ranges', () => {
  const L = M.LIMITS;
  const d = M.sanitize();
  assert.deepEqual([d.e, d.alpha, d.kappa, d.law, d.x0], [0.206, 1.2e-4, 1e-5, 0, 1.75]);
  const lo = M.sanitize({ e: -1, alpha: 0, kappa: -5, x0: -100, law: 7 });
  assert.deepEqual([lo.e, lo.alpha, lo.kappa, lo.x0, lo.law], [L.e[0], L.alpha[0], L.kappa[0], L.x0[0], 0]);
  const hi = M.sanitize({ e: 5, alpha: 1, kappa: Infinity, x0: 1e9, law: 1 });
  assert.deepEqual([hi.e, hi.alpha, hi.kappa, hi.x0, hi.law], [L.e[1], L.alpha[1], L.kappa[1], L.x0[1], 1]);
  const bad = M.sanitize({ e: NaN, alpha: 'x', kappa: undefined, x0: null, steps: 3 });
  assert.deepEqual([bad.e, bad.alpha, bad.kappa, bad.x0, bad.steps], [0.206, 1.2e-4, 1e-5, 0.25, 32]);
  assert.equal(M.sanitize({ e: 0.4, law: 1 }).steps, 128);
  assert.equal(M.sanitize({ e: 0.3 }).steps, 48);
  assert.equal(M.sanitize({ steps: 64 }).steps, 64, 'a finer step may be asked for');
});

// ---------------------------------------------------------------- the orbit and the theory's ingredients

test('Kepler orbit: the tables satisfy Kepler\'s equation, the ellipse and the law of areas', () => {
  let worst = 0;
  for (const e of [0, 0.05, 0.206, 0.4, 0.6]) {
    for (let i = 0; i <= 400; i++) {
      const Mn = TWO_PI * i / 400;
      const E = M.kepler(Mn, e);
      worst = Math.max(worst, Math.abs(E - e * Math.sin(E) - Mn));
      const o = M.orbitPoint(Mn, e);
      worst = Math.max(worst, Math.abs(o.r - (1 - e * e) / (1 + e * Math.cos(o.f))));
      worst = Math.max(worst, Math.abs(o.r * o.r * o.fdot - Math.sqrt(1 - e * e))); // r² df/dM = √(1 − e²)
      const d = 1e-5;
      if (i > 0 && i < 400) {
        const num = (M.orbitPoint(Mn + d, e).f - M.orbitPoint(Mn - d, e).f) / (2 * d);
        worst = Math.max(worst, Math.abs(num - o.fdot) * 1e-4);
      }
    }
    const orb = M.makeOrbit(e, 32);
    assert.equal(orb.fdEdge.length, 33);
    assert.ok(Math.abs(orb.fdEdge[0] - orb.fdEdge[32]) < 1e-15);
  }
  log(`largest residual ${worst.toExponential(1)}`);
  assert.ok(worst < 1e-12);
});

test('resonance strengths H(p, e) match the published series, and vanish where they should', () => {
  // Series from Goldreich & Peale (1966) / Murray & Dermott (1999), Table 5.1.
  const series = {
    0.5: (e) => -e / 2 + e ** 3 / 16,
    1: (e) => 1 - 5 * e * e / 2 + 13 * e ** 4 / 16,
    1.5: (e) => 7 * e / 2 - 123 * e ** 3 / 16 + 489 * e ** 5 / 128,
    2: (e) => 17 * e * e / 2 - 115 * e ** 4 / 6 + 601 * e ** 6 / 48,
    2.5: (e) => 845 * e ** 3 / 48 - 32525 * e ** 5 / 768,
    3: (e) => 533 * e ** 4 / 16 - 13827 * e ** 6 / 160,
  };
  let worst = 0;
  for (const e of [0.02, 0.05, 0.1]) {
    for (const p of Object.keys(series)) worst = Math.max(worst, Math.abs(M.hansen(Number(p), e) - series[p](e)));
  }
  log(`largest gap to the truncated series for e ≤ 0.1: ${worst.toExponential(1)}`);
  assert.ok(worst < 5e-6);
  assert.equal(M.hansen(1, 0), 1);
  for (const p of [0.5, 1.5, 2, 2.5, 3]) assert.equal(M.hansen(p, 0), 0);
  // README: Mercury's resonance strengths
  log('README: H at e = 0.206 for p = 1/2, 1, 3/2, 2, 5/2:', [0.5, 1, 1.5, 2, 2.5].map((p) => M.hansen(p, 0.206).toFixed(4)).join(' '));
});

test('the tide\'s orbit averages: Hut\'s closed forms, and the constant-Q torque\'s closed form against direct quadrature', () => {
  let worst = 0;
  let worstQ = 0;
  // ∫ r⁻⁶ dM over [a, b] by Simpson's rule (the integrand is smooth)
  const simpson = (e, a, b) => {
    const n = 2000;
    let s = 0;
    for (let i = 0; i <= n; i++) {
      const r = M.orbitPoint(a + (b - a) * i / n, e).r;
      s += (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) / r ** 6;
    }
    return s * (b - a) / (3 * n);
  };
  for (const e of [0.05, 0.206, 0.4]) {
    const n = 20000;
    let s6 = 0;
    let s6f = 0;
    for (let i = 0; i < n; i++) {
      const o = M.orbitPoint((i + 0.5) * TWO_PI / n, e);
      s6 += 1 / o.r ** 6;
      s6f += o.fdot / o.r ** 6;
    }
    worst = Math.max(worst, Math.abs(s6 / n / M.tideOmega(e) - 1), Math.abs(s6f / n / M.tideN(e) - 1));
    for (let k = 0; k <= 40; k++) {
      const x = 0.4 + 2.2 * k / 40;
      assert.ok(Math.abs(M.meanTorque(x, e, M.LINEAR) + (M.tideOmega(e) * x - M.tideN(e))) < 1e-14);
      // constant-Q, without the closed form: find by bisection the mean anomaly at which the star's
      // angular speed equals x, and integrate r⁻⁶ on each side of it
      let direct;
      if (x >= M.orbitPoint(0, e).fdot) direct = -M.tideOmega(e);
      else if (x <= M.orbitPoint(Math.PI, e).fdot) direct = M.tideOmega(e);
      else {
        let lo = 0;
        let hi = Math.PI;
        for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (M.orbitPoint(mid, e).fdot > x) lo = mid; else hi = mid; }
        direct = -(simpson(e, lo, Math.PI) - simpson(e, 0, lo)) / Math.PI;
      }
      worstQ = Math.max(worstQ, Math.abs(direct - M.meanTorque(x, e, M.CONSTQ)));
    }
    assert.ok(Math.abs(M.meanTorque(M.equilibriumSpin(e, M.CONSTQ), e, M.CONSTQ)) < 1e-9);
  }
  log(`Hut averages: relative gap ${worst.toExponential(1)}; constant-Q closed form against split quadrature: ${worstQ.toExponential(1)}`);
  assert.ok(worst < 1e-10 && worstQ < 1e-9);
  // README: balance points
  log('README: balance point at e = 0.206: linear', M.equilibriumSpin(0.206, 0).toFixed(4), 'constant-Q', M.equilibriumSpin(0.206, 1).toFixed(4));
  assert.equal(M.equilibriumSpin(0, 0), 1);
  assert.equal(M.equilibriumSpin(0, 1), 1);
});

test('the slow-tide capture formula reproduces Correia & Laskar\'s published table for Mercury', () => {
  // Correia & Laskar (2009), Icarus 201, 1: tides only, e = 0.206, (B − A)/C = 1.2e-4. Analytic column,
  // in per cent: 4/1 0.1, 7/2 0.1, 3/1 0.3, 5/2 0.7, 2/1 1.8, 3/2 7.7.
  const published = { 4: 0.1, 3.5: 0.1, 3: 0.3, 2.5: 0.7, 2: 1.8, 1.5: 7.7 };
  const got = {};
  for (const p of Object.keys(published)) {
    const c = M.captureProbability(Number(p), 0.206, 1.2e-4, M.LINEAR, 1);
    got[p] = 100 * c.P;
    // 7/2 comes out at 0.150, on the rounding edge between the published 0.1 and 0.2
    if (p === '3.5') assert.ok(Math.abs(got[p] - published[p]) < 0.051, `p = ${p}: ${got[p]}`);
    else assert.equal(got[p].toFixed(1), published[p].toFixed(1), `p = ${p}`);
    // and the general routine equals the textbook closed form 2 / (1 + πV/2ω)
    const V = Number(p) - M.equilibriumSpin(0.206, 0);
    assert.ok(Math.abs(c.P - 2 / (1 + Math.PI * V / (2 * c.omega))) < 1e-5);
  }
  log('README: capture chances for p = 3/2, 2, 5/2, 3, 7/2, 4 (per cent):', [1.5, 2, 2.5, 3, 3.5, 4].map((p) => got[p].toFixed(2)).join(' '), '— published 7.7 1.8 0.7 0.3 0.1 0.1');
  const pr = M.predict({ e: 0.206, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 1.75 });
  assert.equal(pr.rows.length, 2);
  assert.ok(Math.abs(pr.rows[0].prob - 0.0773) < 5e-5 && Math.abs(pr.rows[0].prob + pr.rows[1].prob - 1) < 1e-12);
  log(`README: at the page's opening settings the tide removes ${(100 * pr.eta).toFixed(1)}% of the 3:2 resonance's depth per circuit`);
  // other shapes
  log('README: 3:2 chance for (B−A)/C = 9.35e-5 and 2.18e-4:', (100 * M.captureProbability(1.5, 0.206, 9.35e-5, 0, 1).P).toFixed(2), (100 * M.captureProbability(1.5, 0.206, 2.18e-4, 0, 1).P).toFixed(2));
  log('README: constant-Q 3:2 chance:', (100 * M.captureProbability(1.5, 0.206, 1.2e-4, 1, 1).P).toFixed(2), '; 2:1:', (100 * M.captureProbability(2, 0.206, 1.2e-4, 1, 1).P).toFixed(2));
});

// ---------------------------------------------------------------- 1. exact solutions

test('exact solution: on a circular orbit with no tide the planet is a pendulum (period to 2e-6, second-order convergence)', () => {
  const alpha = 1e-3;
  const om = Math.sqrt(3 * alpha);
  const rows = [];
  for (const amp of [0.2, 1.0, 1.4]) {
    const exact = 4 * ellipticK(Math.sin(amp)) / om; // 2γ is the pendulum angle, so the modulus is sin(amp)
    const err = [32, 64, 128].map((steps) => pendulumPeriod(alpha, steps, amp, 200) / exact - 1);
    rows.push({ amp, exact, err });
    assert.ok(Math.abs(err[0]) < 5e-6, `amp ${amp}: ${err[0]}`);
    assert.ok(err[0] / err[1] > 3.5 && err[0] / err[1] < 4.5, `amp ${amp}: ratio ${err[0] / err[1]}`);
    assert.ok(err[1] / err[2] > 3.3 && err[1] / err[2] < 4.7, `amp ${amp}: ratio ${err[1] / err[2]}`);
  }
  for (const r of rows) log(`README: swing of ${r.amp} rad: exact period ${r.exact.toFixed(4)}; relative error at 32, 64, 128 steps per orbit: ${r.err.map((v) => v.toExponential(2)).join(', ')}`);
});

test('exact solution: with no egg shape the spin relaxes exponentially to Hut\'s pseudo-synchronous rate', () => {
  // Hut's rate treats the spin as constant over one orbit, which is the leading order in the tide
  // strength; the gap should be small and fall quickly as the tide weakens.
  const measure = (e, kappa) => {
    const xeq = M.tideN(e) / M.tideOmega(e);
    const tau = 1 / (kappa * M.tideOmega(e) * TWO_PI); // braking time in orbits
    const sp = M.createSpinner({ e, alpha: 0, kappa, law: 0, th: 0.3, w: xeq + 0.8 });
    const mean = (n) => { const T0 = sp.turnsTotal(); sp.step(sp.N * n); return (sp.turnsTotal() - T0) / n; };
    const d0 = mean(20) - xeq; // centred 10 orbits in
    const gap = Math.round(tau);
    sp.step(sp.N * (gap - 20));
    const d1 = mean(20) - xeq; // centred gap + 10 orbits in
    const rate = Math.log(d0 / d1) / (gap * TWO_PI);
    sp.step(sp.N * Math.round(24 * tau));
    return { gap: Math.abs(mean(200) - xeq), rate: Math.abs(rate / (kappa * M.tideOmega(e)) - 1) };
  };
  let worst = 0;
  let worstRate = 0;
  for (const e of [0, 0.1, 0.206, 0.3, 0.4]) {
    const m = measure(e, 1e-4);
    worst = Math.max(worst, m.gap);
    worstRate = Math.max(worstRate, m.rate);
  }
  const strong = measure(0.206, 1e-3);
  const weak = measure(0.206, 1e-4);
  log(`README: at κ = 1e-4, largest gap to N(e)/Ω(e) for e = 0 … 0.4: ${worst.toExponential(1)}; decay rate against κΩ(e): ${worstRate.toExponential(1)}`);
  log(`README: at e = 0.206 the gap is ${strong.gap.toExponential(1)} for κ = 1e-3 and ${weak.gap.toExponential(1)} for κ = 1e-4 (about a hundredfold less for a tenfold weaker tide)`);
  assert.ok(worst < 2e-6 && worstRate < 2e-4);
  assert.ok(strong.gap / weak.gap > 30 && strong.gap / weak.gap < 300);
  // constant-Q: the root of the closed-form mean torque, approached as the step is refined
  const errs = [64, 128, 256].map((steps) => {
    const sp = M.createSpinner({ e: 0.206, alpha: 0, kappa: 1e-3, law: 1, steps, th: 0.1, w: 1.5 });
    sp.step(steps * 20000);
    const T0 = sp.turnsTotal();
    sp.step(steps * 2000);
    return (sp.turnsTotal() - T0) / 2000 - M.equilibriumSpin(0.206, 1);
  });
  log(`README: constant-Q balance point, simulation minus closed form at 64, 128, 256 steps per orbit: ${errs.map((v) => v.toExponential(1)).join(', ')}`);
  assert.ok(Math.abs(errs[0]) < 1e-3 && Math.abs(errs[2]) < Math.abs(errs[0]) / 4);
});

// ---------------------------------------------------------------- 3. conserved and bounded quantities

test('conserved: energy on a circular orbit (no drift), phase-space area, and time reversal', () => {
  // (a) energy in the frame turning with the orbit: E = (w − 1)²/2 − (3α/4) cos 2(θ − M).
  // A time-symmetric area-preserving scheme does not conserve it exactly: it wobbles by O(h²)
  // and must not drift. Drift is the fitted slope times the whole run.
  const alpha = 1e-3;
  const depth = 0.75 * alpha; // half the depth of the resonance
  let worstSwing = 0;
  let worstDrift = 0;
  for (const [th, w] of [[0.9, 1], [0.1, 1.08], [1.2, 1.437]]) { // librating, just circulating, far away
    const sp = M.createSpinner({ e: 0, alpha, th, w });
    const E = () => 0.5 * (sp.w - 1) ** 2 - depth * Math.cos(2 * sp.th); // at periapsis M is a whole number of turns
    const e0 = E();
    const n = 20000;
    let swing = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (let o = 0; o < n; o++) {
      sp.step(sp.N);
      const d = E() - e0;
      swing = Math.max(swing, Math.abs(d));
      sx += o; sy += d; sxx += o * o; sxy += o * d;
    }
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    const ref = Math.max(depth, Math.abs(e0));
    worstSwing = Math.max(worstSwing, swing / ref);
    worstDrift = Math.max(worstDrift, Math.abs(slope * n) / ref);
  }
  log(`README: energy over 20,000 orbits: largest excursion ${worstSwing.toExponential(1)}, drift ${worstDrift.toExponential(1)} (as shares of the resonance depth, or of the energy itself where that is larger)`);
  assert.ok(worstSwing < 2e-4 && worstDrift < 1e-6);

  // (b) area: the determinant of the one-orbit map's Jacobian is 1, even where the motion is chaotic
  let worstDet = 0;
  for (const [e, a] of [[0.206, 1.2e-4], [0.3, 0.02], [0.1, 0.26]]) { // the last is Hyperion-like and chaotic
    for (const [th, w] of [[0.4, 1.3], [2.0, 0.9], [-1.0, 2.1]]) {
      const d = 1e-6;
      const f = (t, v) => { const sp = M.createSpinner({ e, alpha: a, th: t, w: v }); sp.step(sp.N); return [sp.turns * TWO_PI + sp.th, sp.w]; };
      const a1 = f(th + d, w);
      const a0 = f(th - d, w);
      const b1 = f(th, w + d);
      const b0 = f(th, w - d);
      const det = ((a1[0] - a0[0]) * (b1[1] - b0[1]) - (a1[1] - a0[1]) * (b1[0] - b0[0])) / (4 * d * d);
      worstDet = Math.max(worstDet, Math.abs(det - 1));
    }
  }
  // (c) reversal
  const sp = M.createSpinner({ e: 0.206, alpha: 1.2e-4, th: 0.7, w: 1.52 });
  sp.step(40000);
  sp.stepBack(40000);
  const back = Math.max(Math.abs(Math.sin(sp.th - 0.7)), Math.abs(sp.w - 1.52));
  log(`README: |det − 1| of the one-orbit map (central differences) ${worstDet.toExponential(1)}; after 40,000 steps forward and 40,000 back the planet is ${back.toExponential(1)} from where it started`);
  assert.ok(worstDet < 5e-8 && back < 1e-9);
});

test('bounded: a planet held at 3:2 stays held, and the tide only ever shrinks its rocking', () => {
  const P = { e: 0.206, alpha: 1.2e-4, kappa: 1e-5 };
  const lib = Math.round(1 / M.libFreq(1.5, P.e, P.alpha));
  for (const law of [0, 1]) {
    const sp = M.createSpinner({ ...P, law, th: 0.9, w: 1.5 });
    const amps = [];
    for (let block = 0; block < 12; block++) {
      let lo = Infinity;
      let hi = -Infinity;
      sp.step(sp.N * lib * 6, (s) => { const g = s.turns * TWO_PI + s.th - 1.5 * TWO_PI * s.orbit; lo = Math.min(lo, g); hi = Math.max(hi, g); });
      assert.ok(lo > -Math.PI / 2 && hi < Math.PI / 2, `law ${law}: the resonant angle left its well: ${lo} … ${hi}`);
      amps.push((hi - lo) / 2);
    }
    for (let i = 1; i < amps.length; i++) assert.ok(amps[i] <= amps[i - 1] + 1e-3, `law ${law}: rocking grew: ${amps.map((v) => v.toFixed(3))}`);
    assert.ok(amps[11] < amps[0] - 0.01);
    log(`law ${law}: rocking amplitude over 12 blocks of 6 libration periods: ${amps[0].toFixed(3)} → ${amps[11].toFixed(3)} rad`);
  }
});

// ---------------------------------------------------------------- 2. convergence in the time step

test('convergence: halving the step changes the libration period, the forced wobble and the balance point by less than stated', () => {
  const moon = { e: 0.0549, alpha: 2.2773e-4 };
  const per = [32, 64, 128].map((steps) => librationPeriod({ ...moon, steps }, 1, 1e-3, 20000) / TWO_PI);
  const d1 = Math.abs(per[1] / per[0] - 1);
  const d2 = Math.abs(per[2] / per[1] - 1);
  log(`README: Moon's libration period at 32, 64, 128 steps per orbit: ${per.map((v) => v.toFixed(5)).join(', ')} orbits (changes ${d1.toExponential(1)}, ${d2.toExponential(1)})`);
  assert.ok(d1 < 1e-5 && d2 < 1e-5);
  const wob = [32, 64, 128].map((steps) => forcedLibration(0.2056, 2.18e-4, 1.5, steps) * ARCSEC);
  log(`README: Mercury's forced wobble at 32, 64, 128 steps per orbit: ${wob.map((v) => v.toFixed(3)).join(', ')} arcsec`);
  assert.ok(Math.abs(wob[1] / wob[0] - 1) < 0.003 && Math.abs(wob[2] / wob[1] - 1) < 0.001);
  // the stepper never uses fewer steps than these for the page's ranges
  assert.equal(M.stepsPerOrbit(0, 0), 32);
  assert.equal(M.stepsPerOrbit(0.4, 0), 64);
  // at the most stretched orbit on the page, halving the step moves the pendulum-like period by < 1e-4
  const hi = [64, 128].map((steps) => librationPeriod({ e: 0.4, alpha: 1e-3, steps }, 1, 0.05, 6000));
  log(`e = 0.4: libration period at 64 and 128 steps per orbit differs by ${Math.abs(hi[1] / hi[0] - 1).toExponential(1)}`);
  assert.ok(Math.abs(hi[1] / hi[0] - 1) < 1e-4);
});

// ---------------------------------------------------------------- 4. measured values

test('measured: the Moon\'s free libration in longitude (laser ranging: 1,056 days)', () => {
  // (B − A)/C = 227.73e-6 (Williams et al. 2014, from GRAIL and laser ranging), e = 0.0549.
  const orbits = librationPeriod({ e: 0.0549, alpha: 2.2773e-4 }, 1, 1e-3, 20000) / TWO_PI;
  const anomalistic = orbits * 27.55455; // the orbit's eccentricity repeats once per anomalistic month
  const sidereal = orbits * 27.32166;
  log(`README: free libration ${orbits.toFixed(3)} orbits = ${sidereal.toFixed(0)} days (sidereal month) or ${anomalistic.toFixed(0)} days (anomalistic month); measured 1,056`);
  assert.ok(Math.abs(anomalistic / 1056 - 1) < 0.01 && Math.abs(sidereal / 1056 - 1) < 0.01);
  assert.ok(Math.abs(orbits * M.libFreq(1, 0.0549, 2.2773e-4) - 1) < 1e-4, 'and it equals 1/√(3αH) to 1e-4');
  // the check has teeth: a model with the wrong torque coefficient (1 instead of 3/2) would give √1.5 times the period
  assert.ok(Math.abs(anomalistic * Math.sqrt(1.5) / 1056 - 1) > 0.2);
});

test('measured: Mercury\'s 88-day wobble (radar: 38.5 ± 1.6 arcsec) — the rigid model misses by the molten core\'s factor', () => {
  // Margot et al. (2012), JGR 117, E00L09: amplitude 38.5 ± 1.6", C22 = 0.809e-5, C/MR² = 0.346 ± 0.014,
  // (B − A)/Cm = (2.18 ± 0.09)e-4, Cm/C = 0.431 ± 0.025.
  const e = 0.2056;
  const whole = 4 * 0.809e-5 / 0.346; // (B − A)/C of the whole planet, from gravity
  const rigid = forcedLibration(e, whole, 1.5, 64) * ARCSEC;
  const shell = forcedLibration(e, 2.18e-4, 1.5, 64) * ARCSEC;
  const series = (a) => 1.5 * a * (1 - 11 * e * e + 959 * e ** 4 / 48) * ARCSEC;
  log(`README: rigid whole planet ${rigid.toFixed(1)}" (series ${series(whole).toFixed(1)}"), measured 38.5"; ratio ${(38.5 / rigid).toFixed(2)}; with the shell alone ${shell.toFixed(1)}"`);
  assert.ok(Math.abs(rigid / series(whole) - 1) < 0.005);
  assert.ok(rigid < 38.5 - 10 * 1.6, 'the rigid model is far outside the measurement');
  // the miss is the published one: measured/rigid = C/Cm = 1/0.431, within the published uncertainties
  const ratio = 38.5 / rigid;
  assert.ok(ratio > 1 / (0.431 + 2 * 0.025) && ratio < 1 / (0.431 - 2 * 0.025), `ratio ${ratio}`);
  // with the shell's own moment the model lands on the measurement (which is how that moment was derived)
  assert.ok(Math.abs(shell - 38.5) < 1.6);
});
