import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const LOOM = path.resolve(process.env.X3D_LOOM || process.argv[2] || path.join(import.meta.dirname, '..', '..', 'x3d.loom'));
const OUT = path.resolve(import.meta.dirname, '..', 'src', 'engine');
fs.mkdirSync(OUT, { recursive: true });

// 1. Core Babylon + X3D bridge bundle (exact bundle.js('body') pipeline from x3d.loom/x3d.webgpu)
const bundleFn = require(path.join(LOOM, 'x3d.webgpu', 'bridge', 'tools', 'bundle.js'));
const bodyBundle = bundleFn('body');
fs.writeFileSync(path.join(OUT, 'x3d-babylon-core.js'), '// Extracted deterministically from x3d.loom/x3d.webgpu\n' + bodyBundle, 'utf8');

// 2. X3D 4.1 Catalogue, Canonical X3D 4.0/4.1 Writer, and Babylon Scene Walker from x3d.export
const expSrc = path.join(LOOM, 'x3d.export', 'src');
for (const [srcName, dstName, globalName] of [
  ['catalogue.js', 'x3d-catalogue.js', 'X3DCAT'],
  ['writer.js', 'x3d-writer.js', 'X3DWriter'],
  ['walk-babylon.js', 'x3d-walk-babylon.js', 'X3DWalkBabylon'],
]) {
  let code = fs.readFileSync(path.join(expSrc, srcName), 'utf8');
  if (srcName === 'writer.js') {
    code = code
      .replace(
        "const CAT = (typeof module !== 'undefined' && module.exports) ? require('./catalogue.js') : G.X3DCAT;",
        "const CAT = G.X3DCAT;"
      )
      .replace(
        "const FLOAT = /^(SF|MF)(Float|Vec2f|Vec3f|Vec4f|Color|ColorRGBA|Rotation|Matrix3f|Matrix4f)$/;",
        "const FLOAT = /^(SF|MF)(Float|Vec2f|Vec3f|Vec4f|Color|ColorRGBA|Rotation|Quaternion|Matrix3f|Matrix4f)$/;"
      );
  }
  code = code.replace(
    /if\s*\(typeof module\s*!==\s*['"]undefined['"]\s*&&\s*module\.exports\)\s*module\.exports\s*=\s*(\w+);\s*else\s*G\.\w+\s*=\s*\1;/,
    `G.${globalName} = $1;`
  );
  fs.writeFileSync(path.join(OUT, dstName), '// Extracted from x3d.loom/x3d.export/src/' + srcName + '\n' + code, 'utf8');
}

console.log('Extracted engine files into', OUT);
for (const f of fs.readdirSync(OUT).sort()) {
  console.log(' ', f, fs.statSync(path.join(OUT, f)).size, 'bytes');
}
