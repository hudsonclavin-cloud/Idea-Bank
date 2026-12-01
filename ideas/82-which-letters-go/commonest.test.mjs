// Is being unbeaten special to the vowels? For each k, the k commonest letters of the bundled list are searched the
// same way. The full table is scripts/commonest-sets.mjs (about three minutes). Here: every beaten row is checked by
// an explicit set that beats it, and the unbeaten rows that take a few seconds are searched in full; the three
// slow unbeaten rows (k = 7, 8, 9) are in commonest-mid.test.mjs so that the two files run side by side.
// Run: node --test ideas/82-which-letters-go/commonest.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('./letters.js');
const LEX = require('./lexicon.js');
const entries = L.parseLexicon(LEX.text);
const tot = L.totals(entries);
const order = [...Array(26).keys()].sort((a, b) => tot.charCounts[b] - tot.charCounts[a] || a - b);
const commonest = (k) => order.slice(0, k).reduce((a, j) => a | (1 << j), 0);

// the rows scripts/commonest-sets.mjs finds beaten, each with one set that beats it (the cheapest the search found)
const BEATEN = [[2, 'et', 'eiu'], [3, 'aet', 'aeiu'], [4, 'aeot', 'aeiou'], [5, 'aehot', 'aehiou'], [6, 'aehnot', 'aehioqtz'], [10, 'adehinorst', 'aehilnoqrst']];
const UNBEATEN = [1, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26];

test('the k commonest letters are the sets the README names', () => {
  for (const [k, letters] of BEATEN) assert.equal(L.fromMask(commonest(k)), letters);
  assert.equal(L.fromMask(commonest(1)), 'e');
  assert.equal(L.fromMask(commonest(7)), 'aehinot');
  assert.equal(L.fromMask(commonest(9)), 'aehinorst');
});

test('six of the 26 commonest-letter sets are beaten: k = 2 to 6 and 10, each by a named set that saves as much and loses fewer bits', () => {
  for (const [k, , witness] of BEATEN) {
    const t = L.scoreExact(entries, commonest(k)), w = L.scoreExact(entries, witness);
    assert.ok(w.savedChars >= t.savedChars, `${witness} saves less than the ${k} commonest`);
    assert.ok(w.bitsLost < t.bitsLost - 1e-6, `${witness} does not lose fewer bits than the ${k} commonest`);
  }
  // the four commonest letters are beaten by the vowels themselves
  const aeot = L.scoreExact(entries, commonest(4)), v = L.scoreExact(entries, 'aeiou');
  assert.ok(v.savedChars > aeot.savedChars && v.bitsLost < aeot.bitsLost);
  assert.equal(BEATEN.length, 6);
});

test('the other commonest-letter sets that the search can finish in a few seconds are unbeaten (k = 1 and k = 11 to 26)', () => {
  for (const k of UNBEATEN) {
    if (k >= 7 && k <= 9) continue;   // commonest-mid.test.mjs
    const r = L.searchBeating(entries, commonest(k));
    assert.ok(r.done);
    assert.equal(r.dominators.length, 0, `the ${k} commonest letters (${L.fromMask(commonest(k))}) are beaten by ${r.dominators.length} sets`);
  }
});

test('the next frontier row below the vowels, aeinu, saves less and loses less: two points on the same floor', () => {
  const a = L.scoreExact(entries, 'aeinu'), v = L.scoreExact(entries, 'aeiou');
  assert.ok(a.savedChars < v.savedChars && a.bitsLost < v.bitsLost);
  assert.equal(((100 * a.savedChars) / tot.charTotal).toFixed(1), '37.0');
  assert.equal(a.bitsLost.toFixed(3), '0.623');
});

test('README: says what the commonest-letter sweep found', () => {
  const md = fs.readFileSync(new URL('./README.md', import.meta.url), 'utf8');
  assert.ok(md.includes(`${UNBEATEN.length} of the 26 sets`), 'README does not give the count of unbeaten commonest-letter sets');
  assert.ok(md.includes('k = 2 to 6 and k = 10'), 'README does not name the beaten k');
  assert.equal(UNBEATEN.length + BEATEN.length, 26);
  assert.ok(md.includes('scripts/commonest-sets.mjs'));
});

test('README: the commonest-letters table is read back, and it says which k are beaten', () => {
  const md = fs.readFileSync(new URL('./README.md', import.meta.url), 'utf8');
  const block = md.split('```').find((b) => /^\s*k\s+letters\s+saved/.test(b));
  assert.ok(block, 'commonest-letters table not found');
  const rows = block.trim().split('\n').slice(1).filter((l) => /^\s*\d+ /.test(l)).map((l) => {
    const m = l.match(/^\s*(\d+) (\w+)\s+([\d.]+)%\s+([\d.]+)\s+(\d+) \((\d+)\)/);
    assert.ok(m, 'cannot read row: ' + l);
    return { k: Number(m[1]), letters: m[2], saved: Number(m[3]), bits: Number(m[4]), beating: Number(m[5]) };
  });
  assert.equal(rows.length, 26);
  assert.deepEqual(rows.filter((r) => r.beating > 0).map((r) => r.k), BEATEN.map((b) => b[0]));
  assert.deepEqual(rows.filter((r) => r.beating === 0).map((r) => r.k), UNBEATEN);
  for (const r of rows) {   // each row's letters, savings and loss are what the code computes
    assert.equal(r.letters, L.fromMask(commonest(r.k)));
    const sc = L.scoreExact(entries, commonest(r.k));
    assert.equal((100 * sc.saved).toFixed(1), r.saved.toFixed(1), 'saved, k = ' + r.k);
    assert.equal(sc.bitsLost.toFixed(3), r.bits.toFixed(3), 'bits, k = ' + r.k);
  }
  assert.ok(md.includes('unbeaten: 20, beaten: 6'));
});
