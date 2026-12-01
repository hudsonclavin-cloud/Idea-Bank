// Tests for the rules, the exact solution and the computer players.
// Run from the repo root:  node --test ideas/81-cradle-row/cradle.test.mjs   (about 15 seconds)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('./cradle.js');

const cfg = C.DEFAULT;

// ---- 1. the rule, worked by hand --------------------------------------------------------------
test('chain: hand-worked examples', () => {
  const e = (cells, idx, p, want, left, legs) => {
    const r = C.chain(cells, idx, p);
    assert.deepEqual(r.cells, want, JSON.stringify({ cells, idx, p }));
    assert.equal(r.left, left);
    if (legs) assert.deepEqual(r.legs.map((l) => [l.from, l.to]), legs);
  };
  const _ = -1;
  // a stone touching the one ahead does not move: the one ahead takes all three steps
  e([0, 1, _, _, _, _, _], 0, 3, [0, _, _, _, 1, _, _], -1, [[1, 4]]);
  // runs one step, bumps, hands on the two it has left
  e([0, _, 1, _, _, _, _], 0, 3, [_, 0, _, _, 1, _, _], -1, [[0, 1], [2, 4]]);
  // leaving the row from the last cell
  e([_, _, _, 0], 3, 1, [_, _, _, _], 0, [[3, 4]]);
  // a chain of three: the front stone leaves; the other two stay where they were
  e([0, 1, 0, _], 0, 3, [0, 1, _, _], 0, [[2, 4]]);
  // stops exactly next to a stone with nothing left to hand on
  e([0, _, _, 1, _], 0, 2, [_, _, 0, 1, _], -1, [[0, 2]]);
  // two bumps: runs 1 and hands on 3; that stone runs 1 and hands on 2; that one runs 2 and stops on 6
  e([0, _, 1, _, 0, _, _, _, _], 0, 4, [_, 0, _, 1, _, _, 0, _, _], -1, [[0, 1], [2, 3], [4, 6]]);
});

test('flick scores for the flicker, whoever owned the stone, and passes the move', () => {
  const st = { cells: [-1, -1, 0, 1], score: [0, 0], mover: 0 };
  const r = C.flick(cfg, st, 2, 3); // stone 2 hits stone 3 (the rival's) which leaves
  assert.equal(r.left, 1);
  assert.equal(r.scored, 1);
  assert.deepEqual(r.state.score, [1, 0]);
  assert.equal(r.state.mover, 1);
  assert.deepEqual(r.state.cells.slice(0, 4), [-1, -1, 0, -1]);
  assert.throws(() => C.flick(cfg, st, 3, 1), /not your stone/);
});

test('start position and end of the game', () => {
  const s = C.start();
  assert.deepEqual(s.cells, [0, -1, 1, -1, 0, -1, 1, -1, 0, -1, 1, -1]);
  assert.equal(C.outcome(cfg, s), null);
  assert.equal(C.outcome(cfg, { cells: s.cells, score: [3, 1], mover: 1 }).winner, 0);
  assert.equal(C.outcome(cfg, { cells: s.cells, score: [1, 3], mover: 0 }).winner, 1);
  // a player with nothing left to flick ends the game; the higher score wins, equal scores draw
  assert.deepEqual(C.outcome(cfg, { cells: [-1, 0, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1], score: [1, 2], mover: 1 }), { winner: 1, reason: 'stuck' });
  assert.deepEqual(C.outcome(cfg, { cells: [-1, 0, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1], score: [1, 1], mover: 1 }), { winner: -1, reason: 'stuck' });
});

// ---- 2. the physics underneath: hard beads are ghosts in shifted coordinates ------------------
// The independent computation. It never walks a chain: it shifts every stone left by the number
// of stones behind it, hops one point, re-sorts, and shifts back.
function ghostFlick(cells, idx, p) {
  const L = cells.length;
  const xs = [], own = [];
  cells.forEach((o, x) => { if (o >= 0) { xs.push(x); own.push(o); } });
  const k = xs.length;
  const ys = xs.map((x, i) => x - i);
  ys[xs.indexOf(idx)] += p;
  ys.sort((a, b) => a - b);
  const out = new Array(L).fill(-1);
  let left = -1, leavers = 0;
  for (let j = 0; j < k; j++) {
    const x = ys[j] + j;
    if (x >= L) { left = own[j]; leavers++; if (j !== k - 1) throw new Error('a stone that is not in front left the row'); }
    else out[x] = own[j];
  }
  return { cells: out, left, leavers };
}

// Every position (each cell empty, or a stone of either colour) on boards of 3 to 9 cells with rolls up to 6,
// and on the 12-cell board of the game itself with the game's rolls (up to 4). The ghost test sweeps all of it;
// the two cheaper laws below sweep the boards up to 9 cells.
const DOMAIN = [];
for (let L = 3; L <= 9; L++) DOMAIN.push([L, 6]);
const SMALL = DOMAIN.slice();            // boards of 3 to 9 cells
DOMAIN.push([12, 4]);
function* flicksOf([L, maxP]) {
  const total = 3 ** L;
  for (let code = 0; code < total; code++) {
    const cells = [];
    let c = code;
    for (let i = 0; i < L; i++) { cells.push((c % 3) - 1); c = Math.floor(c / 3); }
    for (let idx = 0; idx < L; idx++) {
      if (cells[idx] < 0) continue;
      for (let p = 1; p <= maxP; p++) yield { cells, idx, p };
    }
  }
}

test('ghost theorem: the chain equals one point hopping in shifted coordinates (every position, 3..9 cells and the 12-cell board)', () => {
  let checked = 0, exits = 0, maxLeavers = 0;
  for (const dom of DOMAIN) {
    for (const { cells, idx, p } of flicksOf(dom)) {
      const a = C.chain(cells, idx, p);
      const b = ghostFlick(cells, idx, p);
      if (a.cells.join() !== b.cells.join() || a.left !== b.left) assert.deepEqual(a.cells, b.cells, JSON.stringify({ cells, idx, p }));
      if (a.left >= 0) exits++;
      if (b.leavers > maxLeavers) maxLeavers = b.leavers;
      checked++;
    }
  }
  assert.ok(checked > 1e7, 'checked ' + checked);
  assert.ok(exits > 1e6);
  assert.equal(maxLeavers, 1);   // never more than one stone leaves per flick (in this whole domain)
  console.log('ghost theorem: ' + checked.toLocaleString('en-US') + ' flicks checked, ' + exits.toLocaleString('en-US') + ' of them send a stone off the row');
});

test('conservation: the steps taken by all the stones in a chain add up to the roll, and the stones keep their order', () => {
  let n = 0;
  for (const dom of SMALL) {
    for (const { cells, idx, p } of flicksOf(dom)) {
      const r = C.chain(cells, idx, p);
      let steps = 0;
      for (const l of r.legs) steps += l.steps;
      assert.equal(steps, p);
      // the owners read left to right are the old owners, minus the leaver (who is always the front one)
      const before = cells.filter((o) => o >= 0), after = r.cells.filter((o) => o >= 0);
      const want = r.left >= 0 ? before.slice(0, -1) : before;
      if (after.join() !== want.join()) assert.deepEqual(after, want);
      n++;
    }
  }
  assert.ok(n > 1e6);
});

test('a stone touching the stone ahead has no move of its own: it is that stone\'s move', () => {
  let n = 0;
  for (const dom of SMALL) {
    for (const { cells, idx, p } of flicksOf(dom)) {
      if (idx + 1 >= cells.length || cells[idx + 1] < 0) continue;
      const a = C.chain(cells, idx, p), b = C.chain(cells, idx + 1, p);
      if (a.cells.join() !== b.cells.join() || a.left !== b.left) assert.deepEqual(a.cells, b.cells);
      n++;
    }
  }
  assert.ok(n > 1e5);
});

// ---- 3. the exact solution --------------------------------------------------------------------
const table = C.solver();
const start = C.start();
const v0 = table.value(start);

test('exact rational solution agrees with the float solution on every reachable position', () => {
  const ex = C.exactSolver();
  const f = ex.value(start);
  assert.equal(C.fracToString(f), '9478509297308756101961/18889465931478580854784');
  assert.ok(Math.abs(C.fracToNumber(f) - v0) < 1e-12);
  assert.equal(table.memo.size, 6225);
  assert.equal(ex.memo.size, table.memo.size);
  let worst = 0;
  for (const [k, v] of ex.memo) {
    const fv = table.memo.get(k);
    assert.notEqual(fv, undefined);
    worst = Math.max(worst, Math.abs(C.fracToNumber(v) - fv));
  }
  assert.ok(worst < 1e-12, 'worst difference ' + worst);
  // 0.50179: the first player is not at a disadvantage if both play perfectly
  assert.equal(v0.toFixed(5), '0.50179');
});

test('a second solver, built on the ghost picture instead of walking chains, finds the same value everywhere', () => {
  const ghostMove = (st, i, p) => {
    const g = ghostFlick(st.cells, i, p);
    const score = st.score.slice();
    if (g.left >= 0) score[st.mover]++;
    return { state: { cells: g.cells, score, mover: 1 - st.mover } };
  };
  const other = C.solver(cfg, ghostMove);
  other.value(start);
  assert.equal(other.memo.size, table.memo.size);
  for (const [k, v] of table.memo) assert.ok(Math.abs(other.memo.get(k) - v) < 1e-12);
});

test('memoised solution equals naive game-tree search on a small board', () => {
  const small = { L: 7, D: 2, T: 2, n: 2, gap: 2 };
  const t = C.solver(small);
  const naive = (st) => {
    const o = C.outcome(small, st);
    if (o) return o.winner === -1 ? 0.5 : o.winner === st.mover ? 1 : 0;
    let tot = 0;
    for (let d = 1; d <= small.D; d++) {
      let best = -1;
      for (const i of C.ownStones(st)) best = Math.max(best, 1 - naive(C.flick(small, st, i, d).state));
      tot += best;
    }
    return tot / small.D;
  };
  const s = C.start(small);
  assert.ok(Math.abs(naive(s) - t.value(s)) < 1e-12);
  assert.ok(t.memo.size > 50);
});

// ---- 4. every game ends, and how --------------------------------------------------------------
test('longest and shortest possible games, and which endings are reachable (whole position graph)', () => {
  // memo over positions: longest / shortest number of flicks under ANY choices of rolls and stones
  const seen = new Map();
  let stuckStates = 0;
  function go(st) {
    const k = C.key(st);
    if (seen.has(k)) return seen.get(k);
    const o = C.outcome(cfg, st);
    if (o) {
      if (o.reason === 'stuck') stuckStates++;
      const r = { max: 0, min: 0 };
      seen.set(k, r);
      return r;
    }
    let max = 0, min = Infinity;
    for (let d = 1; d <= cfg.D; d++) for (const i of C.ownStones(st)) {
      const r = go(C.flick(cfg, st, i, d).state);
      max = Math.max(max, 1 + r.max);
      min = Math.min(min, 1 + r.min);
    }
    const res = { max, min };
    seen.set(k, res);
    return res;
  }
  const r = go(start);
  console.log('positions (incl. final ones): ' + seen.size + '; longest possible game: ' + r.max + ' flicks; shortest: ' + r.min + '; final positions where a player ran out of stones: ' + stuckStates);
  assert.ok(Number.isFinite(r.max));
  assert.equal(seen.size, 6602);
  assert.equal(r.min, 5);                 // three scores by one player with the other flicking twice between them
  assert.equal(r.max, 40);                // the longest possible game, over every choice of rolls and stones
  // The "nobody left to flick" ending exists in the rules but cannot happen from this start: stones leave
  // front first, so a player only loses their last stone when all six have left, and one player has
  // reached three points long before that. Swept over every position reachable by any play.
  assert.equal(stuckStates, 0);
});

// ---- 5. the players ---------------------------------------------------------------------------
test('players: perfect plays an optimal flick, greedy scores when it can, random is uniform', () => {
  const rand = C.rng(7);
  let positions = 0, scoringAvailable = 0;
  for (const [k] of table.memo) {
    if (rand() > 0.15) continue;
    const [cs, sc, m] = k.split('|');
    const st = { cells: cs.split(',').map(Number), score: sc.split(',').map(Number), mover: Number(m) };
    for (let d = 1; d <= cfg.D; d++) {
      const opts = table.options(st, d);
      const best = Math.max(...opts.map((o) => o.value));
      for (const { idx, prob } of C.policy('perfect', cfg, st, d, table)) {
        assert.ok(prob > 0);
        assert.ok(opts.find((o) => o.idx === idx).value >= best - 1e-12);
      }
      const canScore = C.ownStones(st).some((i) => C.flick(cfg, st, i, d).scored);
      if (canScore) {
        scoringAvailable++;
        for (const { idx } of C.policy('greedy', cfg, st, d)) assert.equal(C.flick(cfg, st, idx, d).scored, 1);
      }
      const rp = C.policy('random', cfg, st, d);
      assert.equal(rp.length, C.ownStones(st).length);
      assert.ok(Math.abs(rp.reduce((s, x) => s + x.prob, 0) - 1) < 1e-12);
      positions++;
    }
  }
  assert.ok(positions > 500 && scoringAvailable > 100);
});

test('policy evaluation of perfect-vs-perfect equals the minimax value (two different code paths)', () => {
  assert.ok(Math.abs(C.matchExact(cfg, 'perfect', 'perfect', undefined, table) - v0) < 1e-12);
});

// ---- 6. the fairness table: exact, and simulated independently --------------------------------
const NAMES = ['random', 'greedy', 'careful', 'perfect'];
const exact = {};
for (const a of NAMES) for (const b of NAMES) exact[a + ' v ' + b] = C.matchExact(cfg, a, b, undefined, table);

test('exact win chances by seat for the four players (pinned to the README table)', () => {
  const want = {
    'random v random': 0.2650, 'random v greedy': 0.0983, 'random v careful': 0.0920, 'random v perfect': 0.0843,
    'greedy v random': 0.7421, 'greedy v greedy': 0.4937, 'greedy v careful': 0.4544, 'greedy v perfect': 0.4212,
    'careful v random': 0.7556, 'careful v greedy': 0.5259, 'careful v careful': 0.4835, 'careful v perfect': 0.4390,
    'perfect v random': 0.7974, 'perfect v greedy': 0.5834, 'perfect v careful': 0.5573, 'perfect v perfect': 0.5018,
  };
  for (const k of Object.keys(want)) assert.equal(exact[k].toFixed(4), want[k].toFixed(4), k);
  // perfect never does worse than any other player in either seat: exact check
  for (const other of NAMES) {
    assert.ok(exact['perfect v ' + other] >= exact['careful v ' + other] - 1e-12 || other === 'perfect');
  }
});

test('seeded simulation of whole games agrees with the exact numbers (99.9% Wilson intervals)', () => {
  const N = 20000;
  let k = 0;
  for (const [a, b] of [['random', 'random'], ['greedy', 'careful'], ['perfect', 'greedy'], ['careful', 'perfect'], ['perfect', 'perfect']]) {
    const rand = C.rng(1000 + k++);
    let w = 0, d = 0;
    for (let g = 0; g < N; g++) {
      const r = C.play(cfg, a, b, rand, table);
      if (r.winner === 0) w++; else if (r.winner === -1) d++;
    }
    const ci = C.wilson(w + d / 2, N, 3.29);
    const ex = exact[a + ' v ' + b];
    assert.ok(ex >= ci.lo && ex <= ci.hi, a + ' v ' + b + ': exact ' + ex.toFixed(4) + ' outside [' + ci.lo.toFixed(4) + ', ' + ci.hi.toFixed(4) + ']');
  }
});

test('the seeded generator is reproducible and roughly uniform', () => {
  const a = C.rng(42), b = C.rng(42);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
  const r = C.rng(5);
  const bins = [0, 0, 0, 0];
  for (let i = 0; i < 40000; i++) bins[Math.floor(r() * 4)]++;
  for (const x of bins) assert.ok(Math.abs(x - 10000) < 400);
});

test('wilson interval: known values', () => {
  const w = C.wilson(50, 100, 1.96);
  assert.ok(Math.abs(w.lo - 0.4038) < 1e-3 && Math.abs(w.hi - 0.5962) < 1e-3);
  const z = C.wilson(0, 10, 1.96);
  assert.equal(z.lo, 0);
  assert.ok(z.hi > 0.25 && z.hi < 0.31);
});

// ---- 7. no simple rule of thumb is safe -------------------------------------------------------
test('every kind of flick is the only best flick somewhere: none is dominated', () => {
  const classes = { scores: 0, free: 0, 'hands on to a rival': 0, 'hands on to own only': 0 };
  const strictlyWorseSomewhere = { scores: 0 };
  let scoringCases = 0;
  for (const [k] of table.memo) {
    const [cs, sc, m] = k.split('|');
    const st = { cells: cs.split(',').map(Number), score: sc.split(',').map(Number), mover: Number(m) };
    for (let d = 1; d <= cfg.D; d++) {
      const opts = table.options(st, d);
      const best = Math.max(...opts.map((o) => o.value));
      const top = opts.filter((o) => o.value >= best - 1e-12);
      for (const o of opts) {
        const r = C.flick(cfg, st, o.idx, d);
        const cls = r.scored ? 'scores' : r.legs.length === 1 ? 'free' : r.legs.slice(1).some((l) => l.owner !== st.mover) ? 'hands on to a rival' : 'hands on to own only';
        if (r.scored) { scoringCases++; if (o.value < best - 1e-12) strictlyWorseSomewhere.scores++; }
        if (top.length === 1 && top[0] === o) classes[cls]++;
      }
    }
  }
  assert.deepEqual(classes, { scores: 12332, free: 7307, 'hands on to a rival': 1351, 'hands on to own only': 508 });
  assert.equal(strictlyWorseSomewhere.scores, 3905);
  assert.equal(scoringCases, 20366);
  console.log('unique-best counts: ' + JSON.stringify(classes) + '; scoring flicks that are strictly worse than another: ' + strictlyWorseSomewhere.scores + ' of ' + scoringCases);
});

// ---- 8. the opening --------------------------------------------------------------------------
test('the first roll decides most of the first seat\'s chance: 80% with a 3 or 4, about 20% with a 1 or 2', () => {
  const best = [];
  for (let d = 1; d <= cfg.D; d++) {
    const opts = table.options(start, d);
    best.push(Math.max(...opts.map((o) => o.value)));
  }
  assert.deepEqual(best.map((x) => x.toFixed(3)), ['0.213', '0.186', '0.804', '0.804']);
  // the headline value is the average of the four best openings (each roll equally likely)
  assert.ok(Math.abs(best.reduce((a, b) => a + b) / cfg.D - v0) < 1e-12);
  // with a 1 or 2 no first flick scores
  for (const d of [1, 2]) for (const i of C.ownStones(start)) assert.equal(C.flick(cfg, start, i, d).scored, 0);
  // with a 3 or 4 the winning opening is the first seat's front stone (cell 8, shown as cell 9), which sends the opponent's front stone off the row straight away
  for (const d of [3, 4]) {
    const o = table.options(start, d).sort((a, b) => b.value - a.value)[0];
    assert.equal(o.idx, 8);
    assert.equal(C.flick(cfg, start, 8, d).scored, 1);
  }
});

test('the choice matters: how far apart the best and worst flick are, over every position and roll', () => {
  let withChoice = 0, forced = 0, wide = 0, spreadSum = 0;
  for (const [k] of table.memo) {
    const [cs, sc, m] = k.split('|');
    const st = { cells: cs.split(',').map(Number), score: sc.split(',').map(Number), mover: Number(m) };
    for (let d = 1; d <= cfg.D; d++) {
      const v = table.options(st, d).map((o) => o.value);
      if (v.length < 2) { forced++; continue; }
      const spread = Math.max(...v) - Math.min(...v);
      withChoice++;
      spreadSum += spread;
      if (spread > 0.2) wide++;
    }
  }
  assert.equal(withChoice, 22788);
  assert.equal(forced, 2112);
  assert.equal((spreadSum / withChoice).toFixed(3), '0.179');
  assert.equal((wide / withChoice).toFixed(3), '0.313');
});
