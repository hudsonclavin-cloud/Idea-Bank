// Measurement helpers for the tests: they look only at samples, never at the model's formulas.
// An FFT, a band-passed analytic envelope, and the beat rate and modulation depth read off it.

export function fft(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (2 * Math.PI / len) * (inverse ? 1 : -1);
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

function pow2(n) { let p = 1; while (p < n) p <<= 1; return p; }

/* Envelope of the part of x between loHz and hiHz: band-pass in the frequency domain,
 * keep positive frequencies only (analytic signal), take the magnitude. */
export function bandEnvelope(x, sr, loHz, hiHz) {
  const n = pow2(x.length);
  const re = new Float64Array(n), im = new Float64Array(n);
  re.set(x);
  fft(re, im);
  for (let k = 0; k < n; k++) {
    const f = (k <= n / 2 ? k : k - n) * sr / n;
    const keep = f >= loHz && f <= hiHz;
    if (!keep) { re[k] = 0; im[k] = 0; } else { re[k] *= 2; im[k] *= 2; }
  }
  fft(re, im, true);
  const env = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) env[i] = Math.hypot(re[i], im[i]);
  return env;
}

/* Dominant frequency (Hz) of the envelope's fluctuation, from an FFT peak with parabolic
 * interpolation, using only the middle of the signal (away from the fades). */
export function envelopeRate(env, sr, trim) {
  const a = Math.round(trim * sr), b = env.length - a;
  const seg = env.slice(a, b);
  const mean = seg.reduce((s, v) => s + v, 0) / seg.length;
  const n = pow2(seg.length) * 2;
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < seg.length; i++) {
    const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (seg.length - 1));
    re[i] = (seg[i] - mean) * w;
  }
  fft(re, im);
  let best = 1, bv = -1;
  const mag = new Float64Array(n / 2);
  for (let k = 0; k < n / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
  for (let k = 1; k < n / 2 - 1; k++) if (mag[k] > bv) { bv = mag[k]; best = k; }
  const l = Math.log(mag[best - 1] + 1e-30), c = Math.log(mag[best] + 1e-30), r = Math.log(mag[best + 1] + 1e-30);
  const d = 0.5 * (l - r) / (l - 2 * c + r);
  return (best + d) * sr / n;
}

/* Modulation depth (max - min) / (max + min) of the envelope's middle section. */
export function envelopeDepth(env, sr, trim) {
  const a = Math.round(trim * sr), b = env.length - a;
  let hi = -Infinity, lo = Infinity;
  for (let i = a; i < b; i++) { if (env[i] > hi) hi = env[i]; if (env[i] < lo) lo = env[i]; }
  return (hi - lo) / (hi + lo);
}

export function peak(x) { let m = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > m) m = v; } return m; }
export function rms(x) { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / x.length); }

/* Magnitude of the DFT of x at one frequency (Goertzel-style direct sum), normalised so a
 * unit sine gives 1. Used to show there is no energy at a frequency. */
export function toneLevel(x, sr, hz) {
  let c = 0, s = 0;
  for (let i = 0; i < x.length; i++) { const ph = 2 * Math.PI * hz * i / sr; c += x[i] * Math.cos(ph); s += x[i] * Math.sin(ph); }
  return 2 * Math.hypot(c, s) / x.length;
}
