/* Same Outside: the whole model. No DOM, no clock, no randomness except a seeded generator.
   A classic script (window.SameOutside) and a require()-able module.

   Units: millimetres, seconds, grams. A wheel is a lens-shaped disc printed flat; "k" is its moment of
   inertia about its centre of mass divided by (mass x R^2), where R is the nominal radius: the same
   number planetary scientists call the normalised polar moment of inertia, C/(M R^2).             */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SameOutside = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const G = 9806.65;            // mm/s^2, standard gravity
  const PLA = 1.24e-3;          // g/mm^3
  const f32 = Math.fround;

  /* ------------------------------------------------------------------ the bodies
     k = normalised polar moment of inertia C/(M R^2) from spacecraft gravity and spin data.
     sigma is the published 1-sigma (or my reading of it). See the README for what was and was not opened. */
  const BODIES = [
    { id: 'ganymede', name: 'Ganymede', k: 0.3115, sigma: 0.0028, short: 'GA', src: 'Galileo Doppler tracking (J. D. Anderson et al.), as tabulated in Physics Today; a later Juno-plus-Galileo analysis (Gomez Casajus et al. 2022, GRL 49:e2022GL099475) is reported to give a higher value with wider intervals' },
    { id: 'earth', name: 'Earth', k: 0.3307, sigma: 0.0001, short: 'EA', sigmaAssumed: true, src: 'Williams 1994, Astronomical Journal 108:711: 0.3307007 from J2 and the precession rate (the 0.0001 here is my placeholder, not a published error)' },
    { id: 'mercury', name: 'Mercury', k: 0.333, sigma: 0.005, short: 'ME', src: 'Genova et al. 2019, Geophysical Research Letters 46:3625: 0.333 +/- 0.005 (a later 0.343 +/- 0.006, Bertone et al. 2021, is reported)' },
    { id: 'titan', name: 'Titan', k: 0.3414, sigma: 0.0005, short: 'TI', src: 'Iess et al. 2010, Science 327:1367 (value as quoted by Baland et al. 2011, arXiv:1104.2741)' },
    { id: 'callisto', name: 'Callisto', k: 0.3549, sigma: 0.0042, short: 'CA', src: 'Galileo (J. D. Anderson et al. 2001), as tabulated in Physics Today' },
    { id: 'mars', name: 'Mars', k: 0.3637, sigma: 0.0001, short: 'MA', src: 'Baland et al. 2020, Celestial Mechanics and Dynamical Astronomy (doi 10.1007/s10569-020-09986-0): 0.36367 +/- 0.00010, derived from the Konopliv et al. 2016 precession rate and the MRO120D J2 (a variant with the J2000 precession rate gives 0.36370)' },
    { id: 'moon', name: 'Moon', k: 0.3932, sigma: 0.0002, short: 'MO', src: 'Williams, 16th International Workshop on Laser Ranging: 0.3932 +/- 0.0002 from a pre-GRAIL gravity field, normalised to R = 1738.0 km (0.3936 at 1737.1 km)' },
    { id: 'ball', name: 'Uniform ball', k: 0.4, sigma: 0, short: 'UB', src: 'exactly 2/5 for a ball of the same density throughout (not a measurement)' },
  ];
  const BODY = Object.fromEntries(BODIES.map((b) => [b.id, b]));

  /* ------------------------------------------------------------------ deterministic trigonometry
     Only + - * / and the rounding of Math.round, so every JavaScript engine gives the same bits. */
  function sinCosTurns(t) {
    const q = Math.round(t * 4);
    const r = (t - q / 4) * 6.283185307179586;      // |r| <= pi/4
    const r2 = r * r;
    let s = r, c = 1, ts = r, tc = 1;
    for (let n = 1; n <= 10; n++) {
      ts = -ts * r2 / ((2 * n) * (2 * n + 1)); s += ts;
      tc = -tc * r2 / ((2 * n - 1) * (2 * n)); c += tc;
    }
    switch (((q % 4) + 4) % 4) {
      case 0: return [s, c];
      case 1: return [c, -s];
      case 2: return [-s, -c];
      default: return [-c, s];
    }
  }

  /* ------------------------------------------------------------------ meshes: flat arrays of triangles */
  class Mesh {
    constructor() { this.t = []; }
    tri(a, b, c) {
      const t = this.t;
      t.push(f32(a[0]), f32(a[1]), f32(a[2]), f32(b[0]), f32(b[1]), f32(b[2]), f32(c[0]), f32(c[1]), f32(c[2]));
    }
    quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }   // a b c d counter-clockwise seen from outside
    get count() { return this.t.length / 9; }
    append(other, dx = 0, dy = 0, dz = 0) {
      for (let i = 0; i < other.t.length; i += 3) this.t.push(f32(other.t[i] + dx), f32(other.t[i + 1] + dy), f32(other.t[i + 2] + dz));
      return this;
    }
  }

  function signedArea(p) {
    let a = 0;
    for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i].x * q.y - q.x * p[i].y; }
    return a / 2;
  }
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const same = (a, b) => a.x === b.x && a.y === b.y;
  function segCross(a, b, c, d) {   // proper crossing (not at shared endpoints)
    const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b);
    return ((d1 > 1e-12 && d2 < -1e-12) || (d1 < -1e-12 && d2 > 1e-12)) && ((d3 > 1e-12 && d4 < -1e-12) || (d3 < -1e-12 && d4 > 1e-12));
  }
  function inPoly(pt, poly) {
    let w = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) w = !w;
    }
    return w;
  }

  /* Ear clipping with hole bridging. outer and holes are arrays of [x, y]; returns triangles as triples of
     {x, y} points, all taken from the inputs (no new vertices, so faces that share a boundary share corners). */
  function triangulate(outerIn, holesIn = []) {
    let poly = outerIn.map((p) => ({ x: p[0], y: p[1] }));
    if (signedArea(poly) < 0) poly.reverse();
    const holes = holesIn.map((h) => { const q = h.map((p) => ({ x: p[0], y: p[1] })); if (signedArea(q) > 0) q.reverse(); return q; });
    const allEdges = () => {
      const e = [];
      for (const loop of [poly, ...holes]) for (let i = 0; i < loop.length; i++) e.push([loop[i], loop[(i + 1) % loop.length]]);
      return e;
    };
    // bridge the holes, right-most first
    const order = holes.map((h, i) => [Math.max(...h.map((p) => p.x)), i]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
    const done = new Set();
    for (const hi of order) {
      const hole = holes[hi];
      const cand = [];
      for (let i = 0; i < poly.length; i++) for (let j = 0; j < hole.length; j++) cand.push([Math.hypot(poly[i].x - hole[j].x, poly[i].y - hole[j].y), i, j]);
      cand.sort((a, b) => a[0] - b[0]);
      let pick = null;
      for (const [, i, j] of cand) {
        const a = poly[i], b = hole[j];
        let ok = true;
        for (const [c, d] of allEdges()) { if (segCross(a, b, c, d)) { ok = false; break; } }
        if (!ok) continue;
        for (let h2 = 0; h2 < holes.length; h2++) {
          if (h2 === hi || done.has(h2)) continue;
          for (let k = 0; k < holes[h2].length && ok; k++) { if (segCross(a, b, holes[h2][k], holes[h2][(k + 1) % holes[h2].length])) ok = false; }
        }
        if (!ok) continue;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (!inPoly(mid, poly)) continue;
        if (inPoly(mid, hole)) continue;
        pick = [i, j]; break;
      }
      if (!pick) throw new Error('triangulate: could not bridge a hole');
      const [i, j] = pick;
      const rot = hole.slice(j).concat(hole.slice(0, j));
      poly = poly.slice(0, i + 1).concat(rot, [hole[j], poly[i]], poly.slice(i + 1));
      done.add(hi);
    }
    // ear clipping
    const out = [];
    let idx = poly.map((_, i) => i);
    let guard = 0;
    while (idx.length > 3 && guard++ < 100000) {
      let clipped = false;
      for (let ii = 0; ii < idx.length; ii++) {
        const a = poly[idx[(ii + idx.length - 1) % idx.length]], b = poly[idx[ii]], c = poly[idx[(ii + 1) % idx.length]];
        if (cross(a, b, c) <= 1e-12) continue;
        let inside = false;
        for (const k of idx) {
          const p = poly[k];
          if (same(p, a) || same(p, b) || same(p, c)) continue;
          if (cross(a, b, p) >= -1e-12 && cross(b, c, p) >= -1e-12 && cross(c, a, p) >= -1e-12) { inside = true; break; }
        }
        if (inside) continue;
        out.push([a, b, c]);
        idx.splice(ii, 1);
        clipped = true;
        break;
      }
      if (!clipped) {
        // numerically stuck (collinear run): drop the flattest corner
        let best = 0, bv = Infinity;
        for (let ii = 0; ii < idx.length; ii++) {
          const v = Math.abs(cross(poly[idx[(ii + idx.length - 1) % idx.length]], poly[idx[ii]], poly[idx[(ii + 1) % idx.length]]));
          if (v < bv) { bv = v; best = ii; }
        }
        idx.splice(best, 1);
      }
    }
    if (idx.length === 3) { const a = poly[idx[0]], b = poly[idx[1]], c = poly[idx[2]]; if (Math.abs(cross(a, b, c)) > 1e-12) out.push(cross(a, b, c) > 0 ? [a, b, c] : [a, c, b]); }
    return out;
  }

  /* ------------------------------------------------------------------ mass properties of a closed mesh
     Signed tetrahedra against the origin; second moments by the standard formula
     integral(x_i x_j) = V/20 * (sum_k p_ki p_kj + S_i S_j) for a tetrahedron with one vertex at the origin. */
  function massProps(mesh) {
    const t = mesh.t;
    let V = 0, sx = 0, sy = 0, sz = 0, Ixx = 0, Iyy = 0, Izz = 0, Ixy = 0, Ixz = 0, Iyz = 0;
    for (let i = 0; i < t.length; i += 9) {
      const ax = t[i], ay = t[i + 1], az = t[i + 2], bx = t[i + 3], by = t[i + 4], bz = t[i + 5], cx = t[i + 6], cy = t[i + 7], cz = t[i + 8];
      const v = (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
      V += v;
      const Sx = ax + bx + cx, Sy = ay + by + cy, Sz = az + bz + cz;
      sx += v * Sx / 4; sy += v * Sy / 4; sz += v * Sz / 4;
      const k = v / 20;
      const xx = k * (ax * ax + bx * bx + cx * cx + Sx * Sx);
      const yy = k * (ay * ay + by * by + cy * cy + Sy * Sy);
      const zz = k * (az * az + bz * bz + cz * cz + Sz * Sz);
      Ixx += yy + zz; Iyy += xx + zz; Izz += xx + yy;
      Ixy += k * (ax * ay + bx * by + cx * cy + Sx * Sy);
      Ixz += k * (ax * az + bx * bz + cx * cz + Sx * Sz);
      Iyz += k * (ay * az + by * bz + cy * cz + Sy * Sz);
    }
    const c = [sx / V, sy / V, sz / V];
    // shift to the centre of mass (parallel axis), per unit volume (density 1)
    const dd = (a, b) => a * a + b * b;
    return {
      volume: V, centroid: c,
      Izz_cm: Izz - V * dd(c[0], c[1]),        // about the axis through the centre of mass, parallel to z
      Ixx_cm: Ixx - V * dd(c[1], c[2]),
      Iyy_cm: Iyy - V * dd(c[0], c[2]),
      Ixy_o: Ixy, Ixz_o: Ixz, Iyz_o: Iyz,
    };
  }

  function bounds(mesh) {
    const t = mesh.t, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], t[i + k]); hi[k] = Math.max(hi[k], t[i + k]); }
    return { lo, hi, size: hi.map((h, k) => h - lo[k]) };
  }

  /* ------------------------------------------------------------------ binary STL */
  function stl(mesh, label) {
    const n = mesh.count, buf = new ArrayBuffer(84 + 50 * n), dv = new DataView(buf), u8 = new Uint8Array(buf);
    const text = String(label || 'Same Outside').slice(0, 79);
    for (let i = 0; i < text.length; i++) u8[i] = text.charCodeAt(i) & 0x7f;
    dv.setUint32(80, n, true);
    const t = mesh.t;
    let o = 84;
    for (let i = 0; i < t.length; i += 9) {
      const ux = t[i + 3] - t[i], uy = t[i + 4] - t[i + 1], uz = t[i + 5] - t[i + 2];
      const vx = t[i + 6] - t[i], vy = t[i + 7] - t[i + 1], vz = t[i + 8] - t[i + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true);
      for (let k = 0; k < 9; k++) dv.setFloat32(o + 12 + 4 * k, t[i + k], true);
      dv.setUint16(o + 48, 0, true);
      o += 50;
    }
    return u8;
  }

  const RACK = {
    bladeT: 3.0, bladeH: 10.0, apexHalf: 50,          // blade thickness, total height, half angle of the knife edge (degrees)
    slitW: 3.4, slitDepth: 6,                         // stand slit (0.2 mm per side: a snug fit)
    standT: 10, standBase: 70, standTop: 26,          // stand thickness along the blade, foot width, top width
    tableGap: 6,                                      // clear space under the lowest wheel
  };

  /* ------------------------------------------------------------------ the wheel
     Plan view: a regular N-gon of radius R with a rectangular slot. Side view: a flat bottom, a plateau of
     height Tc out to radius Rp, then n terraces stepping down to the edge thickness te along
     h(s) = te + (Tc - te)(1 - s^b), s = (r - Rp)/(R - Rp). Every face is either vertical, facing up, or the bed. */
  const WHEEL_DEFAULTS = {
    R: 24, N: 48, n: 10, te: 2.0, Tc: 11, Rp: 14, b: 1,
    slotTop: 5.0, slotBot: slotFloorFor(RACK, 5.0, 12.2, 22, 0.5), slotH: 12.2, ceilY: 6,   // trapezoid slot: width at the ceiling, width at the floor, height, and the ceiling's height above the centre
    chamfer: 0.4, chamferH: 0.5,
  };


  /* the slot: a trapezoid, narrow at the ceiling the knife edge rests on (so the wheel cannot yaw on the blade) and wide at the floor
     (so the blade's lower corners clear it while the wheel swings). Counter-clockwise, ceiling at height yc. */
  function slotPolygon(p, yc) {
    return [[-p.slotBot / 2, yc - p.slotH], [p.slotBot / 2, yc - p.slotH], [p.slotTop / 2, yc], [-p.slotTop / 2, yc]];
  }
  // area, centroid offset below the top edge (y = 0 at the ceiling) and polar moment about the origin, for a polygon (counter-clockwise)
  function polyMoments(poly) {
    let A = 0, Cy = 0, J = 0;
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length], c = x0 * y1 - x1 * y0;
      A += c / 2; Cy += (c * (y0 + y1)) / 6;
      J += (c * (x0 * x0 + x0 * x1 + x1 * x1 + y0 * y0 + y0 * y1 + y1 * y1)) / 12;
    }
    return { A, Cy, J };
  }
  // the blade's section about its apex (x across, y up; apex at the origin)
  function bladeSection(r = RACK) {
    const hb = r.bladeT / 2, wedge = hb / Math.tan((r.apexHalf * Math.PI) / 180);
    return [[0, 0], [hb, -wedge], [hb, -r.bladeH], [-hb, -r.bladeH], [-hb, -wedge]];
  }
  // widest floor that lets the blade swing +/- thetaDeg with `margin` mm to spare, for the given ceiling width and height
  function slotFloorFor(r, top, h, thetaDeg, margin) {
    const sec = bladeSection(r);
    let need = 0;
    for (let a = -thetaDeg; a <= thetaDeg + 1e-9; a += 0.25) {
      const th = (a * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
      for (const [x, y] of sec) {
        const xr = x * c + y * sn, yr = -x * sn + y * c;
        if (yr > -1e-9) continue;
        need = Math.max(need, ((Math.abs(xr) + margin - top / 2) * h) / (-yr));
      }
    }
    return 2 * (top / 2 + need);
  }

  function ringPoint(r, i, N) { const [s, c] = sinCosTurns(i / N); return [r * c, r * s]; }

  function wheelMesh(pIn) {
    const p = Object.assign({}, WHEEL_DEFAULTS, pIn);
    const { R, N, n, te, Tc, Rp, b } = p;
    const m = new Mesh();
    const slot = slotPolygon(p, p.ceilY);
    // radii and heights of the terraces
    const rad = [], H = [];
    for (let i = 0; i <= n; i++) rad.push(Rp + ((R - Rp) * i) / n);
    for (let i = 1; i <= n; i++) {
      const s = i / n;
      H.push(i === n ? te : Math.max(te, te + (Tc - te) * (1 - Math.pow(s, b))));
    }
    const ring = (r) => Array.from({ length: N }, (_, i) => ringPoint(r, i, N));
    const P3 = (pt, z) => [pt[0], pt[1], z];
    const rings = rad.map(ring);
    // the polygon with a hole: plateau top and the bed face
    const plateau = triangulate(rings[0], [slot]);
    for (const [a, b2, c] of plateau) m.tri([a.x, a.y, Tc], [b2.x, b2.y, Tc], [c.x, c.y, Tc]);
    const cr = R - p.chamfer, chPts = ring(cr);
    const bed = triangulate(chPts, [slot]);
    for (const [a, b2, c] of bed) m.tri([a.x, a.y, 0], [c.x, c.y, 0], [b2.x, b2.y, 0]);
    // slot walls (normals point into the slot, away from the solid)
    for (let i = 0; i < 4; i++) {
      const a = slot[i], c = slot[(i + 1) % 4];
      m.quad([c[0], c[1], 0], [a[0], a[1], 0], [a[0], a[1], Tc], [c[0], c[1], Tc]);
    }
    // chamfer and outer wall
    const wallTop = H[n - 1], ch = p.chamferH, outer = rings[n];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      m.quad(P3(chPts[i], 0), P3(chPts[j], 0), P3(outer[j], ch), P3(outer[i], ch));
      m.quad(P3(outer[i], ch), P3(outer[j], ch), P3(outer[j], wallTop), P3(outer[i], wallTop));
    }
    // terrace tops and risers
    for (let t = 1; t <= n; t++) {
      const inn = rings[t - 1], out = rings[t], h = H[t - 1];
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        m.quad(P3(inn[i], h), P3(out[i], h), P3(out[j], h), P3(inn[j], h));
        if (t < n) {
          const h2 = H[t];
          if (h - h2 > 1e-9) m.quad(P3(out[i], h2), P3(out[j], h2), P3(out[j], h), P3(out[i], h));
        }
      }
    }
    // the first terrace sits below the plateau: riser from H[0] up to Tc at radius Rp
    if (Tc - H[0] > 1e-9) {
      const inn = rings[0];
      for (let i = 0; i < N; i++) { const j = (i + 1) % N; m.quad(P3(inn[i], H[0]), P3(inn[j], H[0]), P3(inn[j], Tc), P3(inn[i], Tc)); }
    }
    return m;
  }

  /* The same solid in closed form (regular polygons, steps, the chamfer and the slot), per unit density. It is what the
     solver iterates; the tests check it against the mesh to a few parts in a million. */
  function polyA(r, N) { return (N / 2) * r * r * Math.sin(2 * Math.PI / N); }
  function polyJ(r, N) { const f = 2 * Math.PI / N; return (N * Math.pow(r, 4) * Math.sin(f) * (2 + Math.cos(f))) / 12; }
  function quickProps(pIn, d) {
    const p = Object.assign({}, WHEEL_DEFAULTS, pIn);
    const { R, N, n, te, Tc, Rp, b } = p;
    let V = polyA(Rp, N) * Tc, J = polyJ(Rp, N) * Tc;
    const H = [];
    for (let i = 1; i <= n; i++) H.push(i === n ? te : Math.max(te, te + (Tc - te) * (1 - Math.pow(i / n, b))));
    for (let i = 1; i <= n; i++) {
      const r0 = Rp + ((R - Rp) * (i - 1)) / n, r1 = Rp + ((R - Rp) * i) / n;
      V += (polyA(r1, N) - polyA(r0, N)) * H[i - 1];
      J += (polyJ(r1, N) - polyJ(r0, N)) * H[i - 1];
    }
    // chamfer: the frustum from radius R - c at z = 0 to R at z = chamferH replaces a straight prism of radius R
    const c = p.chamfer, ch = p.chamferH, steps = 8;     // Simpson, exact for these polynomials
    let vf = 0, jf = 0;
    for (let i = 0; i <= steps; i++) {
      const z = (ch * i) / steps, r = R - c + (c * z) / ch, w = (i === 0 || i === steps) ? 1 : (i % 2 ? 4 : 2);
      vf += w * polyA(r, N); jf += w * polyJ(r, N);
    }
    vf *= ch / (3 * steps); jf *= ch / (3 * steps);
    V -= polyA(R, N) * ch - vf; J -= polyJ(R, N) * ch - jf;
    // slot: a prism through the whole hub; its polygon moments at ceiling height 0, then translated
    const sm = polyMoments(slotPolygon(p, 0));
    const Vs = sm.A * Tc, Vtot = V - Vs, aa = Vs / Vtot;
    const ceilY = p.ceilFixed !== undefined ? p.ceilFixed : (d - aa * (sm.Cy / sm.A)) / (1 + aa);
    const cOff = sm.Cy / sm.A;                         // centroid of the slot, below its ceiling (negative)
    const Js = Tc * (sm.J + 2 * ceilY * sm.A * cOff + ceilY * ceilY * sm.A);
    const Jtot = J - Js;
    const cy = -(Vs * (ceilY + cOff)) / Vtot;
    const Icm = Jtot - Vtot * cy * cy;
    return { volume: Vtot, Icm, cy, ceilY, d: ceilY - cy, k: Icm / (Vtot * R * R) };
  }

  function wheelProps(pIn, d) {
    const p = Object.assign({}, WHEEL_DEFAULTS, pIn);
    p.ceilY = quickProps(p, d).ceilY;
    let mesh = wheelMesh(p), mp = massProps(mesh);
    for (let it = 0; it < 3; it++) {                   // the mesh's float32 corners move the centre of mass by a hair
      const dd = p.ceilY - mp.centroid[1];
      if (Math.abs(dd - d) < 1e-6) break;
      p.ceilY += d - dd; mesh = wheelMesh(p); mp = massProps(mesh);
    }
    const k = mp.Izz_cm / (mp.volume * p.R * p.R);
    return { p, mesh, mp, k, d: p.ceilY - mp.centroid[1], massG: mp.volume * PLA, cx: mp.centroid[0] };
  }

  /* Find the dome exponent b and the plateau height Tc so that the wheel has the target k and the requested volume
     (equal volume is equal mass). Returns null if the target cannot be reached with Tc <= TcMax. */
  function solveWheel(kTarget, opt = {}) {
    const d = opt.d !== undefined ? opt.d : 6;
    const base = Object.assign({}, WHEEL_DEFAULTS, opt.params || {});
    const volTarget = opt.volume, TcMax = opt.TcMax || 26;
    const solveTc = (b) => {
      let lo = base.te + 1, hi = TcMax;
      if (quickProps(Object.assign({}, base, { b, Tc: hi }), d).volume < volTarget) return null;
      for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2;
        if (quickProps(Object.assign({}, base, { b, Tc: mid }), d).volume < volTarget) lo = mid; else hi = mid;
      }
      return (lo + hi) / 2;
    };
    const kOf = (b) => {
      const Tc = volTarget === undefined ? base.Tc : solveTc(b);
      if (Tc === null) return null;
      return { Tc, q: quickProps(Object.assign({}, base, { b, Tc }), d) };
    };
    let lo = Math.log(0.02), hi = Math.log(8);
    const a = kOf(Math.exp(lo)), z = kOf(Math.exp(hi));
    if (!a || !z || kTarget < a.q.k - 1e-12 || kTarget > z.q.k + 1e-12) return null;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2, r = kOf(Math.exp(mid));
      if (r && r.q.k < kTarget) lo = mid; else hi = mid;
    }
    const b = Math.exp((lo + hi) / 2), r = kOf(b);
    if (opt.quick) return { p: Object.assign({}, base, { b, Tc: r.Tc }), k: r.q.k, d: r.q.d };
    return wheelProps(Object.assign({}, base, { b, Tc: r.Tc }), d);
  }

  /* ------------------------------------------------------------------ pendulum */
  // exact period of the physical pendulum for amplitude theta0 (radians): T = T0 * 2K(sin(theta0/2))/pi
  function periodSmall(kR2, d) { return 2 * Math.PI * Math.sqrt((kR2 + d * d) / (G * d)); }
  function ellipticK(m) {            // complete elliptic integral of the first kind by the AGM, parameter m = k^2
    let a = 1, b = Math.sqrt(1 - m);
    for (let i = 0; i < 40; i++) { const an = (a + b) / 2; b = Math.sqrt(a * b); a = an; if (Math.abs(a - b) < 1e-16) break; }
    return Math.PI / (2 * a);
  }
  function periodAmplitude(kR2, d, theta0) {
    const s = Math.sin(theta0 / 2);
    return periodSmall(kR2, d) * (2 / Math.PI) * ellipticK(s * s);
  }
  // Runge-Kutta integration of theta'' = -(g d / (kappa^2 + d^2)) sin(theta); returns the time of the n-th downward zero crossing
  function integratePendulum(kR2, d, theta0, nCross, dt = 1e-4) {
    const w2 = (G * d) / (kR2 + d * d);
    const f = (th, om) => [om, -w2 * Math.sin(th)];
    let th = theta0, om = 0, t = 0, crossings = 0, last = th;
    const times = [];
    for (let step = 0; step < 4e6 && crossings < nCross; step++) {
      const k1 = f(th, om), k2 = f(th + dt / 2 * k1[0], om + dt / 2 * k1[1]), k3 = f(th + dt / 2 * k2[0], om + dt / 2 * k2[1]), k4 = f(th + dt * k3[0], om + dt * k3[1]);
      const th2 = th + dt / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
      const om2 = om + dt / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
      if (last > 0 && th2 <= 0 && om2 < 0) { crossings++; times.push(t + dt * (last / (last - th2))); }
      last = th2; th = th2; om = om2; t += dt;
    }
    return times;
  }

  /* ------------------------------------------------------------------ the set: equal volume, equal radius, one k per body */
  const EDGE_RADIUS = 0.25;      // mm, assumed radius of the printed knife edge (not measured)

  function plateauRadius(p, ceilY) {
    const q = Object.assign({}, WHEEL_DEFAULTS, p || {});
    const far = Math.max(...slotPolygon(q, ceilY).map(([x, y]) => Math.hypot(x, y)));
    return Math.max(12, Math.ceil(far + 3));
  }

  // volumes (mm^3, 100 apart, 4000 to 20000) at which every k in ks is reachable with Tc <= TcMax, nearest `want` first
  function feasibleVolumes(R, d, ks, Rp, TcMax = 26, want = 16.5 * R * R, firstOnly = false) {
    const cand = [];
    for (let V = 4000; V <= 20000; V += 100) cand.push(V);
    cand.sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b);
    const out = [];
    for (const V of cand) {
      let ok = true;
      for (const k of ks) { if (!solveWheel(k, { volume: V, d, TcMax, params: { R, Rp }, quick: true })) { ok = false; break; } }
      if (ok) { out.push(V); if (firstOnly) break; }
    }
    return out;
  }

  /* Design one wheel per body id. The volume (equal mass) is the feasible one nearest 16.5 R^2 mm^3 unless given. */
  function designSet(ids, opt = {}) {
    const D = opt.D || 52, R = D / 2, d = opt.d || 10, TcMax = opt.TcMax || 26;
    const bodies = ids.map((id) => BODY[id]);
    const ks = bodies.map((b) => b.k);
    const ceil0 = d + 0.5;
    const Rp = opt.Rp || plateauRadius(null, ceil0);
    let volume = opt.volume;
    if (volume === undefined) {
      const feas = feasibleVolumes(R, d, ks, Rp, TcMax, 16.5 * R * R, true);
      if (!feas.length) return { error: 'no common volume reaches every chosen body at this size and pivot height' };
      volume = feas[0];
    }
    const wheels = [];
    for (const b of bodies) {
      const w = solveWheel(b.k, { volume, d, TcMax, params: { R, Rp } });
      if (!w) return { error: b.name + ' is out of reach at this volume' };
      wheels.push(Object.assign(w, { body: b }));
    }
    return { D, R, d, Rp, volume, wheels };
  }

  /* ------------------------------------------------------------------ the pendulum: a flat ceiling resting on a rounded knife edge
     Rolling on an edge of radius rho gives a restoring lever d sin(theta) + rho theta cos(theta) and an inertia (kappa^2 + d^2 + rho^2 theta^2) per unit mass
     (derived in the README and integrated here without any small-angle step). With rho = 0 it is the ordinary physical pendulum. */
  function periodRocker(kR2, d, rho) { return 2 * Math.PI * Math.sqrt((kR2 + d * d) / (G * (d + rho))); }
  function integrateRocker(kR2, d, rho, theta0, tEnd, dt = 2e-4, sample = 0) {
    // state (theta, omega); returns the downward zero crossings and, if sample > 0, the angle every `sample` seconds
    const acc = (th, om) => {
      const M = kR2 + d * d + rho * rho * th * th;
      return -(rho * rho * th * om * om + G * (d * Math.sin(th) + rho * th * Math.cos(th))) / M;
    };
    let th = theta0, om = 0, t = 0, last = th, nextS = 0;
    const cross = [], samples = [];
    while (t < tEnd) {
      if (sample > 0 && t >= nextS - 1e-12) { samples.push(th); nextS += sample; }
      const a1 = acc(th, om);
      const th2 = th + dt / 2 * om, om2 = om + dt / 2 * a1, a2 = acc(th2, om2);
      const th3 = th + dt / 2 * om2, om3 = om + dt / 2 * a2, a3 = acc(th3, om3);
      const th4 = th + dt * om3, om4 = om + dt * a3, a4 = acc(th4, om4);
      const thn = th + dt / 6 * (om + 2 * om2 + 2 * om3 + om4);
      const omn = om + dt / 6 * (a1 + 2 * a2 + 2 * a3 + a4);
      if (last > 0 && thn <= 0 && omn < 0) cross.push(t + dt * (last / (last - thn)));
      last = thn; th = thn; om = omn; t += dt;
    }
    return { cross, samples };
  }
  // period measured the way a person would: time from the first downward crossing to the n-th, divided by n-1
  function measuredPeriod(kR2, d, rho, theta0, n = 12) {
    const { cross } = integrateRocker(kR2, d, rho, theta0, (n + 2) * periodRocker(kR2, d, rho) * 1.3);
    return (cross[n - 1] - cross[0]) / (n - 1);
  }

  /* Draw printed wheels: each outline moves by eps (mm, all of it at once: the rim and plateau grow by eps, the slot is a hole so it
     shrinks, its ceiling comes DOWN by eps and its floor goes UP by eps), heights scale by 1 + ez, and the knife
     contact sits dc away from where that offset ceiling lands. Returns the small-angle period with the knife edge radius. */
  function printedPeriod(design, errors, rho = EDGE_RADIUS) {
    const p = Object.assign({}, design.p);
    const eps = errors.eps, ez = errors.ez;
    const q = Object.assign({}, p, {
      R: p.R + eps, Rp: p.Rp + eps, slotTop: p.slotTop - 2 * eps, slotBot: p.slotBot - 2 * eps, slotH: p.slotH - 2 * eps,
      te: p.te * (1 + ez), Tc: p.Tc * (1 + ez), ceilFixed: p.ceilY - eps + (errors.dc || 0),
    });
    const qp = quickProps(q, design.d);
    // the radius that defines k stays the nominal one: it is what the wheel is compared against
    let kR2 = qp.Icm / qp.volume;
    if (errors.yaw) {                       // the wheel hangs yawed by `yaw` degrees on the blade: the swing is about a diameter-ish axis
      const psi = (errors.yaw * Math.PI) / 180, ratio = (design.mp.Ixx_cm + design.mp.Iyy_cm) / 2 / design.mp.Izz_cm;
      kR2 *= Math.cos(psi) ** 2 + ratio * Math.sin(psi) ** 2;
    }
    return { T: periodRocker(kR2, qp.d, rho), k: qp.Icm / (qp.volume * p.R * p.R), d: qp.d, volume: qp.volume };
  }

  /* Make `trials` printed sets from a design. Per wheel and per trial, independently: every outline moves by eps ~ N(0, sxy) mm,
     heights scale by 1 + ez, ez ~ N(0, sz), the ceiling sits dc ~ N(0, sdc) mm from where it was drawn, and the knife edge
     radius is N(0.25, 0.08) mm (at least 0.05). These spreads are assumptions, not measurements. Returns, for each adjacent
     pair in k, the share of trials in which the printed periods come out in the same order as k. */
  const PRINT_SPREAD = { sxy: 0.10, sz: 0.003, sdc: 0.10, rho: 0.25, srho: 0.08, srhoLocal: 0.03, yaw: 1 };
  function ensemble(set, trials = 400, seed = 1, spread = PRINT_SPREAD) {
    const r = rng(seed);
    const order = set.wheels.map((w, i) => i).sort((a, b) => set.wheels[a].k - set.wheels[b].k);
    const pairs = [];
    for (let i = 0; i + 1 < order.length; i++) pairs.push({ lo: order[i], hi: order[i + 1], kept: 0, gap: [] });
    const Ts = set.wheels.map(() => []);
    for (let t = 0; t < trials; t++) {
      const rhoCommon = Math.max(0.05, spread.rho + normal(r) * spread.srho);      // one blade carries every wheel
      const T = set.wheels.map((w) => {
        const e = { eps: normal(r) * spread.sxy, ez: normal(r) * spread.sz, dc: normal(r) * spread.sdc, yaw: (2 * r() - 1) * yawLimit(w.p, w.p.Tc) * (spread.yaw === undefined ? 1 : spread.yaw) };
        const rho = Math.max(0.02, rhoCommon + normal(r) * spread.srhoLocal);
        return printedPeriod(w, e, rho).T;
      });
      T.forEach((x, i) => Ts[i].push(x));
      for (const p of pairs) { if (T[p.hi] > T[p.lo]) p.kept++; p.gap.push((T[p.hi] - T[p.lo]) / T[p.lo]); }
    }
    for (const p of pairs) { p.share = p.kept / trials; p.gap.sort((a, b) => a - b); p.gapMin = p.gap[0]; p.gapMedian = p.gap[Math.floor(trials / 2)]; delete p.gap; }
    const spreadOf = Ts.map((a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) * (y - m), 0) / a.length) / m; });
    return { pairs, relSpread: spreadOf, order };
  }

  /* How far apart two bodies are in the data: |dk| over the root of the summed variances (the ball has none). */
  function separation(a, b) { return Math.abs(a.k - b.k) / Math.sqrt(a.sigma * a.sigma + b.sigma * b.sigma || 1e-12); }

  /* Swings until two pendulums released together are half a swing apart (and a quarter, a whole): T_a T_b / (2 |T_a - T_b|) swings of the faster */
  function swingsApart(Ta, Tb, fraction = 0.5) { const f = Math.min(Ta, Tb), s = Math.max(Ta, Tb); return (fraction * s) / (s - f); }

  /* ------------------------------------------------------------------ the rack: knife blade, stands, coupon */

  // blade lies on its side: X along the length, Y across (the height in use), Z up (the thickness in use)
  function bladeMesh(length, r = RACK) {
    const half = r.apexHalf * Math.PI / 180;
    const wedge = (r.bladeT / 2) / Math.tan(half);
    const Yw = r.bladeH - wedge;
    const sec = [[0.4, 0], [Yw, 0], [r.bladeH, r.bladeT / 2], [Yw, r.bladeT], [0, r.bladeT], [0, 0.5]];
    const m = new Mesh();
    const n = sec.length;
    const P = (x, s) => [x, s[0], s[1]];
    for (let i = 0; i < n; i++) {
      const a = sec[i], c = sec[(i + 1) % n];
      m.quad(P(0, a), P(0, c), P(length, c), P(length, a));
    }
    for (const [a, b2, c] of triangulate(sec)) {
      m.tri([length, a.x, a.y], [length, b2.x, b2.y], [length, c.x, c.y]);
      m.tri([0, a.x, a.y], [0, c.x, c.y], [0, b2.x, b2.y]);
    }
    return m;
  }

  // extrude a counter-clockwise polygon [[x,y],...] to height h, with a chamfered bottom edge
  function insetPolygon(poly, c) {
    const n = poly.length, out = [];
    for (let i = 0; i < n; i++) {
      const a = poly[(i + n - 1) % n], b = poly[i], d = poly[(i + 1) % n];
      const e1 = [b[0] - a[0], b[1] - a[1]], e2 = [d[0] - b[0], d[1] - b[1]];
      const l1 = Math.hypot(...e1), l2 = Math.hypot(...e2);
      const n1 = [-e1[1] / l1, e1[0] / l1], n2 = [-e2[1] / l2, e2[0] / l2];    // inward normals for a counter-clockwise polygon
      const bis = [n1[0] + n2[0], n1[1] + n2[1]];
      const dot = n1[0] * n2[0] + n1[1] * n2[1];
      const k = c / (1 + dot);
      out.push([b[0] + bis[0] * k, b[1] + bis[1] * k]);
    }
    return out;
  }
  function prism(poly, h, c = 0.4, ch = 0.5) {
    const m = new Mesh(), n = poly.length, ins = insetPolygon(poly, c);
    for (const [a, b2, d] of triangulate(ins)) m.tri([a.x, a.y, 0], [d.x, d.y, 0], [b2.x, b2.y, 0]);
    for (const [a, b2, d] of triangulate(poly)) m.tri([a.x, a.y, h], [b2.x, b2.y, h], [d.x, d.y, h]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      m.quad([ins[i][0], ins[i][1], 0], [ins[j][0], ins[j][1], 0], [poly[j][0], poly[j][1], ch], [poly[i][0], poly[i][1], ch]);
      m.quad([poly[i][0], poly[i][1], ch], [poly[j][0], poly[j][1], ch], [poly[j][0], poly[j][1], h], [poly[i][0], poly[i][1], h]);
    }
    return m;
  }

  function standHeight(R, d, r = RACK) {
    // the apex is (bladeH - slitDepth) above the stand's top; the wheel's centre of mass hangs d below the apex
    const need = R + d + r.tableGap - (r.bladeH - r.slitDepth);
    return Math.ceil(need);
  }
  function standMesh(R, d, r = RACK) {
    const Hs = standHeight(R, d, r), hb = r.standBase / 2, ht = r.standTop / 2, sw = r.slitW / 2, sd = r.slitDepth;
    const poly = [[-hb, 0], [hb, 0], [ht, Hs], [sw, Hs], [sw, Hs - sd], [-sw, Hs - sd], [-sw, Hs], [-ht, Hs]];
    return prism(poly, r.standT, 0.4, 0.5);
  }
  function rackSpan(nWheels, Tcs) { return Math.ceil(Tcs.reduce((s, t) => s + t + 2.0, 0)); }

  /* the largest swing (degrees, each way) at which the blade's section is still `margin` mm inside the slot's walls and floor */
  function clearanceAngle(p, margin = 0.3, r = RACK) {
    const q = Object.assign({}, WHEEL_DEFAULTS, p || {});
    const sec = bladeSection(r);
    const slot = slotPolygon(q, 0);
    const inside = (x, y) => {
      if (y < -q.slotH + margin) return false;
      const t = Math.max(0, Math.min(1, -y / q.slotH)), half = q.slotTop / 2 + (q.slotBot / 2 - q.slotTop / 2) * t;
      return Math.abs(x) <= half - margin * Math.hypot(1, (q.slotBot / 2 - q.slotTop / 2) / q.slotH) + 1e-12 && y <= 1e-9;
    };
    void slot;
    for (let a = 0; a <= 80; a += 0.01) {
      const th = (a * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
      for (const sgn of [1, -1]) {
        for (const [x, y] of sec) {
          const xr = x * c + sgn * y * sn, yr = -sgn * x * sn + y * c;
          if (y === 0 && x === 0) continue;
          if (!inside(xr, yr)) return Math.max(0, a - 0.01);
        }
      }
    }
    return 80;
  }

  /* How far a wheel can yaw on the blade (rotate about the vertical) before the slot touches it, in degrees, for a slot as long as the
     hub is thick (L mm). Two-point contact at the wedge's base level; and the period change that costs, from the wheel's own inertias. */
  function yawLimit(p, L, r = RACK) {
    const q = Object.assign({}, WHEEL_DEFAULTS, p || {});
    const wedge = (r.bladeT / 2) / Math.tan((r.apexHalf * Math.PI) / 180);
    const half = q.slotTop / 2 + (q.slotBot / 2 - q.slotTop / 2) * (wedge / q.slotH);
    return (Math.atan((half - r.bladeT / 2) / (L / 2)) * 180) / Math.PI;
  }
  // moment about the horizontal axis along the blade when the wheel has yawed by psi degrees: Izz cos^2 + Idiam sin^2 (per unit mass)
  function yawPeriodChange(w, psiDeg, rho = EDGE_RADIUS) {
    const psi = (psiDeg * Math.PI) / 180, mp = w.mp, V = mp.volume;
    const Izz = mp.Izz_cm / V, Idiam = (mp.Ixx_cm + mp.Iyy_cm) / 2 / V;
    const Ia = Izz * Math.cos(psi) ** 2 + Idiam * Math.sin(psi) ** 2;
    return periodRocker(Ia, w.d, rho) / periodRocker(Izz, w.d, rho) - 1;
  }

  /* a small test piece: three slits to try the blade in (0.1, 0.2 and 0.3 mm per side) and a short blade */
  function couponMeshes(r = RACK) {
    const widths = [r.bladeT + 0.2, r.bladeT + 0.4, r.bladeT + 0.6];
    // three blocks side by side, each with its own slit
    const out = new Mesh();
    widths.forEach((w, i) => {
      const x0 = i * 21, sw = w / 2, cx = x0 + 10;
      const blk = [[x0, 0], [x0 + 20, 0], [x0 + 20, 12], [cx + sw, 12], [cx + sw, 6], [cx - sw, 6], [cx - sw, 12], [x0, 12]];
      out.append(prism(blk, 8, 0.4, 0.5));
    });
    const blade = bladeMesh(30, r);
    out.append(blade, 0, 16, 0);
    return { mesh: out, widths };
  }

  /* ------------------------------------------------------------------ the whole kit for a set of bodies */
  function kitParts(ids, opt = {}) {
    const set = designSet(ids, opt);
    if (set.error) return set;
    const r = RACK;
    const span = rackSpan(set.wheels.length, set.wheels.map((w) => w.p.Tc));
    const bladeLen = span + 2 * r.standT + 4;
    const parts = [];
    for (const w of set.wheels) parts.push({ name: 'wheel-' + w.body.id, mesh: w.mesh, count: 1, label: 'Swing Weight wheel ' + w.body.name + ' k=' + w.k.toFixed(4) + ' D=' + set.D + ' d=' + set.d });
    parts.push({ name: 'blade', mesh: bladeMesh(bladeLen), count: 1, label: 'Swing Weight knife blade ' + bladeLen + ' mm' });
    const slit = opt.slit || r.slitW;
    parts.push({ name: 'stand', mesh: standMesh(set.R, set.d, Object.assign({}, r, { slitW: slit })), count: 2, label: 'Swing Weight stand, slit ' + slit + ' mm' });
    parts.push({ name: 'coupon', mesh: couponMeshes().mesh, count: 1, optional: true, label: 'Swing Weight coupon: slits for the blade at 0.1, 0.2, 0.3 mm a side' });
    return Object.assign(set, { parts, span, bladeLen, slit });
  }

  /* ------------------------------------------------------------------ checks done on a mesh, the way the page does them */
  function edgeReport(mesh) {
    const key = (x, y, z) => x + ',' + y + ',' + z;
    const E = new Map();
    const t = mesh.t;
    let degenerate = 0;
    for (let i = 0; i < t.length; i += 9) {
      const v = [key(t[i], t[i + 1], t[i + 2]), key(t[i + 3], t[i + 4], t[i + 5]), key(t[i + 6], t[i + 7], t[i + 8])];
      if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) degenerate++;
      for (let k = 0; k < 3; k++) { const e = v[k] + '>' + v[(k + 1) % 3]; E.set(e, (E.get(e) || 0) + 1); }
    }
    let unmatched = 0, duplicated = 0;
    for (const [e, c] of E) {
      if (c > 1) duplicated++;
      const [a, b] = e.split('>');
      if (!E.has(b + '>' + a)) unmatched++;
    }
    return { closed: unmatched === 0 && duplicated === 0 && degenerate === 0, unmatched, duplicated, degenerate };
  }
  // steepest overhang (degrees from vertical) among faces that face down, are not flat and are not on the bed; flat ceilings are counted separately
  function overhang(mesh) {
    const t = mesh.t;
    let worst = 0, area = 0, ceiling = 0;
    for (let i = 0; i < t.length; i += 9) {
      const ux = t[i + 3] - t[i], uy = t[i + 4] - t[i + 1], uz = t[i + 5] - t[i + 2];
      const vx = t[i + 6] - t[i], vy = t[i + 7] - t[i + 1], vz = t[i + 8] - t[i + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l < 1e-12) continue;
      const nzn = nz / l, zc = (t[i + 2] + t[i + 5] + t[i + 8]) / 3;
      if (nzn >= -1e-6 || zc <= 0.001) continue;
      if (nzn < -0.9999) { ceiling += l / 2; continue; }
      const ov = Math.asin(Math.min(1, -nzn)) * 180 / Math.PI;   // 0 = a vertical wall, 90 = a flat ceiling
      if (ov > worst) worst = ov;
      area += l / 2;
    }
    return { worstDegFromVertical: worst, area, flatCeilingArea: ceiling };
  }

  /* ------------------------------------------------------------------ a deterministic generator for the ensembles */
  function rng(seed) {
    let s = seed >>> 0;
    return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function normal(r) { const u = Math.max(r(), 1e-12), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  return {
    G, PLA, BODIES, BODY, WHEEL_DEFAULTS, RACK, f32,
    sinCosTurns, Mesh, triangulate, massProps, bounds, stl,
    wheelMesh, wheelProps, quickProps, solveWheel,
    periodSmall, periodAmplitude, ellipticK, integratePendulum,
    bladeMesh, standMesh, standHeight, couponMeshes, prism, insetPolygon, clearanceAngle, rackSpan,
    edgeReport, overhang, rng, normal,
    ensemble, PRINT_SPREAD, separation, swingsApart, slotPolygon, bladeSection, yawLimit, yawPeriodChange, kitParts, EDGE_RADIUS, plateauRadius, feasibleVolumes, designSet, periodRocker, integrateRocker, measuredPeriod, printedPeriod,
  };
});
