import { defineConfig } from 'vite';

// npm run build:embed -> dist-embed/x3d-babylon.js: one ES module that defines <x3d-babylon> (engine and Babylon.js inlined).
export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [{ name: 'no-vendor', resolveId: (s) => (s === 'virtual:babylon-vendor' ? '\0bv' : null), load: (s) => (s === '\0bv' ? 'export default null;' : null) }],
  build: {
    outDir: 'dist-embed',
    emptyOutDir: true,
    lib: { entry: 'src/embed/index.ts', formats: ['es'], fileName: () => 'x3d-babylon.js' },
    rollupOptions: { output: { inlineDynamicImports: true } },
    chunkSizeWarningLimit: 15_000,
    sourcemap: false,
  },
});
