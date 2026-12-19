import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

function babylonVendorPlugin(): Plugin {
  const babylonPath = path.resolve(import.meta.dirname, 'node_modules/babylonjs/babylon.js');
  let isBuild = false;
  return {
    name: 'babylon-vendor-inline',
    configResolved(cfg) {
      isBuild = cfg.command === 'build';
    },
    configureServer(server) {
      server.middlewares.use('/vendor/babylon.js', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        fs.createReadStream(babylonPath).pipe(res);
      });
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (!isBuild) {
          return html.replace('<!-- BABYLON_SCRIPT -->', '<script src="/vendor/babylon.js"></script>');
        }
        const raw = fs.readFileSync(babylonPath, 'utf8').replace(/<\/script/gi, '<\\/script');
        return html.replace('<!-- BABYLON_SCRIPT -->', () => `<script>${raw}</script>`);
      },
    },
  };
}

export default defineConfig({
  plugins: [babylonVendorPlugin(), react(), viteSingleFile()],
  server: {
    host: '0.0.0.0',
    port: 5174,
    strictPort: true,
    allowedHosts: true,
    cors: true,
  },
  build: {
    outDir: 'dist',
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 15_000,
  },
});
