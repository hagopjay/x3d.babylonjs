import { expect, test, type Page } from '@playwright/test';

// The three interactive demos (Demos menu, or ?demo=<id>&<control>=<value>) on the WebGL2 backend: each builds its X3D
// scene, adds its Babylon layers, draws without errors and is not blank; live controls reach the layers; leaving a demo
// gives the user's look back. The same demos run on WebGPU in webgpu.spec.ts. Also here: the X3D Background sphere no
// longer hides geometry past 900 m (hardening §19), found while porting Giza.

async function boot(page: Page, errors: string[], query: string) {
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./' + query);
  await page.waitForFunction(() => !!(window as any).__x3dStudio?.runtime?.body, null, { timeout: 90_000 });
}

const demoReady = (page: Page, id: string) => page.waitForFunction((i) => {
  const S = (window as any).__x3dStudio, st = S?.demo?.getState?.();
  return st?.def?.id === i && !st.busy && S.runtime.body.stats.frames > 2;
}, id, { timeout: 300_000 });

/** brightness spread of a small render-target picture of the scene */
const spread = (page: Page) => page.evaluate(async () => {
  const b = (window as any).__x3dStudio.runtime.body, B = (window as any).BABYLON;
  const url: string = await B.Tools.CreateScreenshotUsingRenderTargetAsync(b.engine, b.scene.activeCamera, { width: 96, height: 72 });
  const im = new Image(); im.src = url; await im.decode();
  const c = document.createElement('canvas'); c.width = 96; c.height = 72; const g = c.getContext('2d')!; g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, 96, 72).data; let mn = 999, mx = 0;
  for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; mn = Math.min(mn, v); mx = Math.max(mx, v); }
  return mx - mn;
});

const layers = (page: Page) => page.evaluate(() => {
  const sc = (window as any).__x3dStudio.runtime.body.scene;
  return Object.fromEntries(sc.meshes.filter((m: any) => m.metadata?.demo).map((m: any) => [m.name, { on: m.isVisible && m.isEnabled(), n: m.forcedInstanceCount || 0 }]));
});

const CASES: Array<[string, string, string[]]> = [
  ['fusion', '', ['fusion-floor']],
  ['giza', '&detail=0.08&dust=0.2', ['x3dGizaSky', 'x3d-giza-stone', 'x3d-giza-sand', 'x3d-giza-core', 'x3d-giza-cap']],
  ['holiday', '&firs=30&houses=7&snow=0.3', ['x3dVillageSky', 'x3d-village-aurora', 'x3d-village-snow', 'x3d-village-ornaments', 'x3d-village-star', 'x3d-village-wires']],
];

for (const [id, q, names] of CASES) {
  test(`demo ${id}: builds, layers, draws on WebGL2`, async ({ page }) => {
    test.setTimeout(10 * 60_000);   // software rendering on a GitHub runner is several times slower than a desktop
    const errors: string[] = [];
    await boot(page, errors, `?demo=${id}${q}`);
    await demoReady(page, id);
    await expect(page.locator('.demo-panel')).toBeVisible();
    await page.waitForTimeout(1500);
    const L = await layers(page);
    for (const n of names) expect(L[n]?.on, `${id}: layer ${n}`).toBe(true);
    const r = await page.evaluate(() => {
      const S = (window as any).__x3dStudio, b = S.runtime.body;
      return { error: S.demo.getState().error, fe: b._frameErrors || 0, fb: ((window as any).__x3dShaderFallbacks || []).length, title: document.title };
    });
    expect(r).toEqual({ error: '', fe: 0, fb: 0, title: expect.stringContaining('x3d.babylonjs') });
    expect(await spread(page), `${id} is not blank`).toBeGreaterThan(60);
    expect(errors).toEqual([]);
  });
}

test('demo controls reach the live layers; leaving a demo restores the look', async ({ page }) => {
  test.setTimeout(10 * 60_000);   // software rendering on a GitHub runner is several times slower than a desktop
  const errors: string[] = [];
  await boot(page, errors, '?sample=first-light');
  const look0 = await page.evaluate(() => JSON.stringify((window as any).__x3dStudio.runtime.acc ?? null));
  await page.evaluate(() => (window as any).__x3dStudio.openDemo('giza', { detail: 0.05, dust: 0 }));
  await demoReady(page, 'giza');
  // detail sets the instance count; progress trims the stepped core; the torch turns the spot light on
  const g = await page.evaluate(() => {
    const S = (window as any).__x3dStudio, sc = S.runtime.body.scene, ctl = S.demo;
    const stone = () => sc.getMeshByName('x3d-giza-stone'), core = () => sc.getMeshByName('x3d-giza-core'), torch = () => sc.getLightByName('x3d-giza-torch');
    const a = { n: stone().forcedInstanceCount, idx: core().subMeshes[0].indexCount, torch: torch().intensity };
    ctl.setParam('detail', 0.1); ctl.setParam('progress', 0.5); ctl.setParam('torch', true);
    const b = { n: stone().forcedInstanceCount, idx: core().subMeshes[0].indexCount, torch: torch().intensity };
    return { a, b };
  });
  expect(g.b.n).toBe(Math.floor(970_654 * 0.1));
  expect(g.a.n).toBe(Math.floor(970_654 * 0.05));
  expect(g.b.idx).toBeLessThan(g.a.idx);
  expect(g.a.torch).toBe(0);
  expect(g.b.torch).toBeGreaterThan(0);
  // the village drives its fog through an X3D Fog node and its lights through X3D fields
  await page.evaluate(() => (window as any).__x3dStudio.openDemo('holiday', { firs: 20, houses: 6, snow: 0.2, fog: 1 }));
  await demoReady(page, 'holiday');
  const h = await page.evaluate(() => {
    const S = (window as any).__x3dStudio, w = S.runtime.world, ctl = S.demo;
    const fog = () => w.defs.get('demoFog').f.visibilityRange, tree = () => w.defs.get('treeLight').f.intensity;
    const a = { fog: fog(), tree: tree() };
    ctl.setParam('fog', 0); ctl.setParam('glow', 2);
    return { a, b: { fog: fog(), tree: tree() } };
  });
  expect(h.a.fog).toBeGreaterThan(60);
  expect(h.b.fog).toBe(0);
  expect(h.b.tree).toBeGreaterThan(h.a.tree);
  // a sample from the menu leaves the demo: its layers go, the panel closes, the user's look comes back
  await page.locator('.scene-title-pill select').selectOption({ index: 1 });
  await expect(page.locator('.demo-panel')).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__x3dStudio.runtime.body.scene.meshes.filter((m: any) => m.metadata?.demo).length), { timeout: 30_000 }).toBe(0);
  const look1 = await page.evaluate(() => JSON.stringify((window as any).__x3dStudio.runtime.acc ?? null));
  expect(look1).toBe(look0);
  expect(errors).toEqual([]);
});

test('Background: the sky sphere no longer hides geometry past 900 m (hardening §19)', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors, '?sample=first-light');
  await page.evaluate(async () => {
    await (window as any).__x3dStudio.runtime.open({ name: 'far.x3d', xml: `<X3D profile="Full" version="4.0"><Scene>
      <Background skyColor="0 0 1"/><NavigationInfo headlight="true"/>
      <Viewpoint position="0 0 0" orientation="0 1 0 0" fieldOfView=".3"/>
      <Transform translation="0 0 -1500"><Shape><Appearance><Material emissiveColor="1 0 0" diffuseColor="0 0 0"/></Appearance><Box size="200 200 1"/></Shape></Transform>
    </Scene></X3D>` });
  });
  await page.waitForTimeout(1500);
  const px = await page.evaluate(async () => {
    const b = (window as any).__x3dStudio.runtime.body, B = (window as any).BABYLON;
    const url: string = await B.Tools.CreateScreenshotUsingRenderTargetAsync(b.engine, b.scene.activeCamera, { width: 64, height: 48 });
    const im = new Image(); im.src = url; await im.decode();
    const c = document.createElement('canvas'); c.width = 64; c.height = 48; const g = c.getContext('2d')!; g.drawImage(im, 0, 0);
    const d = g.getImageData(32, 24, 1, 1).data;
    return [d[0], d[1], d[2]];
  });
  expect(px[0], 'the box 1500 m away is drawn in the middle').toBeGreaterThan(150);
  expect(px[2]).toBeLessThan(100);
  expect(errors).toEqual([]);
});
