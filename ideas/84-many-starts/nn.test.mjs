// Tests for nn.js. Node built-ins only. From the repo root:  node --test ideas/84-many-starts/*.test.mjs
// Each test says what it supports. The longer many-seed runs live in ensemble.mjs, not here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const NN = require('./nn.js');
const SRC = fs.readFileSync(path.join(HERE, 'nn.js'), 'utf8');

const ACTS = ['tanh', 'relu', 'sigmoid'];
const maxAbs = (a) => { let m = 0; for (const x of a) m = Math.max(m, Math.abs(x)); return m; };

// ================================================================= the arithmetic is the language's, not the machine's
test('own exp, tanh, sigmoid, sin, cos agree with the built-ins to the stated tolerances', () => {
  let me = 0, mt = 0, ms = 0, ms2 = 0, mc = 0;
  for (let x = -50; x <= 50; x += 0.00731) {
    me = Math.max(me, Math.abs(NN.exp(x) / Math.exp(x) - 1));
    mt = Math.max(mt, Math.abs(NN.tanh(x) - Math.tanh(x)));
    ms2 = Math.max(ms2, Math.abs(NN.sigmoid(x) - 1 / (1 + Math.exp(-x))));
  }
  for (let x = -40; x <= 40; x += 0.00517) {
    ms = Math.max(ms, Math.abs(NN.sin(x) - Math.sin(x)));
    mc = Math.max(mc, Math.abs(NN.cos(x) - Math.cos(x)));
  }
  assert.ok(me < 1e-14, `exp relative error ${me}`);
  assert.ok(mt < 1e-14, `tanh error ${mt}`);
  assert.ok(ms2 < 1e-14, `sigmoid error ${ms2}`);
  assert.ok(ms < 1e-13 && mc < 1e-13, `sin/cos error ${ms} ${mc}`);
  // the limits the model relies on
  assert.equal(NN.tanh(0), 0); assert.equal(NN.tanh(30), 1); assert.equal(NN.tanh(-30), -1);
  assert.equal(NN.sigmoid(-100), 0); assert.equal(NN.sigmoid(100), 1);
  assert.ok(Number.isFinite(NN.exp(700)) && NN.exp(-800) === 0 && NN.exp(800) === Infinity);
});

test('the model part of nn.js never calls Math.random or a built-in transcendental function', () => {
  const model = SRC.slice(0, SRC.indexOf('// ------------------------------------------------------------------ colour and the display governor'));
  const code = model.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const banned = code.match(/Math\.(random|exp|expm1|log|log1p|log2|log10|pow|tanh|sinh|cosh|sin|cos|tan|asin|acos|atan|atan2|hypot|cbrt)\b/g);
  assert.equal(banned, null, 'found ' + banned);
  // only floor, round, abs, min, max, sqrt, imul are used: all exact
  const used = new Set(code.match(/Math\.[a-zA-Z0-9]+/g));
  for (const u of used) assert.ok(['Math.floor', 'Math.round', 'Math.abs', 'Math.min', 'Math.max', 'Math.sqrt', 'Math.imul', 'Math.apply'].includes(u), u);
});

test('the seeded generator is reproducible, uniform and has unit-variance normal deviates', () => {
  const a = NN.rng(5), b = NN.rng(5), c = NN.rng(6);
  let same = true, diff = false;
  for (let i = 0; i < 100; i++) { const x = a.u(), y = b.u(), z = c.u(); if (x !== y) same = false; if (x !== z) diff = true; }
  assert.ok(same && diff);
  const r = NN.rng(99); let s = 0, s2 = 0, lo = 1, hi = 0; const n = 200000;
  for (let i = 0; i < n; i++) { const u = r.u(); lo = Math.min(lo, u); hi = Math.max(hi, u); s += u; s2 += u * u; }
  assert.ok(lo >= 0 && hi < 1);
  assert.ok(Math.abs(s / n - 0.5) < 0.003 && Math.abs(s2 / n - 1 / 3) < 0.003);
  const g = NN.rng(7); let m = 0, v = 0;
  for (let i = 0; i < n; i++) { const x = g.g(); m += x; v += x * x; }
  assert.ok(Math.abs(m / n) < 0.01 && Math.abs(v / n - 1) < 0.01, `mean ${m / n} var ${v / n}`);
  // pinned values: if the generator changes, every bundled number changes with it
  const p = NN.rng(42);
  assert.deepEqual([p.u(), p.u(), p.g()], [0.3354903825093061, 0.33508564811199903, 1.0579724332783371]);
});

test('same seed and settings give the same bits (pinned reference runs); another seed does not', () => {
  const ref = { tanh: '6601aed4be9e6da3', relu: 'd97bf9b8ca0cbd47', sigmoid: 'ff1aa987d8fddf5a' };
  for (const act of ACTS) {
    const cfg = { dataset: 'spiral', n: 100, dataSeed: 3, width: 5, depth: 2, act, lr: 0.3, steps: 200, seed: 7 };
    const a = NN.trainRun(cfg), b = NN.trainRun(cfg);
    assert.equal(NN.fingerprint(a.net), NN.fingerprint(b.net));
    assert.equal(NN.fingerprint(a.net), ref[act], act);
    assert.notEqual(NN.fingerprint(NN.trainRun({ ...cfg, seed: 8 }).net), ref[act]);
  }
});

// ================================================================= the gradient is the gradient
test('backprop matches central finite differences on every activation, depth and width tried (tolerance 1e-6)', () => {
  let worst = 0, n = 0;
  for (const act of ACTS) for (const depth of [1, 2, 3, 4]) for (const width of [1, 3, 7]) for (const ds of ['spiral', 'xor']) {
    const d = NN.makeData(ds, 30, 4);
    const net = NN.create({ width, depth, act, seed: 11 + depth + width });
    for (const row of NN.gradCheck(net, d.X, d.y, 30, 14, 5)) { worst = Math.max(worst, row.err); n++; }
  }
  assert.equal(n, 858, 'the page and README quote 858 weights');
  assert.ok(worst < 1e-6, `worst scaled error ${worst} over ${n} weights`);
  console.log(`    gradient check: ${n} weights, largest scaled error ${worst.toExponential(2)}`);
});

test('the mean of the per-point gradients (traceOne, written separately) equals the batch gradient', () => {
  for (const act of ACTS) {
    const d = NN.makeData('moons', 40, 2), net = NN.create({ width: 4, depth: 3, act, seed: 5 });
    const g = new Float64Array(net.p.length); const loss = NN.lossGrad(net, d.X, d.y, 40, g);
    const acc = new Float64Array(net.p.length); let ls = 0;
    for (let i = 0; i < 40; i++) { const t = NN.traceOne(net, [d.X[2 * i], d.X[2 * i + 1]], d.y[i]); for (let k = 0; k < acc.length; k++) acc[k] += t.gw[k] / 40; ls += t.loss / 40; }
    for (let k = 0; k < acc.length; k++) assert.ok(Math.abs(acc[k] - g[k]) < 1e-14, `${act} ${k}`);
    assert.ok(Math.abs(ls - loss) < 1e-14);
  }
});

test('the Hessian-vector product is exact: equals finite differences, is symmetric, and equals the known matrix for a linear model', () => {
  for (const act of ACTS) for (const [w, dp] of [[4, 1], [3, 2], [3, 3]]) {
    const d = NN.makeData('spiral', 50, 1), net = NN.create({ width: w, depth: dp, act, seed: 3 }), n = net.p.length;
    const r = NN.rng(9), u = new Float64Array(n), v = new Float64Array(n);
    for (let i = 0; i < n; i++) { u[i] = r.g(); v[i] = r.g(); }
    const hu = new Float64Array(n), hv = new Float64Array(n), fd = new Float64Array(n);
    NN.hvp(net, d.X, d.y, 50, u, hu); NN.hvp(net, d.X, d.y, 50, v, hv); NN.hvpFD(net, d.X, d.y, 50, u, fd, 1e-5);
    let dmax = 0; for (let i = 0; i < n; i++) dmax = Math.max(dmax, Math.abs(hu[i] - fd[i]));
    assert.ok(dmax < 1e-7 * Math.max(1, maxAbs(hu)), `${act} exact vs FD ${dmax}`);
    let a = 0, b = 0; for (let i = 0; i < n; i++) { a += v[i] * hu[i]; b += u[i] * hv[i]; }
    assert.ok(Math.abs(a - b) < 1e-12 * Math.max(1, Math.abs(a)), `${act} symmetry ${a} ${b}`);
  }
  // a linear model f = w.x + b has H = (1/N) sum [x;1][x;1]^T exactly
  const d = NN.makeData('moons', 40, 2), net = NN.create({ width: 1, depth: 0, act: 'tanh', seed: 1 });
  assert.deepEqual(net.sizes, [2, 1]);
  const H = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 40; i++) { const x = [d.X[2 * i], d.X[2 * i + 1], 1]; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) H[a][b] += x[a] * x[b] / 40; }
  for (let c = 0; c < 3; c++) {
    const e = new Float64Array(3); e[c] = 1; const out = new Float64Array(3);
    NN.hvp(net, d.X, d.y, 40, e, out);
    for (let a = 0; a < 3; a++) assert.ok(Math.abs(out[a] - H[a][c]) < 1e-15, `H[${a}][${c}]`);
  }
});

test('Jacobi and Lanczos find the eigenvalues of matrices whose spectrum is known', () => {
  const k = 8, r = NN.rng(3), lam = [], A = [];
  for (let i = 0; i < k; i++) lam.push(i === 3 ? 9.5 : r.u() * 5 - 2);
  // A = Q diag(lam) Q^T with Q a product of Givens rotations
  let Q = []; for (let i = 0; i < k; i++) { Q.push(new Float64Array(k)); Q[i][i] = 1; }
  for (let s = 0; s < 30; s++) { const p = r.int(k), q = (p + 1 + r.int(k - 1)) % k, th = r.u() * 6.28, c = Math.cos(th), sn = Math.sin(th); for (let i = 0; i < k; i++) { const a = Q[i][p], b = Q[i][q]; Q[i][p] = c * a - sn * b; Q[i][q] = sn * a + c * b; } }
  for (let i = 0; i < k; i++) { A.push(new Float64Array(k)); for (let j = 0; j < k; j++) { let s = 0; for (let m = 0; m < k; m++) s += Q[i][m] * lam[m] * Q[j][m]; A[i][j] = s; } }
  const eg = NN.jacobiEig(A.map((row) => new Float64Array(row)), k);
  assert.deepEqual([...eg.vals].sort((a, b) => a - b).map((x) => +x.toFixed(10)), [...lam].sort((a, b) => a - b).map((x) => +x.toFixed(10)));
  const res = NN.lanczos((v, out) => { for (let i = 0; i < k; i++) { let s = 0; for (let j = 0; j < k; j++) s += A[i][j] * v[j]; out[i] = s; } }, k, 8, 1);
  assert.ok(Math.abs(res.lambda - 9.5) < 1e-10 && res.resid < 1e-9, `${res.lambda} ${res.resid}`);
  // also when the largest-magnitude eigenvalue is negative: Lanczos reports the algebraically largest
  const B = A.map((row, i) => Float64Array.from(row, (x, j) => x - (i === j ? 12 : 0)));
  const res2 = NN.lanczos((v, out) => { for (let i = 0; i < k; i++) { let s = 0; for (let j = 0; j < k; j++) s += B[i][j] * v[j]; out[i] = s; } }, k, 8, 1);
  assert.ok(Math.abs(res2.lambda - (9.5 - 12)) < 1e-10, `${res2.lambda}`);
});

test('the sharpness (Lanczos on the exact Hessian-vector product) equals the largest eigenvalue of the full Hessian', () => {
  for (const act of ACTS) {
    const d = NN.makeData('circles', 40, 1), net = NN.create({ width: 3, depth: 2, act, seed: 6 }), n = net.p.length;
    const H = [];
    for (let c = 0; c < n; c++) { const e = new Float64Array(n); e[c] = 1; const o = new Float64Array(n); NN.hvp(net, d.X, d.y, 40, e, o); H.push(Float64Array.from(o)); }
    const eg = NN.jacobiEig(H.map((row) => Float64Array.from(row)), n);
    const top = Math.max(...eg.vals);
    const sh = NN.sharpness(net, d.X, d.y, 40, { steps: 30 });
    assert.ok(Math.abs(sh.lambda - top) < 1e-8 * Math.max(1, top), `${act}: lanczos ${sh.lambda} dense ${top}`);
  }
});

// ================================================================= (1) exactly solvable: the quadratic, and XOR
function solveLinear(A, b) { // Gaussian elimination with partial pivoting
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x;
}
function linearModelParts(d) { // normal equations of the loss 1/(2N) sum (w.x + b - y)^2
  const m = d.inDim + 1, A = Array.from({ length: m }, () => new Array(m).fill(0)), rhs = new Array(m).fill(0);
  for (let i = 0; i < d.n; i++) { const x = [...d.X.subarray(d.inDim * i, d.inDim * i + d.inDim), 1]; for (let a = 0; a < m; a++) { rhs[a] += x[a] * d.y[i] / d.n; for (let b = 0; b < m; b++) A[a][b] += x[a] * x[b] / d.n; } }
  return { A, rhs };
}

test('[quadratic] a linear model trained by gradient descent reaches the normal-equation solution', () => {
  for (const ds of ['circles', 'moons', 'xor']) {
    const d = NN.makeData(ds, 60, 2), { A, rhs } = linearModelParts(d);
    const exact = solveLinear(A, rhs);
    const net = NN.create({ width: 1, depth: 0, act: 'tanh', seed: 1 }); net.p.fill(0);
    const lam = Math.max(...NN.jacobiEig(A.map((r) => Float64Array.from(r)), 3).vals);
    const g = new Float64Array(3);
    for (let k = 0; k < 20000; k++) { NN.lossGrad(net, d.X, d.y, 60, g); for (let i = 0; i < 3; i++) net.p[i] -= (1 / lam) * g[i]; }
    // parameter order is weights then bias
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(net.p[i] - exact[i]) < 1e-9, `${ds} param ${i}: ${net.p[i]} vs ${exact[i]}`);
  }
});

test('[quadratic] gradient descent on a quadratic multiplies the sharpest-direction error by exactly 1 - lr*lambda: it converges iff lr < 2/lambda', () => {
  for (const ds of ['circles', 'moons', 'spiral']) {
    const d = NN.makeData(ds, 60, 3), { A, rhs } = linearModelParts(d);
    const exact = solveLinear(A, rhs);
    const eg = NN.jacobiEig(A.map((r) => Float64Array.from(r)), 3);
    let top = 0; for (let i = 1; i < 3; i++) if (eg.vals[i] > eg.vals[top]) top = i;
    const lam = eg.vals[top];
    const net0 = NN.create({ width: 1, depth: 0, act: 'tanh', seed: 1 });
    const sh = NN.sharpness(net0, d.X, d.y, 60, { steps: 10 });
    assert.ok(Math.abs(sh.lambda - lam) < 1e-10 * lam, `sharpness ${sh.lambda} vs eigenvalue ${lam}`);
    const dist = (net) => Math.hypot(net.p[0] - exact[0], net.p[1] - exact[1], net.p[2] - exact[2]);
    const run = (lr, steps) => {
      const net = NN.create({ width: 1, depth: 0, act: 'tanh', seed: 1 }); net.p.fill(0);
      for (let i = 0; i < 3; i++) net.p[i] = exact[i] + 1e-3 * eg.V.map((row) => row[top])[i]; // start on the sharpest direction
      const g = new Float64Array(3), e = [dist(net)];
      for (let k = 0; k < steps; k++) { NN.lossGrad(net, d.X, d.y, 60, g); for (let i = 0; i < 3; i++) net.p[i] -= lr * g[i]; e.push(dist(net)); }
      return e;
    };
    // per-step factor is exactly |1 - lr*lambda|
    for (const f of [0.3, 0.9, 1.2, 1.4]) {
      const lr = f * 2 / lam, e = run(lr, 6), want = Math.abs(1 - lr * lam);
      for (let k = 1; k <= 6; k++) assert.ok(Math.abs(e[k] / e[k - 1] - want) < 1e-9, `${ds} f=${f} step ${k}: ${e[k] / e[k - 1]} vs ${want}`);
    }
    // the threshold itself: 0.1% below 2/lambda the error shrinks, 0.1% above it grows, over 6000 steps
    const below = run((1 - 1e-3) * 2 / lam, 6000), above = run((1 + 1e-3) * 2 / lam, 6000), at = run(2 / lam, 6000);
    assert.ok(below[6000] < 1e-3 * below[0], `below: ${below[6000] / below[0]}`);
    assert.ok(above[6000] > 1e3 * above[0], `above: ${above[6000] / above[0]}`);
    assert.ok(Math.abs(at[6000] / at[0] - 1) < 1e-6, `at the limit it neither shrinks nor grows: ${at[6000] / at[0]}`);
  }
});

test('[quadratic, on a network] twin runs 1e-6 apart along the sharpest direction: gap multiplied by 1 - lr*lambda per step near a minimum', () => {
  // This is the page's own "kick test". The loss of a real network is only locally a quadratic, so the match is
  // approximate: the tolerance is stated per activation (ReLU has kinks, so its Hessian jumps where a unit switches).
  const tol = { tanh: 0.01, sigmoid: 0.01, relu: 0.08 };
  let worst = { tanh: 0, sigmoid: 0, relu: 0 }, signs = 0, signsOk = 0;
  const data = NN.makeData('moons', 100, 1);
  for (const act of ACTS) for (const seed of [1, 2, 3, 4]) {
    const net = NN.create({ width: 6, depth: 2, act, seed });
    NN.trainRun({ data, net, lr: 0.05, steps: 6000 });
    const sh = NN.sharpness(net, data.X, data.y, 100, { steps: 30 });
    const lim = 2 / sh.lambda;
    for (const f of [0.9, 1.1, 1.3]) {
      const k = NN.kick(net, data.X, data.y, 100, f * lim, 10, 1e-7, sh);
      const meas = []; for (let t = 1; t <= 8; t++) meas.push(k.proj[t + 1] / k.proj[t]);
      const m = meas.reduce((a, b) => a + b, 0) / meas.length;
      worst[act] = Math.max(worst[act], Math.abs(m - k.factor));
      signs++; if ((Math.abs(m) < 1) === (f < 1)) signsOk++;
    }
  }
  for (const act of ACTS) { assert.ok(worst[act] < tol[act], `${act}: factor off by ${worst[act]}`); }
  assert.equal(signsOk, signs, 'shrinks below the limit, grows above it, in every network tried');
  console.log(`    kick test, largest |measured - (1 - lr*lambda)| per step: tanh ${worst.tanh.toFixed(4)}, sigmoid ${worst.sigmoid.toFixed(4)}, relu ${worst.relu.toFixed(4)} (${signs} cases, direction right in ${signsOk})`);
});

test('[quadratic, on a network] the kick test away from a minimum: the line often fails, and the curvature drift (lamDrift) says when', () => {
  // The page lets you press the kick test at any point of a run. 1 - lr*lambda assumes the curvature stays put while the test
  // runs; NN.kick measures it again at the end of its own base run (lamDrift). Spiral and moons, tanh, 8 seeds each, at four
  // points of training, three rates each: 192 kicks.
  const stages = [0, 300, 1500, 6000], rows = [];
  for (const [ds, lr] of [['spiral', 0.25], ['moons', 0.05]]) {
    const data = NN.makeData(ds, 100, 1);
    for (let seed = 1; seed <= 8; seed++) {
      const R = NN.makeRunner({ data, test: null, width: 4, depth: 2, act: 'tanh', lr, steps: 6000, seed });
      let at = 0;
      for (const st of stages) {
        R.advance(st - at); at = st;
        const sh = NN.sharpness(R.net, data.X, data.y, 100, { steps: 30 }), lim = 2 / sh.lambda;
        for (const f of [0.6, 0.9, 1.1]) {
          const k = NN.kick(R.net, data.X, data.y, 100, f * lim, 12, 1e-6, sh), rs = [];
          for (let t = 1; t <= 8; t++) rs.push(k.proj[t + 1] / k.proj[t]);
          const meas = rs.reduce((a, b) => a + b, 0) / rs.length;
          rows.push({ st, drift: k.lamDrift, miss: Math.abs(meas - k.factor), wrong: (Math.abs(meas) < 1) !== (Math.abs(k.factor) < 1) });
        }
      }
    }
  }
  assert.equal(rows.length, 192);
  const med = (a) => { const b = a.map((r) => r.miss).sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
  const byStage = stages.map((st) => { const r = rows.filter((x) => x.st === st); return { wrong: r.filter((x) => x.wrong).length, med: med(r) }; });
  assert.deepEqual(byStage.map((x) => x.wrong), [18, 2, 1, 0], 'shrinks/grows label against the line, by step 0, 300, 1,500, 6,000 (48 kicks each)');
  assert.ok(byStage[0].med > 0.5 && byStage[1].med > 0.03 && byStage[1].med < 0.05 && byStage[3].med < 0.005, 'median miss ' + byStage.map((x) => x.med.toFixed(4)).join(', '));
  const near = rows.filter((r) => Math.abs(r.drift) <= 0.01), far = rows.filter((r) => !(Math.abs(r.drift) <= 0.01));
  assert.deepEqual([near.length, near.filter((r) => r.wrong).length, far.length, far.filter((r) => r.wrong).length], [75, 2, 117, 19]);
  assert.ok(med(near) < 0.0035 && med(far) > 0.1 && med(far) < 0.15, `median miss ${med(near)} within 1% and ${med(far)} beyond`);
  // and the cue is read off NN.kick itself: the curvature has moved by about 13% over the test at the start and by about 0.5% once trained
  const medDrift = stages.map((st) => { const d = rows.filter((x) => x.st === st).map((x) => Math.abs(x.drift)).sort((p, q) => p - q); return d[Math.floor(d.length / 2)]; });
  assert.ok(medDrift[0] > 0.1 && medDrift[1] > 0.02 && medDrift[1] < 0.05 && medDrift[2] < 0.01 && medDrift[3] < 0.01, 'median drift by stage ' + medDrift.map((x) => x.toFixed(4)));
  // the README and the page quote these counts
  const readme = fs.readFileSync(path.join(HERE, 'README.md'), 'utf8'), extras = fs.readFileSync(path.join(HERE, 'extras.js'), 'utf8');
  for (const t of ['18 of 48', '2 of 48', '1 of 48', '192 kicks', '75 kicks', '117 kicks', 'wrong in 2', 'wrong in 19', 'median curvature drift 13%, 3.2%, 0.5% and 0.5%']) assert.ok(readme.includes(t), 'README should say "' + t + '"');
  assert.ok(extras.includes('KICK_DRIFT') && extras.includes('lamDrift'), 'the page shows the cue');
  console.log(`    kick test at 0/300/1500/6000 steps: label against the line wrong ${byStage.map((x) => x.wrong).join('/')} of 48 each; curvature moved <= 1%: ${near.length} kicks, ${near.filter((r) => r.wrong).length} wrong; more: ${far.length} kicks, ${far.filter((r) => r.wrong).length} wrong`);
});

test('[quadratic, on a network] the kick-sweep rows of ensemble-output.txt are what the code computes (seeds 1 to 12 re-run), and the first seeds are the friendly end of the spread', async () => {
  // ensemble.mjs runs the kick test on the opening cell for seeds 1..240 at five points of training (0.6 times the ceiling) and prints, among
  // others, the median miss over each block of 12 seeds. Block one (seeds 1..12) is re-run here and must give the printed figures; the README
  // quotes them as the friendly end of the spread (the lowest of the 20 block medians at 3,000 steps, near the lowest at 1,500).
  const { kickCell, SPEC } = await import('./ensemble.mjs');
  const rows = kickCell(1, 12, [300, 750, 1500, 3000, 6000], 0.6, SPEC);
  assert.equal(rows.length, 12);
  const med = (a) => { const b = [...a].sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : 0.5 * (b[n / 2 - 1] + b[n / 2]); };
  const ens = fs.readFileSync(path.join(HERE, 'ensemble-output.txt'), 'utf8');
  for (const [si, st] of [[2, 1500], [3, 3000]]) {
    const m = new RegExp('at ' + st + ' steps: lowest ([\\d.]+), median ([\\d.]+), highest ([\\d.]+) \\(20 blocks; seeds 1\\.\\.12: ([\\d.]+)\\)').exec(ens);
    assert.ok(m, 'the report has the block line for ' + st + ' steps');
    assert.equal(med(rows.map((r) => r[si][0])).toFixed(4), m[4], `seeds 1..12 at ${st} steps`);
    assert.ok(+m[1] <= +m[4] && +m[4] <= +m[3] && +m[3] > 0.3, 'the other blocks reach far higher');
    if (st === 3000) assert.equal(m[4], m[1], 'seeds 1..12 are the lowest block at 3,000 steps');
  }
  // and the rows are well-formed: a miss, a drift, a 0/1 label, for every seed and stage
  for (const r of rows) for (const c of r) assert.ok(c.length === 3 && c[0] >= 0 && c[1] >= 0 && (c[2] === 0 || c[2] === 1));
  console.log(`    kick sweep, seeds 1..12: median miss at 1500 steps ${med(rows.map((r) => r[2][0])).toFixed(4)}, at 3000 steps ${med(rows.map((r) => r[3][0])).toFixed(4)}`);
});

test('[chaos] outcomes of single seeds at high rates hang on the last bit: a 1e-14 relative nudge to the starting weights changes some of them', async () => {
  // Same seed, same bits is what the page and the odds map rely on. This is why it is load-bearing: in a cell such as width 8,
  // rate 0.5 (edge of stability), moving every starting weight by about 1e-14 of itself flips the outcome of some seeds
  // (ensemble-output.txt has the rates: a few percent at the opening cell, more at higher rates). Seeds 5, 15 and 18 are
  // three of the seeds 1..24 that flip; seed 1 does not.
  const { perturbCell, SPEC } = await import('./ensemble.mjs');
  const m = SPEC.maps.find((x) => x.key === 'spiral_tanh');
  for (const seed of [5, 15, 18]) assert.equal(perturbCell(m, 8, 0.5, seed, seed, 1e-14), 1, `seed ${seed} changes outcome under a 1e-14 nudge`);
  assert.equal(perturbCell(m, 8, 0.5, 1, 1, 1e-14), 0, 'seed 1 does not');
});

test('[exact] XOR with two ReLU hidden units has an exact solution with loss 0 and gradient 0', () => {
  const X = new Float64Array([1, 1, -1, -1, 1, -1, -1, 1]), y = new Float64Array([-1, -1, 1, 1]);
  const net = NN.xorExact(1), g = new Float64Array(net.p.length);
  assert.equal(net.sizes.join(), '2,2,1');
  assert.equal(NN.lossGrad(net, X, y, 4, g), 0);
  assert.deepEqual([...NN.forward(net, X, 4)], [-1, -1, 1, 1]);
  for (const x of g) assert.equal(x, 0);
  // the network of the page: the same two units, scaled to the four cluster centres (+-0.55) of the XOR data set
  const c = NN.xorExact(0.55), cx = new Float64Array([0.55, 0.55, -0.55, -0.55, 0.55, -0.55, -0.55, 0.55]);
  assert.ok(NN.lossOnly(c, cx, y, 4) < 1e-28);
  const blobs = NN.makeData('xor', 400, 5);
  assert.ok(NN.accuracy(c, blobs.X, blobs.y, 400) >= 0.99, 'the exact solution classifies the blobs (all but a point or two in the overlap)');
});

test('[exact, seeded] XOR from random starts: how often two hidden units find it (pinned, 60 seeds)', () => {
  const X = new Float64Array([1, 1, -1, -1, 1, -1, -1, 1]), y = new Float64Array([-1, -1, 1, 1]);
  const out = {};
  for (const act of ['relu', 'tanh']) for (const w of [2, 4]) {
    let k = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const r = NN.trainRun({ data: { X, y, n: 4, inDim: 2 }, test: null, width: w, depth: 1, act, lr: 0.05, steps: 5000, seed });
      if (!r.diverged && r.finalLoss < 1e-6) k++;
    }
    out[act + w] = k;
  }
  console.log('    XOR corners reaching loss < 1e-6 in 5000 steps, of 60 seeds:', JSON.stringify(out));
  assert.deepEqual(out, XOR_PINNED);
});
const XOR_PINNED = { relu2: 23, relu4: 55, tanh2: 55, tanh4: 60 };

// ================================================================= (2) convergence: halve the learning rate
function gdTo(net, d, eta, T) {
  const m = NN.clone(net), g = new Float64Array(m.p.length), K = Math.round(T / eta);
  for (let k = 0; k < K; k++) { NN.lossGrad(m, d.X, d.y, d.n, g); for (let i = 0; i < m.p.length; i++) m.p[i] -= eta * g[i]; }
  return m;
}
test('[convergence] halving the learning rate halves the distance to the gradient-flow limit (tanh and sigmoid), over a fixed time', () => {
  const d = NN.makeData('moons', 60, 1), T = 2;
  for (const act of ['tanh', 'sigmoid']) {
    const net = NN.create({ width: 5, depth: 2, act, seed: 2 });
    const ref = NN.flow(net, d.X, d.y, 60, T, T / 2000), ref2 = NN.flow(net, d.X, d.y, 60, T, T / 4000);
    let self = 0; for (let i = 0; i < ref.p.length; i++) self = Math.max(self, Math.abs(ref.p[i] - ref2.p[i]));
    assert.ok(self < 1e-12, `the Runge-Kutta reference is converged: ${self}`);
    const Lref = NN.lossOnly(ref, d.X, d.y, 60);
    let prevW = null, prevL = null; const ratios = [];
    for (const eta of [0.1, 0.05, 0.025, 0.0125, 0.00625]) {
      const g = gdTo(net, d, eta, T); let wd = 0; for (let i = 0; i < g.p.length; i++) wd = Math.max(wd, Math.abs(g.p[i] - ref.p[i]));
      const dL = Math.abs(NN.lossOnly(g, d.X, d.y, 60) - Lref);
      if (prevW !== null) { ratios.push([prevW / wd, prevL / dL]); assert.ok(prevW / wd > 1.95 && prevW / wd < 2.1, `${act} weights ratio ${prevW / wd}`); assert.ok(prevL / dL > 1.8 && prevL / dL < 3.5, `${act} loss ratio ${prevL / dL}`); }
      prevW = wd; prevL = dL;
    }
    console.log(`    ${act}: error ratios on halving eta (weights, loss): ${ratios.map((r) => r.map((x) => x.toFixed(2)).join('/')).join('  ')}`);
  }
});

test('[convergence] ReLU: the error shrinks in proportion to the learning rate, less smoothly (kinks)', () => {
  const d = NN.makeData('moons', 60, 1), T = 2, net = NN.create({ width: 5, depth: 2, act: 'relu', seed: 2 });
  const ref = NN.flow(net, d.X, d.y, 60, T, T / 4000);
  const err = (eta) => { const g = gdTo(net, d, eta, T); let wd = 0; for (let i = 0; i < g.p.length; i++) wd = Math.max(wd, Math.abs(g.p[i] - ref.p[i])); return wd; };
  const e1 = err(0.2), e2 = err(0.025);
  assert.ok(e1 / e2 > 3.5, `error fell ${e1 / e2}-fold for an 8-fold smaller step (first order would be 8)`);
});

// ================================================================= (3) conserved or bounded quantities
test('[conserved] under gradient flow, every ReLU neuron keeps |in|^2 - |out|^2 (tanh does not); with step eta the drift is proportional to eta', () => {
  const d = NN.makeData('moons', 60, 1), T = 2;
  const drift = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
  const net = NN.create({ width: 5, depth: 2, act: 'relu', seed: 2 }), b0 = NN.neuronBalances(net);
  assert.equal(b0.length, 10);
  const fl = NN.flow(net, d.X, d.y, 60, T, T / 1000);
  const dFlow = drift(b0, NN.neuronBalances(fl));
  assert.ok(dFlow < 1e-7, `flow drift ${dFlow}`);
  let prev = null;
  for (const eta of [0.1, 0.05, 0.025]) { const dd = drift(b0, NN.neuronBalances(gdTo(net, d, eta, T))); if (prev) assert.ok(prev / dd > 1.9 && prev / dd < 2.1, `ratio ${prev / dd}`); prev = dd; }
  const tnet = NN.create({ width: 5, depth: 2, act: 'tanh', seed: 2 });
  const dT = drift(NN.neuronBalances(tnet), NN.neuronBalances(NN.flow(tnet, d.X, d.y, 60, T, T / 1000)));
  assert.ok(dT > 1e-2, `the control: tanh balances are not conserved (${dT})`);
  console.log(`    ReLU balance drift: flow ${dFlow.toExponential(1)}, GD eta=0.025 ${prev.toExponential(2)} (halves with eta); tanh control ${dT.toFixed(3)}`);
});

test('[bounded] a small step lowers the loss by lr|g|^2 - lr^2 g.Hg/2 (second order, exact Hessian), and never raises it at lr 0.02', () => {
  let rises = 0, runs = 0, worst1 = 0, worst2 = 0, cases = 0;
  const d = NN.makeData('spiral', 60, 1);
  for (const act of ACTS) for (let seed = 1; seed <= 10; seed++) {
    const net = NN.create({ width: 6, depth: 2, act, seed }), g = new Float64Array(net.p.length), hg = new Float64Array(net.p.length);
    let prev = Infinity;
    for (let k = 0; k < 600; k++) {
      const loss = NN.lossGrad(net, d.X, d.y, 60, g);
      if (loss > prev + 1e-12) rises++;
      prev = loss;
      if (k % 60 === 0) {
        let g2 = 0; for (const x of g) g2 += x * x;
        if (g2 > 1e-6) {
          NN.hvp(net, d.X, d.y, 60, g, hg); let ghg = 0; for (let i = 0; i < g.length; i++) ghg += g[i] * hg[i];
          const probe = NN.clone(net), lr = 1e-4;
          for (let i = 0; i < g.length; i++) probe.p[i] -= lr * g[i];
          const drop = loss - NN.lossOnly(probe, d.X, d.y, 60);
          worst1 = Math.max(worst1, Math.abs(drop / (lr * g2) - 1));              // first order
          worst2 = Math.max(worst2, Math.abs(drop - (lr * g2 - 0.5 * lr * lr * ghg)) / (lr * g2)); // second order
          cases++;
        }
      }
      for (let i = 0; i < g.length; i++) net.p[i] -= 0.02 * g[i];
    }
    runs++;
  }
  assert.equal(rises, 0, 'the loss never rose in any of the ' + runs + ' runs at lr 0.02');
  assert.ok(worst1 < 0.01, `first order off by ${worst1}`);
  assert.ok(worst2 < 1e-4, `second order off by ${worst2}`);
  console.log(`    ${cases} points: loss drop vs lr*|g|^2 within ${(100 * worst1).toFixed(2)}% at lr 1e-4 (second-order formula within ${worst2.toExponential(1)} of it); no rise in ${runs} runs of 600 steps at lr 0.02`);
});

test('[bounded] every control at every extreme: no NaN, and a blow-up is flagged, never silent', () => {
  let n = 0, flagged = 0;
  for (const ds of ['spiral', 'circles']) {
    const d = NN.makeData(ds, 60, 1);
    for (const act of ACTS) for (let depth = 1; depth <= 4; depth++) for (const width of [1, 2, 5, 12]) for (const lr of [1e-4, 0.1, 1, 10, 1e3, 1e8]) {
      const r = NN.trainRun({ data: d, test: null, width, depth, act, lr, steps: 80, seed: 3 });
      n++;
      assert.ok(!Number.isNaN(r.finalLoss), `NaN loss: ${ds} ${act} d${depth} w${width} lr${lr}`);
      if (r.diverged) { flagged++; assert.ok(r.finalLoss === Infinity && r.divStep >= 0); }
      else { assert.ok(Number.isFinite(r.finalLoss) && r.finalLoss < NN.DIVERGED_LOSS); for (const x of r.net.p) assert.ok(Number.isFinite(x)); }
    }
  }
  console.log(`    ${n} settings swept; ${flagged} flagged as diverged, the rest finite`);
});

// WCAG-style count: a flash is a pair of opposing relative-luminance changes of at least 0.1, the darker state below 0.8.
function maxFlashesPerSecond(lum, fps) {
  const legs = []; let ext = lum[0], dir = 0;
  for (let i = 1; i < lum.length; i++) {
    const L = lum[i];
    if (dir === 0) { if (Math.abs(L - ext) >= 0.1) { dir = L > ext ? 1 : -1; legs.push(i / fps); ext = L; } }
    else if (dir === 1) { if (L > ext) ext = L; else if (ext - L >= 0.1) { dir = -1; legs.push(i / fps); ext = L; } }
    else { if (L < ext) ext = L; else if (L - ext >= 0.1) { dir = 1; legs.push(i / fps); ext = L; } }
  }
  let best = 0, j = 0;
  for (let i = 0; i < legs.length; i++) { while (legs[i] - legs[j] >= 1) j++; best = Math.max(best, (i - j + 1) / 2); }
  return best;
}
function governed(theme, f, frames, fps) {
  const dt = 1 / fps, disp = new Float64Array([0]), tgt = new Float64Array(1), lum = [], raw = [];
  for (let k = 0; k < frames; k++) {
    tgt[0] = f(k);
    NN.govStep(disp, tgt, dt, NN.GOV.tau, NN.GOV.maxRate);
    lum.push(NN.relLuminance(NN.colorAt(theme, disp[0]))); raw.push(NN.relLuminance(NN.colorAt(theme, tgt[0])));
  }
  return { guarded: maxFlashesPerSecond(lum, fps), unguarded: maxFlashesPerSecond(raw, fps) };
}

test('[bounded] colour field: the governor cuts flashing from about 30 a second to at most 2.5 in everything tried (a search, not a proof)', () => {
  const fps = 60;
  // 1. the first set of adversaries: a target switching between the extremes at several rates, at random, and mid-scale
  const inputs = {
    'every frame': (k) => (k % 2 ? 1.6 : -1.6),
    '10 Hz': (k) => (Math.floor(k / 3) % 2 ? 1.6 : -1.6),
    '4 Hz': (k) => (Math.floor(k / 7.5) % 2 ? 1.6 : -1.6),
    '2 Hz': (k) => (Math.floor(k / 15) % 2 ? 1.6 : -1.6),
    '1 Hz': (k) => (Math.floor(k / 30) % 2 ? 1.6 : -1.6),
    'random': (() => { const r = NN.rng(4); return () => (r.u() < 0.5 ? 1.6 : -1.6); })(),
    'between 0 and 1.6': (k) => (Math.floor(k / 4) % 2 ? 1.6 : 0),
    'in the middle': (k) => (Math.floor(k / 5) % 2 ? 0.7 : -0.7)
  };
  let worstFirst = 0, worstUnguarded = 0;
  for (const theme of ['dark', 'light']) for (const f of Object.values(inputs)) {
    const r = governed(theme, f, fps * 30, fps);
    worstFirst = Math.max(worstFirst, r.guarded); worstUnguarded = Math.max(worstUnguarded, r.unguarded);
  }
  assert.equal(worstFirst, 1.5, 'the first set of adversaries gives 1.5');
  assert.ok(worstUnguarded > 3, 'the counter is not vacuous: the same inputs unguarded flash ' + worstUnguarded + ' times a second');
  // 2. a wider search: a target switching between any two levels on a grid of 0.2 over the whole scale, at every half-period from
  // 1 to 40 frames. The first set missed this: the palette is steepest near the top of the scale, so a small, fast move there
  // is the worst case, and the old claim of "at most twice a second" was false.
  const lv = []; for (let k = 0; k <= 16; k++) lv.push(Math.round((-1.6 + 0.2 * k) * 10) / 10);
  let worst = 0, at = null, n = 0;
  for (const theme of ['dark', 'light']) for (let a = 0; a < lv.length; a++) for (let b = a + 1; b < lv.length; b++) for (let p = 1; p <= 40; p++) {
    const r = governed(theme, (k) => (Math.floor(k / p) % 2 ? lv[b] : lv[a]), fps * 20, fps);
    n++; if (r.guarded > worst) { worst = r.guarded; at = `${theme}, ${lv[a]} to ${lv[b]}, half-period ${p} frames`; }
  }
  assert.ok(worst > 2, 'a search finds more than twice a second (' + worst + ' at ' + at + '), so "never more than twice a second" is not a claim to make');
  assert.equal(worst, 2.5, 'largest found; update the README and the page text if the governor changes');
  assert.ok(worst < 3, 'and it stays under three a second, the WCAG limit, in everything tried');
  const readme = fs.readFileSync(path.join(HERE, 'README.md'), 'utf8');
  assert.match(readme, /largest (?:count )?found[^.]*2\.5 (?:flashes )?a second/i, 'README quotes the largest count found');
  for (const line of readme.split('\n')) if (/more than twice a second/i.test(line)) assert.match(line, /false|wrong|retract/i, 'README may mention the old claim only to retract it: ' + line.slice(0, 80));
  console.log(`    first adversaries: ${worstFirst} a second (unguarded ${worstUnguarded}); search over ${n} two-level inputs: ${worst} at ${at}`);
});

test('the Wilson interval has the textbook values and brackets the proportion', () => {
  const near = (a, b) => Math.abs(a - b) < 5e-4;
  const [a, b] = NN.wilson(5, 10); assert.ok(near(a, 0.2366) && near(b, 0.7634), `${a} ${b}`);
  const [c, d] = NN.wilson(0, 10); assert.ok(near(c, 0) && near(d, 0.2775), `${c} ${d}`);
  const [e, f] = NN.wilson(10, 10); assert.ok(near(e, 0.7225) && near(f, 1), `${e} ${f}`);
  for (let k = 0; k <= 40; k += 4) { const [lo, hi] = NN.wilson(k, 40); assert.ok(lo <= k / 40 && k / 40 <= hi); }
});

test('data sets: balanced classes, inside the picture, and the same points for the same seed', () => {
  for (const name of ['circles', 'moons', 'spiral', 'xor']) {
    const a = NN.makeData(name, 100, 1), b = NN.makeData(name, 100, 1), c = NN.makeData(name, 100, 2);
    assert.deepEqual([...a.X], [...b.X]); assert.notDeepEqual([...a.X], [...c.X]);
    assert.equal([...a.y].filter((v) => v === 1).length, 50);
    for (const v of a.X) assert.ok(Math.abs(v) < 1.3, `${name} point outside the plane: ${v}`);
  }
});

test('the odds map shipped with the page is what this code computes (six cells re-run and compared character for character)', async () => {
  const { cell, SPEC } = await import('./ensemble.mjs');
  const src = fs.readFileSync(path.join(HERE, 'odds.js'), 'utf8');
  const O = JSON.parse(src.slice(src.indexOf('window.ODDS = ') + 14, src.lastIndexOf(';')));
  assert.equal(O.steps, SPEC.steps); assert.equal(O.seeds, SPEC.seeds); assert.equal(O.n, SPEC.n);
  const picks = [['spiral_tanh', 2, 3], ['spiral_tanh', 4, 4], ['spiral_relu', 3, 2], ['moons_tanh', 1, 4], ['circles_tanh', 0, 3], ['spiral_tanh', 7, 5]];
  for (const [key, wi, li] of picks) {
    const m = SPEC.maps.find((x) => x.key === key);
    assert.equal(cell(m, O.maps[key].widths[wi], O.maps[key].lrs[li], O.seeds), O.maps[key].cells[wi][li], `${key} width ${O.maps[key].widths[wi]} lr ${O.maps[key].lrs[li]}`);
  }
  assert.equal(Object.keys(O.maps).length, 4);
});
