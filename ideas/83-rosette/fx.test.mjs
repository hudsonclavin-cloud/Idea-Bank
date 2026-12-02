// The safety rails: the flash governor, the particle cap, the shake bound, the fire gate, the throttles and
// the limiter's curve. These test the rails themselves, on streams far worse than any player produces
// (a 1 kHz mash). Whether the PAGE keeps within them is measured in a browser: see browser.mjs.
// Node built-ins only. Run: node --test ideas/83-rosette/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { worstSecond, worstRegion } from './flash.mjs';

const require_ = createRequire(import.meta.url);
const R = require_('./rosette.js');
const F = require_('./fx.js');

/** Largest number of grants, among grants within `radius` of each other, in any window shorter than 1 s. */
function worstNeighbourhood(grants, radius) {
  let worst = 0;
  for (let j = 0; j < grants.length; j++) {
    let c = 0;
    for (let i = 0; i <= j; i++) if (grants[j].t - grants[i].t < 1 && Math.hypot(grants[i].x - grants[j].x, grants[i].y - grants[j].y) <= radius) c++;
    worst = Math.max(worst, c);
  }
  return worst;
}
function worstGlobal(grants) {
  let worst = 0;
  for (let j = 0; j < grants.length; j++) {
    let c = 0;
    for (let i = 0; i <= j; i++) if (grants[j].t - grants[i].t < 1) c++;
    worst = Math.max(worst, c);
  }
  return worst;
}

test('flash governor: over 3000 random request streams (1 Hz to 2 kHz, one spot to the whole table) no neighbourhood ever gets more than 3 grants in a second, and no more than 6 anywhere', () => {
  const rand = R.rng(5);
  let mostNear = 0;
  let mostAnywhere = 0;
  let totalGranted = 0;
  let totalAsked = 0;
  for (let run = 0; run < 3000; run++) {
    const gov = new F.FlashGovernor();
    const rate = Math.exp(Math.log(1) + rand() * (Math.log(2000) - Math.log(1))); // requests per second
    const spread = [0, 0.1, 0.5, 1.3][Math.floor(rand() * 4)]; // 0 = every request at one spot
    const grants = [];
    let t = rand();
    const end = t + 4;
    while (t < end) {
      const a = rand() * R.TAU;
      const rho = Math.sqrt(rand()) * spread;
      totalAsked++;
      if (gov.request(t, rho * Math.cos(a), rho * Math.sin(a))) grants.push({ t, x: rho * Math.cos(a), y: rho * Math.sin(a) });
      t += (rand() < 0.5 ? 1 : rand() * 2) / rate; // regular and bursty
    }
    totalGranted += grants.length;
    mostNear = Math.max(mostNear, worstNeighbourhood(grants, gov.radius));
    mostAnywhere = Math.max(mostAnywhere, worstGlobal(grants));
  }
  assert.ok(mostNear <= 3, `largest neighbourhood count found ${mostNear}`);
  assert.ok(mostAnywhere <= 6, `largest global count found ${mostAnywhere}`);
  assert.ok(totalGranted > 3000 && totalGranted < totalAsked, `${totalGranted} of ${totalAsked} requests granted`);
});

test('flash governor: any disc of half the radius, put anywhere, holds at most 3 grants in a rolling second (direct count, not via the pairwise argument)', () => {
  const rand = R.rng(6);
  for (let run = 0; run < 300; run++) {
    const gov = new F.FlashGovernor();
    const grants = [];
    for (let t = 0; t < 3; t += 0.002) {
      const x = (rand() - 0.5) * 1.2;
      const y = (rand() - 0.5) * 1.2;
      if (gov.request(t, x, y)) grants.push({ t, x, y });
    }
    for (let probe = 0; probe < 400; probe++) {
      const cx = (rand() - 0.5) * 1.4;
      const cy = (rand() - 0.5) * 1.4;
      const t0 = rand() * 2;
      const inside = grants.filter((g) => g.t >= t0 && g.t < t0 + 1 && Math.hypot(g.x - cx, g.y - cy) <= gov.radius / 2);
      assert.ok(inside.length <= 3, `${inside.length} grants in one half-radius disc within one second`);
    }
  }
});

test('flash governor: it does not starve: a quiet second always restores a grant, and widely spaced requests are all granted up to the global cap', () => {
  const gov = new F.FlashGovernor();
  for (let i = 0; i < 50; i++) gov.request(0.001 * i, 0, 0);
  assert.equal(gov.request(0.5, 0, 0), false);
  assert.equal(gov.request(1.2, 0, 0), true);
  const g2 = new F.FlashGovernor();
  let granted = 0;
  for (let i = 0; i < 6; i++) if (g2.request(0.01 * i, i * 1.0, 0)) granted++; // each a table radius apart
  assert.equal(granted, 6);
  assert.equal(g2.request(0.07, 10, 0), false); // the seventh in the same second: the global cap
});

test('particle pool: after 20 000 spawns it never holds more than its cap, and lowering the cap trims at once', () => {
  const pool = new F.ParticlePool(260);
  let most = 0;
  for (let i = 0; i < 20000; i++) {
    pool.spawn({ i });
    most = Math.max(most, pool.items.length);
  }
  assert.equal(most, 260);
  assert.equal(pool.items[pool.items.length - 1].i, 19999);
  pool.setCap(70);
  assert.equal(pool.items.length, 70);
  assert.ok(F.profile(true).particleCap < F.profile(false).particleCap);
});

test('screen shake: bounded by its amplitude over the whole range of trauma and time, zero at rest', () => {
  let big = 0;
  let roll = 0;
  for (let tr = 0; tr <= 1.0001; tr += 0.01) {
    for (let t = 0; t < 60; t += 0.0137) {
      const [dx, dy, r] = F.shakeOffset(tr, t, 5);
      big = Math.max(big, Math.abs(dx), Math.abs(dy));
      roll = Math.max(roll, Math.abs(r));
    }
  }
  assert.ok(big <= 5 + 1e-9, `largest offset found ${big}px`);
  assert.ok(roll <= 0.012 + 1e-9, `largest roll found ${roll} rad`);
  assert.deepEqual(F.shakeOffset(0, 3.3, 5), [0, 0, 0]);
  // calm: no shake, no hit-stop, no zoom pulse
  const calm = F.profile(true);
  assert.equal(calm.shakePx, 0);
  assert.equal(calm.hitStop, 0);
  assert.equal(calm.pulse, 0);
  assert.equal(calm.drift, 0);
  assert.ok(calm.flashStrength < F.profile(false).flashStrength);
});

test('fire gate: mashing fire every millisecond for a minute starts at most one shot per shot-length plus cooldown, and never two at once', () => {
  const gate = new F.FireGate(0.3);
  const DUR = 1.4; // a little over the shortest shot (4 bounces, 1.36 s)
  let endAt = -1;
  const starts = [];
  for (let ms = 0; ms < 60000; ms++) {
    const t = ms / 1000;
    if (endAt >= 0 && t >= endAt) {
      gate.end(t);
      endAt = -1;
    }
    if (gate.tryFire(t)) {
      assert.equal(endAt, -1, 'two shots at once');
      starts.push(t);
      endAt = t + DUR;
    }
  }
  assert.ok(starts.length <= Math.ceil(60 / (DUR + 0.3)) + 1, `${starts.length} shots in a minute`);
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i] - starts[i - 1] >= DUR + 0.3 - 1e-9);
});

test('throttle: never passes more than its rate in any rolling second, under a 1 kHz stream', () => {
  for (const rate of [3, 4, 12, 20]) { // 3 is the page's throttle on the two dimmer rings
    const th = new F.Throttle(rate);
    const passed = [];
    for (let ms = 0; ms < 20000; ms++) if (th.pass(ms / 1000)) passed.push(ms / 1000);
    for (let j = 0; j < passed.length; j++) assert.ok(passed.filter((p) => p <= passed[j] && passed[j] - p < 1).length <= rate);
    assert.ok(passed.length >= rate * 19); // and it is not stingy
  }
});

test('limiter curve and voice budget: the soft clip never leaves [-1, 1]; overlapping voices never exceed the cap', () => {
  const rand = R.rng(8);
  for (let i = 0; i < 100000; i++) {
    const x = (rand() * 2 - 1) * Math.pow(10, rand() * 4);
    const y = F.softClip(x);
    assert.ok(Math.abs(y) <= 1 && (x === 0 || Math.sign(y) === Math.sign(x) || y === 0));
  }
  assert.ok(Math.abs(F.softClip(0.1) - 0.1) < 0.005, 'quiet sounds pass almost unchanged');
  const vb = new F.VoiceBudget(24);
  const live = [];
  for (let i = 0; i < 20000; i++) {
    const t = i * 0.001;
    const dur = 0.2 + rand() * 1.2;
    if (vb.allow(t, dur)) live.push({ t, end: t + dur });
    assert.ok(live.filter((v) => v.t <= t && v.end > t).length <= 24);
  }
});

// ---------------------------------------------------------------------------------------------- the flash analyser
const FPS = 60;
const wave = (hz, amp, base, seconds, shape) =>
  Array.from({ length: FPS * seconds }, (_, i) => {
    const phase = ((i / FPS) * hz) % 1;
    return shape === 'sine' ? base + amp * Math.sin(2 * Math.PI * phase) : base + (phase < 0.5 ? amp : -amp);
  });

test('flash analyser: on signals whose answer is known it counts what it should (so a clean page report means something)', () => {
  // a square wave at f Hz has f flashes a second
  for (const hz of [1, 2, 3]) assert.equal(worstSecond(wave(hz, 0.3, 0.3, 5), FPS).flashes, hz, `${hz} Hz`);
  // faster than 3 Hz it always exceeds 3 (it may read one high: the window is a whole number of frames wide and counting is conservative)
  for (const hz of [4, 5, 6, 10]) {
    const f = worstSecond(wave(hz, 0.3, 0.3, 5), FPS).flashes;
    assert.ok(f >= hz && f <= hz + 1 && f > 3, `${hz} Hz read as ${f}`);
  }
  // below the threshold swing there is nothing to count, at any rate
  for (const hz of [3, 8, 20]) assert.equal(worstSecond(wave(hz, 0.04, 0.3, 4), FPS).flashes, 0, `${hz} Hz small swing`);
  // a sine of the same size is counted the same way (turning points, not edges)
  assert.ok([4, 5].includes(worstSecond(wave(4, 0.3, 0.3, 4, 'sine'), FPS).flashes));
  // a swing between two bright states (darker end 0.8 or more) is not a flash in this definition
  assert.equal(worstSecond(wave(8, 0.05, 0.9, 4), FPS, { thr: 0.05 }).flashes, 0);
  assert.ok(worstSecond(wave(8, 0.05, 0.9, 4), FPS, { thr: 0.05, darkerBelow: 1.1 }).flashes >= 8);
  // noise below the threshold, and a slow fade, are quiet
  const rnd = R.rng(3);
  assert.equal(worstSecond(Array.from({ length: 600 }, () => 0.3 + (rnd() - 0.5) * 0.02), FPS).flashes, 0);
  assert.ok(worstSecond(Array.from({ length: 300 }, (_, i) => i / 300), FPS).flashes <= 1);
  // two bright pulses a second, each a quick rise and a slower fall
  const pulses = Array.from({ length: 300 }, (_, i) => (i % 30 < 3 ? 0.6 : Math.max(0.1, 0.6 - 0.05 * (i % 30 - 3))));
  assert.equal(worstSecond(pulses, FPS).flashes, 2);
  // the worst region is found
  const frames = Array.from({ length: 240 }, (_, t) => [0.3, wave(5, 0.3, 0.3, 4)[t], 0.3]);
  const w = worstRegion(frames, FPS);
  assert.equal(w.region, 1);
  assert.ok(w.flashes === 5 || w.flashes === 6);
});
