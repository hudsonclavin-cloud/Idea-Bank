// The ensembles behind every statistic quoted in the README (too long for the test suite).
// From the repo root:
//   node ideas/76-day-lottery/ensemble.mjs            # every section, about two and a half hours on one core
//   node ideas/76-day-lottery/ensemble.mjs A C        # only the named sections
// Each line gives the settings, the number of runs and their seed, the share of runs with each
// ending and its Wilson 95 % interval, and what the slow-tide formula expects. Same seed, same
// output, on any machine.
import { createRequire } from 'node:module';
import { averagedShare } from './averaged.mjs';

const M = createRequire(import.meta.url)('./model.js');
const want = process.argv.slice(2);
const on = (name) => !want.length || want.includes(name);
const MERCURY = { e: 0.206, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 1.75 };
const pc = (v) => (100 * v).toFixed(2) + '%';

function report(label, params, runs, seed, opts) {
  const t0 = Date.now();
  const ens = M.runEnsemble(params, runs, seed, opts);
  const pr = M.predict(ens.params);
  const rows = ens.table().map((r) => `${r.key === 'free' || r.key === 'undecided' ? r.key : M.resonanceName(r.p)} ${r.count} = ${pc(r.share)} [${pc(r.lo)}, ${pc(r.hi)}]`);
  const theory = pr.rows.map((r) => `${r.key === 'free' ? 'free' : M.resonanceName(r.p)} ${pc(r.prob)}`);
  const free = ens.outcomes.filter((o) => o.kind === 'free').map((o) => o.x);
  const span = free.length ? ` | free ends ${Math.min(...free).toFixed(4)}–${Math.max(...free).toFixed(4)}, balance point ${pr.xeq.toFixed(4)}` : '';
  // planets counted as free only by the last-resort test (a steady average spin; README, "One run, and how it ends")
  const avg = ens.outcomes.filter((o) => o.how === 'steady').map((o) => o.x);
  const last = avg.length ? ` | ${avg.length} of the free passed only the last-resort test for a steady average spin, at ${Math.min(...avg).toFixed(4)}–${Math.max(...avg).toFixed(4)}` : '';
  console.log(`${label}: n=${runs} seed=${seed} steps/orbit=${ens.params.steps} eta=${pr.eta.toFixed(3)} | ${rows.join(' | ')} | formula: ${theory.join(', ')}${span}${last} | ${(ens.steps / runs / 1e6).toFixed(2)}M steps/run, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return ens;
}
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

if (on('A')) {
  console.log('\nA. Mercury, linear tide, from 1.75 turns per orbit: capture at 3:2 against tide strength');
  for (const [kappa, seed] of [[4e-5, 101], [2e-5, 102], [1e-5, 103], [5e-6, 104], [2.5e-6, 105]]) report(`  kappa=${kappa}`, { ...MERCURY, kappa }, 4000, seed);
}
if (on('B')) {
  console.log('\nB. Mercury, linear tide, from 2.25: 2:1 then 3:2, against tide strength');
  for (const [kappa, seed] of [[1e-5, 201], [5e-6, 202], [2.5e-6, 203]]) report(`  kappa=${kappa}`, { ...MERCURY, x0: 2.25, kappa }, 6000, seed);
}
if (on('C')) {
  console.log('\nC. Mercury, constant-Q tide, from 1.75');
  for (const [kappa, seed] of [[1e-5, 301], [5e-6, 302], [2.5e-6, 303]]) report(`  kappa=${kappa}`, { ...MERCURY, law: 1, kappa }, 4000, seed);
}
if (on('D')) {
  console.log('\nD. Time step: the default case at 32, 64 and 128 steps per orbit; constant-Q at 64 and 128');
  for (const [steps, seed] of [[32, 401], [64, 402], [128, 403]]) report(`  linear, steps=${steps}`, { ...MERCURY, steps }, 3000, seed);
  for (const [steps, seed] of [[64, 404], [128, 405]]) report(`  constant-Q, kappa=5e-6, steps=${steps}`, { ...MERCURY, law: 1, kappa: 5e-6, steps }, 3000, seed);
}
if (on('E')) {
  console.log('\nE. The 1:1 edge: 40 planets from 1.2 turns per orbit at each eccentricity, as a multiple of the predicted edge');
  for (const [alpha, kappa, law] of [[3e-5, 1e-5, 0], [1.2e-4, 1e-5, 0], [1e-3, 1e-5, 0], [3e-3, 1e-5, 0], [1.2e-4, 1e-4, 0], [1.2e-4, 3e-6, 0], [1.2e-4, 1e-5, 1]]) {
    const ec = M.lockThreshold(alpha, law);
    const cells = [];
    const stalls = [];
    for (const f of [0.9, 0.96, 0.98, 0.99, 1.01, 1.02, 1.04, 1.1]) {
      const ens = M.runEnsemble({ e: ec * f, alpha, kappa, law, x0: 1.2 }, 40, 500 + Math.round(f * 100));
      cells.push(`${f}: ${ens.tally.p1 || 0}${ens.tally.undecided ? ' (+' + ens.tally.undecided + ' undecided)' : ''}`);
      const free = ens.outcomes.filter((o) => o.kind === 'free').map((o) => o.x);
      if (f > 1 && free.length) stalls.push(`${f}: ${Math.min(...free).toFixed(4)}–${Math.max(...free).toFixed(4)}`);
    }
    console.log(`  alpha=${alpha} kappa=${kappa} ${law ? 'constant-Q' : 'linear'}: predicted edge e=${ec.toFixed(5)} | locked of 40 at ${cells.join(', ')} | above the edge the free ones settle at ${stalls.join(', ')}`);
  }
}
if (on('F')) {
  console.log('\nF. The headline against the planet\'s shape and the orbit\'s eccentricity (linear tide, from 1.75)');
  report('  (B-A)/C = 9.35e-5, the whole planet from MESSENGER gravity', { ...MERCURY, alpha: 9.35e-5 }, 4000, 601);
  report('  (B-A)/C = 2.18e-4, the mantle alone (Margot et al. 2012)', { ...MERCURY, alpha: 2.18e-4 }, 4000, 602);
  for (const [e, seed] of [[0.1, 611], [0.15, 612], [0.25, 613], [0.28, 614], [0.3, 615]]) report(`  e=${e}`, { ...MERCURY, e }, 2000, seed);
}
if (on('G')) {
  console.log('\nG. Mercury spun up from 0.25 (linear tide)');
  const ens = report('  kappa=1e-5', { ...MERCURY, x0: 0.25 }, 4000, 701);
  const free = ens.outcomes.filter((o) => o.kind === 'free');
  const at54 = free.filter((o) => Math.abs(o.x - 1.25) < 0.002).length;
  const atBalance = free.filter((o) => Math.abs(o.x - M.equilibriumSpin(0.206, 0)) < 0.003).length;
  const ci = M.wilson(at54, 4000);
  console.log(`  of the ${free.length} free: ${atBalance} within 0.003 of the balance point, ${at54} resting within 0.002 of 1.25 (5:4) = ${pc(at54 / 4000)} [${pc(ci[0])}, ${pc(ci[1])}] of all runs, ${free.length - at54 - atBalance} elsewhere`);
}
if (on('H')) {
  console.log('\nH. Does stopping early change any ending? Same planets, with and without the shortcut');
  for (const [name, params] of [['linear', MERCURY], ['constant-Q', { ...MERCURY, law: 1 }], ['from 0.25', { ...MERCURY, x0: 0.25 }], ['e=0.28', { ...MERCURY, e: 0.28 }]]) {
    const a = M.runEnsemble(params, 300, 801);
    const b = M.runEnsemble(params, 300, 801, { patient: true });
    let same = 0;
    let worst = 0;
    for (let i = 0; i < 300; i++) {
      if (a.outcomes[i].key === b.outcomes[i].key) same++;
      if (a.outcomes[i].kind === 'free' && b.outcomes[i].kind === 'free') worst = Math.max(worst, Math.abs(a.outcomes[i].x - b.outcomes[i].x));
    }
    console.log(`  ${name}: same ending in ${same} of 300; largest gap between the extrapolated and the settled spin ${worst.toFixed(4)}; steps per run ${(a.steps / 300 / 1e6).toFixed(2)}M against ${(b.steps / 300 / 1e6).toFixed(2)}M`);
  }
}
if (on('I')) {
  console.log('\nI. The corner of the sliders: most egg-shaped, most stretched, fastest start');
  report('  linear', { e: 0.4, alpha: 3e-3, kappa: 1e-5, law: 0, x0: 3.25 }, 400, 901);
  report('  constant-Q', { e: 0.4, alpha: 3e-3, kappa: 1e-5, law: 1, x0: 3.25 }, 400, 902);
}
if (on('J')) {
  console.log('\nJ. The headline with a tighter interval: the default case, 16,000 runs at each of two tide strengths');
  report('  kappa=1e-5', MERCURY, 16000, 1001);
  report('  kappa=5e-6', { ...MERCURY, kappa: 5e-6 }, 16000, 1002);
}
if (on('K')) {
  console.log('\nK. A Moon-like body (e = 0.0549, (B-A)/C = 2.2773e-4) braked from 1.2 turns per orbit');
  console.log(`  predicted 1:1 edge for this shape: e = ${M.lockThreshold(2.2773e-4, 0).toFixed(4)} (linear), ${M.lockThreshold(2.2773e-4, 1).toFixed(4)} (constant-Q)`);
  report('  linear', { e: 0.0549, alpha: 2.2773e-4, kappa: 1e-5, law: 0, x0: 1.2 }, 200, 1101);
  report('  constant-Q', { e: 0.0549, alpha: 2.2773e-4, kappa: 1e-5, law: 1, x0: 1.2 }, 200, 1102);
  report('  linear, e = 0.045', { e: 0.045, alpha: 2.2773e-4, kappa: 1e-5, law: 0, x0: 1.2 }, 200, 1103);
}
if (on('L')) {
  console.log('\nL. Constant-Q at the weakest tide of section C again, with two more seeds');
  report('  kappa=2.5e-6', { ...MERCURY, law: 1, kappa: 2.5e-6 }, 4000, 1201);
  report('  kappa=2.5e-6', { ...MERCURY, law: 1, kappa: 2.5e-6 }, 4000, 1202);
}
if (on('M')) {
  console.log('\nM. Section J continued at half the tide strength of its second row: 16,000 runs');
  report('  kappa=2.5e-6', { ...MERCURY, kappa: 2.5e-6 }, 16000, 1301);
}
if (on('N')) {
  console.log('\nN. Constant-Q from 2.25: is anything caught at 2:1?');
  report('  kappa=1e-5', { ...MERCURY, law: 1, x0: 2.25 }, 2000, 1401);
}

// ---- Sections added after the independent review (see the README's revision note) ----
if (on('O')) {
  console.log('\nO. Constant-Q again at the two stronger tides of section C, with new seeds and more runs: was 16.3% at 5e-6 a low draw?');
  report('  kappa=1e-5', { ...MERCURY, law: 1, kappa: 1e-5 }, 12000, 1501);
  report('  kappa=5e-6', { ...MERCURY, law: 1, kappa: 5e-6 }, 16000, 1502);
}
if (on('P')) {
  console.log('\nP. Linear tide at half the weakest strength of sections A and M: 16,000 runs');
  report('  kappa=1.25e-6', { ...MERCURY, kappa: 1.25e-6 }, 16000, 1601);
}
if (on('T')) {
  console.log('\nT. Constant-Q at half the weakest strength of sections C and L: 8,000 runs');
  report('  kappa=1.25e-6', { ...MERCURY, law: 1, kappa: 1.25e-6 }, 8000, 1701);
}
if (on('Q')) {
  console.log('\nQ. What the spread in starting spin does: 1,600 planets sorted by starting angle, for each of two seeds (within a seed every row has the same starting angles)');
  for (const seed of [1901, 1902]) {
    const rows = [];
    for (const [label, extra] of [['spins spread over 1.75 ± 0.01 (the default)', {}], ['every spin exactly 1.75', { jitter: 0 }], ['every spin exactly 1.7501', { jitter: 0, x0: 1.7501 }], ['every spin exactly 1.76', { jitter: 0, x0: 1.76 }]]) {
      const ens = M.runEnsemble({ ...MERCURY, ...extra }, 1600, seed);
      const g = M.stripGroups(ens.outcomes);
      const ci = M.wilson(g.caught, g.n);
      rows.push(ens);
      console.log(`  seed ${seed}, ${label}: ${g.caught} caught = ${pc(g.caught / g.n)} [${pc(ci[0])}, ${pc(ci[1])}] in ${g.groups} unbroken groups along the strip; dealt out at random they would make about ${g.shuffled.toFixed(0)}`);
    }
    const both = (x, y) => x.outcomes.filter((o, i) => o.kind === 'locked' && y.outcomes[i].kind === 'locked').length;
    console.log(`  seed ${seed}: the same starting angle caught at 1.75 and at 1.7501: ${both(rows[1], rows[2])} planets; at 1.75 and at 1.76: ${both(rows[1], rows[3])}; with the spread and at exactly 1.75: ${both(rows[0], rows[1])}`);
  }
  // the page's other presets, as its tick box would run them: 400 planets held by any resonance
  for (const [label, P] of [['Mercury, other tide law (constant-Q, kappa=2.5e-6)', { ...MERCURY, law: 1, kappa: 2.5e-6 }], ['Mercury from a faster spin (2.25, kappa=2.5e-6)', { ...MERCURY, x0: 2.25, kappa: 2.5e-6 }],
    ['Mercury from a slow spin (0.25)', { ...MERCURY, x0: 0.25 }], ['more stretched orbit (e=0.28)', { ...MERCURY, e: 0.28 }]]) {
    const say = (jitter) => { const g = M.stripGroups(M.runEnsemble({ ...P, jitter }, 400, 1903).outcomes); return `${g.caught} held in ${g.groups} groups (at random about ${g.shuffled.toFixed(0)})`; };
    console.log(`  other presets, 400 planets, seed 1903, ${label}: every spin exactly the same, ${say(0)}; spins spread, ${say(0.02)}`);
  }
}
if (on('R')) {
  console.log('\nR. Is it the same planets at a finer time step? 300 planets (seed 1801) at the default step, 4 times and 16 times finer');
  for (const [label, P, stepsList] of [['linear, kappa=1e-5', MERCURY, [32, 128, 512]], ['constant-Q, kappa=5e-6', { ...MERCURY, law: 1, kappa: 5e-6 }, [64, 256, 1024]]]) {
    const sets = stepsList.map((steps) => M.runEnsemble({ ...P, steps }, 300, 1801).outcomes.map((o) => o.key));
    const caught = sets.map((k) => k.filter((x) => x === 'p1.5').length);
    const pairs = [];
    for (let a = 0; a < sets.length; a++) for (let b = a + 1; b < sets.length; b++) {
      let same = 0;
      let both = 0;
      for (let i = 0; i < 300; i++) { if (sets[a][i] === sets[b][i]) same++; if (sets[a][i] === 'p1.5' && sets[b][i] === 'p1.5') both++; }
      pairs.push(`${stepsList[a]} against ${stepsList[b]} steps: same ending for ${same} of 300, caught at both ${both}`);
    }
    console.log(`  ${label}: caught at 3:2 ${caught.map((c, i) => `${c} at ${stepsList[i]} steps per orbit`).join(', ')} | ${pairs.join(' | ')}`);
  }
}
if (on('S')) {
  console.log('\nS. The least egg-shaped planet under the strongest tides (12 runs each), and the cliff sweep there as the page runs it');
  for (const P of [{ e: 0.206, alpha: 1e-5, kappa: 1e-3, law: 0, x0: 0.25 }, { e: 0.206, alpha: 1e-5, kappa: 5e-4, law: 0, x0: 0.25 }, { e: 0.4, alpha: 1e-5, kappa: 1e-3, law: 1, x0: 0.25 }, { e: 0.4, alpha: 1e-5, kappa: 1e-3, law: 1, x0: 3.25 }]) {
    const ens = M.runEnsemble(P, 12, 2001);
    const xs = ens.outcomes.map((o) => o.x);
    const orb = ens.outcomes.map((o) => o.orbits);
    console.log(`  e=${P.e} alpha=${P.alpha} kappa=${P.kappa} ${P.law ? 'constant-Q' : 'linear'} from ${P.x0}: ${Object.entries(ens.tally).map(([k, v]) => k + ' ' + v).join(', ')}; end spins ${Math.min(...xs).toFixed(4)}–${Math.max(...xs).toFixed(4)}, balance point ${M.equilibriumSpin(P.e, P.law).toFixed(4)}; followed for ${Math.min(...orb)}–${Math.max(...orb)} orbits (first allowance ${M.createRun(P, 1).baseOrbits})`);
  }
  for (const law of [0, 1]) {
    const alpha = 1e-5;
    const kappa = 1e-3;
    const ec = M.lockThreshold(alpha, law);
    const F = [0.8, 0.88, 0.94, 0.98, 1.0, 1.02, 1.06, 1.12, 1.2];
    let below = 0;
    let above = 0;
    let und = 0;
    let grip = Infinity;
    F.forEach((f, i) => {
      const ens = M.runEnsemble({ e: ec * f, alpha, kappa, law, x0: 1.2 }, 40, 2101 + i);
      und += ens.tally.undecided || 0;
      if (f < 1) { below += ens.tally.p1 || 0; grip = Math.min(grip, M.gripRatio(1, ec * f, alpha, kappa, law)); }
      if (f > 1) above += ens.tally.p1 || 0;
    });
    console.log(`  sweep, alpha=${alpha} kappa=${kappa} ${law ? 'constant-Q' : 'linear'}: predicted edge e=${ec.toFixed(4)}; locked 1:1 below it ${below} of 160, above it ${above} of 160, undecided ${und} of 360; torque needed to hold 1:1 over the most the star's grip can supply, at best below the edge: ${grip.toFixed(2)}`);
  }
}

if (on('U')) {
  console.log('\nU. A second integrator that shares no code with model.js, at one exact starting spin (Mercury, linear tide, kappa=1e-5): 1,800 evenly spaced starting angles');
  // Written from the equation alone: kick–drift–kick (model.js is drift–kick–drift), the orbit
  // sampled at step edges (model.js: midpoints), Math.sin/cos/atan2, Kepler by Newton to machine
  // precision, 64 steps per orbit (model.js: 32). The tide is an explicit half kick before the
  // drift and an implicit one after it. A planet is "caught" if its mean spin over the last 256
  // of 12,000 orbits is within 0.01 of 1.5; by then the others have coasted on to 1.42.
  const e = 0.206;
  const alpha = 1.2e-4;
  const kappa = 1e-5;
  const N = 64;
  const h = 2 * Math.PI / N;
  const g3 = new Float64Array(N);
  const f2 = new Float64Array(N);
  const r6 = new Float64Array(N);
  const fd = new Float64Array(N);
  for (let j = 0; j < N; j++) {
    const Mn = j * h;
    let E = Mn;
    for (let it = 0; it < 60; it++) E -= (E - e * Math.sin(E) - Mn) / (1 - e * Math.cos(E));
    const r = 1 - e * Math.cos(E);
    let f = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
    if (f < 0) f += 2 * Math.PI;
    g3[j] = 1.5 * alpha / r ** 3;
    f2[j] = 2 * f;
    r6[j] = 1 / r ** 6;
    fd[j] = Math.sqrt(1 - e * e) / (r * r);
  }
  const K = 1800;
  const orbits = 12000;
  for (const w0 of [1.75, 1.7501, 1.76]) {
    const t0 = Date.now();
    const caught = new Uint8Array(K);
    for (let i = 0; i < K; i++) {
      let th = Math.PI * (i + 0.5) / K;
      let w = w0;
      let mark = 0;
      for (let n = 0; n < orbits; n++) {
        if (n === orbits - 256) mark = th;
        for (let j = 0; j < N; j++) {
          const jn = j + 1 === N ? 0 : j + 1;
          w += 0.5 * h * (-g3[j] * Math.sin(2 * th - f2[j]) - kappa * r6[j] * (w - fd[j]));
          th += h * w;
          const c = 0.5 * h * kappa * r6[jn];
          w = (w - 0.5 * h * g3[jn] * Math.sin(2 * th - f2[jn]) + c * fd[jn]) / (1 + c);
        }
      }
      caught[i] = Math.abs((th - mark) / (2 * Math.PI * 256) - 1.5) < 0.01 ? 1 : 0;
    }
    const bands = [];
    const off = caught.indexOf(0);
    let cur = null;
    for (let k = 0; k < K; k++) {
      const i = (off + k) % K;
      const deg = 180 * (i + 0.5) / K;
      if (caught[i]) { if (!cur) cur = [deg, deg]; cur[1] = deg; } else if (cur) { bands.push(cur); cur = null; }
    }
    if (cur) bands.push(cur);
    const k = caught.reduce((a, b) => a + b, 0);
    console.log(`  every spin exactly ${w0}: ${k} of ${K} caught = ${pc(k / K)} in ${bands.length} bands of starting angle (degrees, to the nearest 0.1): ${bands.map((b) => (b[0] - 0.05).toFixed(1) + '–' + (b[1] + 0.05).toFixed(1)).join(', ')} | ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
}

if (on('V')) {
  console.log('\nV. No sampling noise: the share caught at 3:2 from the orbit-averaged equation (averaged.mjs, which shares nothing with model.js), against tide strength');
  const row = (law, w0, kappas) => kappas.map((k) => {
    // a finer step and two starting lines: at the weakest tides the defaults are 0.01 out
    const r = averagedShare(0.206, 1.2e-4, law, k, w0, { dt: 0.2, sections: 2 });
    return `kappa=${k}: ${(100 * r.share).toFixed(3)}% (${(100 * (r.limit - r.share)).toFixed(3)} short${r.edges === 2 ? '' : ', NOT one band'})`;
  }).join(' | ');
  const lim = (law) => (100 * averagedShare(0.206, 1.2e-4, law, 1e-5, 1.75).limit).toFixed(3);
  console.log(`  linear, planets started at 1.75; slow-tide limit ${lim(0)}%: ${row(0, 1.75, [4e-5, 2e-5, 1e-5, 5e-6, 2.5e-6, 1.25e-6, 6.25e-7])}`);
  console.log(`  constant-Q, planets started at 1.75; slow-tide limit ${lim(1)}%: ${row(1, 1.75, [1e-5, 5e-6, 2.5e-6, 1.25e-6, 6.25e-7])}`);
  console.log(`  constant-Q, planets started at 1.54, below the corner in that torque at 1.552: ${row(1, 1.54, [1e-5, 5e-6, 2.5e-6, 1.25e-6, 6.25e-7])}`);
}

// ---- Added in the second revision (see the README's revision note) ----
if (on('W')) {
  console.log('\nW. Planets whose spin swings about a steady average, which the test for a spin at rest cannot pass: what they do, and what the last-resort test makes of them');
  const B = M.STEADY.block;
  // 1. The setting the verifier found: the Mercury preset, shape slider at its right-hand end, tide slider at 2e-4.
  const pocket = { e: 0.206, alpha: 3e-3, kappa: M.pow10(-3.7), law: 0, x0: 1.75 };
  {
    const ens = report('  Mercury preset, most egg-shaped, tide 2.0e-4 (seed 1, as the page runs it)', pocket, 400, 1);
    const idx = ens.outcomes.map((o, i) => (o.how === 'steady' ? i : -1)).filter((i) => i >= 0);
    const settled = ens.outcomes.filter((o) => o.how === 'settled');
    let mlo = Infinity; let mhi = -Infinity; let wlo = Infinity; let whi = -Infinity;
    for (const i of idx) {
      let mark = 0; let prev = 0;
      follow(pocket, M.mixSeed(1, i), 40960, (n, T) => {
        if (n >= 20000 && n < 21000) { const x = T - prev; if (x < wlo) wlo = x; if (x > whi) whi = x; }
        prev = T;
        if (n % B === 0) { if (n > 12288) { const m = (T - mark) / B; if (m < mlo) mlo = m; if (m > mhi) mhi = m; } mark = T; }
      });
    }
    console.log(`  those ${idx.length}, followed with the stepper alone to orbit 40,960 (their runs gave up at orbit ${ens.outcomes[idx[0]].orbits}): every mean spin over ${B} orbits from orbit 12,288 on is ${mlo.toFixed(5)}–${mhi.toFixed(5)}; the spin over single orbits 20,000 to 21,000 is ${wlo.toFixed(4)}–${whi.toFixed(4)}; 5:4 is 1.25 and the balance point ${M.equilibriumSpin(0.206, 0).toFixed(4)}`);
    console.log(`  the ${settled.length} that passed the test for a spin at rest did so at orbit ${Math.min(...settled.map((o) => o.orbits))}–${Math.max(...settled.map((o) => o.orbits))}, at ${Math.min(...settled.map((o) => o.x)).toFixed(4)}–${Math.max(...settled.map((o) => o.x)).toFixed(4)}`);
  }
  // 2. Section I's constant-Q corner: the planets the first revision called undecided.
  {
    const corner = { e: 0.4, alpha: 3e-3, kappa: 1e-5, law: 1, x0: 3.25 };
    const ens = M.runEnsemble(corner, 400, 902);
    const idx = ens.outcomes.map((o, i) => (o.how === 'steady' ? i : -1)).filter((i) => i >= 0);
    const last = ens.outcomes[idx[0]].orbits;
    const rows = [];
    for (const i of idx) {
      const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
      let mark = 0; let mlo = Infinity; let mhi = -Infinity;
      follow(corner, M.mixSeed(902, i), last, (n, T) => {
        const g = T - 3.25 * n; // θ − 3.25 M in turns, at periapsis
        const put = (k) => { if (g < lo[k]) lo[k] = g; if (g > hi[k]) hi[k] = g; };
        if (n >= 2000) put(0);
        if (n >= 2000 && n < 12000) put(1);
        if (n >= last - 10000) put(2);
        if (n % B === 0) { if (n > B) { const m = (T - mark) / B; if (m < mlo) mlo = m; if (m > mhi) mhi = m; } mark = T; }
      });
      rows.push(`run ${i} (started at ${ens.outcomes[i].w0.toFixed(4)}): ${(hi[0] - lo[0]).toFixed(3)} of a turn over orbits 2,000 to ${last}, ${(hi[1] - lo[1]).toFixed(3)} over 2,000 to 12,000, ${(hi[2] - lo[2]).toFixed(3)} over the last 10,000; ${B}-orbit means ${mlo.toFixed(5)}–${mhi.toFixed(5)}`);
    }
    console.log(`  section I's constant-Q corner (seed 902): the ${idx.length} planets that pass only the last-resort test. Range of the angle θ − 3.25 M at closest approach, with the stepper alone:`);
    for (const r of rows) console.log('    ' + r);
    console.log(`  the star's fastest angular speed at e = 0.4 is ${(Math.sqrt(1 - 0.16) / 0.36).toFixed(3)} turns per orbit: above that spin the constant-Q torque is the same whatever the spin`);
  }
  // 3. Where the first setting's pocket is: Mercury's orbit, linear tide, from 1.75; 48 planets a cell.
  {
    const alphas = [2e-3, 2.25e-3, 2.5e-3, 2.75e-3, 3e-3];
    const lks = [-4.5, -4.25, -4, -3.75, -3.5, -3.25];
    console.log(`  the pocket, e = 0.206, linear, from 1.75, seed 7002: planets of 48 passing only the last-resort test (undecided before it existed) / still undecided, by shape (rows) and tide strength (columns: ${lks.map((v) => M.pow10(v).toExponential(1)).join(', ')})`);
    for (const alpha of alphas) {
      const cells = lks.map((lk) => {
        const ens = M.runEnsemble({ e: 0.206, alpha, kappa: M.pow10(lk), law: 0, x0: 1.75 }, 48, 7002);
        return `${ens.outcomes.filter((o) => o.how === 'steady').length}/${ens.tally.undecided || 0}`;
      });
      console.log(`    (B-A)/C = ${alpha}: ${cells.join(', ')}`);
    }
  }
  // 4. A scan of the sliders. Every stop of the starting-spin slider, both laws, nine eccentricities, eight shapes.
  {
    const es = [0, 0.05, 0.1, 0.15, 0.206, 0.25, 0.3, 0.35, 0.4];
    const alphas = [-5, -4.5, -4, -3.5, -3, -2.8, -2.6].map((v) => M.pow10(v)).concat([3e-3]); // the slider's own arithmetic
    const x0s = [0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25];
    console.log(`  scan: e in ${es.join(', ')}; (B-A)/C in ${alphas.map((a) => a.toExponential(2)).join(', ')}; both laws; from ${x0s.join(', ')}; seed 7001. "last resort" = counted as free only by the last-resort test, so undecided before it existed`);
    const total = { settings: 0, runs: 0, last: 0, und: 0 };
    for (const [lk, runs] of [[-6, 3], [-5, 12], [-4.5, 12], [-4, 12], [-3.7, 12], [-3.5, 12], [-3, 12]]) {
      const kappa = M.pow10(lk);
      const t0 = Date.now();
      const c = { settings: 0, runs: 0, locked: 0, settled: 0, extrapolated: 0, last: 0, und: 0 };
      const where = [];
      for (const e of es) for (const alpha of alphas) for (const law of [0, 1]) for (const x0 of x0s) {
        const ens = M.runEnsemble({ e, alpha, kappa, law, x0 }, runs, 7001);
        c.settings++;
        c.runs += runs;
        const st = ens.outcomes.filter((o) => o.how === 'steady');
        for (const o of ens.outcomes) {
          if (o.kind === 'locked') c.locked++;
          else if (o.kind === 'undecided') c.und++;
          else if (o.how === 'settled') c.settled++;
          else if (o.how === 'extrapolated') c.extrapolated++;
        }
        c.last += st.length;
        if (st.length || ens.tally.undecided) {
          const xs = st.map((o) => o.x);
          where.push(`    e=${e} (B-A)/C=${alpha.toExponential(2)} ${law ? 'constant-Q' : 'linear'} from ${x0}: last resort ${st.length} of ${runs}${st.length ? ' at ' + Math.min(...xs).toFixed(4) + '–' + Math.max(...xs).toFixed(4) : ''}, undecided ${ens.tally.undecided || 0}`);
        }
      }
      console.log(`  kappa=${kappa.toExponential(2)}: ${c.settings} settings x ${runs} planets = ${c.runs} runs: locked ${c.locked}, free settled ${c.settled}, free extrapolated ${c.extrapolated}, free by the last resort ${c.last}, undecided ${c.und} | ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      for (const w of where) console.log(w);
      total.settings += c.settings; total.runs += c.runs; total.last += c.last; total.und += c.und;
    }
    console.log(`  scan total: ${total.settings} settings, ${total.runs} runs: ${total.last} counted as free only by the last-resort test, ${total.und} undecided`);
  }
}

// ---- Added after the second verification (see the README's revision note) ----
if (on('X')) {
  console.log('\nX. Section R again away from the opening settings, linear law: 300 planets (seed 1801) at the default step and 4 times finer');
  const rows = [
    ['opening settings (kappa=1e-5, from 1.75), as section R', MERCURY],
    ['a quarter of the opening tide (kappa=2.5e-6, from 1.75)', { ...MERCURY, kappa: 2.5e-6 }],
    ['preset "Mercury from a faster spin" (kappa=2.5e-6, from 2.25)', { ...MERCURY, kappa: 2.5e-6, x0: 2.25 }],
    ['preset "Mercury from a slow spin" (kappa=1e-5, from 0.25)', { ...MERCURY, x0: 0.25 }],
    ['preset "more stretched orbit" (e=0.28)', { ...MERCURY, e: 0.28 }],
    ['preset "nearly round orbit" (e=0.02)', { ...MERCURY, e: 0.02 }],
  ];
  for (const [label, P] of rows) {
    const t0 = Date.now();
    const base = M.sanitize(P).steps;
    const a = M.runEnsemble(P, 300, 1801);
    const b = M.runEnsemble({ ...P, steps: 4 * base }, 300, 1801);
    let same = 0;
    let ha = 0;
    let hb = 0;
    let both = 0;
    for (let i = 0; i < 300; i++) {
      const x = a.outcomes[i];
      const y = b.outcomes[i];
      if (x.key === y.key) same++;
      const lx = x.kind === 'locked';
      const ly = y.kind === 'locked';
      ha += lx; hb += ly; both += lx && ly && x.key === y.key;
    }
    // The orbit at which each held planet was confirmed held (the length of its approach, as the run measures it), and the longest run, which belongs to planets that are never caught.
    const heldAt = a.outcomes.filter((o) => o.kind === 'locked').map((o) => o.orbits).sort((u, v) => u - v);
    const median = heldAt.length ? heldAt[Math.floor(heldAt.length / 2)] : null;
    console.log(`  ${label}: ${base} against ${4 * base} steps per orbit: same ending for ${same} of 300; held by a resonance ${ha} and ${hb}, the same planet held at the same resonance in both ${both}; held planets confirmed held by orbit ${heldAt.length ? heldAt[0] + ' to ' + heldAt[heldAt.length - 1] + ', median ' + median : 'none'}; longest run followed ${Math.max(...a.outcomes.map((o) => o.orbits))} orbits | ${Math.round((Date.now() - t0) / 1000)} s`);
  }
}
