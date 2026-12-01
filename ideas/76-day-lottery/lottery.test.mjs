// Statistical checks of the lottery itself: many seeded runs against the published odds, and
// against themselves when the tide is weakened or the time step halved. From the repo root:
//   node --test ideas/76-day-lottery/lottery.test.mjs        (about 35 s)
// Seeds are fixed, so each test either always passes or always fails. The larger ensembles the
// README quotes are in ensemble.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const M = createRequire(import.meta.url)('./model.js');
const log = (...a) => console.log('   ', ...a);
const pc = (v) => (100 * v).toFixed(2) + '%';
const MERCURY = { e: 0.206, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 1.75 };

function share(ens, key) {
  const k = ens.tally[key] || 0;
  const ci = M.wilson(k, ens.finished);
  return { k, n: ens.finished, p: k / ens.finished, lo: ci[0], hi: ci[1] };
}
const show = (s) => `${s.k} of ${s.n} = ${pc(s.p)} [${pc(s.lo)}, ${pc(s.hi)}]`;

let base = null; // the default case, reused by the convergence test

test('published: Mercury is caught at 3:2 in about 7 runs in 100 under the linear tide (Correia & Laskar: 7.7% by formula, 7.2% from 2,000 runs)', () => {
  base = M.runEnsemble(MERCURY, 1200, 1);
  const s = share(base, 'p1.5');
  const free = share(base, 'free');
  log(`README: 3:2 ${show(s)}; not locked ${show(free)}; formula 7.73%`);
  assert.equal(s.k + free.k, 1200, 'every run ended either at 3:2 or free');
  assert.equal(base.tally.p1 || 0, 0, 'none locked 1:1');
  // within 2 points of the published values, and the interval contains at least one of them
  assert.ok(Math.abs(s.p - 0.0773) < 0.02 && Math.abs(s.p - 0.072) < 0.02);
  assert.ok((s.lo < 0.0773 && s.hi > 0.0773) || (s.lo < 0.072 && s.hi > 0.072));
  // the check has teeth: it rejects the odds of a planet twice as egg-shaped (10.8%), the
  // constant-Q tide's (18.4%), and anything below 3%
  const twice = M.captureProbability(1.5, 0.206, 2.4e-4, 0, 1).P;
  const half = M.captureProbability(1.5, 0.206, 0.6e-4, 0, 1).P;
  log(`formula for (B−A)/C doubled ${pc(twice)}, halved ${pc(half)}`);
  assert.ok(s.hi < twice && s.lo > 0.03 && s.hi < 0.184);
  // where the free ones are heading: Hut's balance point, 1.2568
  const ends = base.outcomes.filter((o) => o.kind === 'free').map((o) => o.x);
  const lo = Math.min(...ends);
  const hi = Math.max(...ends);
  log(`README: the free runs are coasting to ${lo.toFixed(4)}–${hi.toFixed(4)}; Hut's balance point is ${M.equilibriumSpin(0.206, 0).toFixed(4)}`);
  assert.ok(lo > 1.2568 - 0.004 && hi < 1.2568 + 0.004);
});

test('convergence: halving the tide strength, or the time step, moves the 3:2 share by less than 2.5 points', () => {
  const weak = M.runEnsemble({ ...MERCURY, kappa: 5e-6 }, 900, 2);
  const fine = M.runEnsemble({ ...MERCURY, steps: 64 }, 900, 3);
  const a = share(base, 'p1.5');
  const b = share(weak, 'p1.5');
  const c = share(fine, 'p1.5');
  const se = (x, y) => Math.sqrt(x.p * (1 - x.p) / x.n + y.p * (1 - y.p) / y.n);
  log(`README: tide 1e-5: ${show(a)}; tide 5e-6: ${show(b)}; 64 steps per orbit: ${show(c)}`);
  log(`differences ${pc(Math.abs(a.p - b.p))} and ${pc(Math.abs(a.p - c.p))}; one standard error of each difference is ${pc(se(a, b))}`);
  assert.ok(Math.abs(a.p - b.p) < 0.025 && Math.abs(a.p - c.p) < 0.025);
  assert.equal(fine.params.steps, 64);
  // a tide four times stronger is no longer slow, and catches visibly fewer (this is what the
  // page's warning is about): the formula still says 7.73%
  const strong = M.runEnsemble({ ...MERCURY, kappa: 8e-5 }, 1200, 4);
  const d = share(strong, 'p1.5');
  log(`README: tide 8e-5 (removes ${(100 * M.predict({ ...MERCURY, kappa: 8e-5 }).eta).toFixed(0)}% of the resonance's depth per circuit): ${show(d)}`);
  assert.ok(d.hi < 0.0773, 'a strong tide should fall short of the slow-tide formula');
});
