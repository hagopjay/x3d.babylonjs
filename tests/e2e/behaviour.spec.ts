import { expect, test } from '@playwright/test';

// What needs a picture or a pointer; the clocks and routes are in tests/unit/behaviour.test.ts.
const open = async (page: any, body: string) => {
  await page.goto('./');
  await page.waitForFunction(() => !!(window as any).__x3dStudio?.runtime?.body);
  await page.evaluate((xml: string) => (window as any).__x3dStudio.runtime.open({ name: 'b.x3d', xml }), `<X3D profile="Full" version="4.0"><Scene><Viewpoint position="0 0 10"/>${body}</Scene></X3D>`);
  await page.waitForTimeout(500);
};
const BOX = '<Shape><Appearance><Material/></Appearance><Box size="4 4 4"/></Shape>';
const field = (page: any, def: string, f: string) => page.evaluate(([d, k]: string[]) => (window as any).__x3dStudio.runtime.body.world.nodes.find((n: any) => n.def === d).f[k], [def, f]);

test('a ProximitySensor knows that the viewer is in its box (22.4.1)', async ({ page }) => {
  await open(page, `<ProximitySensor DEF="IN" center="0 0 10" size="4 4 4"/><ProximitySensor DEF="OUT" size="4 4 4"/>${BOX}`);
  expect([await field(page, 'IN', 'isActive'), await field(page, 'OUT', 'isActive')]).toEqual([true, false]);
});

test('a TouchSensor is active from the press to the release (20.4.4)', async ({ page }) => {
  await open(page, `<Group><TouchSensor DEF="T"/>${BOX}</Group>`);
  const c = (await page.locator('.canvas-host canvas').first().boundingBox())!, before = await field(page, 'T', 'touchTime');
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await page.mouse.down(); await page.waitForTimeout(200);
  expect([await field(page, 'T', 'isActive'), await field(page, 'T', 'touchTime')]).toEqual([true, before]);
  await page.mouse.up(); await page.waitForTimeout(200);
  expect(await field(page, 'T', 'isActive')).toBe(false);
  expect(await field(page, 'T', 'touchTime')).toBeGreaterThan(before);
});
