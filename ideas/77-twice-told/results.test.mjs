// Tests that the numbers quoted in README.md and shown on the page are the numbers the model
// gives. Node built-ins only. Run from the repo root:
//   node --test ideas/77-twice-told/results.test.mjs      (about 17 s)
//
// results.js is written by ensemble.mjs (about 11 minutes). Here the quick rows (towns of 32
// across or less) are run again from scratch and must match to the last stored digit; the
// slow rows (64 across and more) are checked for sense against their neighbours. Then
// every figure in the README is looked up in results.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PLAN, rowOf, STUBBORN_PLAN, stubbornRow, cutOffCount } from './ensemble.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const T = require('./twicetold.js');
const R = require('./results.js');
const readme = fs.readFileSync(path.join(here, 'README.md'), 'utf8');
const series = (key) => R.series.find((s) => s.key === key);
const row = (key, L) => series(key).rows.find((r) => r.L === L);
const pc = (x, d = 2) => (100 * x).toFixed(d);

test('results.js has every row the plan asks for, made by this model', () => {
  assert.equal(R.fingerprint, T.fingerprint());
  assert.equal(R.firstSeed, 1);
  assert.deepEqual(R.series.map((s) => s.key), PLAN.map((p) => p.key));
  for (const p of PLAN) {
    assert.deepEqual(series(p.key).rows.map((r) => r.L), p.sizes, p.key);
    assert.deepEqual(series(p.key).opts, p.opts);
    for (const r of series(p.key).rows) {
      assert.ok(r.n >= 400 && r.lo <= r.median && r.median <= r.hi && r.q10 <= r.q25 && r.q25 <= r.median && r.median <= r.q75 && r.q75 <= r.q90, `${p.key} ${r.L}`);
      assert.ok(r.densLo <= r.dens && r.dens <= r.densHi && r.before >= 0 && r.before < 1);
    }
  }
});

test('the quick rows, run again from scratch, match results.js to the last digit', () => {
  let rerun = 0;
  for (const p of PLAN) {
    for (const stored of series(p.key).rows) {
      if (stored.L > 32) continue;
      const fresh = rowOf(stored.L, T.runEnsemble(Object.assign({ L: stored.L }, p.opts), stored.n, R.firstSeed));
      assert.deepEqual(fresh, stored, `${p.key} at ${stored.L} across`);
      rerun++;
    }
  }
  assert.ok(rerun >= 30, `${rerun} rows re-run`);
});

test('the exact rows and the seeded-neighbourhood rows, run again', () => {
  for (const e of R.exact) {
    const c = T.exactFillCounts(e.L);
    assert.deepEqual(Array.from(c), e.counts);
    assert.ok(Math.abs(T.exactQuantile(c, 0.5) - e.median) < 1e-6);
  }
  for (const e of R.neighbourhood) {
    let full = 0, sum = 0;
    for (let seed = 1; seed <= e.n; seed++) {
      const town = T.buildTown({ L: e.L, wiring: 'diag', wrap: true, ties: e.ties, seed }), c = seed % town.N;
      const seeds = [c];
      for (let j = 0; j < town.D; j++) seeds.push(town.nbr[c * town.D + j]);
      const r = T.spreadFrom(town, seeds);
      if (r.full) full++;
      sum += r.believers / town.N;
    }
    assert.equal(full, e.full); assert.ok(Math.abs(sum / e.n - e.meanShare) < 1e-6);
  }
});

test('what the "all of the rest" bar waits for: the stored counts, re-run where quick, and what they show', () => {
  assert.deepEqual(R.stubborn.map((r) => [r.L, r.wrap, r.n]), STUBBORN_PLAN);
  for (const stored of R.stubborn) if (stored.L <= 64) assert.deepEqual(stubbornRow(stored.L, stored.wrap, stored.n), stored, `${stored.L} across`);
  const edges = R.stubborn.filter((r) => !r.wrap), wrapped = R.stubborn.filter((r) => r.wrap);
  // With edges: the household that completes the town is on the outer row in most towns, far
  // more often than the outer row's share of the town; a handful of households are left one
  // short; and towns with a household that can only ever be a first believer grow commoner.
  for (const r of edges) {
    const outerShare = (4 * r.L - 4) / (r.L * r.L);
    assert.ok(r.outer / r.n > 0.5 && r.outer / r.n > 4 * outerShare, `${r.L}: ${r.outer} of ${r.n}, outer row ${outerShare}`);
    assert.ok(r.leftMedian <= 8, `${r.L}: ${r.leftMedian} left one short`);
  }
  for (let i = 1; i < edges.length; i++) assert.ok(edges[i].cutOffTowns / edges[i].n > edges[i - 1].cutOffTowns / edges[i - 1].n);
  for (let i = 1; i < wrapped.length; i++) assert.ok(wrapped[i].cutOffTowns / wrapped[i].n > wrapped[i - 1].cutOffTowns / wrapped[i - 1].n);
  // The stored "believing just before" says the same thing as leftMedian, from the long run.
  const before256 = row('never001all', 256).before;
  assert.ok(Math.abs((1 - before256) * 0.99 * 65536 - edges.find((r) => r.L === 256).leftMedian) < 1);
  // Without edges every such household is walled in on three sides or more, and the count is
  // what independent 1% households predict: 4q³(1 − q) + q⁴ of the convincible, q = 0.01.
  const q = 0.01, perHousehold = (1 - q) * (4 * q ** 3 * (1 - q) + q ** 4);
  for (const r of wrapped) {
    const expected = 1 - Math.exp(-perHousehold * r.L * r.L), se = Math.sqrt(expected * (1 - expected) / r.n);
    assert.ok(Math.abs(r.cutOffTowns / r.n - expected) < 4 * se + 0.005, `${r.L}: ${r.cutOffTowns} of ${r.n}, expected share ${expected.toFixed(3)}`);
  }
  // cutOffCount itself, on a town small enough to check by eye: nobody is cut off in a plain town
  assert.equal(cutOffCount(T.buildTown({ L: 8, seed: 1 })), 0);
  // The deciding household can only be cut off on its own in a town that has such a household.
  // And a household left on its own, with the whole of the rest of the town believing, has
  // fewer than two ways in, so the median town with no such household is short of two or more
  // (twicetold.test.mjs D9 checks the step from one to the other town by town).
  for (const r of R.stubborn) {
    assert.ok(r.decidingCutOff >= 0 && r.decidingCutOff <= r.cutOffTowns, `${r.L}: ${r.decidingCutOff} of ${r.cutOffTowns}`);
    assert.ok(r.n - r.cutOffTowns >= 50 && r.shareNoCutOffLo <= r.shareNoCutOff && r.shareNoCutOff <= r.shareNoCutOffHi && r.leftNoCutOff >= 2, `${r.L} ${r.wrap}`);
  }
  // Without edges the upturn is NOT the walled-in households arriving. Among the towns that have
  // no such household anywhere, the share is no higher at 128 across than at 64 and then rises
  // at 256 and again at 512, intervals apart; at 256 across the deciding household is itself
  // walled in in under a quarter of towns; and what the median town is short of goes from most
  // of the town (64 across) to a few dozen households (256), with or without a walled-in one.
  const [w64, w128, w256, w512] = wrapped;
  assert.deepEqual(wrapped.map((r) => r.L), [64, 128, 256, 512]);
  assert.ok(w128.shareNoCutOff <= w64.shareNoCutOff, `${w64.shareNoCutOff} at 64 across, ${w128.shareNoCutOff} at 128`);
  assert.ok(w256.shareNoCutOffLo > w128.shareNoCutOffHi && w512.shareNoCutOffLo > w256.shareNoCutOffHi, 'towns with no walled-in household: more at 256 than at 128, more again at 512');
  assert.ok(w256.shareNoCutOffLo > row('never001wrapall', 128).hi, 'and more at 256 than all towns need at 128');
  assert.ok(w256.decidingCutOff < 0.25 * w256.n && w256.n - w256.cutOffTowns > 0.7 * w256.n, `${w256.decidingCutOff} deciding, ${w256.cutOffTowns} with one`);
  assert.ok(w64.leftMedian > 0.5 * 64 * 64 && w64.leftNoCutOff > 0.5 * 64 * 64, 'at 64 across a town one short lacks most of its households: the cliff');
  assert.ok(w256.leftMedian >= 2 && w256.leftMedian <= 100 && w256.leftNoCutOff >= 2 && w256.leftNoCutOff <= 100, `at 256 across it lacks a few dozen: ${w256.leftMedian}, ${w256.leftNoCutOff}`);
});

test('the slow rows make sense next to the quick ones', () => {
  // Each series moves steadily with size in the direction its quick rows already show.
  const falling = ['plain', 'wrap', 'ties002', 'ties010', 'ties050', 'ties100', 'ties100wrap', 'easy001', 'easy005', 'easy010', 'easy020', 'diag', 'diagwrap', 'diagties100wrap', 'need1'];
  for (const key of falling) {
    const rows = series(key).rows;
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i].dens < rows[i - 1].dens, `${key}: ${rows[i - 1].L} → ${rows[i].L}`);
  }
  for (const key of ['need3', 'need3wrap']) {
    const rows = series(key).rows;
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i].dens > rows[i - 1].dens, key);
  }
  // Shares and densities tell the same story once a town has a few thousand households. (A
  // share is of the whole town and a density is among the households that can be convinced,
  // so with a share z that never believe the two differ by the factor 1 − z.)
  for (const s of R.series) for (const r of s.rows) if (r.L >= 64) {
    const d = r.dens * (1 - (s.opts.never || 0));
    assert.ok(Math.abs(r.median - d) < 0.03 * d + 2 / (r.L * r.L), `${s.key} ${r.L}: share ${r.median}, density ${r.dens}`);
  }
});

// ------------------------------------------------------------------ the README's figures

/** Every "x.xx%" style figure the README attributes to a (series, size) cell of its tables. */
function tableCells(heading) {
  const start = readme.indexOf(heading);
  assert.ok(start >= 0, `README has the table "${heading}"`);
  const lines = readme.slice(start).split('\n');
  const rows = [];
  let seen = false;
  for (const line of lines.slice(1)) {
    if (line.startsWith('|')) { seen = true; rows.push(line.split('|').slice(1, -1).map((c) => c.trim())); } else if (seen) break;
  }
  return rows;
}

test('README: the plain-town table is results.js', () => {
  const rows = tableCells('<!-- table:plain -->');
  const body = rows.slice(2);
  const plain = series('plain').rows;
  assert.equal(body.length, plain.length);
  body.forEach((cells, i) => {
    const r = plain[i];
    assert.equal(cells[0].replace(/,/g, ''), `${r.L} × ${r.L}`);
    assert.equal(cells[1].replace(/,/g, ''), String(r.n));
    assert.equal(cells[2], `${pc(r.median)}%`);
    assert.equal(cells[3], `${pc(r.lo)} to ${pc(r.hi)}`);
    assert.equal(cells[4], `${pc(r.q10)} to ${pc(r.q90)}`);
    assert.equal(cells[5], ((r.q90 - r.q10) / r.median).toFixed(2));
    assert.equal(cells[6], `${pc(r.before, 1)}%`);
    assert.equal(cells[7], (r.dens * Math.log(r.L)).toFixed(3));
  });
});

test('README: the table of changed towns is results.js', () => {
  const rows = tableCells('<!-- table:variants -->');
  const head = rows[0], body = rows.slice(2);
  const sizes = head.slice(1).map((h) => Number(h.replace(/[^0-9]/g, '')));
  assert.deepEqual(sizes, [16, 32, 64, 128, 256, 512, 1024]);
  const keys = ['plain', 'wrap', 'ties002', 'ties010', 'ties050', 'ties100wrap', 'easy001', 'easy005', 'easy010', 'easy020', 'diag', 'diagties100wrap', 'plain90', 'never001', 'never005', 'never001most', 'never001all', 'never001wrapall', 'need3'];
  assert.equal(body.length, keys.length);
  body.forEach((cells, i) => {
    const s = series(keys[i]);
    assert.equal(cells[0], s.label, keys[i]);
    sizes.forEach((L, j) => {
      const r = s.rows.find((x) => x.L === L);
      assert.equal(cells[j + 1], r ? `${pc(r.median)}%` : '', `${keys[i]} at ${L}`);
    });
  });
});

test('README: figures quoted in the prose', () => {
  const has = (text) => assert.ok(readme.includes(text), `README should say: ${text}`);
  const p = (key, L, d = 1) => `${pc(row(key, L).median, d)}%`;
  // tagline and lead
  has(`${p('plain', 32)}`); has(`${p('plain', 128)}`); has(`${p('plain', 1024)}`);
  // λ
  for (const L of [128, 256, 512, 1024]) has((row('plain', L).dens * Math.log(L)).toFixed(3));
  // the cliff
  has(`${pc(row('plain', 256).before, 1)}%`); has(`${pc(row('plain', 1024).before, 1)}%`);
  // long ties, easy believers, six neighbours
  has(p('ties002', 256)); has(p('ties100wrap', 256, 2)); has(p('easy005', 256)); has(p('easy020', 256, 2));
  has(p('diag', 16)); has(p('diag', 256, 2)); has(p('diagties100wrap', 256, 2));
  has(`${pc(row('ties100wrap', 256).before, 1)}%`);
  has(`is ${p('ties002', 256)} at 256 across and ${p('ties002', 512, 2)} at 512`);
  // easy believers: ten households at every size from 32 to 256 across
  for (const L of [32, 64, 128, 256]) assert.equal(Math.round(row('easy020', L).median * L * L), 10, `easy020 at ${L}`);
  has('tips at its tenth first believer at every size from 32 to 256 across');
  // households that never believe: the robust result first (nine in ten of the rest)
  has(`from ${p('plain90', 256, 2)} to ${p('never001', 256, 2)}, and 5% raises it to ${p('never005', 256, 2)}`);
  has(`${p('never001', 128, 2)}, ${p('never001', 256, 2)}, ${p('never001', 512, 2)} and ${p('never001', 1024, 2)} from 128 to 1,024 across`);
  has(`goes ${p('plain90', 128, 2)}, ${p('plain90', 256, 2)}, ${p('plain90', 512, 2)} and ${p('plain90', 1024, 2)}`);
  has(`it still takes ${p('never001', 1024)} at 1,024 across to convince nine in ten of the rest, where the plain town needs ${p('plain90', 1024)}`); // the tagline
  has(`it still takes ${p('never001', 1024, 2)} to convince nine in ten of the rest, against ${p('plain90', 1024, 2)} without them`);
  has(`${pc(row('never001', 256).before, 1)}% of them believing with one first believer fewer, where the plain town at the same bar has ${pc(row('plain90', 256).before, 1)}%`);
  for (const L of [128, 256, 512, 1024]) assert.ok(row('never001', L).before > 0.85 && row('plain90', L).before < 0.12, `no cliff at nine in ten with stubborn households, a cliff without (${L})`);
  {
    const nine = series('never001').rows, plain9 = series('plain90').rows;
    assert.deepEqual(nine.map((r) => r.L), plain9.map((r) => r.L));
    for (let i = 0; i < nine.length; i++) assert.ok(nine[i].lo > plain9[i].hi, 'stubborn households raise the share at every size');
    for (let i = 1; i < nine.length; i++) assert.ok(nine[i].hi < nine[i - 1].lo, 'at the nine-in-ten bar it still falls at every doubling');
    // ... by less each time from 64 across on, while the plain town at the same bar keeps its pace
    const step = (rows, i) => rows[i - 1].median - rows[i].median;
    for (let i = 3; i < nine.length; i++) assert.ok(step(nine, i) < 0.75 * step(nine, i - 1), `the step to ${nine[i].L} across is smaller than the one before`);
    const last = nine.length - 1;
    assert.ok(step(nine, last) < 0.5 * step(plain9, last), 'the last doubling takes less than half as much off as it does on the plain town');
    assert.ok(nine[last].lo > 1.7 * plain9[last].hi, 'and at 1,024 across the share is well over one and a half times the plain town\'s');
    assert.ok(nine[last].median > 0.06 && nine[last].median < 0.065, '"near 6%" is where it is at the largest size run');
    // once towns are large, nine in ten and everyone are the same bar for the plain town
    for (const L of [256, 512, 1024]) assert.equal(row('plain90', L).median, row('plain', L).median);
  }
  // the bar "all of the rest": it rises, and the README says what that is and is not
  has(`${p('never001all', 32, 2)} at 32 across, ${p('never001all', 256, 2)} at 256, ${p('never001all', 512, 2)} at 512`);
  {
    const st = (L, wrap) => R.stubborn.find((x) => x.L === L && x.wrap === wrap);
    const rows = series('never001all').rows;
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i].lo > rows[i - 1].hi || rows[i].L === 32, 'with 1% stubborn and the bar at everyone, bigger towns need a larger share');
    assert.ok(rows[1].median > rows[0].median);
    has(`has all but ${st(256, false).leftMedian} of its 64,900 or so convincible households believing`);
    has(`${st(32, false).cutOffTowns} of 1,000 towns have one at 32 across and ${st(256, false).cutOffTowns} of 1,000 at 256`);
    const outer = [32, 64, 128, 256].map((L) => st(L, false).outer);
    has(`on the outer row in ${Math.min(...outer)} to ${Math.max(...outer)} of 1,000 towns from 32 to 256 across`);
    has(`the outer row is ${pc((4 * 256 - 4) / 65536, 1)}% of the town`);
    // 99.9% of the rest: falls from 64 across on, intervals apart from 64 to 512
    const most = series('never001most').rows.filter((r) => r.L >= 64);
    has(`(${most.map((r) => `${pc(r.median)}%`).join(', ')} up to 512)`);
    for (let i = 1; i < most.length; i++) assert.ok(most[i].hi < most[i - 1].lo, `99.9% of the rest: ${most[i - 1].L} → ${most[i].L}`);
    // no edges: "all" falls to 64 across, is level at 128, and turns up at 256 and 512. The README
    // must give the counts of what those towns wait for, and must not put the upturn down to
    // walled-in households alone (the stored-counts test above shows it is there without them).
    const w = (L) => row('never001wrapall', L);
    assert.ok(w(32).hi < w(16).lo && w(64).hi < w(32).lo && w(128).lo <= w(64).hi && w(256).lo > w(128).hi && w(512).lo > w(256).hi);
    const thousands = (x) => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    has(`to ${p('never001wrapall', 64, 2)} at 64 across and ${p('never001wrapall', 128, 2)} at 128, and then turns up: ${p('never001wrapall', 256, 2)} at 256 across and ${p('never001wrapall', 512, 2)} at 512`);
    has(`the median town lacks ${thousands(st(64, true).leftMedian)} households at 64 across, ${st(256, true).leftMedian} at 256 and ${st(512, true).leftMedian} at 512`);
    has(`(${st(256, true).cutOffTowns} of 1,000 towns have one at 256 across, ${st(512, true).cutOffTowns} of 400 at 512)`);
    has(`is itself walled in in ${st(256, true).decidingCutOff} of the 1,000 towns at 256 across (${st(512, true).decidingCutOff} of 400 at 512)`);
    has(`the ${st(256, true).n - st(256, true).cutOffTowns} towns at 256 across with no walled-in household anywhere still need ${pc(st(256, true).shareNoCutOff)}%, where such towns need ${pc(st(128, true).shareNoCutOff)}% at 128 across (and ${pc(st(512, true).shareNoCutOff)}% at 512)`);
    has(`the median town of those ${st(256, true).n - st(256, true).cutOffTowns} lacks ${st(256, true).leftNoCutOff} households`);
    // the same figures where the claim repeats them
    has(`has turned up by 256, where the median town is again a few households short (${st(256, true).leftMedian})`);
    has(`the deciding household is walled in in ${st(256, true).decidingCutOff} of 1,000 towns at 256 across, and the towns with no walled-in household still need ${pc(st(256, true).shareNoCutOff)}% there against ${pc(st(128, true).shareNoCutOff)}% at 128`);
    assert.ok(st(64, true).cutOffTowns < 20 && st(128, true).cutOffTowns < 80, 'few towns have a walled-in household at 64 and 128 across');
  }
  // edges, six neighbours, three needed
  has(`${p('wrap', 16, 2)} against ${p('plain', 16, 2)} at 16 across`); has(`${p('wrap', 256, 2)} against ${p('plain', 256, 2)} at 256`);
  has(`${p('need3', 128, 2)} at 128 across`);
  // long ties level off: successive falls shrink, and stay above the plain grid
  for (const key of ['ties002', 'ties010']) {
    const r = series(key).rows, n = r.length;
    assert.ok(r[n - 2].median - r[n - 1].median < 0.6 * (r[n - 3].median - r[n - 2].median), `${key} is levelling off`);
    assert.ok(r[n - 1].lo > row('plain', 512).hi + 0.02);
  }
  has(`${p('ties002', 128, 2)}, ${p('ties002', 256, 2)}, ${p('ties002', 512, 2)} and ${p('ties002', 1024, 2)} at 128, 256, 512 and 1,024 across`);
  assert.ok(Math.abs(row('ties002', 1024).median - 0.06) < 0.002, '"near 6%"');
  // density × ln(side): a shallow minimum, not a plateau, and the README must say so
  {
    const lam = (L) => row('plain', L).dens * Math.log(L), lo = (L) => row('plain', L).densLo * Math.log(L), hi = (L) => row('plain', L).densHi * Math.log(L);
    for (const L of [128, 256, 512, 1024]) assert.ok(lam(L) > 0.2425 && lam(L) < 0.2465, `${L}: ${lam(L)}`);
    has('stays between 0.243 and 0.246 from 128 across up, and that is not a plateau');
    assert.ok(lam(1024) > Math.max(lam(128), lam(256), lam(512)) && Math.min(lam(256), lam(512)) < lam(128), 'lowest at 256 to 512 across, highest at 1,024');
    assert.ok(lo(1024) < hi(512) && lo(1024) < hi(256), 'and, as the README admits, the intervals overlap');
    has(`wholly above the ${lo(256).toFixed(3)} to ${hi(256).toFixed(3)} and ${lo(512).toFixed(3)} to ${hi(512).toFixed(3)} that this entry's towns give at 256 and 512 across`);
    assert.ok(Math.max(hi(256), hi(512)) < 0.2477, 'below the interval a separate program gave at 2,048 across (0.2477 to 0.2560; not this code\'s)');
  }
  // the theorem's leading term against the measured density
  for (const r of series('plain').rows) {
    const ratio = T.holroydLeading(r.L) / r.dens;
    if (r.L >= 64) assert.ok(ratio > 2.1 && ratio < 2.3, `${r.L}: ${ratio}`);
    if (r.L === 8) assert.equal(ratio.toFixed(2), '1.15');
  }
  has('2.1 to 2.3 times'); has('1.15 times at 8 across');
  // the spread
  for (const r of series('plain').rows.filter((x) => x.L >= 64)) { const c = (r.q90 - r.q10) / r.median * Math.log(r.L); assert.ok(c >= 1.305 && c <= 1.355, `${r.L}: ${c}`); }
  has('1.31 to 1.35');
  // Centola-sized towns
  const nb = (h, ties) => R.neighbourhood.find((x) => x.households === h && x.ties === ties);
  has(`${nb(121, 1).full} of ${nb(121, 1).n}`); has(`${nb(144, 1).full} of ${nb(144, 1).n}`);
  has(`${nb(121, 0).full} of ${nb(121, 0).n}`);
  has(p('diagwrap', 11, 2)); has(p('diagties100wrap', 11, 2));
  // exact small towns
  for (const e of R.exact) has(`${pc(e.median, 1)}%`);
  // fingerprint
  has(R.fingerprint);
  // things the README must not claim
  assert.ok(!/always tips|never fails|proves that real/i.test(readme));
  // ... and, after the review, things the body must no longer say (the revision note quotes some of them as history)
  const body = readme.slice(0, readme.indexOf('## Revision note'));
  assert.ok(body.length > 20000 && readme.includes('## Revision note'));
  assert.ok(!/harder as the town grows, not easier|more rows to break|direction of the headline reverses|settles at|and for the largest in print|Holroyd's abstract and web page|no tipping point to find, and the web/.test(body));
  // ... nor, after the second check, that the upturn without edges is the walled-in households arriving
  assert.ok(!/turns up only when households walled in|until three-walled households appear|turns up with the walled-in households/.test(body));
  assert.ok(/Those are not the largest in print/.test(body));
  assert.ok(/Gravner and McDonald \(1997\)/.test(body) && /28,800/.test(body));
});
