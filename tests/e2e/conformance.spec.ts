import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Browser checks for the behaviours docs/rfc-review.md added: the Viewpoint bind stack, concave IndexedFaceSet
// faces and ClassicVRML files opened like any other scene.

async function boot(page: Page, errors: string[]) {
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await expect(page).toHaveTitle(/x3d\.babylonjs/);
  await page.waitForFunction(() => !!(window as any).__x3dStudio?.runtime?.body);
}

const openXml = (page: Page, xml: string, name = 'probe.x3d') =>
  page.evaluate(async ([x, n]) => { await (window as any).__x3dStudio.runtime.open({ name: n, xml: x }); }, [xml, name]);

test('Viewpoint bind stack: set_bind TRUE / FALSE with isBound and bindTime', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  await openXml(page, `<X3D profile="Full" version="4.0"><Scene>
    <Viewpoint DEF="V1" position="0 0 10" description="one"/><Viewpoint DEF="V2" position="5 0 10" description="two"/>
    <Viewpoint DEF="V3" position="-5 0 10" description="three"/>
    <NavigationInfo DEF="N1" type='"EXAMINE"'/><NavigationInfo DEF="N2" type='"WALK"' headlight="false"/>
    <Shape><Box/></Shape></Scene></X3D>`);
  const r = await page.evaluate(() => {
    const rt = (window as any).__x3dStudio.runtime, body = rt.body, R = (window as any).__R, w = rt.world;
    const V = (d: string) => w.defs.get(d);
    const send = (d: string, on: boolean) => { R.events.begin(1e9 + Math.random()); R.receive(V(d), 'set_bind', on); R.events.drain(); };
    const state = () => ({ bound: body.bound && body.bound.def, stack: body.viewpointStack().map((n: any) => n.def), flags: ['V1', 'V2', 'V3'].map((d) => !!V(d).f.isBound) });
    const out: any = { start: state() };
    send('V2', true); out.v2 = state(); out.bindTime = V('V2').f.bindTime;
    send('V3', true); out.v3 = state();
    send('V2', false); out.buried = state();
    send('V3', false); out.pop = state();
    send('V2', true); out.again = state();
    R.events.begin(1e9 + 5); R.receive(w.defs.get('N2'), 'set_bind', true); R.events.drain();
    out.headlight = body._head.isEnabled();
    return out;
  });
  expect(r.start).toEqual({ bound: 'V1', stack: ['V1'], flags: [true, false, false] });
  expect(r.v2).toEqual({ bound: 'V2', stack: ['V1', 'V2'], flags: [false, true, false] });
  expect(r.bindTime).toBeGreaterThan(1e9);
  expect(r.v3.stack).toEqual(['V1', 'V2', 'V3']);
  expect(r.buried).toEqual({ bound: 'V3', stack: ['V1', 'V3'], flags: [false, false, true] });
  expect(r.pop).toEqual({ bound: 'V1', stack: ['V1'], flags: [true, false, false] });
  expect(r.again.stack).toEqual(['V1', 'V2']);
  expect(r.headlight).toBe(false);                 // the bound NavigationInfo (N2) turned the headlight off
  expect(errors).toEqual([]);
});

test('IndexedFaceSet: a concave face is ear-clipped and a face with collinear first corners gets its real normal', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  // an L, starting at the corner next to the notch so a fan from corner 0 crosses it: (2,1) (1,1) (1,2) (0,2) (0,0) (2,0); then a square whose first three corners are in a line
  await openXml(page, `<X3D profile="Full" version="4.0"><Scene><Viewpoint position="1 1 8"/>
    <Shape><IndexedFaceSet DEF="L" coordIndex="0 1 2 3 4 5 -1"><Coordinate point="2 1 0 1 1 0 1 2 0 0 2 0 0 0 0 2 0 0"/></IndexedFaceSet></Shape>
    <Shape><IndexedFaceSet DEF="L2" convex="false" coordIndex="0 1 2 3 4 5 -1"><Coordinate point="2 1 0 1 1 0 1 2 0 0 2 0 0 0 0 2 0 0"/></IndexedFaceSet></Shape>
    <Shape><IndexedFaceSet DEF="Q" coordIndex="0 1 2 3 4 -1"><Coordinate point="0 0 1 1 0 1 2 0 1 2 2 1 0 2 1"/></IndexedFaceSet></Shape>
    </Scene></X3D>`);
  const r = await page.evaluate(() => {
    const rt = (window as any).__x3dStudio.runtime, body = rt.body, w = rt.world;
    const Q = body.geometryData(w.defs.get('Q'));
    const inside = (x: number, y: number) => x > 0 && y > 0 && x < 2 && y < 2 && !(x > 1 && y > 1);
    const check = (L: any) => {
      const tris: boolean[] = [];
      for (let t = 0; t < L.idx.length; t += 3) {
        const c = [0, 1].map((j) => (L.pos[L.idx[t] * 3 + j] + L.pos[L.idx[t + 1] * 3 + j] + L.pos[L.idx[t + 2] * 3 + j]) / 3);
        const [a, b, e] = [L.idx[t], L.idx[t + 1], L.idx[t + 2]].map((k) => [L.pos[k * 3], L.pos[k * 3 + 1]]);
        tris.push(inside(c[0], c[1]) && (b[0] - a[0]) * (e[1] - a[1]) - (b[1] - a[1]) * (e[0] - a[0]) > 0);
      }
      return tris;
    };
    const Ld = body.geometryData(w.defs.get('L'));
    const tris = check(Ld), tris2 = check(body.geometryData(w.defs.get('L2')));
    // negative control: the plain fan (corner 0 to every edge) that the stock reader made must fail the same check
    const P2 = [[2, 1], [1, 1], [1, 2], [0, 2], [0, 0], [2, 0]], fanOk: boolean[] = [];
    for (let i = 1; i + 1 < 6; i++) { const c = [0, i, i + 1].map((k) => P2[k]); fanOk.push(inside((c[0][0] + c[1][0] + c[2][0]) / 3, (c[0][1] + c[1][1] + c[2][1]) / 3)); }
    return { tris, tris2, concave: Ld.concaveFaces, qn: Array.from(Q.nrm.slice(0, 3)), fanOk };
  });
  expect(r.concave).toBe(true);                       // convex left TRUE, face concave: re-read as concave
  expect(r.tris).toEqual([true, true, true, true]);   // every triangle inside the L, all facing +z
  expect(r.tris2).toEqual([true, true, true, true]);  // convex FALSE: the studio's own ear-clipping
  expect(r.qn[2]).toBeCloseTo(1, 5);
  expect(r.fanOk).toContain(false);                  // the check does catch the old triangulation
  expect(errors).toEqual([]);
});

test('ClassicVRML: a .wrl opens like any other scene', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  const buffer = fs.readFileSync(path.resolve('tests/fixtures/vrml97.wrl'));
  await page.locator('input[type=file]').first().setInputFiles({ name: 'vrml97.wrl', mimeType: 'model/vrml', buffer });
  await page.waitForFunction(() => (window as any).__x3dStudio.runtime.sourceName === 'vrml97.wrl');
  const n = await page.evaluate(() => (window as any).__x3dStudio.runtime.world.nodes.length);
  expect(n).toBeGreaterThan(15);
  expect(errors).toEqual([]);
});

test('trust: a same-origin URL with a Script does not run it', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  await page.route('**/probe-script.x3d', (r) => r.fulfill({ contentType: 'model/x3d+xml', body: `<X3D profile="Full" version="4.0"><Scene>
    <Script DEF="S"><![CDATA[ecmascript: function initialize() { window.__ran = true; }]]></Script><Shape><Box/></Shape></Scene></X3D>` }));
  await page.evaluate(async () => { await (window as any).__x3dStudio.open('./probe-script.x3d'); });
  await page.waitForFunction(() => (window as any).__x3dStudio.runtime.sourceName === 'probe-script.x3d');
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => [(window as any).__R.bridge.allowScripts, !!(window as any).__ran])).toEqual([false, false]);
});

test('reloading a world many times does not grow geometries or textures', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  const xml = `<X3D profile="Full" version="4.0"><Scene><Viewpoint position="0 0 8"/>
    <Transform DEF="T"><Shape><Appearance><Material diffuseColor="1 0 0"/><PixelTexture image="2 2 3 0xFF0000 0x00FF00 0x0000FF 0xFFFFFF"/></Appearance><Box/></Shape>
    <Shape><Appearance><Material/></Appearance><IndexedFaceSet coordIndex="0 1 2 3 4 5 -1"><Coordinate point="0 0 0 2 0 0 2 1 0 1 1 0 1 2 0 0 2 0"/></IndexedFaceSet></Shape>
    <Shape><Text string='"hello"'/></Shape></Transform>
    <TimeSensor DEF="C" loop="true" cycleInterval="2"/><OrientationInterpolator DEF="O" key="0 1" keyValue="0 1 0 0 0 1 0 6.28"/>
    <ROUTE fromNode="C" fromField="fraction_changed" toNode="O" toField="set_fraction"/><ROUTE fromNode="O" fromField="value_changed" toNode="T" toField="set_rotation"/>
    </Scene></X3D>`;
  const count = () => page.evaluate(() => { const s = (window as any).__x3dStudio.runtime.body.scene; return [s.geometries.length, s.textures.length, s.materials.length, s.meshes.length]; });
  await openXml(page, xml); await page.waitForTimeout(500);
  const first = await count();
  for (let k = 0; k < 6; k++) { await openXml(page, xml); await page.waitForTimeout(250); }
  await page.waitForTimeout(500);
  const last = await count();
  expect(last[0]).toBeLessThanOrEqual(first[0] + 2);
  expect(last[1]).toBeLessThanOrEqual(first[1] + 1);
  expect(last[2]).toBeLessThanOrEqual(first[2] + 2);
  expect(last[3]).toBeLessThanOrEqual(first[3] + 2);
  expect(await page.evaluate(() => (window as any).__bridge.worlds.length)).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
});

test('DEF/USE: a change to a shared Material reaches every use', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  await openXml(page, `<X3D profile="Full" version="4.0"><Scene><Viewpoint position="0 0 10"/>
    <Transform translation="-2 0 0"><Shape DEF="S"><Appearance><Material DEF="M" diffuseColor="1 0 0"/></Appearance><Sphere/></Shape></Transform>
    <Transform translation="2 0 0"><Shape USE="S"/></Transform></Scene></X3D>`);
  const r = await page.evaluate(() => {
    const rt = (window as any).__x3dStudio.runtime, R = (window as any).__R, body = rt.body, w = rt.world;
    R.events.begin(1e9 + 7); R.receive(w.defs.get('M'), 'diffuseColor', [0, 0, 1]); R.events.drain();
    const S = w.defs.get('S');
    const meshes = body.scene.meshes.filter((m: any) => m.metadata && m.metadata.shape === S && m.material);
    const col = (mt: any) => mt.diffuseColor || mt.albedoColor || mt.baseColor;
    return meshes.map((m: any) => [col(m.material).r, col(m.material).b].map((x: number) => +x.toFixed(2)));
  });
  expect(r.length).toBe(2);
  for (const c of r) { expect(c[0]).toBeLessThan(0.05); expect(c[1]).toBeGreaterThan(0.5); }
  expect(errors).toEqual([]);
});

test('IndexedFaceSet: concave faces are cut right at micrometre scale and a 400-corner face is fast', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  // the same L at 1e-5 scale (10 um CAD in metres), and a 400-corner star (concave at every second corner)
  const s = 1e-5, L = [2, 1, 1, 1, 1, 2, 0, 2, 0, 0, 2, 0].map((v, i) => (i % 2 === 0 ? v * s : v * s));
  const pts = [] as number[];
  for (let i = 0; i < 6; i++) pts.push(L[2 * i], L[2 * i + 1], 0);
  const star = [] as number[], N = 400;
  for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2, r = i % 2 ? 0.6 : 1; star.push(r * Math.cos(a), r * Math.sin(a), 0); }
  await openXml(page, `<X3D profile="Full" version="4.0"><Scene>
    <Shape><IndexedFaceSet DEF="M" coordIndex="0 1 2 3 4 5 -1"><Coordinate point="${pts.join(' ')}"/></IndexedFaceSet></Shape>
    <Shape><IndexedFaceSet DEF="S" coordIndex="${[...Array(N).keys()].join(' ')} -1"><Coordinate point="${star.join(' ')}"/></IndexedFaceSet></Shape>
    </Scene></X3D>`);
  const r = await page.evaluate((sc) => {
    const rt = (window as any).__x3dStudio.runtime, body = rt.body, w = rt.world;
    const area = (d: any) => { let A = 0; for (let t = 0; t < d.idx.length; t += 3) { const [a, b, c] = [0, 1, 2].map((j) => [d.pos[d.idx[t + j] * 3], d.pos[d.idx[t + j] * 3 + 1]]); A += ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; } return A; };
    const inside = (x: number, y: number) => x > 0 && y > 0 && x < 2 * sc && y < 2 * sc && !(x > sc && y > sc);
    const M = body.geometryData(w.defs.get('M'));
    let allIn = true;
    for (let t = 0; t < M.idx.length; t += 3) { const c = [0, 1].map((j) => (M.pos[M.idx[t] * 3 + j] + M.pos[M.idx[t + 1] * 3 + j] + M.pos[M.idx[t + 2] * 3 + j]) / 3); if (!inside(c[0], c[1])) allIn = false; }
    const t0 = performance.now(); const S = body.geometryData(w.defs.get('S')); const ms = performance.now() - t0;
    return { mTris: M.idx.length / 3, mArea: area(M) / (sc * sc), allIn, sTris: S.idx.length / 3, sArea: area(S), ms };
  }, s);
  expect(r.mTris).toBe(4);
  expect(r.allIn).toBe(true);
  expect(r.mArea).toBeCloseTo(3, 6);                       // the L's area, in units of scale^2, all triangles facing +z
  expect(r.sTris).toBe(398);                               // n - 2 triangles
  // the star's area: N/2 kites of two triangles each, 0.5 * r1 * r2 * sin(2pi/N) per triangle
  expect(r.sArea).toBeCloseTo(400 * 0.5 * 1 * 0.6 * Math.sin((2 * Math.PI) / 400), 4);
  expect(r.ms).toBeLessThan(200);
  expect(errors).toEqual([]);
});
