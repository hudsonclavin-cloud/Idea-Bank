/*
 * twicetold.js — the model behind "Twice Told". Pure: no DOM, no clock, no Math.random,
 * no transcendental functions in anything that decides an outcome. It loads as a classic
 * browser script (globalThis.TwiceTold, so index.html opens straight from disk) and as a
 * CommonJS module for the node:test suite, and gives the same numbers in both.
 *
 * THE MODEL (two-neighbour bootstrap percolation; Chalupa, Leath & Reich 1979 named it,
 * van Enter 1987, Aizenman & Lebowitz 1988 and Holroyd 2003 are the theorems the page leans on):
 *
 *   A town is L × L households on a square grid. Each one listens to its neighbours: the
 *   four it shares a wall with ("grid"), or those four plus two diagonal ones ("diag", which
 *   makes every pair of neighbours share two friends). A household that does not believe the
 *   rumour starts to believe it once at least `need` of its neighbours do. Nobody ever stops
 *   believing. That is all.
 *
 *   A town with seed s has one random number u(c) in [0,1) for every household c, and its
 *   households become first believers in increasing order of u. So one town can be watched
 *   with 1, 2, 3, … first believers, only ever adding to them, and each town has its own
 *   tipping point kStar: the smallest number of first believers at which everyone ends up
 *   believing. Two ways of saying "how many", both exact in this construction:
 *     - the SHARE k/N: the first k households in a uniformly random order are a uniformly
 *       random set of k, so P(kStar ≤ k) is exactly the chance that k first believers chosen
 *       at random convince the town. The page and the README speak in shares.
 *     - the DENSITY p: the households with u(c) < p are first believers independently with
 *       probability p, the usual statement of the model, and P(everyone believes at p) =
 *       P(pStar < p) with pStar = u of the kStar-th household. The theorems speak in densities.
 *
 * WHAT THE MODEL CAN ALSO DO, to measure what the plain grid leaves out:
 *   wrap   the town has no edge (a torus);
 *   ties   a share of the links are cut in pairs and rejoined crosswise at random, which
 *          keeps everyone's number of neighbours and makes long ties (the degree-preserving
 *          rewiring of Maslov & Sneppen 2002);
 *   easy   a share of households believe on the first telling;
 *   never  a share of households never believe, whatever they are told. They are never first
 *          believers either. With any of them "everyone" cannot happen, so:
 *   target the share of the households that CAN be convinced which must believe for the town
 *          to count as tipped (1 = all of them, the default).
 *
 * DETERMINISM. Random numbers come from xoshiro128** seeded through splitmix32, both written
 * with 32-bit integer operations only. Everything downstream is integer bookkeeping, so the
 * same seed and settings give the same town, bit for bit, in Node and in any browser.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else root.TwiceTold = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ------------------------------------------------------------------ random numbers

  /** Mix two integers into one 32-bit value (a finaliser in the style of MurmurHash3). */
  function mix32(a, b) {
    let h = (a | 0) ^ Math.imul((b | 0) + 0x9e3779b9 | 0, 0x85ebca6b);
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  /** splitmix32: used only to spread a seed over xoshiro's four state words. */
  function splitmix32(seed) {
    let a = seed | 0;
    return function () {
      a = (a + 0x9e3779b9) | 0;
      let t = a ^ (a >>> 16); t = Math.imul(t, 0x21f0aaad);
      t ^= t >>> 15; t = Math.imul(t, 0x735a2d97);
      t ^= t >>> 15;
      return t >>> 0;
    };
  }

  /** xoshiro128** (Blackman & Vigna 2018) from four given state words. Returns uint32s. */
  function xoshiro128ss(a, b, c, d) {
    a |= 0; b |= 0; c |= 0; d |= 0;
    if ((a | b | c | d) === 0) a = 1; // the all-zero state is the generator's one fixed point
    return function () {
      const r5 = Math.imul(b, 5);
      const r = Math.imul((r5 << 7) | (r5 >>> 25), 9);
      const t = b << 9;
      c ^= a; d ^= b; b ^= c; a ^= d; c ^= t;
      d = (d << 11) | (d >>> 21);
      return r >>> 0;
    };
  }

  /** An independent stream of uint32s for (seed, stream). */
  function stream(seed, streamId) {
    const sm = splitmix32(mix32(seed, streamId));
    return xoshiro128ss(sm(), sm(), sm(), sm());
  }

  /** Uniform integer in [0, n) without modulo bias (n ≤ 2^31). */
  function below(next, n) {
    const lim = 4294967296 - (4294967296 % n);
    let x = next();
    while (x >= lim) x = next();
    return x % n;
  }

  // ------------------------------------------------------------------ options

  const LIMITS = { Lmin: 2, Lmax: 1024, needMin: 1, needMax: 4, neverMax: 0.5, targetMin: 0.01 };
  const NEVER = 255; // in town.need: this household never believes
  const WIRING_DEGREE = { grid: 4, diag: 6 };

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }

  /** Fill in defaults and clamp every option into the range the model supports. */
  function normalise(o) {
    o = o || {};
    const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
    const L = clamp(Math.round(num(o.L, 32)), LIMITS.Lmin, LIMITS.Lmax);
    return {
      L,
      wiring: o.wiring === 'diag' ? 'diag' : 'grid',
      wrap: !!o.wrap && L >= 3, // a 2-wide torus would give every household the same neighbour twice
      need: clamp(Math.round(num(o.need, 2)), LIMITS.needMin, LIMITS.needMax),
      easy: clamp(num(o.easy, 0), 0, 1),
      ties: clamp(num(o.ties, 0), 0, 1),
      never: clamp(num(o.never, 0), 0, LIMITS.neverMax),
      target: clamp(num(o.target, 1), LIMITS.targetMin, 1),
      seed: (Math.round(num(o.seed, 1)) >>> 0),
    };
  }

  // ------------------------------------------------------------------ building a town

  /** Stable least-significant-digit radix sort of cell indices by their uint32 keys. */
  function sortByKey(keys, n) {
    let src = new Int32Array(n), dst = new Int32Array(n);
    for (let i = 0; i < n; i++) src[i] = i;
    const count = new Int32Array(65536);
    for (let pass = 0; pass < 2; pass++) {
      const shift = pass * 16;
      count.fill(0);
      for (let i = 0; i < n; i++) count[(keys[src[i]] >>> shift) & 65535]++;
      let sum = 0;
      for (let b = 0; b < 65536; b++) { const c = count[b]; count[b] = sum; sum += c; }
      for (let i = 0; i < n; i++) { const c = src[i]; dst[count[(keys[c] >>> shift) & 65535]++] = c; }
      const t = src; src = dst; dst = t;
    }
    return src;
  }

  function hasNeighbour(nbr, D, a, b) {
    for (let j = a * D, e = j + D; j < e; j++) if (nbr[j] === b) return true;
    return false;
  }
  function replaceNeighbour(nbr, D, a, from, to) {
    for (let j = a * D, e = j + D; j < e; j++) if (nbr[j] === from) { nbr[j] = to; return; }
    throw new Error('replaceNeighbour: link not found');
  }

  /**
   * Build one town. Returns
   *   { opts, L, N, M, D, nbr, order, u, need, links, tiesMade, mixed }
   * nbr[c*D + j] is the j-th neighbour of household c, or −1 where the town's edge is.
   * M is the number of households that can be convinced (N unless some never believe).
   * order[i], i < M, is the household that becomes a first believer i-th as the share
   * rises, and u[i] is its random number as a uint32 (so its density is u[i] / 2^32).
   * need[c] is how many believing neighbours household c needs (255: it never believes).
   */
  function buildTown(options) {
    const o = normalise(options);
    const L = o.L, N = L * L, D = WIRING_DEGREE[o.wiring];
    const nbr = new Int32Array(N * D).fill(-1);
    const dx = [1, -1, 0, 0, 1, -1], dy = [0, 0, 1, -1, 1, -1];
    for (let y = 0; y < L; y++) {
      for (let x = 0; x < L; x++) {
        const c = y * L + x;
        for (let j = 0; j < D; j++) {
          let nx = x + dx[j], ny = y + dy[j];
          if (o.wrap) { nx = (nx + L) % L; ny = (ny + L) % L; }
          else if (nx < 0 || ny < 0 || nx >= L || ny >= L) continue;
          nbr[c * D + j] = ny * L + nx;
        }
      }
    }

    // Count links (each once).
    let links = 0;
    for (let c = 0; c < N; c++) for (let j = 0; j < D; j++) if (nbr[c * D + j] > c) links++;

    // Long ties: take a share of the links, pair them off at random and rejoin each pair
    // crosswise. Every household keeps its number of neighbours.
    let tiesMade = 0;
    const nPairs = Math.floor(o.ties * links / 2);
    if (nPairs > 0) {
      const ea = new Int32Array(links), eb = new Int32Array(links);
      let m = 0;
      for (let c = 0; c < N; c++) for (let j = 0; j < D; j++) { const n = nbr[c * D + j]; if (n > c) { ea[m] = c; eb[m] = n; m++; } }
      const next = stream(o.seed, 3);
      for (let i = links - 1; i > 0; i--) { // Fisher–Yates
        const j = below(next, i + 1);
        let t = ea[i]; ea[i] = ea[j]; ea[j] = t;
        t = eb[i]; eb[i] = eb[j]; eb[j] = t;
      }
      for (let i = 0; i < nPairs; i++) {
        const a = ea[2 * i], b = eb[2 * i];
        let c = ea[2 * i + 1], d = eb[2 * i + 1];
        if (next() & 1) { const t = c; c = d; d = t; }
        // Try a–d and c–b; if that would make a loop or a doubled link, try a–c and d–b.
        for (let attempt = 0; attempt < 2; attempt++) {
          if (a !== d && c !== b && a !== c && b !== d &&
              !hasNeighbour(nbr, D, a, d) && !hasNeighbour(nbr, D, c, b)) {
            replaceNeighbour(nbr, D, a, b, d);
            replaceNeighbour(nbr, D, d, c, a);
            replaceNeighbour(nbr, D, c, d, b);
            replaceNeighbour(nbr, D, b, a, c);
            tiesMade += 2;
            break;
          }
          const t = c; c = d; d = t;
        }
      }
    }

    // Who believes on the first telling.
    const need = new Uint8Array(N).fill(o.need);
    let mixed = false;
    if (o.easy > 0 && o.need > 1) {
      const next = stream(o.seed, 2);
      const cut = o.easy * 4294967296;
      for (let c = 0; c < N; c++) if (next() < cut) { need[c] = 1; mixed = true; }
    }

    // Who never believes. (Decided after the easy believers, so it overrides them.)
    let M = N;
    if (o.never > 0) {
      const next = stream(o.seed, 4);
      const cut = o.never * 4294967296;
      for (let c = 0; c < N; c++) if (next() < cut) { need[c] = NEVER; M--; }
      if (M === 0) { need[0] = o.need; M = 1; } // keep at least one household that can be convinced
    }

    // The order in which households become first believers as the share rises
    // (those who never believe are left out of it).
    const next = stream(o.seed, 1);
    const key = new Uint32Array(N);
    for (let c = 0; c < N; c++) key[c] = next();
    const sorted = sortByKey(key, N);
    const order = new Int32Array(M), u = new Uint32Array(M);
    for (let i = 0, m = 0; i < N; i++) { const c = sorted[i]; if (need[c] !== NEVER) { order[m] = c; u[m] = key[c]; m++; } }

    return {
      opts: o, L, N, M, D, nbr, order, u, need, links, tiesMade, mixed,
      // scratch space, reused by every run on this town
      _state: new Uint8Array(N), _cnt: new Uint8Array(N), _queue: new Int32Array(N),
    };
  }

  /** How many first believers the town has at density p (households with u < p that can be convinced). */
  function countAt(town, p) {
    if (!(p > 0)) return 0;
    if (p >= 1) return town.M;
    const cut = p * 4294967296;
    let lo = 0, hi = town.M; // first index with u >= cut
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (town.u[mid] < cut) lo = mid + 1; else hi = mid; }
    return lo;
  }

  /** The density at which the k-th first believer appears (k from 1). */
  function shareOf(town, k) {
    return k <= 0 ? 0 : town.u[Math.min(k, town.M) - 1] / 4294967296;
  }

  /** How many believers it takes for this town to count as tipped: target × those who can be convinced. */
  function goalOf(town, target) {
    if (target === undefined) target = town.opts.target;
    return Math.max(1, Math.min(town.M, Math.ceil(target * town.M - 1e-9)));
  }

  // ------------------------------------------------------------------ the spread

  /**
   * Let the rumour run from a given set of first believers until nothing changes, everyone
   * updating at once each round. seeds is an array-like of household indices (repeats, and
   * households that never believe, are ignored); count is how many of them to use.
   * Returns { believers, full, tipped, rounds, state, when }: full means everyone who can be
   * convinced believes; tipped means at least the town's target share of them do (the same
   * thing unless a target below 1 was asked for). when[c] is the round household c began to
   * believe (0 for first believers, −1 for never), if wantWhen.
   * state and when are fresh arrays the caller may keep.
   */
  function spreadFrom(town, seeds, count, wantWhen) {
    const N = town.N, D = town.D, nbr = town.nbr, need = town.need;
    const state = town._state, cnt = town._cnt, queue = town._queue;
    state.fill(0); cnt.fill(0);
    const when = wantWhen ? new Int32Array(N).fill(-1) : null;
    let tail = 0;
    const k = Math.min(count === undefined ? seeds.length : count, seeds.length);
    for (let i = 0; i < k; i++) {
      const c = seeds[i];
      if (c >= 0 && c < N && !state[c] && need[c] !== NEVER) { state[c] = 1; queue[tail++] = c; if (when) when[c] = 0; }
    }
    let head = 0, rounds = 0, levelEnd = tail;
    while (head < tail) {
      if (head === levelEnd) { rounds++; levelEnd = tail; }
      const x = queue[head++];
      for (let j = x * D, e = j + D; j < e; j++) {
        const n = nbr[j];
        if (n >= 0 && !state[n] && ++cnt[n] >= need[n]) {
          state[n] = 1; queue[tail++] = n;
          if (when) when[n] = rounds + 1;
        }
      }
    }
    // `rounds` is the last round in which anyone was convinced. A household that never
    // believes has need 255, more than it has neighbours, so its count can never reach it.
    return { believers: tail, full: tail === town.M, tipped: tail >= goalOf(town), rounds, state: state.slice(), when };
  }

  /** The same, from the town's own first k first believers (its first believers at a share). */
  function spread(town, k, wantWhen) {
    return spreadFrom(town, town.order, clamp(k | 0, 0, town.M), wantWhen);
  }

  /**
   * Find this town's tipping point in one pass: add first believers one at a time, in the
   * town's order, letting the rumour settle after each. Because believing is permanent and
   * more believers never hurt, the result does not depend on doing it gradually.
   * Returns { kStar, pStar, before, curve }:
   *   kStar   the number of first believers at which the town first counts as tipped:
   *           everyone ends up believing, or, with a target below 1, that share of the
   *           households that can be convinced;
   *   pStar   the density at which that kStar-th first believer appears (u / 2^32): the town
   *           tips at any density above it;
   *   before  how many believed, in the end, with one first believer fewer;
   *   curve   if wantCurve, curve[k] = final believers with k first believers, k = 0..kStar.
   * target defaults to the town's own (its options'); it always ends, because with every
   * household that can be convinced a first believer, all of them believe.
   */
  function tipping(town, wantCurve, target) {
    const M = town.M, D = town.D, nbr = town.nbr, need = town.need, order = town.order;
    const state = town._state, cnt = town._cnt, stack = town._queue;
    state.fill(0); cnt.fill(0);
    const goal = goalOf(town, target);
    const curve = wantCurve ? new Int32Array(M + 1) : null;
    let believers = 0, before = 0, k = 0;
    while (believers < goal) {
      before = believers;
      const c = order[k++];
      if (!state[c]) {
        state[c] = 1; believers++;
        let top = 0; stack[top++] = c;
        while (top > 0) {
          const x = stack[--top];
          for (let j = x * D, e = j + D; j < e; j++) {
            const n = nbr[j];
            if (n >= 0 && !state[n] && ++cnt[n] >= need[n]) { state[n] = 1; believers++; stack[top++] = n; }
          }
        }
      }
      if (curve) curve[k] = believers;
    }
    return {
      kStar: k,
      pStar: town.u[k - 1] / 4294967296,
      before,
      curve: curve ? curve.slice(0, k + 1) : null,
    };
  }

  // ------------------------------------------------------------------ what must hold

  /**
   * Exposed sides: for every believing household, the number of its D sides that face a
   * household that does not believe, or the edge of town. On the plain grid with need ≥ 2
   * this can never go up (a new believer covers at least two sides and exposes at most two),
   * which is why fewer than L first believers can never convert an L × L town with edges.
   */
  function exposedSides(town, state) {
    const N = town.N, D = town.D, nbr = town.nbr;
    let s = 0;
    for (let c = 0; c < N; c++) {
      if (!state[c]) continue;
      for (let j = c * D, e = j + D; j < e; j++) { const n = nbr[j]; if (n < 0 || !state[n]) s++; }
    }
    return s;
  }

  /**
   * Exposed sides after every round, from a `when` array, without re-running anything.
   * Returns { series, start, end, maxRise }.
   */
  function exposedHistory(town, when) {
    const N = town.N, D = town.D, nbr = town.nbr;
    let last = 0;
    for (let c = 0; c < N; c++) if (when[c] > last) last = when[c];
    const diff = new Int32Array(last + 2);
    for (let c = 0; c < N; c++) {
      const w = when[c];
      if (w < 0) continue;
      for (let j = c * D, e = j + D; j < e; j++) {
        const n = nbr[j];
        const wn = n < 0 ? -1 : when[n];
        if (wn >= 0 && wn <= w) continue; // that neighbour already believed: never exposed
        diff[w]++;                         // exposed from round w …
        if (wn > w) diff[wn]--;            // … until the neighbour believes too
      }
    }
    const series = new Int32Array(last + 1);
    let run = 0, maxRise = -Infinity;
    for (let t = 0; t <= last; t++) {
      run += diff[t]; series[t] = run;
      if (t > 0 && series[t] - series[t - 1] > maxRise) maxRise = series[t] - series[t - 1];
    }
    if (last === 0) maxRise = 0;
    return { series, start: series[0], end: series[last], maxRise };
  }

  /** True if no household that does not believe has enough believing neighbours to start. */
  function isSettled(town, state) {
    const N = town.N, D = town.D, nbr = town.nbr, need = town.need;
    for (let c = 0; c < N; c++) {
      if (state[c]) continue;
      let b = 0;
      for (let j = c * D, e = j + D; j < e; j++) { const n = nbr[j]; if (n >= 0 && state[n]) b++; }
      if (b >= need[c]) return false;
    }
    return true;
  }

  /**
   * The blocks the believers ended in, read off the picture (grid geometry: households are
   * joined when they share a wall). Returns { count, allRectangles, largest: {w, h, cells} }.
   * On the plain grid with need 2 every block is a full rectangle; this checks rather than
   * assumes it. Wrapped towns and rewired towns are not meaningful here.
   */
  function blocks(town, state) {
    const L = town.L, N = town.N;
    const seen = new Uint8Array(N), stack = new Int32Array(N);
    let count = 0, allRectangles = true, largest = { w: 0, h: 0, cells: 0 };
    for (let s = 0; s < N; s++) {
      if (!state[s] || seen[s]) continue;
      count++;
      let top = 0, cells = 0, x0 = L, x1 = -1, y0 = L, y1 = -1;
      stack[top++] = s; seen[s] = 1;
      while (top > 0) {
        const c = stack[--top]; cells++;
        const x = c % L, y = (c - x) / L;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && state[c - 1] && !seen[c - 1]) { seen[c - 1] = 1; stack[top++] = c - 1; }
        if (x < L - 1 && state[c + 1] && !seen[c + 1]) { seen[c + 1] = 1; stack[top++] = c + 1; }
        if (y > 0 && state[c - L] && !seen[c - L]) { seen[c - L] = 1; stack[top++] = c - L; }
        if (y < L - 1 && state[c + L] && !seen[c + L]) { seen[c + L] = 1; stack[top++] = c + L; }
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      if (w * h !== cells) allRectangles = false;
      if (cells > largest.cells) largest = { w, h, cells };
    }
    return { count, allRectangles, largest };
  }

  // ------------------------------------------------------------------ exact results

  /**
   * Exact counts by brute force, for a small R × C grid with edges and the "at least `need`
   * of four neighbours" rule: counts[k] = how many of the C(RC, k) sets of k first believers
   * end with everyone believing. Written independently of spreadFrom (whole-board bit
   * operations, everyone at once), so agreement between the two is evidence and not an echo.
   * R·C ≤ 25.
   */
  function exactFillCounts(R, C, need) {
    if (C === undefined) C = R;
    if (need === undefined) need = 2;
    const n = R * C;
    if (!(n >= 1 && n <= 25)) throw new Error('exactFillCounts: grid must have 1 to 25 cells');
    const full = n === 32 ? -1 : ((1 << n) - 1);
    let notFirstCol = 0, notLastCol = 0;
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
      if (x > 0) notFirstCol |= 1 << (y * C + x);
      if (x < C - 1) notLastCol |= 1 << (y * C + x);
    }
    const counts = new Float64Array(n + 1);
    const total = 2 ** n;
    for (let m0 = 0; m0 < total; m0++) {
      let m = m0;
      for (;;) {
        const a = (m << C) & full;            // believing neighbour above/below
        const b = m >>> C;
        const c = (m << 1) & notFirstCol;     // believing neighbour left/right
        const d = (m >>> 1) & notLastCol;
        let grow;
        if (need <= 1) grow = a | b | c | d;
        else if (need === 2) grow = (a & b) | (a & c) | (a & d) | (b & c) | (b & d) | (c & d);
        else if (need === 3) grow = (a & b & c) | (a & b & d) | (a & c & d) | (b & c & d);
        else grow = a & b & c & d;
        const next = m | grow;
        if (next === m) break;
        m = next;
      }
      if (m === full) {
        let bits = m0, k = 0;
        while (bits) { bits &= bits - 1; k++; }
        counts[k]++;
      }
    }
    return counts;
  }

  /** C(n, k) as a double (exact while it fits in 53 bits, which it does for n ≤ 25 … 56). */
  function choose(n, k) {
    if (k < 0 || k > n) return 0;
    if (k > n - k) k = n - k;
    let r = 1;
    for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
    return Math.round(r);
  }

  /** P(everyone believes) at share p, from exact counts: Σ counts[k] p^k (1−p)^(n−k). */
  function fillProbability(counts, p) {
    const n = counts.length - 1;
    let s = 0;
    for (let k = 0; k <= n; k++) if (counts[k]) s += counts[k] * Math.pow(p, k) * Math.pow(1 - p, n - k);
    return s;
  }

  /** The share at which the exact P(everyone believes) equals q, by bisection. */
  function exactQuantile(counts, q) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (fillProbability(counts, mid) < q) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }

  /**
   * Large Schröder numbers 1, 2, 6, 22, 90, 394, 1806, … (index from 0), by the recurrence
   * (n+1) S(n) = 3(2n−1) S(n−1) − (n−2) S(n−2). Shapiro & Stephens (1991) proved that the
   * number of ways to put n first believers on an n × n grid, one in every row and column,
   * so that everyone ends up believing, is S(n−1).
   */
  function schroder(count) {
    const s = [1, 2];
    for (let n = 2; n < count; n++) s.push((3 * (2 * n - 1) * s[n - 1] - (n - 2) * s[n - 2]) / (n + 1));
    return s.slice(0, count);
  }

  /**
   * The tipping share on an endless tree in which everyone has d neighbours and needs k:
   * 1 − min over y in (0,1) of y / P(Bin(d−1, 1−y) < k). Balogh & Pittel (2007) proved that a
   * large random town in which everyone has d neighbours tips at the same share, in a window
   * that narrows like 1/√N. For d = 4, k = 2 it is exactly 1/9.
   */
  function treeThreshold(d, k) {
    const f = (y) => {
      let below = 0; // P(Bin(d−1, 1−y) < k)
      for (let i = 0; i < k; i++) below += choose(d - 1, i) * Math.pow(1 - y, i) * Math.pow(y, d - 1 - i);
      return y / below;
    };
    let best = Infinity, at = 0.5;
    const steps = 20000;
    for (let i = 1; i < steps; i++) { const y = i / steps, v = f(y); if (v < best) { best = v; at = y; } }
    let lo = Math.max(at - 1 / steps, 1e-9), hi = Math.min(at + 1 / steps, 1 - 1e-9);
    for (let i = 0; i < 100; i++) { // ternary search on the bracketing interval
      const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
      if (f(a) < f(b)) hi = b; else lo = a;
    }
    return 1 - Math.min(best, f((lo + hi) / 2));
  }

  /** The leading term of Holroyd's theorem for the plain grid: π² / (18 ln L). */
  function holroydLeading(L) { return Math.PI * Math.PI / (18 * Math.log(L)); }
  const LAMBDA = Math.PI * Math.PI / 18;

  // ------------------------------------------------------------------ many towns

  /** Quantile of an ascending array by linear interpolation between order statistics. */
  function quantile(sorted, q) {
    const n = sorted.length;
    if (!n) return NaN;
    const h = (n - 1) * q, i = Math.floor(h), f = h - i;
    return i + 1 < n ? sorted[i] * (1 - f) + sorted[i + 1] * f : sorted[n - 1];
  }

  /**
   * A distribution-free confidence interval for the median from order statistics: the ranks
   * come from Binomial(n, ½). Exact for n ≤ 1000 (the achieved level is returned and is at
   * least `level`); the usual normal approximation above that. Returns { lo, hi, level }.
   */
  function medianInterval(sorted, level) {
    const n = sorted.length;
    if (level === undefined) level = 0.95;
    if (n < 6) return { lo: sorted[0], hi: sorted[n - 1], level: n ? 1 - Math.pow(0.5, n - 1) : 0 };
    // The interval is [sorted[a], sorted[n−1−a]] (0-based). The a-th smallest lies above the
    // true median exactly when at most a of the n values fall below it, so the interval
    // misses with probability 2·P(Bin(n, ½) ≤ a).
    let a;
    let achieved = level;
    if (n <= 1000) {
      // pmf of Binomial(n, ½) up to a constant, built outward from the mode so it cannot underflow
      const pmf = new Float64Array(n + 1);
      const mode = Math.floor(n / 2);
      pmf[mode] = 1;
      for (let k = mode + 1; k <= n; k++) pmf[k] = pmf[k - 1] * (n - k + 1) / k;
      for (let k = mode - 1; k >= 0; k--) pmf[k] = pmf[k + 1] * (k + 1) / (n - k);
      let sum = 0; for (let k = 0; k <= n; k++) sum += pmf[k];
      let tail = pmf[0]; a = 0; // tail = P(Bin ≤ a) · sum
      while (a + 1 < mode && (tail + pmf[a + 1]) / sum <= (1 - level) / 2) { a++; tail += pmf[a]; }
      achieved = 1 - 2 * tail / sum;
    } else {
      const z = level >= 0.99 ? 2.5758293 : level >= 0.95 ? 1.959964 : 1.6448536;
      a = Math.max(0, Math.floor((n - z * Math.sqrt(n)) / 2) - 1);
    }
    return { lo: sorted[a], hi: sorted[n - 1 - a], level: achieved };
  }

  /**
   * An ensemble of towns that can be worked through a few at a time (so a page can show
   * progress and stop). Towns are numbered: town i has seed firstSeed + i. Call step(n) until
   * it returns true (done); read .done, .pStar, .kStar, .before as it goes.
   */
  function ensemble(options, nTowns, firstSeed) {
    const o = normalise(options);
    nTowns = Math.max(1, Math.round(nTowns));
    if (firstSeed === undefined) firstSeed = 1;
    const job = {
      opts: o, n: nTowns, firstSeed, done: 0,
      share: new Float64Array(nTowns), pStar: new Float64Array(nTowns),
      kStar: new Int32Array(nTowns), before: new Float64Array(nTowns),
      step(maxTowns) {
        const end = Math.min(nTowns, job.done + Math.max(1, maxTowns | 0));
        for (let i = job.done; i < end; i++) {
          const town = buildTown(Object.assign({}, o, { seed: firstSeed + i }));
          const t = tipping(town, false);
          job.kStar[i] = t.kStar; job.share[i] = t.kStar / town.N;
          job.pStar[i] = t.pStar; job.before[i] = t.before / town.M;
        }
        job.done = end;
        return job.done >= nTowns;
      },
      /**
       * Summary of the towns done so far. The headline numbers are for the tipping SHARE
       * (kStar / N, the actual share of the town's households that believed first), and
       * `.before` is the share of the households that can be convinced who believed in the
       * end with one first believer fewer. `.density` gives
       * the median of the density at which each town tips (pStar), which is what the
       * theorems are stated for; the two agree closely once towns are large.
       */
      summary() {
        const s = summarise(job.share.subarray(0, job.done), job.before.subarray(0, job.done), o.L);
        const d = summarise(job.pStar.subarray(0, job.done), null, o.L);
        s.density = { median: d.median, lo: d.lo, hi: d.hi, q10: d.q10, q90: d.q90, sorted: d.sorted };
        return s;
      },
    };
    return job;
  }

  /** Run an ensemble to the end and summarise it. */
  function runEnsemble(options, nTowns, firstSeed) {
    const job = ensemble(options, nTowns, firstSeed);
    job.step(nTowns);
    return job.summary();
  }

  /**
   * Summarise tipping shares: median with its interval, the spread, and how far a town had
   * got just before it tipped.
   */
  function summarise(pStar, before, L) {
    const n = pStar.length;
    const s = Float64Array.from(pStar).sort();
    const med = quantile(s, 0.5), ci = medianInterval(s, 0.95);
    const q10 = quantile(s, 0.1), q90 = quantile(s, 0.9);
    let mean = 0; for (let i = 0; i < n; i++) mean += s[i]; mean /= n || 1;
    let b = null;
    if (before && before.length) {
      const bs = Float64Array.from(before).sort();
      b = { median: quantile(bs, 0.5), q10: quantile(bs, 0.1), q90: quantile(bs, 0.9), max: bs[bs.length - 1] };
    }
    return {
      n, median: med, lo: ci.lo, hi: ci.hi, level: ci.level,
      q10, q25: quantile(s, 0.25), q75: quantile(s, 0.75), q90, min: s[0], max: s[n - 1], mean,
      width: q90 - q10, relWidth: med > 0 ? (q90 - q10) / med : NaN,
      lambda: L ? med * Math.log(L) : NaN,
      before: b, sorted: s,
    };
  }

  /** Share of a set of tipping shares that lie below p: the measured P(everyone believes at p). */
  function shareBelow(sorted, p) {
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (sorted[mid] < p) lo = mid + 1; else hi = mid; }
    return sorted.length ? lo / sorted.length : NaN;
  }

  // ------------------------------------------------------------------ self-check

  /**
   * A 16-hex-digit digest of several towns built and run with every option in play: who is
   * whose neighbour, the order of first believers, who believes easily, each town's tipping
   * point and its whole staircase, and the round in which every household came to believe.
   * The tests pin its value; the page recomputes it in the reader's browser and says whether
   * it matches, which is the check that Node and that browser really do agree.
   */
  function fingerprint() {
    let h1 = 0x811c9dc5 | 0, h2 = 0x1b873593 | 0;
    const fold = (v) => { h1 = Math.imul(h1 ^ (v | 0), 0x01000193); h2 = mix32(h2, v) | 0; };
    const cases = [
      { L: 16, seed: 1 },
      { L: 33, seed: 2, wrap: true },
      { L: 24, seed: 3, ties: 0.3 },
      { L: 20, seed: 4, easy: 0.1 },
      { L: 17, seed: 5, wiring: 'diag' },
      { L: 12, seed: 6, need: 3, wrap: true, ties: 1, easy: 0.05, wiring: 'diag' },
      { L: 64, seed: 7 },
      { L: 28, seed: 8, never: 0.04, target: 0.9, easy: 0.03 },
    ];
    for (const o of cases) {
      const town = buildTown(o);
      for (let i = 0; i < town.nbr.length; i++) fold(town.nbr[i]);
      for (let i = 0; i < town.M; i++) { fold(town.order[i]); fold(town.u[i]); }
      for (let i = 0; i < town.N; i++) fold(town.need[i]);
      fold(town.M);
      const t = tipping(town, true);
      fold(t.kStar); fold(t.before);
      for (let i = 0; i < t.curve.length; i++) fold(t.curve[i]);
      const r = spread(town, t.kStar >> 1, true);
      fold(r.believers); fold(r.rounds);
      for (let i = 0; i < town.N; i++) fold(r.when[i]);
    }
    const hex = (v) => ('0000000' + (v >>> 0).toString(16)).slice(-8);
    return hex(h1) + hex(h2);
  }

  return {
    LIMITS, WIRING_DEGREE, LAMBDA, fingerprint,
    mix32, splitmix32, xoshiro128ss, stream, below,
    NEVER, normalise, buildTown, countAt, shareOf, goalOf,
    spreadFrom, spread, tipping,
    exposedSides, exposedHistory, isSettled, blocks,
    exactFillCounts, choose, fillProbability, exactQuantile, schroder, treeThreshold, holroydLeading,
    quantile, medianInterval, ensemble, runEnsemble, summarise, shareBelow,
  };
});
