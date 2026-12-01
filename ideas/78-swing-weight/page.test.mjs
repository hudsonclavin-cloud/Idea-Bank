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

test('the ensemble figures quoted in the README (5,000 printed sets, seed 2; six and seven worlds, 2,000 sets, seed 3)', () => {
  const set = S.designSet(['ganymede', 'earth', 'mars', 'moon'], { D: 52, d: 10 });
  const e = S.ensemble(set, 5000, 2);
  assert.deepEqual(e.pairs.map((p) => pct(p.share)), ['100.00%', '100.00%', '99.98%']);
  assert.deepEqual(e.pairs.map((p) => (100 * p.gapMin).toFixed(2)), ['0.12', '1.32', '-0.02']);
  const ny = S.ensemble(set, 5000, 2, Object.assign({}, S.PRINT_SPREAD, { yaw: 0 }));
  assert.deepEqual(ny.pairs.map((p) => pct(p.share)), ['100.00%', '100.00%', '100.00%']);
  assert.deepEqual(ny.pairs.map((p) => (100 * p.gapMin).toFixed(2)), ['0.56', '1.83', '1.32']);
  assert.ok(CLAIMS.includes('100.00% (Ganymede below Earth), 100.00% (Earth below Mars) and 99.98% (Mars below the Moon)'));
  assert.ok(CLAIMS.includes('+0.12%, +1.32% and −0.02%') && CLAIMS.includes('+0.56%, +1.83%, +1.32%'));
  const six = S.designSet(['ganymede', 'earth', 'titan', 'callisto', 'mars', 'moon'], { D: 52, d: 10 });
  const e6 = S.ensemble(six, 2000, 3);
  assert.deepEqual(e6.pairs.map((p) => (100 * p.share).toFixed(1)), ['100.0', '98.5', '99.2', '91.8', '100.0']);
  assert.ok(CLAIMS.includes('Earth below Titan 98.5% of the time, Titan below Callisto 99.2% and Callisto below Mars 91.8%'));
  const seven = S.designSet(['ganymede', 'earth', 'mercury', 'titan', 'callisto', 'mars', 'moon'], { D: 52, d: 10 });
  const e7 = S.ensemble(seven, 2000, 3);
  assert.equal(Math.round(100 * e7.pairs[1].share), 69);
  assert.ok(CLAIMS.includes('survives only 69% of the time') && CLAIMS.includes('0.46 standard errors'));
  assert.equal(S.separation(S.BODY.mercury, S.BODY.earth).toFixed(2), '0.46');
});

test('the knife-height sweep quoted in the README', () => {
  const rows = [6, 7, 8, 9, 10].map((d) => {
    const set = S.designSet(['ganymede', 'earth', 'mars', 'moon'], { D: 52, d });
    return S.ensemble(set, 5000, 2).pairs.map((p) => 100 * p.share);
  });
  assert.deepEqual(rows.map((r) => r[0].toFixed(1)), ['95.0', '98.1', '99.6', '99.9', '100.0']);
  assert.equal(rows[3][0].toFixed(2), '99.94');
  assert.deepEqual(rows.map((r) => r[1].toFixed(1)), ['99.7', '99.9', '100.0', '100.0', '100.0']);
  assert.deepEqual(rows.map((r) => r[2].toFixed(2)), ['98.70', '99.62', '99.92', '99.98', '99.98']);
  assert.ok(CLAIMS.includes('95.0% of the time at a 6 mm knife height, 98.1% at 7, 99.6% at 8, 99.94% at 9 and 100.00% at 10'));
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
