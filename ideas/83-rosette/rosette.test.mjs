// Rules and geometry of Rosette, checked against a reference simulator (ref.mjs) that moves a point and
// reflects it, and never uses the chord formulas. Node built-ins only. Run: node --test ideas/83-rosette/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { simulate, popsByRule } from './ref.mjs';

const R = createRequire(import.meta.url)('./rosette.js');
const rand = R.rng(20260612);
const between = (a, b) => a + (b - a) * rand();
const randomPsi = () => between(-R.PSI_MAX, R.PSI_MAX);

function randomBoard(nGems, K) {
  const gems = [];
  for (let i = 0; i < nGems; i++) {
    const a = between(0, R.TAU);
    const rho = Math.sqrt(rand()) * R.FIELD;
    gems.push({ x: rho * Math.cos(a), y: rho * Math.sin(a), c: Math.floor(rand() * 3) });
  }
  return { K, gems };
}

test('each bounce moves the hit point round the wall by exactly pi - 2psi (reference reflection vs the formula)', (t) => {
  let worst = 0;
  for (let i = 0; i < 2000; i++) {
    const psi = randomPsi();
    const K = 2 + Math.floor(rand() * 8);
    const ref = simulate([], psi, K, R.REACH);
    const g = R.geometry(psi, K);
    for (let k = 1; k <= K; k++) {
      worst = Math.max(worst, Math.hypot(ref.bounces[k - 1].x - g.pts[2 * k], ref.bounces[k - 1].y - g.pts[2 * k + 1]));
    }
  }
  t.diagnostic(`2000 random aims, 2 to 9 bounces each: largest disagreement between the reflected path and the formula ${worst.toExponential(2)}`);
  assert.ok(worst < 1e-8, `largest disagreement found ${worst}`);
});

test('every chord is 2cos(psi) long and the whole path stays outside the circle of radius |sin psi|, touching it', (t) => {
  let worstLen = 0;
  let worstCaustic = 0;
  for (let i = 0; i < 1000; i++) {
    const psi = randomPsi();
    const K = 3 + Math.floor(rand() * 7);
    const ref = simulate([], psi, K, R.REACH);
    // arc length of the first chord is the first bounce's s; the total is K chords
    worstLen = Math.max(worstLen, Math.abs(ref.length / K - 2 * Math.cos(psi)));
    worstCaustic = Math.max(worstCaustic, Math.abs(ref.minCentre - Math.abs(Math.sin(psi))));
  }
  t.diagnostic(`1000 random aims: largest chord-length error ${worstLen.toExponential(2)}, largest caustic-radius error ${worstCaustic.toExponential(2)}`);
  assert.ok(worstLen < 1e-9, `chord length error ${worstLen}`);
  assert.ok(worstCaustic < 1e-9, `caustic radius error ${worstCaustic}`);
});

test('first-touch times agree with the reference to 1e-6 for random boards and aims; no gem is touched in one and not the other', (t) => {
  let n = 0;
  let worst = 0;
  let grazing = 0;
  for (let b = 0; b < 600; b++) {
    const K = 3 + Math.floor(rand() * 7);
    const board = randomBoard(1 + Math.floor(rand() * 12), K);
    const psi = randomPsi();
    const ref = simulate(board.gems, psi, K, R.REACH);
    const speed = (2 * Math.cos(psi)) / R.BEAT;
    const times = R.hitTimes(board.gems, R.geometry(psi, K));
    for (let i = 0; i < board.gems.length; i++) {
      const refT = ref.first[i] / speed;
      if (Math.abs(ref.minDist[i] - R.REACH) < 1e-9) {
        grazing++;
        continue; // a graze to within a billionth: either answer is right
      }
      n++;
      if (refT === Infinity || times[i] === Infinity) assert.equal(times[i], refT, `gem ${i}: one says touched, the other not (minDist ${ref.minDist[i]})`);
      else worst = Math.max(worst, Math.abs(times[i] - refT));
    }
  }
  assert.ok(n > 3000);
  t.diagnostic(`${n} gem-shots compared (${grazing} grazes skipped): largest first-touch time disagreement ${worst.toExponential(2)} s`);
  assert.ok(worst < 1e-6, `largest time disagreement found ${worst} s over ${n} gem-shots (${grazing} grazes skipped)`);
});

test('resolveShot pops exactly what the colour rule says on the reference path, over random boards, aims and partly cleared boards', (t) => {
  let shots = 0;
  let nonEmpty = 0;
  let stopped = 0;
  for (let b = 0; b < 1500; b++) {
    const K = 3 + Math.floor(rand() * 7);
    const board = randomBoard(2 + Math.floor(rand() * 11), K);
    // clear a random set of whole clusters first, so the alive set is a state the game can reach
    const P = R.prepare(board);
    const alive = board.gems.map(() => true);
    for (const list of P.members) if (rand() < 0.3) for (const i of list) alive[i] = false;
    const psi = randomPsi();
    const ref = simulate(board.gems, psi, K, R.REACH);
    const want = popsByRule(board.gems, ref.first, alive, R.LINK);
    const got = R.resolveShot(board, psi, alive).pops.map((p) => p.gem).sort((x, y) => x - y);
    // skip only shots that graze a gem to within 1e-9 (either call would be right)
    if (ref.minDist.some((d) => Math.abs(d - R.REACH) < 1e-9)) continue;
    assert.deepEqual(got, want, `board ${b}`);
    shots++;
    if (want.length) nonEmpty++;
    if (R.resolveShot(board, psi, alive).stop) stopped++;
  }
  t.diagnostic(`${shots} shots compared: ${nonEmpty} popped something, ${stopped} were stopped by another colour; every set of popped gems identical`);
  assert.ok(shots > 1400 && nonEmpty > 500 && stopped > 200, `${shots} shots, ${nonEmpty} popped something, ${stopped} stopped on another colour`);
});

test('the sweep table and resolveShot are the same rule: masks agree at every sampled aim on random boards', () => {
  for (let b = 0; b < 40; b++) {
    const K = 3 + Math.floor(rand() * 7);
    const board = randomBoard(2 + Math.floor(rand() * 9), K);
    const P = R.prepare(board);
    const sw = R.sweep(board);
    let alive = (1 << P.nComps) - 1;
    for (let j = 0; j < P.nComps; j++) if (rand() < 0.25) alive &= ~(1 << j);
    const aliveGems = board.gems.map((g, i) => !!(alive & (1 << P.comp[i])));
    for (let s = 0; s < sw.n; s += 37) {
      const psi = sw.psiAt(s);
      const res = R.resolveShot(board, psi, aliveGems);
      let mask = 0;
      for (const p of res.pops) mask |= 1 << P.comp[p.gem];
      assert.equal(R.masksFor(sw, alive)[s], mask, `board ${b}, aim ${(psi / R.DEG).toFixed(2)} deg`);
    }
  }
});

test('the set of gems that pop does not depend on when things are drawn: any frame rate releases the same events in the same order', () => {
  for (let b = 0; b < 60; b++) {
    const board = randomBoard(5 + Math.floor(rand() * 7), 4 + Math.floor(rand() * 5));
    const psi = randomPsi();
    const run = (stepper) => {
      const f = R.flight(board, psi);
      const out = [];
      while (!f.done()) for (const e of f.advance(stepper())) out.push(`${e.type}:${e.gem === undefined ? e.k || '' : e.gem}`);
      return out.join(' ');
    };
    const ref = run(() => 1 / 240);
    for (const dt of [1 / 120, 1 / 60, 1 / 30, 0.1, 0.37, 5]) assert.equal(run(() => dt), ref, `dt ${dt}`);
    const jitter = R.rng(b + 1);
    assert.equal(run(() => 0.001 + jitter() * 0.2), ref, 'jittered frames');
  }
});

test('every popped gem is popped exactly once and a shot ends at its stop or after K bounces', () => {
  for (let b = 0; b < 100; b++) {
    const K = 3 + Math.floor(rand() * 7);
    const board = randomBoard(6 + Math.floor(rand() * 7), K);
    const f = R.flight(board, randomPsi());
    const seen = new Set();
    const events = [];
    while (!f.done()) events.push(...f.advance(0.05));
    for (const e of events) if (e.type === 'pop') assert.ok(!seen.has(e.gem) && seen.add(e.gem));
    assert.equal(events.filter((e) => e.type === 'end').length, 1);
    assert.equal(events[events.length - 1].type, 'end');
    const bounces = events.filter((e) => e.type === 'bounce').length;
    assert.ok(bounces <= K);
    if (!f.stop) assert.equal(bounces, K);
    else assert.ok(f.stop.t >= 0 && bounces <= Math.floor(f.stop.t / R.BEAT) + 0);
  }
});

test('a shot that closes into a star is exactly the (n, m) the table says, and the reference path really comes back to the start', (t) => {
  const aims = R.starAims(8);
  assert.ok(aims.length >= 16);
  for (const a of aims) {
    const star = R.closedStar(a.psi, 8, 1e-9);
    assert.ok(star, `{${a.n}/${a.m}} at ${(a.psi / R.DEG).toFixed(3)} deg`);
    assert.equal(star.n, a.n);
    assert.equal(star.m, a.m);
    const ref = simulate([], a.psi, a.n, R.REACH);
    const last = ref.bounces[a.n - 1];
    assert.ok(Math.hypot(last.x - 0, last.y - -1) < 1e-8, `{${a.n}/${a.m}} does not close`);
    // and the first return is n, not earlier
    for (let k = 1; k < a.n; k++) assert.ok(Math.hypot(ref.bounces[k - 1].x, ref.bounces[k - 1].y + 1) > 1e-3);
  }
  // elsewhere: it claims a star exactly when the reference path comes back to the start (within 0.5 degrees of
  // rim angle) after n <= 8 bounces, for a star it has a name for
  const eps = 0.5 * R.DEG;
  const chordEps = 2 * Math.sin(eps / 2);
  let claimed = 0;
  for (let i = 0; i < 6000; i++) {
    const psi = randomPsi();
    const star = R.closedStar(psi, 8);
    const ref = simulate([], psi, 8, R.REACH);
    const returns = ref.bounces.map((b) => Math.hypot(b.x, b.y + 1) <= chordEps + 1e-12);
    if (star) {
      claimed++;
      assert.ok(returns[star.n - 1], `claimed {${star.n}/${star.m}} but the path is not back after ${star.n} bounces`);
      for (let k = 0; k < star.n - 1; k++) assert.ok(!returns[k], 'claimed a later return than the first');
    } else {
      // no claim: either it never returns, or the return is to an unnamed star (n/m not in the table)
      const k = returns.indexOf(true);
      if (k >= 0) assert.ok(k + 1 > 8 || !R.starAims(8).some((a) => a.n === k + 1), `path returns after ${k + 1} bounces at ${(psi / R.DEG).toFixed(3)} deg with no claim`);
    }
  }
  t.diagnostic(`${aims.length} exact star aims checked; ${claimed} of 6000 random aims were within 0.5 degrees of a named star`);
  assert.ok(claimed > 5, `${claimed} of 6000 random aims were within 0.5 degrees of a named star`);
  // the README quotes this count (once there was a 1.3% beside the 69, left over from an earlier count of 80; 69 of 6,000 is 1.15%):
  // every "N of 6,000 random aims come/fell within" there is the count this run drew, and any percentage given beside a count agrees with it
  const readme = fs.readFileSync(new URL('./README.md', import.meta.url), 'utf8');
  const quoted = [...readme.matchAll(/(\d[\d,]*) of 6,000 random aims (?:come|fell) within/g)].map((m) => Number(m[1].replace(/,/g, '')));
  assert.ok(quoted.length >= 2, 'the README states the count in the revision note and under Tests');
  for (const n of quoted) assert.equal(n, claimed, `the README says ${n} of 6,000 random aims were within 0.5 degrees of a named star; this run drew ${claimed}`);
  for (const m of readme.matchAll(/(\d+(?:\.\d+)?)% of random aims \((\d[\d,]*) of 6,000\)/g)) {
    const pct = (100 * Number(m[2].replace(/,/g, ''))) / 6000;
    assert.ok(Math.abs(Number(m[1]) - pct) <= 0.05 + 1e-9, `the README gives ${m[1]}% beside ${m[2]} of 6,000, which is ${pct.toFixed(2)}%`);
  }
});

test('the star bonus needs the path to close: a shot stopped before bounce n draws no star, scores no bonus and the preview shows none; the same aim with nothing in the way does', (t) => {
  // the geometry alone closes a triangle at -30 degrees, but on this board Pip is stopped at 0.52 s and the triangle needs 3 bounces (1.02 s)
  const board = R.generate(1, 2);
  const psi = -30 * R.DEG;
  assert.equal(R.closedStar(psi, board.K).name, 'triangle');
  const res = R.resolveShot(board, psi);
  assert.ok(res.stop && res.stop.t < 3 * R.BEAT, `stop at ${res.stop && res.stop.t}`);
  assert.equal(res.pops.length, 2);
  assert.equal(res.star, null, 'resolveShot (the preview) named a star the shot never closes');
  const fl = R.flight(board, psi);
  assert.equal(fl.star, null, 'the flight (the score) names a star the shot never closes');
  assert.equal(R.shotScore(fl.pops.length, fl.star), 150); // 50 + 100, no +500
  // the same aim with nothing to stop it pays the bonus
  const g = R.geometry(30 * R.DEG, 6);
  const clear = { K: 6, gems: [{ x: (g.pts[0] + g.pts[2]) / 2, y: (g.pts[1] + g.pts[3]) / 2, c: 0 }] };
  const fl2 = R.flight(clear, 30 * R.DEG);
  assert.equal(fl2.star.name, 'triangle');
  assert.equal(R.shotScore(fl2.pops.length, fl2.star), 50 + 500);
  // over many boards and every star aim: the star is named exactly when the geometry closes, the board has the bounces, and no stop comes first,
  // which is exactly when the flight releases bounce n
  let closes = 0;
  let cut = 0;
  let paid = 0;
  for (let level = 0; level < R.LEVELS.length; level++) {
    for (let seed = 1; seed <= 20; seed++) {
      const b = R.generate(seed, level);
      for (const a of R.starAims(8)) {
        const geometric = R.closedStar(a.psi, b.K);
        const r = R.resolveShot(b, a.psi);
        const f = R.flight(b, a.psi);
        const reached = f.events.some((e) => e.type === 'bounce' && geometric && e.k === geometric.n);
        if (geometric) closes++;
        if (geometric && !reached) cut++;
        assert.deepEqual(r.star, reached ? geometric : null, `level ${level + 1} seed ${seed} {${a.n}/${a.m}}`);
        assert.deepEqual(f.star, r.star);
        if (r.star && r.pops.length) paid++;
      }
    }
  }
  t.diagnostic(`${closes} geometric closes on 100 boards; ${cut} cut short by a stop (no star); ${paid} paid the bonus`);
  assert.ok(cut > 50, `only ${cut} stopped-before-closing cases: the sweep is not exercising the rule`);
  assert.ok(paid > 50, `only ${paid} paid cases`);
});

test('the star window: the path closes within 0.25 degrees / n of the exact aim and not beyond it; a straight line is not a star', () => {
  const aims = R.starAims(8);
  assert.equal(aims.length, 20);
  assert.ok(!aims.some((a) => a.n === 2), 'the diameter is not a star');
  assert.equal(R.closedStar(0, 8), null);
  assert.equal(R.closedStar(0.1 * R.DEG, 8), null);
  for (const a of aims) {
    const half = (0.25 * R.DEG) / a.n;
    for (const sign of [-1, 1]) {
      const inside = R.closedStar(a.psi + sign * half * 0.98, 8);
      assert.ok(inside && inside.n === a.n && inside.m === a.m, `{${a.n}/${a.m}} just inside the window`);
      assert.equal(R.closedStar(a.psi + sign * half * 1.02, 8), null, `{${a.n}/${a.m}} just outside the window`);
    }
  }
  // a star needs n bounces: none closes on a shot with fewer
  for (const a of aims) assert.equal(R.closedStar(a.psi, a.n - 1), null, `{${a.n}/${a.m}} closed in ${a.n - 1} bounces`);
});

test('the melody of a closed star repeats with period n (the wall plays the same n notes round and round)', () => {
  for (const a of R.starAims(8)) {
    const tune = R.melody(a.psi, 16);
    for (let k = 0; k + a.n < 16; k++) assert.equal(tune[k], tune[k + a.n], `{${a.n}/${a.m}}`);
  }
  // and a pentagram uses five of the ten arcs, every other one
  const pent = R.starAims(8).find((a) => a.n === 5 && a.m === 2);
  assert.deepEqual([...new Set(R.melody(pent.psi, 10))].sort((x, y) => x - y), [0, 2, 4, 6, 8]);
});

test('the wall keyboard: ten equal arcs centred on the start, so a regular star sits mid-arc', () => {
  assert.equal(R.noteOf(0), 0);
  assert.equal(R.noteOf(R.TAU / R.NOTES / 2 - 1e-9), 0);
  assert.equal(R.noteOf(R.TAU / R.NOTES / 2 + 1e-9), 1);
  assert.equal(R.noteOf(R.TAU - 1e-9), 0);
  assert.equal(R.noteOf(-R.TAU / R.NOTES), R.NOTES - 1);
  const counts = new Array(R.NOTES).fill(0);
  for (let i = 0; i < 100000; i++) counts[R.noteOf((i / 100000) * R.TAU)]++;
  assert.ok(counts.every((c) => c === 10000), counts.join(','));
});

test('scoring and stars are what the page says', () => {
  assert.equal(R.shotScore(0, null), 0);
  assert.equal(R.shotScore(1, null), 50);
  assert.equal(R.shotScore(4, null), 50 + 100 + 150 + 200);
  assert.equal(R.shotScore(3, { n: 5 }), 50 + 100 + 150 + 500);
  assert.equal(R.shotScore(0, { n: 5 }), 0);
  assert.equal(R.starsFor(3, 3, false), 3);
  assert.equal(R.starsFor(2, 3, false), 3);
  assert.equal(R.starsFor(4, 3, false), 2);
  assert.equal(R.starsFor(5, 3, false), 1);
  assert.equal(R.starsFor(9, 3, false), 1);
  assert.equal(R.starsFor(3, 3, true), 2);
  assert.equal(R.starsFor(4, 3, true), 2);
  assert.equal(R.starsFor(6, 3, true), 1);
});
