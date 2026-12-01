/* Cradle Row: the rules, the exact solver and the computer players.
 * No DOM, no clock, no Math.random: everything here is deterministic given its inputs.
 * Loads as a classic script (window.Cradle) and with require / import of the CommonJS file.
 *
 * The game. A row of L cells, numbered 0 (left) to L-1 (right). Each cell holds at most one
 * stone, owned by player 0 or player 1. On your turn a die (1..D) is rolled; you pick one of
 * YOUR stones and flick it that many steps to the right. A moving stone steps into the next
 * cell if it is empty. If the next cell holds a stone, the mover stops where it is and hands
 * its remaining steps to the stone it hit, which moves on in the same way. A stone that is
 * moved past cell L-1 leaves the row, and the player whose flick did it scores it, whoever it
 * belonged to. First to T points wins. A player with no stone on the row cannot move: the game
 * then ends and the higher score wins (equal scores are a draw, worth half a win).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Cradle = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** The shipped variant. gap = cells between neighbouring stones at the start. */
  const DEFAULT = Object.freeze({ L: 12, D: 4, T: 3, n: 3, gap: 2 });

  function cfgOf(c) { return Object.assign({}, DEFAULT, c || {}); }

  /** Starting position: 2n stones alternate colours 0,1,0,1,... at cells 0, g, 2g, ... (g = gap). */
  function start(cfg) {
    const c = cfgOf(cfg);
    const cells = new Array(c.L).fill(-1);
    for (let k = 0; k < 2 * c.n; k++) {
      const x = k * c.gap;
      if (x >= c.L) throw new Error('start layout does not fit the row');
      cells[x] = k % 2;
    }
    return { cells, score: [0, 0], mover: 0 };
  }

  /**
   * Resolve one flick by walking the chain step by step. Returns the new cells, the legs of the
   * chain (for animation: each stone that moved, from where to where; to === L means it left the
   * row), the owner of the stone that left, or -1, and the hits: every stone that was handed
   * leftover steps (cell it stood on, owner), whether it then moved or was itself blocked. A stone
   * that already touches the one ahead has no leg of its own, but the stone ahead is still a hit.
   */
  function chain(cells, idx, p) {
    const L = cells.length;
    const c = cells.slice();
    const legs = [];
    const hits = [];
    let carry = c[idx];
    if (carry < 0) throw new Error('no stone at ' + idx);
    let cur = idx;
    let rem = p;
    c[cur] = -1;
    let left = -1;
    for (;;) {
      let x = cur;
      while (rem > 0 && x + 1 < L && c[x + 1] === -1) { x++; rem--; }
      if (rem > 0 && x + 1 >= L) {            // runs off the right-hand end
        legs.push({ from: cur, to: L, owner: carry, steps: rem + (x - cur) });
        left = carry;
        break;
      }
      c[x] = carry;                           // stops at x
      if (x !== cur) legs.push({ from: cur, to: x, owner: carry, steps: x - cur });
      if (rem === 0) break;
      const hit = x + 1;                      // blocked by a stone, which takes over with what is left
      hits.push({ at: hit, owner: c[hit] });
      carry = c[hit];
      c[hit] = -1;
      cur = hit;
    }
    return { cells: c, legs, hits, left };
  }

  /**
   * What the page says when you point at one of your stones: how many stones the flick hands steps
   * on to. r is a chain() or flick() result, idx the flicked cell. Counts the stones that were hit
   * (r.hits), not the stones that moved: a stone that already touches the one ahead does not move
   * at all, and a blocked stone in the middle of a chain moves nothing either.
   */
  function handOnText(r, idx) {
    const n = r.hits.length;
    if (n === 0) return 'It hands nothing on.';
    const own = r.legs.length > 0 && r.legs[0].from === idx;
    return (own ? '' : 'It is already touching the next stone, so it does not move itself. ') +
      'It hands on to ' + n + ' stone' + (n > 1 ? 's' : '') + '.';
  }

  /**
   * The end-of-game review of your flicks. Each flick is { n, roll, best, chosen, nOpts, nBest }:
   * the exact value of the best option, of the one chosen, how many stones you could have flicked,
   * and how many of those were as good as the best. A turn with one stone to flick is forced and is
   * not counted. randomExpect is how many of the real choices a player who picked a stone at
   * random would get right on average (the sum of nBest / nOpts), so that "best or as good" has a
   * baseline beside it. worst is the costliest slip, or null if there was none.
   */
  function review(flicks, tol) {
    tol = tol === undefined ? 1e-9 : tol;
    const real = flicks.filter((f) => f.nOpts > 1);
    let bestCount = 0, randomExpect = 0, worst = null;
    for (const f of real) {
      const cost = f.best - f.chosen;
      if (cost < tol) bestCount++;
      randomExpect += f.nBest / f.nOpts;
      if (cost >= tol && (!worst || cost > worst.cost)) worst = { cost, flick: f };
    }
    return { turns: flicks.length, choices: real.length, bestCount, randomExpect, worst };
  }

  /** Apply a flick to a position. Pure: returns a new position and a record of what happened. */
  function flick(cfg, st, idx, p) {
    const c = cfgOf(cfg);
    if (st.cells[idx] !== st.mover) throw new Error('not your stone');
    const r = chain(st.cells, idx, p);
    const score = st.score.slice();
    if (r.left >= 0) score[st.mover] += 1;
    return {
      state: { cells: r.cells, score, mover: 1 - st.mover },
      legs: r.legs,
      hits: r.hits,
      left: r.left,
      scored: r.left >= 0 ? 1 : 0,
      by: st.mover,
    };
  }

  /** Cells of the mover's stones, left to right. */
  function ownStones(st) {
    const out = [];
    for (let i = 0; i < st.cells.length; i++) if (st.cells[i] === st.mover) out.push(i);
    return out;
  }

  /**
   * null while the game goes on; otherwise { winner: 0 | 1 | -1 (draw), reason }.
   * The previous mover can only have reached T by their own flick, so checking both is enough.
   */
  function outcome(cfg, st) {
    const c = cfgOf(cfg);
    if (st.score[0] >= c.T) return { winner: 0, reason: 'target' };
    if (st.score[1] >= c.T) return { winner: 1, reason: 'target' };
    if (ownStones(st).length === 0) {
      const a = st.score[0], b = st.score[1];
      return { winner: a > b ? 0 : b > a ? 1 : -1, reason: 'stuck' };
    }
    return null;
  }

  function key(st) { return st.cells.join(',') + '|' + st.score[0] + ',' + st.score[1] + '|' + st.mover; }

  /** Immediate value of a finished position for the player to move: 1 win, 0 loss, 0.5 draw. */
  function terminalValue(o, mover) { return o.winner === -1 ? 0.5 : o.winner === mover ? 1 : 0; }

  /**
   * Exact solution in floating point: P(the player to move wins | both play to win, die unrolled).
   * Memoised on the position, so a table built once serves every later query.
   */
  function solver(cfg, moveFn) {
    const c = cfgOf(cfg);
    const flickFn = moveFn || ((st, i, p) => flick(c, st, i, p));
    const memo = new Map();
    function value(st) {
      const o = outcome(c, st);
      if (o) return terminalValue(o, st.mover);
      const k = key(st);
      const hit = memo.get(k);
      if (hit !== undefined) return hit;
      const mine = ownStones(st);
      let total = 0;
      for (let d = 1; d <= c.D; d++) {
        let best = -1;
        for (const i of mine) {
          const v = 1 - value(flickFn(st, i, d).state);
          if (v > best) best = v;
        }
        total += best;
      }
      const res = total / c.D;
      memo.set(k, res);
      return res;
    }
    /** Value of each of the mover's stones for a given roll (P(mover wins after flicking it)). */
    function options(st, d) {
      return ownStones(st).map((i) => ({ idx: i, value: 1 - value(flickFn(st, i, d).state) }));
    }
    return { value, options, memo, cfg: c };
  }

  // ---- exact rationals (BigInt) for the headline numbers ---------------------------------------
  function gcd(a, b) { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) { [a, b] = [b, a % b]; } return a; }
  function frac(n, d) { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; return { n: n / g, d: d / g }; }
  function fadd(a, b) { return frac(a.n * b.d + b.n * a.d, a.d * b.d); }
  function fsub(a, b) { return frac(a.n * b.d - b.n * a.d, a.d * b.d); }
  function fcmp(a, b) { const x = a.n * b.d, y = b.n * a.d; return x < y ? -1 : x > y ? 1 : 0; }
  const F0 = { n: 0n, d: 1n }, F1 = { n: 1n, d: 1n }, FH = { n: 1n, d: 2n };

  /** The same solution with exact fractions. Slower; used by the tests and the ensemble script. */
  function exactSolver(cfg) {
    const c = cfgOf(cfg);
    const memo = new Map();
    const Dbig = BigInt(c.D);
    function value(st) {
      const o = outcome(c, st);
      if (o) return o.winner === -1 ? FH : o.winner === st.mover ? F1 : F0;
      const k = key(st);
      const hit = memo.get(k);
      if (hit) return hit;
      const mine = ownStones(st);
      let total = F0;
      for (let d = 1; d <= c.D; d++) {
        let best = null;
        for (const i of mine) {
          const v = fsub(F1, value(flick(c, st, i, d).state));
          if (best === null || fcmp(v, best) > 0) best = v;
        }
        total = fadd(total, best);
      }
      const res = frac(total.n, total.d * Dbig);
      memo.set(k, res);
      return res;
    }
    return { value, memo };
  }

  function fracToString(f) { return f.n + '/' + f.d; }
  function fracToNumber(f) {
    // safe for the sizes met here: scale before dividing
    const scale = 10n ** 18n;
    return Number((f.n * scale) / f.d) / 1e18;
  }

  // ---- players ---------------------------------------------------------------------------------
  /** Can the player to move score with some flick, for roll d? */
  function canScore(cfg, st, d) {
    for (const i of ownStones(st)) if (chain(st.cells, i, d).left >= 0) return true;
    return false;
  }

  /**
   * The distribution a named strategy plays with: an array of {idx, prob} over the mover's
   * stones for roll d. 'random' is uniform over stones; 'greedy' maximises points scored by this
   * flick (ties uniform); 'careful' maximises points scored now minus the chance the opponent
   * can score at once on their next roll (ties uniform); 'perfect' maximises the exact win
   * chance (ties, to within 1e-12, uniform).
   */
  function policy(name, cfg, st, d, table) {
    const c = cfgOf(cfg);
    const mine = ownStones(st);
    if (name === 'random') return mine.map((idx) => ({ idx, prob: 1 / mine.length }));
    let scored;
    if (name === 'perfect') {
      const t = table || solver(c);
      scored = t.options(st, d).map((o) => ({ idx: o.idx, s: o.value }));
    } else {
      scored = mine.map((idx) => {
        const r = flick(c, st, idx, d);
        let s = r.scored;
        if (name === 'careful') {
          let exposed = 0;
          const o = outcome(c, r.state);
          if (!o) for (let e = 1; e <= c.D; e++) if (canScore(c, r.state, e)) exposed++;
          s -= exposed / c.D;
        }
        return { idx, s };
      });
    }
    const top = Math.max(...scored.map((x) => x.s));
    const best = scored.filter((x) => x.s > top - 1e-12);
    return best.map((x) => ({ idx: x.idx, prob: 1 / best.length }));
  }

  /** Exact P(player 0 wins) from a position, player 0 using strategy a and player 1 strategy b. */
  function matchExact(cfg, a, b, st0, table) {
    const c = cfgOf(cfg);
    const memo = new Map();
    const names = [a, b];
    const tab = table || ((a === 'perfect' || b === 'perfect') ? solver(c) : null);
    function V(st) {
      const o = outcome(c, st);
      if (o) return o.winner === -1 ? 0.5 : o.winner === 0 ? 1 : 0;
      const k = key(st);
      const hit = memo.get(k);
      if (hit !== undefined) return hit;
      let total = 0;
      for (let d = 1; d <= c.D; d++) {
        for (const { idx, prob } of policy(names[st.mover], c, st, d, tab)) {
          total += (prob / c.D) * V(flick(c, st, idx, d).state);
        }
      }
      memo.set(k, total);
      return total;
    }
    return V(st0 || start(c));
  }

  // ---- seeded randomness and simulation --------------------------------------------------------
  /** mulberry32: a small seeded generator, so every simulated play can be replayed from a seed. */
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick(dist, r) {
    let acc = 0;
    for (const o of dist) { acc += o.prob; if (r < acc) return o.idx; }
    return dist[dist.length - 1].idx;
  }

  /** Play one game with the given strategies; returns { winner, plies, score }. */
  function play(cfg, a, b, rand, table) {
    const c = cfgOf(cfg);
    let st = start(c);
    const names = [a, b];
    let plies = 0;
    for (;;) {
      const o = outcome(c, st);
      if (o) return { winner: o.winner, plies, score: st.score.slice() };
      const d = 1 + Math.floor(rand() * c.D);
      const idx = pick(policy(names[st.mover], c, st, d, table), rand());
      st = flick(c, st, idx, d).state;
      plies++;
    }
  }

  /** Wilson score interval for k successes in n trials; z = 1.96 for 95%, 3.29 for 99.9%. */
  function wilson(k, n, z) {
    z = z || 1.96;
    const p = k / n, z2 = z * z;
    const den = 1 + z2 / n;
    const mid = (p + z2 / (2 * n)) / den;
    const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den;
    return { p, lo: Math.max(0, mid - half), hi: Math.min(1, mid + half) };
  }

  return {
    DEFAULT, cfgOf, start, chain, flick, handOnText, review, ownStones, outcome, key, solver, exactSolver,
    fracToString, fracToNumber, policy, canScore, matchExact, rng, play, wilson,
  };
});
