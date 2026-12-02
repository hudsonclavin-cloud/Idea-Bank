/* Rosette: the rules. No DOM, no clock, no Math.random: everything here is a pure function of
 * its arguments, so the page, the tests and the ensemble script all run the same code.
 *
 * The table is a disc. Pip is a point that moves in straight lines and bounces off the wall like
 * light off a mirror. Units: the circle that Pip's CENTRE travels on has radius 1 (the visible
 * wall is a little further out, by Pip's own radius). Coordinates are mathematical (y up); Pip
 * starts at the bottom, (0, -1), and the aim ψ is the angle from the inward normal, positive
 * turning left (anticlockwise).
 *
 * The one fact everything rests on: every bounce moves the hit point round the wall by the same
 * angle Δ = π − 2ψ. So a shot is the chord polygon P_k = (cos(β0 − kΔ), sin(β0 − kΔ)), every chord
 * is 2cosψ long, every chord is tangent to the circle of radius |sin ψ| about the centre, and
 * chord k lies on the line {x : x·n_k = sin ψ} with n_k at angle β0 − (k − ½)Δ.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Rosette = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TAU = Math.PI * 2;
  const DEG = Math.PI / 180;
  const BETA0 = -Math.PI / 2; // where Pip starts: the bottom of the table
  const GEM_R = 0.07; // gem radius, in units of the path circle
  const BALL_R = 0.03; // Pip's radius
  const REACH = GEM_R + BALL_R; // Pip's centre within REACH of a gem's centre pops it
  const LINK = 2.5 * GEM_R; // same-colour gems whose centres are this close join into one cluster
  const FIELD = 0.8; // gems sit within this distance of the centre
  const PSI_MAX = 75 * DEG; // aim limit either side of straight ahead
  const STEP = 0.05 * DEG; // the solver's grid in ψ
  const PLAYABLE = 0.2 * DEG; // an aim window narrower than this is not counted as a way to play
  const BEAT = 0.34; // seconds per chord: every shot keeps the same tempo
  const BLOOM_DELAY = 0.075; // seconds for a pop to spread one gem along a cluster
  const NOTES = 10; // the wall is a keyboard of this many equal arcs (two octaves of pentatonic)
  const COLOURS = 5;

  // ------------------------------------------------------------------------------ random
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

  // ------------------------------------------------------------------------------ geometry
  /** The chord polygon of a shot of K bounces. pts has K+1 points (P_0 is the start). */
  function geometry(psi, K, beta0) {
    const b0 = beta0 === undefined ? BETA0 : beta0;
    const delta = Math.PI - 2 * psi;
    const pts = new Float64Array((K + 1) * 2);
    const nx = new Float64Array(K + 1);
    const ny = new Float64Array(K + 1);
    for (let k = 0; k <= K; k++) {
      const a = b0 - k * delta;
      pts[2 * k] = Math.cos(a);
      pts[2 * k + 1] = Math.sin(a);
    }
    for (let k = 1; k <= K; k++) {
      const mu = b0 - (k - 0.5) * delta;
      nx[k] = Math.cos(mu);
      ny[k] = Math.sin(mu);
    }
    return { psi, K, delta, c: Math.sin(psi), len: 2 * Math.cos(psi), pts, nx, ny };
  }

  /** Position of Pip at time t seconds into a shot (constant speed along each chord). */
  function positionAt(g, t) {
    const s = Math.max(0, Math.min(g.K, t / BEAT));
    const k = Math.min(g.K - 1, Math.floor(s));
    const u = s - k;
    const x0 = g.pts[2 * k];
    const y0 = g.pts[2 * k + 1];
    return [x0 + (g.pts[2 * k + 2] - x0) * u, y0 + (g.pts[2 * k + 3] - y0) * u, k, u];
  }

  /**
   * When does a shot first touch each gem? times[i] is the time in seconds, or Infinity.
   * A chord touches a gem when the gem's centre is within REACH of the chord line.
   */
  function hitTimes(gems, g, reach) {
    const r = reach === undefined ? REACH : reach;
    const out = new Float64Array(gems.length).fill(Infinity);
    const len = g.len;
    for (let k = 1; k <= g.K; k++) {
      const nx = g.nx[k];
      const ny = g.ny[k];
      const x0 = g.pts[2 * k - 2];
      const y0 = g.pts[2 * k - 1];
      const dx = (g.pts[2 * k] - x0) / len;
      const dy = (g.pts[2 * k + 1] - y0) / len;
      for (let i = 0; i < gems.length; i++) {
        if (out[i] !== Infinity) continue;
        const gx = gems[i].x;
        const gy = gems[i].y;
        const d = gx * nx + gy * ny - g.c;
        if (d > r || d < -r) continue;
        const foot = (gx - x0) * dx + (gy - y0) * dy;
        const entry = foot - Math.sqrt(r * r - d * d);
        out[i] = (k - 1 + Math.max(0, entry) / len) * BEAT;
      }
    }
    return out;
  }

  // ------------------------------------------------------------------------------ boards
  /** Links, clusters (components) and a pop order helper for a board; cached on the board. */
  function prepare(board) {
    if (board._prep) return board._prep;
    const gems = board.gems;
    const n = gems.length;
    const links = gems.map(() => []);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (gems[i].c !== gems[j].c) continue;
        if (Math.hypot(gems[i].x - gems[j].x, gems[i].y - gems[j].y) <= LINK) {
          links[i].push(j);
          links[j].push(i);
        }
      }
    }
    const comp = new Int32Array(n).fill(-1);
    const members = [];
    for (let i = 0; i < n; i++) {
      if (comp[i] >= 0) continue;
      const id = members.length;
      const stack = [i];
      comp[i] = id;
      const list = [];
      while (stack.length) {
        const v = stack.pop();
        list.push(v);
        for (const w of links[v]) {
          if (comp[w] < 0) {
            comp[w] = id;
            stack.push(w);
          }
        }
      }
      members.push(list.sort((a, b) => a - b));
    }
    board._prep = { links, comp, members, nComps: members.length };
    return board._prep;
  }

  /**
   * Everything one shot does to a board.
   *   RULE: Pip takes the colour of the first live gem it touches and pops gems of that colour in a row.
   *   The first live gem of ANOTHER colour it touches ends the shot (Pip puffs out there; the gem is not
   *   popped). A popped gem takes its whole cluster (same-colour gems whose centres are within LINK,
   *   joined) with it, one link every BLOOM_DELAY seconds.
   * Because the clusters are fixed, the SET of gems that pop is: every live cluster of the first gem's
   * colour that the path touches before the stop. It does not depend on animation timing or pop order.
   * alive: array of booleans (default all). Returns the first touch, the stop, and the pops (sorted by time), and
   * `star`: the named star the path closes into, or null (also null when the shot stops before it has closed).
   */
  function resolveShot(board, psi, alive, K) {
    const P = prepare(board);
    const gems = board.gems;
    const g = geometry(psi, K === undefined ? board.K : K);
    const raw = hitTimes(gems, g);
    const isAlive = (i) => !alive || alive[i];
    let first = -1;
    for (let i = 0; i < gems.length; i++) if (isAlive(i) && raw[i] !== Infinity && (first < 0 || raw[i] < raw[first])) first = i;
    const out = { geometry: g, times: raw, first, colour: first < 0 ? -1 : gems[first].c, stop: null, pops: [], star: closedStar(psi, g.K) };
    if (first < 0) return out;
    const colour = gems[first].c;
    let stop = -1;
    for (let i = 0; i < gems.length; i++) if (isAlive(i) && raw[i] !== Infinity && gems[i].c !== colour && (stop < 0 || raw[i] < raw[stop])) stop = i;
    const tStop = stop < 0 ? Infinity : raw[stop];
    if (stop >= 0) out.stop = { gem: stop, t: tStop };
    // A star is only closed if Pip gets as far as bounce n: a shot that puffs out first has not drawn it, so it earns no
    // bonus and the aim preview shows no name. (flight() releases bounce n when n·BEAT <= tStop, the same rule.)
    if (out.star && out.star.n * BEAT > tStop) out.star = null;
    const popAt = new Float64Array(gems.length).fill(Infinity);
    const how = new Array(gems.length).fill(null);
    for (let i = 0; i < gems.length; i++) {
      if (isAlive(i) && raw[i] !== Infinity && gems[i].c === colour && raw[i] < tStop) {
        popAt[i] = raw[i];
        how[i] = { kind: 'direct', hop: 0 };
      }
    }
    for (const list of P.members) {
      for (const s of list.filter((i) => how[i] && how[i].kind === 'direct')) {
        const dist = new Map([[s, 0]]);
        const queue = [s];
        for (let h = 0; h < queue.length; h++) {
          const v = queue[h];
          for (const w of P.links[v]) {
            if (!dist.has(w)) {
              dist.set(w, dist.get(v) + 1);
              queue.push(w);
            }
          }
        }
        for (const [w, hops] of dist) {
          if (!isAlive(w) || w === s) continue;
          const t = raw[s] + hops * BLOOM_DELAY;
          if (t < popAt[w]) {
            popAt[w] = t;
            how[w] = { kind: 'bloom', hop: hops, from: s };
          }
        }
      }
    }
    for (let i = 0; i < gems.length; i++) if (popAt[i] !== Infinity) out.pops.push({ gem: i, t: popAt[i], kind: how[i].kind, hop: how[i].hop, from: how[i].from });
    out.pops.sort((a, b) => a.t - b.t || a.gem - b.gem);
    return out;
  }

  // ------------------------------------------------------------------------------ the wall as a keyboard
  /** Which of the NOTES arcs of the wall an angle (radians, from the start point) falls in. The arcs are
   *  centred on multiples of 2π/NOTES so that the corners of a regular star sit in the middle of an arc. */
  function noteOf(angleFromStart) {
    const a = ((angleFromStart % TAU) + TAU) % TAU;
    return Math.floor((a / TAU) * NOTES + 0.5 + 1e-12) % NOTES; // the 1e-12 settles exact ties (a square's corners sit on arc edges) the same way every lap
  }
  /** The notes a shot plays, one per bounce. */
  function melody(psi, K) {
    const delta = Math.PI - 2 * psi;
    const out = [];
    for (let k = 1; k <= K; k++) out.push(noteOf(-k * delta));
    return out;
  }

  // ------------------------------------------------------------------------------ stars
  // A straight back-and-forth line (n = 2, the aim straight ahead) closes too, but it is not a star and is not named.
  const STAR_NAMES = {
    '3/1': 'triangle',
    '4/1': 'square',
    '5/1': 'pentagon',
    '5/2': 'pentagram',
    '6/1': 'hexagon',
    '7/1': 'heptagon',
    '7/2': 'heptagram {7/2}',
    '7/3': 'heptagram {7/3}',
    '8/1': 'octagon',
    '8/3': 'octagram',
  };
  /** If the shot's wall hits come back to the start within `tol` radians (default 0.5°) of rim angle after n ≤ K bounces,
   *  the path is a closed star {n/m}. Returns null if it does not close. The rim angle moves 2 per unit of aim (Δ = π − 2ψ),
   *  so the aim must be within tol / 2n of the exact star aim: 0.25° / n either side, a window 0.5° / n wide (0.17° for
   *  the triangle, 0.06° for the octagon). This ignores the board: whether the shot is stopped first is resolveShot's business. */
  function closedStar(psi, K, tol) {
    const eps = tol === undefined ? 0.5 * DEG : tol;
    const delta = Math.PI - 2 * psi;
    for (let n = 3; n <= K; n++) {
      const turns = (n * delta) / TAU;
      const j = Math.round(turns);
      if (Math.abs(n * delta - j * TAU) <= eps && j >= 1) {
        const m = Math.min(j, n - j);
        if (m < 1) continue;
        const name = STAR_NAMES[n + '/' + m];
        if (!name) continue;
        return { n, m, name };
      }
    }
    return null;
  }
  /** The aims (radians) at which a star {n/m} closes exactly: Δ = 2πm/n, ψ = π/2 − πm/n, either side. */
  function starAims(maxN) {
    const out = [];
    for (let n = 2; n <= maxN; n++) {
      for (let j = 1; j < n; j++) {
        const psi = Math.PI / 2 - (Math.PI * j) / n;
        if (Math.abs(psi) > PSI_MAX + 1e-9) continue;
        const m = Math.min(j, n - j);
        const gcd = (a, b) => (b ? gcd(b, a % b) : a);
        if (gcd(n, j) !== 1) continue;
        const name = STAR_NAMES[n + '/' + m];
        if (name) out.push({ psi, n, m, name });
      }
    }
    return out.sort((a, b) => a.psi - b.psi);
  }

  // ------------------------------------------------------------------------------ the sweep and the solver
  function popcount(x) {
    let c = 0;
    while (x) {
      x &= x - 1;
      c++;
    }
    return c;
  }

  /**
   * For every aim on a 0.05 degree grid, the time at which the shot first touches each cluster
   * (Infinity if never). Everything the solver says comes from this table.
   */
  function sweep(board, K) {
    const P = prepare(board);
    if (P.nComps > 30) throw new Error('too many clusters for the solver');
    const gems = board.gems;
    const KK = K === undefined ? board.K : K;
    const n = Math.round((2 * PSI_MAX) / STEP) + 1;
    const m = P.nComps;
    const T = new Float32Array(n * m).fill(Infinity);
    const gx = gems.map((g) => g.x);
    const gy = gems.map((g) => g.y);
    const gc = Array.from(P.comp);
    const ax = new Float64Array(KK + 1);
    const ay = new Float64Array(KK + 1);
    const nx = new Float64Array(KK + 1);
    const ny = new Float64Array(KK + 1);
    for (let s = 0; s < n; s++) {
      const psi = -PSI_MAX + s * STEP;
      const delta = Math.PI - 2 * psi;
      const c = Math.sin(psi);
      const len = 2 * Math.cos(psi);
      for (let k = 0; k <= KK; k++) {
        ax[k] = Math.cos(BETA0 - k * delta);
        ay[k] = Math.sin(BETA0 - k * delta);
      }
      for (let k = 1; k <= KK; k++) {
        const mu = BETA0 - (k - 0.5) * delta;
        nx[k] = Math.cos(mu);
        ny[k] = Math.sin(mu);
      }
      for (let i = 0; i < gx.length; i++) {
        for (let k = 1; k <= KK; k++) {
          const d = gx[i] * nx[k] + gy[i] * ny[k] - c;
          if (d > REACH || d < -REACH) continue;
          const dx = (ax[k] - ax[k - 1]) / len;
          const dy = (ay[k] - ay[k - 1]) / len;
          const foot = (gx[i] - ax[k - 1]) * dx + (gy[i] - ay[k - 1]) * dy;
          const t = k - 1 + Math.max(0, foot - Math.sqrt(REACH * REACH - d * d)) / len;
          const slot = s * m + gc[i];
          if (t < T[slot]) T[slot] = t;
          break;
        }
      }
    }
    const colour = new Int8Array(m);
    for (let i = 0; i < gems.length; i++) colour[gc[i]] = gems[i].c;
    return { board, K: KK, n, m, T, colour, nComps: m, psiAt: (s) => -PSI_MAX + s * STEP, _masks: new Map(), _runs: new Map() };
  }

  /** The clusters popped at each aim when the clusters in `alive` (a bitmask) are the ones still standing. */
  function masksFor(sw, alive) {
    let out = sw._masks.get(alive);
    if (out) return out;
    out = new Int32Array(sw.n);
    const { m, T, colour } = sw;
    for (let s = 0; s < sw.n; s++) {
      const o = s * m;
      let first = -1;
      let tf = Infinity;
      for (let j = 0; j < m; j++) {
        if (alive & (1 << j) && T[o + j] < tf) {
          tf = T[o + j];
          first = j;
        }
      }
      if (first < 0) continue;
      const col = colour[first];
      let tStop = Infinity;
      for (let j = 0; j < m; j++) if (alive & (1 << j) && colour[j] !== col && T[o + j] < tStop) tStop = T[o + j];
      let mask = 0;
      for (let j = 0; j < m; j++) if (alive & (1 << j) && colour[j] === col && T[o + j] < tStop) mask |= 1 << j;
      out[s] = mask;
    }
    sw._masks.set(alive, out);
    return out;
  }

  /** Maximal runs of aims with the same non-empty pop set, for the state `alive`; the widest run per distinct set. */
  function stateRuns(sw, alive) {
    let cached = sw._runs.get(alive);
    if (cached) return cached;
    const masks = masksFor(sw, alive);
    const bestBy = new Map();
    let lo = 0;
    for (let s = 1; s <= sw.n; s++) {
      if (s === sw.n || masks[s] !== masks[lo]) {
        const mask = masks[lo];
        if (mask) {
          const width = (s - 1 - lo) * STEP;
          const b = bestBy.get(mask);
          if (!b || width > b.width) bestBy.set(mask, { lo, hi: s - 1, mask, width });
        }
        lo = s;
      }
    }
    cached = Array.from(bestBy.values());
    sw._runs.set(alive, cached);
    return cached;
  }

  /** The clusters a shot at exactly psi pops when the clusters in `alive` are standing, by the page's own rule (resolveShot),
   *  not read off the 0.05 degree grid. */
  function exactMask(sw, alive, psi) {
    const board = sw.board;
    const P = prepare(board);
    const standing = board.gems.map((g, i) => !!(alive & (1 << P.comp[i])));
    let m = 0;
    for (const p of resolveShot(board, psi, standing, sw.K).pops) m |= 1 << P.comp[p.gem];
    return m;
  }

  /**
   * An aim inside the run `r` that really pops r.mask. A run is a stretch of the 0.05 degree grid, and between two grid
   * points the shot can differ (a hole narrower than one step: the widest found was 0.045 degrees), so the middle of a run
   * is not always a good aim. This tries the middle, then moves outward in 0.005 degree steps to the nearest aim the exact
   * rule confirms; if none does (not seen), it returns the middle.
   */
  function aimIn(sw, alive, r) {
    const lo = sw.psiAt(r.lo);
    const hi = sw.psiAt(r.hi);
    const mid = (lo + hi) / 2;
    if (exactMask(sw, alive, mid) === r.mask) return mid;
    const step = STEP / 10;
    for (let d = step; d <= (hi - lo) / 2 + 1e-12; d += step) {
      if (exactMask(sw, alive, mid + d) === r.mask) return mid + d;
      if (exactMask(sw, alive, mid - d) === r.mask) return mid - d;
    }
    return mid;
  }

  /**
   * Fewest shots that clear the clusters in `alive`, played in order, where every shot has an aim
   * window at least minWidth wide (the window is measured on the 0.05 degree grid, so it is a lower
   * bound within one grid step); among the plans of that length, the one whose narrowest window is widest.
   * Returns {par, tolerance, plan: [{psi, lo, hi, width, mask}]} (par is Infinity if it cannot be done). psi is the middle
   * of the window, or the nearest aim to the middle that the exact rule confirms (see aimIn).
   */
  function solveFrom(sw, alive, minWidth) {
    const mw = minWidth === undefined ? PLAYABLE : minWidth;
    if (!alive) return { par: 0, tolerance: Infinity, plan: [] };
    const memoFor = (th) => {
      const memo = new Map();
      const f = (a) => {
        if (!a) return 0;
        if (memo.has(a)) return memo.get(a);
        let best = Infinity;
        for (const r of stateRuns(sw, a)) {
          if (r.width < th - 1e-12) continue;
          const v = 1 + f(a & ~r.mask);
          if (v < best) best = v;
        }
        memo.set(a, best);
        return best;
      };
      return { f, memo };
    };
    const base = memoFor(mw);
    const par = base.f(alive);
    if (par === Infinity) return { par: Infinity, tolerance: 0, plan: [] };
    // every window width that appears in a reachable state, to search the threshold over
    const widthsSet = new Set();
    for (const a of base.memo.keys()) for (const r of stateRuns(sw, a)) if (r.width >= mw - 1e-12) widthsSet.add(r.width);
    const widths = Array.from(widthsSet).sort((a, b) => a - b);
    let lo = 0;
    let hi = widths.length - 1;
    let tol = mw;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (memoFor(widths[mid]).f(alive) === par) {
        tol = widths[mid];
        lo = mid + 1;
      } else hi = mid - 1;
    }
    const { f } = memoFor(tol);
    const plan = [];
    let a = alive;
    while (a) {
      let pick = null;
      for (const r of stateRuns(sw, a)) {
        if (r.width < tol - 1e-12) continue;
        if (1 + f(a & ~r.mask) === f(a) && (!pick || r.width > pick.width)) pick = r;
      }
      plan.push({ psi: aimIn(sw, a, pick), lo: sw.psiAt(pick.lo), hi: sw.psiAt(pick.hi), width: pick.width, mask: pick.mask });
      a &= ~pick.mask;
    }
    return { par, tolerance: tol, plan };
  }

  /** Solve a whole board from scratch. */
  function solve(board, minWidth) {
    const sw = sweep(board);
    const r = solveFrom(sw, (1 << sw.nComps) - 1, minWidth);
    r.sweep = sw;
    return r;
  }

  /** The shot that pops the most clusters right now (ties: widest window), for a greedy player. */
  function bestSingle(sw, alive, minWidth) {
    const mw = minWidth === undefined ? PLAYABLE : minWidth;
    let best = null;
    for (const r of stateRuns(sw, alive)) {
      if (r.width < mw - 1e-12) continue;
      const pc = popcount(r.mask);
      if (!best || pc > best.pc || (pc === best.pc && r.width > best.run.width)) best = { pc, run: r };
    }
    return best && { psi: aimIn(sw, alive, best.run), mask: best.run.mask, width: best.run.width, pc: best.pc };
  }

  /** The clusters a given aim pops in state `alive`, read from the sweep (nearest grid point). */
  function maskAt(sw, alive, psi) {
    const s = Math.round((psi + PSI_MAX) / STEP);
    return masksFor(sw, alive)[Math.max(0, Math.min(sw.n - 1, s))];
  }

  // ------------------------------------------------------------------------------ generating boards
  // colours: how many colours; per: clusters per colour; size: gems per cluster; rhoMin: no gem nearer the
  // centre; maxTol (degrees): reject boards whose best plan is easier than this (every window wider), so the
  // later boards ask for a more careful aim.
  const LEVELS = [
    { K: 4, colours: 1, per: [2, 2], size: [1, 2], rhoMin: 0.25, maxTol: 90 },
    { K: 5, colours: 2, per: [1, 2], size: [1, 2], rhoMin: 0.25, maxTol: 90 },
    { K: 6, colours: 3, per: [1, 2], size: [1, 2], rhoMin: 0.25, maxTol: 14 },
    { K: 7, colours: 3, per: [2, 2], size: [1, 2], rhoMin: 0.25, maxTol: 8 },
    { K: 8, colours: 4, per: [2, 2], size: [1, 2], rhoMin: 0.25, maxTol: 5 },
  ];
  const MIN_AIM = 6 * DEG; // and every shot of the plan fans out at least this much (a flatter shot is a near-diameter line)
  const MIN_TOL = 0.5 * DEG; // a generated board's solution must have every window at least this wide

  function placeOnChord(rand, psi, K, rhoMin) {
    const g = geometry(psi, K);
    for (let tries = 0; tries < 40; tries++) {
      const k = 1 + Math.floor(rand() * K);
      const u = 0.2 + 0.6 * rand();
      const off = (rand() * 2 - 1) * 0.3 * REACH;
      const x = g.pts[2 * k - 2] + (g.pts[2 * k] - g.pts[2 * k - 2]) * u + g.nx[k] * off;
      const y = g.pts[2 * k - 1] + (g.pts[2 * k + 1] - g.pts[2 * k - 1]) * u + g.ny[k] * off;
      const rho = Math.hypot(x, y);
      if (rho <= FIELD && rho >= (rhoMin || 0)) return [x, y];
    }
    return null;
  }

  function attempt(rand, spec) {
    const colours = [0, 1, 2, 3, 4];
    for (let i = colours.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [colours[i], colours[j]] = [colours[j], colours[i]];
    }
    const gems = [];
    const farEnough = (x, y, comp) => gems.every((g) => (g.comp === comp ? Math.hypot(g.x - x, g.y - y) >= 2.05 * GEM_R : Math.hypot(g.x - x, g.y - y) >= LINK + 0.35 * GEM_R));
    let comp = 0;
    for (let ci = 0; ci < spec.colours; ci++) {
      // one hidden shot per colour; its clusters are laid along its chords
      const psi = (rand() < 0.5 ? -1 : 1) * (10 + rand() * 48) * DEG; // a visible star, not a near-straight line
      const nClusters = spec.per[0] + Math.floor(rand() * (spec.per[1] - spec.per[0] + 1));
      for (let cl = 0; cl < nClusters; cl++, comp++) {
        let p = null;
        for (let tries = 0; tries < 40 && !p; tries++) {
          const q = placeOnChord(rand, psi, spec.K, spec.rhoMin);
          if (q && farEnough(q[0], q[1], comp)) p = q;
        }
        if (!p) return null;
        gems.push({ x: p[0], y: p[1], c: colours[ci], comp });
        const want = spec.size[0] + Math.floor(rand() * (spec.size[1] - spec.size[0] + 1));
        for (let extra = 1; extra < want; extra++) {
          for (let tries = 0; tries < 60; tries++) {
            const base = gems.filter((g) => g.comp === comp);
            const b = base[Math.floor(rand() * base.length)];
            const a = rand() * TAU;
            const d = (2.1 + 0.3 * rand()) * GEM_R;
            const x = b.x + d * Math.cos(a);
            const y = b.y + d * Math.sin(a);
            if (Math.hypot(x, y) <= FIELD && Math.hypot(x, y) >= (spec.rhoMin || 0) && farEnough(x, y, comp)) {
              gems.push({ x, y, c: colours[ci], comp });
              break;
            }
          }
        }
      }
    }
    return { K: spec.K, gems: gems.map((g) => ({ x: g.x, y: g.y, c: g.c })) };
  }

  /**
   * A board for (seed, level). Deterministic. Clusters are laid along the chords of one hidden shot per
   * colour, and the board is then SOLVED FROM SCRATCH by the sweep: it is kept only if a clearing plan
   * exists in which every aim window is at least 0.5 degrees wide and which takes at most one more shot
   * than there are colours. The hidden shots are never used again; the par is whatever the solver finds.
   */
  function generate(seed, level) {
    const lv = Math.max(0, Math.min(LEVELS.length - 1, level));
    return generateWith(seed, lv, LEVELS[lv]);
  }
  function generateWith(seed, level, spec) {
    const rand = rng((seed * 2654435761 + level * 40503 + 12345) >>> 0);
    let fallback = null;
    for (let tries = 1; tries <= 80; tries++) {
      const b = attempt(rand, spec);
      if (!b) continue;
      const sol = solve(b);
      if (sol.par <= spec.colours + 1 && sol.tolerance >= MIN_TOL - 1e-12 && sol.tolerance <= spec.maxTol * DEG && sol.plan.every((p) => Math.abs(p.psi) >= MIN_AIM)) return finish(b, seed, level, sol, tries, true);
      if (sol.par !== Infinity && (!fallback || sol.par < fallback.sol.par || (sol.par === fallback.sol.par && sol.tolerance > fallback.sol.tolerance))) fallback = { b, sol, tries };
    }
    if (!fallback) {
      // never expected: eighty attempts and not one solvable board. A single gem on a clear chord keeps the game going.
      const b = { K: spec.K, gems: [{ x: 0.3, y: 0.3, c: 0 }] };
      return finish(b, seed, level, solve(b), 80, false);
    }
    return finish(fallback.b, seed, level, fallback.sol, 80, false); // flagged: not accepted
  }
  function finish(b, seed, level, sol, tries, ok) {
    b.seed = seed;
    b.level = level;
    b.par = sol.par;
    b.tolerance = sol.tolerance;
    b.tries = tries;
    b.accepted = ok;
    return b;
  }

  // ------------------------------------------------------------------------------ scoring
  const POP_POINTS = 50;
  const STAR_BONUS = 500;
  const BOARD_STAR_POINTS = 300;
  /** Points for one shot: the i-th pop of the shot is worth 50·i (a chain), plus a closed-star bonus. */
  function shotScore(nPops, star) {
    return (POP_POINTS * nPops * (nPops + 1)) / 2 + (star && nPops > 0 ? STAR_BONUS : 0);
  }
  /** Stars for a board: 3 at par or better, 2 at one over, else 1; a hint caps it at 2. */
  function starsFor(shots, par, hintUsed) {
    const s = shots <= par ? 3 : shots <= par + 1 ? 2 : 1;
    return hintUsed ? Math.min(2, s) : s;
  }

  // ------------------------------------------------------------------------------ a shot in flight
  /**
   * The events of one shot as a schedule (times in seconds), and a cursor that releases them as time
   * advances. The cursor does no physics: it only compares the clock with the schedule, so any frame
   * rate releases the same events in the same order.
   */
  function flight(board, psi, alive) {
    const res = resolveShot(board, psi, alive);
    const g = res.geometry;
    const events = [];
    const tStop = res.stop ? res.stop.t : Infinity;
    for (let k = 1; k <= g.K; k++) {
      if (k * BEAT > tStop) break; // Pip has puffed out before this bounce
      events.push({ t: k * BEAT, type: 'bounce', k, x: g.pts[2 * k], y: g.pts[2 * k + 1], note: noteOf(-k * g.delta) });
    }
    if (res.first >= 0) events.push({ t: res.times[res.first], type: 'take', gem: res.first, colour: res.colour });
    for (const p of res.pops) events.push({ t: p.t, type: 'pop', gem: p.gem, kind: p.kind, hop: p.hop, from: p.from });
    if (res.stop) events.push({ t: tStop, type: 'stop', gem: res.stop.gem });
    const pathEnd = Math.min(g.K * BEAT, tStop);
    const lastPop = res.pops.reduce((a, p) => Math.max(a, p.t), 0);
    events.push({ t: Math.max(pathEnd, lastPop), type: 'end' });
    // stable order: by time, then bounce, take, pop, stop, end
    const rank = { bounce: 0, take: 1, pop: 2, stop: 3, end: 4 };
    events.sort((a, b) => a.t - b.t || rank[a.type] - rank[b.type] || (a.gem || 0) - (b.gem || 0));
    return {
      geometry: g,
      duration: Math.max(pathEnd, lastPop),
      pathEnd,
      stop: res.stop,
      events,
      pops: res.pops,
      first: res.first,
      colour: res.colour,
      star: res.star,
      t: 0,
      cursor: 0,
      /** advance the clock by dt and return the events now due */
      advance(dt) {
        this.t += dt;
        const due = [];
        while (this.cursor < events.length && events[this.cursor].t <= this.t + 1e-12) due.push(events[this.cursor++]);
        return due;
      },
      done() {
        return this.cursor >= events.length;
      },
    };
  }

  return {
    TAU,
    DEG,
    BETA0,
    GEM_R,
    BALL_R,
    REACH,
    LINK,
    FIELD,
    PSI_MAX,
    STEP,
    PLAYABLE,
    BEAT,
    BLOOM_DELAY,
    NOTES,
    COLOURS,
    LEVELS,
    MIN_TOL,
    MIN_AIM,
    POP_POINTS,
    STAR_BONUS,
    BOARD_STAR_POINTS,
    rng,
    geometry,
    positionAt,
    hitTimes,
    prepare,
    resolveShot,
    noteOf,
    melody,
    closedStar,
    starAims,
    sweep,
    masksFor,
    stateRuns,
    solveFrom,
    solve,
    bestSingle,
    maskAt,
    popcount,
    generate,
    generateWith,
    shotScore,
    starsFor,
    flight,
  };
});
