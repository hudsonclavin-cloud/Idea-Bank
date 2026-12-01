// The ensembles behind every statistic quoted in the README (too long for the test suite).
// From the repo root:
//   node ideas/76-day-lottery/ensemble.mjs            # every section, about an hour on one core
//   node ideas/76-day-lottery/ensemble.mjs A C        # only the named sections
// Each line gives the settings, the number of runs and their seed, the share of runs with each
// ending and its Wilson 95 % interval, and what the slow-tide formula expects. Same seed, same
// output, on any machine.
import { createRequire } from 'node:module';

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
  console.log(`${label}: n=${runs} seed=${seed} steps/orbit=${ens.params.steps} eta=${pr.eta.toFixed(3)} | ${rows.join(' | ')} | formula: ${theory.join(', ')}${span} | ${(ens.steps / runs / 1e6).toFixed(2)}M steps/run, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return ens;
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
