// Copies the single-file build to x3d-babylonjs.html at the repo root's dist-single/ and reports its size.
import fs from 'node:fs';
import path from 'node:path';
const dir = path.resolve(import.meta.dirname, '..', 'dist-single');
const src = path.join(dir, 'index.html');
const dst = path.join(dir, 'x3d-babylonjs.html');
// the favicon is a separate file in the normal build; from disk it would 404, so inline it
const fav = path.resolve(import.meta.dirname, '..', 'public', 'favicon.svg');
let html = fs.readFileSync(src, 'utf8');
if (fs.existsSync(fav)) html = html.replace('href="./favicon.svg"', `href="data:image/svg+xml;base64,${fs.readFileSync(fav).toString('base64')}"`);
fs.writeFileSync(dst, html);
console.log(`single file: ${path.relative(process.cwd(), dst)} (${(fs.statSync(dst).size / 1024 / 1024).toFixed(2)} MB)`);
