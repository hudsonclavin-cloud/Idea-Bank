// averaged.mjs — a check that shares nothing with model.js. Used by review.test.mjs and by
// section V of ensemble.mjs.

/**
 * The share caught at 3:2 at a FINITE tide strength, with no ensemble and none of model.js's
 * integrator, theory or elementary functions: the orbit-averaged equation
 *     g'' = −(3/2) α H sin 2g + κ T(p + g'),      g = θ − pM,
 * with H and the averaged torque T computed here by quadrature. Planets start on the line g = 0
 * (opts.sections averages over several such lines) with g' spread evenly over one step of the
 * return map, that is, one circulation's worth of braking below the starting spin w0. The caught
 * ones then form a single interval, whose edges are found by bisection. (Starting them all at
 * one g' with g spread evenly would be the wrong ensemble: a trajectory crosses that line more
 * than once, and the caught set is several bands whose total is not the capture chance. That is
 * the averaged equation's version of what section Q shows for the full model.)
 * Returns { share, edges, limit }: edges is 2 when the caught set is one interval; limit is the
 * slow-tide value from the energy argument, computed here round the separatrix.
 * Accuracy: the defaults are good to about 0.001 of a percentage point at κ ≥ 5e-6 and drift to
 * 0.01 at κ = 6.25e-7; { dt: 0.2, sections: 2 } is good to about 0.001 there too (compared with a
 * separate C version at dt 0.2 and four lines).
 */
export function averagedShare(e, alpha, law, kappa, w0, opts) {
  const o = opts || {};
  const DT = o.dt || 0.4; // step of the Runge–Kutta integration, in radians of mean anomaly
  const WAIT = o.wait || 40; // libration periods to wait before calling a planet held
  const SECTIONS = o.sections || 1; // starting lines g = 0, π/S, 2π/S …, averaged
  const p = 1.5;
  const q = 1 - e * e;
  let sH = 0;
  let sO = 0;
  let sN = 0;
  const nq = 2000;
  for (let i = 0; i < nq; i++) {
    const Mn = (i + 0.5) * 2 * Math.PI / nq;
    let E = Mn;
    for (let it = 0; it < 40; it++) E -= (E - e * Math.sin(E) - Mn) / (1 - e * Math.cos(E));
    const r = 1 - e * Math.cos(E);
    const f = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
    sH += Math.cos(2 * f - 2 * p * Mn) / r ** 3;
    sO += 1 / r ** 6;
    sN += Math.sqrt(q) / r ** 8;
  }
  const H = sH / nq;
  const Om = sO / nq;
  const Nn = sN / nq;
  const om = Math.sqrt(3 * alpha * H);
  const q32 = q * Math.sqrt(q);
  const hi = (1 + e) ** 2 / q32;
  const lo = (1 - e) ** 2 / q32;
  const arc = (f) => { // ∫₀^f (1 + e cos u)⁴ du
    const s = Math.sin(f);
    return f + 4 * e * s + 6 * e * e * (f / 2 + Math.sin(2 * f) / 4) + 4 * e ** 3 * (s - s ** 3 / 3) + e ** 4 * (3 * f / 8 + Math.sin(2 * f) / 4 + Math.sin(4 * f) / 32);
  };
  const T = law === 0
    ? (x) => -(Om * x - Nn)
    : (x) => (x >= hi ? -Om : x <= lo ? Om : -(Om - 2 * arc(Math.acos((Math.sqrt(x * q32) - 1) / e)) / (Math.PI * q ** 4.5)));
  const c1 = 1.5 * alpha * H;
  const acc = (g, v) => -c1 * Math.sin(2 * g) + kappa * T(p + v);
  const st = { g: 0, v: 0 };
  const rk4 = (dt) => {
    const g = st.g;
    const v = st.v;
    const a1 = acc(g, v);
    const v2 = v + 0.5 * dt * a1;
    const a2 = acc(g + 0.5 * dt * v, v2);
    const v3 = v + 0.5 * dt * a2;
    const a3 = acc(g + 0.5 * dt * v2, v3);
    const v4 = v + dt * a3;
    const a4 = acc(g + dt * v3, v4);
    st.g = g + dt * (v + 2 * v2 + 2 * v3 + v4) / 6;
    st.v = v + dt * (a1 + 2 * a2 + 2 * a3 + a4) / 6;
  };
  // held: WAIT libration periods after its first turning point it has not gone round backwards three times
  let g0 = 0;
  const caught = (v0) => {
    st.g = g0; st.v = v0;
    const period = 2 * Math.PI / om;
    let t = 0;
    let tTurn = -1;
    let gTurn = 0;
    for (;;) {
      rk4(DT);
      t += DT;
      if (tTurn < 0) {
        if (st.v <= 0) { tTurn = t; gTurn = st.g; }
      } else {
        if (st.g < gTurn - 3 * Math.PI) return false;
        if (t > tTurn + WAIT * period) return true;
      }
    }
  };
  let sum = 0;
  let edges = 0;
  for (let sct = 0; sct < SECTIONS; sct++) {
    g0 = Math.PI * sct / SECTIONS;
    // one circulation from (g0, w0 − p): the return map's step
    st.g = g0; st.v = w0 - p;
    let gPrev = st.g;
    let vPrev = st.v;
    while (st.g < g0 + Math.PI) { gPrev = st.g; vPrev = st.v; rk4(0.01); }
    const vTop = w0 - p;
    const D = vTop - (vPrev + (st.v - vPrev) * (g0 + Math.PI - gPrev) / (st.g - gPrev));
    const at = (u) => caught(vTop - D * (u - Math.floor(u)));
    const K = 20;
    const c = [];
    for (let i = 0; i < K; i++) c.push(at((i + 0.5) / K));
    let total = 0;
    let found = 0;
    for (let i = 0; i < K; i++) {
      const j = (i + 1) % K;
      if (c[i] === c[j]) continue;
      let a = (i + 0.5) / K;
      let b = a + 1 / K;
      for (let it = 0; it < 22; it++) {
        const mid = 0.5 * (a + b);
        if (at(mid) === c[i]) a = mid; else b = mid;
      }
      total += c[i] ? 0.5 * (a + b) : -0.5 * (a + b);
      found++;
    }
    if (total < 0) total += 1;
    sum += total;
    edges = Math.max(edges, found);
  }
  const total = sum / SECTIONS;
  // the slow-tide limit by the energy argument, round the separatrix
  let near = 0;
  let far = 0;
  for (let i = 0; i < 4000; i++) {
    const cc = om * Math.cos(-Math.PI / 2 + (i + 0.5) * Math.PI / 4000);
    near += T(p + cc); far += T(p - cc);
  }
  return { share: total, edges, limit: 1 - far / near };
}

