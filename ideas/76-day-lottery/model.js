/*
 * model.js — the spin–orbit model behind The Day Lottery. Pure and DOM-free: no clock, no
 * Math.random, no Math.sin/cos/exp/atan (those may differ in the last bit between JavaScript
 * engines, and this system amplifies last bits). Everything is built from + − × ÷, Math.sqrt,
 * Math.round/floor/abs/min/max and Math.imul in a fixed order, so the same seed and settings give
 * the same runs everywhere. Works as a classic browser script (globalThis.DayLottery, so the page
 * opens from disk) and as a CommonJS module for the node:test suite.
 *
 * THE MODEL (Goldreich & Peale 1966, Astron. J. 71, 425; Murray & Dermott 1999, ch. 5).
 * A rigid, slightly elongated planet turns about its shortest axis, which is perpendicular to a
 * fixed Kepler orbit of eccentricity e. Units: the orbit's semi-major axis is 1 and time is the
 * mean anomaly M, so one orbit is 2π and the mean motion is 1. θ is the angle of the planet's
 * long axis from the direction of periapsis, w = dθ/dM is its spin in turns per orbit, r is the
 * distance to the star and f the true anomaly.
 *
 *     dw/dM = −(3/2) α r⁻³ sin 2(θ − f)  +  tide,        α = (B − A)/C
 *
 * The first term is the star's pull on the planet's permanent elongation (A < B < C are its
 * principal moments of inertia). The tide is one of two textbook laws for the torque on the bulge
 * the star raises:
 *
 *     linear ("constant time lag", viscous):     tide = −κ r⁻⁶ (w − df/dM)
 *     constant-Q ("constant phase lag", MacDonald): tide = −κ r⁻⁶ sign(w − df/dM)
 *
 * with df/dM = √(1 − e²) / r², the star's instantaneous angular speed across the planet's sky.
 * Both laws carry the factor r⁻⁶, so both are strongest at closest approach. They differ in
 * whether the torque also grows with how fast the star crosses the sky (linear) or depends only
 * on which way it crosses (constant-Q).
 *
 * WHAT DIFFERS BETWEEN THE PLANETS OF ONE RUN OF MANY. Two seeded numbers, not one: the starting
 * angle of the long axis (uniform over the whole turn) and the starting spin, uniform within
 * ± jitter/2 of the chosen value (DEFAULTS.jitter = 0.02, so ± 0.01 turns per orbit whatever the
 * value chosen: 0.6 % of Mercury's 1.75, 4 % of the slow-spin preset's 0.25).
 * The spread in spin is there on purpose. With every planet at exactly the same spin the Mercurys
 * that are caught fill nine bands of starting angle, and the share caught depends on the exact
 * spin (README, sections Q and U); the slow-tide formula describes planets whose phase on arrival
 * at a resonance is evenly spread, which the spread in spin provides. { jitter: 0 } switches it off.
 *
 * THE INTEGRATOR. Time-symmetric splitting, N equal steps of h = 2π/N per orbit:
 *     half drift (θ += w h/2) · half tide · kick · half tide · half drift
 * with r and f taken at the middle of the step. The kick and the drifts are shears, so without
 * the tide the map preserves phase-space area exactly. Each half tide uses r frozen at the
 * midpoint: for the linear law it is the exact exponential solution, so no tide strength can make
 * a step unstable; for the constant-Q law it is a ramp of fixed size, split at the moment within
 * the half step when the spin and the star's angular speed cross.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else root.DayLottery = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PI = 3.141592653589793;
  const TWO_PI = 6.283185307179586;
  const HALF_PI = 1.5707963267948966;
  const LINEAR = 0;
  const CONSTQ = 1;

  // ------------------------------------------------- deterministic elementary functions

  // Kernels on |r| ≤ π/4 (the fdlibm polynomial coefficients; error below 1e-16 there).
  function ksin(r) {
    const z = r * r;
    return r + r * z * (-1.66666666666666324348e-01 + z * (8.33333333332248946124e-03 + z * (-1.98412698298579493134e-04
      + z * (2.75573137070700676789e-06 + z * (-2.50507602534068634195e-08 + z * 1.58969099521155010221e-10)))));
  }
  function kcos(r) {
    const z = r * r;
    return 1 - 0.5 * z + z * z * (4.16666666666666019037e-02 + z * (-1.38888888888741095749e-03 + z * (2.48015872894767294178e-05
      + z * (-2.75573143513906633035e-07 + z * (2.08757232129817482790e-09 + z * -1.13596475577881948265e-11)))));
  }
  const PIO2_HI = 1.57079632673412561417e+00; // first 33 bits of π/2, so n·PIO2_HI is exact for |n| < 2^20
  const PIO2_LO = 6.07710050650619224932e-11;
  const TWO_OVER_PI = 0.6366197723675814;

  /** sin(x) for |x| below about a million radians, from basic arithmetic only. */
  function dsin(x) {
    const n = Math.round(x * TWO_OVER_PI);
    const r = (x - n * PIO2_HI) - n * PIO2_LO;
    switch (n & 3) {
      case 0: return ksin(r);
      case 1: return kcos(r);
      case 2: return -ksin(r);
      default: return -kcos(r);
    }
  }
  function dcos(x) {
    const n = Math.round(x * TWO_OVER_PI);
    const r = (x - n * PIO2_HI) - n * PIO2_LO;
    switch (n & 3) {
      case 0: return kcos(r);
      case 1: return -ksin(r);
      case 2: return -kcos(r);
      default: return ksin(r);
    }
  }
  /** exp(x) for moderate |x| (used only for the tide's decay factor): Taylor on x/1024, squared ten times. */
  function dexp(x) {
    const t = x / 1024;
    let s = 1 + t * (1 + (t / 2) * (1 + (t / 3) * (1 + (t / 4) * (1 + (t / 5) * (1 + (t / 6) * (1 + t / 7))))));
    for (let i = 0; i < 10; i++) s *= s;
    return s;
  }
  /** atan(t), by Newton's method on sin δ − t cos δ = 0 with the kernels above. */
  function datan(t) {
    if (t !== t) return NaN;
    if (t > 1) return HALF_PI - datan(1 / t);
    if (t < -1) return -HALF_PI - datan(1 / t);
    let d = t / (1 + 0.28 * t * t);
    for (let i = 0; i < 5; i++) {
      const s = dsin(d);
      const c = dcos(d);
      d -= (s - t * c) / (c + t * s);
    }
    return d;
  }
  /** acos(c) for −1 ≤ c ≤ 1. */
  function dacos(c) {
    if (c >= 1) return 0;
    if (c <= -1) return PI;
    return 2 * datan(Math.sqrt((1 - c) / (1 + c)));
  }

  // ------------------------------------------------- seeded random numbers

  /** mulberry32: a small, well-mixed 32-bit generator. Returns a function giving numbers in [0, 1). */
  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** A well-separated 32-bit seed for run number i of an ensemble with the given seed. */
  function mixSeed(seed, i) {
    let h = (seed >>> 0) ^ Math.imul((i + 1) >>> 0, 0x9E3779B1);
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B);
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35);
    return (h ^ (h >>> 16)) >>> 0;
  }

  // ------------------------------------------------- the orbit

  /** Eccentric anomaly E with E − e sin E = M, for 0 ≤ M ≤ 2π and 0 ≤ e < 0.9. Fixed 14 Newton steps. */
  function kepler(M, e) {
    let E = M + e * dsin(M) * (1 + e * dcos(M));
    for (let i = 0; i < 14; i++) E -= (E - e * dsin(E) - M) / (1 - e * dcos(E));
    return E;
  }
  /** Distance r, true anomaly f (continuous with M on [0, 2π]) and df/dM at mean anomaly M. */
  function orbitPoint(M, e) {
    const E = kepler(M, e);
    const sE = dsin(E);
    const cE = dcos(E);
    const r = 1 - e * cE;
    const beta = e / (1 + Math.sqrt(1 - e * e));
    const f = E + 2 * datan(beta * sE / (1 - beta * cE));
    return { r: r, f: f, fdot: Math.sqrt(1 - e * e) / (r * r) };
  }

  const orbitCache = new Map();
  /** Tables of r⁻³, r⁻⁶, 2f and df/dM at the N step midpoints of one orbit, and df/dM at the N + 1 step edges. */
  function makeOrbit(e, N) {
    const key = e + '|' + N;
    let o = orbitCache.get(key);
    if (o) return o;
    const h = TWO_PI / N;
    o = { e: e, N: N, h: h, r3: new Float64Array(N), r6: new Float64Array(N), f2: new Float64Array(N), fd: new Float64Array(N), fdEdge: new Float64Array(N + 1) };
    for (let j = 0; j <= N; j++) o.fdEdge[j] = orbitPoint((j === N ? 0 : j) * h, e).fdot;
    for (let j = 0; j < N; j++) {
      const p = orbitPoint((j + 0.5) * h, e);
      const r3 = 1 / (p.r * p.r * p.r);
      o.r3[j] = r3;
      o.r6[j] = r3 * r3;
      o.f2[j] = 2 * p.f;
      o.fd[j] = p.fdot;
    }
    if (orbitCache.size > 64) orbitCache.clear();
    orbitCache.set(key, o);
    return o;
  }

  // ------------------------------------------------- theory (independent of the integrator)

  const hansenCache = new Map();
  /**
   * H(p, e) = ⟨ r⁻³ cos(2f − 2pM) ⟩ over one orbit: the strength of the p : 1 spin–orbit resonance
   * (the Hansen coefficient X^{−3,2}_{2p}). 2p must be an integer. Midpoint rule on 1440 points,
   * which is spectrally accurate for a periodic integrand.
   */
  function hansen(p, e) {
    const key = p + '|' + e;
    if (hansenCache.has(key)) return hansenCache.get(key);
    const n = 1440;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const M = (i + 0.5) * TWO_PI / n;
      const o = orbitPoint(M, e);
      s += dcos(2 * o.f - 2 * p * M) / (o.r * o.r * o.r);
    }
    let H = s / n;
    if (Math.abs(H) < 1e-11) H = 0; // rounding noise: this resonance does not exist at this eccentricity
    if (hansenCache.size > 4000) hansenCache.clear();
    hansenCache.set(key, H);
    return H;
  }
  /** Small-libration frequency (in units of the mean motion) inside the p : 1 resonance: √(3 α |H|). */
  function libFreq(p, e, alpha) {
    return Math.sqrt(3 * alpha * Math.abs(hansen(p, e)));
  }
  /** ⟨r⁻⁶⟩ over an orbit (Hut 1981's Ω(e) in Correia & Laskar's notation). */
  function tideOmega(e) {
    const e2 = e * e;
    const q = 1 - e2;
    return (1 + 3 * e2 + 0.375 * e2 * e2) / (q * q * q * q * Math.sqrt(q));
  }
  /** ⟨r⁻⁶ df/dM⟩ over an orbit (N(e)). */
  function tideN(e) {
    const e2 = e * e;
    const q = 1 - e2;
    const q3 = q * q * q;
    return (1 + 7.5 * e2 + 5.625 * e2 * e2 + 0.3125 * e2 * e2 * e2) / (q3 * q3);
  }
  // ∫₀^f (1 + e cos u)⁴ du, in closed form.
  function quarticArc(f, e) {
    const s = dsin(f);
    const s2 = dsin(2 * f);
    const s4 = dsin(4 * f);
    const e2 = e * e;
    return f + 4 * e * s + 6 * e2 * (f / 2 + s2 / 4) + 4 * e2 * e * (s - s * s * s / 3) + e2 * e2 * (0.375 * f + s2 / 4 + s4 / 32);
  }
  /**
   * The tidal torque on a planet spinning steadily at x turns per orbit, averaged over one orbit,
   * per unit κ. Negative brakes. Linear law: −(Ω x − N). Constant-Q law: −⟨r⁻⁶ sign(x − df/dM)⟩,
   * also in closed form (the star outruns the spin only inside a window around periapsis).
   */
  function meanTorque(x, e, law) {
    if (law !== CONSTQ) return -(tideOmega(e) * x - tideN(e));
    const Om = tideOmega(e);
    const q = 1 - e * e;
    const q32 = q * Math.sqrt(q);
    const hi = (1 + e) * (1 + e) / q32; // df/dM at periapsis
    const lo = (1 - e) * (1 - e) / q32; // and at apoapsis
    if (x >= hi) return -Om;
    if (x <= lo) return Om;
    const fstar = dacos((Math.sqrt(x * q32) - 1) / e);
    const inside = quarticArc(fstar, e) / (PI * q * q * q * q * Math.sqrt(q)); // share of ⟨r⁻⁶⟩ where the star is faster
    return -(Om - 2 * inside);
  }
  /** The spin at which the orbit-averaged tide vanishes ("pseudo-synchronous" rotation). */
  function equilibriumSpin(e, law) {
    if (law !== CONSTQ) return tideN(e) / tideOmega(e);
    if (e < 1e-9) return 1;
    let lo = 0;
    let hi = 6;
    for (let i = 0; i < 80; i++) {
      const mid = 0.5 * (lo + hi);
      if (meanTorque(mid, e, law) > 0) lo = mid;
      else hi = mid;
    }
    return 0.5 * (lo + hi);
  }
  /**
   * Chance that a planet drifting slowly into the p : 1 resonance is caught there (Goldreich &
   * Peale 1966, generalised to any averaged torque). On the last circuit before the separatrix
   * the tide removes energy `arrive`; on the first circuit past it the tide gives back `leave`.
   * The phase of arrival is in effect uniform, so the chance of capture is 1 − leave/arrive,
   * clipped to [0, 1]. `from` is +1 for a planet braking down onto p, −1 for one being spun up.
   * Returns { P, reach, arrive, omega }: reach is false when the tide stalls short of p.
   * For the linear law this is P = 2 / (1 + π V / 2ω), V = |p − x_eq|.
   */
  function captureProbability(p, e, alpha, law, from) {
    const om = libFreq(p, e, alpha);
    const n = 240;
    let near = 0;
    let far = 0;
    for (let i = 0; i < n; i++) {
      const c = om * dcos(-HALF_PI + (i + 0.5) * PI / n);
      near += meanTorque(p + from * c, e, law);
      far += meanTorque(p - from * c, e, law);
    }
    const arrive = -from * near * PI / n; // energy removed per circuit on the approach side, per unit κ
    const leave = -from * far * PI / n;
    if (!(arrive > 0)) return { P: 0, reach: false, arrive: arrive, omega: om };
    let P = 1 - leave / arrive;
    if (P > 1) P = 1;
    if (!(P > 0)) P = 0;
    return { P: P, reach: true, arrive: arrive, omega: om };
  }
  /**
   * What the adiabatic theory expects of an ensemble: the chance of ending in each resonance on
   * the way from x0 to the tidal equilibrium, and of ending free at the equilibrium itself.
   * Returns { xeq, from, rows: [{ key, p, prob }], eta } where eta is the largest share of a
   * resonance's depth (ω²/2) that the tide removes in one circuit. The theory assumes eta ≪ 1.
   */
  function predict(params) {
    const P = sanitize(params);
    const xeq = equilibriumSpin(P.e, P.law);
    const from = P.x0 >= xeq ? 1 : -1;
    const rows = [];
    let remain = 1;
    let eta = 0;
    let p = from > 0 ? Math.floor(2 * P.x0) / 2 : Math.ceil(2 * P.x0) / 2;
    for (let guard = 0; guard < 24 && remain > 0; guard++, p -= 0.5 * from) {
      if (from > 0 ? p < xeq - 1 : p > xeq + 1) break;
      const c = captureProbability(p, P.e, P.alpha, P.law, from);
      if (!c.reach) break;
      if (c.omega > 0) {
        const share = c.arrive * P.kappa / (0.5 * c.omega * c.omega);
        if (c.P > 0 && share > eta) eta = share;
      }
      if (c.P > 0) rows.push({ key: 'p' + p, p: p, prob: remain * c.P });
      remain *= 1 - c.P;
    }
    if (remain > 1e-12) rows.push({ key: 'free', p: null, prob: remain });
    return { xeq: xeq, from: from, rows: rows, eta: eta };
  }
  /**
   * The eccentricity below which a planet braking down from above is certain to lock 1 : 1, and
   * above which it stalls short of the resonance (adiabatic theory): where the energy the tide
   * removes on the last circuit before the 1 : 1 separatrix falls to zero.
   */
  function lockThreshold(alpha, law) {
    let lo = 0;
    let hi = 0.6;
    if (!captureProbability(1, lo, alpha, law, 1).reach) return 0;
    for (let i = 0; i < 50; i++) {
      const mid = 0.5 * (lo + hi);
      if (captureProbability(1, mid, alpha, law, 1).reach) lo = mid;
      else hi = mid;
    }
    return 0.5 * (lo + hi);
  }

  /**
   * Can a resonance hold a planet at all against this tide? A planet held at p turns steadily at
   * p on average, so the star's pull on its shape must cancel the orbit-averaged tidal torque
   * there: (3/2) α |H(p, e)| sin 2γ = κ |T(p)|. The left side is at most (3/2) α |H|. Returns
   * the ratio κ |T(p)| / ((3/2) α |H|): above 1 the orbit-averaged equation has no resting
   * point at p, so no lock is to be expected (and none was found: review.test.mjs); well below
   * 1 is what the slow-tide theory assumes. Infinity if the resonance does not exist at this
   * eccentricity.
   */
  function gripRatio(p, e, alpha, kappa, law) {
    const grip = 1.5 * alpha * Math.abs(hansen(p, e));
    const need = kappa * Math.abs(meanTorque(p, e, law === CONSTQ ? CONSTQ : LINEAR));
    if (!(grip > 0)) return need > 0 ? Infinity : 0;
    return need / grip;
  }

  // ------------------------------------------------- parameters

  const LIMITS = {
    e: [0, 0.4],
    alpha: [1e-5, 3e-3],
    kappa: [1e-6, 1e-3],
    x0: [0.25, 3.25],
  };
  // jitter is the full width of the spread in starting spin: each planet starts within ± jitter/2 of x0.
  const DEFAULTS = { e: 0.206, alpha: 1.2e-4, kappa: 1e-5, law: LINEAR, x0: 1.75, jitter: 0.02 };

  function clampNum(v, lo, hi, dflt) {
    v = Number(v);
    if (v !== v) return dflt;
    return v < lo ? lo : v > hi ? hi : v;
  }
  /**
   * Steps per orbit: 32 up to e = 0.26, 48 to 0.34, 64 beyond, and twice that for the constant-Q
   * law, whose torque switches sign inside a step. What is converged at these steps differs
   * with the settings (tested; README, "Stepping it" and ensemble sections R and X). Linear, at
   * the settings the page opens with: the SHARE of planets with each ending and, for all but about
   * one planet in three hundred, WHICH planets. Linear at the faster-spin and slow-spin presets:
   * the share only. Constant-Q: the share only. Where only the share is converged, a finer step
   * catches a different set of planets. For constant-Q the README puts this down to the sign
   * switch, which leaves a small error in the orbit-averaged torque that adds up over the approach
   * to more than the width of the band of arrival phases that is caught. That is an account, not
   * a measurement, and it cannot cover the two linear presets, which have no sign switch; why they
   * do the same is not established.
   */
  function stepsPerOrbit(e, law) {
    const n = e <= 0.26 ? 32 : e <= 0.34 ? 48 : 64;
    return law === CONSTQ ? 2 * n : n;
  }
  /** A complete, in-range parameter set. Anything missing, non-numeric or out of range is replaced or clamped. */
  function sanitize(params) {
    const p = params || {};
    const e = clampNum(p.e, LIMITS.e[0], LIMITS.e[1], DEFAULTS.e);
    const law = p.law === CONSTQ || p.law === 'constq' ? CONSTQ : LINEAR;
    const out = {
      e: e,
      alpha: clampNum(p.alpha, LIMITS.alpha[0], LIMITS.alpha[1], DEFAULTS.alpha),
      kappa: clampNum(p.kappa, LIMITS.kappa[0], LIMITS.kappa[1], DEFAULTS.kappa),
      law: law,
      x0: clampNum(p.x0, LIMITS.x0[0], LIMITS.x0[1], DEFAULTS.x0),
      jitter: clampNum(p.jitter, 0, 0.1, DEFAULTS.jitter),
      steps: stepsPerOrbit(e, law),
    };
    // Tests may ask for a finer step (never a coarser one than the rule above allows).
    const s = Math.round(Number(p.steps));
    if (s === s && s > out.steps && s <= 4096) out.steps = s;
    return out;
  }

  // ------------------------------------------------- the integrator

  /** Per-step tables for one parameter set: kick strengths and the tide's half-step factors. */
  function compile(opts) {
    const e = opts.e;
    const law = opts.law === CONSTQ ? CONSTQ : LINEAR;
    const N = opts.steps || stepsPerOrbit(e, law);
    const orb = makeOrbit(e, N);
    const hh = 0.5 * orb.h;
    const kappa = opts.kappa > 0 ? opts.kappa : 0;
    const A = new Float64Array(N); // kick strength
    const G = new Float64Array(N); // linear tide: decay factor of (w − df/dM) over half a step
    const Cq = new Float64Array(N); // constant-Q tide: change of w over half a step
    for (let j = 0; j < N; j++) {
      A[j] = 1.5 * opts.alpha * orb.h * orb.r3[j];
      G[j] = kappa > 0 ? dexp(-kappa * orb.r6[j] * hh) : 1;
      Cq[j] = kappa * orb.r6[j] * hh;
    }
    return { e: e, N: N, h: orb.h, hh: hh, alpha: opts.alpha, kappa: kappa, law: law, mode: kappa > 0 ? (law === LINEAR ? 1 : 2) : 0, A: A, G: G, Cq: Cq, f2: orb.f2, fd: orb.fd, fdEdge: orb.fdEdge };
  }

  // sin(x) for the inner loops, with no data-dependent branch (a mispredicted branch per step
  // would double the cost): reduce to |r| ≤ π/2 by the nearest multiple of π, then the Taylor
  // polynomial to r¹⁹ (truncation error below 3e-16), evaluated pairwise so it is shallow.
  const PI_HI = 3.14159265346825122833e+00; // 2 × PIO2_HI: k·PI_HI is exact for |k| < 2^19
  const PI_LO = 1.21542010130123844986e-10;
  const ONE_OVER_PI = 0.3183098861837907;
  function sinq(x) {
    const k = Math.round(x * ONE_OVER_PI);
    const r = (x - k * PI_HI) - k * PI_LO;
    const z = r * r;
    const z2 = z * z;
    const z4 = z2 * z2;
    const p = ((1 + z * -1.6666666666666666e-01) + (8.3333333333333332e-03 + z * -1.9841269841269841e-04) * z2)
      + ((2.7557319223985893e-06 + z * -2.5052108385441720e-08) + (1.6059043836821613e-10 + z * -7.6471637318198164e-13) * z2) * z4
      + (2.8114572543455206e-15 + z * -8.2206352466243295e-18) * (z4 * z4);
    return (1 - 2 * (k & 1)) * (r * p);
  }

  /**
   * Advance steps j0 … j1 − 1 of the orbit for the first n planets of th[], w[] (θ and dθ/dM).
   * The planets are independent; they are interleaved only because one planet's step has to wait
   * for its previous step, and several at once keep the processor busy (two to three times
   * faster). Each planet's arithmetic is exactly what it would be alone. One loop per tide law.
   */
  function stepRange(tab, th, w, n, j0, j1) {
    const hh = tab.hh;
    const A = tab.A;
    const f2 = tab.f2;
    const fd = tab.fd;
    if (tab.mode === 1) {
      const G = tab.G;
      for (let j = j0; j < j1; j++) {
        const fdj = fd[j];
        const g = G[j];
        const Aj = A[j];
        const f2j = f2[j];
        for (let b = 0; b < n; b++) {
          let v = w[b];
          let t = th[b] + v * hh;
          v = fdj + (v - fdj) * g;
          v -= Aj * sinq(2 * t - f2j);
          v = fdj + (v - fdj) * g;
          t += v * hh;
          th[b] = t;
          w[b] = v;
        }
      }
    } else if (tab.mode === 2) {
      // Constant-Q: the torque is κ r⁻⁶ with the sign of (spin − star's angular speed): its size
      // varies round the orbit but does not depend on how fast the star crosses the sky.
      // Within each half step the star's speed is taken as linear in time between its tabulated
      // values, and the tide is applied for the share of the half step on each side of the
      // crossing. Using only the sign at the midpoint would turn the orbit-averaged torque into
      // a staircase in the spin, N steps to the orbit, and park planets on the stairs.
      const Cq = tab.Cq;
      const fe = tab.fdEdge;
      for (let j = j0; j < j1; j++) {
        const fa = fe[j];
        const fdj = fd[j];
        const fb = fe[j + 1];
        const c = Cq[j];
        const Aj = A[j];
        const f2j = f2[j];
        for (let b = 0; b < n; b++) {
          let v = w[b];
          let t = th[b] + v * hh;
          let u0 = v - fa;
          let u1 = v - fdj;
          v -= c * (u0 > 0 ? (u1 >= 0 ? 1 : (u0 + u1) / (u0 - u1)) : (u1 <= 0 ? -1 : (u1 + u0) / (u1 - u0)));
          v -= Aj * sinq(2 * t - f2j);
          u0 = v - fdj;
          u1 = v - fb;
          v -= c * (u0 > 0 ? (u1 >= 0 ? 1 : (u0 + u1) / (u0 - u1)) : (u1 <= 0 ? -1 : (u1 + u0) / (u1 - u0)));
          t += v * hh;
          th[b] = t;
          w[b] = v;
        }
      }
    } else {
      for (let j = j0; j < j1; j++) {
        const Aj = A[j];
        const f2j = f2[j];
        for (let b = 0; b < n; b++) {
          let v = w[b];
          let t = th[b] + v * hh;
          v -= Aj * sinq(2 * t - f2j);
          t += v * hh;
          th[b] = t;
          w[b] = v;
        }
      }
    }
  }

  /**
   * A single planet you can step by any number of steps (tests, and the page's slow-motion view).
   * State: th (θ, wrapped to [−π, π) at each periapsis), w (dθ/dM), j (step within the orbit),
   * orbit (periapsis passages so far), turns (whole turns of θ removed by the wrapping). With
   * kappa omitted there is no tide. alpha and kappa are NOT clamped here, so tests can go outside
   * the page's range.
   */
  function createSpinner(opts) {
    const tab = compile(opts);
    const N = tab.N;
    const tb = new Float64Array(1);
    const wb = new Float64Array(1);
    const sp = {
      e: tab.e, N: N, h: tab.h, alpha: tab.alpha, kappa: tab.kappa, law: tab.law, tab: tab,
      th: opts.th || 0, w: opts.w === undefined ? 1 : opts.w, j: 0, orbit: 0, turns: 0,
      /** Advance n steps. Calls onPeri(sp) at each periapsis if given. */
      step: function (n, onPeri) {
        tb[0] = sp.th;
        wb[0] = sp.w;
        let left = n;
        while (left > 0) {
          const take = Math.min(left, N - sp.j);
          stepRange(tab, tb, wb, 1, sp.j, sp.j + take);
          sp.j += take;
          left -= take;
          if (sp.j === N) {
            sp.j = 0;
            const k = Math.round(tb[0] / TWO_PI);
            tb[0] -= k * TWO_PI;
            sp.turns += k;
            sp.orbit++;
            if (onPeri) {
              sp.th = tb[0];
              sp.w = wb[0];
              onPeri(sp);
              tb[0] = sp.th;
              wb[0] = sp.w;
            }
          }
        }
        sp.th = tb[0];
        sp.w = wb[0];
      },
      /** Total angle turned, in turns. Meaningful at a periapsis. */
      turnsTotal: function () {
        return sp.turns + sp.th / TWO_PI;
      },
      /** The exact inverse of n steps (tide off only): used to test time-reversibility. */
      stepBack: function (n) {
        if (tab.mode !== 0) throw new Error('stepBack: only without a tide');
        let th = sp.th;
        let w = sp.w;
        let j = sp.j;
        for (let s = 0; s < n; s++) {
          if (j === 0) { j = N; sp.orbit--; }
          j--;
          th -= w * tab.hh;
          w += tab.A[j] * dsin(2 * th - tab.f2[j]);
          th -= w * tab.hh;
        }
        sp.th = th;
        sp.w = w;
        sp.j = j;
      },
    };
    return sp;
  }

  // ------------------------------------------------- one run: brake a planet until it settles

  /**
   * The bookkeeping for one planet: started at spin x0 (± jitter/2) with its long axis at a
   * random angle, and watched once per orbit, at periapsis, until one of these happens:
   *
   *   locked    — its long axis has pointed the same way at periapsis (the resonant angle θ − pM
   *               has stayed within a span of half a turn) for eight libration periods of p, the
   *               half-integer spin it is near. Only half-integer spins hold a planet at first
   *               order: the torque sin 2(θ − f) has no other harmonics.
   *   free      — it is not held by one of those, and its spin has come to rest or is coasting
   *               to rest. The spin is averaged in windows of 0.02 tidal braking times.
   *               "settled": its average over whole circulations of the resonant angle has
   *               stopped changing: two evaluations in a row moved it less than a planet 0.002
   *               from the linear tide's balance point would move, and it matches its value of
   *               twenty evaluations earlier (a planet about to be caught, or crossing a weak
   *               resonance, dawdles first).
   *               "extrapolated": sooner than that, three successive three-point (Aitken)
   *               extrapolations of its relaxation agree to 0.001 on a limit less than 0.15
   *               away, the planet and the limit are both more than three half-widths clear of
   *               every half-integer, and nothing that could yet stop the planet lies between
   *               them (see clearOfResonances). opts.patient switches this shortcut off.
   *               A planet can also come to rest on a weaker, higher-order resonance (5:4, say).
   *               That is reported as free, settled, at that spin.
   *               "steady": a last resort, looked at only at the moment the run would otherwise
   *               give up (so it cannot change a run that ends any other way). The "settled"
   *               test compares averages over a few libration periods of the nearest
   *               half-integer, and a spin that keeps swinging about a fixed average for longer
   *               than that can fail it for as long as the run lasts. The two cases followed in
   *               the README (sections I and W) were a planet slipping slowly past a weaker
   *               resonance and one rocking about one with its rocking undamped. So at the end the run
   *               also compares the mean spin over each of the last four whole blocks of 2,048
   *               orbits (STEADY_BLOCKS, STEADY_BLOCK). If the largest and smallest differ by
   *               less than 0.0005 turns per orbit (STEADY_TOL), and the resonant angle of the
   *               nearest half-integer has not stayed within half a turn for all of those
   *               orbits (which could be a lock not yet confirmed), the planet is reported as
   *               free, steady, at the mean over the four blocks. That is a statement about its
   *               average spin over those 8,192 orbits and nothing more: it does not say
   *               whether the planet is held by a weaker resonance or slipping past one.
   *   undecided — none of this had happened after 16 tidal braking times and 12,000 orbits, nor
   *               in one extension after that. The extension is long enough for 26 more
   *               evaluations of the "settled" test (EXTENSION_EVALS), up to 40,000 orbits
   *               (EXTENSION_CAP): for a nearly round planet under a strong tide, twenty
   *               evaluations of four libration periods each outlast the first allowance, and
   *               without the extension a planet at rest on the balance point was called
   *               undecided. "Undecided" means only that these tests could not tell; it is not
   *               a finding that the spin was still changing. The page says how many there are
   *               and what their spins were over the last orbit.
   *
   * The criteria look at what the planet does. The theory above supplies time and width scales
   * (how long a libration period is, how wide a resonance is), never where a planet should end.
   */
  const EXTENSION_EVALS = 26; // the settled test needs 21 evaluations from a standing start
  const EXTENSION_CAP = 40000; // orbits
  const STEADY_BLOCK = 2048; // orbits in one block of the last-resort "steady" test
  const STEADY_BLOCKS = 4; // how many successive block means must agree
  const STEADY_TOL = 0.0005; // turns per orbit: the most the largest and smallest of them may differ
  function createMonitor(params, seed, opts) {
    const P = sanitize(params);
    const o = opts || {};
    const rng = makeRng(seed);
    const th0 = (2 * rng() - 1) * PI;
    const w0 = P.x0 + (rng() - 0.5) * P.jitter;
    const keff = P.kappa * tideOmega(P.e);
    const longWin = Math.max(16, Math.min(8192, Math.round(0.02 / (keff * TWO_PI))));
    const tol = 0.002 * keff * TWO_PI * longWin;
    const baseOrbits = Math.ceil(16 / (keff * TWO_PI)) + 12000;
    const maxOrbits = baseOrbits + EXTENSION_CAP; // no run is followed for longer than this
    let deadline = baseOrbits; // when to give up; put back once (see below)
    let extended = false;
    const traceCap = 384;
    const run = {
      params: P, seed: seed >>> 0, th0: th0, w0: w0,
      th: th0, w: w0, orbit: 0, turns: 0, // state at the latest periapsis
      done: false, outcome: null,
      maxOrbits: maxOrbits, baseOrbits: baseOrbits, longWin: longWin,
      traceT: [0], traceX: [w0], // orbit count and mean spin over each trace window
      strobe: o.strobe ? [] : null, // θ at each periapsis, wrapped to (−π/2, π/2], if asked for
    };
    let stride = 16; // orbits per trace window (doubles when the trace fills)
    let lastTraceTurns = th0 / TWO_PI;
    let lastTraceOrbit = 0;
    let prevTurns = lastTraceTurns;
    let cand = NaN; // candidate resonance
    let candOm = 0;
    let candStart = 0;
    let candConfirm = 0;
    let gmin = 0;
    let gmax = 0;
    let longTurns = lastTraceTurns;
    let x1 = NaN; // previous whole-circulation averages
    let x2 = NaN;
    const ring = new Float64Array(20); // the last 20 of them, oldest first
    let nring = 0;
    let winCount = 0; // long windows since the last evaluation
    let settleEvery = 1; // long windows per evaluation: at least four libration periods near a resonance
    let settleTurns = lastTraceTurns;
    let settleOrbit = 0;
    const hist = new Float64Array(15); // the last 15 long-window averages, oldest first
    let nhist = 0;
    let a1 = NaN; // previous extrapolated limits
    let a2 = NaN;
    let circulated = false; // has the resonant angle gone round during this long window?
    let cyc = 0; // which multiple of π the resonant angle is above
    let gPrev = 0;
    let nCross = 0; // passages of a multiple of π since the last long-window average
    let tFirst = 0;
    let gFirst = 0;
    let tLast = 0;
    let gLast = 0;
    // total turns at the latest multiples of STEADY_BLOCK orbits, oldest first. Written here and
    // read only when the run is out of time, so nothing above depends on it.
    const marks = new Float64Array(STEADY_BLOCKS + 1);
    let nmarks = 0;

    function finish(kind, p, x, how) {
      run.done = true;
      run.outcome = { kind: kind, p: p, x: x, orbits: run.orbit, key: kind === 'locked' ? 'p' + p : kind, how: how };
    }
    /**
     * May a planet at spin x be trusted to coast to `limit`? Not if a half-integer resonance lies
     * between them or within three of its half-widths (plus 0.01) of either. And not if a weaker,
     * higher-order resonance could still stop it: those sit at quarter- and sixth-integer spins,
     * so any multiple of 1/4 strictly between the two rules the shortcut out, and so does any
     * multiple of 1/12 that the planet is within 0.01 of now, or would cross within 0.03 of its
     * limit, where it is moving slowly enough for even a weak resonance to catch it.
     */
    function clearOfResonances(x, limit) {
      const lo = Math.min(x, limit);
      const hi = Math.max(x, limit);
      for (let p2 = Math.ceil(2 * lo - 1); p2 <= Math.floor(2 * hi + 1); p2++) {
        const p = p2 / 2;
        const om = libFreq(p, P.e, P.alpha);
        if (om <= 1e-9) continue;
        if (p >= lo && p <= hi) return false;
        if (Math.abs(limit - p) < 3 * om + 0.01) return false;
        if (Math.abs(x - p) < 3 * om + 0.01) return false;
      }
      if (P.e > 0) {
        if (Math.abs(x - Math.round(12 * x) / 12) < 0.01) return false; // it may be dawdling on one right now
        for (let q = Math.ceil(12 * lo); q <= Math.floor(12 * hi); q++) {
          const s = q / 12;
          if (s <= lo || s >= hi) continue;
          if (q % 3 === 0 || Math.abs(limit - s) < 0.03) return false;
        }
      }
      return true;
    }

    /** Called after every orbit with θ already wrapped and the whole turns k that the wrap removed. */
    run.afterOrbit = function (th, w, k) {
      run.th = th;
      run.w = w;
      run.turns += k;
      const n = ++run.orbit;
      const T = run.turns + th / TWO_PI;
      const xk = T - prevTurns; // turns in the orbit just finished
      prevTurns = T;
      if (n % STEADY_BLOCK === 0) {
        if (nmarks === STEADY_BLOCKS + 1) marks.copyWithin(0, 1);
        else nmarks++;
        marks[nmarks - 1] = T;
      }
      if (run.strobe) {
        let a = th;
        if (a > HALF_PI) a -= PI;
        else if (a <= -HALF_PI) a += PI;
        run.strobe.push(a);
      }
      if (n - lastTraceOrbit >= stride) {
        run.traceT.push(n);
        run.traceX.push((T - lastTraceTurns) / (n - lastTraceOrbit));
        lastTraceTurns = T;
        lastTraceOrbit = n;
        if (run.traceT.length >= traceCap) {
          const nt = [run.traceT[0]];
          const nx = [run.traceX[0]];
          for (let i = 2; i < run.traceT.length; i += 2) {
            nt.push(run.traceT[i]);
            nx.push(0.5 * (run.traceX[i] + run.traceX[i - 1]));
          }
          run.traceT = nt;
          run.traceX = nx;
          stride *= 2;
        }
      }
      // candidate resonance: the half-integer near this orbit's spin. It is changed only when the
      // spin is more than 0.3 from it, so a planet resting at a quarter-integer keeps one candidate.
      let p = cand;
      if (!(Math.abs(xk - cand) <= 0.3)) p = Math.round(2 * xk) / 2;
      const g = TWO_PI * (T - p * n); // the resonant angle θ − pM at this periapsis
      if (p !== cand) {
        cand = p;
        candOm = libFreq(p, P.e, P.alpha);
        candConfirm = candOm > 1e-9 ? Math.max(64, Math.ceil(8 / candOm)) : Infinity;
        candStart = n;
        gmin = g;
        gmax = g;
        circulated = true;
        cyc = Math.floor(g / PI);
        nCross = 0;
        settleEvery = candOm > 1e-9 ? Math.max(1, Math.ceil(4 / (candOm * longWin))) : 1;
        winCount = 0;
        settleTurns = T;
        settleOrbit = n;
        x1 = NaN;
        x2 = NaN;
        nring = 0;
      } else {
        if (g < gmin) gmin = g;
        if (g > gmax) gmax = g;
        if (gmax - gmin > PI) {
          candStart = n;
          gmin = g;
          gmax = g;
          circulated = true;
        } else if (n - candStart >= candConfirm) {
          finish('locked', p, p, 'held');
          return;
        }
        // Each time the resonant angle passes a multiple of π the planet is at the same point of
        // its circulation. Averaging the spin between two such moments, rather than over a fixed
        // window, keeps the slow, lumpy circulation just outside a resonance out of the average.
        const c = Math.floor(g / PI);
        if (c !== cyc) {
          const bnd = (c > cyc ? c : cyc) * PI;
          const tc = n - 1 + (bnd - gPrev) / (g - gPrev);
          if (nCross === 0) {
            tFirst = tc;
            gFirst = bnd;
          }
          tLast = tc;
          gLast = bnd;
          nCross++;
          cyc = c;
        }
      }
      gPrev = g;
      if (n % longWin === 0) {
        // (a) the shortcut: three successive block averages (5 windows each) of a spin relaxing
        // exponentially are in geometric progression, so their limit is b0 − d0²/(d0 − d1).
        const xb = (T - longTurns) / longWin; // plain average over the window
        longTurns = T;
        if (nhist === 15) hist.copyWithin(0, 1);
        else nhist++;
        hist[nhist - 1] = xb;
        let a0 = NaN;
        if (nhist === 15 && !o.patient) {
          const b2 = (hist[0] + hist[1] + hist[2] + hist[3] + hist[4]) / 5;
          const b1 = (hist[5] + hist[6] + hist[7] + hist[8] + hist[9]) / 5;
          const b0 = (hist[10] + hist[11] + hist[12] + hist[13] + hist[14]) / 5;
          const d0 = b0 - b1;
          const dd = d0 - (b1 - b2);
          if (dd !== 0) a0 = b0 - d0 * d0 / dd;
          if (Math.abs(a0 - a1) < 0.001 && Math.abs(a0 - a2) < 0.001 && Math.abs(a0 - xb) < 0.15 && clearOfResonances(xb, a0)) {
            finish('free', null, (a0 + a1 + a2) / 3, 'extrapolated');
            return;
          }
        }
        a2 = a1;
        a1 = a0;
        // (b) has the spin, averaged over whole circulations, stopped changing?
        if (++winCount >= settleEvery) {
          winCount = 0;
          let xs = NaN;
          if (candOm <= 1e-9) xs = (T - settleTurns) / (n - settleOrbit); // nothing here can hold it
          else if (nCross >= 2 && tLast > tFirst) {
            xs = cand + (gLast - gFirst) / (TWO_PI * (tLast - tFirst));
            tFirst = tLast;
            gFirst = gLast;
            nCross = 1;
          }
          settleTurns = T;
          settleOrbit = n;
          const held = candOm > 1e-9 && !circulated; // bounded all this time: a capture may be pending
          if (!held && xs === xs) {
            const tolm = tol * settleEvery;
            // steady now, and no different from twenty evaluations ago: a planet about to be
            // caught, or one crossing a weak resonance, can dawdle for a few windows first
            const steady = Math.abs(xs - x1) < tolm && Math.abs(xs - x2) < 2 * tolm && nring === 20 && Math.abs(xs - ring[0]) < 2 * tolm;
            if (steady) {
              finish('free', null, xs, 'settled');
              return;
            }
            x2 = x1;
            x1 = xs;
            if (nring === 20) ring.copyWithin(0, 1);
            else nring++;
            ring[nring - 1] = xs;
          } else {
            x2 = NaN;
            x1 = NaN;
            nring = 0;
          }
          circulated = false;
        }
      }
      if (n >= deadline) {
        // Out of time. Once, give the "settled" test the time it needs at this planet's present
        // candidate resonance; nothing else about the run changes, so every run that ended
        // before its first allowance ran out ends exactly as it did without the extension.
        if (!extended) {
          extended = true;
          deadline = n + Math.min(EXTENSION_CAP, EXTENSION_EVALS * settleEvery * longWin);
        } else {
          // The last resort (see "steady" above): has the mean spin over each of the last four
          // blocks of 2,048 orbits been the same, without the nearest half-integer's resonant
          // angle staying bounded through all of them?
          const full = nmarks === STEADY_BLOCKS + 1; // every run is long enough for this; checked all the same
          let lo = Infinity;
          let hi = -Infinity;
          for (let i = 1; full && i <= STEADY_BLOCKS; i++) {
            const m = (marks[i] - marks[i - 1]) / STEADY_BLOCK;
            if (m < lo) lo = m;
            if (m > hi) hi = m;
          }
          const span = STEADY_BLOCKS * STEADY_BLOCK + (n % STEADY_BLOCK); // orbits since the oldest mark
          const maybeHeld = candOm > 1e-9 && n - candStart >= span;
          if (full && hi - lo < STEADY_TOL && !maybeHeld) finish('free', null, (marks[STEADY_BLOCKS] - marks[0]) / (STEADY_BLOCKS * STEADY_BLOCK), 'steady');
          else finish('undecided', null, xk, 'timeout');
        }
      }
    };
    /** Mean spin over the latest trace window. */
    run.spinNow = function () {
      return run.traceX[run.traceX.length - 1];
    };
    return run;
  }

  /** The starting angle and spin that run `seed` gets, without building the run. */
  function initialState(params, seed) {
    const P = sanitize(params);
    const rng = makeRng(seed);
    const th0 = (2 * rng() - 1) * PI;
    return { th0: th0, w0: P.x0 + (rng() - 0.5) * P.jitter };
  }
  /** 10^v from the deterministic exponential, so a slider position maps to the same number everywhere. */
  function pow10(v) {
    return dexp(v * 2.302585092994046);
  }

  /** One planet with its own stepping: advance(maxSteps) works through whole orbits. */
  function createRun(params, seed, opts) {
    const run = createMonitor(params, seed, opts);
    const tab = compile(run.params);
    const tb = new Float64Array([run.th0]);
    const wb = new Float64Array([run.w0]);
    run.tab = tab;
    run.steps = 0;
    run.advance = function (maxSteps) {
      let used = 0;
      const N = tab.N;
      while (!run.done && used < maxSteps) {
        stepRange(tab, tb, wb, 1, 0, N);
        const k = Math.round(tb[0] / TWO_PI);
        tb[0] -= k * TWO_PI;
        run.afterOrbit(tb[0], wb[0], k);
        used += N;
      }
      run.steps += used;
      return used;
    };
    return run;
  }

  // ------------------------------------------------- many runs

  /** Wilson 95 % score interval for k successes in n trials. Returns [lo, hi]. */
  function wilson(k, n) {
    if (!(n > 0)) return [0, 1];
    const z = 1.959963984540054;
    const ph = k / n;
    const z2 = z * z;
    const den = 1 + z2 / n;
    const mid = (ph + z2 / (2 * n)) / den;
    const half = z * Math.sqrt(ph * (1 - ph) / n + z2 / (4 * n * n)) / den;
    return [Math.max(0, mid - half), Math.min(1, mid + half)];
  }

  const BATCH = 8;
  /**
   * An ensemble: `runs` planets with the same settings and seeds mixSeed(seed, 0 … runs − 1),
   * stepped eight at a time. advance(maxSteps) does a bounded amount of work and returns true
   * when every run has finished, so a page can call it once per frame and stay responsive.
   * outcomes[i] belongs to run i whatever order the runs finish in.
   */
  function createEnsemble(params, runs, seed, opts) {
    const P = sanitize(params);
    const o = opts || {};
    const total = Math.max(1, Math.min(100000, Math.round(Number(runs)) || 1));
    const tab = compile(P);
    const N = tab.N;
    const th = new Float64Array(BATCH);
    const w = new Float64Array(BATCH);
    const slot = [];
    let next = 0;
    const ens = {
      params: P, runs: total, seed: seed >>> 0,
      finished: 0, outcomes: new Array(total).fill(null), traces: new Array(total).fill(null), tally: {}, steps: 0,
      keepTraces: o.keepTraces !== false,
      active: slot, // the runs in flight (read-only for the page)
      newlyFinished: [], // indices finished since the page last emptied this list
    };
    function load(b) {
      const run = createMonitor(P, mixSeed(ens.seed, next), o);
      run.index = next++;
      slot[b] = run;
      th[b] = run.th0;
      w[b] = run.w0;
    }
    ens.advance = function (maxSteps) {
      let used = 0;
      while (used < maxSteps && ens.finished < total) {
        while (slot.length < BATCH && next < total) load(slot.length);
        const n = slot.length;
        stepRange(tab, th, w, n, 0, N);
        used += n * N;
        for (let b = n - 1; b >= 0; b--) {
          const run = slot[b];
          const k = Math.round(th[b] / TWO_PI);
          th[b] -= k * TWO_PI;
          run.afterOrbit(th[b], w[b], k);
          if (!run.done) continue;
          const out = run.outcome;
          const i = run.index;
          ens.outcomes[i] = { kind: out.kind, p: out.p, x: out.x, orbits: out.orbits, key: out.key, how: out.how, th0: run.th0, w0: run.w0 };
          if (ens.keepTraces) ens.traces[i] = { t: run.traceT, x: run.traceX, key: out.key, end: out.x, orbits: out.orbits, how: out.how };
          ens.tally[out.key] = (ens.tally[out.key] || 0) + 1;
          ens.finished++;
          ens.newlyFinished.push(i);
          if (next < total) load(b);
          else {
            const last = slot.length - 1;
            if (b !== last) {
              slot[b] = slot[last];
              th[b] = th[last];
              w[b] = w[last];
            }
            slot.pop();
          }
        }
      }
      ens.steps += used;
      return ens.finished >= total;
    };
    /** Rows { key, kind, p, count, share, lo, hi } from the fastest spin down; free and undecided last. */
    ens.table = function () {
      return tallyTable(ens.tally, ens.finished);
    };
    /** A 32-bit fingerprint of every finished outcome, in run order. */
    ens.digest = function () {
      return digestOutcomes(ens.outcomes);
    };
    return ens;
  }

  function tallyTable(tally, n) {
    const rows = [];
    for (const key of Object.keys(tally)) {
      const k = tally[key];
      const ci = wilson(k, n);
      const locked = key.charAt(0) === 'p';
      rows.push({ key: key, kind: locked ? 'locked' : key, p: locked ? Number(key.slice(1)) : null, count: k, share: k / n, lo: ci[0], hi: ci[1] });
    }
    const rank = function (r) { return r.kind === 'locked' ? -r.p : r.kind === 'free' ? 100 : 200; };
    rows.sort(function (a, b) { return rank(a) - rank(b); });
    return rows;
  }

  const f64 = new Float64Array(1);
  const u32 = new Uint32Array(f64.buffer);
  /** FNV-1a over each outcome's kind, resonance, length in orbits, and the bits of its final spin. */
  function digestOutcomes(outcomes) {
    let h = 0x811C9DC5;
    function eat(v) {
      h ^= v >>> 0;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    for (let i = 0; i < outcomes.length; i++) {
      const o = outcomes[i];
      if (!o) continue;
      eat(o.kind === 'locked' ? 1 : o.kind === 'free' ? 2 : 3);
      eat(o.p === null ? 0 : Math.round(o.p * 2));
      eat(o.orbits);
      f64[0] = o.x;
      eat(u32[0]);
      eat(u32[1]);
    }
    return h >>> 0;
  }

  /**
   * How bunched are the endings along the strip of runs sorted by starting angle? Takes the
   * finished outcomes (each with th0 and key), folds the starting angle to [0, π) — the planet
   * looks the same turned half round — and counts the unbroken groups of neighbours that ended
   * held by a resonance (the strip is a ring: 180° is next to 0°).
   * Returns { n, caught, groups, shuffled }: shuffled is the number of groups to expect if the
   * same endings were dealt out along the strip at random, caught × (n − caught) / (n − 1).
   */
  function stripGroups(outcomes) {
    const list = [];
    for (let i = 0; i < outcomes.length; i++) {
      const o = outcomes[i];
      if (!o) continue;
      let a = o.th0;
      if (a < 0) a += PI;
      list.push({ a: a, i: i, held: o.kind === 'locked' });
    }
    list.sort(function (x, y) { return x.a - y.a || x.i - y.i; });
    const n = list.length;
    let caught = 0;
    let groups = 0;
    for (let k = 0; k < n; k++) {
      if (!list[k].held) continue;
      caught++;
      if (!list[(k + n - 1) % n].held) groups++;
    }
    if (caught === n && n > 0) groups = 1;
    return { n: n, caught: caught, groups: groups, shuffled: n > 1 ? caught * (n - caught) / (n - 1) : 0 };
  }

  /** Run a whole ensemble to the end (for scripts and tests). */
  function runEnsemble(params, runs, seed, opts) {
    const ens = createEnsemble(params, runs, seed, Object.assign({ keepTraces: false }, opts || {}));
    while (!ens.advance(1e7)) { /* keep going */ }
    return ens;
  }

  /** A human name for a spin state. */
  function resonanceName(p) {
    const twice = Math.round(p * 2);
    return twice % 2 === 0 ? (twice / 2) + ':1' : twice + ':2';
  }

  return {
    LINEAR: LINEAR, CONSTQ: CONSTQ, LIMITS: LIMITS, DEFAULTS: DEFAULTS, PI: PI, TWO_PI: TWO_PI,
    STEADY: { block: STEADY_BLOCK, blocks: STEADY_BLOCKS, tol: STEADY_TOL },
    dsin: dsin, dcos: dcos, dexp: dexp, datan: datan, dacos: dacos,
    makeRng: makeRng, mixSeed: mixSeed,
    kepler: kepler, orbitPoint: orbitPoint, makeOrbit: makeOrbit,
    hansen: hansen, libFreq: libFreq, tideOmega: tideOmega, tideN: tideN,
    meanTorque: meanTorque, equilibriumSpin: equilibriumSpin,
    captureProbability: captureProbability, predict: predict, lockThreshold: lockThreshold, gripRatio: gripRatio,
    stepsPerOrbit: stepsPerOrbit, sanitize: sanitize,
    compile: compile, stepRange: stepRange, createSpinner: createSpinner, createMonitor: createMonitor, createRun: createRun, initialState: initialState, pow10: pow10,
    wilson: wilson, tallyTable: tallyTable, createEnsemble: createEnsemble, runEnsemble: runEnsemble, digestOutcomes: digestOutcomes, stripGroups: stripGroups,
    resonanceName: resonanceName,
  };
});
