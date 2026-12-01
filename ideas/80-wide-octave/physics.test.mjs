// Is the page's partial rule the physics of a stiff string? An independent check: simulate the
// stiff-string wave equation  u_tt = c^2 u_xx - k^2 u_xxxx  (hinged ends) on a grid in the time
// domain, with no formula from the page, pluck it, record one point, and read the partial
// frequencies off the recording's spectrum. Compare with the rule f(n)/f(1) = n*sqrt((1+B n^2)/(1+B))
// where B = pi^2 k^2 / (c^2 L^2) comes from the equation's own parameters.
// This checks the rule against the equation, not against a real piano string (clamped ends,
// bridge, soundboard and a wound core all change the picture).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fft } from './measure.mjs';
const W = createRequire(import.meta.url)('./octave.js');

function simulate(B, steps) {
  const L = 1, c = 200, N = 100, h = L / N;
  const kappa = Math.sqrt(B) * c * L / Math.PI;
  const w2 = c * c * 4 / (h * h) + kappa * kappa * 16 / Math.pow(h, 4);
  const dt = 0.5 * 2 / Math.sqrt(w2);
  let u0 = new Float64Array(N + 1), u1 = new Float64Array(N + 1), u2 = new Float64Array(N + 1);
  const pluck = Math.round(0.31 * N);
  for (let i = 1; i < N; i++) u1[i] = i <= pluck ? i / pluck : (N - i) / (N - pluck);
  u0.set(u1);                                   // starts at rest
  const pick = Math.round(0.23 * N);
  const rec = new Float64Array(steps);
  const c2 = c * c / (h * h), k2 = kappa * kappa / Math.pow(h, 4);
  for (let s = 0; s < steps; s++) {
    for (let i = 1; i < N; i++) {
      const lap = u1[i - 1] - 2 * u1[i] + u1[i + 1];
      const left2 = i >= 2 ? u1[i - 2] : -u1[i];      // hinged end: u_xx = 0 by odd reflection
      const right2 = i <= N - 2 ? u1[i + 2] : -u1[i];
      const d4 = left2 - 4 * u1[i - 1] + 6 * u1[i] - 4 * u1[i + 1] + right2;
      u2[i] = 2 * u1[i] - u0[i] + dt * dt * (c2 * lap - k2 * d4);
    }
    rec[s] = u2[pick];
    const t = u0; u0 = u1; u1 = u2; u2 = t;
  }
  return { rec, sr: 1 / dt };
}

function peakNear(spec, binHz, hz) {
  const k0 = Math.round(hz / binHz), span = Math.max(3, Math.round(0.03 * hz / binHz));
  let best = k0, bv = -1;
  for (let k = k0 - span; k <= k0 + span; k++) if (spec[k] > bv) { bv = spec[k]; best = k; }
  const l = Math.log(spec[best - 1] + 1e-30), m = Math.log(spec[best]), r = Math.log(spec[best + 1] + 1e-30);
  return (best + 0.5 * (l - r) / (l - 2 * m + r)) * binHz;
}

test('a simulated stiff string (hinged ends) has the partials the page uses, within 0.3%, for three stiffnesses', () => {
  const STEPS = 1 << 18;
  let maxErr = 0, cases = 0;
  for (const B of [0.0005, 0.002, 0.01]) {
    const { rec, sr } = simulate(B, STEPS);
    const n = STEPS;
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = rec[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
    fft(re, im);
    const mag = new Float64Array(n / 2);
    for (let k = 0; k < n / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
    const binHz = sr / n;
    const f0 = 100 * Math.sqrt(1 + B);                 // c / 2L, then the stiffness sharpens it
    const f1 = peakNear(mag, binHz, f0);
    assert.ok(Math.abs(f1 - f0) / f0 < 0.003, `B=${B}: lowest partial ${f1} vs ${f0}`);
    for (let p = 2; p <= 6; p++) {
      const expected = f1 * p * W.stretch(p, B);
      const got = peakNear(mag, binHz, expected);
      const err = Math.abs(got - expected) / expected;
      maxErr = Math.max(maxErr, err);
      assert.ok(err < 0.003, `B=${B} partial ${p}: simulated ${got.toFixed(2)} Hz, rule ${expected.toFixed(2)} Hz (${(100 * err).toFixed(3)}%)`);
      // and the stretch is real: the rule is far from plain harmonics
      if (B >= 0.002 && p >= 4) assert.ok(Math.abs(got - f1 * p) / (f1 * p) > 0.005);
      cases++;
    }
  }
  assert.equal(cases, 15);
  console.log(`largest disagreement between simulation and rule: ${(100 * maxErr).toFixed(3)}%`);
});
