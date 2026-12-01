// Longer ensemble: every pair of players, both seats, seeded whole games, with exact values beside.
// Run from the repo root:  node ideas/81-cradle-row/ensemble.mjs [games-per-pairing, default 40000]
// Takes about a minute. Prints a Markdown table; the README quotes its output.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('./cradle.js');

const N = Number(process.argv[2]) || 40000;
const cfg = C.DEFAULT;
const table = C.solver(cfg);
table.value(C.start(cfg));
const NAMES = ['random', 'greedy', 'careful', 'perfect'];
const pct = (x) => (100 * x).toFixed(1);

console.log(`Cradle Row ensemble: ${N} seeded games per pairing, first seat's win rate (draws impossible here), Wilson 95% interval, exact value from policy evaluation\n`);
console.log('| first seat \\ second seat | ' + NAMES.join(' | ') + ' |');
console.log('|---|' + NAMES.map(() => '---').join('|') + '|');
let seed = 1;
const lens = [];
const rows = {};
for (const a of NAMES) {
  const cells = [];
  for (const b of NAMES) {
    const rand = C.rng(seed++ * 7919);
    let w = 0, plies = 0;
    for (let g = 0; g < N; g++) {
      const r = C.play(cfg, a, b, rand, table);
      if (r.winner === 0) w++;
      plies += r.plies;
    }
    const ci = C.wilson(w, N, 1.96);
    const ex = C.matchExact(cfg, a, b, undefined, table);
    lens.push(plies / N);
    const inside = ex >= ci.lo && ex <= ci.hi;
    rows[a + ' v ' + b] = { p: ci.p, lo: ci.lo, hi: ci.hi, ex, inside };
    cells.push(`${pct(ci.p)}% [${pct(ci.lo)}, ${pct(ci.hi)}] (exact ${pct(ex)}%)${inside ? '' : ' *'}`);
  }
  console.log(`| ${a} | ${cells.join(' | ')} |`);
}
const out = Object.values(rows).filter((r) => !r.inside).length;
console.log(`\nExact value outside its 95% interval: ${out} of 16 (about 0.8 expected by chance; cells marked * above).`);
console.log(`Mean game length over all pairings: ${(lens.reduce((x, y) => x + y) / lens.length).toFixed(1)} flicks.`);

// Seat-swapped pairs: the same two players play twice, once in each seat. Exact chance each wins both, one, none.
console.log('\nA match is two games, each player taking each seat once (exact):');
console.log('| player X vs player Y | X wins both | split | Y wins both |');
console.log('|---|---|---|---|');
for (const [x, y] of [['perfect', 'perfect'], ['perfect', 'greedy'], ['perfect', 'random'], ['greedy', 'random'], ['careful', 'greedy']]) {
  const xFirst = C.matchExact(cfg, x, y, undefined, table);       // X in seat 1
  const yFirst = 1 - C.matchExact(cfg, y, x, undefined, table);   // X in seat 2: P(X wins) = 1 - P(Y wins as first)
  const both = xFirst * yFirst, none = (1 - xFirst) * (1 - yFirst);
  console.log(`| ${x} vs ${y} | ${pct(both)}% | ${pct(1 - both - none)}% | ${pct(none)}% |`);
}
