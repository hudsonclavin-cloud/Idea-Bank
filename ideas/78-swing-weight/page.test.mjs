// Pins what the README and the page say to what the code computes. node --test ideas/78-swing-weight/page.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const S = createRequire(import.meta.url)('./core.js');
const README = fs.readFileSync(path.join(HERE, 'README.md'), 'utf8');
const CLAIMS = README.split('\n## Revision note')[0];
const HTML = fs.readFileSync(path.join(HERE, 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(HERE, 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(HERE, 'style.css'), 'utf8');
const CORE = fs.readFileSync(path.join(HERE, 'core.js'), 'utf8');
const pct = (x) => (100 * x).toFixed(2) + '%';

test('README has the house sections and says plainly that nothing has been printed', () => {
  for (const h of ['## What it is', '## Why I made it', '## How it works', '## Honest assessment', '## Tests']) assert.ok(README.includes(h), h);
  assert.match(README, /^# Swing Weight\n> .+\n\n\*\*Kind:\*\* .+\n\*\*Run:\*\* .+\n\*\*Made by:\*\* .+/m);
  assert.ok(CLAIMS.includes('**[Certain] It has not been printed.**'));
  for (const label of ['[Certain]', '[Likely]', '[Speculative]']) assert.ok(CLAIMS.includes(label), label);
});

test('the periods, gaps and swing counts quoted in the README are what the code computes', () => {
  const set = S.designSet(['ganymede', 'earth', 'mars', 'moon'], { D: 52, d: 10 });
  const T = set.wheels.map((w) => S.periodRocker(w.k * w.p.R * w.p.R, w.d, S.EDGE_RADIUS) * 1000);
  assert.ok(CLAIMS.includes(T.map((t) => t.toFixed(1)).join(', ').replace(/, ([^,]*)$/, ' and $1')), 'periods');
  const th = set.wheels.map((w) => w.p.Tc.toFixed(1));
  assert.deepEqual(th, ['15.2', '13.7', '11.4', '9.5']);
  for (const [name, v] of [['15.2 mm thick at the hub', 1], ['13.7 mm', 1], ['11.4 mm', 1], ['9.5 mm', 1]]) assert.ok(CLAIMS.includes(name), name + v);
  const gaps = [1, 2, 3].map((i) => (100 * (T[i] / T[i - 1] - 1)).toFixed(1));
  assert.deepEqual(gaps, ['2.1', '3.4', '2.8']);
  assert.ok(CLAIMS.includes('2.1%, 3.4% and 2.8% at 10 mm'));
  assert.ok(CLAIMS.includes('8.5% in period'));
  const lead = 12 / S.measuredPeriod(set.wheels[0].k * 26 * 26, set.wheels[0].d, S.EDGE_RADIUS, (15 * Math.PI) / 180, 8) - 12 / S.measuredPeriod(set.wheels[3].k * 26 * 26, set.wheels[3].d, S.EDGE_RADIUS, (15 * Math.PI) / 180, 8);
  assert.equal(lead.toFixed(1), '2.7');
  assert.equal(S.swingsApart(T[0], T[3], 0.5).toFixed(1), '6.4');
  assert.ok(CLAIMS.includes('about 6.4 swings') && CLAIMS.includes('about 2.7 more swings'));
  // the rolling alternative the README rejects
  assert.equal(((1 + 0.3932) / (1 + 0.3115)).toFixed(3), '1.062');
  assert.ok(CLAIMS.includes('only 6.2%'));
  // the effect of the knife edge's radius on the period
  const g = set.wheels[0], kR2 = g.k * g.p.R * g.p.R;
  assert.equal((100 * (S.periodRocker(kR2, g.d, 0) / S.periodRocker(kR2, g.d, 0.25) - 1)).toFixed(1), '1.2');
  assert.equal((100 * (S.periodRocker(kR2, g.d, 0.5) / S.periodRocker(kR2, g.d, 0.25) - 1)).toFixed(1), '-1.2');
  assert.ok(CLAIMS.includes('1.2% longer with a perfectly sharp edge, 1.2% shorter at 0.5 mm'));
  const e1 = set.wheels[1], m = S.designSet(['earth', 'mercury'], { D: 52, d: 10 }).wheels;
  assert.equal((100 * (S.periodRocker(m[1].k * 26 * 26, m[1].d, 0.25) / S.periodRocker(m[0].k * 26 * 26, m[0].d, 0.25) - 1)).toFixed(2), '0.24');
  assert.ok(CLAIMS.includes('differ by 0.24% in period'));
  void e1;
});

test('how far apart the wheels are, against what a hand can tell (Debats et al. 2012: Weber fractions of about 22% and 13%)', () => {
  const k = ['ganymede', 'earth', 'mars', 'moon'].map((id) => S.BODY[id].k), R = 26;
  const grip = k.map((x) => x * R * R + 10 * 10);      // inertia per unit mass about a point 10 mm from the centre of mass
  const pc = (a, b) => (100 * (b / a - 1)).toFixed(1);
  assert.deepEqual([1, 2, 3].map((i) => pc(k[i - 1], k[i])), ['6.2', '10.0', '8.1']);
  assert.deepEqual([1, 2, 3].map((i) => pc(grip[i - 1], grip[i])), ['4.2', '6.9', '5.8']);
  // every pair, not only the ones the prose happens to name: the first version said only Ganymede against the Moon reached the range
  assert.equal(pc(k[0], k[3]), '26.2'); assert.equal(pc(grip[0], grip[3]), '17.8');
  assert.deepEqual([[0, 2], [1, 3], [0, 3]].map(([a, b]) => pc(k[a], k[b])), ['16.8', '18.9', '26.2']);
  assert.deepEqual([[0, 2], [1, 3], [0, 3]].map(([a, b]) => pc(grip[a], grip[b])), ['11.4', '13.1', '17.8']);
  for (const s of ['6.2%, 10.0% and 8.1% in k', '4.2%, 6.9% and 5.8%', '16.8% in k, 11.4% about such a grip', '18.9% in k, 13.1% about the grip', '26.2% in k, 17.8% about the grip', 'two or three places apart', 'about 22%', 'about 13%']) assert.ok(CLAIMS.includes(s), s);
  assert.ok(!CLAIMS.includes('only Ganymede against the Moon') && !CLAIMS.includes('only the widest pair might'), 'the pairs two and three places apart also reach the range');
  assert.ok(HTML.includes('Earth against the Moon 18.9%') && !HTML.includes('only the widest pairs'));
  assert.ok(!CLAIMS.includes('read no thresholds') && !CLAIMS.includes('I do not know whether that is above anyone'), 'the first version said no threshold was known');
  assert.ok(HTML.includes('13% to 22%'));
});

test('the claims about where the numbers come from and who did what', () => {
  assert.ok(!/knife edges \(1818\)\./.test(CLAIMS) && !CLAIMS.includes('has measured moments of inertia since Henry Kater'), 'Kater built his pendulum to find g, not a moment of inertia');
  assert.ok(CLAIMS.includes('Kater') && CLAIMS.includes('length of the seconds pendulum'));
  assert.ok(CLAIMS.includes('pre-GRAIL') && CLAIMS.includes('1738.0 km') && CLAIMS.includes('0.3936'));
  assert.ok(CLAIMS.includes('Baland et al. (2020)') && CLAIMS.includes('Celestial Mechanics and Dynamical Astronomy') && CLAIMS.includes('0.36370'));
  assert.ok(CLAIMS.includes('Gomez Casajus') && CLAIMS.includes('Bertone') && CLAIMS.includes('0.343'));
  assert.ok(CLAIMS.includes('literature values'));
  assert.ok(!/published ones/.test(HTML) && !/equals its world's published/.test(HTML));
  assert.ok(HTML.includes('literature values') && HTML.includes('placeholder'));
  assert.ok(APP.includes('my placeholder') && /sigmaAssumed/.test(APP));
});

test('what the files and the menus are said to hold', () => {
  assert.ok(!CLAIMS.includes('eight reachable') && !CLAIMS.includes('has no common volume'), 'the unreachable-combination claim of the first version was false');
  assert.ok(CLAIMS.includes('all 36'));
  const files = fs.readdirSync(HERE).filter((f) => f.endsWith('.stl')).sort();
  assert.deepEqual(files, ['blade.stl', 'coupon.stl', 'default.stl', 'stand.stl']);
  assert.ok(CLAIMS.includes('only one of the four wheels') && CLAIMS.includes('the page'), 'the README says only the Earth wheel is committed');
  assert.ok(!CLAIMS.includes('are the default four-world set'), 'the first version called the four committed files the default set');
});

test('the page: stale tables are cleared, captions are HTML, and the chart that is not interactive does not trap a swipe', () => {
  assert.ok(/function clearKit\(\)/.test(APP) && (APP.match(/clearKit\(\);/g) || []).length >= 2);
  const sections = APP.slice(APP.indexOf('function drawSections'), APP.indexOf('function installDrag'));
  assert.ok(!/<text /.test(sections), 'captions are figcaptions, not SVG text that can run past the viewBox');
  assert.ok((sections.match(/<figcaption>/g) || []).length === 2);
  assert.match(CSS, /#traces, #swing, #lead \{ touch-action: auto; \}/);
  assert.ok(!/table above says/.test(HTML) && !/same width/.test(HTML));
});

test('the ensemble figures quoted in the README (5,000 printed sets, seed 2; six and seven worlds, 2,000 sets, seed 3)', () => {
  const set = S.designSet(['ganymede', 'earth', 'mars', 'moon'], { D: 52, d: 10 });
  const e = S.ensemble(set, 5000, 2);
  assert.deepEqual(e.pairs.map((p) => pct(p.share)), ['99.98%', '100.00%', '99.92%']);
  assert.deepEqual(e.pairs.map((p) => (100 * p.gapMin).toFixed(2)), ['-0.05', '0.65', '-0.17']);
  assert.equal((100 * Math.min(...e.relSpread)).toFixed(2), '0.56'); assert.equal((100 * Math.max(...e.relSpread)).toFixed(2), '0.78');
  const ny = S.ensemble(set, 5000, 2, Object.assign({}, S.PRINT_SPREAD, { yaw: 0 }));
  assert.deepEqual(ny.pairs.map((p) => pct(p.share)), ['99.98%', '100.00%', '100.00%']);
  assert.deepEqual(ny.pairs.map((p) => (100 * p.gapMin).toFixed(2)), ['-0.16', '1.34', '0.49']);
  assert.ok(CLAIMS.includes('99.98% (Ganymede below Earth), 100.00% (Earth below Mars) and 99.92% (Mars below the Moon)'));
  assert.ok(CLAIMS.includes('−0.05%, +0.65% and −0.17%') && CLAIMS.includes('99.98%, 100.00% and 100.00% (smallest gaps −0.16%, +1.34%, +0.49%)'));
  assert.ok(CLAIMS.includes('0.56% to 0.78%'));
  assert.ok(!CLAIMS.includes('Without yaw all three are 100.00%'), 'the no-yaw claim of the first version');
  const six = S.designSet(['ganymede', 'earth', 'titan', 'callisto', 'mars', 'moon'], { D: 52, d: 10 });
  const e6 = S.ensemble(six, 2000, 3);
  assert.deepEqual(e6.pairs.map((p) => (100 * p.share).toFixed(1)), ['100.0', '95.4', '96.2', '87.5', '99.9']);
  assert.ok(CLAIMS.includes('Earth below Titan 95.4% of the time, Titan below Callisto 96.2% and Callisto below Mars 87.5%'));
  const seven = S.designSet(['ganymede', 'earth', 'mercury', 'titan', 'callisto', 'mars', 'moon'], { D: 52, d: 10 });
  const e7 = S.ensemble(seven, 2000, 3);
  assert.equal((100 * e7.pairs[1].share).toFixed(2), '66.55');
  assert.ok(CLAIMS.includes('survives only 66.55% of the time') && CLAIMS.includes('0.46 standard errors'));
  assert.equal(S.separation(S.BODY.mercury, S.BODY.earth).toFixed(2), '0.46');
});

test('the knife-height sweep quoted in the README', () => {
  const rows = [6, 7, 8, 9, 10].map((d) => {
    const set = S.designSet(['ganymede', 'earth', 'mars', 'moon'], { D: 52, d });
    return S.ensemble(set, 5000, 2).pairs.map((p) => 100 * p.share);
  });
  assert.deepEqual(rows.map((r) => r[0].toFixed(1)), ['97.8', '99.1', '99.7', '99.9', '100.0']);
  assert.equal(rows[3][0].toFixed(2), '99.88');
  assert.deepEqual(rows.map((r) => r[0].toFixed(2)), ['97.80', '99.12', '99.74', '99.88', '99.98']);
  assert.deepEqual(rows.map((r) => r[1].toFixed(2)), ['99.84', '99.96', '100.00', '100.00', '100.00']);
  assert.deepEqual(rows.map((r) => r[2].toFixed(2)), ['98.24', '99.16', '99.62', '99.84', '99.92']);
  assert.ok(CLAIMS.includes('97.8% of the time at a 6 mm knife height, 99.1% at 7, 99.7% at 8, 99.88% at 9 and 99.98% at 10'));
  assert.ok(CLAIMS.includes('99.84%, 99.96%, 100%, 100% and 100% for Earth below Mars, and 98.2%, 99.2%, 99.6%, 99.8% and 99.9% for Mars below the Moon'));
});

test('the yaw figures and the swing the slot allows', () => {
  const set = S.designSet(['ganymede', 'earth', 'mars', 'moon'], { D: 52, d: 10 });
  const yaw = set.wheels.map((w) => S.yawLimit(w.p, w.p.Tc));
  assert.equal(Math.min(...yaw).toFixed(1), '10.9'); assert.equal(Math.max(...yaw).toFixed(1), '17.0');
  const cost = set.wheels.map((w, i) => -100 * S.yawPeriodChange(w, yaw[i]));
  assert.equal(Math.min(...cost).toFixed(1), '0.5'); assert.equal(Math.max(...cost).toFixed(1), '1.5');
  assert.ok(CLAIMS.includes('(10.9° to 17.0°') && CLAIMS.includes('0.5% to 1.5% of the period'));
  assert.equal(S.clearanceAngle(set.wheels[0].p).toFixed(0), '23');
  assert.equal(S.WHEEL_DEFAULTS.slotBot.toFixed(1), '13.8');
});

test('the page: classic scripts, viewport, no network, reduced motion honoured, no flashing', () => {
  assert.ok(HTML.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
  assert.ok(!/type="module"/.test(HTML));
  for (const [name, src] of [['index.html', HTML], ['app.js', APP], ['style.css', CSS], ['core.js', CORE]]) {
    assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(src.replace(/<!--.*?-->/gs, '')), name + ' has no network address');
    assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/.test(src), name + ' makes no requests');
  }
  assert.ok(CSS.includes('prefers-reduced-motion') && APP.includes('prefers-reduced-motion'));
  // nothing blinks: no CSS animation, and the only timed redraw is requestAnimationFrame moving wheels, never a colour change
  assert.ok(!/@keyframes|animation:/.test(CSS.replace(/animation: none !important;/g, '')));
  assert.ok(!/setInterval/.test(APP));
});

test('the folder is under the size budget', () => {
  let total = 0;
  for (const f of fs.readdirSync(HERE)) total += fs.statSync(path.join(HERE, f)).size;
  assert.ok(total < 450 * 1024, 'folder is ' + total + ' bytes');
});
