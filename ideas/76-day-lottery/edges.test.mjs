// The edges of the model: the cliff in eccentricity, the early-stop shortcut, every control at
// its extremes, and the guarantee that one call does a bounded amount of work. From the repo root:
//   node --test ideas/76-day-lottery/edges.test.mjs        (about 40 s)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const M = createRequire(import.meta.url)('./model.js');
const log = (...a) => console.log('   ', ...a);
const MERCURY = { e: 0.206, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 1.75 };

test('the cliff: below the predicted eccentricity every run locks 1:1, above it none does; it moves with the planet\'s shape as predicted', () => {
  const edges = [];
  for (const alpha of [3e-5, 1.2e-4, 1e-3]) {
    const ec = M.lockThreshold(alpha, 0);
    edges.push(ec);
    const below = M.runEnsemble({ e: ec * 0.94, alpha, kappa: 1e-5, law: 0, x0: 1.2 }, 24, 11);
    const above = M.runEnsemble({ e: ec * 1.06, alpha, kappa: 1e-5, law: 0, x0: 1.2 }, 24, 12);
    log(`README: (B−A)/C = ${alpha}: predicted edge e = ${ec.toFixed(4)}; locked 1:1 at 0.94× ${below.tally.p1 || 0}/24, at 1.06× ${above.tally.p1 || 0}/24`);
    assert.equal(below.tally.p1, 24);
    assert.equal(above.tally.p1 || 0, 0);
    assert.equal(above.tally.free, 24, 'above the edge they stall just outside the resonance, steadily');
    // stalled just outside 1:1: faster than one turn per orbit, slower than the tide's balance point
    for (const o of above.outcomes) assert.ok(o.x > 1 && o.x < M.equilibriumSpin(ec * 1.06, 0) + 0.003, `stalled at ${o.x}`);
  }
  // the edge is where the balance point sits 2ω/π above the resonance: e² ∝ √(B−A)/C, roughly
  const ratio = edges[2] / edges[0];
  log(`edge ratio for a 33-fold change of shape: ${ratio.toFixed(3)} (a pure fourth-root law would give ${Math.pow(1e-3 / 3e-5, 0.25).toFixed(3)})`);
  assert.ok(ratio > 2.2 && ratio < 2.6);
  for (const alpha of [3e-5, 1.2e-4, 1e-3]) {
    const ec = M.lockThreshold(alpha, 0);
    const om = M.libFreq(1, ec, alpha);
    assert.ok(Math.abs((M.equilibriumSpin(ec, 0) - 1) - 2 * om / Math.PI) < 1e-6, 'threshold condition');
  }
  // how sharp: 2% either side is already all or nothing
  const ec = M.lockThreshold(1.2e-4, 0);
  const b = M.runEnsemble({ e: ec * 0.98, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 1.2 }, 16, 13);
  const a = M.runEnsemble({ e: ec * 1.02, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 1.2 }, 16, 14);
  log(`README: at 0.98× the edge ${b.tally.p1 || 0}/16 lock, at 1.02× ${a.tally.p1 || 0}/16`);
  assert.equal(b.tally.p1, 16);
  assert.equal(a.tally.p1 || 0, 0);
});

test('the shortcut changes no ending: planets followed to the end agree with planets stopped early', () => {
  for (const [name, P, tol] of [['linear', MERCURY, 0.004], ['constant-Q', { ...MERCURY, law: 1 }, 0.008], ['e = 0.28', { ...MERCURY, e: 0.28 }, 0.004]]) {
    const quick = M.runEnsemble(P, 48, 21);
    const patient = M.runEnsemble(P, 48, 21, { patient: true });
    let worst = 0;
    let extrap = 0;
    for (let i = 0; i < 48; i++) {
      assert.equal(quick.outcomes[i].key, patient.outcomes[i].key, `${name}, run ${i}`);
      if (quick.outcomes[i].how === 'extrapolated') {
        extrap++;
        worst = Math.max(worst, Math.abs(quick.outcomes[i].x - patient.outcomes[i].x));
      }
      if (quick.outcomes[i].kind === 'locked') assert.equal(quick.outcomes[i].orbits, patient.outcomes[i].orbits);
    }
    log(`README: ${name}: 48 of 48 endings agree; ${extrap} were stopped early, and their extrapolated spin is within ${worst.toFixed(4)} of where the patient run settled; work ${(quick.steps / 48e6).toFixed(2)}M against ${(patient.steps / 48e6).toFixed(2)}M steps per run`);
    assert.ok(worst < tol);
    assert.ok(patient.outcomes.every((o) => o.how !== 'extrapolated'));
  }
  // a patient linear-tide run ends within 0.003 of Hut's balance point
  const patient = M.runEnsemble(MERCURY, 16, 22, { patient: true });
  for (const o of patient.outcomes) if (o.kind === 'free') assert.ok(Math.abs(o.x - M.equilibriumSpin(0.206, 0)) < 0.003, `settled at ${o.x}`);
});

test('every control at its extremes: no NaN, no blow-up, every run ends in a named state or reports where it is', () => {
  const L = M.LIMITS;
  let corners = 0;
  let finished = 0;
  const kinds = {};
  for (const e of L.e) for (const alpha of L.alpha) for (const kappa of L.kappa) for (const law of [0, 1]) for (const x0 of L.x0) {
    corners++;
    const P = { e, alpha, kappa, law, x0 };
    for (const seed of [1, 2]) {
      const run = M.createRun(P, seed);
      // at the weakest tide a run can take 80 million steps; the page shows progress and can be
      // stopped, and here we only follow each run for 1.5 million
      let used = 0;
      while (!run.done && used < 1.5e6) used += run.advance(2e5);
      assert.ok(Number.isFinite(run.th) && Number.isFinite(run.w), `state not finite at ${JSON.stringify(P)}`);
      assert.ok(Math.abs(run.th) <= Math.PI + 1e-9 && Math.abs(run.w) < 6, `state out of range at ${JSON.stringify(P)}: ${run.th}, ${run.w}`);
      assert.ok(run.orbit <= run.maxOrbits);
      for (const v of run.traceX) assert.ok(Number.isFinite(v) && Math.abs(v) < 6);
      if (run.done) {
        finished++;
        const o = run.outcome;
        kinds[o.kind] = (kinds[o.kind] || 0) + 1;
        assert.ok(['locked', 'free', 'undecided'].includes(o.kind));
        assert.ok(Number.isFinite(o.x) && o.orbits > 0);
        if (o.kind === 'locked') assert.ok(Number.isInteger(o.p * 2) && M.libFreq(o.p, e, alpha) > 0, `locked at a resonance that does not exist: ${o.p}`);
      }
    }
    // the theory side must not produce NaN either
    const pr = M.predict(P);
    let sum = 0;
    for (const r of pr.rows) { assert.ok(r.prob >= 0 && r.prob <= 1); sum += r.prob; }
    assert.ok(Math.abs(sum - 1) < 1e-9 && Number.isFinite(pr.eta) && Number.isFinite(pr.xeq), JSON.stringify(P));
  }
  log(`README: ${corners} corners × 2 runs: ${finished} finished within 1.5 million steps (${Object.entries(kinds).map(([k, v]) => k + ' ' + v).join(', ')}); the rest were still finite and in range`);
  assert.equal(corners, 32);
  // the strongest tide at every other extreme always finishes, quickly, and in a named state:
  // locked or at rest. (Before the review 16 of these 128 runs were called undecided while
  // sitting on the balance point; the settled test had not been given time to finish.)
  let worstSteps = 0;
  const strongKinds = {};
  for (const e of L.e) for (const alpha of L.alpha) for (const law of [0, 1]) for (const x0 of L.x0) {
    const ens = M.runEnsemble({ e, alpha, kappa: L.kappa[1], law, x0 }, 8, 3);
    assert.equal(ens.finished, 8);
    worstSteps = Math.max(worstSteps, ens.steps / 8);
    for (const o of ens.outcomes) strongKinds[o.kind] = (strongKinds[o.kind] || 0) + 1;
    assert.equal(ens.tally.undecided || 0, 0, `undecided at the strongest tide: ${JSON.stringify({ e, alpha, law, x0 })}`);
  }
  log(`README: strongest tide at the 16 other extremes, 8 runs each: ${Object.entries(strongKinds).map(([k, v]) => k + ' ' + v).join(', ')}; at most ${(worstSteps / 1e6).toFixed(2)} million steps per run`);
  assert.ok(worstSteps < 3e6);
  // the slowest setting declares "undecided" at a known, finite time
  const slow = M.createRun({ e: 0, alpha: L.alpha[0], kappa: L.kappa[0], law: 0, x0: 3.25 }, 1);
  log(`slowest corner: a run is cut off after at most ${slow.maxOrbits.toLocaleString('en')} orbits (${(slow.maxOrbits * slow.tab.N / 1e6).toFixed(0)} million steps)`);
  assert.ok(slow.maxOrbits * slow.tab.N < 1e8);
  // garbage in: sanitised, not propagated
  const g = M.createRun({ e: NaN, alpha: -1, kappa: 'fast', law: 9, x0: Infinity }, 1);
  g.advance(1e5);
  assert.ok(Number.isFinite(g.w) && Number.isFinite(g.th));
});

test('one call to advance() does a bounded amount of work, at any setting', () => {
  for (const P of [MERCURY, { e: 0.4, alpha: 3e-3, kappa: 1e-6, law: 1, x0: 3.25 }]) {
    const ens = M.createEnsemble(P, 50, 1);
    const perOrbit = 8 * ens.params.steps;
    for (let i = 0; i < 40; i++) {
      const before = ens.steps;
      ens.advance(40000);
      assert.ok(ens.steps - before <= 40000 + perOrbit, `one call took ${ens.steps - before} steps`);
    }
    const run = M.createRun(P, 1);
    const used = run.advance(10000);
    assert.ok(used <= 10000 + run.tab.N);
  }
});

test('Wilson interval and the theory table behave at the boundaries', () => {
  assert.deepEqual(M.wilson(0, 0), [0, 1]);
  const z = M.wilson(0, 400);
  assert.ok(z[0] < 1e-12 && z[1] > 0.009 && z[1] < 0.0096, 'none of 400 still allows up to about 0.95%: ' + z[1]);
  const all = M.wilson(400, 400);
  assert.ok(all[1] > 1 - 1e-12 && all[0] > 0.99);
  const mid = M.wilson(31, 400);
  assert.ok(Math.abs(mid[0] - 0.0552) < 0.001 && Math.abs(mid[1] - 0.1078) < 0.001, mid.join(' '));
  // circular orbit: one resonance, certain capture
  const pr = M.predict({ e: 0, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 3.25 });
  assert.deepEqual(pr.rows.map((r) => r.key), ['p1']);
  assert.equal(pr.rows[0].prob, 1);
  assert.equal(M.resonanceName(1.5), '3:2');
  assert.equal(M.resonanceName(2), '2:1');
  assert.equal(M.resonanceName(0.5), '1:2');
});
