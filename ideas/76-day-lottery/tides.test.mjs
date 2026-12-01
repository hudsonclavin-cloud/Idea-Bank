// Statistical checks of the lottery under the other tide law and from the other direction.
// From the repo root:   node --test ideas/76-day-lottery/tides.test.mjs        (about 30 s)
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

test('the constant-Q tide gives different odds: about 18 in 100 at 3:2, and a different balance point', () => {
  const ens = M.runEnsemble({ ...MERCURY, law: 1, kappa: 5e-6 }, 700, 5);
  const s = share(ens, 'p1.5');
  const th = M.captureProbability(1.5, 0.206, 1.2e-4, 1, 1).P;
  log(`README: constant-Q 3:2 ${show(s)}; formula ${pc(th)}`);
  assert.equal(ens.params.steps, 64);
  assert.ok(Math.abs(s.p - th) < 0.035);
  assert.ok(s.lo > 0.0773 + 0.03, 'clearly more than under the linear tide');
  const ends = ens.outcomes.filter((o) => o.kind === 'free').map((o) => o.x);
  const xeq = M.equilibriumSpin(0.206, 1);
  log(`README: constant-Q free runs coasting to ${Math.min(...ends).toFixed(4)}–${Math.max(...ends).toFixed(4)}; closed-form balance point ${xeq.toFixed(4)}`);
  assert.ok(Math.min(...ends) > xeq - 0.006 && Math.max(...ends) < xeq + 0.006);
});

test('spun up from below instead, Mercury can lock 1:1 (about 8 in 100 by the same formula), and a few stop at 5:4', () => {
  const ens = M.runEnsemble({ ...MERCURY, x0: 0.25 }, 300, 6);
  const s = share(ens, 'p1');
  const pr = M.predict({ ...MERCURY, x0: 0.25 });
  const th = pr.rows.find((r) => r.key === 'p1').prob;
  const free = ens.outcomes.filter((o) => o.kind === 'free');
  const at54 = free.filter((o) => Math.abs(o.x - 1.25) < 0.002).length;
  const atBalance = free.filter((o) => Math.abs(o.x - M.equilibriumSpin(0.206, 0)) < 0.003).length;
  log(`README: from 0.25 turns per orbit: 1:1 ${show(s)}; formula ${pc(th)}; 1:2 ${ens.tally['p0.5'] || 0}; not locked ${free.length}, of which ${atBalance} at the balance point and ${at54} resting at 1.250 (the 5:4 second-order resonance)`);
  assert.equal(pr.from, -1);
  assert.ok(Math.abs(s.p - th) < 0.04 && s.lo < th && s.hi > th);
  assert.equal(ens.tally['p1.5'] || 0, 0, 'it never reaches 3:2 from below: the balance point is at 1.257');
  assert.equal(atBalance + at54, free.length, 'every free planet is at one or the other');
  assert.ok(free.every((o) => o.how === 'settled'), 'none of these is extrapolated: 5:4 lies in the way');
});
