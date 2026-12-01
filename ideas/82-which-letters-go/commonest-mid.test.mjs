// The three slowest rows of the commonest-letters sweep (see commonest.test.mjs): the 7, 8 and 9 commonest letters
// (aehinot, aehinost, aehinorst) are unbeaten. Each search takes 10 to 15 seconds, so they live in their own file.
// Run: node --test ideas/82-which-letters-go/commonest-mid.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('./letters.js');
const entries = L.parseLexicon(require('./lexicon.js').text);
const tot = L.totals(entries);
const order = [...Array(26).keys()].sort((a, b) => tot.charCounts[b] - tot.charCounts[a] || a - b);
for (const k of [7, 8, 9]) {
  test(`the ${k} commonest letters are unbeaten: no set of all 2^26 saves as much and loses fewer bits`, () => {
    const mask = order.slice(0, k).reduce((a, j) => a | (1 << j), 0);
    const r = L.searchBeating(entries, mask);
    assert.ok(r.done);
    assert.equal(r.dominators.length, 0, L.fromMask(mask));
  });
}
