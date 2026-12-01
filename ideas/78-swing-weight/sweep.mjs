// Runs tools/printcheck.py on parts made at the default and at the extremes of every setting.
//   node ideas/78-swing-weight/sweep.mjs          mesh checks on every part (about 2 minutes; the slicer is hidden from PATH)
//   node ideas/78-swing-weight/sweep.mjs --slice  also slices the default set and the two most extreme wheels
// Settings tried: wheel diameter 46, 52, 56 mm; knife edge 5, 8, 10 mm above the centre of mass; all eight worlds.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const S = createRequire(import.meta.url)('./core.js');
const slice = process.argv.includes('--slice');
const ALL = S.BODIES.map((b) => b.id);

function run(dir, withSlicer) {
  const env = Object.assign({}, process.env);
  if (!withSlicer) env.PATH = (env.PATH || '').split(':').filter((p) => !fs.existsSync(path.join(p, 'prusa-slicer'))).join(':');
  const r = spawnSync('python3', [path.join(ROOT, 'tools/printcheck.py'), dir], { encoding: 'utf8', env, timeout: 3600000 });
  return (r.stdout || '') + (r.stderr || '');
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'swing-sweep-'));
let count = 0, skipped = [];
for (const [D, d] of [[46, 5], [46, 9], [52, 8], [52, 10], [56, 5], [56, 10], [48, 10]]) {
  const set = S.designSet(ALL, { D, d });
  if (set.error) { skipped.push(`D=${D} d=${d}: ${set.error}`); continue; }
  const kit = S.kitParts(ALL.slice(0, 6), { D, d });
  for (const w of set.wheels) { fs.writeFileSync(path.join(tmp, `wheel-${w.body.id}-D${D}-d${d}.stl`), S.stl(w.mesh, 'x')); count++; }
  if (!kit.error) for (const p of kit.parts.filter((q) => q.name === 'blade' || q.name === 'stand')) { fs.writeFileSync(path.join(tmp, `${p.name}-D${D}-d${d}.stl`), S.stl(p.mesh, 'x')); count++; }
  for (const slit of [3.2, 3.6]) { fs.writeFileSync(path.join(tmp, `stand-slit${slit}-D${D}-d${d}.stl`), S.stl(S.standMesh(D / 2, d, Object.assign({}, S.RACK, { slitW: slit })), 'x')); count++; }
}
fs.writeFileSync(path.join(tmp, 'coupon.stl'), S.stl(S.couponMeshes().mesh, 'x')); count++;
const out = run(tmp, false);
const lines = out.trim().split('\n');
const fails = lines.filter((l) => /^FAIL/.test(l)), warns = lines.filter((l) => /^\s+warn:/.test(l)), errs = lines.filter((l) => /^\s+error:/.test(l));
console.log(`mesh sweep: ${count} STLs, ${fails.length} failed, ${errs.length} errors, ${warns.length} warnings`);
if (skipped.length) console.log('out of reach (no wheel set exists): ' + skipped.join('; '));
fails.concat(errs, warns).slice(0, 20).forEach((l) => console.log('  ' + l));
console.log(lines.slice(-2).join('\n'));
if (slice) {
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'swing-slice-'));
  const kit = S.kitParts(['ganymede', 'earth', 'mars', 'moon'], { D: 52, d: 10 });
  for (const p of kit.parts) fs.writeFileSync(path.join(dir2, p.name + '.stl'), S.stl(p.mesh, 'x'));
  fs.writeFileSync(path.join(dir2, 'coupon.stl'), S.stl(S.couponMeshes().mesh, 'x'));
  const ex = [['ganymede', 56, 5], ['ball', 46, 9]];
  for (const [id, D, d] of ex) { const set = S.designSet([id, 'moon'], { D, d }); if (set.error) continue; fs.writeFileSync(path.join(dir2, `extreme-${id}-D${D}-d${d}.stl`), S.stl(set.wheels[0].mesh, 'x')); }
  console.log('\nslicer run (PrusaSlicer defaults: 20% infill, 3 perimeters):');
  console.log(run(dir2, true).trim());
}
