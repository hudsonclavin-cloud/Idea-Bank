/* The Slit Boom: the pure module. No DOM, no clock, no randomness.
   1. torsion theory of a circular tube with and without a slit (Saint-Venant + Vlasov warping),
   2. a mesher for solids of revolution-with-gaps (a structured cylindrical grid -> closed triangle mesh),
   3. the kit (closed tube + flange, slit tube + flange, cap) and a binary STL writer,
   4. numerical checks that read the MESH, not the parameters: volume, a slice of the triangles
      rasterised and run through a Prandtl stress-function solve, and a printability audit. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Boom = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const PI = Math.PI;
  const hyp = (x, y) => Math.sqrt(x * x + y * y);

  /* ------------------------------------------------------------------ parameters */
  const LIMITS = {
    R: [8, 16],       // mean radius of the wall, mm
    t: [0.85, 1.6],   // wall thickness, mm
    L: [40, 160],     // free length above the flange, mm
    g: [1.2, 30],     // slit gap measured across the INNER surface, mm
    E: [1500, 4500],  // Young's modulus, MPa
  };
  const DEFAULTS = { R: 10, t: 1, L: 150, g: 2, E: 3000, nu: 0.36 };
  // where the page warns that its beam-theory rows are upper estimates (see stiffness())
  const SHORT = { LoverR: 12, LoverLam: 1 };
  const FIXED = { plate: 4, margin: 8, layer: 0.4, clearance: 0.2, capPlate: 3, capDepth: 6, capRim: 2, segDeg: 5, gap: 8 };

  function clampParams(p) {
    const q = Object.assign({}, DEFAULTS, p);
    for (const k of Object.keys(LIMITS)) q[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], q[k]));
    // the slit cannot be wider than the inner diameter allows (a half tube at most)
    q.g = Math.min(q.g, 2 * (q.R - q.t / 2) * 0.999999);
    return q;
  }
  const slitAngle = (p) => 2 * Math.asin(Math.min(1, p.g / (2 * (p.R - p.t / 2))));

  /* ------------------------------------------------------------------ torsion theory
     A thin circular arc of mean radius R, wall t, subtending alpha = 2pi - beta (beta = slit).
     J_closed: exact annulus. J_open: Saint-Venant, (1/3) alpha R t^3. Shear-centre offset e from
     the centre toward the middle of the arc, warping constant Cw about the shear centre:
       a = alpha/2, S = sin a - a cos a, D = a - sin a cos a,
       e = 2 R S / D,   Cw = t R^5 ( (2/3) a^3 - 4 S^2 / D ). */
  function section(p) {
    p = clampParams(p);
    const R = p.R, t = p.t;
    const beta = slitAngle(p), alpha = 2 * PI - beta, a = alpha / 2;
    const S = Math.sin(a) - a * Math.cos(a), D = a - Math.sin(a) * Math.cos(a);
    const ro = R + t / 2, ri = R - t / 2;
    const G = p.E / (2 * (1 + p.nu));
    const Jc = (PI / 2) * (ro ** 4 - ri ** 4);
    const Jo = (alpha * R * t ** 3) / 3;
    const Cw = t * R ** 5 * ((2 / 3) * a ** 3 - (4 * S * S) / D);
    const lam = Math.sqrt((p.E * Cw) / (G * Jo));
    return { R, t, beta, alpha, e: (2 * R * S) / D, Jc, Jo, Cw, lam, G, E: p.E, nu: p.nu, L: p.L };
  }

  // torsional stiffness T/phi in N.mm per radian; E in MPa = N/mm^2, lengths in mm.
  function stiffness(p) {
    const s = section(p), L = s.L;
    const closed = (s.G * s.Jc) / L;
    const free = (s.G * s.Jo) / L;                                  // both ends free to warp
    const cantRaw = (s.G * s.Jo) / (L - s.lam * Math.tanh(L / s.lam));      // root clamped, tip bare
    const cappedRaw = (s.G * s.Jo) / (L - 2 * s.lam * Math.tanh(L / (2 * s.lam))); // both ends held flat
    // bare top turned about the tube's OWN axis (a hand does this), not about the shear centre: the
    // shear centre then has to move sideways by e*phi, which the root resists as a cantilever in bending
    // (tip displacement prescribed, tip slope free): k = k_torsion + 3 E I e^2 / L^3, I = R^3 t (a - sin a cos a)
    const a = s.alpha / 2, Ix = s.R ** 3 * s.t * (a - Math.sin(a) * Math.cos(a));
    const axisRaw = cantRaw + (3 * s.E * Ix * s.e * s.e) / L ** 3;
    // Vlasov theory keeps the section's shape. A shell finite-element check (shellcheck.json, shellcheck.py,
    // 52 settings) put the shell's capped, bare-top and hand-grip stiffness below the beam value in 155 of
    // 156 comparisons (the largest ratio found was 1.001) and as low as 0.13 of it; shortTube marks the
    // region where it was lowest, a tube short for its radius with a narrow slit. The two thresholds are
    // read off those 52 runs, not derived.
    const shortTube = L / s.R < SHORT.LoverR && L / s.lam < SHORT.LoverLam;
    // a cut cannot add stiffness: beam theory that exceeds the closed tube is out of its range
    return {
      shortTube, LoverR: L / s.R, LoverLam: L / s.lam,
      closed, free, axis: Math.min(axisRaw, closed), axisRaw, axisOver: axisRaw > closed,
      cant: Math.min(cantRaw, closed), cantRaw, cantOver: cantRaw > closed,
      capped: Math.min(cappedRaw, closed), cappedRaw, cappedOver: cappedRaw > closed,
      section: s,
    };
  }

  // twist angle (rad) at height z for torque T (N.mm); kind: 'closed' | 'free' | 'cant' | 'capped'
  function twistAt(p, kind, T, z) {
    const s = section(p), L = s.L, lam = s.lam;
    if (kind === 'closed') return (T * z) / (s.G * s.Jc);
    const k = T / (s.G * s.Jo);
    if (kind === 'free') return k * z;
    if (kind === 'cant') return k * (z + (lam * (Math.sinh((L - z) / lam) - Math.sinh(L / lam))) / Math.cosh(L / lam));
    if (kind === 'capped') {
      // phi'(z) = k (1 - cosh((z - L/2)/lam)/cosh(L/(2 lam))) integrated from 0
      return k * (z - (lam * (Math.sinh((z - L / 2) / lam) + Math.sinh(L / (2 * lam)))) / Math.cosh(L / (2 * lam)));
    }
    throw new Error('unknown kind ' + kind);
  }

  // Hermite finite-element solution of  E Cw phi'''' - G J phi'' = 0 : an independent check on the
  // closed forms above. mode 'cant': clamp the root (phi = phi' = 0), give the tip rotation 1 and
  // leave tip warping free; 'capped': both ends phi' = 0. Returns the torque for unit tip rotation.
  function feTorsion(EC, GJ, L, mode, n) {
    n = n || 400;
    const l = L / n, N = 2 * (n + 1);
    const K = Array.from({ length: N }, () => new Float64Array(N));
    const kb = EC / l ** 3, kg = GJ / (30 * l);
    const Bm = [[12, 6 * l, -12, 6 * l], [6 * l, 4 * l * l, -6 * l, 2 * l * l], [-12, -6 * l, 12, -6 * l], [6 * l, 2 * l * l, -6 * l, 4 * l * l]];
    const Gm = [[36, 3 * l, -36, 3 * l], [3 * l, 4 * l * l, -3 * l, -l * l], [-36, -3 * l, 36, -3 * l], [3 * l, -l * l, -3 * l, 4 * l * l]];
    for (let e = 0; e < n; e++) {
      const d = [2 * e, 2 * e + 1, 2 * e + 2, 2 * e + 3];
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) K[d[i]][d[j]] += kb * Bm[i][j] + kg * Gm[i][j];
    }
    // dofs: phi_i = 2i, phi'_i = 2i+1. Prescribed: phi_0 = 0, phi'_0 = 0, phi_n = 1, (phi'_n = 0 if capped)
    const fixed = new Map([[0, 0], [1, 0], [2 * n, 1]]);
    if (mode === 'capped') fixed.set(2 * n + 1, 0);
    const free = [];
    for (let i = 0; i < N; i++) if (!fixed.has(i)) free.push(i);
    const m = free.length;
    const A = Array.from({ length: m }, (_, r) => Float64Array.from(free, (c) => K[free[r]][c]));
    const b = free.map((r) => { let v = 0; for (const [c, val] of fixed) v -= K[r][c] * val; return v; });
    // banded Gaussian elimination without pivoting (matrix is SPD, bandwidth 4)
    for (let c = 0; c < m; c++) {
      const hi = Math.min(m - 1, c + 4);
      for (let r = c + 1; r <= hi; r++) {
        const f = A[r][c] / A[c][c];
        if (f === 0) continue;
        for (let k = c; k <= hi; k++) A[r][k] -= f * A[c][k];
        b[r] -= f * b[c];
      }
    }
    const x = new Float64Array(m);
    for (let r = m - 1; r >= 0; r--) {
      let v = b[r];
      for (let k = r + 1; k <= Math.min(m - 1, r + 4); k++) v -= A[r][k] * x[k];
      x[r] = v / A[r][r];
    }
    const u = new Float64Array(N);
    for (const [c, val] of fixed) u[c] = val;
    free.forEach((r, i) => { u[r] = x[i]; });
    // reaction torque at the tip dof phi_n: sum_c K[2n][c] u[c]
    let T = 0;
    for (let c = 0; c < N; c++) T += K[2 * n][c] * u[c];
    return T;
  }

  // Warping constant and shear centre of a thin open polyline by least squares, independent of the
  // closed forms: the shear centre is the pole that minimises the integral of (sectorial coordinate)^2.
  function warpingNumeric(pts, t) {
    const M = pts.length - 1;
    const w0 = [0];
    for (let k = 0; k < M; k++) w0.push(w0[k] + (pts[k][0] * pts[k + 1][1] - pts[k + 1][0] * pts[k][1]));
    const nodeVal = (b, k) => (b === 0 ? pts[k][0] : b === 1 ? pts[k][1] : b === 2 ? 1 : w0[k]);
    const Am = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], rhs = [0, 0, 0];
    let ww = 0;
    for (let k = 0; k < M; k++) {
      const ell = hyp(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
      const prod = (f, g) => (ell * t * (2 * f[0] * g[0] + f[0] * g[1] + f[1] * g[0] + 2 * f[1] * g[1])) / 6;
      const fs = [0, 1, 2, 3].map((b) => [nodeVal(b, k), nodeVal(b, k + 1)]);
      for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) Am[i][j] += prod(fs[i], fs[j]); rhs[i] -= prod(fs[i], fs[3]); }
      ww += prod(fs[3], fs[3]);
    }
    // solve 3x3 (Cramer)
    const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const d = det3(Am), sol = [];
    for (let c = 0; c < 3; c++) { const Mc = Am.map((row, r) => row.map((v, j) => (j === c ? rhs[r] : v))); sol.push(det3(Mc) / d); }
    // minimum of |w0 + B s|^2 with B'B s = rhs (rhs = -B'w0) is w0'w0 - s.rhs
    const CwMin = ww - (sol[0] * rhs[0] + sol[1] * rhs[1] + sol[2] * rhs[2]);
    // pole: omega_pole = omega0 - px*y + py*x  =>  u (coeff of x) = py, v (coeff of y) = -px
    return { Cw: CwMin, px: -sol[1], py: sol[0] };
  }
  function arcPolyline(R, alpha, M) {
    const pts = [];
    for (let k = 0; k <= M; k++) { const th = -alpha / 2 + (alpha * k) / M; pts.push([R * Math.cos(th), R * Math.sin(th)]); }
    return pts;
  }

  /* ------------------------------------------------------------------ the mesher
     A solid is a set of cells in a structured cylindrical grid (radial bands x angular sectors x
     layers). The mesh is the boundary between occupied and empty cells. Vertices are shared by
     construction, so the surface is closed; the outward direction of every face is known, so the
     winding is consistent. At r = 0 the bands collapse to triangles. */
  function cylMesh(rs, thetas, zs, occ, move) {
    const nr = rs.length - 1, nt = thetas.length - 1, nz = zs.length - 1;
    const O = (i, j, k) => (i < 0 || i >= nr || k < 0 || k >= nz ? false : occ(i, ((j % nt) + nt) % nt, k));
    const vmap = new Map();
    const V = [];
    const q = (x) => Math.round(x * 1e4) / 1e4;
    function vtx(i, j, k) {
      j = ((j % nt) + nt) % nt;
      const key = rs[i] === 0 ? 'a' + k : i + ',' + j + ',' + k;
      let id = vmap.get(key);
      if (id === undefined) {
        const r = rs[i] + (move ? move(i, k) : 0), th = thetas[j];
        id = V.length;
        V.push([q(r * Math.cos(th)), q(r * Math.sin(th)), q(zs[k])]);
        vmap.set(key, id);
      }
      return id;
    }
    const T = [];
    function emit(ids, dir) {
      const poly = [];
      for (const id of ids) if (!poly.length || poly[poly.length - 1] !== id) poly.push(id);
      if (poly.length > 1 && poly[0] === poly[poly.length - 1]) poly.pop();
      if (poly.length < 3) return;
      let nx = 0, ny = 0, nzv = 0;
      for (let a = 0; a < poly.length; a++) {
        const p = V[poly[a]], r = V[poly[(a + 1) % poly.length]];
        nx += (p[1] - r[1]) * (p[2] + r[2]); ny += (p[2] - r[2]) * (p[0] + r[0]); nzv += (p[0] - r[0]) * (p[1] + r[1]);
      }
      if (nx * dir[0] + ny * dir[1] + nzv * dir[2] < 0) poly.reverse();
      for (let a = 1; a + 1 < poly.length; a++) T.push([poly[0], poly[a], poly[a + 1]]);
    }
    for (let k = 0; k < nz; k++) for (let j = 0; j < nt; j++) for (let i = 0; i < nr; i++) {
      if (!O(i, j, k)) continue;
      const tm = (thetas[j] + thetas[j + 1]) / 2, cm = Math.cos(tm), sm = Math.sin(tm);
      if (!O(i + 1, j, k)) emit([vtx(i + 1, j, k), vtx(i + 1, j + 1, k), vtx(i + 1, j + 1, k + 1), vtx(i + 1, j, k + 1)], [cm, sm, 0]);
      if (i > 0 && !O(i - 1, j, k)) emit([vtx(i, j, k), vtx(i, j + 1, k), vtx(i, j + 1, k + 1), vtx(i, j, k + 1)], [-cm, -sm, 0]);
      if (!O(i, j + 1, k)) { const th = thetas[j + 1]; emit([vtx(i, j + 1, k), vtx(i + 1, j + 1, k), vtx(i + 1, j + 1, k + 1), vtx(i, j + 1, k + 1)], [-Math.sin(th), Math.cos(th), 0]); }
      if (!O(i, j - 1, k)) { const th = thetas[j]; emit([vtx(i, j, k), vtx(i + 1, j, k), vtx(i + 1, j, k + 1), vtx(i, j, k + 1)], [Math.sin(th), -Math.cos(th), 0]); }
      if (!O(i, j, k + 1)) emit([vtx(i, j, k + 1), vtx(i + 1, j, k + 1), vtx(i + 1, j + 1, k + 1), vtx(i, j + 1, k + 1)], [0, 0, 1]);
      if (!O(i, j, k - 1)) emit([vtx(i, j, k), vtx(i + 1, j, k), vtx(i + 1, j + 1, k), vtx(i, j + 1, k)], [0, 0, -1]);
    }
    return { v: V, t: T };
  }

  // angular edges: a slit of beta radians centred on theta = pi (so the arc's middle is at theta = 0)
  function angleEdges(beta) {
    const seg = (FIXED.segDeg * PI) / 180;
    if (beta <= 0) { const n = Math.round((2 * PI) / seg); return { th: Array.from({ length: n + 1 }, (_, j) => (2 * PI * j) / n), slit: () => false }; }
    const alpha = 2 * PI - beta;
    const nw = Math.max(1, Math.ceil(alpha / seg)), ns = Math.max(1, Math.ceil(beta / seg));
    const th = [];
    for (let j = 0; j <= nw; j++) th.push(-alpha / 2 + (alpha * j) / nw);
    for (let j = 1; j <= ns; j++) th.push(alpha / 2 + (beta * j) / ns);
    return { th, slit: (j) => j >= nw };
  }

  // tube standing on a round flange. slit=false gives the closed control.
  function tubePart(p, slit) {
    p = clampParams(p);
    const ri = p.R - p.t / 2, ro = p.R + p.t / 2, rf = ro + FIXED.margin;
    const beta = slit ? slitAngle(p) : 0;
    const { th, slit: inSlit } = angleEdges(beta);
    const zs = [0, FIXED.layer, FIXED.plate, FIXED.plate + p.L];
    const rs = [0, ri, ro, rf];
    const occ = (i, j, k) => (k <= 1 ? true : i === 1 && !inSlit(j));
    const move = (i, k) => (i === 3 && k === 0 ? -FIXED.layer : 0);
    return cylMesh(rs, th, zs, occ, move);
  }
  // a cap whose annular groove takes the free end of a tube; printed groove-up
  function capPart(p) {
    p = clampParams(p);
    const c = FIXED.clearance;
    const ra = p.R - p.t / 2 - c, rb = p.R + p.t / 2 + c, rc = rb + FIXED.capRim;
    const { th } = angleEdges(0);
    const zs = [0, FIXED.layer, FIXED.capPlate, FIXED.capPlate + FIXED.capDepth];
    const rs = [0, ra, rb, rc];
    const occ = (i, j, k) => (k <= 1 ? true : i !== 1);
    const move = (i, k) => (i === 3 && k === 0 ? -FIXED.layer : 0);
    return cylMesh(rs, th, zs, occ, move);
  }

  function translate(m, dx, dy) { return { v: m.v.map((p) => [p[0] + dx, p[1] + dy, p[2]]), t: m.t }; }
  function merge(parts) {
    const v = [], t = [];
    for (const m of parts) { const o = v.length; for (const p of m.v) v.push(p); for (const f of m.t) t.push([f[0] + o, f[1] + o, f[2] + o]); }
    return { v, t };
  }
  // the kit on a 2 x 2 bed layout: closed tube, slit tube, cap
  function kit(p) {
    p = clampParams(p);
    const parts = { closed: tubePart(p, false), slit: tubePart(p, true), cap: capPart(p) };
    const rf = p.R + p.t / 2 + FIXED.margin;
    const cell = 2 * rf + FIXED.gap;
    const place = [[cell * 0.5, cell * 0.5], [cell * 1.5, cell * 0.5], [cell * 0.5, cell * 1.5]];
    const names = ['closed', 'slit', 'cap'];
    const placed = {};
    names.forEach((n, i) => { placed[n] = translate(parts[n], place[i][0], place[i][1]); });
    return { parts, placed, mesh: merge(names.map((n) => placed[n])), cell };
  }

  /* ------------------------------------------------------------------ STL */
  function toSTL(mesh) {
    const n = mesh.t.length;
    const buf = new ArrayBuffer(84 + 50 * n);
    const dv = new DataView(buf);
    const head = 'The Slit Boom - binary STL, millimetres';
    for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
    dv.setUint32(80, n, true);
    let o = 84;
    for (const f of mesh.t) {
      const a = mesh.v[f[0]], b = mesh.v[f[1]], c = mesh.v[f[2]];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= l; ny /= l; nz /= l;
      for (const x of [nx, ny, nz, a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]]) { dv.setFloat32(o, x, true); o += 4; }
      dv.setUint16(o, 0, true); o += 2;
    }
    return new Uint8Array(buf);
  }
  function fromSTL(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const n = dv.getUint32(80, true), v = [], t = [], map = new Map();
    let o = 84;
    for (let i = 0; i < n; i++) {
      o += 12;
      const f = [];
      for (let k = 0; k < 3; k++) {
        const p = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)]; o += 12;
        const key = p.join(',');
        let id = map.get(key);
        if (id === undefined) { id = v.length; v.push(p); map.set(key, id); }
        f.push(id);
      }
      o += 2; t.push(f);
    }
    return { v, t };
  }

  /* ------------------------------------------------------------------ checks that read the mesh */
  function volume(m) {
    let s = 0;
    for (const f of m.t) {
      const a = m.v[f[0]], b = m.v[f[1]], c = m.v[f[2]];
      s += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    return s;
  }
  // every directed edge appears exactly once and its reverse exactly once
  function closedAndConsistent(m) {
    const cnt = new Map();
    for (const f of m.t) for (let k = 0; k < 3; k++) { const key = f[k] + '>' + f[(k + 1) % 3]; cnt.set(key, (cnt.get(key) || 0) + 1); }
    for (const [key, c] of cnt) {
      if (c !== 1) return false;
      const [a, b] = key.split('>');
      if (cnt.get(b + '>' + a) !== 1) return false;
    }
    return true;
  }
  function bounds(m) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of m.v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    return { lo, hi };
  }
  // area of faces pointing down more than 45 degrees from vertical, not lying on the bed
  function overhangArea(m) {
    let steep = 0, total = 0;
    const zmin = bounds(m).lo[2];
    for (const f of m.t) {
      const a = m.v[f[0]], b = m.v[f[1]], c = m.v[f[2]];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nzz = ux * vy - uy * vx;
      const area = Math.sqrt(nx * nx + ny * ny + nzz * nzz) / 2;
      total += area;
      const zc = (a[2] + b[2] + c[2]) / 3;
      if (area > 0 && nzz / (2 * area) < -Math.sin(PI / 4) && zc > zmin + 0.05) steep += area;
    }
    return { steep, total };
  }

  // the cross-section of a mesh at height z, as rasterised cells (even-odd fill of the slice segments)
  function sliceGrid(m, z, h) {
    const segs = [];
    for (const f of m.t) {
      const P = [m.v[f[0]], m.v[f[1]], m.v[f[2]]];
      const pts = [];
      for (let k = 0; k < 3; k++) {
        const a = P[k], b = P[(k + 1) % 3];
        if ((a[2] - z) * (b[2] - z) < 0) { const s = (z - a[2]) / (b[2] - a[2]); pts.push([a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1])]); }
      }
      if (pts.length === 2) segs.push([pts[0][0], pts[0][1], pts[1][0], pts[1][1]]);
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of segs) { x0 = Math.min(x0, s[0], s[2]); x1 = Math.max(x1, s[0], s[2]); y0 = Math.min(y0, s[1], s[3]); y1 = Math.max(y1, s[1], s[3]); }
    const nx = Math.ceil((x1 - x0) / h) + 2, ny = Math.ceil((y1 - y0) / h) + 2;
    const ox = x0 - h, oy = y0 - h;
    const g = new Uint8Array(nx * ny);
    for (let r = 0; r < ny; r++) {
      const y = oy + (r + 0.5) * h;
      const xs = [];
      for (const s of segs) if ((s[1] <= y && s[3] > y) || (s[3] <= y && s[1] > y)) xs.push(s[0] + ((y - s[1]) * (s[2] - s[0])) / (s[3] - s[1]));
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.ceil((xs[k] - ox) / h - 0.5), c1 = Math.ceil((xs[k + 1] - ox) / h - 0.5) - 1;
        for (let c = Math.max(0, c0); c <= Math.min(nx - 1, c1); c++) g[r * nx + c] = 1;
      }
    }
    return { g, nx, ny, h };
  }
  // Prandtl stress function: laplacian(phi) = -2, phi = 0 on the boundary; J = 2 * integral(phi).
  // Only valid for a section without holes (the slit tube). Conjugate gradient on the cell grid.
  function prandtlJ(grid) {
    const { g, nx, ny, h } = grid, n = nx * ny;
    const x = new Float64Array(n), r = new Float64Array(n), d = new Float64Array(n), Ad = new Float64Array(n);
    const rhs = 2 * h * h;
    const inside = (c) => c >= 0 && c < n && g[c];
    const mul = (src, dst) => {
      for (let c = 0; c < n; c++) {
        if (!g[c]) { dst[c] = 0; continue; }
        // face-centred Dirichlet: an outside neighbour contributes 2*phi (the wall is half a cell away)
        let s = 0;
        if (g[c - 1]) s += src[c] - src[c - 1]; else s += 2 * src[c];
        if (g[c + 1]) s += src[c] - src[c + 1]; else s += 2 * src[c];
        if (inside(c - nx)) s += src[c] - src[c - nx]; else s += 2 * src[c];
        if (inside(c + nx)) s += src[c] - src[c + nx]; else s += 2 * src[c];
        dst[c] = s;
      }
    };
    let rr = 0;
    for (let c = 0; c < n; c++) if (g[c]) { r[c] = rhs; d[c] = rhs; rr += rhs * rhs; }
    const rr0 = rr;
    for (let it = 0; it < 20000 && rr > 1e-18 * rr0; it++) {
      mul(d, Ad);
      let dAd = 0;
      for (let c = 0; c < n; c++) dAd += d[c] * Ad[c];
      const al = rr / dAd;
      let rn = 0;
      for (let c = 0; c < n; c++) { x[c] += al * d[c]; r[c] -= al * Ad[c]; rn += r[c] * r[c]; }
      const be = rn / rr; rr = rn;
      for (let c = 0; c < n; c++) d[c] = r[c] + be * d[c];
    }
    let J = 0;
    for (let c = 0; c < n; c++) J += x[c];
    return 2 * J * h * h;
  }

  // everything the page shows about one parameter set, computed from the generated mesh
  function audit(p, h) {
    p = clampParams(p);
    const k = kit(p);
    const out = { ok: true, parts: {} };
    for (const name of ['closed', 'slit', 'cap']) {
      const m = k.placed[name], b = bounds(m), oh = overhangArea(m);
      out.parts[name] = { tris: m.t.length, closed: closedAndConsistent(m), volume: volume(m), minZ: b.lo[2], size: [b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]], overhang: oh.steep };
    }
    const zmid = FIXED.plate + p.L / 2;
    const s = section(p);
    const grid = sliceGrid(k.parts.slit, zmid, h || 0.1);
    out.Jmesh = prandtlJ(grid);
    out.Jthin = s.Jo;
    out.Jratio = out.Jmesh / s.Jo;
    out.bed = [2 * k.cell, 2 * k.cell];
    return out;
  }

  const api = {
    LIMITS, DEFAULTS, FIXED, SHORT, clampParams, slitAngle, section, stiffness, twistAt, feTorsion, warpingNumeric, arcPolyline,
    cylMesh, tubePart, capPart, kit, merge, translate, toSTL, fromSTL, volume, closedAndConsistent, bounds, overhangArea,
    sliceGrid, prandtlJ, audit,
  };
  return api;
});
