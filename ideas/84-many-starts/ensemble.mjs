// ensemble.mjs: the many-seed runs behind every rate and threshold the page and the README quote.
//
//   node ideas/84-many-starts/ensemble.mjs            full run (about 15 minutes on 4 cores); writes odds.js, prints the report
//   node ideas/84-many-starts/ensemble.mjs --quick    a small version (a few seconds) for a smoke test; writes nothing
//
// Everything is deterministic: seeds 1..40 for the weights, data seed 1 for the data, so the same numbers come out every
// time, on any machine and in a browser (the page re-runs any cell of the map and gets the same string of outcomes).
// Output is a function of the code only; the scheduler across workers cannot change it.
import { createRequire } from 'node:module';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const NN = require('./nn.js');

// ---- what is run ---------------------------------------------------------------------------------------------
export const SPEC = {
  n: 100, dataSeed: 1, steps: 1500, thr: 0.95, seeds: 40,
  widths: [2, 3, 4, 5, 6, 8, 10, 12],
  lrs: [0.03, 0.06, 0.12, 0.25, 0.5, 1, 2],
  maps: [
    { key: 'spiral_tanh', dataset: 'spiral', act: 'tanh', depth: 2 },
    { key: 'spiral_relu', dataset: 'spiral', act: 'relu', depth: 2 },
    { key: 'moons_tanh', dataset: 'moons', act: 'tanh', depth: 2 },
    { key: 'circles_tanh', dataset: 'circles', act: 'tanh', depth: 2 }
  ]
};

// One cell: `seeds` runs of the same setting, outcome per seed: '1' learned it (train accuracy >= thr at the last step,
// no divergence), '0' did not, 'x' diverged (the loss left the finite range, or passed 1e9).
export function cell(m, width, lr, seeds, spec = SPEC) {
  const data = NN.makeData(m.dataset, spec.n, spec.dataSeed);
  let s = '';
  for (let seed = 1; seed <= seeds; seed++) {
    const r = NN.trainRun({ data, test: null, width, depth: m.depth, act: m.act, lr, steps: spec.steps, seed });
    s += r.diverged ? 'x' : r.trainAcc >= spec.thr ? '1' : '0';
  }
  return s;
}

// The step budget. The same run, judged at several step counts: one runner per seed, checked at each budget in turn (a run
// stopped at step N and a run that is only looked at at step N are the same bits). Returns one string per budget, one
// character per seed lo..hi: '1' learned it, '0' did not, 'x' blew up by then.
export function budgetCell(m, width, lr, lo, hi, budgets, spec = SPEC) {
  const data = NN.makeData(m.dataset, spec.n, spec.dataSeed);
  const out = budgets.map(() => '');
  for (let seed = lo; seed <= hi; seed++) {
    const R = NN.makeRunner({ data, test: null, width, depth: m.depth, act: m.act, lr, steps: budgets[budgets.length - 1], seed });
    let at = 0;
    budgets.forEach((b, bi) => {
      if (!R.diverged) R.advance(b - at);
      at = b;
      const dv = R.diverged || !(NN.lossOnly(R.net, data.X, data.y, data.n) < NN.DIVERGED_LOSS);
      out[bi] += dv ? 'x' : NN.accuracy(R.net, data.X, data.y, data.n) >= spec.thr ? '1' : '0';
    });
  }
  return out;
}

// Rate = x times each seed's own starting ceiling 2/lambda0, seeds lo..hi, spiral, 2 hidden layers, spec.steps steps.
export function ratioCell(act, width, x, lo, hi, spec = SPEC) {
  const data = NN.makeData('spiral', spec.n, spec.dataSeed);
  let ok = 0, dv = 0;
  for (let seed = lo; seed <= hi; seed++) {
    const net = NN.create({ width, depth: 2, act, seed });
    const lam = NN.sharpness(net, data.X, data.y, data.n, { steps: 24 }).lambda;
    const r = NN.trainRun({ data, test: null, net, lr: x * 2 / lam, steps: spec.steps });
    if (r.diverged) dv++; else if (r.trainAcc >= spec.thr) ok++;
  }
  return [ok, dv];
}

// Rounding sensitivity. Each starting weight is multiplied by 1 +- eps (a random sign, from a seeded generator), which moves
// it by a few dozen units in the last place when eps = 1e-14. Returns how many of seeds lo..hi end in a different outcome.
export function perturbCell(m, width, lr, lo, hi, eps, spec = SPEC) {
  const data = NN.makeData(m.dataset, spec.n, spec.dataSeed);
  const kind = (r) => (r.diverged ? 'x' : r.trainAcc >= spec.thr ? '1' : '0');
  let flips = 0;
  for (let seed = lo; seed <= hi; seed++) {
    const a = kind(NN.trainRun({ data, test: null, width, depth: m.depth, act: m.act, lr, steps: spec.steps, seed }));
    const net = NN.create({ width, depth: m.depth, act: m.act, seed });
    const r = NN.rng(seed + 777);
    for (let i = 0; i < net.p.length; i++) net.p[i] *= 1 + eps * (r.u() < 0.5 ? -1 : 1);
    const b = kind(NN.trainRun({ data, test: null, net, lr, steps: spec.steps }));
    if (a !== b) flips++;
  }
  return flips;
}

// The kick test on the opening cell (spiral, tanh, 2 hidden layers of 4, rate 0.25) at several points of training, one run per
// seed lo..hi: at each step count in `stages` it is run at f times the ceiling 2/lambda (12 steps, nudge 1e-6, as on the page).
// Returns, per seed and stage, [|measured per-step factor - (1 - lr*lambda)|, |relative change of lambda over the test|, 1 if
// the shrinks/grows label disagrees with the line else 0].
export function kickCell(lo, hi, stages, f, spec = SPEC) {
  const data = NN.makeData('spiral', spec.n, spec.dataSeed), out = [];
  for (let seed = lo; seed <= hi; seed++) {
    const R = NN.makeRunner({ data, test: null, width: 4, depth: 2, act: 'tanh', lr: 0.25, steps: stages[stages.length - 1], seed });
    const row = []; let at = 0;
    for (const st of stages) {
      R.advance(st - at); at = st;
      const sh = NN.sharpness(R.net, data.X, data.y, data.n, { steps: 30 }), lim = 2 / sh.lambda;
      const k = NN.kick(R.net, data.X, data.y, data.n, f * lim, 12, 1e-6, sh), rs = [];
      for (let t = 1; t <= 8; t++) rs.push(k.proj[t + 1] / k.proj[t]);
      const meas = rs.reduce((a, b) => a + b, 0) / rs.length;
      row.push([Math.abs(meas - k.factor), Math.abs(k.lamDrift), (Math.abs(meas) < 1) !== (Math.abs(k.factor) < 1) ? 1 : 0]);
    }
    out.push(row);
  }
  return out;
}

if (!isMainThread) {
  parentPort.on('message', (t) => {
    if (t === 'stop') process.exit(0);
    const out = t.kind === 'budget' ? budgetCell(t.m, t.width, t.lr, t.lo, t.hi, t.budgets, t.spec)
      : t.kind === 'ratio' ? ratioCell(t.act, t.width, t.x, t.lo, t.hi, t.spec)
      : t.kind === 'perturb' ? perturbCell(t.m, t.width, t.lr, t.lo, t.hi, t.eps, t.spec)
      : t.kind === 'kick' ? kickCell(t.lo, t.hi, t.stages, t.f, t.spec)
      : cell(t.m, t.width, t.lr, t.seeds, t.spec);
    parentPort.postMessage({ id: t.id, out });
  });
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}

async function pool(tasks, nWorkers) {
  const results = new Array(tasks.length);
  let next = 0, done = 0;
  return new Promise((resolve) => {
    const workers = [];
    for (let i = 0; i < nWorkers; i++) {
      const w = new Worker(fileURLToPath(import.meta.url));
      workers.push(w);
      const feed = () => { if (next < tasks.length) { const t = tasks[next]; t.id = next++; w.postMessage(t); } else w.postMessage('stop'); };
      w.on('message', (msg) => {
        results[msg.id] = msg.out; done++;
        if (done % 20 === 0) process.stderr.write(`  ${done}/${tasks.length} cells\r`);
        if (done === tasks.length) { workers.forEach((x) => x.terminate()); resolve(results); } else feed();
      });
      feed();
    }
  });
}

const pct = (k, n) => (100 * k / n).toFixed(0) + '%';
function ci(k, n) { const [a, b] = NN.wilson(k, n); return `${(100 * a).toFixed(0)}-${(100 * b).toFixed(0)}%`; }
const count = (s, c) => [...s].filter((x) => x === c).length;
const median = (a) => { const b = [...a].sort((x, y) => x - y); const n = b.length; return n % 2 ? b[(n - 1) / 2] : 0.5 * (b[n / 2 - 1] + b[n / 2]); };

async function main() {
  const quick = process.argv.includes('--quick');
  const spec = quick ? { ...SPEC, seeds: 6, widths: [3, 6], lrs: [0.25, 1], maps: SPEC.maps.slice(0, 1) } : SPEC;
  const t0 = Date.now();
  const nW = Math.max(1, Math.min(4, os.cpus().length));
  const out = [];
  const log = (s = '') => { out.push(s); console.log(s); };

  // ---------------------------------------------------------------- 1. the maps
  log(`ODDS MAPS: n=${spec.n} points, data seed ${spec.dataSeed}, ${spec.steps} full-batch steps, ${spec.seeds} weight seeds per cell,`);
  log(`success = training accuracy >= ${spec.thr} at the last step and no divergence. Cell shows learned/diverged out of ${spec.seeds}.`);
  const tasks = [];
  for (const m of spec.maps) for (const w of spec.widths) for (const lr of spec.lrs) tasks.push({ m, width: w, lr, seeds: spec.seeds, spec });
  const res = await pool(tasks, nW);
  const maps = {};
  let ti = 0;
  for (const m of spec.maps) {
    const cells = [];
    log(`\n${m.dataset}, ${m.act}, ${m.depth} hidden layers`);
    log('  width  ' + spec.lrs.map((l) => String(l).padStart(8)).join(''));
    for (const w of spec.widths) {
      const row = [];
      let line = '  ' + String(w).padStart(5) + '  ';
      for (const lr of spec.lrs) { const s = res[ti++]; row.push(s); line += `${count(s, '1')}/${count(s, 'x')}`.padStart(8); }
      cells.push(row);
      log(line);
    }
    maps[m.key] = { dataset: m.dataset, act: m.act, depth: m.depth, widths: spec.widths, lrs: spec.lrs, cells };
  }
  if (!quick) {
    const js = '/* odds.js: written by ensemble.mjs. One string per map cell, one character per seed 1..' + spec.seeds + ': 1 learned it, 0 did not, x diverged. */\n' +
      'window.ODDS = ' + JSON.stringify({ n: spec.n, dataSeed: spec.dataSeed, steps: spec.steps, thr: spec.thr, seeds: spec.seeds, maps }) + ';\n';
    fs.writeFileSync(path.join(HERE, 'odds.js'), js);
  }

  // ---------------------------------------------------------------- 2. extras (single thread, small)
  const S = spec.seeds;
  const spiral = NN.makeData('spiral', 100, 1);

  log('\nTHE CEILING 2/lambda: lambda = largest curvature of the loss (Hessian eigenvalue) at the starting weights.');
  log('  spiral, tanh, 2 hidden layers, 40 seeds per width: lambda0 and the ceiling 2/lambda0 at the very start of training:');
  for (const w of quick ? [3, 6] : [2, 4, 6, 8, 10, 12]) {
    const lam = [];
    for (let seed = 1; seed <= S; seed++) { const net = NN.create({ width: w, depth: 2, act: 'tanh', seed }); lam.push(NN.sharpness(net, spiral.X, spiral.y, 100, { steps: 24 }).lambda); }
    const mlam = median(lam);
    log(`  width ${String(w).padStart(2)}: median lambda0 ${mlam.toFixed(2)} (min ${Math.min(...lam).toFixed(2)}, max ${Math.max(...lam).toFixed(2)}), median 2/lambda0 = ${(2 / mlam).toFixed(2)}`);
  }

  log('\nBELOW AND ABOVE THE LINE: lr = x * 2/lambda0 per seed (lambda0 measured at that seed\'s start), spiral, width 8, 2 hidden layers,');
  log(`  ${spec.steps} steps; learned / diverged out of ${S}.`);
  for (const act of ['tanh', 'relu']) {
    let line = `  ${act.padEnd(5)}`;
    for (const x of quick ? [0.5, 2] : [0.25, 0.5, 1, 1.5, 2, 3, 5]) {
      let ok = 0, dv = 0;
      for (let seed = 1; seed <= S; seed++) {
        const net = NN.create({ width: 8, depth: 2, act, seed });
        const lam = NN.sharpness(net, spiral.X, spiral.y, 100, { steps: 24 }).lambda;
        const r = NN.trainRun({ data: spiral, test: null, net, lr: x * 2 / lam, steps: spec.steps });
        if (r.diverged) dv++; else if (r.trainAcc >= spec.thr) ok++;
      }
      line += `  x${x}: ${ok}/${dv}`;
    }
    log(line);
  }

  log('\nTHE EDGE: lr * lambda_t along a run (lambda_t measured every 10 steps), spiral, tanh, width 8, 2 hidden layers, 1500 steps.');
  for (const lr of quick ? [0.3] : [0.1, 0.2, 0.3, 0.5]) {
    const meds = []; let n = 0, nIn = 0, nDiv = 0;
    for (let seed = 1; seed <= (quick ? 3 : 20); seed++) {
      const net = NN.create({ width: 8, depth: 2, act: 'tanh', seed });
      const g = new Float64Array(net.p.length), tail = [];
      let div = false;
      for (let k = 0; k < spec.steps; k++) {
        const loss = NN.lossGrad(net, spiral.X, spiral.y, 100, g);
        if (!(loss < NN.DIVERGED_LOSS)) { div = true; break; }
        if (k >= spec.steps - 300 && k % 10 === 0) tail.push(lr * NN.sharpness(net, spiral.X, spiral.y, 100, { steps: 20 }).lambda);
        for (let i = 0; i < g.length; i++) net.p[i] -= lr * g[i];
      }
      if (div) { nDiv++; continue; }
      n++; const md = median(tail); meds.push(md); if (md > 1.9 && md < 2.1) nIn++;
    }
    log(`  lr ${lr}: ${n} runs survived, ${nDiv} diverged; median over the last 300 steps of lr*lambda: min ${Math.min(...meds).toFixed(3)}, median ${median(meds).toFixed(3)}, max ${Math.max(...meds).toFixed(3)}; ${nIn} of ${n} within 1.9..2.1`);
  }

  log('\nXOR, the four corners (+-1, +-1), ReLU/tanh, 5000 steps of lr 0.05, ' + (quick ? 10 : 100) + ' seeds: reached loss < 1e-6');
  {
    const X = new Float64Array([1, 1, -1, -1, 1, -1, -1, 1]), y = new Float64Array([-1, -1, 1, 1]);
    for (const act of ['relu', 'tanh']) {
      let line = `  ${act}:`;
      for (const w of [2, 3, 4, 8]) {
        let k = 0; const nS = quick ? 10 : 100;
        for (let seed = 1; seed <= nS; seed++) {
          const r = NN.trainRun({ data: { X, y, n: 4, inDim: 2 }, test: null, width: w, depth: 1, act, lr: 0.05, steps: 5000, seed });
          if (!r.diverged && r.finalLoss < 1e-6) k++;
        }
        line += `  ${w} hidden: ${k}/${nS} (${ci(k, nS)})`;
      }
      log(line);
    }
  }

  log('\nIRIS (versicolor vs virginica, 100 flowers): train accuracy after 3000 steps of lr 0.1, width 4, 1 hidden layer, tanh, ' + (quick ? 5 : 40) + ' seeds');
  {
    const nS = quick ? 5 : 40;
    for (const [label, data] of [['2 inputs (petal length, width)', NN.irisData2d()], ['4 inputs (all four measurements)', NN.irisData4d()]]) {
      const accs = []; let dv = 0;
      for (let seed = 1; seed <= nS; seed++) {
        const r = NN.trainRun({ data, test: null, width: 4, depth: 1, act: 'tanh', lr: 0.1, steps: 3000, seed });
        if (r.diverged) dv++; else accs.push(r.trainAcc);
      }
      const ge = accs.filter((a) => a >= 0.95).length;
      log(`  ${label}: accuracy min ${Math.min(...accs).toFixed(2)}, median ${median(accs).toFixed(2)}, max ${Math.max(...accs).toFixed(2)}; >= 95%: ${ge}/${nS} (${ci(ge, nS)}); diverged ${dv}`);
    }
  }

  log('\nDATA SEED: spiral, tanh, 2 hidden layers, 1500 steps, 40 seeds. The 100 points fixed (draw 1) vs drawn again for every seed.');
  {
    const nS = quick ? 6 : 40;
    for (const [w, lr] of quick ? [[4, 0.5]] : [[3, 0.5], [4, 0.25], [4, 0.5], [6, 0.12]]) {
      let fixed = 0, varied = 0, dvF = 0, dvV = 0;
      for (let seed = 1; seed <= nS; seed++) {
        const a = NN.trainRun({ data: spiral, test: null, width: w, depth: 2, act: 'tanh', lr, steps: 1500, seed });
        const b = NN.trainRun({ data: NN.makeData('spiral', 100, seed + 100), test: null, width: w, depth: 2, act: 'tanh', lr, steps: 1500, seed });
        if (a.diverged) dvF++; else if (a.trainAcc >= 0.95) fixed++;
        if (b.diverged) dvV++; else if (b.trainAcc >= 0.95) varied++;
      }
      log(`  width ${w}, lr ${lr}: fixed data learned ${fixed}/${nS} (${ci(fixed, nS)}), diverged ${dvF};  new data each seed: learned ${varied}/${nS} (${ci(varied, nS)}), diverged ${dvV}`);
    }
  }

  log('\nINITIAL SCALE: spiral, tanh, 2 hidden layers, 1500 steps, 40 seeds; every starting weight multiplied by the factor (1 = the recipe the page uses).');
  {
    const nS = quick ? 6 : 40;
    for (const [w, lr] of quick ? [[4, 0.25]] : [[4, 0.25], [6, 0.12]]) {
      let line = `  width ${w}, lr ${lr}:`;
      for (const sc of quick ? [0.5, 2] : [0.25, 0.5, 1, 2, 4]) {
        let ok = 0, dv = 0;
        for (let seed = 1; seed <= nS; seed++) {
          const r = NN.trainRun({ data: spiral, test: null, width: w, depth: 2, act: 'tanh', lr, steps: 1500, seed, initScale: sc });
          if (r.diverged) dv++; else if (r.trainAcc >= 0.95) ok++;
        }
        line += `  x${sc}: ${ok}/${dv}`;
      }
      log(line + '   (learned/diverged of ' + nS + ')');
    }
  }

  log('\nINITIAL SCALE AND THE BUDGET: the same, width 4, rate 0.25, 2 hidden layers, 40 seeds, each run judged at several step counts.');
  {
    const nS = quick ? 6 : 40, B = quick ? [300, 600] : [1500, 3000, 6000, 12000];
    for (const sc of quick ? [0.5] : [0.25, 0.5, 1, 2]) {
      const ok = B.map(() => 0);
      for (let seed = 1; seed <= nS; seed++) {
        const R = NN.makeRunner({ data: spiral, test: null, width: 4, depth: 2, act: 'tanh', lr: 0.25, steps: B[B.length - 1], seed, initScale: sc });
        let at = 0;
        B.forEach((b, bi) => {
          if (!R.diverged) R.advance(b - at);
          at = b;
          const dv = R.diverged || !(NN.lossOnly(R.net, spiral.X, spiral.y, 100) < NN.DIVERGED_LOSS);
          if (!dv && NN.accuracy(R.net, spiral.X, spiral.y, 100) >= spec.thr) ok[bi]++;
        });
      }
      log(`  x${sc}: learned of ${nS} at ` + B.map((b, i) => `${b} steps: ${ok[i]}`).join(', '));
    }
  }

  log('\nTHE BUDGET: the left-hand cells of the map are short of steps, not unable. spiral, tanh, width 8, 2 hidden layers:');
  {
    const nS = quick ? 6 : 40;
    for (const [lr, steps] of [[0.03, 1500], [0.03, 6000], [0.06, 1500], [0.06, 3000]]) {
      let ok = 0, dv = 0;
      for (let seed = 1; seed <= nS; seed++) {
        const r = NN.trainRun({ data: spiral, test: null, width: 8, depth: 2, act: 'tanh', lr, steps, seed });
        if (r.diverged) dv++; else if (r.trainAcc >= 0.95) ok++;
      }
      log(`  lr ${lr}, ${steps} steps: learned ${ok}/${nS} (${ci(ok, nS)}), diverged ${dv}`);
    }
  }

  // ---------------------------------------------------------------- 3. more starts, and what the 40 seeds of the map leave open (pooled)
  const chunk = (lo, hi, size) => { const a = []; for (let l = lo; l <= hi; l += size) a.push([l, Math.min(hi, l + size - 1)]); return a; };
  const BIG = quick ? 8 : 1000, BUDGETS = quick ? [300, 600] : [1500, 3000, 6000, 12000], RS = quick ? 8 : 400, PS = quick ? 8 : 200;
  const mapOf = (k) => SPEC.maps.find((x) => x.key === k);
  const t3 = [];
  for (const act of ['tanh', 'relu']) for (const [lo, hi] of chunk(1, BIG, 25)) t3.push({ kind: 'budget', m: mapOf('spiral_' + act), width: 4, lr: 0.25, lo, hi, budgets: BUDGETS, spec, tag: 'budget_' + act });
  const RX = quick ? [0.5, 2] : [0.5, 1, 1.5, 2];
  for (const act of ['tanh', 'relu']) for (const x of RX) for (const [lo, hi] of chunk(1, RS, 25)) t3.push({ kind: 'ratio', act, width: 8, x, lo, hi, spec, tag: 'ratio_' + act + '_' + x });
  const PCELLS = quick ? [['spiral_tanh', 4, 0.25]] : [['spiral_tanh', 4, 0.25], ['spiral_relu', 4, 0.25], ['spiral_tanh', 8, 0.5], ['spiral_tanh', 12, 0.5]];
  for (const [k, w, lr] of PCELLS) for (const [lo, hi] of chunk(1, PS, 25)) t3.push({ kind: 'perturb', m: mapOf(k), width: w, lr, lo, hi, eps: 1e-14, spec, tag: 'perturb_' + k + '_' + w + '_' + lr });
  // fresh seeds for the opening cell: the first 1,000 seeds are the ones the map and the page use; these are the next ones
  const FLO = BIG + 1, FB_HI = quick ? BIG + 8 : 2000, FHI = quick ? { tanh: BIG + 8, relu: BIG + 8 } : { tanh: 6000, relu: 4000 };
  for (const act of ['tanh', 'relu']) {
    for (const [lo, hi] of chunk(FLO, FB_HI, 25)) t3.push({ kind: 'budget', m: mapOf('spiral_' + act), width: 4, lr: 0.25, lo, hi, budgets: BUDGETS, spec, tag: 'fresh_budget_' + act });
    for (const [lo, hi] of chunk(FB_HI + 1, FHI[act], 25)) t3.push({ kind: 'budget', m: mapOf('spiral_' + act), width: 4, lr: 0.25, lo, hi, budgets: [BUDGETS[0]], spec, tag: 'fresh_first_' + act });
  }
  // the kick test on the opening cell at five points of training, 0.6 times the ceiling, seeds 1..KS
  const KS = quick ? 12 : 240, KSTAGES = quick ? [30, 60] : [300, 750, 1500, 3000, 6000];
  for (const [lo, hi] of chunk(1, KS, 12)) t3.push({ kind: 'kick', lo, hi, stages: KSTAGES, f: 0.6, spec, tag: 'kick' });
  const r3 = await pool(t3, nW);
  const grab = (tag) => t3.map((t, i) => [t, r3[i]]).filter(([t]) => t.tag === tag).map(([, r]) => r);

  log('\nTHE OPENING CELL, MANY MORE STARTS: spiral, 2 hidden layers of 4, rate 0.25, seeds 1..' + BIG + ', the same runs judged at several step budgets.');
  log('  learned / blew up out of ' + BIG + ' (95% interval on the learned share):');
  for (const act of ['tanh', 'relu']) {
    const parts = grab('budget_' + act), strs = BUDGETS.map((_, bi) => parts.map((p) => p[bi]).join(''));
    let line = `  ${act.padEnd(5)}`;
    BUDGETS.forEach((b, bi) => { const k = count(strs[bi], '1'); line += `  ${b} steps: ${k}/${count(strs[bi], 'x')} (${ci(k, BIG)})`; });
    log(line);
    const first = strs[0], last = strs[strs.length - 1];
    let notYet = 0, later = 0;
    for (let i = 0; i < BIG; i++) if (first[i] !== '1') { notYet++; if (last[i] === '1') later++; }
    log(`        of the ${notYet} seeds that had not learned it at ${BUDGETS[0]} steps, ${later} had by ${BUDGETS[BUDGETS.length - 1]} steps (${pct(later, notYet)})`);
    if (BIG > 40) {
      const k40 = count(first.slice(0, 40), '1'), kRest = count(first.slice(40), '1');
      log(`        at ${BUDGETS[0]} steps: seeds 1..40 learned ${k40}/40, seeds 41..${BIG} learned ${kRest}/${BIG - 40} (${pct(kRest, BIG - 40)})`);
    }
  }

  log('\nTHE OPENING CELL, FRESH SEEDS: the same cell and the same rule, for seeds the 1,000 above did not use (seeds ' + FLO + ' on).');
  log('  learned / blew up (95% interval on the learned share):');
  for (const act of ['tanh', 'relu']) {
    const fb = grab('fresh_budget_' + act), strs = BUDGETS.map((_, bi) => fb.map((p) => p[bi]).join('')), n1 = strs[0].length;
    let line = `  ${act.padEnd(5)} seeds ${FLO}..${FB_HI}:`;
    BUDGETS.forEach((b, bi) => { const k = count(strs[bi], '1'); line += `  ${b} steps: ${k}/${count(strs[bi], 'x')} (${ci(k, n1)})`; });
    log(line);
    const first = strs[0], last = strs[strs.length - 1];
    let notYet = 0, later = 0;
    for (let i = 0; i < n1; i++) if (first[i] !== '1') { notYet++; if (last[i] === '1') later++; }
    log(`        of the ${notYet} seeds that had not learned it at ${BUDGETS[0]} steps, ${later} had by ${BUDGETS[BUDGETS.length - 1]} steps (${pct(later, notYet)})`);
    const more = grab('fresh_first_' + act).map((p) => p[0]).join(''), allFresh = first + more;
    const kF = count(allFresh, '1'), nF = allFresh.length;
    log(`        seeds ${FLO}..${FHI[act]} at ${BUDGETS[0]} steps: ${kF}/${nF} (${ci(kF, nF)}), blew up ${count(allFresh, 'x')}`);
    const firstBig = grab('budget_' + act).map((p) => p[0]).join(''), kAll = count(firstBig, '1') + kF;
    log(`        seeds 1..${FHI[act]} at ${BUDGETS[0]} steps: ${kAll}/${nF + firstBig.length} (${ci(kAll, nF + firstBig.length)})`);
    const per = []; const whole = firstBig + allFresh;
    for (let i = 0; i < whole.length; i += BIG) per.push(count(whole.slice(i, i + BIG), '1'));
    log(`        learned in each block of ${BIG} seeds, from seed 1: ${per.join(', ')}`);
  }

  log('\nTHE KICK TEST ON THE OPENING CELL, MANY SEEDS: spiral, tanh, 2 hidden layers of 4, rate 0.25, seeds 1..' + KS + '. At each step count the kick test');
  log('  is run at 0.6 times the ceiling (12 steps, nudge 1e-6). miss = |measured per-step factor - (1 - lr*lambda)|; wrong = the shrinks/grows label');
  log('  disagrees with the line; drift = relative change of lambda over the test itself.');
  {
    const kr = grab('kick').flat(), medv = (a) => median(a), n = kr.length;
    KSTAGES.forEach((st, si) => {
      const miss = kr.map((r) => r[si][0]), drift = kr.map((r) => r[si][1]), wrong = kr.reduce((a, r) => a + r[si][2], 0);
      log(`  step ${String(st).padStart(4)}: median miss ${medv(miss).toFixed(4)}, miss above 0.1 in ${miss.filter((x) => x > 0.1).length}/${n}, wrong label in ${wrong}/${n}, median drift ${(100 * medv(drift)).toFixed(1)}%`);
    });
    for (const si of quick ? [0] : [2, 3]) {
      const meds = []; for (let i = 0; i + 12 <= n; i += 12) meds.push(medv(kr.slice(i, i + 12).map((r) => r[si][0])));
      log(`  median miss over each block of 12 seeds, at ${KSTAGES[si]} steps: lowest ${Math.min(...meds).toFixed(4)}, median ${medv(meds).toFixed(4)}, highest ${Math.max(...meds).toFixed(4)} (${meds.length} blocks; seeds 1..12: ${meds[0].toFixed(4)})`);
    }
  }

  log('\nBELOW AND ABOVE THE LINE, MORE SEEDS: as above (rate = x times each seed\'s own starting ceiling), spiral, width 8, 2 hidden layers, ' + spec.steps + ' steps,');
  log(`  seeds 1..${RS}; learned / blew up out of ${RS}.`);
  for (const act of ['tanh', 'relu']) {
    let line = `  ${act.padEnd(5)}`;
    for (const x of RX) { const parts = grab('ratio_' + act + '_' + x); line += `  x${x}: ${parts.reduce((a, p) => a + p[0], 0)}/${parts.reduce((a, p) => a + p[1], 0)}`; }
    log(line);
  }

  log('\nROUNDING SENSITIVITY: every starting weight multiplied by 1 +- 1e-14 (random signs, a few dozen units in the last place), spiral, tanh/ReLU,');
  log(`  2 hidden layers, ${spec.steps} steps, seeds 1..${PS}: how many seeds end with a different outcome (learned / not / blew up).`);
  for (const [k, w, lr] of PCELLS) {
    const f = grab('perturb_' + k + '_' + w + '_' + lr).reduce((a, b) => a + b, 0);
    log(`  ${k.replace('_', ' ')}, width ${w}, rate ${lr}: ${f} of ${PS} changed (${pct(f, PS)})`);
  }

  log(`\n(total ${((Date.now() - t0) / 1000).toFixed(0)} s on ${nW} workers)`);
  if (!quick) fs.writeFileSync(path.join(HERE, 'ensemble-output.txt'), out.join('\n') + '\n');
}
