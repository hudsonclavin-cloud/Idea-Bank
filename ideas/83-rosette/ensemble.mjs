#!/usr/bin/env node
// The long ensemble behind the numbers in the README: thousands of seeded boards per level, each solved from
// scratch, replayed on the reference simulator, and played by four kinds of simulated player.
//
//     node ideas/83-rosette/ensemble.mjs               1000 boards per level (about 4 minutes on 4 cores)
//     node ideas/83-rosette/ensemble.mjs --n 2000      more
//     node ideas/83-rosette/ensemble.mjs --n 100       the quick version the test suite pins (ensemble.test.mjs)
//     node ideas/83-rosette/ensemble.mjs --from 90001 --n 500    seeds 90001 to 90500 instead of 1 to n
//
// Players:  optimal    plays the solver's plan exactly (par by definition);
//           greedy     always takes the shot that pops the most clusters right now;
//           random     picks an aim uniformly in [-75, 75] degrees each shot (to show how much the board matters);
//           careful    follows the solver but its hand shakes: each aim is the plan's aim plus Gaussian noise of
//                      s degrees, and after a miss it re-solves from what is left (a person with a steady hand and a
//                      fine dial, not a model of any real person).
// Intervals are 95%: normal approximation for means, Wilson for proportions. Every board uses seeds 1..n, so the
// numbers are reproducible. Nothing here is a measurement of people.
import { createRequire } from 'node:module';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { simulate, popsByRule } from './ref.mjs';

const R = createRequire(import.meta.url)('./rosette.js');
const SIGMAS = [0.25, 0.5, 1, 2]; // degrees of aim noise for the careful player

function summary(a) {
  const n = a.length;
  const mean = a.reduce((x, y) => x + y, 0) / n;
  const sd = Math.sqrt(a.reduce((x, y) => x + (y - mean) * (y - mean), 0) / Math.max(1, n - 1));
  const s = [...a].sort((x, y) => x - y);
  const q = (p) => s[Math.min(n - 1, Math.floor(p * n))];
  return { n, mean, ci: (1.96 * sd) / Math.sqrt(n), sd, median: q(0.5), q10: q(0.1), q90: q(0.9), min: s[0], max: s[n - 1] };
}
function wilson(k, n) {
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { p, lo: (c - h) / d, hi: (c + h) / d };
}

export function runLevel(level, n, from) {
  const first = from || 1;
  const out = { level, n, par: {}, gems: [], comps: [], tol: [], tries: [], notAccepted: 0, replayFailures: 0, parFreeLower: 0, genMs: [], aimPops: [], greedy: [], greedyExcess: [], random: [], randomWithin2: 0, optimalEqualsGreedy: 0, careful: {} };
  for (const s of SIGMAS) out.careful[s] = { shots: [], excess: [], firstTry: 0 };
  for (let seed = first; seed < first + n; seed++) {
    const t0 = process.hrtime.bigint();
    const board = R.generate(seed, level);
    out.genMs.push(Number(process.hrtime.bigint() - t0) / 1e6);
    const P = R.prepare(board);
    const sol = R.solve(board);
    const sw = sol.sweep;
    const full = (1 << P.nComps) - 1;
    out.par[board.par] = (out.par[board.par] || 0) + 1;
    out.gems.push(board.gems.length);
    out.comps.push(P.nComps);
    out.tol.push(board.tolerance / R.DEG);
    out.tries.push(board.tries);
    if (!board.accepted) out.notAccepted++;
    if (sol.par !== board.par) out.replayFailures++;
    // would counting aim windows narrower than 0.2 degrees (down to a single grid point) ever save a shot?
    if (R.solveFrom(sw, (1 << P.nComps) - 1, 0).par < board.par) out.parFreeLower++;
    // replay the plan on the reference simulator
    {
      const alive = board.gems.map(() => true);
      for (const shot of sol.plan) {
        const ref = simulate(board.gems, shot.psi, board.K, R.REACH);
        const pops = popsByRule(board.gems, ref.first, alive, R.LINK);
        const want = [];
        for (let i = 0; i < board.gems.length; i++) if (alive[i] && shot.mask & (1 << P.comp[i])) want.push(i);
        if (JSON.stringify(pops) !== JSON.stringify(want)) out.replayFailures++;
        for (const i of pops) alive[i] = false;
      }
      if (alive.some(Boolean)) out.replayFailures++;
    }
    // how often does an aim do anything at all?
    {
      const m = R.masksFor(sw, full);
      let k = 0;
      for (let i = 0; i < sw.n; i++) if (m[i]) k++;
      out.aimPops.push(k / sw.n);
    }
    // greedy
    {
      let alive = full;
      let shots = 0;
      while (alive && shots < 80) {
        const b = R.bestSingle(sw, alive);
        alive &= ~b.mask;
        shots++;
      }
      out.greedy.push(shots);
      out.greedyExcess.push(shots - board.par);
      if (shots === board.par) out.optimalEqualsGreedy++;
    }
    // random aims
    {
      const rand = R.rng(seed * 977 + level);
      let alive = full;
      let shots = 0;
      while (alive && shots < 400) {
        const psi = -R.PSI_MAX + R.STEP * Math.floor(rand() * sw.n);
        alive &= ~R.maskAt(sw, alive, psi);
        shots++;
      }
      out.random.push(shots);
      if (shots <= board.par + 2) out.randomWithin2++;
    }
    // careful, with a shaky hand
    for (const sigma of SIGMAS) {
      const rand = R.rng(seed * 31 + Math.round(sigma * 100) + level * 7);
      const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
      let alive = full;
      let shots = 0;
      while (alive && shots < 80) {
        const plan = R.solveFrom(sw, alive).plan;
        const psi = plan[0].psi + gauss() * sigma * R.DEG;
        alive &= ~R.maskAt(sw, alive, Math.max(-R.PSI_MAX, Math.min(R.PSI_MAX, psi)));
        shots++;
      }
      const c = out.careful[sigma];
      c.shots.push(shots);
      c.excess.push(shots - board.par);
      if (shots === board.par) c.firstTry++;
    }
  }
  return out;
}

function report(res) {
  const f = (x, d = 2) => x.toFixed(d);
  const pm = (s, d = 2) => `${f(s.mean, d)} ± ${f(s.ci, d)}`;
  const lines = [];
  lines.push('level | boards | gems (mean) | clusters | par (share of boards) | best-plan window, degrees: q10 / median / q90 | not accepted | tries to generate (mean, max) | replay failures | boards where a window under 0.2 degrees would save a shot | generate ms (mean)');
  lines.push('--- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---');
  for (const r of res) {
    const pars = Object.keys(r.par).sort().map((k) => `${k}: ${f((100 * r.par[k]) / r.n, 1)}%`).join(', ');
    const t = summary(r.tol);
    lines.push(`${r.level + 1} | ${r.n} | ${f(summary(r.gems).mean, 1)} | ${f(summary(r.comps).mean, 1)} | ${pars} | ${f(t.q10, 1)} / ${f(t.median, 1)} / ${f(t.q90, 1)} | ${r.notAccepted} | ${f(summary(r.tries).mean, 2)}, ${Math.max(...r.tries)} | ${r.replayFailures} | ${r.parFreeLower} | ${f(summary(r.genMs).mean, 1)}`);
  }
  lines.push('');
  lines.push('level | share of aims (of 3,001 on the grid) that pop something on the first shot (mean) | greedy: shots (mean ± CI) | greedy: extra shots over par | greedy finishes in par (%) | random aim: shots (median / mean) | random aim finishes within par + 2 (%)');
  lines.push('--- | --- | --- | --- | --- | --- | ---');
  for (const r of res) {
    const g = summary(r.greedy);
    const ge = summary(r.greedyExcess);
    const rnd = summary(r.random);
    const w = wilson(r.optimalEqualsGreedy, r.n);
    const w2 = wilson(r.randomWithin2, r.n);
    lines.push(`${r.level + 1} | ${f(100 * summary(r.aimPops).mean, 1)}% | ${pm(g)} | ${pm(ge)} | ${f(100 * w.p, 1)} (${f(100 * w.lo, 1)} to ${f(100 * w.hi, 1)}) | ${rnd.median} / ${f(rnd.mean, 1)} | ${f(100 * w2.p, 1)} (${f(100 * w2.lo, 1)} to ${f(100 * w2.hi, 1)})`);
  }
  lines.push('');
  lines.push('careful player, aim noise s degrees: extra shots over par (mean ± CI) and boards cleared in exactly par shots (% with Wilson interval)');
  lines.push(['level', ...SIGMAS.map((s) => `s = ${s}`)].join(' | '));
  lines.push(['---', ...SIGMAS.map(() => '---')].join(' | '));
  for (const r of res) {
    lines.push([r.level + 1, ...SIGMAS.map((s) => { const c = r.careful[s]; const e = summary(c.excess); const w = wilson(c.firstTry, r.n); return `${pm(e)}; ${f(100 * w.p, 1)}% (${f(100 * w.lo, 1)} to ${f(100 * w.hi, 1)})`; })].join(' | '));
  }
  return lines.join('\n');
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const args = process.argv.slice(2);
  const n = Number(args[args.indexOf('--n') + 1]) || 1000;
  const from = args.includes('--from') ? Number(args[args.indexOf('--from') + 1]) : 1;
  const lv = args.indexOf('--level');
  if (lv >= 0) {
    process.send(runLevel(Number(args[lv + 1]), n, from));
  } else {
    const t0 = Date.now();
    const results = new Array(R.LEVELS.length);
    let done = 0;
    for (let level = 0; level < R.LEVELS.length; level++) {
      const child = fork(fileURLToPath(import.meta.url), ['--level', String(level), '--n', String(n), '--from', String(from)]);
      child.on('message', (r) => {
        results[level] = r;
        done++;
        if (done === R.LEVELS.length) {
          console.log(report(results));
          console.log(`\nseeds ${from} to ${from + n - 1}: ${n * R.LEVELS.length} boards in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
        }
      });
    }
  }
}
