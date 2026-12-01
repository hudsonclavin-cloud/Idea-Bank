// The ensemble behind the README's "over the printable box" sentences:  node sweep.mjs
// Sweeps a grid over the whole parameter box and reports the extremes found (not proofs).
import { createRequire } from 'node:module';
const B = createRequire(import.meta.url)('./boom.js');
const L = B.LIMITS;
const lin = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
let n = 0, marked = 0, maxLam = 0, minCantOverFree = Infinity, minCapOverCant = Infinity, over = 0, overCant = 0, minCantShare = Infinity, maxCantShare = 0, minFreeShare = Infinity, maxFreeShare = 0, minCapShare = Infinity, maxCapShare = 0, worst = {};
for (const R of lin(L.R[0], L.R[1], 8)) for (const t of lin(L.t[0], L.t[1], 7)) for (const Ln of lin(L.L[0], L.L[1], 7)) for (const g of [1.2, 2, 5, 10, 20, 30]) {
  const q = B.clampParams({ R, t, L: Ln, g }), st = B.stiffness(q), s = st.section;
  n++;
  if (st.shortTube) marked++;
  if (Ln / s.lam > maxLam) { maxLam = Ln / s.lam; worst.lam = JSON.stringify(q); }
  const cf = st.cantRaw / st.free; if (cf < minCantOverFree) { minCantOverFree = cf; worst.cf = JSON.stringify(q); }
  minCapOverCant = Math.min(minCapOverCant, st.cappedRaw / st.cantRaw);
  if (st.cappedOver) over++;
  if (st.cantOver) overCant++;
  const a = st.cant / st.closed, b = st.free / st.closed, c = st.capped / st.closed;
  minCantShare = Math.min(minCantShare, a); maxCantShare = Math.max(maxCantShare, a);
  minFreeShare = Math.min(minFreeShare, b); maxFreeShare = Math.max(maxFreeShare, b);
  minCapShare = Math.min(minCapShare, c); maxCapShare = Math.max(maxCapShare, c);
}
let nar = { maxLam: 0, minCF: Infinity, n: 0, minCap: Infinity, maxCap: 0, marked: 0 };
for (const R of lin(L.R[0], L.R[1], 8)) for (const t of lin(L.t[0], L.t[1], 7)) for (const Ln of lin(L.L[0], L.L[1], 7)) for (const g of [1.2, 2]) {
  const st = B.stiffness({ R, t, L: Ln, g }), s = st.section;
  nar.n++; if (st.shortTube) nar.marked++; nar.maxLam = Math.max(nar.maxLam, Ln / s.lam); nar.minCF = Math.min(nar.minCF, st.cantRaw / st.free);
  nar.minCap = Math.min(nar.minCap, st.capped / st.closed); nar.maxCap = Math.max(nar.maxCap, st.capped / st.closed);
}
console.log('narrow slits only (gap 1.2 or 2 mm,', nar.n, 'points): largest L/lambda', nar.maxLam.toFixed(2), '; smallest bare/free', nar.minCF.toFixed(1), '; beam-theory capped share of closed', (100 * nar.minCap).toFixed(1) + '% to ' + (100 * nar.maxCap).toFixed(1) + '% ; marked "at most" (L/R < ' + B.SHORT.LoverR + ' and L/lambda < ' + B.SHORT.LoverLam + '):', nar.marked, 'of', nar.n);
console.log('grid points:', n, '; marked "at most":', marked);
console.log('largest L/lambda found:', maxLam.toFixed(3), worst.lam);
console.log('smallest (bare-top slit)/(textbook free) found:', minCantOverFree.toFixed(1), worst.cf);
console.log('smallest capped/bare ratio found:', minCapOverCant.toFixed(2));
console.log('bare-top beam theory above closed tube at', overCant, 'points; capped above closed at', over, 'points (flagged, closed value used)');
console.log('share of closed tube: free', (100 * minFreeShare).toFixed(3) + '% to ' + (100 * maxFreeShare).toFixed(3) + '%;  bare top', (100 * minCantShare).toFixed(2) + '% to ' + (100 * maxCantShare).toFixed(1) + '%;  capped', (100 * minCapShare).toFixed(1) + '% to ' + (100 * maxCapShare).toFixed(1) + '%');
