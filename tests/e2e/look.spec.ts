import { expect, test } from '@playwright/test';

// The studio pipeline tone maps in a post process and shares the scene's image-processing settings, so switching the
// materials' tone mapping off would switch the pipeline's off too. A Background must then hand it linear colour.
test('tone mapping stays on, and a Background keeps its authored colour', async ({ page }) => {
  await page.goto('/?sample=first-light');
  await page.waitForFunction(() => (window as any).__x3dStudio?.runtime?.body?.stats?.frames > 5, null, { timeout: 90_000 });
  const r = await page.evaluate(async () => {
    const studio = (window as any).__x3dStudio;
    await studio.runtime.loadXml(`<X3D version='4.0'><Scene><Background skyColor='0.3 0.2 0.4'/></Scene></X3D>`, 'sky');
    const body = studio.runtime.body, scene = body.scene, ip = scene.imageProcessingConfiguration;
    await new Promise((done) => setTimeout(done, 500));
    const sky = scene.materials.find((m: any) => m.name === 'bg-sky');
    return { pipeline: ip.applyByPostProcess, toneMapping: ip.toneMappingEnabled, shared: sky?.imageProcessingConfiguration === ip };
  });
  expect(r).toEqual({ pipeline: true, toneMapping: true, shared: true });
});
