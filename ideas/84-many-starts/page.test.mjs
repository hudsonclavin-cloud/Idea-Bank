// Tests that the page says what the code and the ensemble report say. From the repo root:
//   node --test ideas/84-many-starts/page.test.mjs
// The browser test at the end skips itself if Playwright is not installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(HERE, f), 'utf8');
const HTML = read('index.html'), APP = read('app.js'), EXTRAS = read('extras.js'), ENS = read('ensemble-output.txt');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('the page is a static, offline page: viewport meta, local scripts only, in the right order', () => {
  assert.match(HTML, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  const srcs = [...HTML.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(srcs, ['nn.js', 'iris.js', 'odds.js', 'app.js', 'extras.js']);
  assert.doesNotMatch(HTML, /(src|href)="https?:/);
  for (const f of ['style.css', ...srcs]) assert.ok(fs.existsSync(path.join(HERE, f)), f);
});

test('the page code never touches the network or Math.random', () => {
  for (const [name, src] of [['app.js', APP], ['extras.js', EXTRAS]]) {
    const code = strip(src);
    for (const bad of [/Math\.random/, /\bfetch\(/, /XMLHttpRequest/, /WebSocket/, /sendBeacon/, /importScripts/, /new Worker/]) assert.doesNotMatch(code, bad, name + ' ' + bad);
  }
});

test('the reference fingerprints on the page are the ones pinned in the model tests', () => {
  const t = read('nn.test.mjs');
  const pinned = /const ref = \{ tanh: '(\w+)', relu: '(\w+)', sigmoid: '(\w+)' \}/.exec(t);
  const onPage = /var REF = \{ tanh: '(\w+)', relu: '(\w+)', sigmoid: '(\w+)' \}/.exec(EXTRAS);
  assert.ok(pinned && onPage);
  assert.deepEqual(onPage.slice(1), pinned.slice(1));
});

test('the lab opens on a cell of the odds map, so its first answer can be compared with 40 seeds', () => {
  const m = /dataset: 'spiral', width: 4, depth: 2, act: 'tanh', lr: 0.25, seed: 1/.exec(APP);
  assert.ok(m, 'default setting changed; update the page, the map comparison and the README');
  const src = read('odds.js'); const O = JSON.parse(src.slice(src.indexOf('window.ODDS = ') + 14, src.lastIndexOf(';')));
  const mp = O.maps.spiral_tanh, wi = mp.widths.indexOf(4), li = mp.lrs.indexOf(0.25);
  assert.ok(wi >= 0 && li >= 0);
  const s = mp.cells[wi][li];
  assert.equal(s.length, 40);
  assert.match(ENS, /\n\s+4\s+0\/0\s+3\/0\s+17\/0\s+26\/0\s+34\/0\s+9\/24\s+0\/40/);
  assert.equal([...s].filter((c) => c === '1').length, 26);
});

test('numbers quoted in the page text come from the ensemble report', () => {
  // the budget bullet
  assert.match(ENS, /lr 0\.03, 1500 steps: learned 3\/40/);
  assert.match(ENS, /lr 0\.03, 6000 steps: learned 39\/40/);
  assert.match(EXTRAS, /a rate of 0\.03 gets 3 of 40 in 1,500 steps and 39 of 40 in 6,000/);
  // the data-redraw bullet
  const dataLines = ENS.split('\n').filter((l) => /fixed data learned/.test(l));
  assert.equal(dataLines.length, 4);
  const diffs = dataLines.map((l) => Math.abs(+/fixed data learned (\d+)\/40/.exec(l)[1] - +/new data each seed: learned (\d+)\/40/.exec(l)[1]));
  assert.deepEqual([...diffs].sort((a, b) => a - b), [0, 2, 2, 8]);
  assert.ok(EXTRAS.includes('moved the learned count by at most ' + Math.max(...diffs) + ' of 40'));
  assert.ok(EXTRAS.includes('15 became 23'));
  assert.match(ENS, /width 3, lr 0\.5: fixed data learned 15\/40.*new data each seed: learned 23\/40/);
  // the initial-scale bullet
  const init = /width 4, lr 0\.25:\s+x0\.25: (\d+)\/\d+\s+x0\.5: (\d+)\/\d+\s+x1: (\d+)\/\d+\s+x2: (\d+)\/\d+\s+x4: (\d+)\/\d+/.exec(ENS);
  assert.deepEqual(init.slice(1).map(Number), [0, 0, 26, 35, 22]);
  assert.ok(EXTRAS.includes('from 26 of 40 to 0 of 40') && EXTRAS.includes('doubling them gave 35 of 40 and quadrupling 22 of 40'));
});

test('[browser] the page runs in Chromium, and its self-test reproduces the Node reference bits', async (t) => {
  let chromium;
  try { const req = createRequire(execSync('npm root -g').toString().trim() + '/noop.js'); ({ chromium } = req('playwright')); } catch (e) { t.skip('Playwright not available'); return; }
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await page.goto('file://' + path.join(HERE, 'index.html'));
    await page.waitForFunction(() => /bit for bit|differs/.test(document.getElementById('selfOut').textContent), null, { timeout: 15000 });
    const txt = await page.textContent('#selfOut');
    assert.match(txt, /reproduces all three, bit for bit/, txt);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no horizontal overflow at 390 px');
    // the preview: seed 1 trains by itself to step 900, and touching Train discards it and starts again from step 0
    await page.waitForFunction(() => document.getElementById('roStep').textContent === '900', null, { timeout: 20000 });
    assert.match(await page.textContent('#status'), /Preview finished/);
    await page.click('#train');
    await page.waitForFunction(() => document.getElementById('roStep').textContent === '0', null, { timeout: 5000 });
    assert.deepEqual(errs, []);
  } finally { await browser.close(); }
});

// ---------------------------------------------------------------------------------------------------------------------
// The small behaviours an independent review found wrong. Each of these failed on the first version of the page.
async function launch(t) {
  let chromium;
  try { const req = createRequire(execSync('npm root -g').toString().trim() + '/noop.js'); ({ chromium } = req('playwright')); } catch (e) { t.skip('Playwright not available'); return null; }
  return chromium.launch();
}
async function openPage(browser, qs = '', opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('file://' + path.join(HERE, 'index.html') + qs);
  await page.waitForFunction(() => window.App && window.App.S && window.App.S.data && document.getElementById('selfOut'), null, { timeout: 15000 });
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' }); // a smooth scroll in flight would move the plane under the pointer
  return { ctx, page, errs };
}

test('[browser] an address with a made-up or inherited data set name falls back to the spiral, with a note and no error; out-of-range numbers are said to be clamped', async (t) => {
  const browser = await launch(t); if (!browser) return;
  try {
    for (const ds of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'nonsense']) {
      const { ctx, page, errs } = await openPage(browser, '?ds=' + ds);
      assert.equal(await page.evaluate(() => window.App.S.dataset), 'spiral', ds);
      assert.equal(await page.evaluate(() => window.App.S.data.n), 100, ds);
      assert.match(await page.textContent('#status'), /no data set called/, ds);
      assert.deepEqual(errs, [], ds);
      await ctx.close();
    }
    const { ctx, page, errs } = await openPage(browser, '?lr=1e-7&w=99&ds=moons');
    assert.equal(await page.evaluate(() => window.App.S.dataset), 'moons');
    const lr = await page.evaluate(() => window.App.S.lr); assert.ok(Math.abs(lr - Math.pow(10, -2.5)) < 1e-12, 'clamped to the slider range: ' + lr);
    assert.equal(await page.evaluate(() => window.App.S.width), 12);
    const st = await page.textContent('#status');
    assert.match(st, /learning rate 1e-7 is outside/); assert.match(st, /neurons 99 is outside/);
    assert.deepEqual(errs, []); await ctx.close();
  } finally { await browser.close(); }
});

test('[browser] address parameters: an unknown data set name and a number that is out of range or not a number each get a note; the cases that get none are the ones the README lists', async (t) => {
  const browser = await launch(t); if (!browser) return;
  const inBatches = async (list, fn) => { for (let i = 0; i < list.length; i += 5) await Promise.all(list.slice(i, i + 5).map(fn)); };
  try {
    // each of these must say something about the address, and the page must still come up on a usable setting
    const noted = [];
    for (const name of ['w', 'd', 'lr', 'seed']) for (const v of ['abc', 'Infinity', '-5', '0', '1e9']) noted.push(`?${name}=${v}`);
    noted.push('?lr=1e-9', '?seed=10000', '?ds=', '?ds=nonsense', '?ds=constructor');
    await inBatches(noted, async (q) => {
      const { ctx, page, errs } = await openPage(browser, q);
      assert.match(await page.textContent('#status'), /About the address/, q + ' gets a note');
      const ok = await page.evaluate(() => { const S = window.App.S; return S.width >= 1 && S.width <= 12 && S.depth >= 1 && S.depth <= 4 && S.seed >= 1 && S.seed <= 9999 && isFinite(S.lr) && S.lr > 0 && !!S.data; });
      assert.equal(ok, true, q + ' leaves a usable setting');
      assert.deepEqual(errs, [], q); await ctx.close();
    });
    // and these are accepted without a note, as the README says: an unknown activation (the default stays), ds=draw (the spiral), a fractional
    // width or seed (rounded), an empty number, and a valid address
    const quiet = [['?act=gelu', 'tanh'], ['?act=RELU', 'tanh'], ['?ds=draw', 'tanh'], ['?w=2.5&seed=3.7', 'tanh'], ['?w=&lr=', 'tanh'], ['?ds=xor&act=relu&w=3', 'relu']];
    await inBatches(quiet, async ([q, act]) => {
      const { ctx, page, errs } = await openPage(browser, q);
      assert.doesNotMatch(await page.textContent('#status'), /About the address/, q + ' gets no note');
      assert.equal(await page.evaluate(() => window.App.S.act), act, q);
      if (q === '?ds=draw') assert.equal(await page.evaluate(() => window.App.S.dataset), 'spiral');
      if (q === '?w=2.5&seed=3.7') assert.deepEqual(await page.evaluate(() => [window.App.S.width, window.App.S.seed]), [3, 4], 'rounded, not clamped');
      assert.deepEqual(errs, [], q); await ctx.close();
    });
  } finally { await browser.close(); }
});

test('[browser] at phone width the kick-test table fits its column, so the last column (the curvature drift the text points to) is on screen', async (t) => {
  const browser = await launch(t); if (!browser) return;
  try {
    for (const [width, steps] of [[390, 0], [390, 750], [360, 0]]) {
      const { ctx, page, errs } = await openPage(browser, '?seed=1', { viewport: { width, height: 844 }, isMobile: true, deviceScaleFactor: 2 });
      await page.evaluate((n) => { const A = window.App; A.pause(); for (let i = 0; i < n; i++) A.stepOnce(); }, steps);
      await page.click('#kickGo'); await page.waitForSelector('#kickTable table');
      const m = await page.evaluate(() => {
        const w = document.getElementById('kickTable'), wr = w.getBoundingClientRect(), t = w.querySelector('table');
        const heads = [...t.querySelectorAll('thead th')], last = heads[heads.length - 1].getBoundingClientRect();
        const lastCells = [...t.querySelectorAll('tbody tr')].map((r) => r.lastElementChild.getBoundingClientRect().right);
        return { sw: w.scrollWidth, cw: w.clientWidth, wRight: wr.right, lastRight: last.right, cellRights: lastCells, heads: heads.map((h) => h.textContent), drift: [...t.querySelectorAll('tbody tr')].map((r) => r.lastElementChild.textContent), pageFits: document.documentElement.scrollWidth <= window.innerWidth };
      });
      const tag = `${width}px, step ${steps}: ${JSON.stringify(m)}`;
      assert.ok(m.sw <= m.cw + 1, 'the table is wider than its column: ' + tag);
      assert.ok(m.lastRight <= m.wRight + 1 && m.cellRights.every((x) => x <= m.wRight + 1), 'the last column is cut off: ' + tag);
      assert.equal(m.heads[m.heads.length - 1], 'λ drift', tag);
      assert.ok(m.drift.every((x) => /^[+\u2212]\d+(\.\d)?%$|^blew up$/.test(x)), 'the drift cells show a figure: ' + tag);
      assert.equal(m.pageFits, true, tag);
      assert.deepEqual(errs, []); await ctx.close();
    }
  } finally { await browser.close(); }
});

test('[browser] drawn data: one colour is refused, two of each is accepted; the Average strip counts the real number of points; the guess note changes once training starts', async (t) => {
  const browser = await launch(t); if (!browser) return;
  try {
    const { ctx, page, errs } = await openPage(browser, '?w=3&d=1');
    await page.click('[data-ds="draw"]'); await page.waitForFunction(() => window.App.S.dataset === 'draw' && window.App.S.data.n === 100, null, { timeout: 5000 });
    await page.click('#clearPts');
    // the status banner appears above the plane and moves it, so measure the plane afresh for every click
    const clickAt = async (fx, fy) => { const box = await page.locator('#field').boundingBox(); await page.mouse.click(box.x + fx * box.width, box.y + fy * box.height); };
    for (const [fx, fy] of [[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]]) await clickAt(fx, fy);
    assert.equal(await page.evaluate(() => window.App.S.data.n), 4);
    await page.click('#train'); await page.click('#train'); // the first press asks for a guess, the second skips it
    assert.match(await page.textContent('#status'), /at least two points of each colour/);
    assert.equal(await page.evaluate(() => window.App.S.running), false, 'one colour only: it does not run');
    await page.evaluate(() => window.App.setStatus(null)); // clear the note from Train, so the one that follows is the sheet's own
    await page.click('#sheetGo');
    assert.match(await page.textContent('#status'), /at least two points of each colour/);
    assert.equal(await page.isHidden('#sheetProg'), true, 'the 24 starts do not run on one colour');
    // two of the other colour: now it trains. (Points of colour B need the B brush.)
    await page.click('[data-brush="B"]');
    for (const [fx, fy] of [[0.5, 0.2], [0.5, 0.8], [0.2, 0.5], [0.8, 0.5]]) await clickAt(fx, fy);
    assert.equal(await page.evaluate(() => window.App.S.data.n), 8);
    // the Average strip says how many points there are (the label is drawn on a canvas, so record the text it is drawn with)
    await page.evaluate(() => { window.__ft = []; const o = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (s) { window.__ft.push(String(s)); return o.apply(this, arguments); }; });
    await page.click('#stages button[data-st="3"]');
    await page.waitForFunction(() => window.__ft.some((s) => /^one weight, /.test(s)), null, { timeout: 5000 });
    const labels = await page.evaluate(() => window.__ft.filter((s) => /^one weight, /.test(s)));
    assert.ok(labels.every((s) => /^one weight, 8 points: /.test(s)), labels.join(' | '));
    // the guess note
    await page.click('#predChips button[data-g="2"]');
    assert.match(await page.textContent('#predHint'), /Press Train/);
    await page.click('#train');
    await page.waitForFunction(() => window.App.S.running === true, null, { timeout: 5000 });
    assert.doesNotMatch(await page.textContent('#predHint'), /Press Train/, 'once training has started the note no longer says to press Train');
    assert.match(await page.textContent('#predHint'), /Guess noted/);
    assert.deepEqual(errs, []); await ctx.close();
  } finally { await browser.close(); }
});

test('[browser] under reduced motion the walk\'s Play button is off and says so', async (t) => {
  const browser = await launch(t); if (!browser) return;
  try {
    const { ctx, page, errs } = await openPage(browser, '', { reducedMotion: 'reduce' });
    const st = await page.evaluate(() => { const b = document.getElementById('wPlay'); return { disabled: b.disabled, text: b.textContent, title: b.title }; });
    assert.equal(st.disabled, true); assert.match(st.text, /off/i); assert.match(st.title, /reduced motion/);
    assert.deepEqual(errs, []); await ctx.close();
    const n = await openPage(browser, '');
    assert.equal(await n.page.evaluate(() => document.getElementById('wPlay').disabled), false, 'with motion allowed, Play works');
    await n.ctx.close();
  } finally { await browser.close(); }
});

test('the kick test shows its distance-from-a-minimum cue; the lab and the checks no longer overstate (static text)', () => {
  assert.match(EXTRAS, /KICK_DRIFT/); assert.match(EXTRAS, /not near a minimum/);
  assert.doesNotMatch(HTML, /Something that cannot change/, 'check 4 does not say the quantity cannot change: under real steps it moves');
  assert.match(HTML, /Something that only moves because the steps are not tiny/);
  assert.match(HTML, /trail the network&rsquo;s exact answer by a second or more at every speed/, 'the lag applies at every speed and covers the drawn boundary');
  assert.match(HTML, /white line drawn on them where the answer is zero/);
  assert.match(APP, /hang on the last bit of rounding/); assert.match(HTML, /hangs on the last bit of rounding/);
  assert.doesNotMatch(EXTRAS, /one weight, 100 points/);
});

// ---------------------------------------------------------------------------------------------------------------------
// The README and the page quote numbers from the many-seed report. Parse the report and check that every quoted figure is in it.
const README = read('README.md');
function section(title) {
  const lines = ENS.split('\n'), i = lines.findIndex((l) => l.startsWith(title));
  assert.ok(i >= 0, 'ensemble-output.txt has no section "' + title + '"');
  let j = i + 1; while (j < lines.length && lines[j] !== '') j++;
  return lines.slice(i, j);
}
const pctOf = (k, n) => (100 * k / n).toFixed(0);

test('the opening cell\'s 1,000 starts at four step budgets: the README, the tagline and the page quote what the ensemble report prints', () => {
  const sec = section('THE OPENING CELL, MANY MORE STARTS');
  const rows = {};
  let act = null;
  for (const l of sec) {
    const m = /^  (tanh|relu)\s+(.*)$/.exec(l);
    if (m) { act = m[1]; rows[act] = { b: [...m[2].matchAll(/(\d+) steps: (\d+)\/(\d+)/g)].map((x) => ({ steps: +x[1], k: +x[2], x: +x[3] })) }; continue; }
    const q = /of the (\d+) seeds that had not learned it at 1500 steps, (\d+) had by 12000 steps \((\d+)%\)/.exec(l);
    if (q) rows[act].later = { notYet: +q[1], later: +q[2], pct: +q[3] };
    const w = /seeds 1\.\.40 learned (\d+)\/40, seeds 41\.\.1000 learned (\d+)\/960 \((\d+)%\)/.exec(l);
    if (w) rows[act].split = { k40: +w[1], rest: +w[2], pct: +w[3] };
  }
  for (const a of ['tanh', 'relu']) {
    assert.deepEqual(rows[a].b.map((x) => x.steps), [1500, 3000, 6000, 12000], a);
    assert.ok(rows[a].later && rows[a].split, a);
  }
  const t = rows.tanh, r = rows.relu, P = (row) => row.b.map((x) => pctOf(x.k, 1000));
  // the tagline and the headline table
  const tagline = /^> (.*)$/m.exec(README)[1];
  assert.ok(tagline.includes('26 of the 40 learn it within 1,500 steps'), tagline);
  // (the tagline's 6,000-start rate and the 2,000-start 12,000-step share are checked against the fresh-seed section below)
  assert.ok(tagline.includes('two hidden layers of four neurons') && !/four-neuron/.test(README), 'the default network has 8 hidden neurons, not four');
  assert.ok(README.includes(`tanh ${P(t).join('% / ')}%; ReLU ${P(r).join('% / ')}%`), 'headline table, ' + P(t) + ' / ' + P(r));
  assert.ok(README.includes(`Of the tanh seeds that had not learned it at 1,500 steps, ${t.later.pct}% had by 12,000`), 'tanh slow share ' + t.later.pct);
  assert.ok(README.includes(`Of the ReLU ones, ${r.later.pct}% had`), 'relu slow share ' + r.later.pct);
  assert.ok(README.includes(`seeds 1 to 1,000 learned it in ${t.b[0].k} (${P(t)[0]}%)`), 'seeds 1..1000 ' + t.b[0].k);
  assert.doesNotMatch(README, /Seeds 1 to 40 are on the generous side|reads a little more generously/, 'the fresh seeds do not support "generous"');
  assert.equal(t.split.k40, 26, 'the 40-seed cell of the odds map is the first 40 seeds of this run');
  assert.ok(README.includes(`seeds 1 to 1,000: ${r.b[0].k}, ${P(r)[0]}%`), 'ReLU 1,000-seed count');
  // the page's limits text
  assert.ok(EXTRAS.includes(`${P(t)[0]}% at 1,500 steps, ${P(t)[1]}% at 3,000, ${P(t)[2]}% at 6,000 and ${P(t)[3]}% at 12,000`), 'page tanh shares');
  assert.ok(EXTRAS.includes(`the shares are ${P(r)[0]}%, ${P(r)[1]}%, ${P(r)[2]}% and ${P(r)[3]}%`), 'page relu shares');
  // the honest-assessment bullet
  assert.ok(README.includes(`${P(t)[0]}%, ${P(t)[1]}%, ${P(t)[2]}% and ${P(t)[3]}% at 1,500, 3,000, 6,000 and 12,000 steps (1,000 seeds, seeds 1 to 1,000;`), 'assessment tanh');
  assert.ok(README.includes(`ReLU in the same cell gets ${P(r)[0]}%, ${P(r)[1]}%, ${P(r)[2]}% and ${P(r)[3]}%`), 'assessment relu');
  assert.equal(t.b.reduce((a, x) => a + x.x, 0), 0, 'no tanh blow-ups in this cell, as the text says');
});

const commas = (n) => n.toLocaleString('en-US');
const joinAnd = (a) => a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];

test('the opening cell on fresh seeds: the README, the tagline and the page quote the report with their seed ranges, and say the first 1,000 seeds are the low block', () => {
  const sec = section('THE OPENING CELL, FRESH SEEDS');
  const main = section('THE OPENING CELL, MANY MORE STARTS');
  const grab = (act) => {
    const i = sec.findIndex((l) => new RegExp('^  ' + act + '\\s+seeds 1001\\.\\.2000:').test(l)); assert.ok(i >= 0, act);
    const b = [...sec[i].matchAll(/(\d+) steps: (\d+)\/(\d+)/g)].map((x) => ({ steps: +x[1], k: +x[2], x: +x[3] }));
    const rec = /of the (\d+) seeds that had not learned it at 1500 steps, (\d+) had by 12000 steps \((\d+)%\)/.exec(sec[i + 1]);
    const more = /seeds 1001\.\.(\d+) at 1500 steps: (\d+)\/(\d+) \([^)]*\), blew up (\d+)/.exec(sec[i + 2]);
    const all = /seeds 1\.\.(\d+) at 1500 steps: (\d+)\/(\d+)/.exec(sec[i + 3]);
    const blocks = /learned in each block of 1000 seeds, from seed 1: ([\d, ]+)$/.exec(sec[i + 4])[1].split(', ').map(Number);
    assert.deepEqual(b.map((x) => x.steps), [1500, 3000, 6000, 12000]); assert.ok(rec && more && all);
    return { b, rec: { notYet: +rec[1], later: +rec[2], pct: +rec[3] }, more: { hi: +more[1], k: +more[2], n: +more[3], blew: +more[4] }, all: { hi: +all[1], k: +all[2], n: +all[3] }, blocks };
  };
  const mainK = (act) => { const l = main.find((x) => new RegExp('^  ' + act + '\\s').test(x)); return [...l.matchAll(/(\d+) steps: (\d+)\//g)].map((x) => +x[2]); };
  const T = grab('tanh'), R = grab('relu');
  assert.deepEqual([T.more.hi, T.more.n, T.all.hi, T.all.n], [6000, 5000, 6000, 6000]); assert.deepEqual([R.more.hi, R.more.n, R.all.hi, R.all.n], [4000, 3000, 4000, 4000]);
  assert.equal(T.more.blew, 0, 'no tanh blow-ups on the fresh seeds, as the README says');
  assert.equal(T.blocks.length, 6); assert.equal(R.blocks.length, 4);
  assert.equal(T.blocks[0], mainK('tanh')[0], 'the first block is the 1,000-seed run above'); assert.equal(T.blocks.reduce((a, b) => a + b, 0), T.all.k);
  assert.equal(T.blocks[0], Math.min(...T.blocks), 'seeds 1 to 1,000 are the lowest block, as the README says'); assert.equal(R.blocks[0], Math.min(...R.blocks));
  const P = (row) => row.b.map((x) => pctOf(x.k, 1000));
  // the tagline
  const tagline = /^> (.*)$/m.exec(README)[1];
  assert.ok(tagline.includes(`over 6,000 starts it is ${pctOf(T.all.k, 6000)}%`), tagline);
  const k12 = mainK('tanh')[3] + T.b[3].k;
  assert.ok(tagline.includes(`${pctOf(k12, 2000)}% of 2,000 starts learn it when each is given 12,000 steps`), tagline + ' ' + k12);
  // the headline table
  assert.ok(README.includes(`seeds 1,001 to 6,000 in ${commas(T.more.k)} of 5,000 (${pctOf(T.more.k, 5000)}%, none blew up), all 6,000 seeds in ${commas(T.all.k)} (${pctOf(T.all.k, 6000)}%); in blocks of 1,000 seeds, ${joinAnd(T.blocks)}, so seeds 1 to 1,000 are the lowest block`), 'tanh blocks ' + T.blocks);
  assert.ok(README.includes(`tanh ${P(T).join('% / ')}%, and ${T.rec.pct}% of the tanh misses at 1,500 steps had learned it by 12,000; ReLU ${P(R).join('% / ')}%, and ${R.rec.pct}% of its misses had`), 'fresh row ' + P(T) + ' / ' + P(R));
  assert.ok(README.includes(`seeds 1,001 to 4,000: ${commas(R.more.k)} of 3,000, ${pctOf(R.more.k, 3000)}%`), 'ReLU fresh seeds at 1,500 steps');
  // the assessment, the surprise bullet and the revision note
  assert.ok(README.includes(`seeds 1,001 to 2,000 give ${P(T).slice(0, 1).concat(P(T).slice(1)).slice(0, 3).join('%, ')}% and ${P(T)[3]}%, and seeds 1,001 to 6,000 give ${pctOf(T.more.k, 5000)}% at 1,500 steps`), 'assessment: fresh tanh ' + P(T));
  assert.ok(README.includes(`seeds 1,001 to 2,000 give ${P(T)[0]}%, ${P(T)[1]}%, ${P(T)[2]}% and ${P(T)[3]}%), and`), 'surprise bullet');
  assert.ok(README.includes(`(95% on the fresh seeds)`) && T.rec.pct === 95);
  assert.ok(README.includes(`${pctOf(R.more.k, 3000)}% at 1,500 steps over seeds 1,001 to 4,000`), 'assessment: fresh ReLU');
  assert.ok(README.includes(`seeds 1,001 to 6,000 (5,000 seeds, 1,500 steps) learn the opening cell in ${commas(T.more.k)} (${pctOf(T.more.k, 5000)}%) and all 6,000 in ${commas(T.all.k)} (${pctOf(T.all.k, 6000)}%); in blocks of 1,000 seeds the counts are ${joinAnd(T.blocks)}`), 'revision note');
  assert.ok(README.includes(`(seeds 1,001 to 2,000: tanh ${P(T)[0]}%, ${P(T)[1]}%, ${P(T)[2]}%, ${P(T)[3]}%, with ${T.rec.pct}% of the misses at 1,500 steps recovering; ReLU ${P(R).join('%, ')}%, with ${R.rec.pct}% recovering)`), 'revision note sweep');
  // 26 of 40 is one draw: its interval contains the long-run share, and the 24 starts of the page read within what 24 seeds do
  const ci40 = /width 4, lr 0\.25: fixed data learned 26\/40 \((\d+)-(\d+)%\)/.exec(ENS); assert.ok(ci40 && +ci40[1] <= Math.round(100 * T.all.k / 6000) && Math.round(100 * T.all.k / 6000) <= +ci40[2]);
  assert.ok(README.includes(`the interval printed with it, ${ci40[1]} to ${ci40[2]}%, contains ${pctOf(T.all.k, 6000)}%`));
  const src = read('odds.js'); const O = JSON.parse(src.slice(src.indexOf('window.ODDS = ') + 14, src.lastIndexOf(';')));
  const cellS = O.maps.spiral_tanh.cells[O.maps.spiral_tanh.widths.indexOf(4)][O.maps.spiral_tanh.lrs.indexOf(0.25)];
  assert.equal([...cellS.slice(0, 24)].filter((c) => c === '1').length, 15, 'the 24 starts of the page: 15 learn it');
  assert.ok(README.includes('15 of those 24 learn it; the long-run rate (51% over seeds 1 to 1,000, 57% over seeds 1,001 to 6,000) would give about 12 to 14'));
  assert.ok(Math.round(24 * mainK('tanh')[0] / 1000) === 12 && Math.round(24 * T.more.k / 5000) === 14);
  // the page
  assert.ok(EXTRAS.includes(`over seeds 1,001 to 6,000 it is ${pctOf(T.more.k, 5000)}% at 1,500 steps`), 'page limits text');
});

test('the kick test on the opening cell over seeds 1 to 240: the README quotes the report, says the line is often far off, and no longer calls the review\'s medians wrong', () => {
  const sec = section('THE KICK TEST ON THE OPENING CELL, MANY SEEDS');
  const rows = sec.map((l) => /^  step\s+(\d+): median miss ([\d.]+), miss above 0\.1 in (\d+)\/(\d+), wrong label in (\d+)\/\d+, median drift ([\d.]+)%/.exec(l)).filter(Boolean).map((m) => ({ st: +m[1], med: +m[2], far: +m[3], n: +m[4], wrong: +m[5], drift: m[6] }));
  assert.deepEqual(rows.map((r) => r.st), [300, 750, 1500, 3000, 6000]); assert.ok(rows.every((r) => r.n === 240));
  const blk = sec.map((l) => /at (\d+) steps: lowest ([\d.]+), median ([\d.]+), highest ([\d.]+) \((\d+) blocks; seeds 1\.\.12: ([\d.]+)\)/.exec(l)).filter(Boolean).map((m) => ({ st: +m[1], lo: +m[2], hi: +m[4], blocks: +m[5], first: +m[6] }));
  assert.deepEqual(blk.map((b) => b.st), [1500, 3000]); assert.ok(blk.every((b) => b.blocks === 20));
  const f = (x) => (x < 0.001 ? x.toFixed(4) : x.toFixed(2)), g = (x) => (x < 0.01 ? x.toFixed(3) : x.toFixed(2));
  const sl = (k) => rows.map((r) => k(r)).join(' / ');
  assert.ok(README.includes(`median miss ${sl((r) => f(r.med))}; more than 0.1 off in ${sl((r) => r.far)} of 240; label against the line wrong in ${sl((r) => r.wrong)} of 240; median curvature drift ${sl((r) => r.drift + '%')}`), 'kick table row: ' + sl((r) => f(r.med)));
  assert.ok(README.includes(`runs from ${g(blk[0].lo)} to ${g(blk[0].hi)} across the 20 blocks (seeds 1 to 12: ${blk[0].first}), and at 3,000 steps from ${g(blk[1].lo)} to ${g(blk[1].hi)}`), 'block range');
  const at = (st) => rows.find((r) => r.st === st);
  assert.ok(README.includes(`the median miss is ${f(at(300).med)} at step 300, ${f(at(1500).med)} at 1,500, ${f(at(3000).med)} at 3,000 and ${f(at(6000).med)} at 6,000, with ${at(1500).far} of 240 more than 0.1 off at 1,500 steps and ${at(6000).far} of 240 still at 6,000, and the median over 12 seeds at 1,500 steps runs from ${g(blk[0].lo)} to ${g(blk[0].hi)} between blocks`), 'assessment bullet');
  assert.ok(README.includes(`the median miss at 0.6 times the ceiling is ${sl((r) => f(r.med)).replace(/ \/ /g, ', ').replace(/, ([^,]*)$/, ' and $1')} at steps 300, 750, 1,500, 3,000 and 6,000; ${at(1500).far} of 240 seeds are more than 0.1 off at 1,500 steps and ${at(6000).far} still at 6,000; the label disagrees with the line in ${at(1500).wrong} of 240 at 1,500 steps and ${at(6000).wrong} at 6,000`), 'revision note');
  // what the sweep supports: the review's medians (0.34 at 1,500 steps, 0.32 at 3,000, 12 seeds) lie inside the range of its blocks of 12 seeds; the sweep is not friendly
  assert.ok(blk[0].lo <= 0.34 && 0.34 <= blk[0].hi && blk[1].lo <= 0.32 && 0.32 <= blk[1].hi, 'the review\'s figures are within what 12 seeds give');
  assert.ok(at(1500).far > 100 && at(3000).far > 100 && at(6000).far > 50 && at(300).med > at(1500).med && at(6000).med < 0.01, 'the sweep says: far off for many seeds, the median small only late');
  assert.doesNotMatch(README, /much smaller than the review's|so I quote only my own numbers/, 'the review\'s medians were not an error');
  assert.match(README, /That was wrong: seeds 1 to 12 are near the friendly end/);
  assert.match(README, /a median over a few seeds says little/);
  assert.equal((README.match(/the line is often far off until several thousand steps,? and for many seeds after that/g) || []).length, 2, 'said plainly in the assessment and in the revision note');
  assert.match(EXTRAS, /even then some networks are still not near a minimum/);
});

test('the 400-seed ceiling rows, the rounding-sensitivity rows and the initial-scale-by-budget rows are the report\'s', () => {
  const ratio = section('BELOW AND ABOVE THE LINE, MORE SEEDS');
  const get = (act) => { const l = ratio.find((x) => x.startsWith('  ' + act)); return Object.fromEntries([...l.matchAll(/x([\d.]+): (\d+)\/(\d+)/g)].map((m) => [m[1], [+m[2], +m[3]]])); };
  const T = get('tanh'), R = get('relu');
  for (const [tok, v] of [['tanh x0.5', T['0.5']], ['x1', T['1']], ['x1.5', T['1.5']], ['x2', T['2']]]) assert.ok(README.includes(`${tok}: ${v[0]} / ${v[1]}`), tok + ' ' + v);
  for (const [tok, v] of [['ReLU x0.5', R['0.5']], ['x1', R['1']], ['x1.5', R['1.5']], ['x2', R['2']]]) assert.ok(README.includes(`${tok}: ${v[0]} / ${v[1]}`), tok + ' ' + v);
  assert.ok(README.includes(`over 400 seeds, ${R['1.5'][1]} of 400 did, about 1 in ${Math.round(400 / R['1.5'][1])}`), 'ReLU 1.5x blow-up share');
  assert.ok(README.includes(`tanh blew up in ${T['0.5'][1]} of 400 at half the ceiling and in ${T['1.5'][1]} at 1.5 times it`), 'tanh blow-ups over 400');
  assert.ok(README.includes(`about 1 in ${Math.round(400 / R['1.5'][1])} over 400 seeds`), 'ReLU blow-up share in the assessment');
  const pert = section('ROUNDING SENSITIVITY');
  const pv = pert.filter((l) => /changed/.test(l)).map((l) => +/: (\d+) of 200 changed/.exec(l)[1]);
  assert.equal(pv.length, 4);
  assert.ok(README.includes(`of ${200} seeds in the opening cell, ${pv[1]} in the ReLU one, ${pv[2]} at width 8 and rate 0.5 and ${pv[3]} at width 12 and rate 0.5`), 'rounding sensitivity: ' + pv);
  assert.ok(README.includes(`changed the outcome (learned, not, blew up) of ${pv[0]} of 200`), 'first rounding figure: ' + pv[0]);
  assert.ok(pv[0] / 200 < 0.05 && pv[2] / 200 > 0.1, 'EXTRAS says a few percent in the default cell and more than one in ten at width 8, rate 0.5');
  const sc = section('INITIAL SCALE AND THE BUDGET');
  const row = (x) => /learned of 40 at 1500 steps: (\d+), 3000 steps: (\d+), 6000 steps: (\d+), 12000 steps: (\d+)/.exec(sc.find((l) => l.startsWith('  x' + x + ':'))).slice(1).map(Number);
  assert.deepEqual(row('0.5'), [0, 27, 36, 40]); assert.deepEqual(row('0.25').slice(1), [20, 39, 39]);
  assert.ok(README.includes('halved weights learned 0 of 40 at 1,500 steps, 27 at 3,000, 36 at 6,000 and 40 at 12,000'));
  assert.ok(README.includes('a halved start learned 27 of 40 by 3,000 steps, 36 by 6,000 and 40 by 12,000, and a quartered one 20, 39 and 39'));
  assert.ok(EXTRAS.includes('to 40 of 40 given 12,000'));
});

test('the README names the right theorem, has a revision note, and no longer calls the lag a fast-speed effect', () => {
  assert.match(README, /Theorem 2\.1/); assert.match(README, /Corollary 2\.1/);
  assert.doesNotMatch(README, /Du, Hu and Lee prove the layer-wise form/);
  // Corollary 2.1 does prove the layer-wise form, so crediting them with it was right; the first version's error was leaving out Theorem 2.1
  assert.doesNotMatch(README, /wrongly credited|the form I first|wrong way round/);
  assert.match(README, /Corollary 2\.1 is the layer-wise sum of it/);
  assert.match(README, /under-claimed their paper/);
  assert.doesNotMatch(README, /every clamped or ignored address parameter/, 'an unknown activation, ds=draw and rounding get no note, so "every" was false');
  assert.match(README, /an unknown activation, `ds=draw`, a fractional width or seed that is rounded, and an empty `w`, `lr`, `seed` or `act` still get none \(an empty `ds` does get a note\)/);
  assert.match(README, /^## Revision note/m);
  assert.doesNotMatch(README, /at fast speed the colours can trail the numbers/i);
  assert.doesNotMatch(EXTRAS, /At fast speed the picture can trail/);
  assert.match(README, /trail the numbers, at every speed/);
  assert.doesNotMatch(README, /@[A-Z0-9]+@/, 'no unfilled placeholder is left in the README');
});

test('no absolute flash claim in the page text or the code comments: the page quotes a rate that was found by search, not a proof', () => {
  // The governor test finds 2.5 flashes a second at worst, which is under the limit of 3 but is not "none".
  const texts = [['index.html', HTML], ['extras.js', EXTRAS], ['app.js', APP], ['README.md', read('README.md')]];
  for (const [name, text] of texts) {
    assert.doesNotMatch(text, /nothing can flash/i, name);
    assert.doesNotMatch(text, /no part of the (picture|page)[^.]{0,40}can flash/i, name);
    assert.doesNotMatch(text, /cannot flash|can(?:'|’)t flash|never flash/i, name);
  }
  assert.match(HTML, /change at a limited speed/, 'index.html says what the easing does, not that nothing can flash');
  assert.match(EXTRAS, /2\.5 flashes a second/, 'the limits text quotes the measured rate');
});
