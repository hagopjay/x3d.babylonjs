import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// SINGLE=1 builds one self-contained HTML file (opens from disk, Node Zoo and the Babylon add-ons embedded).
// The default build is a normal multi-file site (GitHub Pages, any static host): Babylon and its add-ons are served
// as separate, cacheable files from vendor/ and the add-ons load only when a feature asks for them.
const SINGLE = process.env.SINGLE === '1';
const NM = path.resolve(__dirname, 'node_modules');

/** The Babylon.js UMD files the app uses. `core` loads at start; the others on demand (see src/bridge/vendor.ts). */
export const VENDOR: Record<string, string> = {
  'babylon.js': 'babylonjs/babylon.js',
  'babylonjs.loaders.min.js': 'babylonjs-loaders/babylonjs.loaders.min.js',
  'babylonjs.serializers.min.js': 'babylonjs-serializers/babylonjs.serializers.min.js',
  'babylonjs.materials.min.js': 'babylonjs-materials/babylonjs.materials.min.js',
  'babylonjs.addons.min.js': 'babylonjs-addons/babylonjs.addons.min.js',
  'babylon.inspector-v2.bundle.js': 'babylonjs-inspector/babylon.inspector-v2.bundle.js',
};
const LAZY = Object.keys(VENDOR).filter((k) => k !== 'babylon.js');
const readVendor = (k: string) => fs.readFileSync(path.join(NM, VENDOR[k]), 'utf8');

function babylonVendor(): Plugin {
  let isBuild = false;
  const lazyId = 'virtual:babylon-vendor';
  return {
    name: 'babylon-vendor',
    configResolved(cfg) { isBuild = cfg.command === 'build'; },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /\/vendor\/([\w.-]+)$/.exec((req.url || '').split('?')[0]);
        if (!m || !VENDOR[m[1]]) return next();
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        fs.createReadStream(path.join(NM, VENDOR[m[1]])).pipe(res);
      });
    },
    resolveId: (s) => (s === lazyId ? '\0' + lazyId : null),
    load(s) {
      if (s !== '\0' + lazyId) return null;
      // Only the single-file build carries the add-ons in the bundle; elsewhere they are fetched from vendor/.
      if (!SINGLE) return 'export default null;';
      const files: Record<string, string> = {};
      for (const k of LAZY) files[k] = readVendor(k);
      return 'export default ' + JSON.stringify(files) + ';';
    },
    generateBundle() {
      if (!isBuild || SINGLE) return;
      for (const k of Object.keys(VENDOR)) this.emitFile({ type: 'asset', fileName: 'vendor/' + k, source: readVendor(k) });
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (isBuild && SINGLE) {
          const raw = readVendor('babylon.js').replace(/<\/script/gi, '<\\/script');
          return html.replace('<!-- BABYLON_SCRIPT -->', () => `<script>${raw}</script>`);
        }
        return html.replace('<!-- BABYLON_SCRIPT -->', '<script src="./vendor/babylon.js"></script>');
      },
    },
  };
}

function zooModule(): Plugin {
  const id = 'virtual:x3d-zoo';
  return {
    name: 'x3d-zoo',
    resolveId: (s) => (s === id ? '\0' + id : null),
    load(s) {
      if (s !== '\0' + id) return null;
      const dir = path.resolve(__dirname, 'public', 'zoo');
      if (!SINGLE || !fs.existsSync(path.join(dir, 'index.json'))) return 'export default { index: { entries: [] }, files: {} };';
      const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
      const files: Record<string, string> = {};
      for (const e of index.entries) files[e.file] = fs.readFileSync(path.join(dir, e.file), 'utf8');
      return 'export default ' + JSON.stringify({ index, files }) + ';';
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [babylonVendor(), react(), zooModule(), ...(SINGLE ? [viteSingleFile()] : [])],
  publicDir: SINGLE ? false : 'public',
  server: { host: '127.0.0.1', port: 5174 },
  build: {
    outDir: SINGLE ? 'dist-single' : 'dist',
    emptyOutDir: true,
    sourcemap: !SINGLE,
    assetsInlineLimit: SINGLE ? 100_000_000 : 4096,
    chunkSizeWarningLimit: 15_000,
  },
});
