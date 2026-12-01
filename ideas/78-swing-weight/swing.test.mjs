// Tests for Swing Weight. Node built-ins only: node --test ideas/78-swing-weight/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { defaultFiles, DEFAULT_IDS } from './build.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const S = createRequire(import.meta.url)('./core.js');
const ALL = S.BODIES.map((b) => b.id);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b} (tol ${tol})`);
const rel = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b)), `${msg || ''} ${a} vs ${b} (rel tol ${tol})`);

// Read a binary STL exactly as a slicer would: float32 corners, merged only when bit-identical.
function readStl(bytes) {
  const buf = Buffer.from(bytes);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const n = dv.getUint32(80, true);
  assert.equal(buf.byteLength, 84 + 50 * n, 'file length matches the triangle count');
  const ids = new Map(), V = [], faces = [], normals = [];
  let o = 84;
  for (let i = 0; i < n; i++) {
    normals.push([dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)]);
    o += 12;
    const f = [];
    for (let k = 0; k < 3; k++) {
      const p = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)];
      o += 12;
      const key = p.join(',');
      let id = ids.get(key);
      if (id === undefined) { id = V.length; V.push(p); ids.set(key, id); }
      f.push(id);
    }
    o += 2;
    faces.push(f);
  }
  return { V, faces, normals, header: buf.subarray(0, 80).toString('latin1') };
}
function solid({ V, faces }) {
  const E = new Map();
  let degenerate = 0, vol = 0;
  for (const f of faces) {
    if (f[0] === f[1] || f[1] === f[2] || f[0] === f[2]) degenerate++;
    for (let k = 0; k < 3; k++) { const key = f[k] + ',' + f[(k + 1) % 3]; E.set(key, (E.get(key) || 0) + 1); }
    const [a, b, c] = f.map((i) => V[i]);
    vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  let bad = 0;
  for (const [e, c] of E) { const [a, b] = e.split(','); if (c !== 1 || E.get(b + ',' + a) !== 1) bad++; }
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of V) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  return { closed: bad === 0 && degenerate === 0, volume: vol, lo, hi };
}
function meshOf(t) { const m = new S.Mesh(); m.t = Array.from(t); return m; }

/* ------------------------------------------------------------------ the building blocks */

test('deterministic sine and cosine agree with Math to 1e-14 and are exact at quarter turns', () => {
  let worst = 0;
  for (let i = -2000; i <= 2000; i++) {
    const t = i / 997;
    const [s, c] = S.sinCosTurns(t);
    worst = Math.max(worst, Math.abs(s - Math.sin(2 * Math.PI * t)), Math.abs(c - Math.cos(2 * Math.PI * t)));
  }
  assert.ok(worst < 1e-14, 'worst ' + worst);
  const q = (t) => S.sinCosTurns(t).map((x) => Math.round(x * 1e15) / 1e15 + 0);
  assert.deepEqual(q(0), [0, 1]);
  assert.deepEqual(q(0.25), [1, 0]);
  assert.deepEqual(q(0.5), [0, -1]);
});

test('ear clipping covers exactly the polygon: convex, concave and with a hole', () => {
  const area = (tris) => tris.reduce((a, [p, q, r]) => a + Math.abs((q.x - p.x) * (r.y - p.y) - (r.x - p.x) * (q.y - p.y)) / 2, 0);
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.ok(Math.abs(area(S.triangulate(sq)) - 100) < 1e-9);
  const stand = [[-35, 0], [35, 0], [13, 30], [1.7, 30], [1.7, 24], [-1.7, 24], [-1.7, 30], [-13, 30]];
  const exact = Math.abs(stand.reduce((a, p, i) => { const q = stand[(i + 1) % stand.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  assert.ok(Math.abs(area(S.triangulate(stand)) - exact) < 1e-9);
  // a 48-gon with the slot hole, as in the wheel
  const ring = Array.from({ length: 48 }, (_, i) => { const [s, c] = S.sinCosTurns(i / 48); return [12 * c, 12 * s]; });
  const hole = [[-6.9, -4.2], [6.9, -4.2], [2.5, 8], [-2.5, 8]];
  const polyA = (p) => Math.abs(p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
  assert.ok(Math.abs(area(S.triangulate(ring, [hole])) - (polyA(ring) - polyA(hole))) < 1e-9);
});

test('mass properties of a box and of a regular prism match closed forms', () => {
  const m = new S.Mesh();
  const [a, b, c] = [4, 6, 10], x0 = 3, y0 = -2, z0 = 1;
  const v = (i, j, k) => [x0 + i * a, y0 + j * b, z0 + k * c];
  m.quad(v(0, 0, 0), v(0, 1, 0), v(1, 1, 0), v(1, 0, 0));
  m.quad(v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1));
  m.quad(v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1));
  m.quad(v(0, 1, 0), v(0, 1, 1), v(1, 1, 1), v(1, 1, 0));
  m.quad(v(0, 0, 0), v(0, 0, 1), v(0, 1, 1), v(0, 1, 0));
  m.quad(v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1));
  const mp = S.massProps(m);
  rel(mp.volume, a * b * c, 1e-12);
  near(mp.centroid[0], x0 + a / 2, 1e-9); near(mp.centroid[1], y0 + b / 2, 1e-9); near(mp.centroid[2], z0 + c / 2, 1e-9);
  rel(mp.Izz_cm, (a * b * c * (a * a + b * b)) / 12, 1e-12);
});

/* ------------------------------------------------------------------ the wheel */

const grid = [];
for (const D of [46, 52, 56]) for (const d of [5, 8, 10]) grid.push([D, d]);

test('the closed form for a wheel (the solver\'s) agrees with its mesh to a few parts in a million', () => {
  const r = S.rng(5);
  for (let i = 0; i < 12; i++) {
    const p = { R: 22 + 4 * r(), Rp: 12 + 3 * r(), Tc: 8 + 14 * r(), b: 0.05 + 3 * r(), te: 2 + r(), n: 6 + Math.floor(8 * r()), N: [24, 36, 48][i % 3] };
    const d = 5 + 4 * r();
    const w = S.wheelProps(p, d);
    const q = S.quickProps(Object.assign({}, w.p, { ceilFixed: w.p.ceilY }), d);
    rel(q.volume, w.mp.volume, 5e-6, 'volume');
    rel(q.k, w.k, 5e-6, 'k');
    near(q.cy, w.mp.centroid[1], 1e-5, 'centre of mass');
  }
});

test('an independent point-by-point integral of the wheel gives the same moment about the knife edge', () => {
  // no triangles, no closed form: sample the solid on a 0.15 mm grid from its definition and add up m r^2 about the knife edge
  const set = S.designSet(['earth'], { D: 52, d: 10 });
  const w = set.wheels[0], p = w.p, h = 0.15;
  const apothem = Math.cos(Math.PI / p.N), sector = (2 * Math.PI) / p.N;
  const unitRho = (th) => { const loc = ((th % sector) + sector) % sector; return apothem / Math.cos(loc - sector / 2); };
  const dr = (p.R - p.Rp) / p.n;
  const Hs = []; for (let i = 1; i <= p.n; i++) Hs.push(i === p.n ? p.te : Math.max(p.te, p.te + (p.Tc - p.te) * (1 - Math.pow(i / p.n, p.b))));
  let V = 0, Iy = 0, M1 = 0, Ip = 0;
  for (let x = -p.R - 1; x <= p.R + 1; x += h) {
    for (let y = -p.R - 1; y <= p.R + 1; y += h) {
      const xs = x + h / 2, ys = y + h / 2;
      if (ys < p.ceilY && ys > p.ceilY - p.slotH && Math.abs(xs) < p.slotTop / 2 + ((p.slotBot - p.slotTop) / 2) * ((p.ceilY - ys) / p.slotH)) continue;
      const dist = Math.hypot(xs, ys); if (dist === 0) continue;
      const s = dist / unitRho(Math.atan2(ys, xs));
      if (s > p.R) continue;
      let hgt;
      if (s <= p.Rp) hgt = p.Tc; else hgt = Hs[Math.min(p.n - 1, Math.ceil((s - p.Rp) / dr - 1e-12) - 1)];
      if (s > p.R - p.chamfer) hgt -= (p.chamferH * (s - (p.R - p.chamfer))) / p.chamfer;
      const dv = hgt * h * h;
      V += dv; M1 += dv * ys; Ip += dv * (xs * xs + (ys - p.ceilY) * (ys - p.ceilY));
    }
  }
  const cy = M1 / V;
  rel(V, w.mp.volume, 3e-3, 'volume by sampling');
  near(p.ceilY - cy, w.d, 0.02, 'distance from the ceiling to the centre of mass by sampling');
  const IpMesh = w.mp.Izz_cm + w.mp.volume * w.d * w.d;
  rel(Ip, IpMesh, 4e-3, 'moment about the knife edge by sampling');
  void Iy;
});

test('every wheel of every set is a closed solid on the bed, with no overhang past 45 degrees and no flat ceiling', () => {
  let n = 0;
  for (const [D, d] of grid) {
    const set = S.designSet(ALL, { D, d });
    assert.ok(!set.error, `D=${D} d=${d}: ${set.error}`);   // an earlier version excused 46 mm with 10 mm here; the excuse was never exercised and was false
    for (const w of set.wheels) {
      n++;
      const bytes = S.stl(w.mesh, 'x');
      const sol = solid(readStl(bytes));
      assert.ok(sol.closed, `${w.body.id} D=${D} d=${d} closed`);
      assert.ok(sol.volume > 0, 'positive volume');
      near(sol.lo[2], 0, 1e-9, 'sits on the bed'); assert.ok(sol.hi[0] - sol.lo[0] <= D + 1e-3 && sol.hi[2] - sol.lo[2] <= 26.001, 'size');
      const ov = S.overhang(w.mesh);
      assert.ok(ov.worstDegFromVertical <= 45, `overhang ${ov.worstDegFromVertical}`);
      near(ov.flatCeilingArea, 0, 1e-9, 'no bridges');
      assert.ok(w.p.Tc <= 26.0001);
    }
  }
  assert.ok(n >= 60);
});

test('every wheel has the published k when its own mesh is integrated, and a set has equal mass', () => {
  for (const [D, d] of [[52, 10], [48, 6], [46, 5], [56, 10]]) {
    const set = S.designSet(ALL, { D, d });
    assert.ok(!set.error, set.error);
    for (const w of set.wheels) {
      near(w.k, w.body.k, 2e-6, `${w.body.id} k`);
      near(w.d, d, 2e-5, 'knife edge height above the centre of mass');
      near(w.cx, 0, 1e-9, 'centre of mass on the symmetry line');
      rel(w.mp.volume, set.volume, 2e-6, 'equal volume');
      assert.ok(w.p.Tc <= 26 && w.p.te >= 2 && w.p.chamfer === 0.4);
    }
  }
});

test('every diameter and knife height the page offers gives a set of all eight worlds, and a smaller k is always a shorter period', () => {
  const APP = fs.readFileSync(path.join(HERE, 'app.js'), 'utf8');
  const menu = (name) => JSON.parse(new RegExp('var ' + name + ' = (\\[[^\\]]*\\]);').exec(APP)[1]);
  const DIAMS = menu('DIAMS'), PIVOTS = menu('PIVOTS');
  assert.equal(DIAMS.length * PIVOTS.length, 36);
  let worst = 0;
  for (const D of DIAMS) for (const d of PIVOTS) {
    const set = S.designSet(ALL, { D, d });
    assert.ok(!set.error, `D=${D} d=${d}: ${set.error}`);
    assert.equal(set.wheels.length, ALL.length);
    worst = Math.max(worst, ...set.wheels.map((w) => w.p.Tc));
    const T = set.wheels.map((w) => S.periodRocker(w.k * w.p.R * w.p.R, w.d, S.EDGE_RADIUS));
    for (let i = 1; i < T.length; i++) assert.ok(T[i] > T[i - 1], `${set.wheels[i].body.id} slower than ${set.wheels[i - 1].body.id} at D=${D} d=${d}`);
  }
  assert.ok(worst <= 26 + 1e-9, 'the tallest hub in any of the 36 sets is within the solver limit: ' + worst);
  assert.equal(worst.toFixed(1), '19.3');
  const odd = S.designSet(ALL, { D: 46, d: 10 });     // the combination an earlier README called unreachable
  assert.equal(odd.volume, 10800); assert.equal(Math.max(...odd.wheels.map((w) => w.p.Tc)).toFixed(1), '17.0');
});

test('walls: the thinnest wall of any wheel, stand or blade is at least 0.8 mm', () => {
  for (const [D, d] of grid) {
    const set = S.designSet(ALL, { D, d });
    assert.ok(!set.error, `D=${D} d=${d}`);
    for (const w of set.wheels) {
      const far = Math.max(...S.slotPolygon(w.p, w.p.ceilY).map(([x, y]) => Math.hypot(x, y)));
      assert.ok(w.p.Rp - far >= 2.5, `hub wall ${w.p.Rp - far}`);
      assert.ok(w.p.te >= 2 && w.p.slotTop > 0);
      const top = w.p.Tc - 0;      // the slot runs through the whole hub: its walls are as tall as the hub is thick
      assert.ok(top >= 3);
    }
  }
  assert.ok(S.RACK.standTop / 2 - S.RACK.slitW / 2 >= 10 && S.RACK.bladeT >= 3);
});

/* ------------------------------------------------------------------ the pendulum */

test('the rocking model reduces to the textbook pendulum and the elliptic-integral period', () => {
  const kR2 = 190, d = 7;
  const T0 = 2 * Math.PI * Math.sqrt((kR2 + d * d) / (S.G * d));
  rel(S.periodRocker(kR2, d, 0), T0, 1e-12);
  rel(S.periodSmall(kR2, d), T0, 1e-12);
  // exact large-amplitude period by integrating the equation, against 2K(sin(theta0/2))/pi
  for (const deg of [10, 20, 40]) {
    const th0 = (deg * Math.PI) / 180;
    const T = S.measuredPeriod(kR2, d, 0, th0, 6);
    rel(T, S.periodAmplitude(kR2, d, th0), 2e-5, `period at ${deg} degrees`);
  }
  // an elliptic integral sanity check: K(0) = pi/2, K(0.5) = 1.8540746773013719
  near(S.ellipticK(0), Math.PI / 2, 1e-15); near(S.ellipticK(0.5), 1.8540746773013719, 1e-13);
});

test('a flat ceiling rolling on a knife edge of radius rho: the formula, the integration, and a finite-difference model of the geometry agree', () => {
  const kR2 = 205, d = 8, rho = 0.3;
  const formula = S.periodRocker(kR2, d, rho);
  rel(S.measuredPeriod(kR2, d, rho, 0.002, 8), formula, 1e-5, 'integration against formula');
  // the geometry again, built by moving a plane round a circle (no algebra): centre of mass of the body for contact angle th
  const pos = (th) => {
    const T = [rho * Math.sin(th), rho * Math.cos(th)], n = [Math.sin(th), Math.cos(th)], tg = [Math.cos(th), -Math.sin(th)];
    const s = -rho * th;                              // rolling without slipping: the contact point has moved rho*th along the plane
    return [T[0] + s * tg[0] - d * n[0], T[1] + s * tg[1] - d * n[1]];
  };
  const h = 1e-4;
  const y = (th) => pos(th)[1];
  const Vpp = (y(h) - 2 * y(0) + y(-h)) / (h * h);                 // per unit mass and g
  const v = (th) => { const a = pos(th + h), b = pos(th - h); return [(a[0] - b[0]) / (2 * h), (a[1] - b[1]) / (2 * h)]; };
  const sp = v(0.0), Mpp = kR2 + sp[0] * sp[0] + sp[1] * sp[1];
  const w2 = (S.G * Vpp) / Mpp;
  rel(2 * Math.PI / Math.sqrt(w2), formula, 2e-4, 'period from the finite-difference geometry');
});

test('a wheel with a smaller k always swings faster, in every set', () => {
  for (const [D, d] of grid) {
    const set = S.designSet(ALL, { D, d });
    assert.ok(!set.error, `D=${D} d=${d}`);
    const T = set.wheels.map((w) => S.periodRocker(w.k * w.p.R * w.p.R, w.d, S.EDGE_RADIUS));
    for (let i = 1; i < T.length; i++) assert.ok(T[i] > T[i - 1], `${set.wheels[i].body.id} slower than ${set.wheels[i - 1].body.id} at D=${D} d=${d}`);
  }
});

test('the default set: the periods and the spread quoted in the README', () => {
  const set = S.designSet(DEFAULT_IDS, { D: 52, d: 10 });
  const T = set.wheels.map((w) => S.periodRocker(w.k * w.p.R * w.p.R, w.d, S.EDGE_RADIUS));
  assert.deepEqual(T.map((t) => (t * 1000).toFixed(1)), ['349.3', '356.5', '368.6', '379.0']);
  rel(T[3] / T[0], 1.0853, 5e-4);
  // released together, the wheels are half a swing apart after about this many swings of the faster
  near(S.swingsApart(T[0], T[3], 0.5), 6.36, 0.02);
});

test('print variation: with no errors the ensemble keeps every order, and it is deterministic', () => {
  const set = S.designSet(DEFAULT_IDS, { D: 52, d: 10 });
  const zero = { sxy: 0, sz: 0, sdc: 0, rho: 0.25, srho: 0, srhoLocal: 0, yaw: 0 };
  const e0 = S.ensemble(set, 20, 3, zero);
  e0.pairs.forEach((p) => assert.equal(p.share, 1));
  e0.relSpread.forEach((x) => assert.ok(x < 1e-12));
  const a = S.ensemble(set, 200, 7), b = S.ensemble(set, 200, 7);
  assert.deepEqual(a, b);
  a.pairs.forEach((p) => assert.ok(p.share >= 0.95));
  // zero error reproduces the nominal period exactly
  set.wheels.forEach((w) => { const q = S.printedPeriod(w, { eps: 0, ez: 0, dc: 0 }); rel(q.T, S.periodRocker(w.k * w.p.R * w.p.R, w.d, S.EDGE_RADIUS), 5e-7); near(q.k, w.k, 1e-6, 'k'); });
});

test('an outline that grows by eps moves the slot ceiling DOWN by eps: printedPeriod matches a wheel actually built with the offset outlines', () => {
  // build the offset wheel with the mesh code (rim and plateau out by eps, the slot hole narrower by 2 eps in width and height,
  // its ceiling down by eps) and read its period off its own triangles; the first version had the ceiling moving UP
  const set = S.designSet(DEFAULT_IDS, { D: 52, d: 10 });
  for (const w of set.wheels) {
    const p = w.p, T0 = S.periodRocker(w.k * p.R * p.R, w.d, S.EDGE_RADIUS);
    const shift = {};
    for (const [eps, dc] of [[0.2, 0], [-0.2, 0], [0.1, 0.15], [-0.1, -0.15]]) {
      const q = Object.assign({}, p, { R: p.R + eps, Rp: p.Rp + eps, slotTop: p.slotTop - 2 * eps, slotBot: p.slotBot - 2 * eps, slotH: p.slotH - 2 * eps, ceilY: p.ceilY - eps + dc });
      const mp = S.massProps(S.wheelMesh(q));
      const Tm = S.periodRocker(mp.Izz_cm / mp.volume, q.ceilY - mp.centroid[1], S.EDGE_RADIUS);
      const Tp = S.printedPeriod(w, { eps, ez: 0, dc }).T;
      rel(Tp, Tm, 1e-5, `${w.body.id} eps=${eps} dc=${dc}`);
      shift[eps + '/' + dc] = Tp / T0 - 1;
    }
    // +0.2 mm everywhere lengthens the period by 0.6% to 0.8% (the first version said it shortened it by 0.1% to 0.2%)
    assert.ok(shift['0.2/0'] > 0.005 && shift['0.2/0'] < 0.009, `${w.body.id} ${shift['0.2/0']}`);
    assert.ok(shift['-0.2/0'] < -0.004 && shift['-0.2/0'] > -0.009);
  }
});

test('published separation and swing counting', () => {
  const m = S.BODY.mercury, e = S.BODY.earth, ball = S.BODY.ball;
  assert.ok(S.separation(m, e) < 1, 'Mercury and Earth are within one standard error of each other');
  assert.ok(S.separation(S.BODY.ganymede, S.BODY.moon) > 20);
  assert.ok(Number.isFinite(S.separation(ball, ball)));
  near(S.swingsApart(1, 1.1, 0.5), 5.5, 1e-9);
  const bodies = S.BODIES.map((b) => b.k);
  assert.deepEqual(bodies, bodies.slice().sort((a, b) => a - b), 'bodies listed in order of k');
  S.BODIES.forEach((b) => assert.ok(b.src.length > 20 && b.sigma >= 0));
  assert.deepEqual(S.BODIES.filter((b) => b.sigmaAssumed).map((b) => b.id), ['earth'], 'only Earth\'s error bar is a placeholder');
  assert.match(S.BODY.moon.src, /pre-GRAIL/); assert.match(S.BODY.mars.src, /Baland et al\. 2020/);
});

/* ------------------------------------------------------------------ the rack, the STL and the committed files */

test('knife blade, stand and coupon are closed solids that sit on the bed, with no overhang past 45 degrees', () => {
  const pieces = [];
  for (const [D, d] of [[46, 5], [52, 8], [56, 10]]) {
    pieces.push(['stand', S.standMesh(D / 2, d)]);
    for (const slit of [3.2, 3.6]) pieces.push(['stand slit ' + slit, S.standMesh(D / 2, d, Object.assign({}, S.RACK, { slitW: slit }))]);
  }
  for (const len of [60, 98, 176]) pieces.push(['blade', S.bladeMesh(len)]);
  pieces.push(['coupon', S.couponMeshes().mesh]);
  for (const [name, m] of pieces) {
    const sol = solid(readStl(S.stl(m, name)));
    assert.ok(sol.closed, name + ' closed'); assert.ok(sol.volume > 0);
    near(sol.lo[2], 0, 1e-9, name + ' on the bed');
    assert.ok(sol.hi.every((x, k) => x - sol.lo[k] <= 180), name + ' fits');
    const ov = S.overhang(m);
    assert.ok(ov.worstDegFromVertical <= 45, `${name} overhang ${ov.worstDegFromVertical}`);
    near(ov.flatCeilingArea, 0, 1e-9, name + ' has no bridge');
  }
});

test('the blade, the stand slit and the slot: clearances from the fit table, and the swing the slot allows', () => {
  const r = S.RACK;
  near(r.slitW - r.bladeT, 0.4, 1e-9, 'slit: 0.2 mm a side is a snug fit (0.15 to 0.25)');
  const set = S.designSet(DEFAULT_IDS, { D: 52, d: 10 }), p = set.wheels[0].p;
  assert.ok((p.slotTop - r.bladeT) / 2 >= 0.5, 'blade to slot wall at the ceiling: rotating fit, 0.5 mm or more a side');
  assert.ok(p.slotH - r.bladeH >= 0.5, 'blade to slot floor');
  // brute force, with the real polygons: rotate the blade section about its apex and find the first angle where any corner of it,
  // or any point along its sides, is within 0.3 mm of the slot's boundary (distance computed point to segment, not by the code's own shortcut)
  const slot = S.slotPolygon(p, 0), sec = S.bladeSection(r);
  const segDist = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy); };
  const polyContains = (px, py, poly) => { let w = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > py) !== (b[1] > py) && px < ((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0]) w = !w; } return w; };
  let hit = null;
  outer: for (let a = 0; a < 60; a += 0.05) {
    for (const sgn of [1, -1]) {
      const th = (sgn * a * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
      for (let i = 0; i < sec.length; i++) {
        const A = sec[i], B = sec[(i + 1) % sec.length];
        for (let u = 0; u <= 1; u += 0.1) {
          const x = A[0] + u * (B[0] - A[0]), y = A[1] + u * (B[1] - A[1]);
          const xr = x * c + y * sn, yr = -x * sn + y * c;
          if (yr > 1e-9) { hit = a; break outer; }
          if (yr > -1e-6) continue;                       // the apex itself, resting on the ceiling
          let dmin = Infinity;
          for (const k of [0, 1, 3]) dmin = Math.min(dmin, segDist(xr, yr, slot[k], slot[(k + 1) % slot.length]));   // floor and the two walls, not the ceiling
          if (!polyContains(xr, yr, slot) || dmin < 0.3 - 0.05) { hit = a; break outer; }
        }
      }
    }
  }
  near(S.clearanceAngle(p), hit, 0.4, 'angle from the code against the brute-force scan');
  assert.ok(hit >= 20, 'at least 20 degrees each way before the slot is within 0.25 mm of the blade: ' + hit);
  // the page offers start angles to 20 degrees
});

test('a blade long enough for six of the thickest wheels still fits a 180 mm bed', () => {
  let worst = 0;
  for (const [D, d] of grid) {
    for (const ids of [['ganymede', 'earth', 'mercury', 'titan', 'callisto', 'mars'], ALL.slice(0, 6)]) {
      const kit = S.kitParts(ids, { D, d });
      if (kit.error) continue;
      worst = Math.max(worst, kit.bladeLen);
      kit.parts.forEach((pt) => { const b = S.bounds(pt.mesh); assert.ok(b.size.every((x) => x <= 180), pt.name); });
    }
  }
  assert.ok(worst <= 176, 'longest blade ' + worst);
});

test('the committed STL files are byte-identical to what the code makes', () => {
  for (const [name, bytes] of Object.entries(defaultFiles())) {
    const onDisk = fs.readFileSync(path.join(HERE, name));
    assert.ok(Buffer.compare(onDisk, bytes) === 0, name + ' differs from the regenerated file');
    const parsed = readStl(onDisk);
    assert.ok(solid(parsed).closed, name + ' closed');
  }
});

test('the STL writer: header, counts, unit normals that agree with the winding, float32 coordinates', () => {
  const m = S.wheelMesh({});
  const bytes = S.stl(m, 'Swing Weight test');
  const r = readStl(bytes);
  assert.equal(r.faces.length, m.count);
  assert.ok(r.header.startsWith('Swing Weight test'));
  for (let i = 0; i < r.faces.length; i += 37) {
    const [a, b, c] = r.faces[i].map((j) => r.V[j]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    const n0 = r.normals[i];
    near(Math.hypot(...n0), 1, 1e-6, 'unit normal');
    near((n[0] * n0[0] + n[1] * n0[1] + n[2] * n0[2]) / l, 1, 1e-5, 'normal follows the winding');
  }
  // coordinates are float32
  for (const p of r.V.slice(0, 50)) for (const x of p) assert.equal(Math.fround(x), x);
});
