// The headline claim, run in full: no set of the 2^26 saves as many characters as the vowels and loses fewer bits.
// (Split out of letters.test.mjs so the test files can run side by side.) Run: node --test ideas/82-which-letters-go/headline.test.mjs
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

test('NO set of letters, of all 2^26, saves at least as many characters as the vowels and loses fewer bits', () => {
  // run with the plain string scorer, so that the result does not depend on the hashed one (about 20 s)
  const r = L.searchBeating(entries, 'aeiou', { score: (mask) => L.scoreExact(entries, mask) });
  assert.equal(r.dominators.length, 0);
  assert.equal(r.visited, 7622);
  assert.ok(r.done);
  // The pruned search is only as good as its two rules. Check them from the outside: no random set that
  // saves as much, and no neighbour of the vowels (one letter added, dropped or swapped), beats the vowels.
  const target = vowelsScore;
  const rnd = mulberry32(2024);
  let checked = 0;
  while (checked < 600) {
    const p = 0.15 + 0.5 * rnd();
    let mask = 0;
    for (let k = 0; k < 26; k++) if (rnd() < p) mask |= 1 << k;
    const chars = [...Array(26).keys()].reduce((s, k) => s + (((mask >> k) & 1) ? tot.charCounts[k] : 0), 0);
    if (chars < target.savedChars) continue;
    checked++;
    assert.ok(score(mask).bitsLost >= target.bitsLost - 1e-9, L.fromMask(mask));
  }
  const v = L.toMask('aeiou');
  for (let a = 0; a < 26; a++) {
    for (const m of [v ^ (1 << a)]) { if (score(m).savedChars >= target.savedChars) assert.ok(score(m).bitsLost >= target.bitsLost - 1e-9, 'flip ' + a); }
    for (let b = 0; b < 26; b++) {
      if (a === b || !((v >> a) & 1) || ((v >> b) & 1)) continue;
      const m = (v ^ (1 << a)) | (1 << b);
      if (score(m).savedChars >= target.savedChars) assert.ok(score(m).bitsLost >= target.bitsLost - 1e-9, 'swap ' + L.fromMask(m));
    }
  }
});

