// Tests for letters.js and the data files. Run: node --test ideas/82-which-letters-go/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('./letters.js');
const LEX = require('./lexicon.js');
const FR = require('./frontier.js');
const CLOUD = require('./cloud.js');
const PASS = require('./passages.js');

const entries = L.parseLexicon(LEX.text);
const tot = L.totals(entries);
const score = L.makeScorer(entries);

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} ${a} vs ${b}`);

// ---------- the data ----------
test('lexicon: parsed list matches its own header, is sorted, and is plain a-z words', () => {
  assert.equal(entries.length, LEX.meta.kept);
  assert.equal(entries.reduce((s, e) => s + e.c, 0), LEX.meta.keptTokens);
  for (let i = 0; i < entries.length; i++) {
    assert.match(entries[i].w, /^[a-z]+$/);
    assert.ok(Number.isInteger(entries[i].c) && entries[i].c > 0);
    if (i) assert.ok(entries[i - 1].c >= entries[i].c, 'sorted by count');
  }
  assert.equal(new Set(entries.map((e) => e.w)).size, entries.length, 'no duplicates');
  assert.equal(entries[0].w, 'the');
  assert.ok(tot.charCounts.every((c) => c > 0), 'all 26 letters occur, so the searches really cover all 2^26 sets');
  assert.ok(LEX.meta.keptTokens / LEX.meta.tokens > 0.94 && LEX.meta.keptTokens / LEX.meta.tokens < 0.95);
});

test('bundled data stays small (the brief says under about 150 KB)', async () => {
  const fs = await import('node:fs');
  const dir = new URL('.', import.meta.url).pathname;
  let bytes = 0;
  for (const f of ['lexicon.js', 'passages.js', 'frontier.js', 'cloud.js']) bytes += fs.statSync(dir + f).size;
  assert.ok(bytes < 150 * 1024, `data files are ${bytes} bytes`);
});

// ---------- the scorers agree, and the extremes are right ----------
test('empty set and full set are the two ends: nothing lost, everything lost', () => {
  const e = L.scoreExact(entries, '');
  assert.equal(e.bitsLost, 0);
  assert.equal(e.right, 1);
  assert.equal(e.saved, 0);
  assert.equal(e.classes, entries.length);
  const all = L.scoreExact(entries, L.ALPHA);
  near(all.bitsLost, tot.H, 1e-9, 'everything deleted leaves all of H(W)');
  near(all.right, entries[0].c / tot.T, 1e-12, 'only guess is the commonest word');
  assert.equal(all.classes, 1);
  near(all.saved, 1, 1e-12);
});

test('the fast hashed scorer equals the plain string scorer on 300 random sets', () => {
  const rnd = mulberry32(7);
  for (let i = 0; i < 300; i++) {
    const p = rnd();
    let mask = 0;
    for (let k = 0; k < 26; k++) if (rnd() < p) mask |= 1 << k;
    const a = L.scoreExact(entries, mask), b = score(mask);
    near(a.bitsLost, b.bitsLost, 1e-9, 'bitsLost ' + L.fromMask(mask));
    near(a.right, b.right, 1e-12, 'right');
    assert.equal(a.savedChars, b.savedChars);
    assert.equal(a.classes, b.classes);
  }
});

test('deleting more letters never lowers the doubt (the fact the search prunes on)', () => {
  const rnd = mulberry32(11);
  for (let i = 0; i < 200; i++) {
    let small = 0;
    for (let k = 0; k < 26; k++) if (rnd() < 0.2) small |= 1 << k;
    let big = small;
    for (let k = 0; k < 26; k++) if (rnd() < 0.3) big |= 1 << k;
    assert.ok(score(big).bitsLost >= score(small).bitsLost - 1e-12, `${L.fromMask(small)} -> ${L.fromMask(big)}`);
  }
});

// ---------- the search against brute force, on small lexicons ----------
function smallLexicon(seed, n) {
  const rnd = mulberry32(seed), letters = 'abcdeilnorst';   // 12 letters: 4,096 sets to enumerate
  const seen = new Map();
  while (seen.size < n) {
    let w = '';
    for (let j = 0, len = 2 + Math.floor(rnd() * 4); j < len; j++) w += letters[Math.floor(rnd() * letters.length)];
    if (!seen.has(w)) seen.set(w, 1 + Math.floor(rnd() * rnd() * 50));
  }
  return [...seen].map(([w, c]) => ({ w, c })).sort((a, b) => b.c - a.c || (a.w < b.w ? -1 : 1));
}
test('search matches brute force over every set, on four small random lexicons', () => {
  for (const seed of [1, 2, 3, 4]) {
    const lex = smallLexicon(seed, 70);
    const present = L.toMask('abcdeilnorst');
    const sc = L.makeScorer(lex), t = L.totals(lex);
    // brute force: score every subset of the 12 letters the lexicon uses
    const all = [];
    for (let m = 0; m < 4096; m++) {
      let mask = 0;
      for (let b = 0; b < 12; b++) if ((m >> b) & 1) mask |= 1 << ('abcdeilnorst'.charCodeAt(b) - 97);
      all.push(L.scoreExact(lex, mask));
    }
    // (1) cheapest set saving at least a given number of characters
    for (const frac of [0.1, 0.3, 0.5, 0.7]) {
      const need = Math.ceil(frac * t.charTotal);
      const best = Math.min(...all.filter((r) => r.savedChars >= need).map((r) => r.bitsLost));
      const got = L.minLossAtLeast(lex, need, { score: sc });
      near(got.bitsLost, best, 1e-9, `seed ${seed} need ${need}`);
      assert.ok(got.savedChars >= need);
    }
    // (2) every set that beats a target, exactly
    for (const target of ['aeio', 'nrst', 'e', 'ilnorst']) {
      const tr = L.scoreExact(lex, target);
      const want = new Set(all.filter((r) => r.savedChars >= tr.savedChars && r.bitsLost < tr.bitsLost - 1e-9).map((r) => r.mask));
      const got = L.searchBeating(lex, target, { score: sc });
      const gotSet = new Set(got.dominators.map((d) => d.mask & present));
      assert.deepEqual([...gotSet].sort((a, b) => a - b), [...want].sort((a, b) => a - b), `seed ${seed} target ${target}`);
    }
  }
});

test('the resumable search gives the same answer in slices of 3 as in one go', () => {
  const lex = smallLexicon(9, 60);
  const one = L.searchBeating(lex, 'aeio');
  const s = L.createBeatingSearch(lex, 'aeio');
  while (!s.step(3)) { /* slices */ }
  assert.deepEqual(s.result().dominators, one.dominators);
  assert.equal(s.result().visited, one.visited);
});

// ---------- the claims about the real list ----------
const vowelsScore = L.scoreExact(entries, 'aeiou');
test('the vowels: what they save and what they cost, to the figures the page and README quote', () => {
  near(tot.H, 9.1678, 5e-5);
  near(vowelsScore.saved, 0.3807, 5e-5);
  near(vowelsScore.bitsLost, 0.6579, 5e-5);
  near(vowelsScore.bitsLost / tot.H, 0.0718, 5e-5);
  near(vowelsScore.right, 0.8226, 5e-5);
  near(vowelsScore.ambiguous, 0.7140, 5e-5);
  assert.equal(vowelsScore.classes, 4834);
});

test('the other way round: delete the consonants and nearly everything is lost', () => {
  const c = L.scoreExact(entries, 'bcdfghjklmnpqrstvwxyz');
  near(c.saved, 0.6193, 5e-5);
  near(c.bitsLost, 4.5363, 5e-5);
  near(c.right, 0.2436, 5e-5);
});

// ---------- the floor table ----------
test('frontier.js: every row is a real set that really deletes that much and really loses that much', () => {
  assert.equal(FR.charTotal, tot.charTotal);
  assert.equal(FR.rows.length, 95);
  let prevLevel = 0, prevBits = -1;
  for (const [level, letters, savedChars, bitsLost] of FR.rows) {
    assert.ok(level > prevLevel); prevLevel = level;
    assert.ok(bitsLost >= prevBits - 1e-9, 'cheapest-at-least is non-decreasing'); prevBits = bitsLost;
    const r = L.scoreExact(entries, letters);
    assert.equal(r.savedChars, savedChars);
    assert.ok(savedChars >= Math.ceil(level / 100 * tot.charTotal - 1e-9), 'saves at least the level');
    near(r.bitsLost, bitsLost, 2e-6, `${level}% ${letters}`);
  }
});

test('frontier.js: three rows re-derived from scratch by the exhaustive search', () => {
  for (const level of [10, 40, 92]) {
    const row = FR.rows.find((r) => r[0] === level);
    const need = Math.ceil(level / 100 * tot.charTotal - 1e-9);
    const got = L.minLossAtLeast(entries, need, { score });
    near(got.bitsLost, row[3], 2e-6, `level ${level}`);
  }
});

test('the vowels sit on the floor: the floor row at their savings is their own loss', () => {
  // the vowels delete 38.07%, so the level below is 38%; the cheapest set at 38% or more loses no more than the vowels
  // The floor was found by a separate run of the search (scripts/make-frontier.mjs), asked only for "the cheapest
  // set that deletes at least 38% of the letters"; the set it names is the vowels.
  const row = FR.rows.find((r) => r[0] === 38);
  assert.equal(row[1], 'aeiou');
  near(row[3], vowelsScore.bitsLost, 2e-6);
  assert.equal(row[2], vowelsScore.savedChars);
});

test('cloud.js: every grey dot is a set recomputed exactly, and none lies below the floor', () => {
  assert.equal(CLOUD.rows.length, 400);
  for (const [saved, bits, mask] of CLOUD.rows) {
    const r = L.scoreExact(entries, mask);
    near(r.saved, saved, 6e-6); near(r.bitsLost, bits, 6e-6);
    let floor = 0;
    for (const row of FR.rows) { if (row[0] / 100 <= r.saved + 1e-12) floor = row[3]; else break; }
    assert.ok(r.bitsLost >= floor - 2e-6, `${L.fromMask(mask)} lies below the floor`);   // rows are rounded to 6 decimals
  }
});

// ---------- the rank correlation behind the page's ratings line ----------
test('spearman: known values, ties, and the cases where it is undefined', () => {
  assert.equal(L.spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1);
  assert.equal(L.spearman([1, 2, 3, 4, 5], [10, 20, 30, 40, 50]), 1);
  near(L.spearman([1, 2, 3, 4], [1, 3, 2, 4]), 0.8, 1e-12);                          // 1 - 6*2/(4*15)
  near(L.spearman([1, 2, 2, 4], [1, 2, 3, 4]), 4.5 / Math.sqrt(4.5 * 5), 1e-12);    // one tie: ranks 1, 2.5, 2.5, 4
  assert.equal(L.spearman([1, 1, 1], [1, 2, 3]), null);
  assert.equal(L.spearman([1, 2], [1, 2]), null);
});

// ---------- reading ----------
test('skeleton, tokenizer and candidates', () => {
  assert.equal(L.skeleton('Queen', L.toMask('aeiou')), 'Qn');
  assert.equal(L.skeleton("shan't", L.toMask('aeiou')), "shn't");
  assert.equal(L.skeleton('AEIOU', L.toMask('aeiou')), '');
  assert.deepEqual(L.tokenize("Hi, it's me.").map((t) => t.s), ['Hi', ', ', "it's", ' ', 'me', '.']);
  const idx = L.buildIndex(entries, 'aeiou');
  const c = L.candidates(idx, 'bad', 'aeiou');
  assert.equal(c.skeleton, 'bd');
  assert.ok(c.list.some((x) => x.w === 'bad') && c.list.some((x) => x.w === 'bed') && c.list.some((x) => x.w === 'bid'));
  near(c.list.reduce((s, x) => s + x.p, 0), 1, 1e-12);
  for (let i = 1; i < c.list.length; i++) assert.ok(c.list[i - 1].c >= c.list[i].c);
});

test('under the vowels, "fr" is shared by 11 listed words, for and far among them (the README quotes it)', () => {
  const idx = L.buildIndex(entries, 'aeiou');
  const fr = idx.get('fr').words.map((w) => w.w);
  assert.equal(fr.length, 11);
  for (const w of ['for', 'far', 'four', 'fire', 'fear', 'fair', 'free', 'fore']) assert.ok(fr.includes(w), w);
  // the skeleton with the most words in it
  const biggest = Math.max(...[...idx.values()].map((k) => k.words.length));
  assert.equal(biggest, 11);
});

test('passageStats counts by hand on a tiny passage', () => {
  const idx = L.buildIndex(entries, 'aeiou');
  const lexSet = new Set(entries.map((e) => e.w));
  const st = L.passageStats(idx, lexSet, "The bad dog's Oreb", 'aeiou');
  // words: The, bad, dog's, Oreb. letters: 3 + 3 + 4 + 4 = 14; vowels: e, a, o, O, e = 5
  assert.equal(st.words, 4);
  assert.equal(st.letters, 14);
  assert.equal(st.deleted, 5);
  assert.equal(st.listed, 2);            // the, bad ("dog's" has an apostrophe; "oreb" is not in the list)
});

test('passages: the six passages exist and are cut from books the list was not counted from', () => {
  assert.equal(PASS.length, 6);
  for (const p of PASS) {
    assert.ok(p.text.length > 150 && p.text.length < 800);
    assert.ok(p.by && p.title);
  }
  // the README says "about 220 to 710 characters each"
  const lens = PASS.map((p) => p.text.length);
  assert.equal(Math.min(...lens), 220);
  assert.equal(Math.max(...lens), 708);
  // none of the lexicon's source books is a source of a passage
  assert.ok(!LEX.meta.books.some((b) => /carroll|blake|milton|whitman/.test(b)));
});

test('how well the vowel-less list restores each held-out passage (the page prints these)', () => {
  const idx = L.buildIndex(entries, 'aeiou');
  const lexSet = new Set(entries.map((e) => e.w));
  const out = PASS.map((p) => { const s = L.passageStats(idx, lexSet, p.text, 'aeiou'); return [p.id, s.listed, s.right]; });
  for (const [id, listed, right] of out) assert.ok(listed > 20 && right / listed > 0.6, `${id}: ${right}/${listed}`);
});

// ---------- the README says what the code computes ----------
test('README: every figure it quotes about the list is the figure the code computes', async () => {
  const fs = await import('node:fs');
  const md = fs.readFileSync(new URL('./README.md', import.meta.url), 'utf8');
  const pct = (x, d = 1) => (100 * x).toFixed(d) + '%';
  const comma = (n) => n.toLocaleString('en-US');
  const cons = L.scoreExact(entries, 'bcdfghjklmnpqrstvwxyz');
  const idx = L.buildIndex(entries, 'aeiou');
  const lexSet = new Set(entries.map((e) => e.w));
  let listed = 0, right = 0;
  for (const p of PASS) { const s = L.passageStats(idx, lexSet, p.text, 'aeiou'); listed += s.listed; right += s.right; }
  const y = L.scoreExact(entries, 'aeiouy');
  const want = [
    pct(vowelsScore.saved), vowelsScore.bitsLost.toFixed(2), tot.H.toFixed(2), pct(vowelsScore.right), pct(vowelsScore.ambiguous),
    pct(vowelsScore.bitsLost / tot.H), pct(cons.saved), cons.bitsLost.toFixed(2), pct(cons.bitsLost / tot.H), pct(cons.right),
    `${right} of the ${listed}`, pct(right / listed), comma(LEX.meta.tokens), comma(LEX.meta.types), pct(LEX.meta.keptTokens / LEX.meta.tokens),
    comma(LEX.meta.withApostrophe), '67,108,864', y.bitsLost.toFixed(2), 'aceiou', 'aehioqtz', '7,622', '98 sets', 'its 95 rows'.replace('its ', '')
  ];
  for (const w of want) assert.ok(md.includes(w), `README does not contain "${w}"`);
  assert.equal(PASS.length, 6);
  assert.equal(entries.length, 6000);
  assert.equal(FR.rows.length, 95);
});

// ---------- the README's robustness table and what its prose says about it ----------
test('README: the robustness table is read back, and the prose about it says what the table says', async () => {
  const fs = await import('node:fs');
  const md = fs.readFileSync(new URL('./README.md', import.meta.url), 'utf8');
  const block = md.split('```').find((b) => /^\s*list\s+words\s+saved/.test(b));
  assert.ok(block, 'robustness table not found');
  const rows = block.trim().split('\n').slice(1).map((line) => {
    const m = line.match(/^(.*?)\s+(\d+)\s+([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)%\s+(\d+) \((\d+)\) \d+s\s*(.*)$/);
    assert.ok(m, 'cannot read row: ' + line);
    const gap = m[9].match(/\((?:vowels [\d.]+); ([\d.]+) bits, (\d+)% of the vowels' cost\)/);
    return { name: m[1], beating: Number(m[7]), scored: Number(m[8]), gapBits: gap ? Number(gap[1]) : 0, gapPct: gap ? Number(gap[2]) : 0, vowelsBits: Number(m[4]) };
  });
  assert.equal(rows.length, 17);
  // the bundled list's own row is the one the code computes
  const own = rows.find((r) => r.name === 'all 8 books, top 6000');
  assert.equal(own.beating, 0);
  assert.equal(own.scored, 7622);
  near(own.vowelsBits, vowelsScore.bitsLost, 5e-4, 'the table row for the bundled list');
  // the first ten rows are cuts of the eight bundled books; the other seven use other texts
  const cuts = rows.filter((r) => /^(all 8 books|Austen|Chesterton|Moby-Dick|Edgeworth)/.test(r.name));
  const other = rows.filter((r) => !cuts.includes(r));
  assert.equal(cuts.length, 10);
  assert.equal(other.length, 7);
  const unbeaten = (rs) => rs.filter((r) => r.beating === 0).length;
  assert.ok(md.includes(`unbeaten on ${unbeaten(cuts)} of the ${cuts.length} rows`), 'prose about the cuts');
  assert.ok(md.includes(`unbeaten on ${unbeaten(other)} of the ${other.length} rows`), 'prose about the other texts');
  const gaps = (rs) => rs.filter((r) => r.beating > 0).map((r) => r.gapBits);
  const lo = (rs) => Math.min(...gaps(rs)).toFixed(3), hi = (rs) => Math.max(...gaps(rs)).toFixed(3);
  assert.ok(md.includes(`${lo(cuts)} to ${hi(cuts)} bits on the cuts`), 'range of gaps on the cuts');
  assert.ok(md.includes(`${lo(other)} to ${hi(other)} bits on the other texts`), 'range of gaps on the other texts');
  assert.ok(md.includes(`the largest found is ${hi(other)} bits`));
  const worst = rows.reduce((a, r) => (r.gapPct > a.gapPct ? r : a));
  assert.ok(worst.name.startsWith('Bible (King James)'));
  assert.ok(md.includes(`the largest relative to the vowels' own cost is ${worst.gapPct}%`));
  // the claim this table replaces ("unbeaten on eight of eleven ... within 0.03 bits ... not an accident") must not come back
  assert.ok(!/not an accident of this particular list/.test(md.split('## Revision note')[0]));
  assert.ok(!/within 0\.03 bits of the best set|under 4% of their own cost/.test(md.split('## Revision note')[0]));
});
