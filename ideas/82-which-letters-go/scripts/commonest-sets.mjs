// How special is "nothing beats the vowels"? For each k from 1 to 26, take the k commonest letters of the
// bundled list (k = 1 is e; the six commonest are aehnot; ...) and run the same exhaustive search for a set that
// saves at least as many characters and loses strictly fewer bits. Prints one row per k.
//   node scripts/commonest-sets.mjs            all 26 rows, about three minutes
//   node scripts/commonest-sets.mjs 7 8 9      only those rows
// (The tests re-check the cheap rows, and every beaten row by an explicit beating set.)
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const L = require(path.join(root, 'letters.js'));
const entries = L.parseLexicon(require(path.join(root, 'lexicon.js')).text);
const tot = L.totals(entries);
const order = [...Array(26).keys()].sort((a, b) => tot.charCounts[b] - tot.charCounts[a] || a - b);
const ks = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [...Array(26).keys()].map((i) => i + 1);
console.log('k  letters                      saved   bits lost  sets beating it (scored)  cheapest set that saves as much');
let unbeaten = 0, beaten = 0;
for (const k of ks) {
  const mask = order.slice(0, k).reduce((a, j) => a | (1 << j), 0);
  const v = L.scoreExact(entries, mask);
  const r = L.searchBeating(entries, mask);
  let best = '';
  if (r.dominators.length) { const b = L.minLossAtLeast(entries, v.savedChars, { upper: mask }); best = `${b.letters} loses ${b.bitsLost.toFixed(3)}`; beaten++; } else unbeaten++;
  console.log(`${String(k).padStart(2)} ${L.fromMask(mask).padEnd(26)} ${(100 * v.saved).toFixed(1).padStart(6)}% ${v.bitsLost.toFixed(3).padStart(9)}  ${String(r.dominators.length).padStart(6)} (${r.visited})  ${best}`);
}
console.log(`unbeaten: ${unbeaten}, beaten: ${beaten}`);
