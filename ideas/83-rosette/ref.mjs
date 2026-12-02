// A reference simulator for the tests, written WITHOUT the chord formulas.
// It moves a point in a straight line, finds the wall exactly, and reflects the velocity about the
// wall's normal (v' = v - 2(v.n)n). It never uses the "every bounce moves the hit point round by
// pi - 2psi" fact that rosette.js is built on, so agreement between the two is evidence, not construction.
// Also holds a second, independent statement of the game's colour rule, used to score shots.

export function simulate(gems, psi, K, reach) {
  let px = 0;
  let py = -1;
  let dx = -Math.sin(psi); // the inward normal (0, 1) turned anticlockwise by psi
  let dy = Math.cos(psi);
  let s = 0; // arc length so far
  const bounces = [];
  const first = new Array(gems.length).fill(Infinity); // arc length of first touch
  const minDist = new Array(gems.length).fill(Infinity);
  let minCentre = Infinity;
  const segStats = (ax, ay, bx, by, s0) => {
    const ex = bx - ax;
    const ey = by - ay;
    const L2 = ex * ex + ey * ey;
    const L = Math.sqrt(L2);
    // distance from the centre of the table to this segment
    const u0 = L2 > 0 ? Math.max(0, Math.min(1, -(ax * ex + ay * ey) / L2)) : 0;
    minCentre = Math.min(minCentre, Math.hypot(ax + ex * u0, ay + ey * u0));
    for (let i = 0; i < gems.length; i++) {
      const qx = gems[i].x;
      const qy = gems[i].y;
      const u = L2 > 0 ? Math.max(0, Math.min(1, ((qx - ax) * ex + (qy - ay) * ey) / L2)) : 0;
      const d = Math.hypot(ax + ex * u - qx, ay + ey * u - qy);
      if (d < minDist[i]) minDist[i] = d;
      if (first[i] === Infinity && d <= reach && L2 > 0) {
        // exact entry: smaller root of |a + e u - q| = reach
        const fx = ax - qx;
        const fy = ay - qy;
        const A = L2;
        const B = 2 * (fx * ex + fy * ey);
        const C = fx * fx + fy * fy - reach * reach;
        const disc = Math.max(0, B * B - 4 * A * C);
        const u1 = (-B - Math.sqrt(disc)) / (2 * A);
        first[i] = s0 + Math.max(0, u1) * L;
      }
    }
  };
  while (bounces.length < K) {
    // exact distance to the wall along the current direction
    const pd = px * dx + py * dy;
    const t = -pd + Math.sqrt(Math.max(0, pd * pd - (px * px + py * py) + 1));
    const nx = px + dx * t;
    const ny = py + dy * t;
    segStats(px, py, nx, ny, s);
    s += t;
    const r = Math.hypot(nx, ny);
    px = nx / r;
    py = ny / r;
    // reflect about the normal, which is the position vector on the unit circle
    const dn = dx * px + dy * py;
    dx -= 2 * dn * px;
    dy -= 2 * dn * py;
    bounces.push({ x: px, y: py, s });
  }
  return { bounces, first, minDist, minCentre, length: s };
}

/**
 * The game's rule stated again, from a list of first-touch arc lengths (from `simulate`).
 *   - the earliest live gem touched sets Pip's colour;
 *   - the earliest live gem of another colour touched stops the shot there;
 *   - every live gem of Pip's colour touched before the stop pops, and takes its same-colour
 *     neighbours (centres within `link`) with it, transitively.
 * Returns the sorted list of gem indices that pop.
 */
export function popsByRule(gems, first, alive, link) {
  let a = -1;
  for (let i = 0; i < gems.length; i++) if (alive[i] && first[i] !== Infinity && (a < 0 || first[i] < first[a])) a = i;
  if (a < 0) return [];
  const colour = gems[a].c;
  let stop = Infinity;
  for (let i = 0; i < gems.length; i++) if (alive[i] && first[i] !== Infinity && gems[i].c !== colour) stop = Math.min(stop, first[i]);
  const popped = new Set();
  const queue = [];
  for (let i = 0; i < gems.length; i++) {
    if (alive[i] && gems[i].c === colour && first[i] !== Infinity && first[i] < stop) {
      popped.add(i);
      queue.push(i);
    }
  }
  while (queue.length) {
    const v = queue.pop();
    for (let w = 0; w < gems.length; w++) {
      if (!alive[w] || popped.has(w) || gems[w].c !== colour) continue;
      if (Math.hypot(gems[v].x - gems[w].x, gems[v].y - gems[w].y) <= link) {
        popped.add(w);
        queue.push(w);
      }
    }
  }
  return Array.from(popped).sort((x, y) => x - y);
}
