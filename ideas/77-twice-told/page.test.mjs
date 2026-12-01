// Tests of the page itself, in a real (headless) Chromium opened on index.html from disk.
// Run from the repo root: node --test ideas/77-twice-told/page.test.mjs      (about 30 s)
//
// They need Playwright with Chromium (the same thing tools/smoke.mjs needs). Without it every
// test here is skipped, and says so; the model's own tests do not depend on a browser.
//
// What is checked: that the browser builds the same towns as Node, bit for bit; that the
// words on the page are the model's numbers; that nothing large repaints more than three
// times a second whatever the reader does (measured two ways: the page's own count, and the
// brightness of the canvas sampled from outside); that "reduce motion" is honoured; that
// long runs can be stopped; and that every control can be pushed to its ends. The tests marked
// "review" pin what an independent review changed, and each fails on the page as it was before.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const T = require('./twicetold.js');
const R = require('./results.js');
const URL_ = pathToFileURL(path.join(here, 'index.html')).href;

let chromium = null;
try { chromium = require('playwright').chromium; } catch {
  try {
    const root = execSync('npm root -g', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    chromium = createRequire(path.join(root, 'noop.js'))('playwright').chromium;
  } catch { /* no Playwright: skip */ }
}
let browser = null, launchError = '';
before(async () => {
  if (!chromium) return;
  try { browser = await chromium.launch(); } catch (e) { launchError = String(e.message).split('\n')[0]; }
});
after(async () => { if (browser) await browser.close(); });
const need = (t) => { if (!browser) { t.skip(chromium ? `Chromium would not start: ${launchError}` : 'Playwright is not installed'); return false; } return true; };

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const DESK = { viewport: { width: 1280, height: 900 } };

async function open(options = DESK) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`uncaught: ${e.message}`));
  await page.goto(URL_);
  await page.waitForFunction(() => window.__twiceTold && window.__twiceTold.fingerprint);
  return { context, page, errors };
}
const pct = (x, d) => { const v = 100 * x; if (d === undefined) d = v >= 99.95 ? 0 : v < 0.995 ? 2 : 1; return v.toFixed(d) + '%'; };
const setSlider = (page, id, v) => page.evaluate(([id, v]) => { const s = document.getElementById(id); s.value = String(v); s.dispatchEvent(new Event('input', { bubbles: true })); }, [id, v]);
const text = (page, id) => page.evaluate((id) => document.getElementById(id).textContent, id);
const sliderFor = (share) => Math.round(1000 * Math.sqrt(share));

/** At most `limit` of the given times in any window of one second. */
function worstSecond(times) {
  let worst = 0;
  for (let i = 0; i < times.length; i++) { let j = i; while (j < times.length && times[j] - times[i] < 1000) j++; worst = Math.max(worst, j - i); }
  return worst;
}

/** Start sampling the mean brightness of the town canvas every ~35 ms, from outside the app. */
async function startSampler(page) {
  await page.evaluate(() => {
    const small = document.createElement('canvas'); small.width = 16; small.height = 16;
    const sx = small.getContext('2d', { willReadFrequently: true });
    window.__lum = [];
    window.__lumTimer = setInterval(() => {
      sx.drawImage(document.getElementById('town'), 0, 0, 16, 16);
      const d = sx.getImageData(0, 0, 16, 16).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      window.__lum.push([performance.now(), s / 256 / 255]);
    }, 35);
  });
}
async function stopSampler(page) {
  const lum = await page.evaluate(() => { clearInterval(window.__lumTimer); return window.__lum; });
  // a "large change" = brightness of the whole town moving by more than 5% of full scale between samples
  const jumps = [];
  for (let i = 1; i < lum.length; i++) if (Math.abs(lum[i][1] - lum[i - 1][1]) > 0.05) jumps.push(lum[i][0]);
  return { samples: lum.length, jumps };
}

test('the page opens from disk at phone and desktop sizes: no errors, no sideways scroll, and it has drawn a town', async (t) => {
  if (!need(t)) return;
  for (const vp of [PHONE, DESK]) {
    const { context, page, errors } = await open(vp);
    const info = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth, iw: window.innerWidth,
      outcome: document.getElementById('outcome').textContent,
      disabled: document.getElementById('share').disabled,
      viewport: !!document.querySelector('meta[name="viewport"][content="width=device-width, initial-scale=1"]'),
      scripts: Array.from(document.scripts).map((s) => s.getAttribute('src')),
    }));
    assert.ok(info.sw <= info.iw + 1, `content ${info.sw}px wide in a ${info.iw}px window`);
    assert.ok(info.viewport);
    assert.deepEqual(info.scripts, ['twicetold.js', 'results.js', 'app.js'], 'classic scripts, nothing from the network');
    assert.match(info.outcome, /^41 believed first\. In the end \d+ believe/);
    assert.equal(info.disabled, true, 'the slider is locked until a guess is made');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the browser builds the same towns as Node, bit for bit, and says so', async (t) => {
  if (!need(t)) return;
  const { context, page, errors } = await open();
  const inBrowser = await page.evaluate(() => {
    const T = window.TwiceTold;
    const run = (o, n) => { const j = T.ensemble(o, n, 1); j.step(n); return { k: Array.from(j.kStar), p: Array.from(j.pStar), before: Array.from(j.before) }; };
    return { fp: T.fingerprint(), a: run({ L: 32 }, 60), b: run({ L: 24, ties: 0.4, easy: 0.05, wrap: true }, 40), c: run({ L: 20, wiring: 'diag', need: 3 }, 40) };
  });
  const run = (o, n) => { const j = T.ensemble(o, n, 1); j.step(n); return { k: Array.from(j.kStar), p: Array.from(j.pStar), before: Array.from(j.before) }; };
  assert.equal(inBrowser.fp, T.fingerprint());
  assert.equal(inBrowser.fp, R.fingerprint);
  assert.deepEqual(inBrowser.a, run({ L: 32 }, 60));
  assert.deepEqual(inBrowser.b, run({ L: 24, ties: 0.4, easy: 0.05, wrap: true }, 40));
  assert.deepEqual(inBrowser.c, run({ L: 20, wiring: 'diag', need: 3 }, 40));
  assert.match(await text(page, 'fingerSaid'), new RegExp(`exactly the towns the tests do.*${R.fingerprint}`));
  assert.deepEqual(errors, []);
  await context.close();
});

test('guess, hunt, find: the words are the model\'s numbers, on a phone, by touch', async (t) => {
  if (!need(t)) return;
  const { context, page, errors } = await open(PHONE);
  const town = T.buildTown({ L: 32, seed: 1 }), tip = T.tipping(town, true);
  await page.tap('#guessChips button[data-v="0.2"]');
  assert.equal(await page.evaluate(() => document.getElementById('share').disabled), false);
  assert.match(await text(page, 'guessSaid'), /Your guess: 20%/);
  for (const share of [0.03, 0.06, tip.kStar / 1024 - 0.012]) {
    await setSlider(page, 'share', sliderFor(share));
    const k = Math.round((sliderFor(share) / 1000) ** 2 * 1024), r = T.spread(town, k);
    assert.equal(r.full, false);
    assert.match(await text(page, 'outcome'), new RegExp(`^${k} believed first\\. In the end ${r.believers.toLocaleString('en-US')} believe \\(`));
    assert.equal(await page.evaluate(() => document.getElementById('found').hidden), true, 'nothing is given away before the town has tipped');
  }
  // step one household at a time across the tipping point with the + button
  const kNow = () => page.evaluate(() => window.__twiceTold.S.k);
  await setSlider(page, 'share', sliderFor((tip.kStar - 2) / 1024));
  for (let i = 0; i < 12 && (await kNow()) < tip.kStar; i++) await page.tap('#more');
  assert.equal(await kNow(), tip.kStar);
  assert.match(await text(page, 'outcome'), /In the end everyone believes/);
  const found = await text(page, 'found');
  assert.match(found, new RegExp(`tips at its ${tip.kStar}(st|nd|rd|th) first believer: ${pct(tip.kStar / 1024).replace('.', '\\.')}`));
  assert.match(found, new RegExp(`With ${tip.kStar - 1}, ${pct(tip.before / 1024).replace('.', '\\.')} believe in the end`));
  assert.match(found, /You guessed 20%: 2\.\d times what it took/);
  assert.match(await text(page, 'monitor'), /never rising\. The believers end in 1 block, a rectangle; the largest is 32 × 32/);
  // one fewer, and the checks on a stalled town
  await page.tap('#less');
  assert.match(await text(page, 'monitor'), /never rising\. The believers end in \d+ blocks?, (all rectangles|a rectangle)/);
  // another town is another tipping point
  await page.tap('#another');
  const tip2 = T.tipping(T.buildTown({ L: 32, seed: 2 }));
  assert.notEqual(tip2.kStar, tip.kStar);
  await setSlider(page, 'share', sliderFor(0.3)); await setSlider(page, 'share', sliderFor(0.01));
  const bracket = await page.evaluate(() => { const S = window.__twiceTold.S; return [S.seenNotMax, S.seenFullMin]; });
  assert.ok(bracket[0] < tip2.kStar - 1 && bracket[1] >= tip2.kStar, `bracket ${bracket} around ${tip2.kStar}`);
  assert.match(await text(page, 'found'), new RegExp(`^This town had not tipped with ${bracket[0]} first believers and had with ${bracket[1]}, `), 'seen from both sides is a bracket, not the answer');
  assert.doesNotMatch(await text(page, 'found'), new RegExp(`${tip2.kStar}(st|nd|rd|th)`));
  assert.doesNotMatch(await text(page, 'handList'), /town 2/);
  await setSlider(page, 'share', sliderFor((tip2.kStar - 2) / 1024));
  for (let i = 0; i < 12 && (await kNow()) < tip2.kStar; i++) await page.tap('#more');
  assert.match(await text(page, 'found'), new RegExp(`tips at its ${tip2.kStar}(st|nd|rd|th) first believer`));
  assert.match(await text(page, 'handList'), /town 1 at .*town 2 at .*Every town has its own/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('two hundred towns, and every size: the page reports what the model gives, and a long run can be stopped', async (t) => {
  if (!need(t)) return;
  const { context, page, errors } = await open();
  await page.click('#guessChips button[data-v="0.5"]');
  await page.click('#runMany');
  await page.waitForFunction(() => /Half of these 200 towns/.test(document.getElementById('manySaid').textContent), null, { timeout: 30000 });
  const s = T.runEnsemble({ L: 32 }, 200, 1);
  const many = await text(page, 'manySaid');
  assert.ok(many.includes(`have tipped by ${pct(s.median)} first believers (95% interval for that median: ${pct(s.lo)} to ${pct(s.hi)})`), many);
  assert.ok(many.includes(`One in ten has tipped by ${pct(s.q10)}, and one in ten holds out past ${pct(s.q90)}`), many);
  assert.ok(many.includes('You guessed 50%.'));
  const ref = R.series.find((x) => x.key === 'plain').rows.find((r) => r.L === 32);
  assert.ok(many.includes(`The long run of 4,000 such towns, made in advance, gives ${pct(ref.median, 2)} (${pct(ref.lo, 2)} to ${pct(ref.hi, 2)})`), many);
  assert.match(await text(page, 'atShare'), /At the 4\.0% on the slider, 0 of 200 have tipped/);

  await page.click('#sizeChips button[data-v="larger"]');
  await page.waitForFunction(() => /128 × 128/.test(document.getElementById('sizesSaid').textContent) && document.getElementById('stopSizes').hidden, null, { timeout: 60000 });
  const said = await text(page, 'sizesSaid');
  for (const L of [8, 16, 32, 64, 128]) assert.ok(said.includes(`${L} × ${L}: ${pct(T.runEnsemble({ L }, 200, 1).median)}`), `${L}: ${said}`);
  assert.ok(said.includes('it takes a smaller share to tip it') && said.includes('You said a larger share.'));
  assert.equal(await page.evaluate(() => document.getElementById('theorem').hidden), false);

  // a long run, stopped: the biggest town, 200 of them
  await setSlider(page, 'size', 10);
  await page.click('#runMany');
  await page.click('#stopMany');
  const prog = await text(page, 'progMany');
  assert.match(prog, /^stopped after \d+ towns$/);
  assert.ok(Number(prog.match(/\d+/)[0]) < 200);
  assert.equal(await page.evaluate(() => document.getElementById('runMany').disabled), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('nothing large repaints more than three times a second: slider, held keys, fast taps, buttons, knobs', async (t) => {
  if (!need(t)) return;
  const { context, page, errors } = await open();
  await page.click('#guessChips button[data-v="0.1"]');
  const tip = T.tipping(T.buildTown({ L: 32, seed: 1 }));
  const lo = sliderFor(tip.kStar / 1024) - 40, hi = sliderFor(tip.kStar / 1024) + 15;
  const largeTimes = () => page.evaluate(() => window.__twiceTold.largePaints.slice());
  await startSampler(page);
  const t0 = await page.evaluate(() => performance.now());

  // (1) the slider thrown back and forth across the tipping point, 50 times in about 1.5 s
  for (let i = 0; i < 50; i++) { await setSlider(page, 'share', i % 2 ? lo : hi); await page.waitForTimeout(25); }
  // (2) arrow keys hammered on the slider, across the tipping point
  await setSlider(page, 'share', sliderFor(tip.kStar / 1024));
  await page.focus('#share');
  for (let i = 0; i < 30; i++) { await page.keyboard.press(i % 2 ? 'ArrowRight' : 'ArrowLeft'); await page.keyboard.press(i % 2 ? 'ArrowRight' : 'ArrowLeft'); }
  // (3) the ± buttons, fast, across the tipping point
  await page.evaluate((k) => { const d = window.__twiceTold; d.S.k = k; }, tip.kStar);
  for (let i = 0; i < 30; i++) await page.click(i % 2 ? '#more' : '#less', { delay: 0 });
  // (4) "Another town" and "Watch it spread", fast
  await setSlider(page, 'share', sliderFor(0.09));
  for (let i = 0; i < 20; i++) await page.click('#another', { delay: 0 });
  for (let i = 0; i < 12; i++) { await page.click('#watch', { delay: 0 }); await page.waitForTimeout(60); }
  // (5) the knobs: size, rule, wiring, back again
  for (let i = 0; i < 12; i++) { await setSlider(page, 'size', i % 2 ? 2 : 6); await page.waitForTimeout(40); }
  for (let i = 0; i < 10; i++) await page.click(`#need button[data-v="${i % 2 ? 2 : 1}"]`, { delay: 0 });
  for (let i = 0; i < 10; i++) await page.click(`#wiring button[data-v="${i % 2 ? 'grid' : 'diag'}"]`, { delay: 0 });
  await page.click('#resetTown');
  // (6) the proof board: a held key and fast taps on the square that completes the town
  await page.click('#boardShow');
  await page.focus('#board button[data-c="0"]');
  for (let i = 0; i < 40; i++) await page.keyboard.press('Enter');
  for (let i = 0; i < 20; i++) await page.click('#board button[data-c="0"]', { delay: 0 });
  for (let i = 0; i < 12; i++) await page.click(i % 2 ? '#boardShow' : '#boardClear', { delay: 0 });
  await page.waitForTimeout(700);
  const boardTimes = await page.evaluate(() => window.__twiceTold.largeBoardPaints.slice());
  assert.ok(boardTimes.length >= 4, `the board was provoked (${boardTimes.length} large repaints)`);
  assert.ok(worstSecond(boardTimes) <= 3, `the board: ${worstSecond(boardTimes)} large repaints in one second`);
  const boardNow = await page.evaluate(() => ({ said: document.getElementById('boardSaid').textContent, dark: document.querySelectorAll('#board button.first').length, seeds: window.__twiceTold.S.board.seeds.size }));
  assert.equal(boardNow.dark, boardNow.seeds, 'and the board ends up showing the first believers it has');

  const times = (await largeTimes()).filter((x) => x >= t0);
  const { samples, jumps } = await stopSampler(page);
  assert.ok(times.length >= 8, `the test did provoke large repaints (${times.length})`);
  assert.ok(worstSecond(times) <= 3, `by the page's own count: ${worstSecond(times)} large repaints in one second`);
  assert.ok(samples > 150, 'the canvas was sampled throughout');
  assert.ok(jumps.length >= 5, `brightness did jump (${jumps.length} times), so the sampler can see a repaint`);
  assert.ok(worstSecond(jumps) <= 3, `by the canvas's brightness: ${worstSecond(jumps)} large changes in one second`);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 395, `large repaints ${Math.round(times[i] - times[i - 1])} ms apart`);
  // and when the dust settles the canvas shows what the model says, not something stale
  assert.equal(await page.evaluate(() => window.__twiceTold.settled()), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('with "reduce motion" the spread is not animated, and the page says why', async (t) => {
  if (!need(t)) return;
  const { context, page, errors } = await open({ viewport: { width: 800, height: 900 }, reducedMotion: 'reduce' });
  await page.click('#guessChips button[data-v="0.1"]');
  await setSlider(page, 'share', sliderFor(0.2));
  await page.click('#watch');
  assert.equal(await page.evaluate(() => window.__twiceTold.S.anim), null);
  assert.match(await text(page, 'outcome'), /Not animated, because your device asks for reduced motion/);
  await page.click('#watch');
  assert.equal((await text(page, 'outcome')).match(/Not animated/g).length, 1, 'said once, not once per press');
  await page.waitForFunction(() => window.__twiceTold.settled(), null, { timeout: 3000 }); // the finished town, within one repaint gap
  // without the setting, the same press does animate, and ends on the finished town
  const moving = await open({ viewport: { width: 800, height: 900 } });
  await moving.page.click('#guessChips button[data-v="0.1"]');
  await setSlider(moving.page, 'share', sliderFor(0.2));
  await moving.page.click('#watch');
  assert.notEqual(await moving.page.evaluate(() => window.__twiceTold.S.anim), null);
  await moving.page.waitForFunction(() => window.__twiceTold.S.anim === null && window.__twiceTold.settled(), null, { timeout: 15000 });
  assert.deepEqual(errors.concat(moving.errors), []);
  await moving.context.close();
  await context.close();
});

test('every knob to both ends, on a phone: the page always says something true and never a NaN', async (t) => {
  if (!need(t)) return;
  const { context, page, errors } = await open(PHONE);
  await page.tap('#guessChips button[data-v="0.05"]');
  // Every control at each of its ends at least once, in 28 combinations: each end of the three
  // switches with two of the five slider patterns, at the smallest town; then the largest town
  // with every slider pattern and the switches at alternate ends.
  const patterns = [[0, 0, 0], [7, 6, 4], [7, 0, 0], [0, 6, 0], [0, 0, 4]];
  const settings = [];
  let n = 0;
  for (const needV of [1, 2, 4]) for (const wiring of ['grid', 'diag']) for (const wrap of [0, 1]) {
    for (let j = 0; j < 2; j++) { const [ties, easy, never] = patterns[(n++) % 5]; settings.push({ size: 0, needV, wiring, wrap, ties, easy, never }); }
  }
  patterns.forEach(([ties, easy, never], i) => settings.push({ size: 10, needV: [1, 2, 4, 2, 4][i], wiring: i % 2 ? 'diag' : 'grid', wrap: i % 2, ties, easy, never }));
  assert.equal(settings.length, 29);
  let checked = 0;
  for (const st of settings) {
    await setSlider(page, 'size', st.size);
    await page.tap(`#need button[data-v="${st.needV}"]`);
    await page.tap(`#wiring button[data-v="${st.wiring}"]`);
    await page.tap(`#wrap button[data-v="${st.wrap}"]`);
    await setSlider(page, 'ties', st.ties); await setSlider(page, 'easy', st.easy); await setSlider(page, 'never', st.never);
    for (const v of [0, 1000, 300]) {
      await setSlider(page, 'share', v);
      const got = await page.evaluate(() => ({
        all: ['outcome', 'monitor', 'shareOut', 'knobSaid', 'found', 'manySaid', 'sizesSaid', 'thumbsHead'].map((id) => document.getElementById(id).textContent).join(' | '),
        o: window.__twiceTold.S.opts, k: window.__twiceTold.S.k, believers: window.__twiceTold.S.view.believers, sw: document.documentElement.scrollWidth,
      }));
      assert.ok(!/NaN|undefined|Infinity|null/.test(got.all), got.all);
      assert.ok(!/Check failed/.test(got.all), got.all);
      assert.ok(got.sw <= 391, `sideways scroll with ${JSON.stringify(st)}`);
      const L = [8, 256][st.size / 10], N = L * L;
      const town = T.buildTown(Object.assign({}, got.o, { seed: 1 }));
      assert.equal(got.o.L, L);
      assert.equal(got.o.never, [0, 0.01, 0.02, 0.05, 0.1][st.never]); assert.equal(got.o.target, st.never ? 0.9 : 1);
      assert.equal(got.believers, T.spread(town, got.k).believers, JSON.stringify(st));
      if (v === 0) assert.equal(got.believers, 0);
      if (v === 1000) { assert.equal(got.believers, town.M); assert.ok(town.M <= N && (st.never ? town.M < N : town.M === N)); }
    }
    checked++;
  }
  await page.tap('#resetTown');
  assert.deepEqual(await page.evaluate(() => window.__twiceTold.S.opts), { L: 32, need: 2, wiring: 'grid', wrap: false, ties: 0, easy: 0, never: 0, target: 1 });
  assert.deepEqual(errors, []);
  await context.close();
});

test('the proof board: by touch and by keyboard, fewer than the side never wins', async (t) => {
  if (!need(t)) return;
  const { context, page, errors } = await open();
  await page.click('#boardShow');
  assert.match(await text(page, 'boardSaid'), /^8 first believers\. In the end everyone believes\. Exposed sides: 32 at the start, 32 at the end.*That is the fewest possible\./);
  // take one away with the keyboard: focus the first square, space toggles it
  await page.focus('#board button[data-c="0"]');
  await page.keyboard.press('Space');
  assert.match(await text(page, 'boardSaid'), /^7 first believers\. In the end 49 of 64 believe\. Exposed sides: 28 at the start, 28 at the end.*fewer than 32.*could not have worked/);
  // arrows move the focus; enter adds a first believer somewhere useless
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.c), '17');
  await page.keyboard.press('Enter');
  assert.match(await text(page, 'boardSaid'), /^8 first believers\./);
  // review: a group of toggle buttons, with no grid roles that would need rows and cannot be pressed
  const roles = await page.evaluate(() => {
    const board = document.getElementById('board');
    return {
      board: board.getAttribute('role'), label: board.getAttribute('aria-label'),
      gridRoles: document.querySelectorAll('[role="grid"], [role="row"], [role="gridcell"]').length,
      cells: Array.from(board.children).map((b) => [b.tagName, b.getAttribute('role'), b.getAttribute('aria-pressed'), /^Row \d+, column \d+: /.test(b.getAttribute('aria-label'))]),
      tabStops: Array.from(board.children).filter((b) => b.tabIndex === 0).length,
    };
  });
  assert.equal(roles.board, 'group'); assert.match(roles.label, /8 by 8 households.*arrow keys/i);
  assert.equal(roles.gridRoles, 0);
  assert.equal(roles.cells.length, 64);
  for (const [tag, role, pressed, labelled] of roles.cells) { assert.equal(tag, 'BUTTON'); assert.equal(role, null); assert.ok(pressed === 'true' || pressed === 'false'); assert.ok(labelled); }
  assert.equal(roles.cells.filter((c) => c[2] === 'true').length, 8, 'the pressed buttons are the first believers');
  assert.equal(roles.tabStops, 1, 'one tab stop; the arrow keys do the rest');
  await page.selectOption('#boardSize', '5');
  await page.click('#boardScatter');
  assert.match(await text(page, 'boardSaid'), /^5 first believers\./);
  assert.equal(await page.evaluate(() => document.getElementById('board').children.length), 25);
  assert.deepEqual(errors, []);
  await context.close();
});

// ------------------------------------------------------------------ what the review changed

test('review: an overshoot gives a bracket, not the answer; the tipping point is found only by closing in on it', async (t) => {
  if (!need(t)) return;
  const { context, page, errors } = await open(PHONE);
  const town = T.buildTown({ L: 32, seed: 1 }), tip = T.tipping(town);
  const exact = new RegExp(`${tip.kStar}(st|nd|rd|th)|${pct(tip.kStar / 1024).replace('.', '\\.')}`);
  const state = () => page.evaluate(() => { const d = window.__twiceTold; return { found: d.S.found, hand: d.S.hand.length, gap: d.stairGap, k: d.S.k }; });
  await page.tap('#guessChips button[data-v="0.5"]');
  // one jump far past the tipping point: the town on screen has tipped, and that is all the page says
  await setSlider(page, 'share', 700);
  assert.equal((await state()).k, 502);
  assert.match(await text(page, 'outcome'), /In the end everyone believes/);
  let found = await text(page, 'found');
  assert.match(found, /^This town had not tipped with 41 first believers and had with 502, so it tips somewhere above 41 and no higher than 502\. Close in on it/);
  assert.doesNotMatch(found, exact, 'the exact tipping point is not printed');
  assert.doesNotMatch(found, /You guessed/);
  assert.equal(await page.evaluate(() => document.getElementById('handList').hidden), true, 'and nothing is logged as found by hand');
  assert.deepEqual(await state(), { found: false, hand: 0, gap: [41, 502], k: 502 }, 'the chart leaves the bracket blank');
  // closing in from below narrows the bracket and still does not give it away
  await setSlider(page, 'share', sliderFor((tip.kStar - 3) / 1024));
  const below = (await state()).k;
  assert.ok(below > 41 && below < tip.kStar - 1);
  found = await text(page, 'found');
  assert.match(found, new RegExp(`had not tipped with ${below} first believers and had with 502`));
  assert.doesNotMatch(found, exact);
  assert.deepEqual((await state()).gap, [below, 502]);
  // one household at a time: the reveal comes exactly when the town goes over
  for (let k = below + 1; k <= tip.kStar; k++) {
    await page.tap('#more');
    const st = await state();
    assert.equal(st.k, k); assert.equal(st.found, k === tip.kStar, `at ${k}`);
  }
  found = await text(page, 'found');
  assert.match(found, new RegExp(`^This town tips at its ${tip.kStar}(st|nd|rd|th) first believer: ${pct(tip.kStar / 1024).replace('.', '\\.')} of the town\\. With ${tip.kStar - 1}, `));
  assert.match(found, /You guessed 50%: 6\.\d times what it took/);
  assert.match(await text(page, 'handList'), /^Found by hand so far: town 1 at /);
  assert.deepEqual(await state(), { found: true, hand: 1, gap: null, k: tip.kStar });
  // a town that has only ever been seen tipped has no bracket to report
  await page.tap('#another');
  await setSlider(page, 'share', 700);
  await page.tap('#another');
  assert.equal(await page.evaluate(() => document.getElementById('found').hidden), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('review: before the first guess the knobs are locked with the slider, so the town the guess is about has stalled', async (t) => {
  if (!need(t)) return;
  const { context, page, errors } = await open();
  const knobs = () => page.evaluate(() => Array.from(document.querySelectorAll('.knobs input, .knobs button')).map((e) => e.disabled));
  const before = await knobs();
  assert.equal(before.length, 13, 'four sliders, eight switches and the reset button');
  assert.ok(before.every(Boolean), 'all locked');
  assert.equal(await page.evaluate(() => document.getElementById('knobLock').hidden), false);
  // pressing them changes nothing: the town is still the plain one, and it has stalled as the guess box says
  for (const sel of ['#need button[data-v="1"]', '#wiring button[data-v="diag"]', '#wrap button[data-v="1"]', '#resetTown']) await page.click(sel, { force: true });
  const now = await page.evaluate(() => { const d = window.__twiceTold; return { opts: d.S.opts, tipped: d.S.view.tipped, k: d.S.k }; });
  assert.deepEqual(now, { opts: { L: 32, need: 2, wiring: 'grid', wrap: false, ties: 0, easy: 0, never: 0, target: 1 }, tipped: false, k: 41 });
  assert.match(await text(page, 'guessBox'), /With the few first believers shown, the rumour has stalled\./);
  assert.match(await text(page, 'outcome'), /^41 believed first\. In the end \d+ believe \(.*and then nothing more can happen\.$/);
  // the first guess unlocks them, and they work
  await page.click('#guessChips button[data-v="0.1"]');
  assert.ok((await knobs()).every((d) => d === false));
  assert.equal(await page.evaluate(() => document.getElementById('knobLock').hidden), true);
  await page.click('#need button[data-v="1"]');
  assert.equal(await page.evaluate(() => window.__twiceTold.S.opts.need), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('review: the theorem paragraph belongs to the plain town and is never left under a changed town\'s result', async (t) => {
  if (!need(t)) return;
  const { context, page, errors } = await open();
  const shown = () => page.evaluate(() => { const el = document.getElementById('theorem'); return !el.hidden && el.offsetParent !== null; });
  const swept = () => page.waitForFunction(() => /128 × 128/.test(document.getElementById('sizesSaid').textContent) && document.getElementById('stopSizes').hidden, null, { timeout: 120000 });
  await page.click('#guessChips button[data-v="0.2"]');
  assert.equal(await shown(), false, 'nothing measured yet');
  await page.click('#sizeChips button[data-v="smaller"]');
  await swept();
  assert.equal(await shown(), true);
  assert.match(await text(page, 'theorem'), /a theorem says it never stops/);
  assert.match(await text(page, 'lambdaSaid'), /for your towns 128 across/);
  // the size knob alone does not change what the sweep measured
  await setSlider(page, 'size', 6);
  assert.equal(await shown(), true);
  assert.match(await text(page, 'sizesSaid'), /128 × 128.*smaller share to tip it/);
  // a changed rule: the paragraph goes at once, and stays away under the changed town's own result
  await page.click('#need button[data-v="3"]');
  assert.equal(await shown(), false);
  assert.equal(await text(page, 'sizesSaid'), '');
  await page.click('#runSizes');
  await swept();
  assert.match(await text(page, 'sizesSaid'), /With this town \(it takes three neighbours\) the tipping share rises as the town grows/);
  assert.equal(await shown(), false, 'no "it keeps falling" under a result that says it rises');
  // back to the plain town: nothing is claimed until the plain town has been measured again
  await page.click('#resetTown');
  assert.equal(await shown(), false);
  await page.click('#runSizes');
  await swept();
  assert.equal(await shown(), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('review: what the page says about stubborn households is the long run, with the robust result first', async (t) => {
  if (!need(t)) return;
  const { context, page, errors } = await open();
  const row = (key, L) => R.series.find((x) => x.key === key).rows.find((r) => r.L === L);
  const p1 = (key, L) => pct(row(key, L).median, 1);
  const p2 = (key, L) => pct(row(key, L).median, 2);
  const never = await text(page, 'neverSaid'), all = await text(page, 'neverAllSaid');
  assert.ok(never.includes(`it takes ${p2('never001', 256)} of a town 256 across for nine in ten of the rest to believe, ${p2('never001', 512)} at 512 across and ${p2('never001', 1024)} at 1,024, where the plain town needs ${p2('plain90', 256)}, ${p2('plain90', 512)} and ${p2('plain90', 1024)} for the same`), never);
  const left = R.stubborn.find((x) => x.L === 256 && !x.wrap).leftMedian;
  assert.ok(all.includes(`from ${p1('never001all', 32)} at 32 across to ${p1('never001all', 256)} at 256`) && all.includes(`has all but ${left} of the households that can be convinced already believing`), all);
  assert.ok(all.includes(`from ${p1('never001most', 32)} at 32 across to ${p1('never001most', 256)} at 256`), all);
  const cliff = await text(page, 'neverCliffSaid');
  assert.ok(cliff.includes(`already has ${pct(row('never001', 256).before, 1)} of the rest believing, where the plain town has ${pct(row('plain90', 256).before, 1)}`), cliff);
  const para = await page.evaluate(() => document.getElementById('neverSaid').parentElement.textContent);
  assert.match(para, /cannot fall to nothing.*Gravner and McDonald, 1997/);
  assert.ok(para.indexOf('nine in ten of the rest to believe') < para.indexOf('Insist on all of the rest'), 'the nine-in-ten result comes first');
  const body = await page.evaluate(() => document.body.textContent);
  assert.doesNotMatch(body, /turns the headline round|blocks the row|largest simulations in print/);
  // the page's own table carries the rows the paragraph leans on
  const table = await text(page, 'resultsBody');
  for (const key of ['plain90', 'never001', 'never001most', 'never001all', 'never001wrapall']) assert.ok(table.includes(R.series.find((x) => x.key === key).label), key);
  assert.deepEqual(errors, []);
  await context.close();
});
