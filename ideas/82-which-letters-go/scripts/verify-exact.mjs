// Runs the full exhaustive search for the vowels with the plain string scorer (scoreExact) in place of the
// fast hashed one, so that the result does not depend on the hash. Takes about a minute.
//   node scripts/verify-exact.mjs
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const L = require(path.join(root, 'letters.js'));
const entries = L.parseLexicon(require(path.join(root, 'lexicon.js')).text);
const t0 = Date.now();
const r = L.searchBeating(entries, 'aeiou', { score: (mask) => L.scoreExact(entries, mask) });
console.log(`plain scorer: sets that save at least as many characters as aeiou and lose fewer bits: ${r.dominators.length}; sets scored: ${r.visited}; ${((Date.now() - t0) / 1000).toFixed(0)} s`);
