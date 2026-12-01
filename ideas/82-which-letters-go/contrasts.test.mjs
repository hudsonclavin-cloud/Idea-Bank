// The two contrasts: vowels-and-y and the six commonest letters are beaten, and by which sets.
// (Split out of letters.test.mjs so the test files can run side by side.) Run: node --test ideas/82-which-letters-go/contrasts.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('./letters.js');
const LEX = require('./lexicon.js');
const entries = L.parseLexicon(LEX.text);
const tot = L.totals(entries);
const score = L.makeScorer(entries);
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} ${a} vs ${b}`);
const vowelsScore = L.scoreExact(entries, 'aeiou');

test('being unbeaten is not automatic: adding y to the vowels is beaten by 98 sets; the six commonest letters are beaten too, but only slightly', () => {
  const y = L.searchBeating(entries, 'aeiouy');
  assert.equal(y.dominators.length, 98);
  const best = L.minLossAtLeast(entries, L.scoreExact(entries, 'aeiouy').savedChars, { score, upper: 'aeiouy' });
  assert.equal(best.letters, 'aceiou');
  near(best.bitsLost, 0.7883, 5e-5);
  // "saves slightly more", not "saves the same": 40.3% against 40.2%
  const ac = L.scoreExact(entries, 'aceiou'), ay = L.scoreExact(entries, 'aeiouy');
  assert.ok(ac.savedChars > ay.savedChars, 'aceiou saves more characters than aeiouy');
  assert.equal((100 * ac.saved).toFixed(1), '40.3');
  assert.equal((100 * ay.saved).toFixed(1), '40.2');
  near(L.scoreExact(entries, 'aeiouy').bitsLost, 0.8608, 5e-5);
  const six = order6();
  assert.equal(L.fromMask(six), 'aehnot');
  const sx = L.scoreExact(entries, six);
  near(sx.saved, 0.5141, 5e-5); near(sx.bitsLost, 1.5772, 5e-5);
  const bx = L.minLossAtLeast(entries, sx.savedChars, { score, upper: six });
  assert.equal(bx.letters, 'aehioqtz');
  near(bx.bitsLost, 1.5507, 5e-5);   // 0.03 bits better: close to the floor but not on it
});
function order6() {
  const order = [...Array(26).keys()].sort((a, b) => tot.charCounts[b] - tot.charCounts[a] || a - b);
  return order.slice(0, 6).reduce((a, k) => a | (1 << k), 0);
}

