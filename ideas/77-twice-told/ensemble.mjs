#!/usr/bin/env node
// The long ensembles behind the numbers in README.md and the reference marks on the page.
// Deterministic: town i of every row has seed i (1, 2, 3, …), so re-running reproduces
// results.js byte for byte, and results.test.mjs re-runs the quick rows to check it.
//
// Usage, from the repo root:   node ideas/77-twice-told/ensemble.mjs            (about 11 minutes)
//                              node ideas/77-twice-told/ensemble.mjs --print    (table only, from results.js)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const T = require('./twicetold.js');

// How many towns per size. Bigger towns take longer, so fewer of them.
const towns = (L, base) => (L >= 1024 ? 400 : L >= 512 ? 400 : L >= 256 ? Math.min(base, 1000) : L >= 128 ? Math.min(base, 2000) : base);

export const PLAN = [
  { key: 'plain', label: 'grid, four neighbours, edges', opts: {}, sizes: [8, 16, 32, 64, 128, 256, 512, 1024], base: 4000 },
  { key: 'wrap', label: 'grid with no edges (wrapped)', opts: { wrap: true }, sizes: [8, 16, 32, 64, 128, 256], base: 1000 },
  { key: 'ties002', label: '2% of links rewired', opts: { ties: 0.02 }, sizes: [16, 32, 64, 128, 256, 512, 1024], base: 1000 },
  { key: 'ties010', label: '10% of links rewired', opts: { ties: 0.1 }, sizes: [16, 32, 64, 128, 256, 512], base: 1000 },
  { key: 'ties050', label: '50% of links rewired', opts: { ties: 0.5 }, sizes: [16, 32, 64, 128, 256], base: 1000 },
  { key: 'ties100', label: 'every link rewired', opts: { ties: 1 }, sizes: [16, 32, 64, 128, 256], base: 1000 },
  { key: 'ties100wrap', label: 'every link rewired, no edges', opts: { ties: 1, wrap: true }, sizes: [16, 32, 64, 128, 256], base: 1000 },
  { key: 'easy001', label: '1% believe on first telling', opts: { easy: 0.01 }, sizes: [16, 32, 64, 128, 256], base: 1000 },
  { key: 'easy005', label: '5% believe on first telling', opts: { easy: 0.05 }, sizes: [16, 32, 64, 128, 256], base: 1000 },
  { key: 'easy010', label: '10% believe on first telling', opts: { easy: 0.1 }, sizes: [16, 32, 64, 128, 256], base: 1000 },
  { key: 'easy020', label: '20% believe on first telling', opts: { easy: 0.2 }, sizes: [16, 32, 64, 128, 256], base: 1000 },
  { key: 'diag', label: 'six neighbours (diagonals), edges', opts: { wiring: 'diag' }, sizes: [16, 32, 64, 128, 256], base: 1000 },
  { key: 'diagwrap', label: 'six neighbours, no edges', opts: { wiring: 'diag', wrap: true }, sizes: [11, 12, 16, 32, 64, 128, 256], base: 1000 },
  { key: 'diagties100wrap', label: 'six neighbours, every link rewired, no edges', opts: { wiring: 'diag', wrap: true, ties: 1 }, sizes: [11, 12, 16, 32, 64, 128, 256], base: 1000 },
  { key: 'plain90', label: 'plain grid, tipped when nine in ten believe', opts: { target: 0.9 }, sizes: [16, 32, 64, 128, 256, 512, 1024], base: 1000 },
  { key: 'never001', label: '1% never believe; tipped when nine in ten of the rest do', opts: { never: 0.01, target: 0.9 }, sizes: [16, 32, 64, 128, 256, 512, 1024], base: 1000 },
  { key: 'never005', label: '5% never believe; tipped when nine in ten of the rest do', opts: { never: 0.05, target: 0.9 }, sizes: [16, 32, 64, 128, 256], base: 1000 },
  { key: 'never001all', label: '1% never believe; tipped when all of the rest do', opts: { never: 0.01 }, sizes: [16, 32, 64, 128, 256, 512], base: 1000 },
  { key: 'never001most', label: '1% never believe; tipped when 99.9% of the rest do', opts: { never: 0.01, target: 0.999 }, sizes: [16, 32, 64, 128, 256, 512], base: 1000 },
  { key: 'never001wrapall', label: '1% never believe, no edges; tipped when all of the rest do', opts: { never: 0.01, wrap: true }, sizes: [16, 32, 64, 128, 256, 512], base: 1000 },
  { key: 'need1', label: 'one neighbour is enough', opts: { need: 1 }, sizes: [16, 32, 64, 128], base: 1000 },
  { key: 'need3', label: 'three neighbours needed', opts: { need: 3 }, sizes: [16, 32, 64, 128], base: 1000 },
  { key: 'need3wrap', label: 'three neighbours needed, no edges', opts: { need: 3, wrap: true }, sizes: [16, 32, 64, 128], base: 1000 },
];

const r6 = (x) => Number(x.toFixed(6));

/** One row of results.js from a finished summary. */
export function rowOf(L, s) {
  return {
    L, n: s.n, median: r6(s.median), lo: r6(s.lo), hi: r6(s.hi),
    q10: r6(s.q10), q25: r6(s.q25), q75: r6(s.q75), q90: r6(s.q90),
    before: r6(s.before.median), before10: r6(s.before.q10), before90: r6(s.before.q90),
    dens: r6(s.density.median), densLo: r6(s.density.lo), densHi: r6(s.density.hi),
  };
}

function exactRows() {
  // Exact tipping shares for the smallest towns, by counting every possible set of first believers.
  const rows = [];
  for (const L of [2, 3, 4, 5]) {
    const c = T.exactFillCounts(L);
    rows.push({ L, counts: Array.from(c), q10: r6(T.exactQuantile(c, 0.1)), median: r6(T.exactQuantile(c, 0.5)), q90: r6(T.exactQuantile(c, 0.9)) });
  }
  return rows;
}

function centolaLike() {
  // One household and all its neighbours start as believers, on a six-neighbour town with no
  // edges, as built and after every link is rewired. 400 towns each, seeds 1..400.
  const out = [];
  for (const L of [11, 12]) {
    for (const ties of [0, 1]) {
      let sum = 0, full = 0;
      const n = 400;
      for (let seed = 1; seed <= n; seed++) {
        const town = T.buildTown({ L, wiring: 'diag', wrap: true, ties, seed });
        const c = seed % town.N;
        const seeds = [c];
        for (let j = 0; j < town.D; j++) seeds.push(town.nbr[c * town.D + j]);
        const r = T.spreadFrom(town, seeds);
        sum += r.believers / town.N;
        if (r.full) full++;
      }
      out.push({ L, households: L * L, ties, n, meanShare: r6(sum / n), full });
    }
  }
  return out;
}

/** How many of household c's neighbours can be convinced. */
export function waysIn(town, c) {
  let open = 0;
  for (let j = c * town.D, e = j + town.D; j < e; j++) { const m = town.nbr[j]; if (m >= 0 && town.need[m] !== T.NEVER) open++; }
  return open;
}

/** How many households that can be convinced have fewer than two neighbours that can be: with
 *  the rule at two, such a household can only ever believe by being a first believer itself. */
export function cutOffCount(town) {
  let n = 0;
  for (let c = 0; c < town.N; c++) if (town.need[c] !== T.NEVER && waysIn(town, c) < 2) n++;
  return n;
}

/**
 * What the "all of the rest" bar is waiting for, in towns where 1% never believe (seeds 1..n):
 *   outer            towns whose deciding household (the first believer that completes the town) is on the outer row;
 *   cutOffTowns      towns with at least one household that can only ever believe by being a first believer
 *                    (fewer than two neighbours that can be convinced: "cut off" on its own);
 *   leftMedian       households still unconvinced with one first believer fewer, median town;
 *   decidingCutOff   towns whose deciding household is itself cut off on its own;
 *   shareNoCutOff    median tipping share (of the whole town) among the n − cutOffTowns towns that have no such
 *                    household anywhere, with its 95% interval shareNoCutOffLo to shareNoCutOffHi;
 *   leftNoCutOff     households still unconvinced with one first believer fewer, median of those same towns.
 */
export function stubbornRow(L, wrap, n) {
  let outer = 0, cutOffTowns = 0, decidingCutOff = 0;
  const left = [], shareNone = [], leftNone = [];
  for (let seed = 1; seed <= n; seed++) {
    const town = T.buildTown({ L, never: 0.01, wrap, seed });
    const t = T.tipping(town, false);
    const c = town.order[t.kStar - 1], x = c % L, y = (c - x) / L;
    if (x === 0 || y === 0 || x === L - 1 || y === L - 1) outer++;
    if (waysIn(town, c) < 2) decidingCutOff++;
    left.push(town.M - t.before);
    if (cutOffCount(town) > 0) cutOffTowns++;
    else { shareNone.push(t.kStar / town.N); leftNone.push(town.M - t.before); }
  }
  left.sort((a, b) => a - b); leftNone.sort((a, b) => a - b);
  const none = shareNone.length ? T.summarise(shareNone, null, L) : null;
  return {
    L, wrap, n, outer, cutOffTowns, leftMedian: T.quantile(left, 0.5), decidingCutOff,
    shareNoCutOff: none ? r6(none.median) : null, shareNoCutOffLo: none ? r6(none.lo) : null, shareNoCutOffHi: none ? r6(none.hi) : null,
    leftNoCutOff: none ? T.quantile(leftNone, 0.5) : null,
  };
}

export const STUBBORN_PLAN = [
  [32, false, 1000], [64, false, 1000], [128, false, 1000], [256, false, 1000], [512, false, 400],
  [64, true, 1000], [128, true, 1000], [256, true, 1000], [512, true, 400],
];

function table(data) {
  const pc = (x) => (100 * x).toFixed(2);
  const lines = [];
  for (const s of data.series) {
    lines.push(`\n${s.key} — ${s.label}`);
    lines.push('     L   towns   median share %   95% interval    10%–90% of towns   believing just before   median density %  (95% interval)   density·ln L');
    for (const r of s.rows) {
      lines.push(
        `${String(r.L).padStart(6)}  ${String(r.n).padStart(6)}   ${pc(r.median).padStart(10)}      ${pc(r.lo).padStart(6)} – ${pc(r.hi).padEnd(6)}  ${pc(r.q10).padStart(6)} – ${pc(r.q90).padEnd(6)}      ${pc(r.before).padStart(6)} %          ${pc(r.dens).padStart(7)}       ${pc(r.densLo).padStart(6)} – ${pc(r.densHi).padEnd(6)}    ${(r.dens * Math.log(r.L)).toFixed(4)}`);
    }
  }
  lines.push('\nexact, by counting every set of first believers (no sampling); densities:');
  for (const r of data.exact) lines.push(`  ${r.L} × ${r.L}: median ${pc(r.median)} %, 10%–90% ${pc(r.q10)} – ${pc(r.q90)} %`);
  lines.push('\none household and all six neighbours as first believers (six-neighbour town, no edges):');
  for (const r of data.neighbourhood) lines.push(`  ${r.households} households, ${r.ties ? 'every link rewired' : 'as built'}: everyone believes in ${r.full} of ${r.n} towns; mean final share ${pc(r.meanShare)} %`);
  lines.push('\n1% never believe, tipped when all of the rest do: what the town is waiting for');
  for (const r of data.stubborn) {
    lines.push(`  ${r.L} across, ${r.wrap ? 'no edges' : 'edges'}: deciding household on the outer row in ${r.outer} of ${r.n} towns; ${r.cutOffTowns} towns have a household that can only be a first believer, and in ${r.decidingCutOff} the deciding household is one; ${r.leftMedian} households left one short (median)`);
    lines.push(`      the ${r.n - r.cutOffTowns} towns with no such household: median share ${pc(r.shareNoCutOff)} % (${pc(r.shareNoCutOffLo)} – ${pc(r.shareNoCutOffHi)}); ${r.leftNoCutOff} households left one short (median)`);
  }
  lines.push(`\nfingerprint ${data.fingerprint}`);
  return lines.join('\n');
}

function main() {
  const out = path.join(here, 'results.js');
  if (process.argv.includes('--print')) {
    console.log(table(require('./results.js')));
    return;
  }
  const data = { firstSeed: 1, fingerprint: T.fingerprint(), series: [], exact: exactRows(), neighbourhood: centolaLike(), stubborn: STUBBORN_PLAN.map(([L, wrap, n]) => stubbornRow(L, wrap, n)) };
  const t0 = Date.now();
  for (const plan of PLAN) {
    const rows = [];
    for (const L of plan.sizes) {
      const n = towns(L, plan.base);
      const s = T.runEnsemble(Object.assign({ L }, plan.opts), n, 1);
      rows.push(rowOf(L, s));
      process.stderr.write(`${plan.key} L=${L} n=${n} median ${(100 * s.median).toFixed(2)}%  (${((Date.now() - t0) / 1000).toFixed(0)} s)\n`);
    }
    data.series.push({ key: plan.key, label: plan.label, opts: plan.opts, rows });
  }
  const body = JSON.stringify(data, null, 0)
    .replace(/\{"key"/g, '\n  {"key"').replace(/\{"L"/g, '\n    {"L"');
  fs.writeFileSync(out,
    '/* Generated by ensemble.mjs. Do not edit by hand: results.test.mjs re-runs the quick rows and compares. */\n' +
    '(function (root, data) {\n  if (typeof module === \'object\' && module && module.exports) module.exports = data;\n  else root.TwiceToldResults = data;\n})(typeof globalThis !== \'undefined\' ? globalThis : this, ' + body + ');\n');
  console.log(table(data));
  console.error(`\nwrote ${path.relative(process.cwd(), out)} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
