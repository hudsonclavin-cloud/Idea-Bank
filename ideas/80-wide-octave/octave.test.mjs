// Tests for the pure module. Two kinds of evidence:
//  (1) algebra checked against an independent numeric search (bisection on the partial list);
//  (2) rendering to samples and measuring beats from the samples alone (measure.mjs knows no formulas).
// Run: node --test ideas/80-wide-octave/octave.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { bandEnvelope, envelopeRate, envelopeDepth, peak, rms, toneLevel } from './measure.mjs';
const W = createRequire(import.meta.url)('./octave.js');

const SR = 12000;
const SECONDS = 10.9;   // 130,800 samples, inside a 2^17 FFT

/* Isolate pair k of a rendered signal and measure its beat rate and depth from samples. */
function measurePair(sp, k) {
  const pr = W.pairs(sp).find((x) => x.k === k);
  const x = W.render(sp, SR, SECONDS);
  const F = W.spec(sp).F;
  const lo = Math.min(pr.fa, pr.fb) - 0.3 * F, hi = Math.max(pr.fa, pr.fb) + 0.3 * F;
  const env = bandEnvelope(x, SR, lo, hi);
  return { pr, rate: envelopeRate(env, SR, 0.5), depth: envelopeDepth(env, SR, 0.5) };
}

/* Independent root finder: the offset at which two actual partial frequencies coincide. */
function bisectNull(p, q, k, F, B1, B2) {
  const gap = (c) => {
    const fa = W.partialFreq(F, B1, k * p);
    const F2 = F * (p / q) * Math.pow(2, c / 1200);
    return W.partialFreq(F2, B2, k * q) - fa;
  };
  let lo = -1500, hi = 1500;
  assert.ok(gap(lo) < 0 && gap(hi) > 0, 'bracketed');
  for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (gap(m) < 0) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

test('stiff string: B = 0 is exact harmonics, the lowest partial is F, stiffness only raises partials', () => {
  for (const F of [110, 261.63, 440]) {
    for (let n = 1; n <= 8; n++) assert.ok(Math.abs(W.partialFreq(F, 0, n) - n * F) < 1e-9);
    assert.ok(Math.abs(W.partialFreq(F, 0.004, 1) - F) < 1e-9, 'partial 1 is the nominal pitch');
    for (let n = 2; n <= 8; n++) {
      assert.ok(W.partialFreq(F, 0.004, n) > n * F);
      assert.ok(W.partialFreq(F, 0.008, n) > W.partialFreq(F, 0.004, n));
    }
  }
});

test('the closed-form null equals a bisection on the actual partial frequencies, for several intervals', () => {
  let cases = 0;
  for (const [p, q] of [[2, 1], [3, 1], [3, 2], [4, 3], [5, 4]]) {
    for (const B of [0, 0.0004, 0.002, 0.01]) {
      for (const ratio of [1, 2, 4]) {
        for (const k of [1, 2, 3]) {
          const B2 = B * ratio;
          const closed = W.nullCents(p, q, k, B, B2);
          const found = bisectNull(p, q, k, 261.63, B, B2);
          assert.ok(Math.abs(closed - found) < 1e-6, `p=${p} q=${q} B=${B} x${ratio} k=${k}: ${closed} vs ${found}`);
          cases++;
        }
      }
    }
  }
  assert.equal(cases, 5 * 4 * 3 * 3);
});

test('an ideal string needs no stretch at any pair, and the stretch grows with stiffness and with k', () => {
  for (const [p, q] of [[2, 1], [3, 2], [5, 4]]) for (let k = 1; k <= 4; k++) assert.equal(W.nullCents(p, q, k, 0, 0), 0);
  for (let k = 1; k <= 4; k++) {
    assert.ok(W.nullCents(2, 1, k, 0.004, 0.004) > W.nullCents(2, 1, k, 0.002, 0.002));
    if (k > 1) assert.ok(W.nullCents(2, 1, k, 0.002, 0.002) > W.nullCents(2, 1, k - 1, 0.002, 0.002));
  }
  // small-B rule of thumb quoted in the README: about 2600 * B * k^2 cents for the 2:1 pair
  const c = W.nullCents(2, 1, 1, 0.0004, 0.0004);
  assert.ok(Math.abs(c - 2597 * 0.0004) / c < 0.01, `got ${c}`);
  assert.ok(Math.abs(W.nullCents(2, 1, 1, 0.002, 0.002) - 5.17) < 0.01);
});

test('the 2:1 pair\'s null is above 2:1 for any B > 0 and does not depend on the upper string (its lowest partial defines its pitch)', () => {
  for (const B of [0.0001, 0.001, 0.01, 0.05]) {
    const base = W.nullCents(2, 1, 1, B, B);
    assert.ok(base > 0);
    for (const B2 of [0, 0.5 * B, 2 * B, 8 * B, 0.05]) assert.equal(W.nullCents(2, 1, 1, B, B2), base);
  }
});

test('rendered audio: the beat rate measured from samples equals the gap between the two partials', () => {
  const cases = [
    { F: 261.63, B: 0.002, cents: 0 }, { F: 261.63, B: 0.002, cents: 9 }, { F: 110, B: 0.004, cents: 0 },
    { F: 440, B: 0.001, cents: -6 }, { F: 130.81, B: 0.006, cents: 4 }, { F: 220, B: 0, cents: 8 },
    { F: 220, B: 0.003, cents: 12, stiffRatio: 2 },
  ];
  for (const c of cases) {
    const m = measurePair(Object.assign({ N: 2 }, c), 1);
    assert.ok(m.pr.hz > 0.5, 'case chosen to beat audibly');
    assert.ok(Math.abs(m.rate - m.pr.hz) / m.pr.hz < 0.01, `${JSON.stringify(c)}: measured ${m.rate} predicted ${m.pr.hz}`);
    assert.ok(Math.abs(m.depth - W.pairDepth(m.pr)) < 0.03, `depth ${m.depth} vs ${W.pairDepth(m.pr)}`);
  }
});

test('rendered audio: at the computed null the pair stops beating (flat envelope); a cent either side it does not', () => {
  for (const [F, B] of [[261.63, 0.002], [110, 0.005], [440, 0.0015]]) {
    const nul = W.nullCents(2, 1, 1, B, B);
    const at = measurePair({ F, B, N: 2, cents: nul }, 1);
    assert.ok(at.depth < 0.01, `F=${F} B=${B}: depth at the null ${at.depth}`);
    for (const d of [-3, 3]) {
      const off = measurePair({ F, B, N: 2, cents: nul + d }, 1);
      assert.ok(off.depth > 0.3, `F=${F} B=${B} ${d} cents off: depth ${off.depth}`);
      assert.ok(off.rate > 0.3);
    }
  }
});

test('rendered audio: at the pure 2:1 a stiff string beats, and an ideal string does not', () => {
  const stiff = measurePair({ F: 261.63, B: 0.002, N: 2, cents: 0 }, 1);
  assert.ok(stiff.rate > 1 && stiff.depth > 0.3, `stiff: ${stiff.rate} Hz depth ${stiff.depth}`);
  const ideal = measurePair({ F: 261.63, B: 0, N: 2, cents: 0 }, 1);
  assert.ok(ideal.depth < 0.01, `ideal: depth ${ideal.depth}`);
});

test('with more partials the octave has several nulls, and silencing one pair leaves another beating (rendered)', () => {
  const B = 0.002, F = 261.63;
  const nulls = [1, 2, 3, 4].map((k) => W.nullCents(2, 1, k, B, B));
  for (let i = 1; i < nulls.length; i++) assert.ok(nulls[i] > nulls[i - 1] + 3, 'nulls are well separated');
  const sp = { F, B, N: 8, cents: nulls[0] };
  assert.equal(W.pairs(sp).length, 4);
  const m1 = measurePair(sp, 1), m2 = measurePair(sp, 2), m3 = measurePair(sp, 3);
  assert.ok(m1.depth < 0.01, 'pair 1 still');
  assert.ok(m2.depth > 0.3 && m2.rate > 1, `pair 2 at the pair-1 null: ${m2.rate} Hz depth ${m2.depth}`);
  assert.ok(m3.depth > 0.3 && m3.rate > m2.rate, 'pair 3 beats faster still');
  const spk = { F, B, N: 8, cents: nulls[1] };
  assert.ok(measurePair(spk, 2).depth < 0.01 && measurePair(spk, 1).depth > 0.3);
});

test('no offset silences every pair: the smallest worst-pair beat rate found over a wide sweep', () => {
  const B = 0.002, F = 261.63;
  let bestC = null, bestWorst = Infinity;
  for (let c = -40; c <= 100; c += 0.01) {
    const worst = Math.max(...W.pairs({ F, B, N: 8, cents: c }).map((pr) => pr.hz));
    if (worst < bestWorst) { bestWorst = worst; bestC = c; }
  }
  // the largest-beating pair is always a fast one: found 23.6 Hz at +58.5 cents for this string
  assert.ok(bestWorst > 20, `smallest worst-pair beat found: ${bestWorst} Hz at ${bestC} cents`);
  // ... and the two slowest pairs cannot both be still: their nulls are 15 cents apart
  assert.ok(W.nullCents(2, 1, 2, B, B) - W.nullCents(2, 1, 1, B, B) > 15);
  // and for N = 2 there is exactly one pair, which can be silenced completely
  assert.equal(W.pairs({ F, B, N: 2, cents: 0 }).length, 1);
});

/* ---- unequal stiffness (added after review): "no offset silences every pair" holds for equal stiffness only ---- */

test('the pairs\' silent places rise with k below an upper-to-lower stiffness ratio of 4, are the same for every pair at exactly 4, and fall above 4 (whole grid, B*r under the module clamp)', () => {
  // Algebra: null_k = 600*log2[(1+4k^2B)/(1+r k^2B)] + 600*log2[(1+rB)/(1+B)]; with x = k^2 B the first term is
  // increasing in x iff 4 - r > 0. Here the whole grid is checked against the module, not the algebra.
  let checked = 0;
  for (const B of [1e-5, 1e-4, 4e-4, 1e-3, 2e-3, 5e-3, 0.01, 0.05 / 8]) {
    for (let r = 0.25; r <= 8.0001; r += 0.25) {
      for (let k = 1; k < 8; k++) {
        const d = W.nullCents(2, 1, k + 1, B, B * r) - W.nullCents(2, 1, k, B, B * r);
        if (Math.abs(r - 4) < 1e-9) assert.ok(Math.abs(d) < 1e-9, `r=4 B=${B} k=${k}: ${d}`);
        else assert.equal(Math.sign(d), Math.sign(4 - r), `B=${B} r=${r} k=${k}: ${d}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 1500);
  // the quoted figures: the first three silent places at B = 0.0001 for ratios 1, 2 and 4, and the default string's at ratio 2
  const f = (B, r) => [1, 2, 3].map((k) => W.nullCents(2, 1, k, B, B * r).toFixed(2));
  assert.deepEqual(f(1e-4, 1), ['0.26', '1.04', '2.33']);
  assert.deepEqual(f(1e-4, 2), ['0.26', '0.78', '1.64']);
  assert.deepEqual(f(1e-4, 4), ['0.26', '0.26', '0.26']);
  assert.deepEqual([1, 2, 3, 4].map((k) => W.nullCents(2, 1, k, 0.002, 0.004).toFixed(2)), ['5.17', '15.25', '31.29', '52.29']);
});

test('with the upper string four times as stiff every pair goes quiet at one offset (rendered and measured), and for other ratios no offset found does', () => {
  const B = 0.002, F = 261.63;
  const n1 = W.nullCents(2, 1, 1, B, 4 * B);
  const at = W.pairs({ F, B, stiffRatio: 4, N: 8, cents: n1 });
  assert.equal(at.length, 4);
  for (const pr of at) assert.ok(pr.hz < 1e-6, `pair ${pr.k} beats ${pr.hz} Hz at the shared null`);
  const sp = { F, B, stiffRatio: 4, N: 8, cents: n1 };
  for (const k of [1, 2, 3, 4]) {
    const m = measurePair(sp, k);
    assert.ok(m.depth < 0.01, `pair ${k} rendered depth ${m.depth}`);
  }
  // a cent off the shared null every pair beats again
  const off = W.pairs({ F, B, stiffRatio: 4, N: 8, cents: n1 + 1 });
  for (const pr of off) assert.ok(pr.hz > 0.2, `pair ${pr.k} at +1 cent: ${pr.hz}`);
  // the smallest worst-pair beat rate found, over -100..+100 cents in hundredths of a cent, for each ratio
  const best = (r) => {
    let bw = Infinity, bc = null;
    for (let c = -100; c <= 100; c += 0.01) {
      const w = Math.max(...W.pairs({ F, B, stiffRatio: r, N: 8, cents: c }).map((pr) => pr.hz));
      if (w < bw) { bw = w; bc = c; }
    }
    return { w: bw, c: bc };
  };
  const found = new Map([1, 2, 3, 4, 5, 8].map((r) => [r, best(r)]));
  assert.ok(found.get(4).w < 0.1 && Math.abs(found.get(4).c - n1) < 0.02, `ratio 4: ${JSON.stringify(found.get(4))}`);
  // quoted in the README: 23.6 (ratio 1), 15.4 (2), 7.6 (3), 7.3 (5), 27.5 (8) Hz
  const want = new Map([[1, 23.6], [2, 15.4], [3, 7.6], [5, 7.3], [8, 27.5]]);
  for (const [r, hz] of want) assert.ok(Math.abs(found.get(r).w - hz) < 0.06, `ratio ${r}: ${found.get(r).w}`);
  const where = new Map([[1, 58.5], [2, 40.2], [3, 22.5], [5, -11.7], [8, -59.8]]);
  for (const [r, c] of where) assert.ok(Math.abs(found.get(r).c - c) < 0.06, `ratio ${r}: found at ${found.get(r).c}`);
  for (const r of [1, 2, 3, 5, 8]) assert.ok(found.get(r).w > 7, `ratio ${r}: smallest worst-pair beat found ${found.get(r).w} Hz`);
});

test('the claims about all pairs at once are worded for equal stiffness (README tagline and the page\'s first paragraph)', () => {
  const readme = fs.readFileSync(new URL('./README.md', import.meta.url), 'utf8');
  const tagline = readme.split('\n').find((l) => l.startsWith('> '));
  assert.ok(/equal(ly)? stiff|same stiffness/i.test(tagline), tagline);
  assert.ok(/four times/i.test(tagline), 'the tagline names the exception');
  assert.ok(!/never all at once/i.test(readme.split('## Revision note')[0]), 'the unqualified wording is gone (the revision note may quote it)');
  const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const lede = /<p class="lede">([^]*?)<\/p>/.exec(html)[1];
  assert.ok(/equally stiff/i.test(lede) && !/several places at once/i.test(lede), lede);
});

test('the loudness at a silent place depends on the two coincident partials\' relative phase, so the slider\'s "loudest" is a range (README)', () => {
  const g = W.SAFETY.masterMax, B = 0.002, F = 261.63;
  const p = W.partials(F, B, 2);               // each string: amplitudes lo (partial 1) and hi (partial 2)
  const lo = p[0].amp, hi = p[1].amp;
  const db = (sumSq) => 20 * Math.log10(g * Math.sqrt(0.5 * sumSq));
  assert.equal(db(2 * (lo * lo + hi * hi)).toFixed(1), '-19.2');                       // all four lines incoherent
  assert.equal(db(lo * lo + hi * hi + (lo + hi) ** 2).toFixed(1), '-17.6');            // coincident pair in phase
  assert.equal(db(lo * lo + hi * hi + (hi - lo) ** 2).toFixed(1), '-21.8');            // coincident pair in antiphase
  // rendered with the page's own phases (all partials start at phase 0), the level at the null is inside that range
  const x = W.render({ F, B, N: 2, cents: W.nullCents(2, 1, 1, B, B) }, SR, 4);
  const mid = x.slice(Math.round(0.5 * SR), Math.round(3.5 * SR));
  const d = 20 * Math.log10(rms(mid) * g);
  assert.ok(d >= -21.9 && d <= -17.5, `${d}`);
  // the peak, which is the real bound, never exceeds the cap
  assert.ok(peak(x) * g <= g * 2 * W.SAFETY.voiceGain + 1e-12);
});

test('other intervals (rendered): the equal-tempered fifth beats at the rate the arithmetic gives; a pure 3:2 on an ideal string does not', () => {
  const F = 220;
  const et = ((7 / 12) * 1200) - 1200 * Math.log2(1.5);   // equal-tempered fifth, cents above 3:2 (about -1.955)
  assert.ok(Math.abs(et + 1.955) < 0.001);
  const sp = { F, B: 0, p: 3, q: 2, N: 8, cents: et };
  const m = measurePair(sp, 1);
  const predicted = Math.abs(3 * F - 2 * F * Math.pow(2, 7 / 12));
  assert.ok(Math.abs(m.rate - predicted) / predicted < 0.01, `${m.rate} vs ${predicted}`);
  assert.ok(m.rate > 0.5 && m.rate < 1.5);
  const pure = measurePair({ F, B: 0, p: 3, q: 2, N: 8, cents: 0 }, 1);
  assert.ok(pure.depth < 0.01);
});

/* ---------------- safety ---------------- */

test('safety: the master gain is capped, quadratic, monotone and starts quiet', () => {
  const S = W.SAFETY;
  assert.equal(W.masterGain(0), 0);
  assert.equal(W.masterGain(1), S.masterMax);
  assert.ok(W.masterGain(5) <= S.masterMax && W.masterGain(-3) === 0 && W.masterGain(NaN) === 0 && W.masterGain(Infinity) <= S.masterMax);
  let prev = -1;
  for (let v = 0; v <= 1.0001; v += 0.01) { const g = W.masterGain(v); assert.ok(g >= prev); prev = g; }
  // the default lands at least 20 dB below the ceiling for a worst-case peak
  assert.ok(20 * Math.log10(W.masterGain(S.defaultVolume) * 2 * S.voiceGain) < -20);
  assert.ok(S.masterMax * 2 * S.voiceGain <= 0.3 + 1e-12, 'two strings through a full master: peak never above 0.3');
});

test('safety: whatever the controls say, rendered samples stay under the bound and the onset is a slow ramp', () => {
  const S = W.SAFETY;
  let cases = 0, worstPeak = 0;
  for (const F of [40, 110, 261.63, 440, 1000, 99999]) {
    for (const B of [0, 0.0004, 0.004, 0.02, 7]) {
      for (const N of [1, 2, 4, 8, 16, 40]) {
        for (const cents of [-500, -15, 0, 12, 40, 500]) {
          for (const stiffRatio of [0.1, 1, 4, 100]) {
            const sp = { F, B, N, cents, stiffRatio };
            const x = W.render(sp, 8000, 0.6);
            const pk = peak(x);
            worstPeak = Math.max(worstPeak, pk);
            assert.ok(pk <= 2 * S.voiceGain + 1e-6, `peak ${pk} for ${JSON.stringify(sp)}`);
            assert.equal(x[0], 0);
            // through the whole fade-in every sample sits under the raised-cosine envelope times the two voices' bound
            const rampN = Math.round(8000 * S.rampSeconds);
            let early = 0;
            for (let i = 0; i <= rampN; i++) {
              const env = W.fadeIn(i / 8000, S.rampSeconds) * 2 * S.voiceGain;
              assert.ok(Math.abs(x[i]) <= env + 1e-6, `sample ${i}: ${x[i]} above envelope ${env}`);
              if (i < 80) early = Math.max(early, Math.abs(x[i]));
            }
            assert.ok(early < 0.05, `first 10 ms reaches ${early}`);
            cases++;
          }
        }
      }
    }
  }
  assert.equal(cases, 6 * 5 * 6 * 6 * 4);
  assert.ok(worstPeak <= 1.0 + 1e-6);
});

test('safety: every partial is below the Nyquist limit and none is folded back; amplitudes sum to at most one voice', () => {
  for (const F of [40, 440, 1000]) for (const B of [0, 0.05]) for (const N of [1, 8, 16]) {
    const ps = W.partials(F, B, N);
    assert.ok(ps.length >= 1);
    for (const p of ps) assert.ok(p.freq <= W.SAFETY.maxPartialHz);
    assert.ok(ps.reduce((a, p) => a + p.amp, 0) <= W.SAFETY.voiceGain + 1e-12);
  }
});

test('safety: the soft clipper is odd, monotone, near-linear when small, and never reaches its ceiling', () => {
  const c = W.softClipCurve(2049);
  assert.equal(c.length, 2049);
  let max = 0;
  for (let i = 0; i < c.length; i++) {
    max = Math.max(max, Math.abs(c[i]));
    if (i) assert.ok(c[i] >= c[i - 1]);
    assert.ok(Math.abs(c[i] + c[c.length - 1 - i]) < 1e-6);
  }
  assert.ok(max < W.SAFETY.clipCeiling);
  const i = Math.round((0.05 + 1) / 2 * 2048);
  assert.ok(Math.abs(c[i] - 0.05) < 0.001);
});

test('safety: the two-tone pair starts and ends with raised-cosine ramps and is silent in the gap', () => {
  const sr = 8000;
  const x = W.renderTonePair(440, 5, sr);
  assert.equal(x[0], 0);
  assert.ok(peak(x) <= 0.5 + 1e-6);
  for (let i = 0; i <= sr * 0.05; i++) assert.ok(Math.abs(x[i]) <= 0.5 * W.fadeIn(i / sr, 0.05) + 1e-6, 'under the ramp envelope');
  for (let i = 0; i <= sr * 0.05; i++) assert.ok(Math.abs(x[Math.round(sr * 1.0) - i]) <= 0.5 * W.fadeIn(i / sr, 0.05) + 1e-6, 'and again going out');
  const gapA = Math.round(sr * 1.0) + 5, gapB = Math.round(sr * 1.35) - 5;
  for (let i = gapA; i < gapB; i++) assert.equal(x[i], 0);
  // the second tone's first 10 ms is as gentle as the first
  const s2 = Math.round(sr * 1.35);
  let early = 0;
  for (let i = s2; i < s2 + 80; i++) early = Math.max(early, Math.abs(x[i]));
  assert.ok(early < 0.05);
  // all input extremes stay bounded
  for (const f of [-1, 0, 20, 5000, NaN]) for (const cents of [-1e6, 1e6, NaN]) {
    const y = W.renderTonePair(Number.isFinite(f) ? f : 440, Number.isFinite(cents) ? cents : 0, 4000);
    assert.ok(peak(y) <= 0.5 + 1e-6);
  }
});

test('the two-tone pair contains the two frequencies it says, measured from samples', () => {
  const sr = 12000;
  const x = W.renderTonePair(440, 7, sr);
  const a = x.slice(Math.round(0.2 * sr), Math.round(0.8 * sr));
  const f2 = 880 * Math.pow(2, 7 / 1200);
  const b = x.slice(Math.round(1.35 * sr + 0.2 * sr), Math.round(1.35 * sr + 0.8 * sr));
  assert.ok(toneLevel(a, sr, 440) > 0.45 && toneLevel(a, sr, 880) < 0.01);
  assert.ok(toneLevel(b, sr, f2) > 0.45 && toneLevel(b, sr, 440) < 0.01);
});

/* ---------------- the mystery string and the summary ---------------- */

test('the mystery string is deterministic, in range, and its start never gives the null away', () => {
  assert.deepEqual(W.mystery(7), W.mystery(7));
  assert.notDeepEqual(W.mystery(7), W.mystery(8));
  let minGap = Infinity, minB = Infinity, maxB = 0, minStart = Infinity, maxStart = -Infinity;
  const seen = new Set();
  for (let s = 1; s <= 5000; s++) {
    const m = W.mystery(s);
    minB = Math.min(minB, m.B); maxB = Math.max(maxB, m.B);
    minGap = Math.min(minGap, Math.abs(m.startCents - m.nullCents));
    minStart = Math.min(minStart, m.startCents); maxStart = Math.max(maxStart, m.startCents);
    seen.add(m.note.name);
    assert.ok(Math.abs(m.nullCents - W.nullCents(2, 1, 1, m.B, m.B)) < 1e-12);
  }
  assert.ok(minB >= 0.0008 - 1e-12 && maxB <= 0.006 + 1e-12);
  assert.ok(minGap >= 5.99, `closest start to the null: ${minGap}`);
  assert.ok(minStart >= -40 && maxStart <= 60);
  assert.equal(seen.size, W.NOTES.length, 'every note turns up');
});

test('summarize: known values', () => {
  const s = W.summarize([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(s.n, 8); assert.equal(s.mean, 5); assert.ok(Math.abs(s.sd - Math.sqrt(32 / 7)) < 1e-12);
  assert.equal(s.min, 2); assert.equal(s.max, 9);
  assert.equal(W.summarize([]).n, 0);
});

test('the rendered level is what the gain structure says: one string of 8 partials, RMS from amplitudes', () => {
  const sp = { F: 261.63, B: 0.002, N: 8, lowerOn: true, upperOn: false };
  const x = W.render(sp, SR, 3);
  const ps = W.partials(261.63, 0.002, 8);
  const expected = Math.sqrt(ps.reduce((a, p) => a + p.amp * p.amp / 2, 0));
  const mid = x.slice(Math.round(0.5 * SR), Math.round(2.5 * SR));
  assert.ok(Math.abs(rms(mid) - expected) / expected < 0.02, `${rms(mid)} vs ${expected}`);
});

test('the pure-tone trials start centred on 2:1, so the start cannot bias the mean either way', () => {
  const r = W.mulberry32(12345);
  let sum = 0, lo = Infinity, hi = -Infinity;
  const N = 40000;
  for (let i = 0; i < N; i++) { const c = W.sineStart(r()); sum += c; lo = Math.min(lo, c); hi = Math.max(hi, c); }
  assert.ok(Math.abs(sum / N) < 0.3, `mean start ${sum / N}`);
  assert.ok(lo >= -25 && hi <= 25);
  assert.equal(W.sineStart(0), -25); assert.equal(W.sineStart(1), 25); assert.equal(W.sineStart(0.5), 0);
});

test('figures quoted in the README (default string C4 = 261.63 Hz, B = 0.0020, offsets are cents above 2:1)', () => {
  const F = 261.63, B = 0.002;
  const at0 = W.pairs({ F, B, N: 8, cents: 0 });
  assert.deepEqual(at0.map((p) => p.hz.toFixed(2)), ['1.56', '12.42', '41.42', '96.60']);
  assert.deepEqual([1, 2, 3, 4].map((k) => W.nullCents(2, 1, k, B, B).toFixed(2)), ['5.17', '20.37', '44.74', '76.99']);
  const sweep = [0.0001, 0.0004, 0.001, 0.002, 0.01];
  assert.deepEqual(sweep.map((b) => W.nullCents(2, 1, 1, b, b).toFixed(2)), ['0.26', '1.04', '2.59', '5.17', '25.34']);
  assert.deepEqual(sweep.map((b) => W.pairs({ F, B: b, N: 2, cents: 0 })[0].hz.toFixed(2)), ['0.08', '0.31', '0.78', '1.56', '7.71']);
  assert.deepEqual(sweep.map((b) => W.nullCents(2, 1, 2, b, b).toFixed(2)), ['1.04', '4.14', '10.28', '20.37', '94.52']);
  assert.equal((523.26 * (Math.pow(2, 1 / 1200) - 1)).toFixed(2), '0.30');
  assert.equal((220 * Math.abs(3 - 2 * Math.pow(2, 7 / 12))).toFixed(3), '0.745');
  // levels: default master gain, the worst-case peak it allows, and the RMS of the default sound at that gain
  const g = W.masterGain(W.SAFETY.defaultVolume);
  assert.ok(Math.abs(g - 0.075) < 1e-12);
  assert.equal((20 * Math.log10(g * 1.0)).toFixed(1), '-22.5');           // worst-case peak: two strings, partial amplitudes summing to 0.5 each
  const x = W.render({ F, B, N: 2 }, SR, 4);
  const mid = x.slice(Math.round(0.5 * SR), Math.round(3.5 * SR));
  const dbfs = 20 * Math.log10(rms(mid) * g);
  assert.equal(dbfs.toFixed(0), '-31');
  assert.equal((20 * Math.log10(W.SAFETY.masterMax * 1.0)).toFixed(1), '-10.5');
  assert.equal((20 * Math.log10(rms(mid) * W.SAFETY.masterMax)).toFixed(1), '-19.2');   // the loudest the default sound can get (full slider)
});
