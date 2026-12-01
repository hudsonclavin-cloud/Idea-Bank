// Is "no set of letters beats the vowels" an accident of the bundled list? This rebuilds lists from the same
// eight books in other sizes and from parts of them (ten of the rows, which are cuts of one corpus and so not
// independent of each other), and from other texts of the NLTK Gutenberg corpus that the bundled list does not
// use (the Bible, three Shakespeare plays, Whitman, Milton, Blake, Alice), and runs the exhaustive search on each.
//   node scripts/robustness.mjs /path/to/nltk_data/corpora/gutenberg [filter]
// It needs the full texts (not bundled), and takes a few minutes. The optional filter is a regular expression
// on the list's name, to run only some rows (the output is the same, row by row).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const L = require(path.join(root, 'letters.js'));
const dir = process.argv[2];
if (!dir) { console.error('usage: node scripts/robustness.mjs <gutenberg dir> [filter]'); process.exit(1); }
const filter = process.argv[3] ? new RegExp(process.argv[3]) : null;
function count(books) {
  const m = new Map();
  for (const b of books) {
    const t = fs.readFileSync(path.join(dir, b + '.txt'), 'utf8').toLowerCase().replace(/[‘’]/g, "'");
    for (const x of t.matchAll(/[a-z]+(?:'[a-z]+)*/g)) { if (x[0].includes("'")) continue; m.set(x[0], (m.get(x[0]) || 0) + 1); }
  }
  return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}
const ALL = ['austen-emma', 'austen-persuasion', 'austen-sense', 'chesterton-ball', 'chesterton-brown', 'chesterton-thursday', 'melville-moby_dick', 'edgeworth-parents'];
const variants = [];
const all = count(ALL);
for (const n of [1000, 2000, 4000, 6000, 10000, 15000]) variants.push([`all 8 books, top ${n}`, all.slice(0, n)]);
variants.push(['Austen (3 books), top 6000', count(ALL.slice(0, 3)).slice(0, 6000)]);
variants.push(['Chesterton (3 books), top 6000', count(ALL.slice(3, 6)).slice(0, 6000)]);
variants.push(['Moby-Dick alone, top 6000', count([ALL[6]]).slice(0, 6000)]);
variants.push(['Edgeworth alone, top 6000', count([ALL[7]]).slice(0, 6000)]);
// Other texts: none of these is among the eight bundled books. (The two children's books in the NLTK collection are
// left out on purpose: see the README's note on Bryant.)
const OTHER = ['bible-kjv', 'shakespeare-caesar', 'shakespeare-hamlet', 'shakespeare-macbeth', 'whitman-leaves', 'milton-paradise', 'blake-poems', 'carroll-alice'];
variants.push(['Whitman + Milton + Blake + Alice, top 6000 (other books entirely)', count(['whitman-leaves', 'milton-paradise', 'blake-poems', 'carroll-alice']).slice(0, 6000)]);
variants.push(['Bible (King James), top 6000', count(['bible-kjv']).slice(0, 6000)]);
variants.push(['Shakespeare (Caesar, Hamlet, Macbeth), top 6000', count(OTHER.slice(1, 4)).slice(0, 6000)]);
variants.push(['Whitman alone, top 6000', count(['whitman-leaves']).slice(0, 6000)]);
variants.push(['Milton alone, top 6000', count(['milton-paradise']).slice(0, 6000)]);
variants.push(['Alice alone, top 6000', count(['carroll-alice']).slice(0, 6000)]);
variants.push(['Bible, Shakespeare, Whitman, Milton, Blake, Alice pooled, top 6000', count(OTHER).slice(0, 6000)]);
console.log('list                                                        words  saved   bits  of H   right  sets beating vowels (scored)  cheapest set that saves as much');
for (const [name, list] of variants) {
  if (filter && !filter.test(name)) continue;
  const entries = list.map(([w, c]) => ({ w, c }));
  const tot = L.totals(entries), v = L.scoreExact(entries, 'aeiou');
  const t0 = Date.now(), r = L.searchBeating(entries, 'aeiou');
  let best = '';
  if (r.dominators.length) {
    const b = L.minLossAtLeast(entries, v.savedChars, { upper: 'aeiou' });
    best = `${b.letters} saves ${(100 * b.savedChars / tot.charTotal).toFixed(1)}%, loses ${b.bitsLost.toFixed(3)} (vowels ${v.bitsLost.toFixed(3)}; ${(v.bitsLost - b.bitsLost).toFixed(3)} bits, ${(100 * (v.bitsLost - b.bitsLost) / v.bitsLost).toFixed(0)}% of the vowels' cost)`;
  }
  console.log(`${name.padEnd(60)}${String(entries.length).padStart(5)} ${(100 * v.saved).toFixed(1).padStart(6)}% ${v.bitsLost.toFixed(3).padStart(6)} ${tot.H.toFixed(2).padStart(5)} ${(100 * v.right).toFixed(1).padStart(6)}%  ${String(r.dominators.length).padStart(4)} (${r.visited}) ${((Date.now() - t0) / 1000).toFixed(0)}s  ${best}`);
}
