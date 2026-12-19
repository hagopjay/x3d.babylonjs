// Builds public/zoo/: one small X3D scene per node, taken from the x3d.loom bridge fixtures (the scenes every node was
// checked against X_ITE with), plus index.json with the node's component, its Babylon bridge status and the bridge note.
//   node tools/build-zoo.mjs [path/to/x3d.loom]      (or X3D_LOOM=...)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const HERE = path.resolve(import.meta.dirname, '..');
const LOOM = path.resolve(process.env.X3D_LOOM || process.argv[2] || path.join(HERE, '..', 'x3d.loom'));
const SHARED_FX = path.join(LOOM, 'x3d.webgpu', 'bridge', 'fixtures');
const NODES = JSON.parse(fs.readFileSync(path.join(LOOM, 'x3d.webgpu', 'bridge', 'NODES.json'), 'utf8')).nodes;
const OUT = path.join(HERE, 'public', 'zoo');
const MAX = 256 * 1024;

const sandbox = { window: {}, globalThis: {} };
vm.runInNewContext(fs.readFileSync(path.join(HERE, 'src', 'engine', 'x3d-catalogue.js'), 'utf8'), sandbox);
const CAT = sandbox.window.X3DCAT || sandbox.globalThis.X3DCAT || sandbox.X3DCAT;

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const entries = [];
const seen = new Set();
for (const [dir, source] of [[SHARED_FX, 'babylon']]) {
  if (!fs.existsSync(dir)) { console.warn('missing', dir); continue; }
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.x3d')).sort()) {
    if (seen.has(f)) continue;
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    if (text.length > MAX) continue;
    if (/url="(?!data:|#|ecmascript:|javascript:)[^"]*\.(png|jpe?g|gif|mp3|wav|ogg|webm|mp4|x3d|ttf|woff2?)"/i.test(text)) continue; // only self-contained scenes ship
    seen.add(f);
    const base = f.replace(/\.x3d$/, '');
    let spec = {};
    try { spec = JSON.parse(fs.readFileSync(path.join(dir, base + '.test.json'), 'utf8')); } catch { /* no spec */ }
    const node = spec.node && CAT.nodes[spec.node] ? spec.node : CAT.nodes[base] ? base : (base.match(/^[A-Z][A-Za-z0-9]+/) || [base])[0];
    const c = CAT.nodes[node];
    const n = NODES[node] || {};
    const desc = (/<meta name="description" content="([^"]*)"/.exec(text) || [])[1] || spec.note || '';
    fs.writeFileSync(path.join(OUT, f), text);
    entries.push({
      file: f,
      title: base,
      node,
      component: c ? c.component : 'Other',
      level: c ? c.level : null,
      status: n.status || 'reader',
      scripts: /<Script\b/.test(text),
      mode: spec.mode || 'scene',
      description: desc.replace(/&quot;/g, '"').replace(/&amp;/g, '&').slice(0, 280),
      source,
      bytes: text.length,
    });
  }
}
entries.sort((a, b) => a.component.localeCompare(b.component) || a.title.localeCompare(b.title));
const loomRev = (() => { try { return fs.readFileSync(path.join(LOOM, '.git', 'HEAD'), 'utf8').trim(); } catch { return ''; } })();
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ generated: 'tools/build-zoo.mjs', loom: loomRev, count: entries.length, entries }, null, 1));
console.log(`zoo: ${entries.length} scenes, ${(entries.reduce((a, e) => a + e.bytes, 0) / 1024).toFixed(0)} KB -> ${path.relative(HERE, OUT)}`);
