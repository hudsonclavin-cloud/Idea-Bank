// What the independent review and the second and third revisions changed, pinned (see the README's
// revision note). From the repo root:
//   node --test ideas/76-day-lottery/review.test.mjs        (about 70 s)
// The first six tests fail on the version the reviewer read; the three of section 5 fail on the
// first revision; test 4b (section 4b) is the third revision's. Seeds are fixed, so nothing here
// is flaky.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { averagedShare } from './averaged.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const M = createRequire(import.meta.url)('./model.js');
const log = (...a) => console.log('   ', ...a);
const pc = (v) => (100 * v).toFixed(2) + '%';
const MERCURY = { e: 0.206, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 1.75 };
const read = (f) => fs.readFileSync(path.join(here, f), 'utf8');
// section I's constant-Q corner, used by two tests (about ten seconds, so run once)
const WILD = { e: 0.4, alpha: 3e-3, kappa: 1e-5, law: 1, x0: 3.25 };
let wildRun = null;
const wildEnsemble = () => wildRun || (wildRun = M.runEnsemble(WILD, 400, 902));
/** One planet followed with the stepper alone, no run bookkeeping: each(orbit, total turns) at every periapsis. */
function follow(params, seed, orbits, each) {
  const P = M.sanitize(params);
  const tab = M.compile(P);
  const s = M.initialState(P, seed);
  const tb = new Float64Array([s.th0]);
  const wb = new Float64Array([s.w0]);
  let turns = 0;
  for (let n = 1; n <= orbits; n++) {
    M.stepRange(tab, tb, wb, 1, 0, tab.N);
    const k = Math.round(tb[0] / M.TWO_PI);
    tb[0] -= k * M.TWO_PI;
    turns += k;
    each(n, turns + tb[0] / M.TWO_PI);
  }
}

// ---------------------------------------------------------------- 1. the second random number

test('two seeded numbers differ between the planets of a run, not one, and the page and README say so', () => {
  let lo = Infinity;
  let hi = -Infinity;
  let alo = Infinity;
  let ahi = -Infinity;
  for (let i = 0; i < 400; i++) {
    const s = M.initialState(MERCURY, M.mixSeed(1, i));
    lo = Math.min(lo, s.w0); hi = Math.max(hi, s.w0);
    alo = Math.min(alo, s.th0); ahi = Math.max(ahi, s.th0);
    assert.equal(M.initialState({ ...MERCURY, jitter: 0 }, M.mixSeed(1, i)).w0, 1.75, 'jitter 0 gives every planet exactly the chosen spin');
    assert.equal(M.initialState({ ...MERCURY, jitter: 0 }, M.mixSeed(1, i)).th0, s.th0, 'and the same starting angle as before');
  }
  log(`README: default run, seed 1, 400 planets: starting spins ${lo.toFixed(5)} to ${hi.toFixed(5)}; starting angles ${(alo * 180 / Math.PI).toFixed(1)}° to ${(ahi * 180 / Math.PI).toFixed(1)}°`);
  assert.equal(M.DEFAULTS.jitter, 0.02);
  assert.ok(lo >= 1.74 && hi <= 1.76 && hi - lo > 0.019, 'spins fill 1.75 ± 0.01');
  assert.ok(alo < -3.1 && ahi > 3.1, 'angles fill the turn');
  // the words: the sentences that said only the angle differs are gone, and the spread is stated
  const html = read('index.html');
  const app = read('app.js');
  const readme = read('README.md');
  const model = read('model.js');
  assert.ok(!/Nothing but the starting angle differed between them\.'/.test(app), 'old verdict sentence');
  assert.ok(!/that turns out to be all that separates one ending from another\. So run it many times/.test(html) || /each starting spin is within 0\.01 turns per orbit of the one set/.test(html));
  assert.ok(!/If the starting angle decided the ending in any simple way/.test(html), 'old stripes caption');
  assert.match(html, /each starting spin is within 0\.01 turns per orbit of the one set/);
  // two planets can differ by 0.02, which is over one per cent of 1.75: no percentage is claimed
  // (the Revision note quotes the old phrase as the thing it corrected, so only the text before it is checked)
  const beforeNote = readme.slice(0, readme.indexOf('## Revision note'));
  assert.ok(!/under (one per cent|1 ?%)/i.test(html) && !/under (one per cent|1 ?%)/i.test(beforeNote) && !/under 1 ?%/.test(model));
  assert.match(html, /Two things differ between the planets, not one/);
  assert.match(html, /id="sameSpin"/);
  assert.match(app, /small spread in starting spin/);
  const tagline = readme.split('\n').find((l) => l.startsWith('> '));
  assert.match(tagline, /spin/, 'the tagline names the spread in spin');
  assert.ok(!/All that separates the two endings is which way the planet happened to be pointing\.\s*$/.test(tagline));
  assert.match(readme, /within ±\s?0\.01 turns per orbit/);
  assert.match(model, /WHAT DIFFERS BETWEEN THE PLANETS/);
});

test('at one exact starting spin the caught planets sit in a few bands of starting angle; the spread in spin is what scatters them', () => {
  // the counting itself, on made-up strips (angles in degrees → radians; the strip is a ring)
  const strip = (flags) => flags.map((held, i) => ({ th0: (i + 0.5) * Math.PI / flags.length, kind: held ? 'locked' : 'free' }));
  assert.deepEqual(M.stripGroups(strip([0, 1, 1, 0, 0, 1, 0, 0])), { n: 8, caught: 3, groups: 2, shuffled: 3 * 5 / 7 });
  assert.equal(M.stripGroups(strip([1, 1, 0, 0, 0, 0, 1, 1])).groups, 1, '180° is next to 0°');
  assert.equal(M.stripGroups(strip([0, 0, 0])).groups, 0);
  assert.equal(M.stripGroups(strip([1, 1, 1])).groups, 1);
  // a starting angle of −170° is the same planet as +10°: folded before sorting
  assert.equal(M.stripGroups([{ th0: -170 * Math.PI / 180, kind: 'locked' }, { th0: 12 * Math.PI / 180, kind: 'locked' }, { th0: 90 * Math.PI / 180, kind: 'free' }, { th0: 60 * Math.PI / 180, kind: 'free' }]).groups, 1);

  const n = 400;
  const spread = M.runEnsemble(MERCURY, n, 1901);
  const exact = M.runEnsemble({ ...MERCURY, jitter: 0 }, n, 1901);
  const shifted = M.runEnsemble({ ...MERCURY, jitter: 0, x0: 1.7501 }, n, 1901);
  const gs = M.stripGroups(spread.outcomes);
  const ge = M.stripGroups(exact.outcomes);
  const gh = M.stripGroups(shifted.outcomes);
  let both = 0;
  for (let i = 0; i < n; i++) {
    assert.equal(exact.outcomes[i].th0, shifted.outcomes[i].th0, 'same starting angles in both');
    if (exact.outcomes[i].kind === 'locked' && shifted.outcomes[i].kind === 'locked') both++;
  }
  const say = (g) => `${g.caught} caught in ${g.groups} groups (at random about ${g.shuffled.toFixed(0)})`;
  log(`README: ${n} planets, seed 1901. Spins spread over ±0.01: ${say(gs)}. Every spin exactly 1.75: ${say(ge)}. Exactly 1.7501: ${say(gh)}. Same angle caught at both exact spins: ${both}`);
  assert.ok(gs.groups > 0.8 * gs.shuffled, 'with the spread, the caught planets are as scattered as chance');
  assert.ok(ge.caught >= 12 && ge.groups <= 12 && ge.groups < 0.5 * ge.shuffled, 'at one exact spin they are bunched');
  assert.ok(gh.caught >= 12 && gh.groups <= 12 && gh.groups < 0.5 * gh.shuffled, 'and at another');
  assert.ok(both <= 0.25 * Math.min(ge.caught, gh.caught), 'a change of 0.0001 in the spin moves the bands: few angles are caught at both');
});

// ---------------------------------------------------------------- 2. the round planet under a strong tide

test('a planet at rest on the balance point is no longer called undecided (least egg-shaped planet, strongest tides)', () => {
  for (const P of [
    { e: 0.206, alpha: 1e-5, kappa: 1e-3, law: 0, x0: 0.25 },
    { e: 0.206, alpha: 1e-5, kappa: 5e-4, law: 0, x0: 0.25 },
    { e: 0.4, alpha: 1e-5, kappa: 1e-3, law: 1, x0: 0.25 },
  ]) {
    const ens = M.runEnsemble(P, 8, 2001);
    const base = M.createRun(P, 1).baseOrbits;
    const cap = M.createRun(P, 1).maxOrbits;
    const xeq = M.equilibriumSpin(P.e, P.law);
    const xs = ens.outcomes.map((o) => o.x);
    const orb = ens.outcomes.map((o) => o.orbits);
    log(`README: e=${P.e} α=${P.alpha} κ=${P.kappa} ${P.law ? 'constant-Q' : 'linear'}: ${JSON.stringify(ens.tally)}; end spins ${Math.min(...xs).toFixed(4)}–${Math.max(...xs).toFixed(4)} (balance point ${xeq.toFixed(4)}); followed ${Math.min(...orb)}–${Math.max(...orb)} orbits; first allowance ${base}, hard limit ${cap}`);
    assert.equal(ens.tally.free, 8, 'all at rest, none undecided');
    for (const o of ens.outcomes) {
      assert.equal(o.how, 'settled');
      assert.ok(Math.abs(o.x - xeq) < 0.002, `settled at ${o.x}, balance point ${xeq}`);
      assert.ok(o.orbits > base, 'this needed more than the first allowance: before the fix it was a timeout');
      assert.ok(o.orbits <= cap);
    }
  }
  // the extension is bounded (section I's constant-Q corner is the slowest case in the README;
  // what its last seven planets are doing is the subject of the second-revision tests below)
  const r0 = M.createRun(WILD, 1);
  const w = wildEnsemble();
  const late = w.outcomes.filter((o) => o.orbits > r0.baseOrbits);
  log(`README: section I's constant-Q corner, 400 runs: ${JSON.stringify(w.tally)}; ${late.length} runs outlasted the first allowance of ${r0.baseOrbits} orbits, and were followed for ${Math.min(...late.map((o) => o.orbits))}–${Math.max(...late.map((o) => o.orbits))} (hard limit ${r0.maxOrbits})`);
  for (const o of w.outcomes) assert.ok(o.orbits <= r0.maxOrbits);
  assert.ok(late.length > 0);
  assert.equal(r0.maxOrbits, r0.baseOrbits + 40000);
});

test('the cliff needs a tide the planet\'s shape can hold against: gripRatio says when it cannot, and the runs agree', () => {
  // Mercury at 3:2: the tide asks for 3% of what the star's grip can supply
  const merc = M.gripRatio(1.5, 0.206, 1.2e-4, 1e-5, 0);
  assert.ok(Math.abs(merc - 1e-5 * (M.tideOmega(0.206) * 1.5 - M.tideN(0.206)) / (1.5 * 1.2e-4 * M.hansen(1.5, 0.206))) < 1e-12);
  assert.ok(merc > 0.02 && merc < 0.04);
  // the corner the reviewer found: (B − A)/C = 1e-5, tide 1e-3, constant-Q
  const alpha = 1e-5;
  const ec = M.lockThreshold(alpha, 1);
  let best = Infinity;
  for (const f of [0.8, 0.88, 0.94, 0.98, 1.0, 1.02, 1.06, 1.12, 1.2]) best = Math.min(best, M.gripRatio(1, ec * f, alpha, 1e-3, 1));
  const strong = M.runEnsemble({ e: ec * 0.8, alpha, kappa: 1e-3, law: 1, x0: 1.2 }, 16, 2101);
  const gentle = M.runEnsemble({ e: ec * 0.8, alpha, kappa: 1e-5, law: 1, x0: 1.2 }, 16, 2101);
  log(`README: (B−A)/C = 1e-5, constant-Q, predicted edge e = ${ec.toFixed(4)}. Tide 1e-3: torque needed to hold 1:1 is at least ${best.toFixed(2)} times the grip, and ${strong.tally.p1 || 0} of 16 lock at 0.8× the edge (${JSON.stringify(strong.tally)}). Tide 1e-5: ratio ${M.gripRatio(1, ec * 0.8, alpha, 1e-5, 1).toFixed(3)}, ${gentle.tally.p1 || 0} of 16 lock`);
  assert.ok(best > 1, 'no lock exists at any swept eccentricity');
  assert.equal(strong.tally.p1 || 0, 0);
  assert.equal(strong.tally.undecided || 0, 0, 'and they are reported as at rest, not undecided');
  assert.ok(M.gripRatio(1, ec * 0.8, alpha, 1e-5, 1) < 0.1);
  assert.equal(gentle.tally.p1, 16);
  // a resonance that does not exist cannot hold anything
  assert.equal(M.gripRatio(1.5, 0, 1e-4, 1e-5, 0), Infinity);
});

// ---------------------------------------------------------------- 3. how the odds approach the formula

test('how far short of the slow-tide formula the odds are at the tide strengths the page uses: a calculation with no sampling noise', () => {
  const fine = { dt: 0.2, sections: 2 }; // the settings section V of ensemble.mjs uses
  const lin = averagedShare(0.206, 1.2e-4, 0, 1e-5, 1.75, fine);
  const q1 = averagedShare(0.206, 1.2e-4, 1, 1e-5, 1.75, fine);
  const q2 = averagedShare(0.206, 1.2e-4, 1, 5e-6, 1.75, fine);
  const pts = (r) => (100 * (r.limit - r.share)).toFixed(2);
  log(`README: averaged equation, started at 1.75. Linear, κ = 1e-5: ${pc(lin.share)} against a limit of ${pc(lin.limit)}, ${pts(lin)} points short. Constant-Q, κ = 1e-5: ${pc(q1.share)} against ${pc(q1.limit)}, ${pts(q1)} short; κ = 5e-6: ${pc(q2.share)}, ${pts(q2)} short`);
  // the limits are the ones model.js's formula gives (computed there with other code)
  assert.ok(Math.abs(lin.limit - M.captureProbability(1.5, 0.206, 1.2e-4, 0, 1).P) < 2e-5);
  assert.ok(Math.abs(q1.limit - M.captureProbability(1.5, 0.206, 1.2e-4, 1, 1).P) < 2e-5);
  for (const r of [lin, q1, q2]) assert.equal(r.edges, 2, 'one band of caught planets on the section');
  // linear, the page's opening tide: about half a point under the formula
  assert.ok(lin.limit - lin.share > 0.0042 && lin.limit - lin.share < 0.0055, pts(lin));
  // constant-Q: about two points at the opening tide and about one at half of it. The first
  // version's pooled ensemble at 5e-6, 16.39% [15.68, 17.13], was a low draw: the interval
  // misses this value, and "missed by two points at twice that strength" was mostly noise.
  assert.ok(q1.limit - q1.share > 0.0180 && q1.limit - q1.share < 0.0215, pts(q1));
  assert.ok(q2.limit - q2.share > 0.0095 && q2.limit - q2.share < 0.0120, pts(q2));
  assert.ok(q2.share > 0.1713);
  // and the README says so
  const readme = read('README.md');
  assert.ok(!/is matched by 18\.16% \[17\.48, 18\.86\] at κ = 2\.5 × 10⁻⁶ and missed by two points/.test(readme), 'the old claim, as a claim');
  assert.ok(!/at a quarter of that strength it is on it/.test(readme));
  assert.ok(!/I have not found this number in the literature to check it against/.test(readme));
  assert.match(readme, /1\.96, 1\.07, 0\.57/);
  assert.ok(!/nearly a hundred times weaker/.test(readme), '2.5e-6 over 3.2e-8 is 78, not nearly a hundred');
});

// ---------------------------------------------------------------- 4. what the time step settles

test('at the opening settings, which planets are caught is settled by the time step under the linear law, and is not under the constant-Q law', () => {
  const n = 160;
  const keys = (P, steps) => M.runEnsemble({ ...P, steps }, n, 31).outcomes.map((o) => o.key);
  const compare = (a, b) => {
    let same = 0;
    let both = 0;
    for (let i = 0; i < n; i++) { if (a[i] === b[i]) same++; if (a[i] === 'p1.5' && b[i] === 'p1.5') both++; }
    return { same, both, ca: a.filter((k) => k === 'p1.5').length, cb: b.filter((k) => k === 'p1.5').length };
  };
  const lin = compare(keys(MERCURY, 32), keys(MERCURY, 128));
  const cq = compare(keys({ ...MERCURY, law: 1 }, 64), keys({ ...MERCURY, law: 1 }, 256));
  log(`README: ${n} planets, seed 31. Linear, 32 against 128 steps per orbit: same ending for ${lin.same}; caught ${lin.ca} and ${lin.cb}, at both ${lin.both}. Constant-Q (κ = 1e-5), 64 against 256: same ending for ${cq.same}; caught ${cq.ca} and ${cq.cb}, at both ${cq.both}`);
  assert.ok(lin.same >= n - 2, 'linear: the same planets');
  assert.ok(lin.both >= Math.min(lin.ca, lin.cb) - 1);
  // constant-Q: the shares agree (within three standard errors of their difference) …
  const se = Math.sqrt((cq.ca / n) * (1 - cq.ca / n) / n + (cq.cb / n) * (1 - cq.cb / n) / n);
  assert.ok(Math.abs(cq.ca - cq.cb) / n < 3 * se);
  // … but they are different planets, and the page and README no longer suggest otherwise
  assert.ok(cq.both < 0.5 * Math.min(cq.ca, cq.cb), 'constant-Q: fewer than half of those caught at one step are caught at the other');
  assert.match(read('index.html'), /which starting angle is caught there is not something this page resolves/);
  assert.match(read('README.md'), /not step-converged/);
  assert.match(read('index.html'), /does not depend on how fast the star crosses the sky, only on which way/);
  assert.ok(!/torque has a fixed size and only its direction changes/.test(read('index.html')));
  // the size is not fixed: 12-fold between closest and farthest approach on Mercury's orbit
  const tab = M.makeOrbit(0.206, 64);
  const big = Math.max(...tab.r6);
  const small = Math.min(...tab.r6);
  assert.ok(big / small > 11.5 && big / small < 12.5, `r⁻⁶ varies ${(big / small).toFixed(1)}-fold round the orbit`);
});

// ---------------------------------------------------------------- 4b. third revision: the same question at another linear preset

test('at the "Mercury from a faster spin" preset the linear law does not settle which planets are caught either, and nothing says it does', () => {
  // Found by the second verifier; ensemble section X has 300 planets at each preset. Here: 60.
  const n = 60;
  const P = { e: 0.206, alpha: 1.2e-4, kappa: 2.5e-6, law: 0, x0: 2.25 };
  const run = (steps) => M.runEnsemble({ ...P, steps }, n, 31).outcomes;
  const a = run(32);
  const b = run(128);
  let same = 0;
  let ha = 0;
  let hb = 0;
  let both = 0;
  for (let i = 0; i < n; i++) {
    if (a[i].key === b[i].key) same++;
    const x = a[i].kind === 'locked';
    const y = b[i].kind === 'locked';
    ha += x; hb += y; both += x && y && a[i].key === b[i].key;
  }
  log(`README: faster-spin preset, ${n} planets, seed 31, 32 against 128 steps per orbit: same ending for ${same}; held by a resonance ${ha} and ${hb}, the same planet at the same resonance ${both}`);
  assert.ok(same <= n - 3, `${same} of ${n} endings the same: not converged planet by planet`);
  assert.ok(ha >= 1 && hb >= 1 && both <= 0.5 * Math.min(ha, hb), 'most planets held at one step are not held at the other');
  const readme = read('README.md');
  const html = read('index.html');
  // the claim is limited to where it was tested, in the README, the page and the model's comment
  assert.ok(!/The time step settles which planets are caught under the linear law and does not under constant-Q/.test(readme));
  assert.match(readme, /At the settings the page opens with, the time step settles which planets are caught under the linear law/);
  assert.match(readme, /At two of the other presets the time step does not settle which planets are caught under the linear law either/);
  assert.match(readme, /243 and 262 of 300 endings the same/);
  assert.match(readme, /the length of the approach does not account for it/);
  assert.ok(!/which fits that account/.test(readme), 'the longest run is not the approach');
  assert.ok(!/What the time step settles differs between the two tide laws/.test(html));
  assert.match(html, /under the linear law at the &ldquo;Mercury from a faster spin&rdquo; and &ldquo;Mercury from a slow spin&rdquo; settings/);
  assert.match(read('model.js'), /Linear at the faster-spin and slow-spin presets:\s*\n?\s*\*?\s*the share only/);
  // section X of the saved ensemble output carries the figures the README quotes
  const out = read('ensemble-output.txt');
  assert.match(out, /preset "Mercury from a faster spin" \(kappa=2\.5e-6, from 2\.25\): 32 against 128 steps per orbit: same ending for 243 of 300; held by a resonance 27 and 34, the same planet held at the same resonance in both 2;/);
  assert.match(out, /preset "Mercury from a slow spin" \(kappa=1e-5, from 0\.25\): 32 against 128 steps per orbit: same ending for 262 of 300; held by a resonance 19 and 23, the same planet held at the same resonance in both 2;/);
  // the length of the approach (the orbit at which held planets were confirmed held) does not separate the presets that fail from those that converge
  assert.match(out, /Mercury from a faster spin[^\n]*median 63221;/);
  assert.match(out, /Mercury from a slow spin[^\n]*median 15762;/);
  assert.match(out, /preset "more stretched orbit" \(e=0\.28\): 48 against 192 steps per orbit: same ending for 300 of 300;/);
  assert.match(out, /preset "nearly round orbit" \(e=0\.02\): 32 against 128 steps per orbit: same ending for 299 of 300;/);
});

// ---------------------------------------------------------------- 5. second revision: a spin that swings about a steady average

test('the last-resort test, on made-up histories: equal long averages pass, unequal ones stay undecided, and the words for undecided claim nothing', () => {
  // A monitor is fed a spin that swings ±0.01 about a mean with a period of 128 orbits (so every
  // block of 2,048 orbits holds whole swings). The test for a spin at rest compares 64-orbit
  // averages here and can never pass. `step` is added to the mean over the last whole block.
  const P = { e: 0.206, alpha: 3e-3, kappa: 2e-4, law: 0, x0: 1.75 };
  const { block, blocks, tol } = M.STEADY;
  assert.deepEqual([block, blocks, tol], [2048, 4, 0.0005]);
  const feed = (mean, step, from, drift) => {
    const run = M.createMonitor(P, 5, { patient: true });
    let T = run.th0 / M.TWO_PI;
    let whole = 0;
    for (let n = 1; !run.done; n++) {
      T += mean + 0.01 * M.dsin(M.TWO_PI * n / 128) + (n > from ? step : 0) + (drift || 0) * n;
      const k = Math.round(T) - whole;
      whole += k;
      run.afterOrbit(M.TWO_PI * (T - whole), mean, k);
    }
    return run.outcome;
  };
  const flat = feed(1.2555, 0, Infinity);
  const r0 = M.createMonitor(P, 5);
  log(`README: made-up spin 1.2555 ± 0.01 (period 128 orbits): ${flat.kind}, ${flat.how}, x = ${flat.x.toFixed(5)}, after ${flat.orbits} orbits (first allowance ${r0.baseOrbits})`);
  assert.equal(flat.kind, 'free');
  assert.equal(flat.how, 'steady');
  assert.ok(Math.abs(flat.x - 1.2555) < 1e-6, 'reported at the mean over the four blocks');
  assert.ok(flat.orbits > r0.baseOrbits, 'only at the moment the run would have given up');
  // the last whole block ends at the last multiple of 2,048 orbits before the run gave up
  const lastBlockStart = Math.floor(flat.orbits / block) * block - block;
  const under = feed(1.2555, 0.8 * tol, lastBlockStart);
  const over = feed(1.2555, 1.2 * tol, lastBlockStart);
  const drifting = feed(1.30, 0, Infinity, 4e-7); // the mean creeps up by 0.0008 per block of 2,048 orbits
  log(`README: the same with the last block's mean 0.0004 higher: ${under.kind}/${under.how}; 0.0006 higher: ${over.kind}/${over.how}; with the mean creeping up 0.0008 a block: ${drifting.kind}/${drifting.how}`);
  assert.equal(under.how, 'steady');
  assert.equal(over.kind, 'undecided');
  assert.equal(over.how, 'timeout');
  assert.equal(over.orbits, flat.orbits, 'and it gives up at the same orbit either way');
  assert.equal(drifting.kind, 'undecided');
  // The guard. A planet whose long axis has kept within half a turn of a half-integer
  // resonance's direction through all four blocks may be locked there without the run having
  // confirmed it yet, so it is left undecided however steady its average. This needs a resonance
  // too weak to confirm a lock within the run (2:1 on a nearly round orbit); the same history a
  // hair off the resonance, where that angle goes round, is steady.
  const Pw = { e: 0.002, alpha: 1e-5, kappa: 1e-3, law: 0, x0: 2.25 };
  const feedNear = (mean) => {
    const run = M.createMonitor(Pw, 5, { patient: true });
    let T = run.th0 / M.TWO_PI;
    let whole = 0;
    for (let n = 1; !run.done; n++) {
      T += mean + 1e-4 * M.dsin(M.TWO_PI * n / 128);
      const k = Math.round(T) - whole;
      whole += k;
      run.afterOrbit(M.TWO_PI * (T - whole), mean, k);
    }
    return run.outcome;
  };
  const onIt = feedNear(2);
  const offIt = feedNear(2.0005);
  log(`README: a made-up spin of exactly 2 where 2:1 is too weak to confirm a lock in time (libration frequency ${M.libFreq(2, Pw.e, Pw.alpha).toExponential(1)}): ${onIt.kind}/${onIt.how}; at 2.0005: ${offIt.kind}/${offIt.how}, x = ${offIt.x.toFixed(5)}`);
  assert.equal(onIt.kind, 'undecided', 'bounded beside a half-integer for all four blocks: could be a lock, so not called steady');
  assert.equal(offIt.how, 'steady');
  assert.ok(Math.abs(offIt.x - 2.0005) < 1e-6);
  // the words: nothing on the page or in the README says what an undecided planet was doing
  const app = read('app.js');
  const readme = read('README.md');
  for (const gone of [/still wandering between resonances/, /neither held by a resonance nor turning at a steady rate/, /had neither locked nor come to a steady spin/, /neither held nor steady/]) {
    assert.ok(!gone.test(app), 'app.js still says: ' + gone);
  }
  assert.match(app, /could not tell how these planets ended/);
  assert.match(app, /says nothing more about what the planets were doing/);
  assert.ok(!/leave a few per cent undecided/.test(readme), 'the old claim, as a claim');
  assert.ok(!/fair word/.test(readme));
  assert.ok(!/still neither held nor steady/.test(readme));
});

test('Mercury preset, most egg-shaped, tide 2 × 10⁻⁴: planets slipping steadily past 5:4 are counted as not locked, not as undecided', () => {
  // the setting the verifier found, with the page's own arithmetic for the tide slider and its seed
  const P = { e: 0.206, alpha: 3e-3, kappa: M.pow10(-3.7), law: 0, x0: 1.75 };
  const n = 96;
  const ens = M.runEnsemble(P, n, 1);
  const base = M.createRun(P, 1).baseOrbits;
  const steady = ens.outcomes.map((o, i) => ({ o, i })).filter((r) => r.o.how === 'steady');
  const xs = steady.map((r) => r.o.x);
  log(`README: ${n} planets, seed 1: ${JSON.stringify(ens.tally)}; ${steady.length} counted as free by the last-resort test, at ${Math.min(...xs).toFixed(5)}–${Math.max(...xs).toFixed(5)}, after ${steady[0].o.orbits} orbits (first allowance ${base})`);
  assert.equal(ens.tally.undecided || 0, 0, 'none undecided');
  assert.ok(steady.length > n / 2, 'before the last-resort test most of this run was reported undecided');
  for (const { o } of steady) {
    assert.equal(o.kind, 'free');
    assert.ok(Math.abs(o.x - 1.2555) < 0.0003, `steady at ${o.x}`);
    assert.ok(o.orbits > base);
  }
  // every other planet ended sooner, by the tests that were there before: the last resort is only reached at the end
  for (const o of ens.outcomes) if (o.how !== 'steady') assert.ok(o.orbits < steady[0].o.orbits);
  // What six of them do, with the stepper alone and for longer than their runs lasted: the spin
  // over single orbits swings by 0.02, and its mean over every 2,048 orbits does not move.
  let mlo = Infinity; let mhi = -Infinity; let wlo = Infinity; let whi = -Infinity;
  for (const { i } of steady.slice(0, 6)) {
    let mark = 0; let prev = 0;
    follow(P, M.mixSeed(1, i), 40960, (k, T) => {
      if (k >= 20000 && k < 21000) { wlo = Math.min(wlo, T - prev); whi = Math.max(whi, T - prev); }
      prev = T;
      if (k % 2048 === 0) { if (k > 12288) { const m = (T - mark) / 2048; mlo = Math.min(mlo, m); mhi = Math.max(mhi, m); } mark = T; }
    });
  }
  log(`README: six of them to orbit 40,960: 2,048-orbit mean spins ${mlo.toFixed(5)}–${mhi.toFixed(5)}; single-orbit spins ${wlo.toFixed(4)}–${whi.toFixed(4)}`);
  assert.ok(mlo > 1.2553 && mhi < 1.2557 && mhi - mlo < 0.0002, 'the long averages do not move');
  assert.ok(whi - wlo > 0.015, 'while the spin itself swings, which is why the test for a spin at rest never passed');
  assert.ok(mlo > 1.2501, 'above 5:4: a slip, not a planet resting on it');
});

test("section I's seven are not wandering: each stays on 13:4 from orbit 2,000 to the end of its run, and is now counted as not locked at that average", () => {
  const w = wildEnsemble();
  const steady = w.outcomes.map((o, i) => ({ o, i })).filter((r) => r.o.how === 'steady');
  assert.equal(w.tally.undecided || 0, 0);
  assert.equal(steady.length, 7, 'the seven planets the first revision left undecided');
  const settledThere = w.outcomes.filter((o) => o.how === 'settled' && Math.abs(o.x - 3.25) < 0.002).length;
  assert.equal(settledThere, 6, 'six more passed the settled test at the same spin');
  assert.deepEqual(w.tally, { 'p2.5': 226, free: 174 });
  const last = steady[0].o.orbits;
  let worst = 0; let early = Infinity; let lateMin = Infinity; let mlo = Infinity; let mhi = -Infinity;
  for (const { o, i } of steady) {
    assert.ok(Math.abs(o.x - 3.25) < 0.0002, `average spin ${o.x}`);
    assert.equal(o.orbits, last);
    const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
    let mark = 0;
    follow(WILD, M.mixSeed(902, i), last, (n, T) => {
      const g = T - 3.25 * n; // θ − 3.25 M at closest approach, in turns
      const put = (k) => { lo[k] = Math.min(lo[k], g); hi[k] = Math.max(hi[k], g); };
      if (n >= 2000) put(0);
      if (n >= 2000 && n < 12000) put(1);
      if (n >= last - 10000) put(2);
      if (n % 2048 === 0) { if (n > 2048) { const m = (T - mark) / 2048; mlo = Math.min(mlo, m); mhi = Math.max(mhi, m); } mark = T; }
    });
    worst = Math.max(worst, hi[0] - lo[0]);
    early = Math.min(early, hi[1] - lo[1]);
    lateMin = Math.min(lateMin, (hi[2] - lo[2]) / (hi[1] - lo[1]));
  }
  log(`README: the seven, with the stepper alone, orbits 2,000 to ${last}: θ − 3.25 M stays within ${worst.toFixed(3)} of a turn at worst; every 2,048-orbit mean spin is ${mlo.toFixed(5)}–${mhi.toFixed(5)}; rocking over the last 10,000 orbits against orbits 2,000–12,000: at least ${lateMin.toFixed(2)} times as wide`);
  assert.ok(worst < 0.1, 'the angle to 13:4 never gets away: held, not wandering');
  assert.ok(mlo > 3.2499 && mhi < 3.2501);
  assert.ok(lateMin > 0.8, 'and the rocking has not died away, which is why the test for a spin at rest never passed');
  // the star's fastest angular speed on this orbit is below these planets' spin, so this tide law's torque there does not depend on spin
  assert.ok(Math.sqrt(1 - 0.4 * 0.4) / (0.6 * 0.6) < 3.2);
  const readme = read('README.md');
  assert.match(readme, /held on 13:4/);
  assert.ok(!/undecided 1\.8% \[0\.9, 3\.6\] \(formula/.test(readme), 'section I no longer reports them as undecided');
});
