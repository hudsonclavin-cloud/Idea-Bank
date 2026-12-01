// Regenerates default.stl from the page's own code:  node build.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const Boom = createRequire(import.meta.url)('./boom.js');
const kit = Boom.kit({});
fs.writeFileSync(path.join(here, 'default.stl'), Boom.toSTL(kit.mesh));
console.log('default.stl:', kit.mesh.t.length, 'triangles');
