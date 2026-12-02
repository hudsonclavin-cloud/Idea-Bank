#!/usr/bin/env node
// What the page does in a real browser: sound, flashing, and frame cost. Headless Chromium via Playwright
// (skips itself with exit code 0 if Playwright is not installed). Run from the repo root:
//     node ideas/83-rosette/browser.mjs            (about 2 minutes)
//     node ideas/83-rosette/browser.mjs --quick    (about 40 seconds: fewer frames, dark scheme only)
//
// 1. SOUND. No AudioContext exists until a user gesture; one exists after. Every cue is rendered offline through the
//    page's own audio graph (compressor, soft clipper, master gain) and its peak measured, alone and with the
//    worst case stacked at one instant (a pop for every gem, every bounce, the launch and a stop, all at once).
// 2. FLASHING. The page is stepped frame by frame at a fixed 1/60 s (its debug hook, ?debug), the canvas is read
//    back every frame, and the mean luminance of each of 40 tiles (8 x 5, each about 2.5% of the screen, a little
//    under the area WCAG's older drafts give for a flash that counts) and of the whole screen is analysed by flash.mjs.
//    Scenarios: a cascade on a board built to pop twelve gems in one corner; mashing fire, hint and next every frame
//    while the aim jumps about; and an aim swept across its whole range at 600 degrees a second, far faster than a
//    finger or a held key can (a gem's halo lights each time the path crosses it). Run in dark and light, with and
//    without the calm switch, and with the system's reduced-motion setting. Two controls strobe the canvas on purpose
//    (the whole screen at 6 Hz, and one tile at 6 Hz) and must be flagged.
// 4. CONTROLS. By keyboard, mouse-wheel-free touch (Chrome DevTools touch events) and tap: aiming moves the dial by the
//    amounts the README says, mashing Space starts one shot, dragging away from where you started is finer, a whole run
//    played with the hint ends on the summary, nothing scrolls sideways at 390 px or in landscape, no console errors.
// 3. FRAME COST. Milliseconds of JavaScript per frame (simulation plus drawing) for aiming and flying frames, and
//    the real requestAnimationFrame intervals over a few seconds of play. Headless Chromium draws on the CPU, so this
//    is a pessimistic figure compared with a phone's GPU, not an estimate of it.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { worstRegion, widestRange } from './flash.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PAGE = pathToFileURL(path.join(HERE, 'index.html')).href;
const QUICK = process.argv.includes('--quick');

let chromium = null;
try {
  const req = createRequire(import.meta.url);
  try {
    ({ chromium } = req('playwright'));
  } catch {
    const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
    ({ chromium } = createRequire(path.join(root, 'noop.js'))('playwright'));
  }
} catch {
  chromium = null;
}
if (!chromium) {
  console.log('browser.mjs: Playwright is not installed; skipping.');
  process.exit(0);
}

let failures = 0;
const check = (cond, what) => {
  if (!cond) {
    failures++;
    console.log(`  FAIL ${what}`);
  }
};
const fmt = (x, d = 3) => (typeof x === 'number' ? x.toFixed(d) : String(x));
const FPS = 60;

async function open(browser, opts) {
  const ctx = await browser.newContext({
    viewport: opts.viewport || { width: 1280, height: 800 },
    isMobile: !!opts.mobile,
    hasTouch: !!opts.mobile,
    deviceScaleFactor: opts.dpr || 1,
    colorScheme: opts.scheme || 'dark',
    reducedMotion: opts.reduced ? 'reduce' : 'no-preference',
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  if (opts.countAudio) {
    await page.addInitScript(() => {
      window.__acCount = 0;
      const A = window.AudioContext;
      if (A) {
        window.AudioContext = function (...a) {
          window.__acCount++;
          return new A(...a);
        };
        window.AudioContext.prototype = A.prototype;
      }
    });
  }
  await page.goto(PAGE + '?debug=1&seed=11');
  await page.waitForFunction(() => !!window.__rosette);
  return { ctx, page, errors };
}

// ------------------------------------------------------------------------------------------------ 1. sound
async function soundChecks(browser) {
  console.log('\n1. Sound');
  {
    const { ctx, page } = await open(browser, { countAudio: true });
    await page.waitForTimeout(1500);
    const before = await page.evaluate(() => ({ made: window.__acCount, started: window.RosetteAudio.Sound.started }));
    check(before.made === 0 && before.started === false, 'an AudioContext was created before any gesture');
    await page.mouse.click(640, 400);
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({ made: window.__acCount, started: window.RosetteAudio.Sound.started }));
    check(after.made === 1 && after.started === true, 'no AudioContext after a click');
    console.log(`   AudioContexts before any gesture: ${before.made}; after a click: ${after.made}`);
    await ctx.close();
  }
  const { ctx, page } = await open(browser, {});
  const res = await page.evaluate(async () => {
    const Sound = window.RosetteAudio.Sound;
    const off = new OfflineAudioContext(2, 44100 * 14, 44100);
    Sound.unlock(off);
    const singles = [
      ['fire', () => Sound.fire()],
      ['bounce', () => Sound.bounce(3, 0.2)],
      ['take', () => Sound.take(0)],
      ['pop', () => Sound.pop(0, 0, 0)],
      ['pop (11th, top of the ladder)', () => Sound.pop(3, 11, 0)],
      ['stop', () => Sound.stop()],
      ['aim tick', () => Sound.aimTick(100)],
      ['lock-in', () => Sound.lockIn(200, true)],
      ['ui', () => Sound.ui()],
    ];
    const marks = [];
    let t = 1.0;
    for (const [name, fn] of singles) {
      marks.push({ name, t });
      off.suspend(t).then(() => {
        fn();
        off.resume();
      });
      t += 0.9;
    }
    // worst case: everything at one instant
    const tStack = t + 0.3;
    marks.push({ name: 'WORST CASE: launch + 8 bounces + take + 12 pops + stop at once', t: tStack });
    off.suspend(tStack).then(() => {
      Sound.fire();
      for (let k = 0; k < 8; k++) Sound.bounce(k, 0);
      Sound.take(1);
      for (let i = 0; i < 12; i++) Sound.pop(i % 5, i, 0);
      Sound.stop();
      off.resume();
    });
    const buf = await off.startRendering();
    const L = buf.getChannelData(0);
    const Rr = buf.getChannelData(1);
    const sr = buf.sampleRate;
    const peakIn = (a, b) => {
      let p = 0;
      for (let i = Math.floor(a * sr); i < Math.min(L.length, Math.floor(b * sr)); i++) p = Math.max(p, Math.abs(L[i]), Math.abs(Rr[i]));
      return p;
    };
    const rmsIn = (a, b) => {
      let s = 0;
      let n = 0;
      for (let i = Math.floor(a * sr); i < Math.min(L.length, Math.floor(b * sr)); i++) {
        s += L[i] * L[i] + Rr[i] * Rr[i];
        n += 2;
      }
      return Math.sqrt(s / n);
    };
    const out = marks.map((m, i) => ({ name: m.name, peak: peakIn(m.t, m.t + 0.85), rms: rmsIn(m.t, m.t + 0.85) }));
    let overall = 0;
    for (let i = 0; i < L.length; i++) overall = Math.max(overall, Math.abs(L[i]), Math.abs(Rr[i]));
    return { out, overall, before: peakIn(0, 0.9) };
  });
  for (const r of res.out) console.log(`   ${r.name.padEnd(66)} peak ${fmt(r.peak)}   rms ${fmt(r.rms)}`);
  console.log(`   largest sample anywhere in the render: ${fmt(res.overall)}`);
  check(res.overall <= 1.0, `a rendered sample exceeded full scale (${res.overall})`);
  const single = res.out.filter((r) => !r.name.startsWith('WORST'));
  check(single.every((r) => r.peak < 0.4), 'a single cue peaks at 0.4 of full scale or more');
  check(res.out[res.out.length - 1].peak <= 1.0, 'the worst-case stack clipped past full scale');
  await ctx.close();
}

// ------------------------------------------------------------------------------------------------ 2. flashing
/** Runs inside the page: steps frame by frame, reads back tile luminance. Returns frames x 41 (40 tiles + whole screen). */
async function sampleScenario(page, scenario, frames) {
  return page.evaluate(
    async ({ scenario, frames }) => {
      const r = window.__rosette;
      const R = r.R;
      const rows = [];
      const grab = () => {
        const l = r.luma(64, 40);
        const tiles = new Array(40).fill(0);
        let all = 0;
        for (let y = 0; y < 40; y++) {
          for (let x = 0; x < 64; x++) {
            const v = l[y * 64 + x];
            tiles[Math.floor(y / 8) * 8 + Math.floor(x / 8)] += v / 64;
            all += v;
          }
        }
        tiles.push(all / l.length);
        rows.push(tiles);
      };
      const step = () => {
        r.advance(1 / 60, 1);
        grab();
      };
      r.advance(1 / 60, 5);
      r.press(); // start a run
      r.advance(1 / 60, 20);
      if (scenario === 'cascade') {
        // twelve gems of one colour in three touching groups in one corner of the table
        const gems = [];
        const pts = [[0.3, 0.25], [0.42, 0.3], [0.54, 0.28], [0.28, 0.5], [0.4, 0.56], [0.52, 0.52], [0.32, 0.05], [0.44, 0.1], [0.56, 0.08], [0.6, 0.35], [0.62, 0.5], [0.5, 0.4]];
        for (const p of pts) gems.push({ x: p[0], y: p[1], c: 0 });
        const board = { K: 8, gems };
        const sol = R.solve(board);
        board.par = sol.par;
        r.loadBoard(board);
        r.advance(1 / 60, 90);
        let n = 0;
        for (const shot of sol.plan.concat(sol.plan)) {
          r.setPsiDeg(shot.psi / R.DEG);
          r.advance(1 / 60, 6);
          r.fire();
          for (let i = 0; i < 700 && r.S.mode === 'flight'; i++) step(), n++;
          for (let i = 0; i < 25; i++) step(), n++;
        }
        while (n < frames) step(), n++;
        return { rows, note: `par ${sol.par}, ${gems.length} gems` };
      }
      if (scenario === 'mash') {
        const b = R.generate(3, 4);
        r.loadBoard(b);
        let seed = 12345;
        const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
        for (let f = 0; f < frames; f++) {
          r.fire(); // every frame, as a held Space or a mashed button would
          r.press();
          r.setPsiDeg((rnd() * 2 - 1) * 75);
          if (f % 20 === 0) r.hint();
          if (r.S.mode === 'summary') r.press();
          step();
        }
        return { rows, note: `${r.S.shots} shots on the last board` };
      }
      if (scenario === 'sweep') {
        r.loadBoard(R.generate(5, 4));
        let seed = 777;
        const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
        for (let f = 0; f < frames; f++) {
          r.setPsiDeg(f < frames / 2 ? ((f * 10 + 75) % 150) - 75 : (rnd() * 2 - 1) * 75);
          step();
        }
        return { rows, note: '10 degrees a frame, then random' };
      }
      if (scenario === 'strobe-all' || scenario === 'strobe-tile') {
        r.loadBoard(R.generate(5, 4));
        const c = document.getElementById('stage');
        const g = c.getContext('2d');
        for (let f = 0; f < frames; f++) {
          r.advance(1 / 60, 1);
          g.setTransform(1, 0, 0, 1, 0, 0);
          g.fillStyle = f % 10 < 5 ? '#ffffff' : '#000000';
          if (scenario === 'strobe-all') g.fillRect(0, 0, c.width, c.height);
          else g.fillRect(0, 0, c.width / 8, c.height / 5);
          grab();
        }
        return { rows, note: '6 Hz strobe' };
      }
      return { rows, note: '' };
    },
    { scenario, frames },
  );
}

function analyse(rows) {
  const tiles = rows.map((r) => r.slice(0, 40));
  const whole = rows.map((r) => [r[40]]);
  const t = worstRegion(tiles, FPS);
  const w = worstRegion(whole, FPS);
  const strict = worstRegion(tiles, FPS, { thr: 0.02, darkerBelow: 1.1 });
  let range = 0;
  for (let r = 0; r < 40; r++) range = Math.max(range, widestRange(tiles.map((x) => x[r]), FPS));
  return { tile: t, whole: w, strict, range, wholeRange: widestRange(whole.map((x) => x[0]), FPS) };
}

async function flashChecks(browser) {
  console.log('\n2. Flashing (tiles of about 2.5% of the screen; 10% relative-luminance swings; a flash is an opposing pair)');
  const N = QUICK ? 360 : 720;
  const runs = [];
  const configs = QUICK
    ? [{ scheme: 'dark', calm: false }, { scheme: 'dark', calm: true }]
    : [{ scheme: 'dark', calm: false }, { scheme: 'dark', calm: true }, { scheme: 'light', calm: false }, { scheme: 'light', calm: true }, { scheme: 'dark', calm: null, reduced: true }];
  // controls first: the analyser must flag a strobe
  {
    const { ctx, page } = await open(browser, { scheme: 'dark' });
    for (const sc of ['strobe-all', 'strobe-tile']) {
      const { rows } = await sampleScenario(page, sc, 180);
      const a = analyse(rows);
      console.log(`   CONTROL ${sc.padEnd(12)} worst tile ${a.tile.flashes} flashes/s, whole screen ${a.whole.flashes} flashes/s`);
      check(a.tile.flashes > 3, `control ${sc} was not flagged by the tile analysis (${a.tile.flashes})`);
      if (sc === 'strobe-all') check(a.whole.flashes > 3, 'the whole-screen strobe was not flagged');
    }
    await ctx.close();
  }
  console.log('   scenario   scheme  calm   frames  tile flashes/s  tile range/s  whole-screen/s  strict(0.02) tile/s   flash effects granted / softened / refused');
  for (const cfg of configs) {
    for (const sc of ['cascade', 'mash', 'sweep']) {
      const { ctx, page, errors } = await open(browser, { scheme: cfg.scheme, reduced: cfg.reduced });
      if (cfg.calm !== null) await page.evaluate((c) => window.__rosette.setCalm(c), cfg.calm);
      const calmNow = await page.evaluate(() => window.__rosette.stats().calm);
      if (cfg.reduced) check(calmNow === true, 'reduced motion did not turn the calm switch on by default');
      const { rows, note } = await sampleScenario(page, sc, N);
      const a = analyse(rows);
      const st = await page.evaluate(() => window.__rosette.stats());
      const label = cfg.reduced ? 'reduced' : cfg.calm ? 'on' : 'off';
      console.log(`   ${sc.padEnd(9)}  ${cfg.scheme.padEnd(6)}  ${label.padEnd(7)}${String(rows.length).padStart(5)}   ${String(a.tile.flashes).padStart(8)}      ${fmt(a.range).padStart(8)}        ${String(a.whole.flashes).padStart(6)}           ${String(a.strict.flashes).padStart(6)}            ${st.flashGranted} / ${st.flashSoft} / ${st.refused}   (${note})`);
      check(a.tile.flashes <= 3, `${sc} ${cfg.scheme} calm=${label}: a tile flashed ${a.tile.flashes} times in a second`);
      check(a.whole.flashes <= 3, `${sc} ${cfg.scheme} calm=${label}: the whole screen flashed ${a.whole.flashes} times in a second`);
      runs.push({ sc, cfg, a });
      check(errors.length === 0, `page errors: ${errors.join('; ')}`);
      await ctx.close();
    }
  }
  const worstStrict = Math.max(...runs.map((r) => r.a.strict.flashes));
  const worstSwing = Math.max(...runs.map((r) => r.a.range));
  const worstWhole = Math.max(...runs.map((r) => r.a.wholeRange));
  console.log(`   across every run: largest brightness range of any tile within a second ${fmt(worstSwing)} and of the whole screen ${fmt(worstWhole)} (flash threshold 0.1); busiest tile at a 5x stricter threshold (0.02): ${worstStrict} flashes in its worst second`);
}

// ------------------------------------------------------------------------------------------------ 3. frame cost
async function costChecks(browser) {
  console.log('\n3. Frame cost (ms per frame: simulation + drawing + waiting for the canvas to finish)');
  for (const [name, opts] of [['desktop 1280x800', { viewport: { width: 1280, height: 800 }, dpr: 1 }], ['phone 390x844 @2x', { viewport: { width: 390, height: 844 }, dpr: 2, mobile: true }]]) {
    const { ctx, page, errors } = await open(browser, opts);
    const res = await page.evaluate(() => {
      const r = window.__rosette;
      const R = r.R;
      r.press();
      r.advance(1 / 60, 30);
      const time = (n, each) => {
        const a = [];
        for (let i = 0; i < n; i++) {
          if (each) each(i);
          const t0 = performance.now();
          r.advance(1 / 60, 1);
          r.sync();
          a.push(performance.now() - t0);
        }
        return a;
      };
      // (every untimed stretch ends with sync(): the canvas queues its drawing, and a timer must not be charged for the last stretch's backlog)
      const settle = (n) => {
        for (let i = 0; i < n; i++) {
          r.advance(1 / 60, 1);
          r.sync();
        }
      };
      r.loadBoard(R.generate(3, 4));
      settle(90);
      const aim = time(240, (i) => r.setPsiDeg(-60 + ((i * 0.7) % 120)));
      const sol = R.solve(r.S.board);
      const fly = [];
      let peakParticles = 0;
      for (const shot of sol.plan) {
        r.setPsiDeg(shot.psi / R.DEG);
        settle(3);
        r.fire();
        for (let i = 0; i < 700 && r.S.mode === 'flight'; i++) {
          const t0 = performance.now();
          r.advance(1 / 60, 1);
          r.sync();
          fly.push(performance.now() - t0);
          peakParticles = Math.max(peakParticles, r.stats().particles);
        }
        settle(20);
      }
      const t0 = performance.now();
      R.generate(99, 4);
      const gen = performance.now() - t0;
      return { aim, fly, peakParticles, gen, cap: r.stats().particleCap };
    });
    const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
    const line = (label, a) => `${label}: median ${fmt(q(a, 0.5), 2)} ms, 95th percentile ${fmt(q(a, 0.95), 2)} ms, worst ${fmt(Math.max(...a), 2)} ms over ${a.length} frames`;

    console.log(`   ${name}`);
    console.log(`     ${line('aiming ', res.aim)}`);
    console.log(`     ${line('flying ', res.fly)}`);
    console.log(`     most particles alive at once: ${res.peakParticles} (cap ${res.cap}); generating and solving a level-5 board: ${fmt(res.gen, 1)} ms`);
    check(res.peakParticles <= res.cap, 'particle cap exceeded');
    check(errors.length === 0, `page errors: ${errors.join('; ')}`);
    // real requestAnimationFrame intervals while the page plays itself
    const real = await page.evaluate(async (ms) => {
      const r = window.__rosette;
      const R = r.R;
      r.loadBoard(R.generate(7, 4));
      const sol = R.solve(r.S.board);
      let k = 0;
      const id = setInterval(() => {
        if (r.S.mode === 'aim') {
          r.setPsiDeg(sol.plan[k % sol.plan.length].psi / R.DEG);
          r.fire();
          k++;
        } else if (r.S.mode === 'clear') r.press();
      }, 400);
      const n0 = r.frameTimes().length;
      await new Promise((res) => setTimeout(res, ms));
      clearInterval(id);
      return r.frameTimes().slice(n0 + 3); // the first interval spans the synchronous loops above
    }, QUICK ? 2500 : 5000);
    console.log(`     ${line('real rAF intervals', real)}; ${real.filter((x) => x > 33.4).length} frames over 33 ms`);
    await ctx.close();
  }
}

// ------------------------------------------------------------------------------------------------ 4. controls
async function controlChecks(browser) {
  console.log('\n4. Controls');
  const psi = (page) => page.evaluate(() => window.__rosette.S.psi / window.__rosette.R.DEG);
  {
    const { ctx, page, errors } = await open(browser, { scheme: 'light' });
    await page.keyboard.press('Space'); // Play
    await page.waitForTimeout(400);
    const a = await psi(page);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    const b = await psi(page);
    check(b - a >= 0.4 - 1e-9 && b - a <= 0.6, `two left taps moved the aim by ${(b - a).toFixed(4)} degrees (0.4, or a little more if the page stalled long enough for a tap to count as a hold)`);
    await page.keyboard.press('Shift+ArrowRight');
    const b2 = await psi(page);
    check(b2 - b <= -0.05 + 1e-9 && b2 - b >= -0.15, `a shifted right tap moved the aim by ${(b2 - b).toFixed(4)} degrees (0.05, or a little more if the page stalled long enough for it to count as a hold)`);
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(900);
    await page.keyboard.up('ArrowRight');
    const c = await psi(page);
    check(c < b2 - 8 && c > b2 - 40, `holding right for 0.9 s moved the aim by ${(c - b2).toFixed(1)} degrees`);
    for (let i = 0; i < 20; i++) await page.keyboard.press('Space');
    const shots = await page.evaluate(() => window.__rosette.S.shots);
    check(shots === 1, `20 presses of Space started ${shots} shots`);
    console.log(`   keyboard: two taps ${fmt(b - a, 2)} deg (0.40 when nothing stalls), a shifted tap ${fmt(b2 - b, 2)} (0.05 when nothing stalls), 0.9 s hold ${fmt(c - b2, 1)} deg; 20 presses of Space started ${shots} shot`);
    // a whole run with the hint
    let boards = 0;
    for (let n = 0; n < 5; n++) {
      for (let guard = 0; guard < 14; guard++) {
        const mode = await page.evaluate(() => window.__rosette.S.mode);
        if (mode === 'clear') break;
        if (mode === 'aim') {
          await page.keyboard.press('h');
          await page.waitForTimeout(700);
          await page.keyboard.press('Space');
        }
        await page.waitForTimeout(1400);
      }
      if ((await page.evaluate(() => window.__rosette.S.mode)) === 'clear') boards++;
      await page.keyboard.press('Space');
      await page.waitForTimeout(350);
    }
    const end = await page.evaluate(() => ({ mode: window.__rosette.S.mode, stars: window.__rosette.S.run.stars, visible: !document.getElementById('summary').classList.contains('hidden') }));
    check(boards === 5 && end.mode === 'summary' && end.visible, `a run played with hints ended in ${JSON.stringify(end)} after ${boards} boards`);
    console.log(`   a whole run played with the hint and Space: ${boards} boards cleared, ends on the summary with ${end.stars} of 15 stars (hints cap a board at two)`);
    check(errors.length === 0, `page errors: ${errors.join('; ')}`);
    await ctx.close();
  }
  {
    // The star bonus is paid only if Pip gets to bounce n: on a board where the triangle aim (-30 degrees) is stopped
    // after 0.52 s, the triangle needs 1.02 s, so the shot scores its pops (50 + 100) and no bonus; with nothing to stop it, +500.
    const { ctx, page, errors } = await open(browser, { scheme: 'light' });
    await page.keyboard.press('Space'); // Play
    await page.waitForTimeout(300);
    const out = await page.evaluate(() => {
      const h = window.__rosette;
      const R = h.R;
      const play = (board, deg) => {
        h.loadBoard(board);
        h.S.run.score = 0;
        h.setPsiDeg(deg);
        h.fire();
        for (let i = 0; i < 900 && h.S.mode === 'flight'; i++) h.advance(1 / 60, 1);
        return { score: h.S.run.score, banner: document.getElementById('banner').textContent.replace(/\s+/g, ' ').trim() };
      };
      const stopped = R.generate(1, 2);
      const res = R.resolveShot(stopped, -30 * R.DEG);
      const g = R.geometry(30 * R.DEG, 6);
      const clear = { K: 6, par: 1, tolerance: 0.1, seed: 1, level: 2, gems: [{ x: (g.pts[0] + g.pts[2]) / 2, y: (g.pts[1] + g.pts[3]) / 2, c: 0 }] };
      return { stopT: res.stop && res.stop.t, pops: res.pops.length, stopped: play(stopped, -30), clear: play(clear, 30) };
    });
    check(out.stopT !== null && out.stopT < 1.02 && out.pops === 2, `the stopped-triangle setup is not what it was (stop at ${out.stopT}, ${out.pops} pops)`);
    check(out.stopped.score === 150 && !/Triangle/.test(out.stopped.banner), `a shot stopped before its triangle closed scored ${out.stopped.score} (wanted 150) with banner "${out.stopped.banner}"`);
    check(out.clear.score === 550 && /Triangle/.test(out.clear.banner), `an unstopped triangle scored ${out.clear.score} (wanted 550) with banner "${out.clear.banner}"`);
    console.log(`   star bonus: a triangle aim stopped at ${fmt(out.stopT, 2)} s (it needs 1.02 s) scored ${out.stopped.score} with no star banner; an unstopped one scored ${out.clear.score} with "${out.clear.banner}"`);
    check(errors.length === 0, `page errors: ${errors.join('; ')}`);
    await ctx.close();
  }
  {
    // Space fires after a mouse click on Hint, Mute or Calm (the button lets go of focus), and after a click on ? it closes the help
    const { ctx, page, errors } = await open(browser, { scheme: 'light' });
    await page.keyboard.press('Space'); // Play
    await page.waitForTimeout(400);
    const shotsNow = () => page.evaluate(() => window.__rosette.S.shots);
    const got = [];
    for (const id of ['#hintBtn', '#muteBtn', '#calmBtn']) {
      const before = await shotsNow();
      await page.click(id);
      await page.keyboard.press('Space');
      await page.waitForTimeout(200);
      const after = await shotsNow();
      got.push(`${id} ${after - before}`);
      check(after === before + 1, `after a mouse click on ${id}, Space started ${after - before} shots (wanted 1)`);
      const mode = () => page.evaluate(() => window.__rosette.S.mode);
      for (let w = 0; w < 60 && ['flight', 'clearing'].includes(await mode()); w++) await page.waitForTimeout(150);
      if ((await mode()) === 'clear') {
        await page.keyboard.press('Space'); // the shot cleared the board: on to the next
        await page.waitForTimeout(500);
      }
      await page.waitForTimeout(400);
    }
    if ((await page.evaluate(() => window.__rosette.S.mode)) === 'aim') {
      const before = await shotsNow();
      await page.click('#helpBtn');
      await page.keyboard.press('Space');
      const closed = await page.evaluate(() => !window.__rosette.S.helpOpen);
      check(closed && (await shotsNow()) === before, 'after a mouse click on ?, Space did not close the help');
      await page.keyboard.press('Space');
      await page.waitForTimeout(200);
      check((await shotsNow()) === before + 1, 'after closing the help, Space did not fire');
      got.push('#helpBtn closes help, then fires');
    }
    console.log(`   Space after a mouse click on a button fires (shots started: ${got.join('; ')})`);
    check(errors.length === 0, `page errors: ${errors.join('; ')}`);
    await ctx.close();
  }
  {
    const { ctx, page, errors } = await open(browser, { viewport: { width: 390, height: 844 }, mobile: true, dpr: 2 });
    await page.locator('#startBtn').tap();
    await page.waitForTimeout(500);
    const cdp = await ctx.newCDPSession(page);
    const drag = async (x0, y0, x1, y1) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
      for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 12, y: y0 + ((y1 - y0) * i) / 12 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const a = await psi(page);
    await drag(100, 500, 200, 500);
    const b = await psi(page);
    check(Math.abs(b - a + 20) < 0.01, `a 100 px drag right moved the aim ${(b - a).toFixed(2)} degrees, not -20`);
    await page.waitForTimeout(400); // a finger does not lift from a drag and land on Fire in the same instant
    await page.locator('#fireBtn').tap();
    await page.waitForTimeout(300);
    const mode = await page.evaluate(() => window.__rosette.S.mode);
    check(mode === 'flight', `tapping Fire left the page in mode ${mode}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 0, `horizontal overflow ${overflow}px at 390 wide`);
    console.log(`   touch at 390 x 844: a 100 px drag moves the aim ${fmt(b - a, 2)} deg; tapping Fire starts the shot; overflow ${overflow}px`);
    check(errors.length === 0, `page errors: ${errors.join('; ')}`);
    await ctx.close();
  }
  {
    // (a separate page: Chrome's synthetic touch sequences stop producing clicks after two drags in a row, a harness quirk)
    const { ctx, page, errors } = await open(browser, { viewport: { width: 390, height: 844 }, mobile: true, dpr: 2 });
    await page.locator('#startBtn').tap();
    await page.waitForTimeout(500);
    const cdp = await ctx.newCDPSession(page);
    const a = await psi(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 100, y: 500 }] });
    for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 100 + (100 * i) / 12, y: 500 + (300 * i) / 12 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const c = await psi(page);
    check(Math.abs(c - a) > 7 && Math.abs(c - a) < 10.5, `the same drag with 300 px of vertical travel moved the aim ${(c - a).toFixed(2)} degrees`);
    console.log(`   the same 100 px drag while moving 300 px down (finer aim): ${fmt(c - a, 2)} deg`);
    check(errors.length === 0, `page errors: ${errors.join('; ')}`);
    await ctx.close();
  }
  for (const [name, vp, mobile] of [['landscape phone 844 x 390', { width: 844, height: 390 }, true], ['small phone 320 x 568', { width: 320, height: 568 }, true]]) {
    const { ctx, page, errors } = await open(browser, { viewport: vp, mobile, dpr: 2 });
    await page.evaluate(() => {
      const r = window.__rosette;
      r.advance(1 / 60, 30);
      r.press();
      r.advance(1 / 60, 30);
      r.hint();
      r.advance(1 / 60, 30);
    });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const controlsInside = await page.evaluate(() => {
      const r = document.getElementById('fireBtn').getBoundingClientRect();
      return r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight;
    });
    check(overflow <= 0 && controlsInside, `${name}: overflow ${overflow}px, Fire button inside the screen: ${controlsInside}`);
    console.log(`   ${name}: overflow ${overflow}px, the Fire button is on screen: ${controlsInside}`);
    check(errors.length === 0, `page errors: ${errors.join('; ')}`);
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser, { reduced: true });
    const calm = await page.evaluate(() => window.__rosette.stats().calm);
    const pressed = await page.getAttribute('#calmBtn', 'aria-pressed');
    check(calm === true && pressed === 'true', 'reduced motion did not turn the calm switch on');
    console.log(`   with the system's reduced-motion setting: calm effects start ${calm ? 'on' : 'off'} and the switch shows it (aria-pressed=${pressed})`);
    await ctx.close();
  }
}
const browser = await chromium.launch();
try {
  await soundChecks(browser);
  await flashChecks(browser);
  await costChecks(browser);
  await controlChecks(browser);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nall browser checks passed');
process.exit(failures ? 1 : 0);
