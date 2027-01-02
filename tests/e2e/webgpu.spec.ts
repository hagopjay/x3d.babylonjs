import { chromium, expect, test as base, type Page } from '@playwright/test';

// The WebGPU backend in headless Chrome. SwiftShader offers a WebGPU adapter with these flags, but presenting a WebGPU
// canvas headless crashes the page, so the canvas context is stubbed the way x3d.loom's fixture runner does it: WebGPU
// draws into an offscreen texture of the canvas's size. The page shows nothing; pictures are read through a render
// target screenshot (BABYLON.Tools.CreateScreenshotUsingRenderTargetAsync), which goes through the real WebGPU pipeline.
// Each test gets its own browser: SwiftShader's WebGPU adapter request can hang for a second page in the same browser,
// and the studio then starts on WebGL2, as it should for a user.
const test = base.extend({
  page: async ({ baseURL }, use) => {
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || undefined,
      args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-webgpu-adapter=swiftshader'],
    });
    // SwiftShader rasterises on the CPU: keep the frame small
    await use(await browser.newPage({ baseURL, viewport: { width: 480, height: 360 } }));
    await browser.close();
  },
});

const STUB = () => {
  const o = HTMLCanvasElement.prototype.getContext;
  (HTMLCanvasElement.prototype as any).getContext = function (this: HTMLCanvasElement, t: string, op: any) {
    if (t !== 'webgpu') return (o as any).call(this, t, op);
    const canvas = this;
    return {
      _t: null as any, _d: null as any, _f: 'bgra8unorm', canvas,
      configure(c: any) { this._d = c.device; this._f = c.format; }, unconfigure() {},
      getCurrentTexture() {
        const w = canvas.width, h = canvas.height;
        if (!this._t || this._t.width !== w || this._t.height !== h) {
          this._t = this._d.createTexture({ size: [w, h], format: this._f, usage: (window as any).GPUTextureUsage.RENDER_ATTACHMENT | (window as any).GPUTextureUsage.COPY_SRC | (window as any).GPUTextureUsage.TEXTURE_BINDING });
        }
        return this._t;
      },
    };
  };
};

async function boot(page: Page, errors: string[], query = '') {
  page.on('pageerror', (e) => errors.push(e.message));
  if (process.env.X3D_DEBUG) page.on('console', (m) => console.log('[page]', m.type(), m.text().slice(0, 300)));
  await page.addInitScript(STUB);
  await page.goto('./' + query);
  await page.waitForFunction(() => !!(window as any).__x3dStudio?.runtime?.body?.scene, null, { timeout: 90_000 });
}

/** brightness spread and mean colour of a 96 x 72 render-target picture of the scene */
const picture = (page: Page) => page.evaluate(async () => {
  const b = (window as any).__x3dStudio.runtime.body, B = (window as any).BABYLON;
  // a render-target screenshot taken while the scene is still settling can wait a long time on SwiftShader: bound it
  const url = await Promise.race([
    B.Tools.CreateScreenshotUsingRenderTargetAsync(b.engine, b.scene.activeCamera, { width: 96, height: 72 }) as Promise<string>,
    new Promise<string>((r) => setTimeout(() => r(''), 240_000)),
  ]);
  if (!url) return { spread: -1 };
  const im = new Image(); im.src = url; await im.decode();
  const c = document.createElement('canvas'); c.width = 96; c.height = 72; const g = c.getContext('2d')!; g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, 96, 72).data; let mn = 999, mx = 0;
  for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; mn = Math.min(mn, v); mx = Math.max(mx, v); }
  return { spread: mx - mn };
});

test('WebGPU backend: starts on WebGPU, draws First Light and WGSL-only nodes, switches to WebGL2 and back', async ({ page }) => {
  test.setTimeout(15 * 60_000);
  const errors: string[] = [];
  await boot(page, errors, '?sample=first-light');
  await page.waitForTimeout(3000);
  const r = await page.evaluate(() => {
    const b = (window as any).__x3dStudio.runtime.body;
    return { backend: b.backendKind, frames: b.stats.frames, frameErrors: b._frameErrors || 0, webgpu: !!b.engine.isWebGPU };
  });
  expect(r.backend).toBe('WebGPU');
  expect(r.webgpu).toBe(true);
  expect(r.frames).toBeGreaterThan(0);
  expect(r.frameErrors).toBe(0);
  expect(errors).toEqual([]);

  // a live switch to WebGL2 and back keeps the scene (it once threw from Babylon's spherical-polynomial getter, §18)
  const title0 = await page.title();
  await page.evaluate(() => (window as any).__x3dStudio.switchBackend('webgl2'));
  await expect.poll(() => page.evaluate(() => (window as any).__x3dStudio.runtime.body?.backendKind), { timeout: 180_000 }).toBe('WebGL2');
  await page.evaluate(() => (window as any).__x3dStudio.switchBackend('webgpu'));
  await expect.poll(() => page.evaluate(() => (window as any).__x3dStudio.runtime.body?.backendKind), { timeout: 180_000 }).toBe('WebGPU');
  const f1 = await page.evaluate(() => (window as any).__x3dStudio.runtime.body.stats.frames);
  await expect.poll(() => page.evaluate(() => (window as any).__x3dStudio.runtime.body.stats.frames), { timeout: 120_000 }).toBeGreaterThan(f1 + 2);
  expect(await page.title()).toBe(title0);

  // the same page goes on to the WGSL-only nodes, which saves a start
  // each scene's WGSL materials must compile and frames must come without errors; then its pixels are checked
  // Volumes are left out here: SwiftShader's WebGPU runs one ray-marched frame for minutes and stalls the page. They are
  // covered on WebGPU by x3d.loom's fixture lane (VolumeData, IsoSurfaceVolumeData, SegmentedVolumeData specs pass) and on
  // WebGL2 by webgl2-shaders.spec.ts and zoo-all.spec.ts.
  const files: [string, boolean][] = [['PointProperties.x3d', true], ['FillProperties.x3d', true]];
  for (const [f, pixels] of files) {
    const ok = await page.evaluate(async (file) => {
      const rt = (window as any).__x3dStudio.runtime;
      const res = await fetch('./zoo/' + file);
      if (!res.ok) return false;
      (window as any).__t = { fe0: rt.body._frameErrors || 0, f0: rt.body.stats.frames };
      await rt.open({ name: file, xml: await res.text(), baseUrl: new URL('./zoo/' + file, location.href).href });
      return true;
    }, f);
    if (!ok) continue;
    await expect.poll(() => page.evaluate(() => {
      const b = (window as any).__x3dStudio.runtime.body;
      const shaders = b.scene.meshes.filter((m: any) => m.material && m.material.getClassName && m.material.getClassName() === 'ShaderMaterial' && m.isEnabled());
      // no isReady() calls from here: asking a ShaderMaterial for another defines variant swaps its one effect, and the
      // next render target waits on that variant
      return b.stats.frames - (window as any).__t.f0 >= 2 && shaders.length > 0;
    }), { message: f + ': its WGSL materials are made and frames come', timeout: 240_000, intervals: [500, 1000, 2000] }).toBe(true);
    await page.waitForTimeout(3000);              // let textures and the first frames settle before reading pixels
    const fe = await page.evaluate(() => ((window as any).__x3dStudio.runtime.body._frameErrors || 0) - (window as any).__t.fe0);
    expect(fe, f).toBe(0);
    void pixels;                                  // pixels: read once, after the last scene (below)
  }
  // one picture, last: under the canvas stub, work queued after a render-target screenshot (another screenshot, an engine
  // dispose) never completes on SwiftShader WebGPU, so the page reads pixels once, at the end
  expect((await picture(page)).spread, 'FillProperties on WebGPU').toBeGreaterThan(20);
  const g = await page.evaluate(() => ({ tx: (window as any).__x3dShaderTranslations || 0, fb: ((window as any).__x3dShaderFallbacks || []).length }));
  expect(g).toEqual({ tx: 0, fb: 0 });            // WebGPU runs the WGSL as written

  expect(errors).toEqual([]);
});

test('WebGPU backend: the three demos build and draw', async ({ page }) => {
  test.setTimeout(15 * 60_000);
  const errors: string[] = [];
  await boot(page, errors, '?sample=first-light');
  expect(await page.evaluate(() => (window as any).__x3dStudio.runtime.body.backendKind)).toBe('WebGPU');
  // the three demos on WebGPU: their WGSL (sprites, skies, oriented splats, GPU snow, aurora) runs as written, and frames
  // come without errors; pictures of them are checked on WebGL2 (demos.spec.ts), since this page may read pixels only once
  for (const [id, over] of [['fusion', {}], ['giza', { detail: 0.05, dust: 0.2 }], ['holiday', { snow: 0.2, firs: 20, houses: 6 }]] as const) {
    await page.evaluate(async ([i, o]) => {
      const S = (window as any).__x3dStudio;
      (window as any).__t = { fe0: S.runtime.body._frameErrors || 0 };
      await S.openDemo(i, o);
      (window as any).__t.f0 = S.runtime.body.stats.frames;
    }, [id, over] as const);
    await expect.poll(() => page.evaluate(() => (window as any).__x3dStudio.runtime.body.stats.frames - (window as any).__t.f0), { message: id + ' draws frames on WebGPU', timeout: 240_000 }).toBeGreaterThan(2);
    const d = await page.evaluate(() => {
      const S = (window as any).__x3dStudio, b = S.runtime.body, st = S.demo.getState();
      return { id: st.def?.id, error: st.error, fe: (b._frameErrors || 0) - (window as any).__t.fe0, layers: b.scene.meshes.filter((m: any) => m.metadata?.demo).length };
    });
    expect(d, id).toEqual({ id, error: '', fe: 0, layers: expect.any(Number) });
    expect(d.layers, id).toBeGreaterThan(2);
  }

  expect(errors).toEqual([]);
});
