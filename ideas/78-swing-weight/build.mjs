// Writes the committed STL files from the same code the page uses.
//   default.stl  the Earth wheel of the default set (52 mm, knife edge 10 mm above the centre of mass)
//   blade.stl    the knife blade for the default four-body set
//   stand.stl    one stand (print two)
//   coupon.stl   three slits to try the blade in, and a short blade
// Usage, from the repository root: node ideas/78-swing-weight/build.mjs
// swing.test.mjs regenerates all four and checks they are byte-identical to the committed files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const S = createRequire(import.meta.url)('./core.js');

export const DEFAULT_IDS = ['ganymede', 'earth', 'mars', 'moon'];
export function defaultFiles() {
  const kit = S.kitParts(DEFAULT_IDS, { D: 52, d: 10 });
  const byName = Object.fromEntries(kit.parts.map((p) => [p.name, p]));
  const cp = S.couponMeshes();
  return {
    'default.stl': Buffer.from(S.stl(byName['wheel-earth'].mesh, byName['wheel-earth'].label)),
    'blade.stl': Buffer.from(S.stl(byName['blade'].mesh, byName['blade'].label)),
    'stand.stl': Buffer.from(S.stl(byName['stand'].mesh, byName['stand'].label)),
    'coupon.stl': Buffer.from(S.stl(cp.mesh, 'Swing Weight coupon: slits for the blade at 0.1, 0.2, 0.3 mm a side')),
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const [name, bytes] of Object.entries(defaultFiles())) fs.writeFileSync(path.join(HERE, name), bytes);
  console.log('wrote default.stl, blade.stl, stand.stl, coupon.stl');
}
