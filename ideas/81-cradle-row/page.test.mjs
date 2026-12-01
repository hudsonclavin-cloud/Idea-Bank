// Drives the page in headless Chromium (skips itself if Playwright is not installed).
// Run from the repo root:  node --test ideas/81-cradle-row/page.test.mjs   (about 30 seconds)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PAGE = pathToFileURL(path.join(here, 'index.html')).href;

let chromium = null;
try {
  const req = createRequire(import.meta.url);
  try { ({ chromium } = req('playwright')); } catch {
    const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
    ({ chromium } = createRequire(path.join(root, 'noop.js'))('playwright'));
  }
} catch { chromium = null; }
const skip = chromium ? false : 'Playwright is not installed';

test('stylesheet has no keyframe animations; the only motion is one-shot position and fade transitions', () => {
  const css = fs.readFileSync(path.join(here, 'style.css'), 'utf8');
  assert.ok(!/@keyframes/.test(css));
  assert.ok(!/\banimation\s*:/.test(css));
  const transitions = [...css.matchAll(/transition\s*:\s*([^;]+);/g)].map((m) => m[1]);
  for (const t of transitions) assert.ok(/^(left|opacity|none)\b/.test(t.trim()), t);
  assert.ok(/prefers-reduced-motion/.test(css));
});

async function withPage(opts, fn) {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({
      viewport: opts.viewport, isMobile: !!opts.touch, hasTouch: !!opts.touch, reducedMotion: opts.reduced ? 'reduce' : 'no-preference',
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(PAGE + (opts.query || ''));
    await page.waitForSelector('.stone');
    await fn(page, errors);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
}

async function settle(page) {
  // wait until it is the human's turn again or the game is over
  await page.waitForFunction(() => document.querySelectorAll('.stone.mine').length > 0 || !document.getElementById('review').hidden, null, { timeout: 8000 });
}

test('a whole game on a phone, by touch, with reduced motion: finishes, no overflow, log matches', { skip }, async () => {
  await withPage({ viewport: { width: 390, height: 844 }, touch: true, reduced: true, query: '?seed=4242&level=careful' }, async (page) => {
    let human = 0;
    for (let i = 0; i < 40; i++) {
      await settle(page);
      if (!(await page.locator('#review').isHidden())) break;
      const s = page.locator('.stone.mine').nth(i % 3 < (await page.locator('.stone.mine').count()) ? i % 3 : 0);
      await s.tap();       // first tap previews
      assert.ok((await page.locator('.landing').count()) >= 1, 'preview shows where the chain lands');
      await s.tap();       // second tap flicks
      human++;
      await page.waitForTimeout(80);
    }
    await page.waitForSelector('#review:not([hidden])', { timeout: 8000 });
    const status = await page.locator('#status').innerText();
    assert.match(status, /wins|draw/);
    const you = await page.locator('#log li', { hasText: /^You / }).count();
    assert.equal(you, human);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 0, 'horizontal overflow ' + over);
  });
});

test('held Enter and a burst of taps flick once, not many times', { skip }, async () => {
  await withPage({ viewport: { width: 1280, height: 800 }, reduced: true, query: '?seed=7&level=random' }, async (page) => {
    await settle(page);
    const first = page.locator('.stone.mine').first();
    await first.focus();
    for (let i = 0; i < 25; i++) await page.keyboard.press('Enter', { delay: 0 });
    await page.waitForTimeout(600);
    const you = await page.locator('#log li', { hasText: /^You / }).count();
    // the 25 presses went to a stone that may have been re-enabled for the next turn, so count flicks against the turns played
    const total = await page.locator('#log li').count();
    assert.ok(you >= 1 && you <= total, 'you=' + you + ' total=' + total);
    assert.ok(Math.abs(you - (total - you)) <= 1, 'each flick of yours is answered by exactly one of the computer\'s: you=' + you + ' computer=' + (total - you));
  });
  await withPage({ viewport: { width: 390, height: 844 }, touch: true, reduced: false, query: '?seed=7&level=random' }, async (page) => {
    await settle(page);
    const s = page.locator('.stone.mine').first();
    const box = await s.boundingBox();
    for (let i = 0; i < 12; i++) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(2500);
    const lines = await page.locator('#log li').allInnerTexts();
    const you = lines.filter((l) => l.startsWith('You')).length;
    const cpu = lines.length - you;
    assert.ok(you >= 1 && Math.abs(you - cpu) <= 1, JSON.stringify(lines));
  });
});

test('playing second: the computer moves first; odds toggle labels every flick of yours; ghost view shows a dot per stone', { skip }, async () => {
  await withPage({ viewport: { width: 1280, height: 800 }, reduced: true, query: '?seed=99&seat=1&odds=1&ghost=1&level=perfect' }, async (page) => {
    await settle(page);
    const first = await page.locator('#log li').first().innerText();
    assert.match(first, /^The computer rolled/);
    const mine = await page.locator('.stone.mine').count();
    assert.equal(await page.locator('.stone.mine .odds').count(), mine);
    assert.equal(await page.locator('.stone.mine .odds.best').count() >= 1, true);
    const stones = await page.locator('.stone').count();
    assert.equal(await page.locator('#ghost .gdot').count(), stones);
  });
});

test('held Enter cannot make the board change more than three times in any second (reduced motion, the fastest case)', { skip }, async () => {
  await withPage({ viewport: { width: 1280, height: 800 }, reduced: true, query: '?seed=31&level=random' }, async (page) => {
    await settle(page);
    // record the time of every change of a stone's position
    await page.evaluate(() => {
      window.__moves = [];
      const mo = new MutationObserver((list) => { for (const m of list) if (m.attributeName === 'style') window.__moves.push(performance.now()); });
      mo.observe(document.getElementById('track'), { attributes: true, subtree: true, attributeFilter: ['style'] });
    });
    await page.locator('.stone.mine').first().focus();
    const t0 = Date.now();
    while (Date.now() - t0 < 4000) {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(15);
      if (!(await page.locator('#review').isHidden())) break;
    }
    const times = await page.evaluate(() => window.__moves);
    assert.ok(times.length >= 4, 'board changed ' + times.length + ' times');
    // group changes within 40 ms into one "board change" (one flick moves several stones in a row; in reduced motion at once)
    const events = [];
    for (const t of times) if (!events.length || t - events[events.length - 1] > 40) events.push(t);
    let worst = 0;
    for (let i = 0; i < events.length; i++) {
      let n = 0;
      for (let j = i; j < events.length && events[j] - events[i] < 1000; j++) n++;
      worst = Math.max(worst, n);
    }
    console.log('held Enter, reduced motion: ' + events.length + ' board changes in 4 s; most in any one second: ' + worst);
    assert.ok(worst <= 3, 'most board changes in one second: ' + worst);
  });
});

test('mashing New game cannot reset the board more than twice a second', { skip }, async () => {
  await withPage({ viewport: { width: 1280, height: 800 }, reduced: true }, async (page) => {
    await page.evaluate(() => {
      window.__resets = [];
      new MutationObserver(() => window.__resets.push(performance.now())).observe(document.getElementById('seedNote'), { childList: true, characterData: true, subtree: true });
    });
    const t0 = Date.now();
    let clicks = 0;
    while (Date.now() - t0 < 2500) { await page.locator('#newGame').click(); clicks++; await page.waitForTimeout(10); }
    await page.waitForTimeout(700);
    const resets = await page.evaluate(() => window.__resets);
    console.log('New game clicked ' + clicks + ' times in 2.5 s: the board reset ' + resets.length + ' times');
    assert.ok(clicks >= 30);
    assert.ok(resets.length <= 6, 'resets: ' + resets.length);
    // the page still works after the storm: a stone can be flicked
    await settle(page);
    assert.ok((await page.locator('.stone.mine').count()) > 0);
  });
});
