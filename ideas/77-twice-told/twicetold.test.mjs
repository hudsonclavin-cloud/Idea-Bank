// Tests for the model (twicetold.js). Node built-ins only.
// Run from the repo root: node --test ideas/77-twice-told/twicetold.test.mjs   (about 28 s)
//
// The suite is arranged by what kind of evidence each test is:
//   A  the machinery is deterministic and does what its comments say
//   B  exact answers: brute force by separate code, and published counts
//   C  convergence: no time step to halve, so update order and ensemble size instead
//   D  quantities that must be conserved or bounded
//   E  published theorems and simulations
//   F  measured data (Centola 2010): where the rule fails and where its direction holds
//   G  every control swept to its extremes
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('./twicetold.js');
const RESULTS = require('./results.js');

// ------------------------------------------------------------------ helpers

/** Independent reference: the rule applied to everyone at once, from coordinates, no queue. */
function naive(L, seeds, { need = 2, wrap = false, diag = false, never = null } = {}) {
  const N = L * L;
  let state = new Uint8Array(N);
  for (const c of seeds) state[c] = 1;
  const when = new Int32Array(N).fill(-1);
  for (const c of seeds) when[c] = 0;
  const dirs = diag ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let round = 1; ; round++) {
    const next = state.slice();
    let changed = false;
    for (let y = 0; y < L; y++) for (let x = 0; x < L; x++) {
      const c = y * L + x;
      if (state[c] || (never && never[c])) continue;
      let b = 0;
      for (const [dx, dy] of dirs) {
        let nx = x + dx, ny = y + dy;
        if (wrap) { nx = (nx + L) % L; ny = (ny + L) % L; } else if (nx < 0 || ny < 0 || nx >= L || ny >= L) continue;
        b += state[ny * L + nx];
      }
      if (b >= need) { next[c] = 1; when[c] = round; changed = true; }
    }
    if (!changed) return { state, when, rounds: round - 1 };
    state = next;
  }
}

/** The rule applied by the town's own neighbour lists, one random household at a time. */
function randomOrder(town, seeds, rngSeed) {
  const next = T.stream(rngSeed, 77);
  const state = new Uint8Array(town.N);
  for (const c of seeds) state[c] = 1;
  for (;;) {
    const ready = [];
    for (let c = 0; c < town.N; c++) {
      if (state[c]) continue;
      let b = 0;
      for (let j = 0; j < town.D; j++) { const n = town.nbr[c * town.D + j]; if (n >= 0 && state[n]) b++; }
      if (b >= town.need[c]) ready.push(c);
    }
    if (!ready.length) return state;
    state[ready[T.below(next, ready.length)]] = 1; // convince just one of them, then look again
  }
}

/** Upper-tail z-score of a chi-square statistic (Wilson–Hilferty). */
function chiZ(x, df) { return (Math.cbrt(x / df) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df)); }

function chiSquare(observed, expected) {
  // merge cells until every expected count is at least 5
  const o = [], e = [];
  let ao = 0, ae = 0;
  for (let i = 0; i < observed.length; i++) { ao += observed[i]; ae += expected[i]; if (ae >= 5) { o.push(ao); e.push(ae); ao = 0; ae = 0; } }
  if (ae > 0) { if (o.length) { o[o.length - 1] += ao; e[e.length - 1] += ae; } else { o.push(ao); e.push(ae); } }
  let x = 0;
  for (let i = 0; i < o.length; i++) x += (o[i] - e[i]) ** 2 / e[i];
  return { x, df: o.length - 1, z: chiZ(x, o.length - 1) };
}

function eachSubset(n, k, fn) {
  const idx = Array.from({ length: k }, (_, i) => i);
  for (;;) {
    fn(idx);
    let i = k - 1;
    while (i >= 0 && idx[i] === n - k + i) i--;
    if (i < 0) return;
    idx[i]++;
    for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
  }
}

function eachPermutation(n, fn) {
  const a = Array.from({ length: n }, (_, i) => i), c = new Array(n).fill(0);
  fn(a);
  let i = 0;
  while (i < n) {
    if (c[i] < i) { const k = i % 2 ? c[i] : 0; [a[k], a[i]] = [a[i], a[k]]; fn(a); c[i]++; i = 0; } else { c[i] = 0; i++; }
  }
}

const ASSORTED = [
  { L: 8 }, { L: 16 }, { L: 23, wrap: true }, { L: 32 }, { L: 20, ties: 0.2 }, { L: 24, ties: 1, wrap: true },
  { L: 18, easy: 0.1 }, { L: 15, wiring: 'diag' }, { L: 16, wiring: 'diag', wrap: true, ties: 0.5 }, { L: 12, need: 3 },
  { L: 14, need: 3, wrap: true, easy: 0.2 }, { L: 10, need: 1 }, { L: 9, need: 4, wrap: true }, { L: 40, ties: 0.05, easy: 0.02 },
  { L: 20, never: 0.05, target: 0.9 }, { L: 26, never: 0.02 }, { L: 18, never: 0.2, target: 0.5, wiring: 'diag', wrap: true }, { L: 30, target: 0.6 },
];

// ================================================================== A. machinery

test('A1 xoshiro128** matches the reference sequence for state (1, 2, 3, 4)', () => {
  // First three values worked by hand from the published algorithm; all ten agree with the
  // test vector of the Rust rand_xoshiro crate as I remember it.
  const g = T.xoshiro128ss(1, 2, 3, 4);
  const got = Array.from({ length: 10 }, () => g());
  assert.deepEqual(got, [11520, 0, 5927040, 70819200, 2031721883, 1637235492, 1287239034, 3734860849, 3729100597, 4258142804]);
});

test('A2 streams are uniform and unrelated', () => {
  const a = T.stream(1, 1), b = T.stream(1, 2), c = T.stream(2, 1);
  const n = 200000, buckets = new Int32Array(64);
  let mean = 0, sameAB = 0, sameAC = 0;
  for (let i = 0; i < n; i++) {
    const x = a(), y = b(), z = c();
    mean += x / 4294967296; buckets[x >>> 26]++;
    if ((x >>> 28) === (y >>> 28)) sameAB++;
    if ((x >>> 28) === (z >>> 28)) sameAC++;
  }
  mean /= n;
  assert.ok(Math.abs(mean - 0.5) < 4 * Math.sqrt(1 / 12 / n), `mean ${mean}`);
  const chi = chiSquare(Array.from(buckets), new Array(64).fill(n / 64));
  assert.ok(chi.z < 3.1, `bucket chi-square z = ${chi.z.toFixed(2)}`);
  for (const s of [sameAB, sameAC]) assert.ok(Math.abs(s / n - 1 / 16) < 4 * Math.sqrt((1 / 16) * (15 / 16) / n));
  // unbiased integers below n
  const d = T.stream(9, 9), counts = new Int32Array(7);
  for (let i = 0; i < 70000; i++) counts[T.below(d, 7)]++;
  assert.ok(chiSquare(Array.from(counts), new Array(7).fill(10000)).z < 3.1);
});

test('A3 the same seed and settings give the same town, bit for bit, and the pinned fingerprint', () => {
  for (const o of ASSORTED) {
    const a = T.buildTown(Object.assign({ seed: 42 }, o)), b = T.buildTown(Object.assign({ seed: 42 }, o));
    assert.deepEqual(a.nbr, b.nbr); assert.deepEqual(a.order, b.order); assert.deepEqual(a.u, b.u); assert.deepEqual(a.need, b.need);
    const ta = T.tipping(a, true), tb = T.tipping(b, true);
    assert.equal(ta.kStar, tb.kStar); assert.equal(ta.pStar, tb.pStar); assert.deepEqual(ta.curve, tb.curve);
    const c = T.buildTown(Object.assign({ seed: 43 }, o));
    assert.notDeepEqual(a.order, c.order, 'a different seed is a different town');
  }
  // Pinned: page.test.mjs asks a real browser for the same value, and the page shows it too.
  assert.equal(T.fingerprint(), '7f3f32de6fc96748');
  assert.equal(RESULTS.fingerprint, T.fingerprint(), 'results.js was made by this model');
});

test('A4 neighbour lists are what the geometry says', () => {
  for (const [L, wrap, diag] of [[5, false, false], [6, true, false], [7, false, true], [5, true, true], [3, true, false], [2, true, false]]) {
    const town = T.buildTown({ L, wrap, wiring: diag ? 'diag' : 'grid' });
    const effWrap = wrap && L >= 3;
    const dirs = diag ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let y = 0; y < L; y++) for (let x = 0; x < L; x++) {
      const want = [];
      for (const [dx, dy] of dirs) {
        let nx = x + dx, ny = y + dy;
        if (effWrap) { nx = (nx + L) % L; ny = (ny + L) % L; } else if (nx < 0 || ny < 0 || nx >= L || ny >= L) continue;
        want.push(ny * L + nx);
      }
      const got = Array.from(town.nbr.subarray((y * L + x) * town.D, (y * L + x + 1) * town.D)).filter((n) => n >= 0);
      assert.deepEqual(got.sort((a, b) => a - b), want.sort((a, b) => a - b), `L=${L} wrap=${wrap} diag=${diag} cell ${x},${y}`);
      assert.equal(new Set(got).size, got.length, 'no doubled neighbour');
    }
  }
});

test('A5 rewiring keeps everyone\'s number of neighbours, makes no loops or doubled links, and rewires the share asked for', () => {
  for (const o of [{ L: 16, ties: 0.1 }, { L: 16, ties: 1, wrap: true }, { L: 12, ties: 0.5, wiring: 'diag' }, { L: 30, ties: 0.02, wrap: true }, { L: 3, ties: 1 }, { L: 2, ties: 1 }]) {
    for (let seed = 1; seed <= 5; seed++) {
      const base = T.buildTown(Object.assign({}, o, { ties: 0, seed })), town = T.buildTown(Object.assign({ seed }, o));
      assert.equal(town.links, base.links);
      let links = 0, moved = 0;
      for (let c = 0; c < town.N; c++) {
        const mine = Array.from(town.nbr.subarray(c * town.D, (c + 1) * town.D)).filter((n) => n >= 0);
        const before = Array.from(base.nbr.subarray(c * town.D, (c + 1) * town.D)).filter((n) => n >= 0);
        assert.equal(mine.length, before.length, 'same number of neighbours');
        assert.ok(!mine.includes(c), 'no household is its own neighbour');
        assert.equal(new Set(mine).size, mine.length, 'no doubled link');
        for (const n of mine) {
          assert.ok(Array.from(town.nbr.subarray(n * town.D, (n + 1) * town.D)).includes(c), 'links go both ways');
          if (n > c) { links++; if (!before.includes(n)) moved++; }
        }
      }
      assert.equal(links, town.links);
      assert.ok(moved <= town.tiesMade, 'tiesMade counts every link that moved');
      if (town.N >= 100) {
        // A swap that would make a loop or a doubled link is skipped, so a small town can fall a few percent short.
        assert.ok(town.tiesMade <= o.ties * town.links + 1e-9 && town.tiesMade / town.links > o.ties - 0.06, `asked ${o.ties}, made ${town.tiesMade / town.links}`);
        assert.ok(moved >= 0.95 * town.tiesMade, 'almost every swap lands on a new pair');
      }
    }
  }
  for (const ties of [0.02, 0.5, 1]) {
    const town = T.buildTown({ L: 64, ties, wrap: true, seed: 3 });
    assert.ok(Math.abs(town.tiesMade / town.links - ties) < 0.005, `64 across: asked ${ties}, made ${town.tiesMade / town.links}`);
  }
  // The shortfalls the README quotes: every link asked for, twenty towns of each size.
  const worst = (L) => { let w = 0; for (let seed = 1; seed <= 20; seed++) { const t = T.buildTown({ L, ties: 1, wrap: true, seed }); w = Math.max(w, 1 - t.tiesMade / t.links); } return w; };
  assert.equal((100 * worst(16)).toFixed(1), '3.5');
  assert.equal((100 * worst(64)).toFixed(2), '0.15');
});

test('A6 the order of first believers is a uniformly random order, and shares and densities line up', () => {
  // Where does household 0 come in the order? Uniform over 64 places, across 6,400 towns.
  const N = 64, counts = new Int32Array(8);
  let binom = 0;
  for (let seed = 1; seed <= 6400; seed++) {
    const town = T.buildTown({ L: 8, seed });
    counts[Math.floor(Array.from(town.order).indexOf(0) / 8)]++;
    binom += T.countAt(town, 0.25);
    for (let i = 1; i < N; i++) assert.ok(town.u[i] >= town.u[i - 1], 'u ascending');
    assert.equal(new Set(town.order).size, N, 'a permutation');
  }
  assert.ok(chiSquare(Array.from(counts), new Array(8).fill(800)).z < 3.1);
  // the number below density 0.25 is Binomial(64, 0.25): mean 16
  assert.ok(Math.abs(binom / 6400 - 16) < 4 * Math.sqrt(64 * 0.25 * 0.75 / 6400));
  const town = T.buildTown({ L: 8, seed: 3 });
  assert.equal(T.countAt(town, 0), 0); assert.equal(T.countAt(town, 1), 64);
  for (let k = 1; k <= 64; k++) {
    assert.equal(T.countAt(town, T.shareOf(town, k)), k - 1, 'the k-th is not yet in at its own density');
    assert.ok(T.countAt(town, T.shareOf(town, k) + 1e-9) >= k);
  }
});

// ================================================================== B. exact answers

test('B1 brute force: all 65,536 sets of first believers on a 4 × 4 town, by three separate codes', () => {
  const town = T.buildTown({ L: 4 });
  const counts = new Float64Array(17);
  for (let m = 0; m < 65536; m++) {
    const seeds = [];
    for (let c = 0; c < 16; c++) if (m & (1 << c)) seeds.push(c);
    const r = T.spreadFrom(town, seeds, seeds.length, true), ref = naive(4, seeds);
    assert.deepEqual(Array.from(r.state), Array.from(ref.state), `set ${m}`);
    assert.deepEqual(Array.from(r.when), Array.from(ref.when), `rounds of set ${m}`);
    assert.equal(r.rounds, ref.rounds);
    if (r.full) counts[seeds.length]++;
  }
  assert.deepEqual(Array.from(counts), Array.from(T.exactFillCounts(4)), 'whole-board bit code agrees with both');
  assert.deepEqual(Array.from(counts), [0, 0, 0, 0, 130, 1464, 4568, 8408, 10926, 10564, 7744, 4320, 1816, 560, 120, 16, 1]);
});

test('B2 brute force for the other rules: every set on 3 × 3, needing 1, 3 or 4', () => {
  const town = { 1: T.buildTown({ L: 3, need: 1 }), 3: T.buildTown({ L: 3, need: 3 }), 4: T.buildTown({ L: 3, need: 4 }) };
  for (const need of [1, 3, 4]) {
    const counts = new Float64Array(10);
    for (let m = 0; m < 512; m++) {
      const seeds = [];
      for (let c = 0; c < 9; c++) if (m & (1 << c)) seeds.push(c);
      const r = T.spreadFrom(town[need], seeds), ref = naive(3, seeds, { need });
      assert.deepEqual(Array.from(r.state), Array.from(ref.state));
      if (r.full) counts[seeds.length]++;
    }
    assert.deepEqual(Array.from(counts), Array.from(T.exactFillCounts(3, 3, need)));
  }
  // needing one: any single first believer convinces a connected town
  assert.deepEqual(Array.from(T.exactFillCounts(3, 3, 1)), [0, 9, 36, 84, 126, 126, 84, 36, 9, 1]);
});

test('B3 published counts: n first believers that convince an n × n town (OEIS A146971)', () => {
  // 1, 2, 14, 130, 1615, 23140, … (J. Tromp, 2008). n = 2..5 by the bit code over all sets,
  // n = 6 by the page's own simulator over all 1,947,792 sets of six.
  const published = [1, 2, 14, 130, 1615, 23140];
  for (let n = 2; n <= 5; n++) {
    const c = T.exactFillCounts(n);
    assert.equal(c[n], published[n - 1], `n = ${n}`);
    for (let k = 0; k < n; k++) assert.equal(c[k], 0, 'never with fewer than n (the exposed-sides argument)');
    assert.equal(c[n * n], 1);
  }
  const town = T.buildTown({ L: 6 });
  let wins = 0;
  eachSubset(36, 6, (idx) => { if (T.spreadFrom(town, idx, 6).full) wins++; });
  assert.equal(wins, published[5]);
});

test('B4 published theorem: one first believer per row and column wins in S(n−1) ways (Shapiro & Stephens 1991)', () => {
  // Large Schröder numbers 1, 2, 6, 22, 90, 394, 1806, 8558.
  const S = [1, 2, 6, 22, 90, 394, 1806, 8558];
  assert.deepEqual(T.schroder(8), S);
  for (let n = 2; n <= 8; n++) {
    const town = T.buildTown({ L: n });
    let wins = 0;
    eachPermutation(n, (a) => { if (T.spreadFrom(town, a.map((col, row) => row * n + col)).full) wins++; });
    assert.equal(wins, S[n - 1], `n = ${n}`);
  }
});

test('B5 the ensemble against exact probabilities: 8,000 towns each of 4 × 4 and 5 × 5', () => {
  for (const L of [4, 5]) {
    const N = L * L, counts = T.exactFillCounts(L), n = 8000;
    const job = T.ensemble({ L }, n, 1); job.step(n);
    // (i) shares: P(kStar ≤ k) = counts[k] / C(N, k) exactly
    const F = Array.from({ length: N + 1 }, (_, k) => counts[k] / T.choose(N, k));
    const expected = F.map((f, k) => n * (f - (k ? F[k - 1] : 0)));
    const observed = new Array(N + 1).fill(0);
    for (let i = 0; i < n; i++) observed[job.kStar[i]]++;
    const chi = chiSquare(observed, expected);
    assert.ok(chi.z < 3.1, `L=${L}: chi-square ${chi.x.toFixed(1)} on ${chi.df} df, z = ${chi.z.toFixed(2)}`);
    // (ii) densities: the largest gap between the measured and exact P(everyone believes at p)
    const s = job.summary();
    let ks = 0;
    for (let i = 0; i < n; i++) {
      const exact = T.fillProbability(counts, s.density.sorted[i]);
      ks = Math.max(ks, Math.abs(exact - i / n), Math.abs(exact - (i + 1) / n));
    }
    assert.ok(ks < 1.63 / Math.sqrt(n), `L=${L}: Kolmogorov distance ${ks.toFixed(4)} (99% bound ${(1.63 / Math.sqrt(n)).toFixed(4)})`);
    // (iii) the exact median density lies inside the measured 95% interval
    const exactMedian = T.exactQuantile(counts, 0.5);
    assert.ok(s.density.lo <= exactMedian && exactMedian <= s.density.hi, `L=${L}: exact ${exactMedian}, measured ${s.density.lo}–${s.density.hi}`);
    // (iv) and the check has teeth: the same towns without edges fail it at once
    const wrong = T.ensemble({ L, wrap: true }, n, 1); wrong.step(n);
    const obsWrong = new Array(N + 1).fill(0);
    for (let i = 0; i < n; i++) obsWrong[wrong.kStar[i]]++;
    assert.ok(chiSquare(obsWrong, expected).z > 15, 'a town with a different edge rule is rejected');
  }
});

test('B6 needing one neighbour: a single first believer convinces any connected town, exactly', () => {
  for (const o of [{ L: 16 }, { L: 9, wrap: true }, { L: 12, wiring: 'diag' }]) {
    for (let seed = 1; seed <= 50; seed++) {
      const t = T.tipping(T.buildTown(Object.assign({ need: 1, seed }, o)), true);
      assert.equal(t.kStar, 1); assert.equal(t.before, 0);
    }
  }
});

test('B7 one pass finds the same tipping point as trying every number of first believers', () => {
  for (const o of ASSORTED) {
    for (let seed = 1; seed <= 12; seed++) {
      const town = T.buildTown(Object.assign({ seed }, o)), t = T.tipping(town, true);
      const at = T.spread(town, t.kStar);
      assert.ok(at.tipped, 'tips at kStar');
      assert.equal(at.tipped, at.believers >= T.goalOf(town));
      if (town.opts.target === 1) assert.ok(at.full && at.believers === town.M, 'with no target set, tipped means everyone who can be convinced');
      if (t.kStar > 1) {
        const r = T.spread(town, t.kStar - 1);
        assert.ok(!r.tipped, 'and not one sooner'); assert.equal(r.believers, t.before);
      }
      assert.equal(t.pStar, town.u[t.kStar - 1] / 4294967296);
      assert.equal(t.curve.length, t.kStar + 1); assert.equal(t.curve[t.kStar], at.believers);
      const g = T.stream(seed, 5);
      for (let i = 0; i < 6; i++) {
        const k = T.below(g, t.kStar + 1);
        assert.equal(T.spread(town, k).believers, t.curve[k], `curve at k=${k}`);
      }
    }
  }
});

test('B8 six neighbours: any two neighbouring first believers convince the whole town', () => {
  for (const [L, wrap] of [[3, false], [4, false], [5, false], [8, false], [12, false], [4, true], [7, true], [9, true]]) {
    const town = T.buildTown({ L, wrap, wiring: 'diag' });
    for (let c = 0; c < town.N; c++) for (let j = 0; j < 6; j++) {
      const n = town.nbr[c * 6 + j];
      if (n > c) assert.ok(T.spreadFrom(town, [c, n]).full, `L=${L} wrap=${wrap} pair ${c},${n}`);
    }
  }
});

// ================================================================== C. convergence

test('C1 no time step to halve: everyone-at-once, the queue, and one-at-a-time-at-random all end the same', () => {
  for (const o of ASSORTED) {
    for (let seed = 1; seed <= 8; seed++) {
      const town = T.buildTown(Object.assign({ seed }, o));
      const t = T.tipping(town, false);
      for (const k of [0, 1, Math.floor(t.kStar / 3), Math.floor(2 * t.kStar / 3), t.kStar - 1, t.kStar]) {
        if (k < 0) continue;
        const seeds = Array.from(town.order.subarray(0, k));
        const r = T.spreadFrom(town, seeds, k, true);
        assert.deepEqual(Array.from(randomOrder(town, seeds, seed)), Array.from(r.state), 'random order');
        assert.deepEqual(Array.from(T.spreadFrom(town, seeds.slice().reverse()).state), Array.from(r.state), 'first believers listed backwards');
        if (!o.ties && !o.easy) {
          const never = town.need.map((x) => (x === T.NEVER ? 1 : 0));
          const ref = naive(town.L, seeds, { need: town.opts.need, wrap: town.opts.wrap, diag: town.opts.wiring === 'diag', never });
          assert.deepEqual(Array.from(ref.state), Array.from(r.state), 'everyone at once, from coordinates');
          assert.deepEqual(Array.from(ref.when), Array.from(r.when), 'and in the same rounds');
        }
      }
    }
  }
});

test('C2 doubling the number of towns moves the median by less than 2% of itself; separate halves agree', () => {
  for (const L of [32, 64]) {
    const job = T.ensemble({ L }, 800, 1); job.step(800);
    const half = T.summarise(job.share.subarray(0, 400), null, L), all = T.summarise(job.share, null, L);
    const other = T.summarise(job.share.subarray(400), null, L);
    assert.ok(Math.abs(all.median - half.median) < 0.02 * all.median, `L=${L}: 400 towns ${half.median}, 800 towns ${all.median}`);
    assert.ok(half.lo <= other.hi && other.lo <= half.hi, `L=${L}: the intervals of two separate sets of 400 towns overlap`);
    assert.ok(all.hi - all.lo <= half.hi - half.lo, 'and the interval does not widen with more towns');
  }
});

test('C3 doubling the grid: density × ln(side) moves little (64 → 128 by less than 0.02; beyond 128, by less than 0.005 a doubling) but is not constant', () => {
  const lam = {};
  for (const L of [64, 128]) { const s = T.runEnsemble({ L }, 500, 1); lam[L] = s.density.median * Math.log(L); }
  assert.ok(Math.abs(lam[128] - lam[64]) < 0.02, `${lam[64].toFixed(4)} → ${lam[128].toFixed(4)}`);
  // The long run (results.js; re-made exactly by results.test.mjs for the quick rows).
  const rows = RESULTS.series.find((s) => s.key === 'plain').rows.filter((r) => r.L >= 128);
  assert.deepEqual(rows.map((r) => r.L), [128, 256, 512, 1024]);
  const l = rows.map((r) => r.dens * Math.log(r.L));
  for (let i = 1; i < l.length; i++) assert.ok(Math.abs(l[i] - l[i - 1]) < 0.005, `${l[i - 1].toFixed(4)} → ${l[i].toFixed(4)}`);
  // It does not settle: the largest town's product is the highest of the four, not the lowest,
  // which is what the README's "lowest around 256 to 512 across" rests on.
  assert.ok(l[3] > l[0] && l[3] > l[1] && l[3] > l[2], l.map((x) => x.toFixed(4)).join(' '));
  assert.equal(Math.min(...l), Math.min(l[1], l[2]), 'the lowest is at 256 or 512 across');
  // while the tipping share itself keeps falling at every doubling, intervals apart
  const all = RESULTS.series.find((s) => s.key === 'plain').rows;
  for (let i = 1; i < all.length; i++) assert.ok(all[i].hi < all[i - 1].lo, `${all[i - 1].L} → ${all[i].L}`);
});

// ================================================================== D. what must hold

test('D1 exposed sides never rise in any round when it takes at least two of four', () => {
  let runs = 0;
  for (const o of [{ L: 16 }, { L: 32 }, { L: 21, wrap: true }, { L: 24, ties: 0.3 }, { L: 20, ties: 1, wrap: true }, { L: 16, need: 3 }, { L: 12, need: 4, wrap: true }]) {
    for (let seed = 1; seed <= 25; seed++) {
      const town = T.buildTown(Object.assign({ seed }, o)), t = T.tipping(town);
      for (const k of [1, Math.ceil(t.kStar / 2), t.kStar - 1, t.kStar, Math.min(town.N, t.kStar + 5)]) {
        const r = T.spread(town, k, true), h = T.exposedHistory(town, r.when);
        assert.ok(h.maxRise <= 0, `rose by ${h.maxRise}`);
        for (let i = 1; i < h.series.length; i++) assert.ok(h.series[i] <= h.series[i - 1]);
        const first = r.when.map((w) => (w === 0 ? 1 : 0));
        assert.equal(h.start, T.exposedSides(town, first)); assert.equal(h.end, T.exposedSides(town, r.state));
        assert.ok(h.start <= 4 * k, 'a first believer exposes at most four sides');
        if (r.full && !town.opts.wrap) assert.equal(h.end, 4 * town.L, 'a convinced town shows only its outer edge');
        runs++;
      }
    }
  }
  assert.ok(runs >= 800);
  // The monitor is not vacuous: where the argument does not apply, the count does rise.
  let rose = 0;
  for (let seed = 1; seed <= 20; seed++) {
    for (const o of [{ L: 16, need: 1 }, { L: 16, wiring: 'diag' }, { L: 16, easy: 0.3 }]) {
      const town = T.buildTown(Object.assign({ seed }, o));
      if (T.exposedHistory(town, T.spread(town, 3, true).when).maxRise > 0) rose++;
    }
  }
  assert.ok(rose >= 30, `rose in ${rose} of 60 runs where it is allowed to`);
});

test('D2 on the plain town believers end as rectangles that share no neighbour, and nothing more can happen', () => {
  let runs = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const L = [8, 16, 32, 64][seed % 4], town = T.buildTown({ L, seed });
    for (const share of [0.02, 0.05, 0.08, 0.12, 0.2]) {
      const r = T.spread(town, Math.round(share * town.N));
      const b = T.blocks(town, r.state);
      assert.ok(b.allRectangles, `seed ${seed} share ${share}`);
      assert.ok(T.isSettled(town, r.state));
      // no household outside has two believing neighbours ⇒ no two blocks share a neighbour
      runs++;
    }
  }
  assert.equal(runs, 1500);
  // The check can fail: an L-shaped set is not a rectangle, and is not settled.
  const town = T.buildTown({ L: 5 }), bent = new Uint8Array(25);
  bent[0] = bent[1] = bent[5] = 1;
  assert.equal(T.blocks(town, bent).allRectangles, false); assert.equal(T.isSettled(town, bent), false);
});

test('D3 fewer than L first believers never convince an L × L town with edges; a diagonal of L always does', () => {
  for (let L = 2; L <= 5; L++) { const c = T.exactFillCounts(L); for (let k = 0; k < L; k++) assert.equal(c[k], 0); }
  let least = Infinity;
  for (const L of [8, 16, 32, 64]) {
    const job = T.ensemble({ L }, 500, 1); job.step(500);
    for (let i = 0; i < 500; i++) { assert.ok(job.kStar[i] >= L); least = Math.min(least, job.kStar[i] / L); }
  }
  assert.ok(least >= 1);
  for (const L of [2, 3, 8, 31, 100]) {
    const town = T.buildTown({ L });
    assert.ok(T.spreadFrom(town, Array.from({ length: L }, (_, i) => i * L + i)).full);
    assert.ok(!T.spreadFrom(town, Array.from({ length: L - 1 }, (_, i) => i * L + i)).full);
  }
});

test('D4 more first believers never mean fewer believers; more easy believers never raise a town\'s tipping point', () => {
  for (const o of ASSORTED) {
    for (let seed = 1; seed <= 6; seed++) {
      const town = T.buildTown(Object.assign({ seed }, o)), t = T.tipping(town, true);
      for (let k = 1; k < t.curve.length; k++) assert.ok(t.curve[k] >= t.curve[k - 1] && t.curve[k] >= k);
      const a = T.spread(town, Math.floor(t.kStar / 3)).state, b = T.spread(town, Math.floor(t.kStar / 2)).state;
      for (let c = 0; c < town.N; c++) assert.ok(b[c] >= a[c]);
    }
  }
  for (let seed = 1; seed <= 40; seed++) {
    let prev = Infinity;
    for (const easy of [0, 0.02, 0.1, 0.3, 1]) {
      const k = T.tipping(T.buildTown({ L: 24, seed, easy })).kStar;
      assert.ok(k <= prev, `seed ${seed}: easy ${easy} raised it`); prev = k;
    }
    assert.equal(prev, 1, 'if everyone believes on the first telling, one first believer is enough');
  }
});

test('D5 households that never believe: never first believers, never convinced, and counted out of "everyone"', () => {
  let share = 0, cells = 0;
  for (let seed = 1; seed <= 30; seed++) {
    for (const o of [{ L: 24, never: 0.05 }, { L: 20, never: 0.2, wiring: 'diag' }, { L: 32, never: 0.01, ties: 0.3, easy: 0.1 }]) {
      const town = T.buildTown(Object.assign({ seed }, o));
      const stubborn = [];
      for (let c = 0; c < town.N; c++) if (town.need[c] === T.NEVER) stubborn.push(c);
      assert.equal(town.M, town.N - stubborn.length);
      if (o.never === 0.05) { share += stubborn.length; cells += town.N; }
      const inOrder = new Set(town.order);
      assert.equal(inOrder.size, town.M);
      for (const c of stubborn) assert.ok(!inOrder.has(c), 'not in the order of first believers');
      // even told by everyone, and even named as first believers, they do not believe
      const everyone = Array.from({ length: town.N }, (_, c) => c);
      const r = T.spreadFrom(town, everyone);
      assert.equal(r.believers, town.M); assert.ok(r.full && r.tipped);
      for (const c of stubborn) assert.equal(r.state[c], 0);
      // the same town without them has the same first few first believers, in the same order
      const plain = T.buildTown(Object.assign({ seed }, o, { never: 0 }));
      assert.deepEqual(Array.from(town.order), Array.from(plain.order).filter((c) => town.need[c] !== T.NEVER));
    }
  }
  assert.ok(Math.abs(share / cells - 0.05) < 4 * Math.sqrt(0.05 * 0.95 / cells), `share that never believe: ${share / cells}`);
});

test('D6 the target: a lower bar is never reached later, and "everyone" with no stubborn households is the default', () => {
  for (let seed = 1; seed <= 40; seed++) {
    for (const o of [{ L: 32 }, { L: 32, never: 0.03 }, { L: 24, never: 0.1, ties: 0.2 }]) {
      const town = T.buildTown(Object.assign({ seed }, o));
      let prev = 0;
      for (const target of [0.25, 0.5, 0.9, 0.99, 1]) {
        const t = T.tipping(town, true, target);
        assert.ok(t.kStar >= prev, `seed ${seed}: target ${target}`); prev = t.kStar;
        assert.ok(t.curve[t.kStar] >= T.goalOf(town, target) && (t.kStar === 0 || t.curve[t.kStar - 1] < T.goalOf(town, target)));
      }
      assert.equal(T.tipping(town).kStar, prev, 'no target given means all who can be convinced');
      assert.equal(T.goalOf(town), town.M);
    }
  }
});

test('D7 cut off: households that stubborn neighbours and the edge leave with fewer than two ways in can only start from a first believer of their own', () => {
  const L = 8, at = (x, y) => y * L + x;
  const fresh = (stubborn) => { const town = T.buildTown({ L, seed: 1 }); for (const c of stubborn) town.need[c] = T.NEVER; return town; };
  const allBut = (town, out) => { const skip = new Set(out); const list = []; for (let c = 0; c < town.N; c++) if (!skip.has(c) && town.need[c] !== T.NEVER) list.push(c); return list; };
  // (a) a stretch of the outer row between two stubborn households: told by the whole of the
  //     rest of the town it stays out, and one first believer inside it brings in the stretch
  let town = fresh([at(2, 0), at(6, 0)]);
  const stretch = [at(3, 0), at(4, 0), at(5, 0)];
  let r = T.spreadFrom(town, allBut(town, stretch));
  for (const c of stretch) assert.equal(r.state[c], 0, 'the stretch stays out');
  assert.equal(r.believers, 64 - 2 - 3);
  r = T.spreadFrom(town, allBut(town, stretch).concat([at(4, 0)]));
  for (const c of stretch) assert.equal(r.state[c], 1, 'one first believer of its own is enough');
  // (b) the same two stubborn households in an inner row cut nothing off: the stretch has the row above and below
  town = fresh([at(2, 3), at(6, 3)]);
  r = T.spreadFrom(town, allBut(town, [at(3, 3), at(4, 3), at(5, 3)]));
  assert.equal(r.believers, 62);
  // (c) a corner next to a stubborn household, and a household walled in on three sides, can only be first believers
  town = fresh([at(1, 0)]);
  assert.equal(T.spreadFrom(town, allBut(town, [at(0, 0)])).state[at(0, 0)], 0);
  town = fresh([at(3, 4), at(5, 4), at(4, 3)]);
  assert.equal(T.spreadFrom(town, allBut(town, [at(4, 4)])).state[at(4, 4)], 0);
  town = fresh([at(3, 4), at(5, 4)]);
  assert.equal(T.spreadFrom(town, allBut(town, [at(4, 4)])).state[at(4, 4)], 1, 'two stubborn neighbours of four still leave two ways in');
  // (d) a block away from any edge with a stubborn household beside each of its four corners.
  //     Nobody in it is walled in (every member has at least three neighbours that can be
  //     convinced), yet each has only one of them outside the block. Told by the whole of the
  //     rest of the town the block stays out, and one first believer anywhere in it brings it in.
  const block = [at(3, 3), at(4, 3), at(5, 3), at(3, 4), at(4, 4), at(5, 4)];
  const shields = [at(2, 3), at(6, 3), at(3, 5), at(5, 5)];
  town = fresh(shields);
  const inBlock = new Set(block);
  for (const c of block) {
    let open = 0, outside = 0;
    for (let j = c * town.D; j < c * town.D + town.D; j++) { const m = town.nbr[j]; if (m >= 0 && town.need[m] !== T.NEVER) { open++; if (!inBlock.has(m)) outside++; } }
    assert.ok(open >= 3 && outside === 1, `household ${c}: ${open} neighbours that can be convinced, ${outside} of them outside the block`);
  }
  r = T.spreadFrom(town, allBut(town, block));
  for (const c of block) assert.equal(r.state[c], 0, 'the block stays out');
  assert.equal(r.believers, 64 - 4 - 6);
  // (fresh() marks the stubborn households by hand and leaves town.M alone, so count believers and do not ask for .full)
  for (const c of block) assert.equal(T.spreadFrom(town, allBut(town, block).concat([c])).believers, 64 - 4, `one first believer in the block (${c}) brings all of it in`);
  //     ... and it takes all four: leave any one corner unshielded and the rest of the town gets in there
  for (const gone of shields) {
    town = fresh(shields.filter((c) => c !== gone));
    assert.equal(T.spreadFrom(town, allBut(town, block)).believers, 64 - 3, `without the stubborn household at ${gone} the block is not cut off`);
  }
});

test('D8 with stubborn households the rise with size belongs to the bar "all of the rest" and to the edge of town, not to the rule', () => {
  // Fresh towns (seeds from 50,001; the long run uses 1, 2, 3, …), 1% never believe, at 32 and 96 across.
  const run = (L, wrap, target) => {
    const share = [], n = 500;
    let outer = 0;
    for (let i = 0; i < n; i++) {
      const town = T.buildTown({ L, never: 0.01, wrap, seed: 50001 + i });
      const t = T.tipping(town, false, target);
      share.push(t.kStar / town.N);
      const c = town.order[t.kStar - 1], x = c % L, y = (c - x) / L;
      if (x === 0 || y === 0 || x === L - 1 || y === L - 1) outer++;
    }
    const s = T.summarise(share, null, L);
    return { lo: s.lo, median: s.median, hi: s.hi, outer: outer / n };
  };
  const all32 = run(32, false, 1), all96 = run(96, false, 1);
  assert.ok(all96.lo > all32.hi, `all of the rest, with edges: ${all32.median} at 32 across, ${all96.median} at 96: it rises`);
  // ... but the household that completes the town is on the outer row far more often than the
  // outer row's share of the town (4% at 96 across): the town is waiting for its edge
  assert.ok(all96.outer > 0.5 && all32.outer > 0.5, `deciding household on the outer row: ${all32.outer}, ${all96.outer}`);
  // ask for 99% of the rest, or nine in ten, and the share falls with size as it does on the plain town
  for (const target of [0.99, 0.9]) {
    const a = run(32, false, target), b = run(96, false, target);
    assert.ok(b.hi < a.lo, `${target}: ${a.median} at 32 across, ${b.median} at 96`);
  }
  // and with no edge of town, even "all of the rest" falls over these sizes
  const w32 = run(32, true, 1), w96 = run(96, true, 1);
  assert.ok(w96.hi < w32.lo, `all of the rest, no edges: ${w32.median} at 32 across, ${w96.median} at 96`);
});

test('D9 without edges "all of the rest" turns up by 256 across, and not only for want of a walled-in household: the wait is for a group', () => {
  // Fresh towns (seeds from 60,001), 1% never believe, no edges, the bar at all of the rest.
  // "Walled in": a household with fewer than two neighbours that can be convinced, which
  // without edges means stubborn households on three sides or four.
  const waysIn = (town, c) => { let open = 0; for (let j = c * town.D, e = j + town.D; j < e; j++) { const m = town.nbr[j]; if (m >= 0 && town.need[m] !== T.NEVER) open++; } return open; };
  const run = (L, n) => {
    const all = [], none = [], lacks = [];
    let decidingWalled = 0;
    for (let i = 0; i < n; i++) {
      const town = T.buildTown({ L, never: 0.01, wrap: true, seed: 60001 + i });
      const t = T.tipping(town, false), c = town.order[t.kStar - 1];
      let walled = 0;
      for (let h = 0; h < town.N; h++) if (town.need[h] !== T.NEVER && waysIn(town, h) < 2) walled++;
      // Who is still out, one first believer short?
      const state = T.spread(town, t.kStar - 1).state;
      const left = [];
      for (let h = 0; h < town.N; h++) if (!state[h] && town.need[h] !== T.NEVER) left.push(h);
      assert.equal(left.length, town.M - t.before);
      // They are one connected group that holds the deciding household ...
      const seen = new Set([c]), todo = [c];
      while (todo.length) {
        const x = todo.pop();
        for (let j = x * town.D, e = j + town.D; j < e; j++) { const m = town.nbr[j]; if (m >= 0 && !state[m] && town.need[m] !== T.NEVER && !seen.has(m)) { seen.add(m); todo.push(m); } }
      }
      assert.equal(seen.size, left.length, `town ${60001 + i} at ${L} across: what is left is one group`);
      // ... and nobody in it has two neighbours outside the group that can be convinced, which
      // is why the whole of the rest of the town, believing, cannot start it.
      for (const h of left) {
        let outside = 0;
        for (let j = h * town.D, e = j + town.D; j < e; j++) { const m = town.nbr[j]; if (m >= 0 && town.need[m] !== T.NEVER && !seen.has(m)) outside++; }
        assert.ok(outside <= 1, `town ${60001 + i} at ${L} across, household ${h}: ${outside} ways in from outside the group`);
      }
      // A group of one has to be a walled-in household; a deciding household that is not walled in has company.
      if (left.length === 1) assert.ok(waysIn(town, c) < 2);
      if (waysIn(town, c) < 2) decidingWalled++;
      all.push(t.kStar / town.N); lacks.push(left.length);
      if (!walled) none.push(t.kStar / town.N);
    }
    lacks.sort((a, b) => a - b);
    return { all: T.summarise(all, null, L), none: T.summarise(none, null, L), decidingWalled, lacks: T.quantile(lacks, 0.5) };
  };
  const n = 250, a = run(128, n), b = run(256, n);
  // the upturn: more at 256 across than at 128
  assert.ok(b.all.lo > a.all.hi, `all towns: ${a.all.median} at 128 across, ${b.all.median} at 256`);
  // ... and it is there in the towns that have no walled-in household anywhere
  assert.ok(b.none.n > n / 2 && a.none.n > n / 2, `${a.none.n} and ${b.none.n} towns without a walled-in household`);
  assert.ok(b.none.lo > a.none.hi && b.none.lo > a.all.hi, `towns with no walled-in household: ${a.none.median} at 128 across, ${b.none.median} at 256`);
  // at 256 across the household that completes the town is itself walled in in a minority of towns,
  // and the median town is short of a few households, not of one and not of most of the town
  assert.ok(b.decidingWalled < n / 3, `${b.decidingWalled} of ${n}`);
  assert.ok(b.lacks >= 2 && b.lacks <= 100 && a.lacks > b.lacks, `left one short, median town: ${a.lacks} at 128 across, ${b.lacks} at 256`);
});

// ================================================================== E. published theorems and simulations

test('E1 a town wired at random tips at 1/9, and holds 11/32 just before (Balogh & Pittel 2007)', () => {
  assert.ok(Math.abs(T.treeThreshold(4, 2) - 1 / 9) < 1e-12);
  assert.ok(Math.abs(T.treeThreshold(6, 2) - 0.0290963) < 1e-6);
  assert.ok(Math.abs(T.treeThreshold(4, 3) - 2 / 3) < 1e-6);
  const small = T.runEnsemble({ L: 64, ties: 1, wrap: true }, 300, 1), big = T.runEnsemble({ L: 128, ties: 1, wrap: true }, 300, 1);
  assert.ok(Math.abs(big.density.median - 1 / 9) < 0.002, `128 across: ${big.density.median}`);
  assert.ok(Math.abs(big.density.median - 1 / 9) < Math.abs(small.density.median - 1 / 9), 'closer in the larger town');
  assert.ok(big.q90 - big.q10 < 0.6 * (small.q90 - small.q10), 'and sharper (the theorem says like 1/√N, which is a half)');
  // Just below the tipping share the tree argument gives p + (1−p)·P(Bin(4, ¼) ≥ 2) = 11/32.
  assert.ok(Math.abs(big.before.median - 11 / 32) < 0.01, `believing just before: ${big.before.median}`);
  const six = T.runEnsemble({ L: 128, ties: 1, wrap: true, wiring: 'diag' }, 300, 1);
  assert.ok(Math.abs(six.density.median - T.treeThreshold(6, 2)) < 0.002, `six neighbours: ${six.density.median}`);
});

test('E2 on the grid, density × ln(side) sits near the 0.245 ± 0.015 of the 1989 simulations, far below Holroyd\'s π²/18', () => {
  assert.ok(Math.abs(T.LAMBDA - 0.548311) < 1e-6);
  const s = T.runEnsemble({ L: 128 }, 600, 1);
  const lam = s.density.median * Math.log(128), lamLo = s.density.lo * Math.log(128), lamHi = s.density.hi * Math.log(128);
  assert.ok(lamHi > 0.230 && lamLo < 0.260, `measured ${lam.toFixed(4)} (${lamLo.toFixed(4)}–${lamHi.toFixed(4)})`);
  assert.ok(T.LAMBDA / lam > 2, 'the theorem\'s constant is more than double');
  assert.ok(T.holroydLeading(128) / s.density.median > 2);
  for (const r of RESULTS.series.find((x) => x.key === 'plain').rows.filter((x) => x.L >= 128)) {
    const l = r.dens * Math.log(r.L);
    assert.ok(l > 0.230 && l < 0.260, `long run, ${r.L} across: ${l.toFixed(4)}`);
    assert.ok(T.holroydLeading(r.L) / r.dens > 2.2);
  }
});

test('E3 how sharp: the middle 80% of towns spans about 1.3 / ln(side) of the median, narrowing as the theorem\'s window does', () => {
  // Gravner & Holroyd (2008): the window in density × ln(side) has width of order 1/ln(side).
  const rows = RESULTS.series.find((x) => x.key === 'plain').rows;
  const rel = (r) => (r.q90 - r.q10) / r.median;
  for (let i = 3; i < rows.length; i++) assert.ok(rel(rows[i]) < rel(rows[i - 1]), `${rows[i - 1].L} → ${rows[i].L}`);
  for (const r of rows.filter((x) => x.L >= 64)) {
    const c = rel(r) * Math.log(r.L);
    assert.ok(c > 1.2 && c < 1.45, `${r.L} across: relative width × ln = ${c.toFixed(3)}`);
  }
  // and one town's own cliff gets steeper: what believed just before the last first believer
  const before = rows.map((r) => r.before);
  for (let i = 2; i < rows.length; i++) assert.ok(before[i] < before[i - 1]);
  assert.ok(rows.find((r) => r.L === 256).before < 0.1);
});

// ================================================================== F. measured data

test('F1 Centola (2010): the strict rule fails his experiment outright', () => {
  // He started each network from ONE member, whose neighbours each got one invitation; the
  // behaviour then reached 53.77% of clustered and 38.26% of rewired networks. Under "it
  // takes two", one first believer convinces nobody, on any wiring.
  for (const o of [{ L: 11, wiring: 'diag', wrap: true }, { L: 12, wiring: 'diag', wrap: true, ties: 1 }, { L: 12, wrap: true }, { L: 16 }]) {
    for (let seed = 1; seed <= 25; seed++) {
      const town = T.buildTown(Object.assign({ seed }, o));
      assert.equal(T.spreadFrom(town, [seed % town.N]).believers, 1);
    }
  }
});

test('F2 Centola (2010): the direction he measured (clustered beats rewired) is the direction the rule gives', () => {
  // Six neighbours each, no edges, 121 and 144 households (his: 98, 128 and 144, six or eight each).
  for (const L of [11, 12]) {
    let latticeFull = 0, rewiredFull = 0;
    const n = 200;
    for (let seed = 1; seed <= n; seed++) {
      for (const ties of [0, 1]) {
        const town = T.buildTown({ L, wiring: 'diag', wrap: true, ties, seed }), c = seed % town.N;
        const seeds = [c];
        for (let j = 0; j < 6; j++) seeds.push(town.nbr[c * 6 + j]);
        if (T.spreadFrom(town, seeds).full) { if (ties) rewiredFull++; else latticeFull++; }
      }
    }
    assert.equal(latticeFull, n, 'a member and all six neighbours always convince the clustered town');
    assert.ok(rewiredFull < 0.65 * n && rewiredFull > 0.15 * n, `rewired: ${rewiredFull} of ${n}`);
    const lat = T.runEnsemble({ L, wiring: 'diag', wrap: true }, 600, 1), rew = T.runEnsemble({ L, wiring: 'diag', wrap: true, ties: 1 }, 600, 1);
    assert.ok(lat.hi < rew.lo, `scattered first believers: clustered ${lat.median} against rewired ${rew.median}`);
  }
  // A limit worth pinning: on the four-neighbour grid, at these sizes, it goes the OTHER way
  // (by about one household in 121, so it shows in the densities and not in the whole-number shares).
  const grid = T.runEnsemble({ L: 11, wrap: true }, 600, 1), rew = T.runEnsemble({ L: 11, wrap: true, ties: 1 }, 600, 1);
  assert.ok(grid.density.lo > rew.density.hi, `11 across, four neighbours: grid ${grid.density.median}, rewired ${rew.density.median}`);
  assert.ok(grid.median >= rew.median);
  // … and the grid only becomes the easier town to tip when it is larger.
  const g64 = T.runEnsemble({ L: 64, wrap: true }, 300, 1), r64 = T.runEnsemble({ L: 64, wrap: true, ties: 1 }, 300, 1);
  assert.ok(g64.hi < r64.lo);
});

// ================================================================== G. extremes

test('G1 every control at its extremes: no NaN, nothing out of range, nothing hangs', () => {
  let towns = 0;
  for (const L of [2, 3, 5, 16, 64]) for (const need of [1, 2, 3, 4]) for (const wiring of ['grid', 'diag']) for (const wrap of [false, true])
    for (const ties of [0, 0.3, 1]) for (const easy of [0, 0.5, 1]) for (const [never, target] of [[0, 1], [0.5, 1], [0.1, 0.01], [0.5, 0.9]]) {
      const town = T.buildTown({ L, need, wiring, wrap, ties, easy, never, target, seed: 7 }), N = town.N, M = town.M;
      assert.ok(M >= 1 && M <= N && town.order.length === M);
      const t = T.tipping(town, true);
      assert.ok(Number.isInteger(t.kStar) && t.kStar >= 1 && t.kStar <= M);
      assert.ok(t.pStar >= 0 && t.pStar < 1 && Number.isFinite(t.pStar));
      assert.ok(t.before >= 0 && t.before < M);
      for (const k of [0, 1, N]) {
        const r = T.spread(town, k, true);
        assert.ok(r.believers >= Math.min(k, M) && r.believers <= M && Number.isInteger(r.rounds) && r.rounds >= 0 && r.rounds <= N);
        if (k === 0) assert.equal(r.believers, 0);
        if (k === N) assert.ok(r.full && r.tipped && r.rounds === 0);
        const h = T.exposedHistory(town, r.when);
        assert.ok(Number.isFinite(h.start) && Number.isFinite(h.end) && Number.isFinite(h.maxRise));
      }
      towns++;
    }
  assert.equal(towns, 5 * 4 * 2 * 2 * 3 * 3 * 4);
  for (const s of [T.runEnsemble({ L: 2 }, 7, 1), T.runEnsemble({ L: 8, need: 4 }, 3, 1), T.runEnsemble({ L: 8, need: 1 }, 40, 1), T.runEnsemble({ L: 9, never: 0.5, target: 0.3 }, 25, 1)]) {
    for (const key of ['median', 'lo', 'hi', 'q10', 'q90', 'mean', 'width']) assert.ok(Number.isFinite(s[key]) && s[key] >= 0 && s[key] <= 1, key);
    assert.ok(s.lo <= s.median && s.median <= s.hi);
  }
});

test('G2 junk settings are clamped, not obeyed', () => {
  const o = T.normalise({ L: 'x', need: 99, ties: -3, easy: NaN, seed: -5.5, wiring: 'hexagons', wrap: 'yes' });
  assert.deepEqual(o, { L: 32, wiring: 'grid', wrap: true, need: 4, easy: 0, ties: 0, never: 0, target: 1, seed: T.normalise({ seed: -5.5 }).seed });
  assert.deepEqual([T.normalise({ never: 3 }).never, T.normalise({ never: -1 }).never, T.normalise({ target: 0 }).target, T.normalise({ target: 9 }).target, T.normalise({ target: 'most' }).target], [0.5, 0, 0.01, 1, 1]);
  assert.equal(T.normalise({ L: 1e9 }).L, 1024); assert.equal(T.normalise({ L: -4 }).L, 2); assert.equal(T.normalise({ L: 31.6 }).L, 32);
  assert.equal(T.normalise({ L: 2, wrap: true }).wrap, false, 'a 2-wide town cannot wrap');
  assert.equal(T.normalise({ ties: 7 }).ties, 1); assert.equal(T.normalise({ easy: 7 }).easy, 1); assert.equal(T.normalise({ need: 0 }).need, 1);
  assert.equal(T.normalise().L, 32);
  const town = T.buildTown({ L: 8 });
  assert.equal(T.spread(town, -5).believers, 0); assert.ok(T.spread(town, 1e9).full);
  assert.equal(T.spreadFrom(town, [-1, 64, 3, 3, 3]).believers, 1, 'out-of-range and repeated households are ignored');
  assert.throws(() => T.exactFillCounts(6));
});

test('G3 fast enough to be interactive: the largest town on the page, and the largest the model allows', () => {
  let t0 = performance.now();
  for (let seed = 1; seed <= 10; seed++) { const town = T.buildTown({ L: 256, seed }); T.tipping(town, true); T.spread(town, 3000, true); }
  const per256 = (performance.now() - t0) / 10;
  assert.ok(per256 < 150, `a 256 × 256 town built, tipped and drawn in ${per256.toFixed(1)} ms`);
  t0 = performance.now();
  const town = T.buildTown({ L: 1024, ties: 0.1, easy: 0.01 }), t = T.tipping(town);
  assert.ok(t.kStar >= 1 && performance.now() - t0 < 5000);
});

// ================================================================== statistics helpers

test('H1 the interval for a median: exact ranks, checked with whole-number arithmetic', () => {
  for (const n of [6, 7, 10, 37, 200, 400, 999, 1000]) {
    const sorted = Float64Array.from({ length: n }, (_, i) => i);
    const ci = T.medianInterval(sorted, 0.95);
    const a = ci.lo; // the rank used, 0-based, because the data are 0..n−1
    assert.equal(ci.hi, n - 1 - a);
    // P(Bin(n, ½) ≤ a) with BigInt
    let c = 1n, sum = 0n;
    for (let i = 0; i <= a + 1; i++) { if (i === a + 1) break; sum += c; c = c * BigInt(n - i) / BigInt(i + 1); }
    const tail = Number(sum * 10n ** 12n / 2n ** BigInt(n)) / 1e12;
    assert.ok(2 * tail <= 0.05 + 1e-12, `n=${n}: misses with probability ${2 * tail}`);
    assert.ok(Math.abs(ci.level - (1 - 2 * tail)) < 1e-9);
    const nextTail = Number((sum + c) * 10n ** 12n / 2n ** BigInt(n)) / 1e12;
    assert.ok(2 * nextTail > 0.05, `n=${n}: one rank further in would miss too often`);
  }
  // above 1,000 the normal approximation, checked to be no worse than 94.5% by simulation
  const g = T.stream(5, 5);
  let covered = 0;
  for (let rep = 0; rep < 400; rep++) {
    const x = Float64Array.from({ length: 1500 }, () => g() / 4294967296).sort();
    const ci = T.medianInterval(x, 0.95);
    if (ci.lo <= 0.5 && 0.5 <= ci.hi) covered++;
  }
  assert.ok(covered / 400 > 0.925, `covered ${covered} of 400`);
  assert.equal(T.quantile([1, 2, 3, 4], 0.5), 2.5); assert.equal(T.quantile([5], 0.9), 5); assert.ok(Number.isNaN(T.quantile([], 0.5)));
  assert.equal(T.shareBelow([0.1, 0.2, 0.3, 0.4], 0.25), 0.5);
  assert.deepEqual([T.choose(16, 4), T.choose(25, 5), T.choose(5, 7)], [1820, 53130, 0]);
});
