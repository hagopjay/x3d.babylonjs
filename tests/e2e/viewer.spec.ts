import { expect, test, type Page } from '@playwright/test';
import { gzipSync, zipSync, strToU8 } from 'fflate';

const errors: string[] = [];

async function boot(page: Page, query = '') {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./' + query);
  await expect(page).toHaveTitle(/x3d\.babylonjs/);
  await page.waitForTimeout(800);
}

/** spread of pixel brightness on a 64x64 copy of the canvas: 0 means one flat colour */
const contrast = (page: Page) => page.evaluate(() => {
  const c = document.querySelector('.canvas-host canvas') as HTMLCanvasElement;
  const g = document.createElement('canvas'); g.width = 64; g.height = 64;
  const x = g.getContext('2d')!; x.drawImage(c, 0, 0, 64, 64);
  const d = x.getImageData(0, 0, 64, 64).data; let mn = 999, mx = 0;
  for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; mn = Math.min(mn, v); mx = Math.max(mx, v); }
  return mx - mn;
});

const BOX = `<?xml version="1.0" encoding="UTF-8"?>
<X3D profile="Interchange" version="4.0"><Scene>
  <WorldInfo title="Test Box"/><Viewpoint position="0 0 6"/>
  <Shape><Appearance><Material diffuseColor="0.9 0.4 0.1"/></Appearance><Box/></Shape>
</Scene></X3D>`;

async function openBytes(page: Page, name: string, bytes: Uint8Array | string) {
  const buffer = Buffer.from(typeof bytes === 'string' ? strToU8(bytes) : bytes);
  await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
}

test('every built-in sample draws without page errors', async ({ page }) => {
  await boot(page);
  const ids = await page.$$eval('select[aria-label="Sample Scene Switcher"] option', (os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  expect(ids.length).toBeGreaterThanOrEqual(5);
  for (const id of ids) {
    await page.selectOption('select[aria-label="Sample Scene Switcher"]', id);
    await page.waitForTimeout(1500);
    await expect.poll(() => contrast(page), { message: id }).toBeGreaterThan(60);
  }
  // replaced worlds are released: their event graphs do not pile up
  expect(await page.evaluate(() => (window as any).__bridge.worlds.length)).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
});

test('opens .x3d, .x3dz, X3D JSON and a .zip with a texture', async ({ page }) => {
  await boot(page);
  await openBytes(page, 'box.x3d', BOX);
  await expect(page.locator('.scene-title-pill')).toContainText('Test Box');
  await openBytes(page, 'box.x3dz', gzipSync(strToU8(BOX.replace('Test Box', 'Zipped Box'))));
  await expect(page.locator('.scene-title-pill')).toContainText('Zipped Box');
  const json = { X3D: { '@version': '4.0', Scene: { '-children': [{ WorldInfo: { '@title': 'JSON Box' } }, { Viewpoint: { '@position': [0, 0, 6] } }, { Shape: { '-geometry': [{ Sphere: {} }] } }] } } };
  await openBytes(page, 'box.x3dj', JSON.stringify(json));
  await expect(page.locator('.scene-title-pill')).toContainText('JSON Box');
  // 4x4 checker PNG referenced by a relative path inside a folder of the zip
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAGklEQVR4nGOQizrx4cMHCMkAZ8lFnWDAKQMASBEggSGZgt8AAAAASUVORK5CYII=', 'base64'));
  const scene = BOX.replace('Test Box', 'Zip Box').replace('<Material diffuseColor="0.9 0.4 0.1"/>', '<Material/><ImageTexture url=\'"../tex/checker.png"\'/>');
  await openBytes(page, 'pack.zip', zipSync({ 'pack/scenes/main.x3d': strToU8(scene), 'pack/tex/checker.png': png }));
  await expect(page.locator('.scene-title-pill')).toContainText('Zip Box');
  await page.waitForTimeout(1000);
  await expect.poll(() => contrast(page)).toBeGreaterThan(30);
  expect(errors).toEqual([]);
});

test('a broken file reports an error and keeps the previous scene', async ({ page }) => {
  await boot(page);
  await openBytes(page, 'box.x3d', BOX);
  await expect(page.locator('.scene-title-pill')).toContainText('Test Box');
  await openBytes(page, 'bad.x3d', '<X3D><Scene><Shape></X3D>');
  await expect(page.locator('.toast-err')).toBeVisible();
  await expect(page.locator('.scene-title-pill')).toContainText('Test Box');
  await openBytes(page, 'bomb.x3d', '<!DOCTYPE X3D [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]><X3D><Scene/></X3D>');
  await expect(page.locator('.toast-err')).toContainText('entities');
  await openBytes(page, 'world.wrl', '#VRML V2.0 utf8\nShape { geometry Nonsense { } }');   // ClassicVRML is read now; a broken one names its line
  await expect(page.locator('.toast-err')).toContainText('ClassicVRML line 2');
  expect(errors).toEqual([]);
});

test('scripts stay off until the user allows them', async ({ page }) => {
  await boot(page);
  const scripted = `<X3D version="4.0"><Scene><WorldInfo title="Scripted"/>
    <Script DEF="S"><field name="out" type="SFString" accessType="outputOnly"/><![CDATA[ecmascript: function initialize() { window.__ran = (window.__ran || 0) + 1; }]]></Script>
  </Scene></X3D>`;
  await openBytes(page, 'scripted.x3d', scripted);
  await expect(page.locator('.script-banner')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__ran)).toBeUndefined();
  await page.getByRole('button', { name: 'Run scripts' }).click();
  await expect(page.locator('.script-banner')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__ran)).toBe(1);
});

// A toast leaves after 2.8 s, which a slow runner can miss between two polls: keep every text it shows.
const keepToasts = (page: Page) => page.evaluate(() => {
  const seen: string[] = (window as any).__toasts = [];
  new MutationObserver(() => { const t = document.querySelector('.toast')?.textContent; if (t) seen.push(t); })
    .observe(document.body, { childList: true, subtree: true, characterData: true });
});
const expectToast = (page: Page, text: string) =>
  expect.poll(() => page.evaluate(() => (window as any).__toasts.join(' | ')), { timeout: 90_000 }).toContain(text);

test('exports GLB, glTF, USDZ, 3MF, OBJ, STL, X3D JSON and a PNG, and the GLB re-imports as X3D', async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await boot(page, '?sample=pbr-nurbs-studio');
  await page.waitForTimeout(1200);
  const formats: Array<[string, RegExp]> = [['glb', /\.glb$/], ['gltf', /\.gltf$/], ['usdz', /\.usdz$/], ['3mf', /\.3mf$/], ['obj', /\.obj$/], ['stl', /\.stl$/], ['x3dj', /\.x3dj$/]];
  let glb: Buffer | null = null;
  for (const [fmt, re] of formats) {
    const dl = page.waitForEvent('download');
    await page.evaluate((a) => (window as any).__x3dStudio.action(a), 'export-' + fmt);
    const d = await dl;
    expect(d.suggestedFilename()).toMatch(re);
    const path = await d.path();
    const buf = (await import('node:fs')).readFileSync(path!);
    expect(buf.length, fmt).toBeGreaterThan(500);
    if (fmt === 'glb') glb = buf;
  }
  const dl = page.waitForEvent('download');
  await page.keyboard.press('p');
  const shot = await dl;
  expect(shot.suggestedFilename()).toMatch(/\.png$/);
  await keepToasts(page);
  await openBytes(page, 'studio.glb', glb!);
  await expectToast(page, 'GLB');
  await page.waitForTimeout(1200);
  await expect.poll(() => contrast(page)).toBeGreaterThan(40);
  expect(errors).toEqual([]);
});

test('Node Zoo opens scenes and survives a lost WebGL context (Babylon restores it)', async ({ page }) => {
  await boot(page);
  await page.keyboard.press('z');
  await page.locator('.zoo-search input').fill('Extrusion');
  await page.locator('.zoo-card').first().click();
  await expect(page.locator('.scene-title-pill')).toContainText('Extrusion');
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const c = document.querySelector('.canvas-host canvas') as HTMLCanvasElement;
    const ext = (c.getContext('webgl2') as WebGL2RenderingContext).getExtension('WEBGL_lose_context')!;
    ext.loseContext();
    setTimeout(() => ext.restoreContext(), 500);
  });
  await page.waitForTimeout(3000);
  await expect(page.locator('.scene-title-pill')).toContainText('Extrusion');
  await expect.poll(() => contrast(page)).toBeGreaterThan(30);
});

test('a scene that throws every frame keeps the viewer alive', async ({ page }) => {
  await boot(page);
  await openBytes(page, 'box.x3d', BOX);
  await page.waitForTimeout(500);
  const frames0 = await page.evaluate(() => {
    const b = (window as any).__bridge.body;
    const orig = b.updateBillboards.bind(b);
    let n = 0;
    b.updateBillboards = () => { if (n++ < 50) throw new Error('planted fault'); orig(); };
    return b.stats.frames;
  });
  // all 50 planted faults fire however slow the frames are (a loaded CI machine), and frames keep coming after them
  await expect.poll(() => page.evaluate(() => (window as any).__bridge.body._frameErrors), { timeout: 20_000 }).toBeGreaterThanOrEqual(50);
  await page.waitForTimeout(500);
  const frames1 = await page.evaluate(() => (window as any).__bridge.body.stats.frames);
  expect(frames1).toBeGreaterThan(frames0 + 5);
});

test('Babylon tools: Inspector opens and closes, the profiler reports, the backend switches', async ({ page }) => {
  await boot(page);
  await openBytes(page, 'box.x3d', BOX);
  await page.evaluate(() => (window as any).__x3dStudio.action('inspector'));
  await expect.poll(() => page.evaluate(() => !!(window as any).__x3dStudio.runtime.body.inspectorOpen()), { timeout: 30_000 }).toBe(true);
  await page.evaluate(() => (window as any).__x3dStudio.action('inspector'));
  await expect.poll(() => page.evaluate(() => !!(window as any).__x3dStudio.runtime.body.inspectorOpen())).toBe(false);
  await page.evaluate(() => (window as any).__x3dStudio.action('profiler'));
  await page.waitForTimeout(1200);
  const prof = await page.evaluate(() => (window as any).__x3dStudio.runtime.profile());
  expect(prof.on).toBe(true);
  expect(prof.drawCalls).toBeGreaterThan(0);
  expect(prof.frameMs).toBeGreaterThan(0);
  // switch to WebGL2 explicitly (this browser has no WebGPU adapter, so Auto already is WebGL2): the scene comes back
  await page.evaluate(() => (window as any).__x3dStudio.switchBackend('webgl2'));
  await expect(page.locator('.scene-title-pill')).toContainText('Test Box');
  await page.waitForTimeout(800);
  await expect.poll(() => contrast(page)).toBeGreaterThan(60);
  expect(errors).toEqual([]);
});

test('look changes keep the shadow generators (no effect rebuild per slider step)', async ({ page }) => {
  await boot(page, '?sample=first-light');
  await page.waitForTimeout(1200);
  const r = await page.evaluate(async () => {
    const rt = (window as any).__x3dStudio.runtime, b = rt.body;
    const gens0 = b._shadowGens.slice();
    const acc = { ...b.accCfg };
    for (let i = 0; i < 10; i++) rt.applyAccoutrements({ ...acc, exposure: 1 + i * 0.05 });
    await new Promise((r) => setTimeout(r, 300));
    const same = b._shadowGens.length === gens0.length && b._shadowGens.every((g: any, i: number) => g === gens0[i]);
    rt.applyAccoutrements({ ...acc, shadowResolution: 512 });
    return { n: gens0.length, same, rebuilt: b._shadowGens[0] !== gens0[0], receivers: b.scene.meshes.filter((m: any) => m.receiveShadows).length };
  });
  expect(r.n).toBeGreaterThan(0);
  expect(r.same).toBe(true);
  expect(r.rebuilt).toBe(true);
  expect(r.receivers).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('glTF, OBJ and STL open through the Babylon loaders; FBX gets a clear refusal', async ({ page }) => {
  await boot(page);
  // a one-triangle glTF with an embedded buffer
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const b64 = Buffer.from(pos.buffer).toString('base64');
  const gltf = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'Tri' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteLength: 36 }], buffers: [{ byteLength: 36, uri: 'data:application/octet-stream;base64,' + b64 }] };
  await keepToasts(page);
  await openBytes(page, 'tri.gltf', JSON.stringify(gltf));
  await expectToast(page, 'GLTF');
  expect(await page.evaluate(() => (window as any).__x3dStudio.runtime.world.nodes.some((n: any) => n.type === 'IndexedTriangleSet' || n.type === 'IndexedFaceSet' || n.type === 'TriangleSet'))).toBe(true);
  await openBytes(page, 'quad.obj', 'o Quad\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3 4\n');
  await expectToast(page, 'OBJ');
  await openBytes(page, 'tri.stl', 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n');
  await expectToast(page, 'STL');
  await openBytes(page, 'thing.fbx', 'Kaydara FBX Binary  \0');
  await expect(page.locator('.toast-err')).toContainText('FBX');
  expect(errors).toEqual([]);
});

test('AO, glow and depth of field toggle repeatedly without Babylon errors and keep drawing', async ({ page }) => {
  const bjsErrors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && m.text().includes('BJS')) bjsErrors.push(m.text()); });
  await boot(page, '?sample=first-light');
  await page.waitForTimeout(800);
  const r = await page.evaluate(async () => {
    const rt = (window as any).__x3dStudio.runtime, b = rt.body;
    const acc = { ...b.accCfg };
    for (let i = 0; i < 6; i++) rt.applyAccoutrements({ ...acc, ao: i % 2 === 0, glow: i % 3 !== 0, dof: i % 2 === 1, aoIntensity: 0.5 + i * 0.1 });
    rt.applyAccoutrements({ ...acc, ao: true, glow: true, dof: true });
    const f0 = b.scene.getFrameId();
    await new Promise((res) => setTimeout(res, 800));
    return { frames: b.scene.getFrameId() - f0, ssaoCams: b._ssao ? b._ssao.cameras.length : -1 };
  });
  expect(r.frames).toBeGreaterThan(0);
  expect(r.ssaoCams).toBe(1);
  expect(bjsErrors).toEqual([]);
  expect(errors).toEqual([]);
});

test('a shape added after load (children edited) casts and receives shadows without a rebuild', async ({ page }) => {
  await boot(page);
  await page.evaluate(async () => {
    await (window as any).__x3dStudio.runtime.open({ name: 'late.x3d', xml: `<X3D profile="Full" version="4.0"><Scene>
      <DirectionalLight direction="-.4 -1 -.3" shadows="true"/>
      <Transform translation="0 -1 0"><Shape><Appearance><Material/></Appearance><Box size="6 .1 6"/></Shape></Transform>
      <Switch whichChoice="-1"><Shape DEF="S"><Appearance><Material diffuseColor="1 0 0"/></Appearance><Sphere/></Shape></Switch>
      <Group DEF="G"/>
    </Scene></X3D>` });
  });
  await page.waitForTimeout(500);
  const r = await page.evaluate(async () => {
    const rt = (window as any).__x3dStudio.runtime, b = rt.body;
    rt.applyAccoutrements({ ...b.accCfg, shadows: true });
    const gens0 = b._shadowGens.slice(), n0 = b.scene.meshes.length;
    rt.updateNodeField(rt.world.defs.get('G'), 'children', [rt.world.defs.get('S')]);   // the inspector's own route for an edit
    // a late mesh joins the shadows at the start of a frame: wait for frames, not time (a slow CI machine may draw none in 600 ms)
    for (const f0 = b.stats.frames; b.stats.frames < f0 + 3;) await new Promise((res) => setTimeout(res, 50));
    const sphere = b.scene.meshes.find((m: any) => m.isEnabled() && m.metadata && m.metadata.shape && m.metadata.shape.f.geometry && m.metadata.shape.f.geometry.type === 'Sphere');
    const list = gens0[0] && gens0[0].getShadowMap().renderList;
    rt.applyAccoutrements({ ...b.accCfg, exposure: 1.1 });
    return { n0, n1: b.scene.meshes.length, gens: gens0.length, found: !!sphere, caster: !!(sphere && list && list.includes(sphere)), receives: !!(sphere && sphere.receiveShadows), same: b._shadowGens[0] === gens0[0] };
  });
  expect(r.gens).toBeGreaterThan(0);
  expect(r.found).toBe(true);
  expect(r.caster).toBe(true);
  expect(r.receives).toBe(true);
  expect(r.same).toBe(true);
  expect(errors).toEqual([]);
});
