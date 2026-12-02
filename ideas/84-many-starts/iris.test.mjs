// Tests for the real-data part: Fisher's irises (versicolor against virginica). From the repo root:
//   node --test ideas/84-many-starts/iris.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const NN = require('./nn.js');
const IRIS = require('./iris.js');

function solve(A, b) {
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
function leastSquares(d) {
  const m = d.inDim + 1, A = Array.from({ length: m }, () => new Array(m).fill(0)), rhs = new Array(m).fill(0);
  for (let i = 0; i < d.n; i++) { const x = [...d.X.subarray(d.inDim * i, d.inDim * i + d.inDim), 1]; for (let a = 0; a < m; a++) { rhs[a] += x[a] * d.y[i] / d.n; for (let b = 0; b < m; b++) A[a][b] += x[a] * x[b] / d.n; } }
  return solve(A, rhs);
}
function fisherDirection(d) {
  const k = d.inDim, mean = [new Array(k).fill(0), new Array(k).fill(0)], cnt = [0, 0];
  for (let i = 0; i < d.n; i++) { const c = d.y[i] > 0 ? 1 : 0; cnt[c]++; for (let a = 0; a < k; a++) mean[c][a] += d.X[k * i + a]; }
  for (let c = 0; c < 2; c++) for (let a = 0; a < k; a++) mean[c][a] /= cnt[c];
  const Sw = Array.from({ length: k }, () => new Array(k).fill(0));
  for (let i = 0; i < d.n; i++) { const c = d.y[i] > 0 ? 1 : 0; for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) Sw[a][b] += (d.X[k * i + a] - mean[c][a]) * (d.X[k * i + b] - mean[c][b]); }
  return solve(Sw, mean[1].map((v, a) => v - mean[0][a]));
}
const lsErrors = (d, w) => { let e = 0; for (let i = 0; i < d.n; i++) { let s = w[d.inDim]; for (let a = 0; a < d.inDim; a++) s += w[a] * d.X[d.inDim * i + a]; if ((s >= 0 ? 1 : -1) !== d.y[i]) e++; } return e; };

test('iris: 100 flowers, 50 per species, one decimal place, and the file is byte-for-byte what was checked', () => {
  assert.equal(IRIS.rows.length, 100);
  assert.equal(IRIS.rows.filter((r) => r[4] === 0).length, 50);
  for (const r of IRIS.rows) { assert.equal(r.length, 5); for (let k = 0; k < 4; k++) { assert.ok(Math.abs(r[k] * 10 - Math.round(r[k] * 10)) < 1e-9 && r[k] > 0.9 && r[k] < 8); } }
  const h = crypto.createHash('sha256').update(IRIS.rows.map((r) => r.join(',')).join('\n')).digest('hex');
  assert.equal(h, '629fb6e3cdb4451af1b459d5f7112cb1d2f6b912f4499700188223edb564dfe9');
});

test('iris: the species means are the published ones (versicolor 5.936 2.770 4.260 1.326, virginica 6.588 2.974 5.552 2.026)', () => {
  // The means are as listed in arXiv:2309.04774 (a secondary source that tabulates Fisher's data); Fisher's own table could not
  // be opened from the build environment, so this is a check against a published summary of the data, not against the 1936 print.
  const want = [[5.936, 2.770, 4.260, 1.326], [6.588, 2.974, 5.552, 2.026]];
  for (const c of [0, 1]) {
    const rows = IRIS.rows.filter((r) => r[4] === c);
    for (let k = 0; k < 4; k++) assert.ok(Math.abs(rows.reduce((s, r) => s + r[k], 0) / 50 - want[c][k]) < 1e-9, `class ${c} column ${k}`);
  }
});

test('[exact, real data] gradient descent on a model with no hidden layer reaches the least-squares line, which is Fisher\'s discriminant direction', () => {
  for (const [label, d, want] of [['4 inputs', NN.irisData4d(), 3], ['2 inputs', NN.irisData2d(), 6]]) {
    const w = leastSquares(d), fd = fisherDirection(d);
    // two classes of equal size: the least-squares direction is Fisher's linear discriminant direction
    const lw = w.slice(0, d.inDim), dot = lw.reduce((s, v, a) => s + v * fd[a], 0);
    assert.ok(Math.abs(dot / (Math.hypot(...lw) * Math.hypot(...fd)) - 1) < 1e-12, `${label}: cosine ${dot / (Math.hypot(...lw) * Math.hypot(...fd))}`);
    // the network with depth 0, trained by backprop and gradient descent, arrives at the same weights
    const net = NN.create({ inDim: d.inDim, width: 1, depth: 0, act: 'tanh', seed: 1 }); net.p.fill(0);
    const sh = NN.sharpness(net, d.X, d.y, d.n, { steps: 12 }), g = new Float64Array(net.p.length);
    for (let k = 0; k < 40000; k++) { NN.lossGrad(net, d.X, d.y, d.n, g); for (let i = 0; i < g.length; i++) net.p[i] -= g[i] / sh.lambda; }
    for (let i = 0; i < w.length; i++) assert.ok(Math.abs(net.p[i] - w[i]) < 1e-6, `${label} weight ${i}: ${net.p[i]} vs ${w[i]}`);
    assert.equal(lsErrors(d, w), want, `${label}: errors of the least-squares line on the 100 flowers`);
  }
});

test('[seeded, real data] a one-hidden-layer network on the irises: accuracy over 12 seeds (pinned)', () => {
  const res = {};
  for (const [label, d] of [['4 inputs', NN.irisData4d()], ['2 inputs', NN.irisData2d()]]) {
    const accs = [];
    for (let seed = 1; seed <= 12; seed++) {
      const r = NN.trainRun({ data: d, test: null, width: 4, depth: 1, act: 'tanh', lr: 0.1, steps: 3000, seed });
      assert.ok(!r.diverged); accs.push(r.trainAcc);
    }
    res[label] = [Math.min(...accs), Math.max(...accs)];
  }
  console.log('    iris, width 4, tanh, 3000 steps of lr 0.1, 12 seeds, train accuracy (min, max):', JSON.stringify(res));
  assert.ok(res['4 inputs'][0] >= 0.97, '4 inputs: every seed reaches 97% (the least-squares line makes 3 errors in 100)');
  assert.ok(res['2 inputs'][0] >= 0.93, '2 inputs: every seed reaches 93% (the least-squares line makes 6 errors in 100)');
});
