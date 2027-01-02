import { defineConfig } from '@playwright/test';

// Software WebGL (SwiftShader) so the suite runs on CI machines with no GPU. Headless Chrome offers no WebGPU adapter
// there, so Auto falls back to WebGL2: the WebGPU path is covered by tests/e2e/webgpu.spec.ts with its own flags.
// CHROME_PATH points at a local Chrome when Playwright's own browser is not installed.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 300_000,          // GitHub's runners draw about two frames a second
  expect: { timeout: 60_000 },
  fullyParallel: true,      // lets --shard split a file's tests; workers stays 1
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:5177/',
    viewport: { width: 1400, height: 860 },
    acceptDownloads: true,
    launchOptions: {
      executablePath: process.env.CHROME_PATH || undefined,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  webServer: {
    command: 'npx vite preview --port 5177 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:5177/',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
