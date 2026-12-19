import { expect, test } from '@playwright/test';

// Auto mode on a browser whose WebGPU adapter hands out a device that never arrives (a GPU process that is restarting,
// headless SwiftShader for a second page). Before 1.1 the studio waited on a black canvas for ever; and a canvas that has
// handed out a 'webgpu' context can never give a 'webgl2' one. Runs without the WebGPU flags: navigator.gpu is faked.
test('a WebGPU device that never arrives falls back to WebGL2 on a fresh canvas within the deadline', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    // an adapter whose device never arrives, after the canvas has handed out its 'webgpu' context
    const adapter = { features: new Set(), limits: {}, info: {}, isFallbackAdapter: false, requestAdapterInfo: async () => ({}), requestDevice: () => new Promise(() => {}) };
    const gpu = { requestAdapter: () => Promise.resolve(adapter), getPreferredCanvasFormat: () => 'bgra8unorm', wgslLanguageFeatures: new Set() };
    Object.defineProperty(Navigator.prototype, 'gpu', { configurable: true, get: () => gpu });
    (window as any).GPUBufferUsage ??= {}; (window as any).GPUTextureUsage ??= {}; (window as any).GPUShaderStage ??= {}; (window as any).GPUMapMode ??= {}; (window as any).GPUColorWrite ??= {};
  });
  const t0 = Date.now();
  await page.goto('./?sample=first-light');
  await page.waitForFunction(() => !!(window as any).__x3dStudio?.runtime?.body?.scene, null, { timeout: 60_000 });
  const r = await page.evaluate(() => {
    const rt = (window as any).__x3dStudio.runtime, b = rt.body;
    return { backend: b.backendKind, failure: b._webgpuFailure || '', canvases: document.querySelectorAll('canvas.render-canvas').length, same: rt.canvasEl === b.canvas };
  });
  expect(r.backend).toBe('WebGL2');
  expect(r.failure).not.toBe('');
  expect(r.canvases).toBe(1);
  expect(r.same).toBe(true);
  expect(Date.now() - t0).toBeLessThan(55_000);
  await expect.poll(() => page.evaluate(() => (window as any).__x3dStudio.runtime.body.stats.frames), { timeout: 20_000 }).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});
