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

// The stones a flick hands steps on to. Counted independently of the chain walk: in ghost coordinates (cell minus
// the number of stones behind it) the flicked stone's ghost hops from y0 to y0+p, and a stone ahead of it is hit
// exactly when its own ghost lies strictly inside that hop (a ghost landed on exactly y0+p is a stone it ends up
// touching, which gets nothing handed on).
function ghostHits(cells, idx, p) {
  const xs = [];
  cells.forEach((o, x) => { if (o >= 0) xs.push(x); });
  const r = xs.indexOf(idx), y0 = idx - r;
  const out = [];
  for (let j = r + 1; j < xs.length; j++) if (xs[j] - j < y0 + p) out.push(xs[j]);
  return out;
}

test('hits: the stones a flick hands steps on to, from the chain walk and from the ghosts, on every position of 3 to 9 cells', () => {
  let n = 0, hit = 0;
  for (const dom of SMALL) {
    for (const { cells, idx, p } of flicksOf(dom)) {
      const r = C.chain(cells, idx, p);
      const g = ghostHits(cells, idx, p);
      if (r.hits.length !== g.length) assert.equal(r.hits.length, g.length, JSON.stringify({ cells, idx, p }));
      for (let i = 0; i < g.length; i++) {
        if (r.hits[i].owner !== cells[g[i]]) assert.equal(r.hits[i].owner, cells[g[i]], JSON.stringify({ cells, idx, p }));
      }
      if (g.length) hit++;
      n++;
    }
  }
  assert.ok(n > 1e6 && hit > 1e5);
});

test('hand-on sentence: counts the stones hit, not the stones that moved (the page used to say "It touches nothing." here)', () => {
  const _ = -1;
  const say = (cells, idx, p) => C.handOnText(C.chain(cells, idx, p), idx);
  // runs clear, nothing in the way (also when it stops next to a stone with no steps left)
  assert.equal(say([0, _, _, _, 1, _], 0, 2), 'It hands nothing on.');
  assert.equal(say([0, _, _, 1, _, _], 0, 2), 'It hands nothing on.');
  // runs one step, bumps one stone
  assert.equal(say([0, _, 1, _, _, _], 0, 3), 'It hands on to 1 stone.');
  // already touching the stone ahead: it has no leg of its own, but it still hands on
  assert.equal(say([0, 1, _, _, _, _], 0, 3), 'It is already touching the next stone, so it does not move itself. It hands on to 1 stone.');
  // the reviewer's cases (cells 5,8,10,11,12 on the page, i.e. 4,7,9,10,11; flick the stone on cell 10, roll 4: the stone ahead is blocked by the front stone, which leaves)
  assert.equal(say([_, _, _, _, 0, _, _, 1, _, 0, 1, 0], 9, 4), 'It is already touching the next stone, so it does not move itself. It hands on to 2 stones.');
  // 7 touches 8, which runs one step and hits the stone on 10, which leaves: two stones hit, two legs, the page's old count was 1
  assert.equal(say([_, _, _, 0, _, 1, _, 0, 1, _, 0, _], 7, 4), 'It is already touching the next stone, so it does not move itself. It hands on to 2 stones.');
  // 5 touches 6 touches 7, a gap, then 11: three steps leave 7 running to 10 beside the stone on 11 (two stones hit); a fourth step hits 11 as well
  assert.equal(say([_, _, _, _, _, 0, 1, 0, _, _, _, 1], 5, 3), 'It is already touching the next stone, so it does not move itself. It hands on to 2 stones.');
  assert.equal(say([_, _, _, _, _, 0, 1, 0, _, _, _, 1], 5, 4), 'It is already touching the next stone, so it does not move itself. It hands on to 3 stones.');
  // the number matches the ghost count, and the sentence agrees with it, on every position the game can reach
  let said = { nothing: 0, touching: 0, many: 0 };
  // what the page used to count: moving stones after the first (legs - 1), which is not the number of stones hit
  let options = 0, bumping = 0, oldSaidNothing = 0, oldWrongCount = 0;
  for (const [k] of table.memo) {
    const [cs, sc, m] = k.split('|');
    const st = { cells: cs.split(',').map(Number), score: sc.split(',').map(Number), mover: Number(m) };
    for (let d = 1; d <= cfg.D; d++) for (const i of C.ownStones(st)) {
      const r = C.chain(st.cells, i, d);
      const g = ghostHits(st.cells, i, d).length;
      const t = C.handOnText(r, i);
      assert.equal(/nothing/.test(t), g === 0, t);
      assert.equal(/already touching/.test(t), st.cells[i + 1] >= 0 && i + 1 < st.cells.length, t);
      if (g > 0) assert.ok(t.endsWith('hands on to ' + g + ' stone' + (g > 1 ? 's' : '') + '.'), t + ' but ' + g);
      if (g === 0) said.nothing++; else if (st.cells[i + 1] >= 0) said.touching++; else said.many++;
      options++;
      if (g > 0) { bumping++; const old = r.legs.length - 1; if (old <= 0) oldSaidNothing++; else if (old !== g) oldWrongCount++; }
    }
  }
  // over all 54,916 (position, roll, own stone) options, 28,286 hand steps on; the old hint said "touches nothing" for 10,661 of those
  // and showed the wrong count for another 8,359: only a third were right
  assert.deepEqual({ options, bumping, oldSaidNothing, oldWrongCount }, { options: 54916, bumping: 28286, oldSaidNothing: 10661, oldWrongCount: 8359 });
  assert.ok(said.nothing > 1000 && said.touching > 1000 && said.many > 1000, JSON.stringify(said));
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
// Only (position, roll) cases where the mover has at least two stones to choose between count: with one stone
// "the unique best flick" is the only flick and says nothing. The classes are by the stones actually hit.
test('every kind of flick is the only best flick somewhere: none is dominated (real choices only)', () => {
  const classes = { scores: 0, 'hands nothing on': 0, 'hands on to a rival only': 0, 'hands on to a rival and then to one of your own': 0 };
  let scoringCases = 0, scoringWorse = 0, withChoice = 0, forced = 0, firstHitRival = 0, firstHits = 0;
  for (const [k] of table.memo) {
    const [cs, sc, m] = k.split('|');
    const st = { cells: cs.split(',').map(Number), score: sc.split(',').map(Number), mover: Number(m) };
    for (let d = 1; d <= cfg.D; d++) {
      const opts = table.options(st, d);
      if (opts.length < 2) { forced++; continue; }
      withChoice++;
      const best = Math.max(...opts.map((o) => o.value));
      const top = opts.filter((o) => o.value >= best - 1e-12);
      for (const o of opts) {
        const r = C.flick(cfg, st, o.idx, d);
        if (r.hits.length) { firstHits++; if (r.hits[0].owner !== st.mover) firstHitRival++; }
        const cls = r.scored ? 'scores' : r.hits.length === 0 ? 'hands nothing on'
          : r.hits.some((h) => h.owner === st.mover) ? 'hands on to a rival and then to one of your own' : 'hands on to a rival only';
        if (r.scored) { scoringCases++; if (o.value < best - 1e-12) scoringWorse++; }
        if (top.length === 1 && top[0] === o) classes[cls]++;
      }
    }
  }
  assert.equal(withChoice, 22788);
  assert.equal(forced, 2112);
  assert.deepEqual(classes, { scores: 11888, 'hands nothing on': 5367, 'hands on to a rival only': 1354, 'hands on to a rival and then to one of your own': 777 });
  assert.equal(scoringWorse, 3905);
  assert.equal(scoringCases, 19922);
  // owners alternate along the row in every reachable position, so the first stone a flick hits is always a rival's:
  // a class "hands on to your own only" would be empty by construction, which is why it is not a class here
  assert.equal(firstHitRival, firstHits);
  console.log('unique-best counts among real choices: ' + JSON.stringify(classes) + '; scoring flicks that are strictly worse than another: ' + scoringWorse + ' of ' + scoringCases);
});

test('review: forced turns are not counted, and a random picker\'s expected count is the baseline', () => {
  const f = (roll, best, chosen, nOpts, nBest) => ({ n: 0, roll, best, chosen, nOpts, nBest });
  const flicks = [
    f(1, 0.6, 0.6, 3, 1),     // the best of three: a random picker gets this one 1 time in 3
    f(2, 0.5, 0.5, 1, 1),     // forced: left out
    f(3, 0.7, 0.4, 2, 1),     // the slip: costs 0.3
    f(4, 0.5, 0.5, 2, 2),     // a tie: either stone is best, a random picker is always right
  ];
  const r = C.review(flicks);
  assert.equal(r.turns, 4);
  assert.equal(r.choices, 3);
  assert.equal(r.bestCount, 2);
  assert.ok(Math.abs(r.randomExpect - (1 / 3 + 1 / 2 + 1)) < 1e-12);
  assert.equal(r.worst.flick.roll, 3);
  assert.ok(Math.abs(r.worst.cost - 0.3) < 1e-12);
  // float noise is not a slip: a difference under 1e-9 counts as "as good" (the odds labels use the same tolerance), 2e-9 does not
  const tie = C.review([f(1, 0.5 + 5e-10, 0.5, 2, 2), f(2, 0.5 + 2e-9, 0.5, 2, 1)]);
  assert.equal(tie.bestCount, 1);
  assert.equal(tie.worst.flick.roll, 2);
  assert.equal(C.review([f(1, 0.5 + 5e-10, 0.5, 2, 2)]).worst, null);
  // nothing to choose: no choices, no slip
  const only = C.review([f(1, 0.5, 0.5, 1, 1), f(2, 0.5, 0.5, 1, 1)]);
  assert.equal(only.choices, 0);
  assert.equal(only.bestCount, 0);
  assert.equal(only.worst, null);
  // a perfect game has no slip
  assert.equal(C.review([f(1, 0.6, 0.6, 3, 1)]).worst, null);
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

// ---- 9. how much the decisions matter, weighted by how often positions come up --------------------
// Forward from the start, each (position, roll) weighted by the chance it occurs when both sides play the given strategies.
function playWeighted(a, b) {
  let layer = new Map([[C.key(start), { st: start, p: 1 }]]);
  let flicks = 0, forced = 0, gt5 = 0, gt20 = 0, choice = 0, choiceGt20 = 0;
  const names = [a, b];
  while (layer.size) {
    const next = new Map();
    for (const { st, p } of layer.values()) {
      if (C.outcome(cfg, st)) continue;
      for (let d = 1; d <= cfg.D; d++) {
        const w = p / cfg.D;
        const v = table.options(st, d).map((o) => o.value);
        flicks += w;
        if (v.length < 2) forced += w;
        else {
          const spread = Math.max(...v) - Math.min(...v);
          choice += w;
          if (spread > 0.05) gt5 += w;
          if (spread > 0.2) { gt20 += w; choiceGt20 += w; }
        }
        for (const { idx, prob } of C.policy(names[st.mover], cfg, st, d, table)) {
          const r = C.flick(cfg, st, idx, d), k = C.key(r.state), e = next.get(k);
          if (e) e.p += w * prob; else next.set(k, { st: r.state, p: w * prob });
        }
      }
    }
    layer = next;
  }
  return { flicks, forced: forced / flicks, gt5: gt5 / flicks, gt20: gt20 / flicks, gt20OfChoices: choiceGt20 / choice };
}

test('weighted by play, under perfect play: 22% of flicks are forced, 38% have more than 5 points between best and worst, 19% more than 20', () => {
  const w = playWeighted('perfect', 'perfect');
  assert.equal(w.flicks.toFixed(2), '13.18');            // mean game length in flicks, both sides perfect
  assert.equal(w.forced.toFixed(3), '0.219');
  assert.equal(w.gt5.toFixed(3), '0.384');
  assert.equal(w.gt20.toFixed(3), '0.195');
  assert.equal(w.gt20OfChoices.toFixed(3), '0.249');
  console.log('perfect play, weighted: ' + JSON.stringify(w));
});

test('the first die decides more than skill: 37% of the first seat\'s outcome variance, about 60 points of swing against about 9 points of skill', () => {
  const open = [1, 2, 3, 4].map((d) => Math.max(...table.options(start, d).map((o) => o.value)));
  const varOpen = open.reduce((s, x) => s + (x - v0) ** 2, 0) / 4;
  assert.equal((varOpen / (v0 * (1 - v0))).toFixed(3), '0.366');
  // P(first seat wins | first roll), the first seat playing strategy a at that roll and from then on, the second seat strategy b
  const byRoll = (a, b) => [1, 2, 3, 4].map((d) => {
    let t = 0;
    for (const { idx, prob } of C.policy(a, cfg, start, d, table)) t += prob * C.matchExact(cfg, a, b, C.flick(cfg, start, idx, d).state, table);
    return t;
  });
  const pg = byRoll('perfect', 'greedy'), gg = byRoll('greedy', 'greedy');
  assert.deepEqual(pg.map((x) => x.toFixed(3)), ['0.298', '0.267', '0.884', '0.884']);
  assert.equal((pg.reduce((s, x) => s + x) / 4).toFixed(3), '0.583');      // perfect first seat against a grab-the-points second seat
  assert.equal((gg.reduce((s, x) => s + x) / 4).toFixed(3), '0.494');      // grab-the-points against itself
  assert.equal(((Math.max(...pg) - Math.min(...pg)) * 100).toFixed(0), '62');
});
