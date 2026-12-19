import { defineConfig } from 'vitest/config';

// The app's virtual modules (embedded Babylon add-ons, embedded Node Zoo) are empty in unit tests.
const stubs: Record<string, string> = {
  'virtual:babylon-vendor': 'export default null;',
  'virtual:x3d-zoo': 'export default { index: { entries: [] }, files: {} };',
};

export default defineConfig({
  plugins: [{ name: 'virtual-stubs', resolveId: (s) => (stubs[s] ? '\0' + s : null), load: (s) => (s.startsWith('\0') && stubs[s.slice(1)]) || null }],
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    testTimeout: 60_000,
  },
});
