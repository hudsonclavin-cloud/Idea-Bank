// The flash analyser used by browser.mjs, kept separate so it can be tested on signals whose answer is known.
// Input: a series of relative luminance (0..1, sRGB-linearised) sampled at a fixed frame rate, for one region of
// the screen. Output: how many flashes occur in the worst rolling second.
//
// Definition used (a stand-in for the "general flash" of WCAG's three-flashes rule, in the relative-luminance form
// of its older drafts): a transition is a swing of at least `thr` (default 0.1, i.e. 10% of the maximum relative
// luminance) between successive turning points of the series, where the darker end is below `darkerBelow` (0.8);
// a flash is a pair of opposing transitions. Counting is deliberately conservative: flashes in a window =
// ceil(transitions / 2), so a lone transition counts as one.

/** Turning points of a series, keeping only swings of at least thr. Returns [{i, v}]. */
export function turningPoints(series, thr) {
  if (!series.length) return [];
  const pts = [{ i: 0, v: series[0] }];
  let dir = 0; // +1 rising, -1 falling, 0 not yet known
  let ext = { i: 0, v: series[0] }; // the most extreme value seen since the last kept point, in the current direction
  for (let i = 1; i < series.length; i++) {
    const v = series[i];
    if (dir === 0) {
      if (v - pts[0].v >= thr) {
        dir = 1;
        ext = { i, v };
      } else if (pts[0].v - v >= thr) {
        dir = -1;
        ext = { i, v };
      }
    } else if (dir === 1) {
      if (v > ext.v) ext = { i, v };
      else if (ext.v - v >= thr) {
        pts.push(ext);
        dir = -1;
        ext = { i, v };
      }
    } else {
      if (v < ext.v) ext = { i, v };
      else if (v - ext.v >= thr) {
        pts.push(ext);
        dir = 1;
        ext = { i, v };
      }
    }
  }
  if (dir !== 0) pts.push(ext);
  return pts;
}

/** The worst rolling second: {flashes, swing} where swing is the biggest luminance change between turning points. */
export function worstSecond(series, fps, opts) {
  const o = Object.assign({ thr: 0.1, darkerBelow: 0.8 }, opts || {});
  const pts = turningPoints(series, o.thr);
  const trans = []; // transition end times (in frames)
  let swing = 0;
  for (let k = 1; k < pts.length; k++) {
    const lo = Math.min(pts[k - 1].v, pts[k].v);
    swing = Math.max(swing, Math.abs(pts[k].v - pts[k - 1].v));
    if (lo < o.darkerBelow) trans.push(pts[k].i);
  }
  let worst = 0;
  let j = 0;
  for (let i = 0; i < trans.length; i++) {
    while (trans[i] - trans[j] >= fps) j++; // window: fewer than `fps` frames wide, i.e. under one second
    worst = Math.max(worst, Math.ceil((i - j + 1) / 2));
  }
  return { flashes: worst, swing, transitions: trans.length };
}

/** frames[t][r] = luminance of region r at frame t. Returns the worst region's result and its index. */
export function worstRegion(frames, fps, opts) {
  const nR = frames[0].length;
  let worst = { flashes: -1, swing: 0, transitions: 0, region: -1 };
  let swingMax = 0;
  for (let r = 0; r < nR; r++) {
    const res = worstSecond(
      frames.map((f) => f[r]),
      fps,
      opts,
    );
    swingMax = Math.max(swingMax, res.swing);
    if (res.flashes > worst.flashes) worst = { ...res, region: r };
  }
  worst.swingMax = swingMax;
  return worst;
}

/** The biggest max-minus-min of a series inside any window under one second: how far a region's brightness moves in a second. */
export function widestRange(series, fps) {
  let best = 0;
  const W = fps;
  for (let i = 0; i + 1 < series.length; i += 3) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = i; j < Math.min(series.length, i + W); j++) {
      lo = Math.min(lo, series[j]);
      hi = Math.max(hi, series[j]);
    }
    best = Math.max(best, hi - lo);
  }
  return best;
}
