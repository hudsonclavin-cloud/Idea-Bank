// The page itself, in headless Chromium at phone width, opened straight from disk (file://).
// From the repo root:   node --test ideas/76-day-lottery/page.test.mjs      (about a minute and three quarters)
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

test('the page, from file://, at 390 px', { skip, timeout: 280000 }, async (t) => {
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
    assert.match(r.verdict, /None ended with one face to the star, and under this tide law none could/);
    // what differed between the planets is said in full, and the result is framed as this tide law's
    assert.match(r.verdict, /Nothing differed between them but the starting angle and a small spread in starting spin: each began within 0\.01 turns per orbit of 1\.75\./);
    const framing = await page.evaluate(() => ({
      caveat: document.getElementById('caveat').textContent,
      caveatShown: document.getElementById('caveat').getBoundingClientRect().height > 0,
      bar: document.getElementById('barNote').textContent,
      open: Array.from(document.querySelectorAll('.notes details')).map((d) => d.open),
      leftOutShown: document.querySelector('.notes details:last-of-type ul').getBoundingClientRect().height > 0,
      felt: document.querySelector('.felt').textContent,
      law: document.querySelector('.lawset').textContent,
      orbitCap: document.getElementById('orbitCap').textContent,
    }));
    assert.match(framing.caveat, /not the odds for a real planet/);
    assert.match(framing.caveat, /likeliest ending or a certain one/);
    assert.match(framing.caveat, /caught not at their first meeting with the resonance but at a later one/);
    assert.ok(framing.caveatShown, 'the caveat is on the page, not folded away');
    assert.deepEqual(framing.open, [true, false, true], 'what is left out is open on load');
    assert.ok(framing.leftOutShown);
    assert.match(framing.felt, /likeliest ending or a certain one/);
    assert.ok(!/Mercury drew once/.test(framing.felt));
    assert.match(framing.law, /does not depend on how fast the star crosses the sky, only on which way/);
    assert.match(framing.orbitCap, /one orbit takes about five seconds/);
    const groups = framing.bar.match(/The (\d+) planets held by a resonance fall into (\d+) unbroken groups? of neighbours along the strip; dealt out at random they would make about (\d+)\./);
    assert.ok(groups, 'the stripes note counts the groups: ' + framing.bar);
    const sg = M.stripGroups(node.outcomes);
    assert.deepEqual([Number(groups[1]), Number(groups[2]), Number(groups[3])], [sg.caught, sg.groups, Math.round(sg.shuffled)]);
    assert.match(framing.bar, /spread over 1\.74 to 1\.76 turns per orbit/);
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

  await t.test('same starting spin for every planet: the caught ones bunch into bands of angle, and the page says what that means', async () => {
    const { ctx, page, errors } = await open(browser);
    await page.tap('#sameSpin');
    assert.match(await page.textContent('#predictQ'), /its spin exactly the same/);
    await page.tap('#runBtn');
    await finished(page);
    const r = await page.evaluate(() => {
      const S = window.__dayLottery.S;
      return { seed: S.seed, jitter: S.ens.params.jitter, tally: S.ens.tally, bar: document.getElementById('barNote').textContent, verdict: document.getElementById('verdict').textContent,
        spins: S.ens.outcomes.map((o) => o.w0) };
    });
    assert.equal(r.jitter, 0);
    assert.ok(r.spins.every((w) => w === 1.75), 'every planet started at exactly 1.75');
    const node = M.runEnsemble({ jitter: 0 }, 400, r.seed);
    assert.deepEqual(r.tally, node.tally);
    const sg = M.stripGroups(node.outcomes);
    const m = r.bar.match(/every planet started at exactly 1\.7500 turns per orbit\. The (\d+) planets held by a resonance fall into (\d+) unbroken groups? of neighbours along the strip; dealt out at random they would make about (\d+)\./);
    assert.ok(m, r.bar);
    log(`same spin for all, 400 planets, seed ${r.seed}: ${m[1]} caught in ${m[2]} groups; at random about ${m[3]}`);
    assert.deepEqual([Number(m[1]), Number(m[2])], [sg.caught, sg.groups]);
    assert.ok(Number(m[2]) <= 12 && Number(m[2]) < 0.5 * Number(m[3]), 'bunched');
    assert.match(r.bar, /At one exact spin the starting angle decides the ending, band by band/);
    assert.match(r.bar, /not the lottery's odds/);
    assert.match(r.verdict, /every one began at exactly 1\.75 turns per orbit/);
    // untick: the next run has the spread again
    await page.tap('#sameSpin');
    assert.match(await page.textContent('#ensStatus'), /settings have changed/);
    await page.selectOption('#runsSel', '100');
    await page.waitForTimeout(750);
    await page.tap('#runBtn');
    await page.waitForFunction(() => window.__dayLottery.S.ensRunning || !window.__dayLottery.S.stale, null, { timeout: 10000 });
    await finished(page);
    assert.equal(await page.evaluate(() => window.__dayLottery.S.ens.params.jitter), 0.02);
    assert.ok(await overflow(page) <= 1);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await t.test('the roundest planet under the strongest tide: at rest is not "undecided", the sweep says the tide is too strong, and a planet on 5:4 is described as what it is', async () => {
    const { ctx, page, errors } = await open(browser);
    await page.selectOption('#runsSel', '100');
    await page.evaluate((p) => window.__dayLottery.setParams(p, null), { e: 0.206, alpha: 1e-5, kappa: 1e-3, law: 0, x0: 0.25 });
    await page.waitForTimeout(750);
    await page.tap('#runBtn');
    await page.waitForFunction(() => window.__dayLottery.S.ensRunning || (window.__dayLottery.S.ens && !window.__dayLottery.S.stale), null, { timeout: 10000 });
    await finished(page);
    const r = await page.evaluate(() => ({ tally: window.__dayLottery.S.ens.tally, text: document.getElementById('tally').innerText, verdict: document.getElementById('verdict').textContent }));
    log('roundest planet, strongest tide, 100 runs:', JSON.stringify(r.tally));
    assert.equal(r.tally.undecided || 0, 0);
    assert.equal(r.tally.free, 100);
    assert.ok(!/Undecided|wander/.test(r.text + r.verdict));
    assert.match(r.text, /1\.257 turns per orbit/);
    // the cliff sweep with the constant-Q law at the same shape and tide
    await page.evaluate((p) => window.__dayLottery.setParams(p, null), { e: 0.206, alpha: 1e-5, kappa: 1e-3, law: 1, x0: 0.25 });
    await page.waitForTimeout(750);
    await page.tap('#sweepBtn');
    await page.waitForFunction(() => { const W = window.__dayLottery.S.sweep; return W && !W.running; }, null, { timeout: 120000 });
    const sweep = await page.textContent('#sweepStatus');
    log('sweep there:', sweep);
    assert.match(sweep, /Below the predicted edge \(0\.0192\): 0 of 160 locked\. Above it: 0 of 160\./);
    assert.match(sweep, /this one is too strong for this shape/);
    assert.match(sweep, /at least 3\.\d times the torque/);
    assert.ok(!/undecided|for ever/.test(sweep), sweep);
    // at Mercury's settings the same sweep makes no such remark
    await page.evaluate((p) => window.__dayLottery.setParams(p, 'mercury'), { e: 0.206, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 1.75 });
    await page.waitForTimeout(750);
    await page.tap('#sweepBtn');
    await page.waitForFunction(() => { const W = window.__dayLottery.S.sweep; return W && !W.running && W.params.alpha > 1e-4; }, null, { timeout: 120000 });
    const sweep2 = await page.textContent('#sweepStatus');
    assert.match(sweep2, /Below the predicted edge \(0\.0448\): 160 of 160 locked\. Above it: 0 of 160\./);
    assert.ok(!/too strong/.test(sweep2), sweep2);
    // the watched planet's words, by how its run ended
    const words = await page.evaluate(() => {
      const f = window.__dayLottery.freeReadout;
      return {
        rest54: f({ kind: 'free', how: 'settled', x: 1.25009, orbits: 69136 }, 1.2568),
        balance: f({ kind: 'free', how: 'settled', x: 1.2569, orbits: 52000 }, 1.2568),
        coasting: f({ kind: 'free', how: 'extrapolated', x: 1.2575, orbits: 12800 }, 1.2568),
        stalled: f({ kind: 'free', how: 'settled', x: 1.0082, orbits: 30000 }, 1.0121),
      };
    });
    assert.match(words.rest54.state, /^at rest on 5:4, a weaker, higher-order resonance, at 1\.250 turns per orbit after 69,136 orbits, followed to the end/);
    assert.ok(!/coasting|stopped following|once it gets there/.test(words.rest54.state + words.rest54.day));
    assert.equal(words.rest54.day, '4.00 orbits');
    assert.match(words.balance.state, /^not locked: settled at 1\.257, where this tide's push and its braking cancel, after 52,000 orbits, followed to the end/);
    assert.match(words.coasting.state, /No resonance is left in its way, so the run stopped following it; it is coasting to 1\.258/);
    assert.match(words.coasting.day, /once it gets there/);
    assert.match(words.stalled.state, /^not locked: settled at 1\.008 turns per orbit, 0\.004 from the tide's balance point at 1\.012, after 30,000 orbits, followed to the end/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await t.test('a spin that swings about a steady average is counted as not locked, and the words for an undecided planet claim nothing about what it was doing', async () => {
    const { ctx, page, errors } = await open(browser);
    await page.selectOption('#runsSel', '100');
    // the sliders themselves, as a reader sets them: shape to its right-hand end, tide to 2 × 10⁻⁴
    await page.evaluate(() => {
      const set = (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); };
      set('aIn', -2.5);
      set('kIn', -3.7);
    });
    await page.waitForTimeout(750);
    await page.tap('#runBtn');
    await page.waitForFunction(() => window.__dayLottery.S.ensRunning || (window.__dayLottery.S.ens && !window.__dayLottery.S.stale), null, { timeout: 10000 });
    await finished(page);
    const read = () => page.evaluate(() => {
      const S = window.__dayLottery.S;
      return { seed: S.seed, params: S.ens.params, tally: S.ens.tally, hows: S.ens.outcomes.map((o) => o.how), text: document.getElementById('tally').innerText, verdict: document.getElementById('verdict').textContent };
    });
    const r = await read();
    assert.equal(r.params.alpha, 0.003);
    assert.ok(Math.abs(r.params.kappa - 2e-4) < 1e-6 && r.params.e === 0.206 && r.params.x0 === 1.75 && r.params.law === 0);
    const node = M.runEnsemble(r.params, 100, r.seed);
    assert.deepEqual(r.tally, node.tally, 'the page shows what the model computes for this seed');
    const steady = r.hows.filter((h) => h === 'steady').length;
    log(`most egg-shaped Mercury, tide 2e-4, 100 planets, seed ${r.seed}: ${JSON.stringify(r.tally)}; ${steady} by the last-resort test`);
    assert.equal(r.tally.undecided || 0, 0);
    assert.ok(steady > 50, 'before the last-resort test these were most of the run, and reported undecided');
    assert.ok(!/Undecided/.test(r.text), r.text);
    assert.match(r.verdict, /ended not locked at all/);
    assert.match(r.text, /at or coasting to 1\.25[56]/);
    assert.ok(r.text.includes(`For ${steady} of these the spin given is an average: they did not pass the test for a spin at rest, but their average spin over each of the run's last 4 stretches of 2,048 orbits was the same to within 0.0005 turns per orbit.`), r.text);
    // the constant-Q corner of the sliders (README, section I): the planet held on 13:4 is named as an average, not left undecided
    await page.evaluate((p) => window.__dayLottery.setParams(p, null), { e: 0.4, alpha: 3e-3, kappa: 1e-5, law: 1, x0: 3.25 });
    await page.waitForTimeout(750);
    await page.tap('#runBtn');
    await page.waitForFunction(() => window.__dayLottery.S.ensRunning || (window.__dayLottery.S.ens && !window.__dayLottery.S.stale), null, { timeout: 10000 });
    await finished(page);
    const c = await read();
    const nodeC = M.runEnsemble(c.params, 100, c.seed);
    assert.deepEqual(c.tally, nodeC.tally);
    const on134 = nodeC.outcomes.filter((o) => o.how === 'steady' && Math.abs(o.x - 3.25) < 0.002).length;
    log(`constant-Q corner, 100 planets, seed ${c.seed}: ${JSON.stringify(c.tally)}; ${on134} averaging 13:4`);
    assert.ok(on134 >= 1);
    assert.equal(c.tally.undecided || 0, 0);
    assert.ok(c.text.includes(`${on134} averaging 13:4, a weaker, higher-order resonance the formula ignores`), c.text);
    assert.ok(!/Undecided|wander/.test(c.text + c.verdict));
    // the verdict says "coasting to the balance point" only of the planets that are: Mercury spun up from 0.25, where a few rest on 5:4
    await page.evaluate((p) => window.__dayLottery.setParams(p, null), { e: 0.206, alpha: 1.2e-4, kappa: 1e-5, law: 0, x0: 0.25 });
    await page.waitForTimeout(750);
    await page.tap('#runBtn');
    await page.waitForFunction(() => window.__dayLottery.S.ensRunning || (window.__dayLottery.S.ens && !window.__dayLottery.S.stale), null, { timeout: 10000 });
    await finished(page);
    const u = await read();
    const nodeU = M.runEnsemble(u.params, 100, u.seed);
    assert.deepEqual(u.tally, nodeU.tally);
    const xeqU = M.equilibriumSpin(0.206, 0);
    const away = nodeU.outcomes.filter((o) => o.kind === 'free' && Math.abs(o.x - xeqU) >= 0.005).length;
    log(`Mercury spun up from 0.25, 100 planets, seed ${u.seed}: ${JSON.stringify(u.tally)}; ${away} of the not locked ended away from the balance point`);
    assert.ok(away >= 1 && away < nodeU.tally.free, 'this seed has planets resting on 5:4');
    assert.ok(u.verdict.includes(`${nodeU.tally.free} of 100 ended not locked at all. ${nodeU.tally.free - away} of them are at or coasting to about 1.26 turns per orbit`), u.verdict);
    assert.ok(u.verdict.includes(`the other ${away} ended at other spins, which the Not locked row lists.`), u.verdict);
    assert.ok(!/They are coasting to/.test(u.verdict));
    assert.ok(u.text.includes(`${away} resting on 5:4`), u.text);
    // What the page says when planets do end undecided. None did in any run tried, so a few
    // finished planets of this run are relabelled by hand and the tally and verdict redrawn.
    const words = await page.evaluate(() => {
      const D = window.__dayLottery;
      const ens = D.S.ens;
      const relabel = (count) => {
        let k = 0;
        for (let i = 0; i < ens.runs && k < count; i++) {
          const o = ens.outcomes[i];
          if (o.kind === 'undecided') continue;
          ens.tally[o.key]--;
          if (!ens.tally[o.key]) delete ens.tally[o.key];
          ens.tally.undecided = (ens.tally.undecided || 0) + 1;
          ens.outcomes[i] = Object.assign({}, o, { kind: 'undecided', key: 'undecided', p: null, how: 'timeout', x: 3.2 + 0.01 * k, orbits: 92554 });
          k++;
        }
        D.renderTally(true);
        D.renderVerdict();
        return { row: document.querySelector('.tally-row[data-key="undecided"]').innerText, verdict: document.getElementById('verdict').textContent };
      };
      const few = relabel(3);
      const most = relabel(70);
      return {
        few, most,
        steady: D.freeReadout({ kind: 'free', how: 'steady', x: 1.25552, orbits: 22973 }, 1.2568),
        steady134: D.freeReadout({ kind: 'free', how: 'steady', x: 3.25001, orbits: 92554 }, 2.2497),
      };
    });
    log('undecided row:', words.few.row.replace(/\s+/g, ' '));
    assert.match(words.few.row, /Undecided — the run's tests could not tell before it gave up/);
    assert.match(words.few.row, /3 of 100/);
    assert.match(words.few.row, /could not tell how these planets ended before it stopped following them, after 92,554 orbits/);
    assert.match(words.few.row, /none passed the test for being locked, the test for a spin at rest, or the last-resort test for a steady average spin/);
    assert.match(words.few.row, /Over their last orbit they turned between 3\.200 and 3\.220 times/);
    assert.match(words.few.row, /That is a limit of these tests and says nothing more about what the planets were doing/);
    assert.match(words.few.verdict, /3 are undecided: the run's tests could not tell how they ended before it stopped following them/);
    assert.match(words.most.verdict, /^73 of 100 are undecided: the run's tests could not tell how they ended/);
    for (const text of [words.few.row, words.few.verdict, words.most.row, words.most.verdict]) {
      assert.ok(!/wander|neither|steady rate|ended undecided|NaN|undefined/.test(text), text);
    }
    assert.match(words.steady.state, /^steady on average: it did not pass the test for a spin at rest in 22,973 orbits, but its average spin over each of the last 4 stretches of 2,048 orbits was the same to within 0\.0005: 1\.256 turns per orbit \(the tally counts it as not locked\)$/);
    assert.match(words.steady.day, /on average$/);
    assert.match(words.steady134.state, /3\.250 turns per orbit, which is 13:4, a weaker, higher-order resonance \(the tally counts it as not locked\)$/);
    assert.ok(await overflow(page) <= 1);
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
    const cap = await page.textContent('#orbitCap');
    assert.match(cap, /eight stills of one orbit/);
    assert.ok(!/slowed down so you can see it turn|five seconds/.test(cap), 'the caption must not describe slow motion over a still: ' + cap);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});
