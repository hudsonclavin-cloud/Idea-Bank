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
    // the review counts real choices only and says what picking a stone at random would have got
    const review = await page.locator('#review').innerText();
    assert.match(review, /best flick \(or one as good\) on \d+ of your \d+ real choices?/);
    assert.match(review, /Picking a stone at random would have got about \d+\.\d of them/);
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

// ---- the findings of the independent review, pinned ----------------------------------------------

test('keyboard: ticking "show true odds" or arrowing through the menus keeps focus where it is; after a flick it still lands on a stone', { skip }, async () => {
  await withPage({ viewport: { width: 1280, height: 800 }, reduced: true, query: '?seed=12&level=random' }, async (page) => {
    await settle(page);
    const active = () => page.evaluate(() => document.activeElement.id || document.activeElement.className);
    await page.focus('#odds');
    await page.keyboard.press('Space');
    assert.equal(await page.isChecked('#odds'), true);
    assert.equal(await active(), 'odds', 'focus must stay on the checkbox');
    await page.keyboard.press('Space');
    assert.equal(await active(), 'odds');
    // two steps down the Computer menu (new games are coalesced, so wait between them)
    await page.focus('#level');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(800);
    assert.equal(await active(), 'level', 'focus must stay on the Computer menu');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(800);
    assert.equal(await active(), 'level');
    assert.equal(await page.inputValue('#level'), 'careful');
    // the seat menu: the computer then moves first, and focus still stays on the menu
    await page.focus('#seat');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(1800);
    assert.equal(await page.inputValue('#seat'), '1');
    assert.equal(await active(), 'seat');
    await page.waitForSelector('.stone.mine');
    // the keyboard flow that matters is unchanged: flick with Enter, and focus is on one of your stones for the next turn
    await page.locator('.stone.mine').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1500);
    await page.waitForSelector('.stone.mine');
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains('stone') && !document.activeElement.disabled), true, 'focus should be on a stone of yours');
  });
});

test('pointing at a stone says how many stones the flick hands on to, counted from the board, in the three cases the old hint got wrong', { skip }, async () => {
  const seen = { nothing: 0, touching: 0, many: 0 };
  const play = (seed) => withPage({ viewport: { width: 1280, height: 800 }, reduced: true, query: '?seed=' + seed + '&level=random' }, async (page) => {
    for (let turn = 0; turn < 14; turn++) {
      await settle(page);
      if (!(await page.locator('#review').isHidden())) break;
      // the board as the person sees it: cell of every stone, the die, and the text for each of your stones
      const snap = await page.evaluate(() => {
        const stones = [...document.querySelectorAll('.stone')].map((el) => ({
          cell: Number(/cell (\d+)/.exec(el.getAttribute('aria-label'))[1]) - 1, mine: el.classList.contains('mine'), el,
        }));
        const out = { roll: Number(document.getElementById('dieVal').textContent), cells: stones.map((s) => s.cell), mine: [], hints: [] };
        for (const s of stones) if (s.mine) { s.el.focus(); out.mine.push(s.cell); out.hints.push(document.getElementById('hint').textContent); }
        return out;
      });
      const xs = snap.cells.slice().sort((a, b) => a - b);
      snap.mine.forEach((cell, i) => {
        const r = xs.indexOf(cell);
        let hits = 0;
        for (let j = r + 1; j < xs.length; j++) if (xs[j] - j < cell - r + snap.roll) hits++;   // ghost count, independent of the page's code
        const hint = snap.hints[i];
        const ctx = JSON.stringify({ xs, cell, roll: snap.roll, hint });
        if (hits === 0) { assert.match(hint, /^It hands nothing on\./, ctx); seen.nothing++; }
        else {
          assert.ok(hint.includes('It hands on to ' + hits + ' stone' + (hits > 1 ? 's' : '') + '.'), ctx);
          const touching = xs.includes(cell + 1);
          assert.equal(/already touching the next stone/.test(hint), touching, ctx);
          if (touching) seen.touching++;
          if (hits > 1) seen.many++;
        }
        assert.doesNotMatch(hint, /touches nothing/, ctx);
      });
      await page.evaluate(() => document.querySelector('.stone.mine').click());
      await page.waitForTimeout(60);
    }
  });
  await Promise.all([8, 21, 3].map(play));       // three games at once, each in its own browser
  assert.ok(seen.nothing >= 3 && seen.touching >= 3 && seen.many >= 3, 'cases exercised: ' + JSON.stringify(seen));
});

test('the log numbers are not clipped: room for two digits and the dot', { skip }, async () => {
  for (const width of [1280, 390]) {
    await withPage({ viewport: { width, height: 800 }, reduced: true }, async (page) => {
      await page.evaluate(() => {
        const ol = document.getElementById('log');
        for (let i = 0; i < 12; i++) { const li = document.createElement('li'); li.textContent = 'a line'; ol.appendChild(li); }
      });
      const m = await page.evaluate(() => {
        const ol = document.getElementById('log'), li = ol.querySelector('li');
        const c = document.createElement('canvas').getContext('2d');
        c.font = getComputedStyle(li).font;
        return { pad: parseFloat(getComputedStyle(ol).paddingLeft), marker: c.measureText('99. ').width };
      });
      assert.ok(m.pad >= m.marker + 2, 'padding ' + m.pad.toFixed(1) + 'px, marker "99. " needs ' + m.marker.toFixed(1) + 'px');
    });
  }
});

test('the dice depend only on the seed, not on the computer you play or your seat', { skip }, async () => {
  const rollsOf = async (query) => {
    let rolls = [];
    await withPage({ viewport: { width: 1280, height: 800 }, reduced: true, query }, async (page) => {
      const t0 = Date.now();
      while (Date.now() - t0 < 15000) {
        if ((await page.locator('#log li').count()) >= 4) break;
        await page.evaluate(() => { const s = document.querySelector('.stone.mine'); if (s) s.click(); });
        await page.waitForTimeout(80);
      }
      const lines = await page.locator('#log li').allInnerTexts();
      rolls = lines.slice(0, 4).map((l) => Number(/rolled (\d)/.exec(l)[1]));
    });
    return rolls;
  };
  const [a, b, c] = await Promise.all([rollsOf('?seed=5&level=random'), rollsOf('?seed=5&level=careful'), rollsOf('?seed=5&level=greedy&seat=1')]);
  assert.equal(a.length, 4);
  assert.ok(new Set(a).size > 1, 'the rolls are not all the same: ' + a);
  assert.deepEqual(b, a);
  assert.deepEqual(c, a);
});

test('narrow phones: a stone is at least 24 px wide (WCAG 2.2 target size) down to 320 px, odds labels are at least 11 px, nothing overflows sideways', { skip }, async () => {
  await Promise.all([320, 360, 390].map((width) => withPage({ viewport: { width, height: 800 }, touch: true, reduced: true, query: '?seed=8&level=random&odds=1' }, async (page) => {
    await page.waitForSelector('.stone.mine .odds');
    const m = await page.evaluate(() => ({
      btn: document.querySelector('.stone.mine').getBoundingClientRect().width,
      odds: parseFloat(getComputedStyle(document.querySelector('.stone.mine .odds')).fontSize),
      over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    assert.ok(m.btn >= 24, width + ' px wide: stone button ' + m.btn.toFixed(1) + ' px');
    assert.ok(m.odds >= 11, width + ' px wide: odds label ' + m.odds + ' px');
    assert.ok(m.over <= 0, width + ' px wide: overflow ' + m.over);
  })));
});
