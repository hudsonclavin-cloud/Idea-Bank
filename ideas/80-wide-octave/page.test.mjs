// Page tests: the real index.html and app.js in headless Chromium with a recording stand-in for
// Web Audio (headless Chromium has no audio output). Three things are checked:
//  - safety: no sound or AudioContext before a press; every gain change is slow; the output stage is capped;
//  - the page's audio graph, rendered to samples and measured, beats where the model says and stops where it says;
//  - the mystery string does not show its answer before it is locked in.
// Needs Playwright (the same one tools/smoke.mjs uses). Run: node --test ideas/80-wide-octave/page.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bandEnvelope, envelopeRate, envelopeDepth, peak, toneLevel } from './measure.mjs';
const W = createRequire(import.meta.url)('./octave.js');

const DIR = path.dirname(fileURLToPath(import.meta.url));
const URL_ = pathToFileURL(path.join(DIR, 'index.html')).href;
let chromium = null;
try {
  const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
  chromium = createRequire(path.join(root, 'x.js'))('playwright').chromium;
} catch (e) { /* reported by the tests below */ }
const skip = chromium ? false : 'Playwright is not installed here';

const MOCK = () => {
  const A = { ctxs: [], events: [], nodes: [], sources: 0, suspended: 0, dom: 0 };
  window.__audio = A;
  let uid = 0;
  class Param {
    constructor(node, name, v) { this.node = node; this.name = name; this._v = v; this.id = ++uid; }
    set value(x) { A.events.push({ t: performance.now() / 1000, id: this.id, kind: node_kind(this), type: 'value', v: x }); this._v = x; }
    get value() { return this._v; }
    setTargetAtTime(v, t, tc) { A.events.push({ t: performance.now() / 1000, id: this.id, kind: node_kind(this), type: 'target', v, tc }); this._v = v; }
    setValueAtTime(v) { A.events.push({ t: performance.now() / 1000, id: this.id, kind: node_kind(this), type: 'setValueAtTime', v }); this._v = v; }
    linearRampToValueAtTime(v) { A.events.push({ t: performance.now() / 1000, id: this.id, kind: node_kind(this), type: 'ramp', v }); this._v = v; }
    cancelScheduledValues() {}
  }
  function node_kind(p) { return p.node.kind + '.' + p.name; }
  class Node {
    constructor(kind) { this.kind = kind; this.out = null; A.nodes.push(this); }
    connect(n) { this.out = n; return n; }
    disconnect() {}
  }
  class Ctx {
    constructor() { this.state = 'running'; this.sampleRate = 48000; this.destination = new Node('destination'); A.ctxs.push(this); }
    get currentTime() { return performance.now() / 1000; }
    createGain() { const n = new Node('gain'); n.gain = new Param(n, 'gain', 1); return n; }
    createOscillator() { const n = new Node('osc'); n.frequency = new Param(n, 'frequency', 440); n.start = () => {}; n.stop = () => {}; return n; }
    createDynamicsCompressor() { const n = new Node('compressor'); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param(n, k, 0); return n; }
    createWaveShaper() { const n = new Node('shaper'); n.curve = null; return n; }
    createBuffer(ch, len, sr) { const d = new Float32Array(len); return { length: len, sampleRate: sr, getChannelData: () => d }; }
    createBufferSource() { const n = new Node('source'); A.sources++; n.start = () => {}; n.stop = () => {}; return n; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; A.suspended++; return Promise.resolve(); }
  }
  window.AudioContext = Ctx;
  // the graph's current end state: every oscillator's frequency and its effective amplitude through to the shaper
  A.snapshot = () => {
    const out = [];
    for (const n of A.nodes) {
      if (n.kind !== 'osc') continue;
      let amp = 1, cur = n.out;
      while (cur && cur.kind === 'gain') { amp *= cur.gain._v; cur = cur.out; }
      out.push({ freq: n.frequency._v, amp, reaches: cur && cur.kind });
    }
    const master = A.ctxs[0] ? A.nodes.filter((n) => n.kind === 'gain')[0] : null;
    return { osc: out, master: master ? master.gain._v : null };
  };
};

async function open(browser, opts) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1000, height: 900 } }, opts || {}));
  const page = await ctx.newPage();
  await page.addInitScript(MOCK);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL_);
  return { page, ctx, errors };
}

function renderGraph(snap, seconds, sr) {
  const n = Math.round(sr * seconds), out = new Float32Array(n);
  const lines = snap.osc.filter((o) => o.amp > 1e-9);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let s = 0;
    for (const o of lines) s += o.amp * Math.sin(2 * Math.PI * o.freq * t);
    out[i] = s * W.fadeIn(t, 0.08) * W.fadeIn(seconds - t, 0.08);
  }
  return out;
}

test('page: loading and every control except a play button make no AudioContext and no sound', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, ctx, errors } = await open(browser);
    assert.equal(await page.evaluate(() => window.__audio.ctxs.length), 0, 'nothing on load');
    await page.selectOption('#note', '1');
    await page.selectOption('#nparts', '8');
    await page.selectOption('#stiffRatio', '2');
    await page.fill('#bval', '45');
    await page.fill('#cents', '12.5');
    await page.fill('#vol', '100');
    await page.click('#snapPure');
    await page.click('[data-nudge="1"]');
    await page.click('#modeMyst');
    await page.click('#lockIn');
    await page.click('#newMyst');
    await page.click('#modeFree');
    await page.click('#accept');
    await page.click('#clearSine');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => window.__audio.ctxs.length), 0, 'still nothing after all that');
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('page: pressing play starts silent and quiet; every gain change is a slow ramp; the output stage is capped', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, ctx, errors } = await open(browser);
    await page.click('#play');
    assert.equal(await page.evaluate(() => window.__audio.ctxs.length), 1);
    // drive every input path that touches the sound, fast
    await page.selectOption('#nparts', '8');
    await page.fill('#vol', '100');
    await page.fill('#vol', '0');
    await page.fill('#vol', '100');
    await page.focus('#cents');
    for (let i = 0; i < 60; i++) await page.keyboard.press('ArrowRight');
    for (let i = 0; i < 40; i++) await page.click('[data-nudge="0.1"]');
    await page.fill('#bval', '100');
    await page.uncheck('#lowOn'); await page.check('#lowOn');
    await page.click('#modeMyst'); await page.click('#play');
    await page.click('#stopAll').catch(() => {});
    await page.click('#modeFree');
    for (let i = 0; i < 6; i++) { await page.click('#playPair'); await page.keyboard.press('Escape'); }
    await page.click('#stopAll').catch(() => {});

    const A = await page.evaluate(() => ({ events: window.__audio.events, snap: window.__audio.snapshot() }));
    const gainEvents = A.events.filter((e) => e.kind === 'gain.gain');
    assert.ok(gainEvents.length > 300, `exercised ${gainEvents.length} gain events`);
    for (const e of gainEvents) {
      if (e.type === 'value') assert.equal(e.v, 0, 'the only direct gain assignments are the initial zeros');
      else assert.equal(e.type, 'target', `only setTargetAtTime on gains, got ${e.type}`);
      if (e.type === 'target') {
        assert.ok(e.tc >= W.SAFETY.minTimeConstant, `time constant ${e.tc}`);
        assert.ok(e.v >= 0 && e.v <= 1 + 1e-9);
      }
    }
    for (const e of A.events.filter((x) => x.kind === 'osc.frequency' && x.type === 'target')) assert.ok(e.tc >= W.SAFETY.minTimeConstant);
    for (const e of A.events) assert.ok(!['setValueAtTime', 'ramp'].includes(e.type), 'no abrupt automation');
    // the first thing that ever happened to the master gain is the initial zero, then a slow ramp to the volume
    const masterId = await page.evaluate(() => window.__audio.nodes.filter((n) => n.kind === 'gain')[0].gain.id);
    const master = A.events.filter((e) => e.id === masterId);
    assert.equal(master[0].type, 'value'); assert.equal(master[0].v, 0);
    assert.equal(master[1].type, 'target'); assert.ok(Math.abs(master[1].v - W.masterGain(W.SAFETY.defaultVolume)) < 1e-9);
    assert.ok(Math.max(...master.map((e) => e.v)) <= W.SAFETY.masterMax + 1e-12);
    // the output stage is bus -> master -> shaper -> destination with a bounded curve (no compressor: its make-up gain raised the level)
    const chain = await page.evaluate(() => {
      const ns = window.__audio.nodes; const g = ns.filter((n) => n.kind === 'gain');
      const bus = g.find((n) => n.out && n.out.kind === 'gain' && n.out.out && n.out.out.kind === 'shaper');
      const names = []; let cur = bus; while (cur) { names.push(cur.kind); cur = cur.out; }
      const shaper = ns.find((n) => n.kind === 'shaper');
      return { names, curveMax: Math.max(...Array.from(shaper.curve, Math.abs)), len: shaper.curve.length };
    });
    assert.deepEqual(chain.names, ['gain', 'gain', 'shaper', 'destination']);
    assert.ok(chain.curveMax < W.SAFETY.clipCeiling && chain.len === 2049);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('page: holding a key on the pure-tone slider cannot machine-gun the tones', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, ctx } = await open(browser);
    await page.click('#playPair');
    const before = await page.evaluate(() => window.__audio.sources);
    await page.focus('#sCents');
    const t0 = Date.now();
    for (let i = 0; i < 80; i++) await page.keyboard.press('ArrowRight');
    const dt = (Date.now() - t0) / 1000;
    const made = (await page.evaluate(() => window.__audio.sources)) - before;
    assert.ok(made <= Math.ceil(dt / 0.3) + 2, `${made} tones started in ${dt.toFixed(2)} s`);
    await ctx.close();
  } finally { await browser.close(); }
});

test('page to samples: the graph the page builds beats at the model rate, and a snap button silences the pair', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, ctx } = await open(browser);
    await page.click('#play');                          // C4, B = 0.0020, two partials each, offset 0
    await page.waitForTimeout(50);
    const SR = 12000;
    const F = 261.63, B = 0.002;
    const snapA = await page.evaluate(() => window.__audio.snapshot());
    const live = snapA.osc.filter((o) => o.amp > 1e-9);
    assert.equal(live.length, 4, 'two partials on each of two strings');
    assert.ok(live.every((o) => o.reaches === 'shaper'));
    const pr = W.pairs({ F, B, N: 2, cents: 0 })[0];
    const lines = live.map((o) => o.freq).sort((a, b) => a - b);
    // the page's own frequencies: the pair is the two lines near 2F
    const near = lines.filter((f) => Math.abs(f - 2 * F) < 60);
    assert.equal(near.length, 2);
    assert.ok(Math.abs(near[1] - near[0] - pr.hz) < 1e-6, `gap ${near[1] - near[0]} vs ${pr.hz}`);
    const x = renderGraph(snapA, 10.9, SR);
    const env = bandEnvelope(x, SR, near[0] - 80, near[1] + 80);
    const rate = envelopeRate(env, SR, 0.5);
    assert.ok(Math.abs(rate - pr.hz) / pr.hz < 0.01, `measured ${rate} vs ${pr.hz}`);
    assert.ok(envelopeDepth(env, SR, 0.5) > 0.3);
    // press "Silence pair 1": the rendered pair goes flat
    await page.click('[data-snap]');
    await page.waitForTimeout(50);
    const snapB = await page.evaluate(() => window.__audio.snapshot());
    const liveB = snapB.osc.filter((o) => o.amp > 1e-9);
    const nearB = liveB.map((o) => o.freq).filter((f) => Math.abs(f - 2 * F) < 60);
    const xB = renderGraph(snapB, 10.9, SR);
    const envB = bandEnvelope(xB, SR, Math.min(...nearB) - 80, Math.max(...nearB) + 80);
    assert.ok(envelopeDepth(envB, SR, 0.5) < 0.01, `depth after the snap ${envelopeDepth(envB, SR, 0.5)}`);
    assert.ok(Math.abs(Math.abs(nearB[1] - nearB[0])) < 0.02, 'the two partials coincide to within 0.02 Hz');
    // and the offset shown is the model's null
    const shown = await page.textContent('#centsOut');
    assert.equal(shown, '+' + W.nullCents(2, 1, 1, B, B).toFixed(1));
    await ctx.close();
  } finally { await browser.close(); }
});

test('page: stopping, hiding the tab and the stop button all take every string to zero', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, ctx } = await open(browser);
    await page.click('#play');
    assert.equal(await page.isVisible('#stopbar'), true);
    await page.click('#stopAll');
    await page.waitForTimeout(30);
    let s = await page.evaluate(() => window.__audio.snapshot());
    assert.ok(s.osc.every((o) => o.amp < 1e-9));
    assert.equal(await page.isVisible('#stopbar'), false);
    await page.click('#play');
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(30);
    s = await page.evaluate(() => window.__audio.snapshot());
    assert.ok(s.osc.every((o) => o.amp < 1e-9), 'silent when the tab is hidden');
    assert.ok((await page.evaluate(() => window.__audio.suspended)) >= 1);
    await ctx.close();
  } finally { await browser.close(); }
});

test('page: the mystery string does not show its answer until it is locked in, and then shows the true one', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, ctx, errors } = await open(browser);
    await page.click('#modeMyst');
    assert.equal(await page.isVisible('#stringControls'), false, 'the stiffness knob is not on show');
    assert.equal(await page.isVisible('#bval'), false);
    assert.equal(await page.isVisible('#lowOn'), false);
    assert.equal(await page.locator('[data-snap]').count(), 0);
    assert.equal((await page.innerHTML('#pairTable')).trim(), '');
    assert.equal((await page.innerHTML('#nullStrip')).trim(), '');
    const before = (await page.textContent('#picture')) + (await page.textContent('#mystPanel'));
    assert.ok(!/Hz\)/.test(before), 'no partial frequencies in the captions while hidden');
    assert.ok(!/silent at/i.test(before));
    await page.check('#hidePic');
    assert.equal(await page.locator('.beat-row').count(), 0, 'picture hidden on request');
    await page.uncheck('#hidePic');
    assert.equal(await page.locator('.beat-row').count(), 1);
    // lock in somewhere, then compare with the model's answer for the string the page shows
    await page.fill('#cents', '10');
    await page.click('#lockIn');
    const result = await page.textContent('#mystResult');
    const m = result.match(/The beat-free place was ([+−][\d.]+) cents \(stiffness B = ([\d.]+)\)/);
    assert.ok(m, result);
    const B = Number(m[2]);
    const nul = W.nullCents(2, 1, 1, B, B);
    // B is printed to 5 decimals (an error of up to 5e-6, about 0.013 cents of null) and the null to 2 (0.005)
    assert.ok(Math.abs(Number(m[1].replace('−', '-')) - nul) < 0.02, `${m[1]} vs ${nul}`);
    const e = result.match(/you were ([\d.]+) cents (low|high)/);
    assert.ok(e, result);
    assert.ok(Math.abs(Number(e[1]) - Math.abs(10 - nul)) < 0.02, `error ${e[1]} vs ${Math.abs(10 - nul)}`);
    assert.equal(e[2], 10 < nul ? 'low' : 'high');
    assert.ok(await page.locator('[data-snap]').count() >= 1, 'answer revealed after the lock');
    assert.equal(await page.isDisabled('#lockIn'), true, 'one lock per string');
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('page: 390 px phone and reduced motion: no sideways scroll, no moving cursor', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, ctx } = await open(browser, { viewport: { width: 390, height: 800 }, reducedMotion: 'reduce' });
    await page.selectOption('#nparts', '8');
    await page.click('#play');
    await page.waitForTimeout(200);
    const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert.ok(o.sw <= o.cw, `scrollWidth ${o.sw} > ${o.cw}`);
    const vis = await page.evaluate(() => Array.from(document.querySelectorAll('[data-cursor]')).map((l) => l.getAttribute('visibility')));
    assert.ok(vis.length >= 4 && vis.every((v) => v === 'hidden'), 'no cursor under reduced motion');
    await ctx.close();
  } finally { await browser.close(); }
});

/* ---- the real audio engine: the page's own graph rendered by Chromium's OfflineAudioContext ---- */
const OFFLINE = () => {
  const Real = window.OfflineAudioContext;
  window.__off = null;
  window.AudioContext = class extends Real {
    constructor() { super(1, 12000 * 11, 12000); window.__off = this; }
  };
};
async function openOffline(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(OFFLINE);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(URL_);
  return { page, ctx, errors };
}
async function renderOffline(page) {
  const data = await page.evaluate(async () => {
    const buf = await window.__off.startRendering();
    return Array.from(buf.getChannelData(0));
  });
  return Float32Array.from(data);
}

test('real engine: the page\'s graph, rendered by Chromium, beats at the model rate and the snap button silences it', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const SR = 12000, F = 261.63, B = 0.002;
    const pr = W.pairs({ F, B, N: 2, cents: 0 })[0];
    let { page, ctx, errors } = await openOffline(browser);
    await page.click('#play');
    const x = await renderOffline(page);
    const env = bandEnvelope(x.slice(Math.round(0.5 * SR)), SR, 2 * F - 80, 2 * F + 80);
    const rate = envelopeRate(env, SR, 0.5);
    assert.ok(Math.abs(rate - pr.hz) / pr.hz < 0.02, `real engine beat ${rate} vs ${pr.hz}`);
    assert.ok(envelopeDepth(env, SR, 0.5) > 0.3);
    await ctx.close();
    ({ page, ctx, errors } = await openOffline(browser));
    await page.click('[data-snap]');
    await page.click('#play');
    const y = await renderOffline(page);
    const envY = bandEnvelope(y.slice(Math.round(0.5 * SR)), SR, 2 * F - 80, 2 * F + 80);
    assert.ok(envelopeDepth(envY, SR, 0.5) < 0.02, `real engine depth at the snap ${envelopeDepth(envY, SR, 0.5)}`);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('real engine: loudest settings the page allows, start to finish, stay under the cap and never start with a jump', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const SR = 12000;
    for (const [n, b, c, note] of [['8', '100', '25', '4'], ['4', '45', '0', '0'], ['2', '0', '-20', '2']]) {
      const { page, ctx } = await openOffline(browser);
      await page.selectOption('#note', note);
      await page.selectOption('#nparts', n);
      await page.fill('#bval', b);
      await page.fill('#cents', c);
      await page.fill('#vol', '100');
      await page.click('#play');
      const x = await renderOffline(page);
      const pk = peak(x);
      assert.ok(pk <= W.SAFETY.masterMax + 1e-4, `peak ${pk}`);
      assert.ok(pk > 0.02, 'it is actually playing');
      let early = 0;
      for (let i = 0; i < Math.round(0.01 * SR); i++) early = Math.max(early, Math.abs(x[i]));
      assert.ok(early < 0.01, `first 10 ms reaches ${early}`);
      let first20 = 0;
      for (let i = 0; i < Math.round(0.05 * SR); i++) first20 = Math.max(first20, Math.abs(x[i]));
      assert.ok(first20 < 0.5 * pk, `first 50 ms ${first20} against peak ${pk}`);
      await ctx.close();
    }
  } finally { await browser.close(); }
});

test('real engine: the pure-tone buffer holds the two frequencies the page says and is quiet in the gap', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const SR = 12000;
    const { page, ctx } = await openOffline(browser);
    await page.uncheck('#autoPlay');     // otherwise each change plays a tone, and the first one rendered would be the wrong one
    await page.selectOption('#sineBase', '440');
    await page.fill('#sCents', '12.5');
    await page.fill('#vol', '100');
    await page.click('#playPair');
    const x = await renderOffline(page);
    const f2 = 880 * Math.pow(2, 12.5 / 1200);
    const a = x.slice(Math.round(0.2 * SR), Math.round(0.8 * SR));
    const b = x.slice(Math.round(1.55 * SR), Math.round(2.15 * SR));
    const g = W.masterGain(1);
    assert.ok(toneLevel(a, SR, 440) > 0.45 * g && toneLevel(a, SR, 880) < 0.02 * g);
    assert.ok(toneLevel(b, SR, f2) > 0.45 * g && toneLevel(b, SR, 440) < 0.02 * g);
    for (let i = Math.round(1.02 * SR); i < Math.round(1.33 * SR); i++) assert.ok(Math.abs(x[i]) < 1e-4);
    assert.ok(peak(x) <= 0.5 * g + 1e-4);
    await ctx.close();
  } finally { await browser.close(); }
});

test('real engine: the levels quoted in the README are what Chromium renders (default string, default and full volume)', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const SR = 12000;
    const dbfs = (x) => 20 * Math.log10(Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length));
    const run = async (vol) => {
      const { page, ctx } = await openOffline(browser);
      if (vol != null) await page.fill('#vol', String(vol));
      await page.click('#play');
      const x = await renderOffline(page);
      await ctx.close();
      return x.slice(Math.round(1 * SR), Math.round(10 * SR));
    };
    const def = await run(null), full = await run(100);
    const dDef = dbfs(Array.from(def)), dFull = dbfs(Array.from(full));
    assert.ok(Math.abs(dDef - -31.2) < 0.5, `default RMS ${dDef} dBFS`);
    assert.ok(Math.abs(dFull - -19.2) < 0.5, `full-slider RMS ${dFull} dBFS`);
    assert.ok(peak(def) <= W.masterGain(W.SAFETY.defaultVolume) + 1e-4);
    assert.ok(peak(full) <= W.SAFETY.masterMax + 1e-4);
  } finally { await browser.close(); }
});

test('page: the pure-tone controls make no sound until Play the pair is pressed, and none again after Stop', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, ctx, errors } = await open(browser);
    const sources = () => page.evaluate(() => window.__audio.sources);
    // autoplay-after-change is on by default, but nothing is armed yet
    await page.selectOption('#sineBase', '880');
    await page.fill('#sCents', '7');
    await page.click('[data-snudge="5"]');
    await page.click('[data-snudge="-1"]');
    await page.focus('#sCents'); await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.__audio.ctxs.length), 0, 'no context from the pure-tone controls');
    assert.equal(await sources(), 0);
    // pressing the play button starts it and arms replay
    await page.click('#playPair');
    assert.equal(await sources(), 1);
    await page.waitForTimeout(350);
    await page.click('[data-snudge="1"]');
    await page.waitForTimeout(100);
    assert.equal(await sources(), 2, 'armed: a nudge replays');
    // stopping disarms it: touching the controls is silent again
    await page.click('#stopAll');
    await page.waitForTimeout(350);
    await page.click('[data-snudge="1"]'); await page.fill('#sCents', '3'); await page.selectOption('#sineBase', '220');
    await page.waitForTimeout(500);
    assert.equal(await sources(), 2, 'disarmed by Stop');
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

/* ---- added after review ---- */

test('page: the plots are drawn at the size they are shown, so their text is readable on a phone, and stays so after a resize', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, ctx, errors } = await open(browser, { viewport: { width: 390, height: 844 } });
    await page.selectOption('#nparts', '8');
    const sizes = () => page.evaluate(() => Array.from(document.querySelectorAll('svg.plot')).map((svg) => {
      const sc = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
      return Array.from(svg.querySelectorAll('text')).map((t) => parseFloat(getComputedStyle(t).fontSize) * sc);
    }).flat());
    let px = await sizes();
    assert.ok(px.length > 30, `${px.length} labels`);
    assert.ok(Math.min(...px) >= 11.5, `smallest rendered label at 390 px: ${Math.min(...px)} px`);
    const sw = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert.ok(sw.sw <= sw.cw, 'no sideways scroll');
    // each plot is as wide as its box
    const fit = () => page.evaluate(() => ['picture', 'sineStrip'].map((id) => [document.getElementById(id).clientWidth, document.querySelector('#' + id + ' svg.plot').viewBox.baseVal.width]));
    for (const [box, vb] of await fit()) assert.ok(Math.abs(box - vb) <= 4, `box ${box} viewBox ${vb}`);
    // widen the window: the plots follow and are still readable
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.waitForTimeout(400);
    for (const [box, vb] of await fit()) assert.ok(Math.abs(box - vb) <= 4, `after resize: box ${box} viewBox ${vb}`);
    px = await sizes();
    assert.ok(Math.min(...px) >= 11.5 && Math.max(...px) <= 13, `after resize ${Math.min(...px)}..${Math.max(...px)} px`);
    // the range sliders are a finger tall
    const h = await page.evaluate(() => ['cents', 'vol', 'bval', 'sCents'].map((id) => document.getElementById(id).getBoundingClientRect().height));
    assert.ok(Math.min(...h) >= 40, `slider heights ${h}`);
    assert.equal(await page.evaluate(() => window.__audio.ctxs.length), 0, 'redrawing makes no sound');
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('page: with the upper string four times as stiff one press silences all four pairs; with equal stiffness it does not', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, ctx, errors } = await open(browser);
    await page.selectOption('#nparts', '8');
    // equal stiffness: three places on the scale (the fourth is off it), and a beating pair left after a snap
    assert.equal(await page.locator('#snaps button').count(), 3);
    await page.click('[data-snap]');
    let msg = await page.textContent('#benchReadout');
    assert.ok(/Pair 1 is silent here; the rest still beat/.test(msg) && !/four times/.test(msg), msg);
    // four times as stiff: every pair is silent at the same place, one jump button, one label under one place
    await page.selectOption('#stiffRatio', '4');
    const btns = await page.locator('#snaps button').allTextContents();
    assert.deepEqual(btns, ['Silence pairs 1–4 together (+5.2)']);
    await page.click('[data-snap]');
    msg = await page.textContent('#benchReadout');
    assert.ok(/Every pair is silent at this setting/.test(msg) && /four times as stiff/.test(msg) && /each pair goes quiet in a different place/.test(msg), msg);
    assert.deepEqual(await page.locator('#nullStrip .tick-label').allTextContents(), ['1–4']);
    const beats = await page.locator('#pairTable tbody tr td:nth-child(3)').allTextContents();
    assert.deepEqual(beats, ['0', '0', '0', '0']);
    // an ideal string is silent everywhere at 0 cents for a different reason, and the page does not credit the stiffness
    await page.fill('#bval', '0');
    await page.click('#snapPure');
    msg = await page.textContent('#benchReadout');
    assert.ok(/Every pair is silent/.test(msg) && !/four times/.test(msg), msg);
    // twice as stiff: back to one silent pair at a time
    await page.fill('#bval', '20');
    await page.selectOption('#stiffRatio', '2');
    await page.click('[data-snap]');
    msg = await page.textContent('#benchReadout');
    assert.ok(/Pair 1 is silent here; the rest still beat/.test(msg), msg);
    assert.equal(await page.evaluate(() => window.__audio.ctxs.length), 0);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('page: a tall column of equal pure-tone settings stays inside the drawing and says how many it holds', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const ctx0 = await browser.newContext({ viewport: { width: 1000, height: 900 } });
    const page = await ctx0.newPage();
    await page.addInitScript(() => { try { localStorage.setItem('wo80.sine', JSON.stringify([5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, -3, 12])); } catch (e) { /* none */ } });
    await page.goto(URL_);
    const cy = await page.evaluate(() => Array.from(document.querySelectorAll('#sineStrip circle')).map((c) => +c.getAttribute('cy')));
    assert.equal(cy.length, 14, 'every setting is drawn');
    assert.ok(Math.min(...cy) >= 14 && Math.max(...cy) <= 80, `dots from ${Math.min(...cy)} to ${Math.max(...cy)}`);
    assert.deepEqual(await page.locator('#sineStrip .dot-count').allTextContents(), ['×12']);
    assert.ok(/14 settings/.test(await page.textContent('#sineStats')));
    await ctx0.close();
  } finally { await browser.close(); }
});

test('page: replay in the pure-tone section is always stated in words, can be turned off, and the bench disarms it', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, ctx, errors } = await open(browser);
    const sources = () => page.evaluate(() => window.__audio.sources);
    assert.ok(/Replay is off/.test(await page.textContent('#replayState')));
    assert.ok(await page.locator('#replayOff').isHidden());
    await page.click('#playPair');
    assert.ok(/Replay is on/.test(await page.textContent('#replayState')));
    assert.ok(await page.locator('#replayOff').isVisible());
    // the pair has ended and the Stop button has gone, yet replay is still stated and can be turned off
    await page.waitForTimeout(2800);
    assert.ok(await page.locator('#stopbar').isHidden());
    assert.ok(/Replay is on/.test(await page.textContent('#replayState')));
    await page.click('#replayOff');
    assert.ok(/Replay is off/.test(await page.textContent('#replayState')));
    const n = await sources();
    await page.focus('#sCents'); await page.keyboard.press('ArrowRight');
    await page.click('[data-snudge="5"]');
    await page.waitForTimeout(500);
    assert.equal(await sources(), n, 'turned off: nothing replays');
    // arm again, then use the bench: the bench disarms it
    await page.click('#playPair');
    assert.ok(/Replay is on/.test(await page.textContent('#replayState')));
    await page.click('#play');
    assert.ok(/Replay is off/.test(await page.textContent('#replayState')));
    const m = await sources();
    await page.click('[data-snudge="1"]'); await page.waitForTimeout(400);
    assert.equal(await sources(), m, 'bench play disarms replay');
    // unticking the box is also stated
    await page.click('#playPair');
    await page.uncheck('#autoPlay');
    assert.ok(/Replay is off/.test(await page.textContent('#replayState')));
    assert.ok(await page.locator('#replayOff').isHidden());
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

/* A model of the recorded gain automation: the value of a gain at time t, from the events recorded before event number
 * `upto` (events share clock ticks, so the order they were recorded in, not their time stamps, says what came first). */
function gainTimeline(events) {
  const byId = new Map();
  events.forEach((e, idx) => { if (e.kind !== 'gain.gain') return; if (!byId.has(e.id)) byId.set(e.id, []); byId.get(e.id).push({ ...e, idx }); });
  return (id, t, upto) => {
    let v0 = 1, tg = 1, tc = 0, t0 = -Infinity;
    const at = (x) => (tc > 0 ? tg + (v0 - tg) * Math.exp(-(x - t0) / tc) : tg);
    for (const e of byId.get(id) || []) {
      if (e.idx >= upto) break;
      if (e.type === 'value') { v0 = tg = e.v; tc = 0; t0 = e.t; }
      else { v0 = at(e.t); tg = e.v; tc = e.tc; t0 = e.t; }
    }
    return at(t);
  };
}

test('page: a string\'s frequency is only ever assigned directly while that oscillator is inaudible', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, ctx, errors } = await open(browser);
    await page.click('#play');
    await page.waitForTimeout(100);
    await page.selectOption('#nparts', '8');             // partials 3..8 appear: never used, so they may jump to pitch while silent
    await page.waitForTimeout(700);
    await page.uncheck('#lowOn'); await page.waitForTimeout(700); await page.check('#lowOn');   // silent for 0.7 s, then back
    await page.selectOption('#nparts', '2'); await page.selectOption('#nparts', '8');          // gone and back at once: no jump is allowed
    await page.fill('#bval', '70');
    await page.click('#play'); await page.waitForTimeout(700); await page.click('#play');       // stop, 0.7 s of quiet, start again
    await page.waitForTimeout(100);
    const D = await page.evaluate(() => {
      const oscs = window.__audio.nodes.filter((n) => n.kind === 'osc').map((n) => ({ f: n.frequency.id, pg: n.out.gain.id, str: n.out.out.gain.id }));
      return { events: window.__audio.events, oscs };
    });
    const gain = gainTimeline(D.events);
    let assigned = 0;
    for (const o of D.oscs) {
      const vs = D.events.map((e, idx) => ({ ...e, idx })).filter((e) => e.id === o.f && e.type === 'value');
      assert.equal(vs[0].v, 100, 'the first assignment is the creation value');
      for (const e of vs.slice(1)) {
        assigned++;
        const audible = gain(o.pg, e.t, e.idx) * gain(o.str, e.t, e.idx);
        assert.ok(audible < 1e-4, `frequency assigned while audible (effective gain ${audible}: string ${gain(o.str, e.t, e.idx)}, partial ${gain(o.pg, e.t, e.idx)}, event ${e.idx} at ${e.t.toFixed(3)} s)`);
      }
    }
    assert.ok(assigned >= 8, `${assigned} direct frequency assignments were exercised`);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('real engine: a string starts on its own pitch, with no sweep up from a lower note', { skip }, async () => {
  const browser = await chromium.launch();
  try {
    const SR = 12000;
    const { page, ctx, errors } = await openOffline(browser);
    await page.fill('#vol', '100');
    await page.uncheck('#upOn');                      // the lower string alone: partials at 261.6 and 523.5 Hz
    await page.click('#play');
    const x = await renderOffline(page);
    const dominant = (t0, len) => {
      const n0 = Math.round(t0 * SR), N = Math.round(len * SR);
      let best = 0, bf = 0;
      for (let f = 60; f <= 1300; f += 4) {
        let re = 0, im = 0;
        for (let i = 0; i < N; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)); const a = 2 * Math.PI * f * (n0 + i) / SR; re += w * x[n0 + i] * Math.cos(a); im += w * x[n0 + i] * Math.sin(a); }
        const m = Math.hypot(re, im); if (m > best) { best = m; bf = f; }
      }
      return bf;
    };
    const seen = [];
    for (let t = 0; t < 0.35; t += 0.025) seen.push(dominant(t, 0.04));
    for (const f of seen) assert.ok(Math.abs(f - 261.63) <= 8, `dominant frequency during the onset: ${seen}`);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});
