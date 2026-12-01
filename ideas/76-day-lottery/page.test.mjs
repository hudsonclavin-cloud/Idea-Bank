// The page itself, in headless Chromium at phone width, opened straight from disk (file://).
// From the repo root:   node --test ideas/76-day-lottery/page.test.mjs      (about 25 s)
// Needs Playwright (a global install is enough); the tests are skipped, loudly, if it is missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const M = createRequire(import.meta.url)('./model.js');
const log = (...a) => console.log('   ', ...a);
const url = pathToFileURL(path.join(here, 'index.html')).href;

let chromium = null;
try {
  chromium = createRequire(import.meta.url)('playwright').chromium;
} catch {
  try {
    const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
    chromium = createRequire(path.join(root, 'noop.js'))('playwright').chromium;
  } catch { /* no Playwright here */ }
}
const skip = chromium ? false : 'Playwright is not installed';

async function open(browser, opts) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, ...(opts || {}) });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('uncaught: ' + e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.__dayLottery && window.__dayLottery.S.watch);
  return { ctx, page, errors };
}
const finished = (page) => page.waitForFunction(() => { const S = window.__dayLottery.S; return S.ens && !S.ensRunning && S.ens.finished > 0; }, null, { timeout: 120000 });
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test('the page, from file://, at 390 px', { skip, timeout: 240000 }, async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());

  await t.test('the browser computes the same planets as Node: same seed, same fingerprint', async () => {
    const { ctx, page, errors } = await open(browser);
    const inPage = await page.evaluate(() => {
      const e = window.DayLottery.runEnsemble({}, 64, 1);
      return { digest: e.digest(), table: e.table().map((r) => r.key + ' ' + r.count).join(', ') };
    });
    const inNode = M.runEnsemble({}, 64, 1);
    log(`README: Chromium ${inPage.digest} (${inPage.table}); Node ${inNode.digest()}`);
    assert.equal(inPage.digest, inNode.digest());
    assert.equal(inPage.digest, 2107282224);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await t.test('predict, run 100 planets, read the result; nothing overflows; a row replays one planet', async () => {
    const { ctx, page, errors } = await open(browser);
    assert.ok(await overflow(page) <= 1, 'overflow on load');
    await page.selectOption('#runsSel', '100');
    await page.tap('.choice[data-v="p1"]');
    assert.match(await page.textContent('#predictNote'), /One face to the Sun/);
    await page.focus('#runBtn');
    await page.keyboard.press('Enter'); // the keyboard path
    await finished(page);
    const r = await page.evaluate(() => {
      const S = window.__dayLottery.S;
      return { seed: S.seed, n: S.ens.finished, tally: S.ens.tally, text: document.getElementById('tally').innerText, verdict: document.getElementById('verdict').textContent, status: document.getElementById('ensStatus').textContent, labels: document.getElementById('spagLabels').innerText };
    });
    const node = M.runEnsemble({}, 100, r.seed);
    assert.equal(r.n, 100);
    assert.deepEqual(r.tally, node.tally, 'the page shows what the model computes for this seed');
    assert.match(r.text, new RegExp(`${node.tally.free} of 100`));
    assert.match(r.text, /95% interval/);
    assert.match(r.text, /Slow-tide formula: 7\.7%/);
    assert.match(r.verdict, /Not what you predicted/);
    assert.match(r.verdict, /None ended with one face to the star/);
    assert.match(r.status, /Seed 1/);
    assert.match(r.labels, /coasting to 1\.26/);
    assert.ok(!/NaN|undefined|Infinity/.test(r.text + r.verdict + r.status));
    assert.ok(await overflow(page) <= 1, 'overflow after a run');
    // replay a planet that was caught, and see it followed until its rocking has died down
    await page.tap('.tally-row[data-key="p1.5"]');
    await page.waitForFunction(() => { const W = window.__dayLottery.S.watch; return W && W.replay && W.run.done && W.post && W.post.done; }, null, { timeout: 120000 });
    await page.waitForFunction(() => /damped that to/.test(document.getElementById('roState').textContent), null, { timeout: 5000 });
    const state = await page.textContent('#roState');
    log('watch panel after replaying a caught planet:', state);
    assert.match(state, /locked 3:2 after [\d,]+ orbits/);
    const m = state.match(/rocked (\d+)° .* damped that to (\d+)°/);
    assert.ok(m && Number(m[2]) < Number(m[1]) / 3, 'rocking should have been damped: ' + state);
    assert.ok(await overflow(page) <= 1, 'overflow after a replay');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await t.test('no chart area is wiped more than twice in any second, whatever is hammered', async () => {
    const { ctx, page, errors } = await open(browser);
    await page.selectOption('#runsSel', '100');
    // 3 s of abuse: Enter held on Run, presets tapped, a slider dragged, Watch another clicked
    await page.evaluate(async () => {
      const run = document.getElementById('runBtn');
      const chips = document.querySelectorAll('#presets .chip');
      const eIn = document.getElementById('eIn');
      const watch = document.getElementById('watchBtn');
      const sweep = document.getElementById('sweepBtn');
      const t0 = performance.now();
      let i = 0;
      while (performance.now() - t0 < 3000) {
        run.click();
        document.getElementById('stopBtn').click();
        chips[i % chips.length].click();
        eIn.value = String(0.05 + 0.3 * ((i * 7) % 50) / 50);
        eIn.dispatchEvent(new Event('input', { bubbles: true }));
        watch.click();
        sweep.click();
        document.getElementById('sweepStop').click();
        i++;
        await new Promise((r) => setTimeout(r, 15));
      }
    });
    await page.waitForTimeout(1200);
    const clears = await page.evaluate(() => window.__dayLottery.S.clears);
    const per = {};
    for (const c of clears) (per[c.area] = per[c.area] || []).push(c.t);
    let worst = 0;
    for (const area of Object.keys(per)) {
      const ts = per[area];
      for (let i = 0; i < ts.length; i++) {
        let n = 0;
        for (let j = i; j < ts.length && ts[j] - ts[i] < 1000; j++) n++;
        worst = Math.max(worst, n);
      }
      for (let i = 1; i < ts.length; i++) assert.ok(ts[i] - ts[i - 1] >= 690, `${area} wiped twice within ${ts[i] - ts[i - 1]} ms`);
    }
    log(`README: under 3 s of hammering: wipes per area ${Object.entries(per).map(([k, v]) => k + ' ' + v.length).join(', ')}; most in any one second, per area: ${worst}`);
    assert.ok(worst <= 2);
    assert.ok(clears.length >= 6, 'the hammering did reach the page');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await t.test('every control at an extreme: the page finishes or says what happened, and prints no NaN', async () => {
    const { ctx, page, errors } = await open(browser);
    const L = M.LIMITS;
    const corners = [
      { e: L.e[1], alpha: L.alpha[1], kappa: L.kappa[1], law: 1, x0: L.x0[1] },
      { e: L.e[0], alpha: L.alpha[0], kappa: L.kappa[1], law: 0, x0: L.x0[0] },
      { e: L.e[1], alpha: L.alpha[0], kappa: L.kappa[1], law: 0, x0: L.x0[0] },
      { e: L.e[0], alpha: L.alpha[1], kappa: L.kappa[1], law: 1, x0: L.x0[1] },
    ];
    await page.selectOption('#runsSel', '100');
    for (const c of corners) {
      await page.evaluate((p) => window.__dayLottery.setParams(p, null), c);
      await page.waitForTimeout(750);
      await page.tap('#runBtn');
      await page.waitForFunction(() => window.__dayLottery.S.ensRunning || (window.__dayLottery.S.ens && !window.__dayLottery.S.stale), null, { timeout: 10000 });
      await finished(page);
      const text = await page.evaluate(() => document.body.innerText);
      assert.ok(!/NaN|undefined|Infinity/.test(text), 'bad number on the page at ' + JSON.stringify(c));
      const n = await page.evaluate(() => window.__dayLottery.S.ens.finished);
      assert.equal(n, 100);
      assert.ok(await overflow(page) <= 1, 'overflow at ' + JSON.stringify(c));
    }
    // the slowest tide cannot finish quickly: the page must show progress and stop on request
    await page.evaluate((p) => window.__dayLottery.setParams(p, null), { e: 0.206, alpha: 1.2e-4, kappa: L.kappa[0], law: 0, x0: 3.25 });
    await page.waitForTimeout(750);
    await page.tap('#runBtn');
    await page.waitForTimeout(1500);
    const mid = await page.evaluate(() => ({ running: window.__dayLottery.S.ensRunning, status: document.getElementById('ensStatus').textContent, stop: document.getElementById('stopBtn').disabled }));
    assert.equal(mid.running, true);
    assert.equal(mid.stop, false);
    assert.match(mid.status, /Following|planets settled/);
    await page.tap('#stopBtn');
    const after = await page.evaluate(() => ({ running: window.__dayLottery.S.ensRunning, status: document.getElementById('ensStatus').textContent }));
    assert.equal(after.running, false);
    assert.match(after.status, /Stopped after/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await t.test('with reduced motion the orbit picture is a still and the page still finishes its work', async () => {
    const { ctx, page, errors } = await open(browser, { reducedMotion: 'reduce' });
    await page.selectOption('#runsSel', '100');
    await page.tap('#runBtn');
    await finished(page);
    await page.waitForFunction(() => window.__dayLottery.S.watch.run.done, null, { timeout: 60000 });
    const frames = await page.evaluate(async () => {
      // count how often the orbit canvas is repainted over 1.2 s
      const cv = document.getElementById('orbit');
      const ctx2 = cv.getContext('2d');
      let n = 0;
      const orig = ctx2.clearRect.bind(ctx2);
      ctx2.clearRect = (...a) => { n++; return orig(...a); };
      await new Promise((r) => setTimeout(r, 1200));
      return n;
    });
    log(`reduced motion: the orbit picture was repainted ${frames} times in 1.2 s once the planet had settled`);
    assert.ok(frames <= 1);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});
