// Writes baseline.json: what an audit run was made against (the outside review asked for this before any claim).
// Records the commit and working-tree state, dependency versions, the X3DUOM catalogue hash, the engine files'
// hashes, the fidelity catalogue's status counts and the test inventory. It does not run the tests: run
// `npm test` and `npm run test:e2e` after it, and keep their output next to this file.
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const sh = (c) => { try { return execSync(c, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const sha = (f) => createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const ver = (m) => { try { return JSON.parse(fs.readFileSync(path.join(root, 'node_modules', m, 'package.json'), 'utf8')).version; } catch { return null; } };

const core = fs.readFileSync(path.join(root, 'src/engine/x3d-babylon-core.js'), 'utf8');
const i = core.indexOf('R.bridge.fidelityCatalog = ');
const fid = i >= 0 ? new Function('return ' + core.slice(i + 27, core.indexOf('\n', i)).replace(/;\s*$/, ''))() : {};
const counts = {};
for (const v of Object.values(fid)) counts[v.status] = (counts[v.status] || 0) + 1;
const cat = fs.readFileSync(path.join(root, 'src/engine/x3d-catalogue.js'), 'utf8').match(/"meta":(\{[^}]*\})/);

const tests = (dir, re) => fs.readdirSync(path.join(root, dir)).filter((f) => re.test(f)).map((f) => {
  const t = fs.readFileSync(path.join(root, dir, f), 'utf8');
  return { file: dir + '/' + f, tests: (t.match(/^\s*(it|test)\(/gm) || []).length };
});
const zoo = path.join(root, 'public/zoo/index.json');

const out = {
  made: new Date().toISOString(),
  commit: sh('git rev-parse HEAD'),
  dirty: (sh('git status --porcelain') || '').split('\n').filter(Boolean).length,
  node: process.version,
  versions: { app: pkg.version, babylon: ver('babylonjs'), vite: ver('vite'), vitest: ver('vitest'), playwright: ver('@playwright/test'), electron: ver('electron') },
  catalogue: cat ? JSON.parse(cat[1]) : null,
  engine: Object.fromEntries(fs.readdirSync(path.join(root, 'src/engine')).filter((f) => f.endsWith('.js')).map((f) => [f, sha('src/engine/' + f)])),
  fidelityCatalogue: { nodes: Object.keys(fid).length, ...counts, note: 'per-node status carried from x3d.loom (X3DUOM 4.0 inventory); a status is evidence for its fixture, not conformance' },
  zooScenes: fs.existsSync(zoo) ? JSON.parse(fs.readFileSync(zoo, 'utf8')).entries.length : 0,
  tests: { unit: tests('tests/unit', /\.test\.ts$/), e2e: tests('tests/e2e', /\.spec\.ts$/) },
  environment: 'tests run on Chromium + SwiftShader (software WebGL); no real-GPU timing is claimed',
};
fs.writeFileSync(path.join(root, 'baseline.json'), JSON.stringify(out, null, 2) + '\n');
console.log('baseline.json:', out.commit?.slice(0, 7), out.dirty ? `(${out.dirty} uncommitted)` : '', out.fidelityCatalogue);
