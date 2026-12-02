// The solver and the board generator. Every claim about "a board can be cleared in par shots with every aim
// window at least w degrees wide" is checked by (1) a second, brute-force solver written here from the
// rules alone, and (2) replaying the plan on the reference simulator (ref.mjs), which moves and reflects a
// point and never uses the chord formulas. Node built-ins only. Run: node --test ideas/83-rosette/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { simulate, popsByRule } from './ref.mjs';

const R = createRequire(import.meta.url)('./rosette.js');
const seedBase = 777;

// ---------------------------------------------------------------------------------------------- helpers
/** A second solver. It uses only hitTimes (checked against the reference in rosette.test.mjs), applies the rule
 *  itself, makes its own runs, and searches the states breadth-first. Returns {par, tolerance} in radians. */
function bruteSolve(board) {
  const P = R.prepare(board);
  const m = P.nComps;
  const n = Math.round((2 * R.PSI_MAX) / R.STEP) + 1;
  const times = [];
  for (let s = 0; s < n; s++) times.push(R.hitTimes(board.gems, R.geometry(-R.PSI_MAX + s * R.STEP, board.K)));
  const colourOf = (j) => board.gems[P.members[j][0]].c;
  const popped = (alive, s) => {
    // earliest touched gem among live clusters sets the colour; earliest touch of another colour stops the shot
    let first = Infinity;
    let col = -1;
    let stop = Infinity;
    const t = times[s];
    const clusterT = [];
    for (let j = 0; j < m; j++) {
      clusterT[j] = Infinity;
      if (!(alive & (1 << j))) continue;
      for (const i of P.members[j]) clusterT[j] = Math.min(clusterT[j], t[i]);
      if (clusterT[j] < first) {
        first = clusterT[j];
        col = colourOf(j);
      }
    }
    if (col < 0) return 0;
    for (let j = 0; j < m; j++) if (alive & (1 << j) && colourOf(j) !== col) stop = Math.min(stop, clusterT[j]);
    let mask = 0;
    for (let j = 0; j < m; j++) if (alive & (1 << j) && colourOf(j) === col && clusterT[j] < stop && clusterT[j] !== Infinity) mask |= 1 << j;
    return mask;
  };
  const runsFor = (alive) => {
    const out = [];
    let lo = 0;
    let prev = popped(alive, 0);
    for (let s = 1; s <= n; s++) {
      const cur = s < n ? popped(alive, s) : -1;
      if (cur !== prev) {
        if (prev) out.push({ mask: prev, width: (s - 1 - lo) * R.STEP });
        lo = s;
        prev = cur;
      }
    }
    return out;
  };
  const runCache = new Map();
  const runs = (alive) => {
    if (!runCache.has(alive)) runCache.set(alive, runsFor(alive));
    return runCache.get(alive);
  };
  const parWith = (th) => {
    const full = (1 << m) - 1;
    const dist = new Map([[full, 0]]);
    const queue = [full];
    for (let h = 0; h < queue.length; h++) {
      const a = queue[h];
      if (a === 0) return dist.get(0);
      for (const r of runs(a)) {
        if (r.width < th - 1e-12) continue;
        const b = a & ~r.mask;
        if (!dist.has(b)) {
          dist.set(b, dist.get(a) + 1);
          queue.push(b);
        }
      }
    }
    return dist.has(0) ? dist.get(0) : Infinity;
  };
  const par = parWith(R.PLAYABLE);
  if (par === Infinity) return { par, tolerance: 0 };
  const widths = new Set();
  const full = (1 << m) - 1;
  for (let a = 0; a <= full; a++) for (const r of runs(a)) if (r.width >= R.PLAYABLE - 1e-12) widths.add(r.width);
  let tolerance = R.PLAYABLE;
  for (const w of Array.from(widths).sort((a, b) => b - a)) {
    if (parWith(w) === par) {
      tolerance = w;
      break;
    }
  }
  return { par, tolerance };
}

function replayOnReference(board, psi, aliveGems) {
  const ref = simulate(board.gems, psi, board.K, R.REACH);
  return popsByRule(board.gems, ref.first, aliveGems, R.LINK);
}

// ---------------------------------------------------------------------------------------------- tests
test('the solver and an independent brute-force solver agree on par and on the widest safe window, on random small boards', (t) => {
  const rand = R.rng(seedBase);
  let checked = 0;
  const pars = {};
  for (let b = 0; b < 80; b++) {
    const K = 3 + Math.floor(rand() * 6);
    const nGems = 3 + Math.floor(rand() * 6);
    const gems = [];
    for (let i = 0; i < nGems; i++) {
      const a = rand() * R.TAU;
      const rho = 0.25 + rand() * (R.FIELD - 0.25);
      gems.push({ x: rho * Math.cos(a), y: rho * Math.sin(a), c: Math.floor(rand() * 3) });
    }
    const board = { K, gems };
    if (R.prepare(board).nComps > 6) continue;
    const mine = R.solve(board);
    const theirs = bruteSolve(board);
    assert.equal(mine.par, theirs.par, `board ${b}: par`);
    if (mine.par !== Infinity) assert.ok(Math.abs(mine.tolerance - theirs.tolerance) < 1e-9, `board ${b}: tolerance ${mine.tolerance / R.DEG} vs ${theirs.tolerance / R.DEG}`);
    pars[mine.par] = (pars[mine.par] || 0) + 1;
    checked++;
  }
  t.diagnostic(`${checked} random boards solved twice, identical par and window every time; pars ${JSON.stringify(pars)}`);
  assert.ok(checked >= 50, `${checked} boards checked; pars ${JSON.stringify(pars)}`);
  assert.ok(Object.keys(pars).length >= 3, 'the sample should include more than one par');
});

test('generated boards: deterministic, inside the table, gems never overlap, clusters never touch by accident', () => {
  for (let level = 0; level < R.LEVELS.length; level++) {
    for (let seed = 1; seed <= 12; seed++) {
      const a = R.generate(seed, level);
      const b = R.generate(seed, level);
      assert.deepEqual(JSON.stringify(a.gems), JSON.stringify(b.gems));
      assert.equal(a.par, b.par);
      assert.equal(a.K, R.LEVELS[level].K);
      for (const g of a.gems) {
        assert.ok(Math.hypot(g.x, g.y) <= R.FIELD + 1e-12);
        assert.ok(g.c >= 0 && g.c < R.COLOURS);
      }
      const P = R.prepare(a);
      for (let i = 0; i < a.gems.length; i++) {
        for (let j = i + 1; j < a.gems.length; j++) {
          const d = Math.hypot(a.gems[i].x - a.gems[j].x, a.gems[i].y - a.gems[j].y);
          assert.ok(d >= 2 * R.GEM_R, `gems ${i},${j} overlap`);
          if (P.comp[i] !== P.comp[j]) assert.ok(a.gems[i].c !== a.gems[j].c || d > R.LINK, 'two clusters joined by accident');
        }
      }
    }
  }
  assert.notDeepEqual(R.generate(1, 2).gems, R.generate(2, 2).gems);
});

test('every generated board is accepted by its own rules: par between the colour count and one more, every window at least 0.5 degrees', (t) => {
  const rows = [];
  for (let level = 0; level < R.LEVELS.length; level++) {
    let failures = 0;
    const colours = R.LEVELS[level].colours;
    const tols = [];
    for (let seed = 1; seed <= 40; seed++) {
      const board = R.generate(seed, level);
      if (!board.accepted) failures++;
      const distinct = new Set(board.gems.map((g) => g.c)).size;
      assert.equal(distinct, colours);
      assert.ok(board.par >= distinct && board.par <= distinct + 1, `level ${level + 1} seed ${seed}: par ${board.par} with ${distinct} colours`);
      assert.ok(board.tolerance >= R.MIN_TOL - 1e-12);
      assert.ok(board.tolerance <= R.LEVELS[level].maxTol * R.DEG + 1e-12);
      tols.push(board.tolerance / R.DEG);
    }
    assert.equal(failures, 0, `level ${level + 1}: boards that fell back to the best seen`);
    tols.sort((a, b) => a - b);
    rows.push(`L${level + 1} median window ${tols[tols.length >> 1].toFixed(1)} deg`);
  }
  t.diagnostic(rows.join('; '));
  // the ramp: the median best-plan window does not grow from level 3 on
  const med = (level) => {
    const t = [];
    for (let s = 1; s <= 40; s++) t.push(R.generate(s, level).tolerance);
    return t.sort((a, b) => a - b)[20];
  };
  assert.ok(med(2) >= med(3) && med(3) >= med(4), rows.join('; '));
});

test('following the solver: every shot of the plan, fired on the reference simulator at the middle of its window, pops what the plan says and the board is clear in exactly par shots', (t) => {
  let boards = 0;
  let shots = 0;
  for (let level = 0; level < R.LEVELS.length; level++) {
    for (let seed = 1; seed <= 12; seed++) {
      const board = R.generate(seed, level);
      const sol = R.solve(board);
      const P = R.prepare(board);
      const alive = board.gems.map(() => true);
      assert.equal(sol.plan.length, board.par);
      for (const shot of sol.plan) {
        const got = replayOnReference(board, shot.psi, alive);
        const want = [];
        for (let i = 0; i < board.gems.length; i++) if (alive[i] && shot.mask & (1 << P.comp[i])) want.push(i);
        assert.deepEqual(got, want, `level ${level + 1} seed ${seed}`);
        for (const i of got) alive[i] = false;
        shots++;
      }
      assert.ok(alive.every((a) => !a), `level ${level + 1} seed ${seed}: gems left after the plan`);
      boards++;
    }
  }
  t.diagnostic(`${boards} boards, ${shots} shots replayed on the reference simulator; every board cleared in exactly par`);
  assert.equal(boards, 60);
  assert.ok(shots >= 150);
});

test('the window is real: at random aims anywhere inside each shot\'s window (not just on the grid), the reference simulator pops the same clusters', (t) => {
  const rand = R.rng(99);
  let tested = 0;
  let wrong = 0;
  for (let level = 0; level < R.LEVELS.length; level++) {
    for (let seed = 1; seed <= 8; seed++) {
      const board = R.generate(seed, level);
      const sol = R.solve(board);
      const P = R.prepare(board);
      const alive = board.gems.map(() => true);
      for (const shot of sol.plan) {
        const want = [];
        for (let i = 0; i < board.gems.length; i++) if (alive[i] && shot.mask & (1 << P.comp[i])) want.push(i);
        assert.ok(shot.hi - shot.lo + 1e-12 >= sol.tolerance, 'a window narrower than the reported tolerance');
        for (let k = 0; k < 40; k++) {
          const psi = shot.lo + rand() * (shot.hi - shot.lo);
          tested++;
          const got = replayOnReference(board, psi, alive);
          if (JSON.stringify(got) !== JSON.stringify(want)) wrong++;
        }
        for (const i of want) alive[i] = false;
      }
    }
  }
  t.diagnostic(`${tested} random aims inside plan windows on 40 boards: ${wrong} popped something different`);
  assert.ok(tested >= 1000);
  assert.equal(wrong, 0, `${wrong} of ${tested} aims inside a window popped something else`);
});

test('a plan aim is confirmed by the exact rule: where the middle of a window falls in a hole between two grid points, the plan moves off it (board 5 of ?seed=84191)', (t) => {
  // The windows are runs on a 0.05 degree grid; between grid points the shot can differ. On this board the middle of shot 3's window
  // (-9.175 degrees, in a window from -14.05 to -4.30) is in a hole about 0.02 degrees wide that pops one cluster, not the three the window says.
  const board = R.generate(84243, 4);
  assert.equal(board.par, 4);
  const sol = R.solve(board);
  const P = R.prepare(board);
  const alive = board.gems.map(() => true);
  let moved = 0;
  sol.plan.forEach((shot, idx) => {
    const want = [];
    for (let i = 0; i < board.gems.length; i++) if (alive[i] && shot.mask & (1 << P.comp[i])) want.push(i);
    const mid = (shot.lo + shot.hi) / 2;
    if (JSON.stringify(replayOnReference(board, mid, alive)) !== JSON.stringify(want)) {
      moved++;
      assert.ok(Math.abs(shot.psi - mid) > 1e-9 && shot.psi >= shot.lo && shot.psi <= shot.hi, `shot ${idx + 1}: the aim did not move off a hole`);
    }
    assert.deepEqual(replayOnReference(board, shot.psi, alive), want, `shot ${idx + 1} of the plan, at the aim the plan gives`);
    for (const i of want) alive[i] = false;
  });
  assert.ok(moved >= 1, 'this board no longer has a window whose middle is in a hole: pick another seed');
  assert.ok(alive.every((a) => !a), 'gems left after the plan');
  // and the hint, re-solved after each shot, finishes in par from the page's first hint on
  const sw = R.sweep(board);
  const left = board.gems.map(() => true);
  let mask = (1 << P.nComps) - 1;
  let shots = 0;
  while (mask && shots < 10) {
    const hint = R.solveFrom(sw, mask);
    const got = replayOnReference(board, hint.plan[0].psi, left);
    assert.ok(got.length > 0);
    for (const i of got) {
      left[i] = false;
      mask &= ~(1 << P.comp[i]);
    }
    shots++;
  }
  t.diagnostic(`${moved} window middle(s) on this board were in a hole; the plan and the hint, at the confirmed aims, clear it in ${shots} shots (par ${board.par})`);
  assert.equal(shots, board.par);
  // the greedy player's aim is confirmed the same way
  const live = (1 << P.nComps) - 1;
  const best = R.bestSingle(sw, live);
  const wantBest = [];
  for (let i = 0; i < board.gems.length; i++) if (best.mask & (1 << P.comp[i])) wantBest.push(i);
  assert.deepEqual(replayOnReference(board, best.psi, board.gems.map(() => true)), wantBest);
});

test('the hint, re-solved from whatever is left after every shot (as the page does), clears the board in exactly par shots', () => {
  for (let level = 0; level < R.LEVELS.length; level++) {
    for (let seed = 20; seed <= 27; seed++) {
      const board = R.generate(seed, level);
      const sw = R.sweep(board);
      const P = R.prepare(board);
      const alive = board.gems.map(() => true);
      let aliveMask = (1 << P.nComps) - 1;
      let shots = 0;
      while (aliveMask && shots < 20) {
        const hint = R.solveFrom(sw, aliveMask);
        assert.ok(hint.par !== Infinity, 'hint says it cannot be done');
        const got = replayOnReference(board, hint.plan[0].psi, alive);
        assert.ok(got.length > 0);
        for (const i of got) {
          alive[i] = false;
          aliveMask &= ~(1 << P.comp[i]);
        }
        shots++;
      }
      assert.equal(shots, board.par, `level ${level + 1} seed ${seed}`);
      assert.ok(alive.every((a) => !a));
    }
  }
});

test('a plan cannot be beaten: no board in the sample has a clear in fewer shots than par (the brute-force search finds no shorter one)', () => {
  let checked = 0;
  for (let level = 0; level < 3; level++) {
    for (let seed = 30; seed < 38; seed++) {
      const board = R.generate(seed, level);
      const theirs = bruteSolve(board);
      assert.equal(theirs.par, board.par, `level ${level + 1} seed ${seed}`);
      checked++;
    }
  }
  assert.equal(checked, 24);
});

test('a greedy player (always the shot that pops the most clusters) finishes every sampled board and never beats par', () => {
  for (let level = 0; level < R.LEVELS.length; level++) {
    for (let seed = 40; seed < 48; seed++) {
      const board = R.generate(seed, level);
      const sw = R.sweep(board);
      const P = R.prepare(board);
      let alive = (1 << P.nComps) - 1;
      let shots = 0;
      while (alive && shots < 60) {
        const best = R.bestSingle(sw, alive);
        assert.ok(best, 'greedy found nothing to pop');
        alive &= ~best.mask;
        shots++;
      }
      assert.equal(alive, 0);
      assert.ok(shots >= board.par, `greedy ${shots} < par ${board.par}`);
    }
  }
});
