// Drives index.html in headless Chromium (Playwright, found via `npm root -g`) and checks what the page says.
// Skipped, loudly, if Playwright is not installed. Run: node --test ideas/82-which-letters-go/page.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));

let chromium = null;
try {
  const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
  chromium = createRequire(root + '/')('playwright').chromium;
} catch (e) { console.log('page tests skipped: no Playwright'); }

test('index.html loads only its own files, has the viewport tag, and no network addresses', () => {
  const html = fs.readFileSync(here + 'index.html', 'utf8');
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert.ok(!/^[a-z]+:\/\//i.test(m[1]), 'external reference ' + m[1]);
    assert.ok(fs.existsSync(here + m[1]), 'missing file ' + m[1]);
  }
  for (const f of ['app.js', 'letters.js', 'style.css']) assert.ok(!/https?:\/\//.test(fs.readFileSync(here + f, 'utf8').replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')), f + ' mentions a network address');
});

test('the page, in a browser', { skip: !chromium, timeout: 120000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(pathToFileURL(here + 'index.html').href);

    // the lede is computed from the data
    const lede = await page.textContent('#lede');
    assert.match(lede, /That is 38\.1% of the letters/);
    assert.match(lede, /costs 0\.66 of the 9\.17 bits/);
    assert.match(lede, /right for 82% of the running words/);
    assert.match(lede, /On this list, no set of letters out of all 67,108,864/);
    assert.match(lede, /of 8 old books/);

    // vowels are the opening set; words show their skeletons
    const first = await page.$$eval('#passage .w', (ws) => ws.slice(0, 4).map((w) => w.textContent));
    assert.deepEqual(first, ['lc', 'ws', 'bgnnng', 't']);
    assert.equal(await page.$$eval('#tiles .tile[aria-pressed="true"]', (b) => b.map((x) => x.querySelector('.ch').textContent).sort().join('')), 'aeiou');

    // tapping a word lists what it could have been
    await page.click('#passage .w[data-i="1"]');
    const info = await page.textContent('#wordinfo');
    assert.match(info, /was/);
    assert.match(info, /fits \d+ words/);

    // arrow keys walk the words
    await page.focus('#passage');
    await page.keyboard.press('ArrowRight');
    assert.match(await page.textContent('#wordinfo'), /^bank|reads|fits|lost/);

    // clear: nothing deleted, nothing lost
    await page.click('button[data-preset="none"]');
    assert.match(await page.textContent('#meters'), /0\.0%/);
    assert.equal((await page.textContent('#passage')).slice(0, 5), 'Alice');
    await page.click('#search');
    assert.match(await page.textContent('#searchstatus'), /Delete at least one letter first/);

    // the full search, run in the page, for the vowels. #searchstatus is an aria-live region, so it must be
    // written only a few times (started, found), never once per slice: a screen reader would queue hundreds of
    // announcements. The running count goes in #searchprogress, which is not a live region.
    assert.equal(await page.getAttribute('#searchprogress', 'aria-live'), null);
    await page.click('button[data-preset="vowels"]');
    assert.match(await page.textContent('#cheapintro'), /from a few seconds to about half a minute/);
    await page.evaluate(() => {
      window.__live = 0; window.__progress = 0;
      new MutationObserver((m) => { window.__live += m.length; }).observe(document.getElementById('searchstatus'), { childList: true, characterData: true, subtree: true });
      new MutationObserver((m) => { window.__progress += m.length; }).observe(document.getElementById('searchprogress'), { childList: true, characterData: true, subtree: true });
    });
    await page.click('#search');
    await page.waitForFunction(() => /Nothing beats this set/.test(document.getElementById('searchstatus').textContent), null, { timeout: 90000 });
    const liveWrites = await page.evaluate(() => window.__live), progressWrites = await page.evaluate(() => window.__progress);
    assert.ok(liveWrites <= 8, 'the live region was rewritten ' + liveWrites + ' times during one search');
    assert.ok(progressWrites >= 3, 'the progress line was written ' + progressWrites + ' times');
    assert.equal(await page.textContent('#searchprogress'), '');
    const done = await page.textContent('#searchstatus');
    assert.match(done, /none deletes at least 38\.1% of the letters and loses fewer than 0\.66 bits/);
    assert.match(done, /7,622 sets were scored/);

    // vowels and y: a cheaper set exists, and the page offers it
    await page.click('button[data-preset="vowelsy"]');
    await page.click('#search');
    await page.waitForFunction(() => /A cheaper set exists/.test(document.getElementById('searchstatus').textContent), null, { timeout: 90000 });
    const cheaper = await page.textContent('#searchstatus');
    assert.match(cheaper, /A cheaper set exists: aceiou/);
    await page.click('#searchstatus button');
    assert.equal(await page.$$eval('#tiles .tile[aria-pressed="true"]', (b) => b.map((x) => x.querySelector('.ch').textContent).sort().join('')), 'aceiou');

    // changing the set mid-search cancels it
    await page.click('button[data-preset="consonants"]');
    await page.click('#search');
    await page.click('button[data-preset="none"]');
    assert.equal(await page.textContent('#searchstatus'), '');
    assert.equal(await page.$eval('#search', (b) => b.disabled), false);

    // ratings: the felt half goes on the chart
    await page.click('button[data-preset="vowels"]');
    await page.click('#ratebtns button[data-r="4"]');
    assert.equal((await page.$$('#chart .ring')).length, 1);
    assert.match(await page.textContent('#ratings'), /^1 rating so far/);
    assert.equal(await page.$eval('#ratebtns button[data-r="4"]', (b) => b.getAttribute('aria-pressed')), 'true');

    // peek shows the deleted letters struck through
    await page.click('button[data-preset="vowels"]');
    await page.click('#peek');
    assert.ok((await page.$$('#passage .gone')).length > 100);

    // phone width: nothing sideways
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, 'horizontal overflow ' + overflow);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('the ?passage= parameter takes whole numbers only; anything else leaves the first passage showing', { skip: !chromium, timeout: 60000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    for (const [q, value] of [['3', '3'], ['0', '0'], ['2.5', '0'], ['abc', '0'], ['-1', '0'], ['6', '0'], ['', '0'], ['1e0', '1']]) {
      await page.goto(pathToFileURL(here + 'index.html').href + '?passage=' + q);
      assert.equal(await page.$eval('#pick', (e) => e.value), value, '?passage=' + q);
      assert.ok((await page.textContent('#passage')).length > 100, 'the passage is drawn for ?passage=' + q);
      assert.ok((await page.textContent('#passstats')).length > 10, 'the passage figures are drawn for ?passage=' + q);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
