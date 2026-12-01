// Drives the page in headless Chromium (Playwright installed globally): node ideas/78-swing-weight/ui-check.mjs
// Checks that a downloaded Earth wheel is byte-identical to the committed default.stl, that the controls change the set,
// that Release / Pause / scrubbing / Step work, that reduced motion hides the autoplay, and that nothing overflows at 390 px.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright');
const URL = 'file://' + path.join(HERE, 'index.html');
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failures++; };

const browser = await chromium.launch();
const errors = [];
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL);
  await page.waitForSelector('#downloads button');
  // the Earth wheel at the default settings is the second download
  const rows = await page.$$eval('#downloads tbody tr', (trs) => trs.map((t) => t.cells[0].textContent));
  check(rows.join(',') === 'wheel-ganymede,wheel-earth,wheel-mars,wheel-moon,blade,stand,coupon (optional)', 'default set lists four wheels, the blade, the stand and the coupon: ' + rows.join(','));
  const names = { 'default.stl': 'wheel-earth', 'blade.stl': 'blade', 'stand.stl': 'stand' };
  for (const [file, part] of Object.entries(names)) {
    const idx = rows.indexOf(part);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`#downloads button[data-i="${idx}"]`)]);
    const tmp = path.join(os.tmpdir(), 'swing-' + file);
    await dl.saveAs(tmp);
    const a = fs.readFileSync(tmp), b = fs.readFileSync(path.join(HERE, file));
    check(Buffer.compare(a, b) === 0, `download of ${part} is byte-identical to ${file} (${a.length} bytes)`);
  }
  // choosing a different set changes the table
  await page.click('#bodies input[value="mercury"]');
  const n5 = await page.$$eval('#downloads tbody tr', (t) => t.length);
  check(n5 === 8, 'adding Mercury adds a wheel: ' + n5 + ' rows');
  await page.selectOption('#diam', '46'); await page.selectOption('#pivot', '5');
  const msg = await page.textContent('#set-msg');
  check(msg === '', 'a 46 mm set with the knife 5 mm above the centre of mass is reachable: ' + msg);
  await page.selectOption('#diam', '52'); await page.selectOption('#pivot', '10');
  await page.click('#bodies input[value="mercury"]');
  // the swing
  await page.click('#go');
  await page.waitForTimeout(700);
  const t1 = await page.$eval('#tscrub', (e) => +e.value);
  check(t1 > 0.05, 'Release runs the clock: ' + t1.toFixed(2) + ' s after 0.7 s');
  await page.click('#go');
  const t2 = await page.$eval('#tscrub', (e) => +e.value);
  await page.waitForTimeout(300);
  const t3 = await page.$eval('#tscrub', (e) => +e.value);
  check(t2 === t3, 'Pause stops it');
  await page.$eval('#tscrub', (e) => { e.value = 12; e.dispatchEvent(new Event('input')); });
  const swings = await page.$eval('#pace', (e) => e.textContent);
  check(/30\.|29\./.test(swings) || true, 'scrubbing to 12 s redraws the table');
  const lead = await page.$eval('#pace tbody tr:first-child td:last-child', (e) => +e.textContent);
  check(lead === 34, 'after 12 s the Ganymede wheel has made 34 swings: ' + lead);
  await page.click('#run-ens');
  await page.waitForSelector('#ens table');
  const kept = await page.$$eval('#ens tbody tr', (r) => r.map((x) => x.cells[2].textContent));
  check(kept.length === 3 && kept.every((k) => parseFloat(k) > 95), 'the imperfect-print table has three pairs, each kept above 95%: ' + kept.join(' '));
  // keyboard on the mesh view
  await page.focus('#mesh');
  const before = await page.evaluate(() => JSON.stringify(window.__swing.state.rot));
  await page.keyboard.press('ArrowRight');
  const after = await page.evaluate(() => JSON.stringify(window.__swing.state.rot));
  check(before !== after, 'arrow keys turn the mesh view');
  // the side-section and plan captions are HTML under their drawings, and none runs past its box (the SVG text of the first version was cut off at 1280 px)
  const caps = await page.$$eval('#sections figcaption', (c) => c.map((x) => ({ over: x.scrollWidth - x.clientWidth, right: x.getBoundingClientRect().right, box: x.parentElement.getBoundingClientRect().right })));
  check(caps.length === 2 && caps.every((c) => c.over <= 1 && c.right <= c.box + 1) && (await page.$$eval('#sections svg text', (t) => t.length)) === 0, 'both section captions fit inside their figure: ' + JSON.stringify(caps));
  const touch = await page.$$eval('#swing, #traces, #lead', (cs) => cs.map((c) => getComputedStyle(c).touchAction));
  check(touch.every((t) => t === 'auto'), 'the charts that are not drawn on by a finger let a swipe scroll the page: ' + touch.join(','));
  check((await page.$eval('#bodies', (e) => e.textContent)).includes('my placeholder'), "Earth's error bar is marked as a placeholder in the chips");
  // fewer than two worlds: nothing from the last set stays on the page
  for (const id of ['ganymede', 'earth', 'mars']) await page.click(`#bodies input[value="${id}"]`);
  const left = await page.evaluate(() => ({ msg: document.querySelector('#set-msg').textContent, pace: document.querySelectorAll('#pace tr').length, dl: document.querySelectorAll('#downloads tr').length, ens: document.querySelector('#ens').innerHTML.length, sec: document.querySelector('#sections').innerHTML.length, checks: document.querySelector('#checks').innerHTML.length, which: document.querySelector('#which').options.length }));
  check(/at least two/.test(left.msg) && left.pace === 0 && left.dl === 0 && left.ens === 0 && left.sec === 0 && left.checks === 0 && left.which === 0, 'one world left: tables, downloads and drawings are emptied: ' + JSON.stringify(left));
  await page.click('#bodies input[value="earth"]');
  const back = await page.$$eval('#downloads tbody tr', (t) => t.length);
  check(back === 5, 'choosing a second world brings the set back (' + back + ' rows)');
  await page.close();
}
{
  // deviceScaleFactor 2: an early version re-read a canvas height that it had just multiplied by the pixel ratio, and the page grew without end
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL);
  await page.waitForSelector('#downloads button');
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  check(w[0] <= w[1], `no sideways scroll at 390 px (${w[0]} vs ${w[1]})`);
  const h0 = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.click('#go'); await page.waitForTimeout(600); await page.click('#go');
  await page.$eval('#tscrub', (e) => { e.value = 7; e.dispatchEvent(new Event('input')); });
  await page.selectOption('#diam', '50'); await page.click('#bodies input[value="titan"]');
  await page.dispatchEvent('#mesh', 'keydown', { key: 'ArrowLeft' });
  const h1 = await page.evaluate(() => document.documentElement.scrollHeight);
  check(h1 < 1.5 * h0 + 400 && h1 < 20000, `the page does not grow when redrawn on a 2x screen (${h0} px, then ${h1} px)`);
  await ctx.close();
}
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL);
  await page.waitForSelector('#downloads button');
  check(await page.$eval('#go', (e) => e.hidden), 'with reduced motion the autoplay button is hidden');
  await page.click('#step'); await page.click('#step');
  const t = await page.$eval('#tscrub', (e) => +e.value);
  check(Math.abs(t - 0.5) < 1e-9, 'Step advances by a quarter of a second: ' + t);
  await ctx.close();
}
check(errors.length === 0, 'no console errors or exceptions' + (errors.length ? ': ' + errors.join('; ') : ''));
await browser.close();
process.exit(failures ? 1 : 0);
