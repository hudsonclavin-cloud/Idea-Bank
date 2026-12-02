// The first 100 seeds of every level, run through the same code as ensemble.mjs (which the README quotes at 2,000 seeds
// a level). Pins the figures the README gives for the small run, and the properties that must hold for any n:
// every board is accepted by its own rules, every solver plan is replayed on the reference simulator and clears the
// board in exactly par shots, and a shakier hand never helps. Node built-ins only (about 10 s).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { runLevel } from './ensemble.mjs';

const R = createRequire(import.meta.url)('./rosette.js');
const N = 100;
const runs = [];
for (let level = 0; level < R.LEVELS.length; level++) runs.push(runLevel(level, N));
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

test('100 boards a level: none falls back, every plan clears its board in par shots on the reference simulator', () => {
  for (const r of runs) {
    assert.equal(r.notAccepted, 0, `level ${r.level + 1}`);
    assert.equal(r.replayFailures, 0, `level ${r.level + 1}`);
    assert.ok(Math.max(...r.tries) <= 10, `level ${r.level + 1} needed ${Math.max(...r.tries)} tries`);
  }
});

test('par is the number of colours, or one more: the shares the README gives for seeds 1 to 100', () => {
  const want = [{ 1: 100 }, { 2: 100 }, { 3: 100 }, { 3: 99, 4: 1 }, { 4: 99, 5: 1 }];
  runs.forEach((r, i) => assert.deepEqual(r.par, want[i], `level ${i + 1}`));
});

test('the ramp: the median best-plan window falls from about 14 degrees on board 1 to about 3 on board 5', () => {
  const want = [13.8, 12.3, 9.3, 5.7, 3.4];
  runs.forEach((r, i) => assert.ok(Math.abs(median(r.tol) - want[i]) < 0.15, `level ${i + 1}: ${median(r.tol).toFixed(2)}`));
  for (let i = 3; i < runs.length; i++) assert.ok(median(runs[i].tol) < median(runs[i - 1].tol));
});

test('a greedy player (always the shot that pops the most clusters) never needs more than par on these 500 boards: the boards test the hand and eye more than planning', () => {
  for (const r of runs) assert.ok(r.greedyExcess.every((e) => e === 0), `level ${r.level + 1}`);
});

test('a shakier hand never helps: mean extra shots do not fall as the aim noise grows, and the deepest board at 2 degrees of noise is cleared in par about half the time', () => {
  for (const r of runs) {
    const m = [0.25, 0.5, 1, 2].map((s) => mean(r.careful[s].excess));
    for (let i = 1; i < m.length; i++) assert.ok(m[i] >= m[i - 1] - 1e-12, `level ${r.level + 1}: ${m.join(', ')}`);
  }
  const l5 = runs[4].careful[2];
  assert.ok(l5.firstTry >= 36 && l5.firstTry <= 56, `${l5.firstTry} of ${N}`);
  assert.ok(Math.abs(mean(l5.excess) - 0.63) < 0.01);
  assert.equal(runs[0].careful[2].firstTry, 100);
});

test('random aiming: it does something on half the aims or more, yet rarely clears a deep board inside par + 2', () => {
  const share = runs.map((r) => mean(r.aimPops));
  assert.ok(share.every((s) => s > 0.45 && s < 0.85), share.join(', '));
  assert.ok(runs[4].randomWithin2 <= 14 && runs[0].randomWithin2 >= 45, `${runs[0].randomWithin2} and ${runs[4].randomWithin2}`);
});

// The README's table is copied by hand from `node ensemble.mjs --n 2000`, which takes about three minutes, so its output is saved
// as ensemble-2000.txt and not re-run here. One cell was mistyped for a whole revision (78.3% where the run prints 78.4%):
// every cell of the table is now compared with the saved output.
test('every figure in the README table is what ensemble.mjs --n 2000 printed (ensemble-2000.txt), and that run had no board fall back and no plan fail', () => {
  const readme = fs.readFileSync(new URL('./README.md', import.meta.url), 'utf8');
  const saved = fs.readFileSync(new URL('./ensemble-2000.txt', import.meta.url), 'utf8');
  const nums = (s) => s.match(/\d+(?:\.\d+)?/g) || [];
  const startsWith = (got, want, what) => {
    assert.ok(got.length >= 1 && got.every((x, i) => x === want[i]), `${what}: README has ${got.join(', ')}, the run printed ${want.join(', ')}`);
  };
  // the run's three tables, five rows each (levels 1 to 5), cells split on ' | '
  const [setup, pops, careful] = saved.split(/\n\s*\n/).map((b) => b.split('\n').filter((l) => /^[1-5] \| /.test(l)).map((l) => l.split(' | '))).filter((rows) => rows.length === 5);
  assert.ok(setup && pops && careful, 'ensemble-2000.txt has the three tables');
  const at = readme.indexOf('| Board | Median best-plan window');
  assert.ok(at > 0, 'the README table is there');
  const rows = readme.slice(at).split('\n').filter((l) => /^\| [1-5] \|/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  assert.equal(rows.length, 5, 'the README table has a row for each board');
  rows.forEach((cells, i) => {
    const b = `board ${i + 1}`;
    assert.equal(cells[0], String(i + 1));
    assert.equal(setup[i][1], '2000', `${b}: boards in the run`);
    assert.equal(setup[i][6], '0', `${b}: boards that fell back to a second-best board`);
    assert.equal(setup[i][8], '0', `${b}: plans that failed on the reference simulator`);
    // best-plan window: the README gives the median and then the 10th and 90th percentiles; the run prints q10 / median / q90
    const [q10, med, q90] = nums(setup[i][5]);
    startsWith(nums(cells[1]), [med, q10, q90], `${b} window`);
    // par: the usual par, and the share of boards that need one more
    const shares = Object.fromEntries(setup[i][4].split(', ').map((p) => p.split(': ')));
    const m = /^(\d+)(?: \((\d+): ([\d.]+)%\))?$/.exec(cells[2]);
    assert.ok(m, `${b} par cell: ${cells[2]}`);
    assert.equal(Object.keys(shares).length, m[2] ? 2 : 1, `${b}: how many pars the run saw`);
    if (m[2]) assert.equal(shares[m[2]], `${m[3]}%`, `${b}: share of boards at par ${m[2]}`);
    startsWith(nums(cells[3]), nums(pops[i][4]), `${b} greedy finishes in par`);
    assert.equal(cells[4], pops[i][1], `${b}: a random aim pops something`);
    startsWith(nums(cells[5]), nums(pops[i][6]), `${b} random aims within par + 2`);
    // careful player: the run prints the mean excess and then the share cleared in par; the columns after the level are noise 0.25, 0.5, 1 and 2 degrees
    startsWith(nums(cells[6]), nums(careful[i][3].split('; ')[1]), `${b} careful, noise 1 degree`);
    startsWith(nums(cells[7]), nums(careful[i][4].split('; ')[1]), `${b} careful, noise 2 degrees`);
  });
});
