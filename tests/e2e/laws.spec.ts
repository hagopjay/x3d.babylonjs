import { expect, test, type Page } from '@playwright/test';

// Pairs of scenes that mean the same by a law of ISO/IEC 19775-1. The engine draws both, and the pictures must agree:
// no reference picture is needed. Each pair is the smallest one that an earlier version of this engine drew differently
// ("proved equal, drawn differently"). Two pictures that agree because both are
// empty do not pass.
const MAT = (c = '1 0.6 0') => `<Appearance><Material ambientIntensity="0" diffuseColor="0 0 0" specularColor="0 0 0" emissiveColor="${c}"/></Appearance>`;
const BOX = `<Shape>${MAT()}<Box/></Shape>`, FAR = `<Shape>${MAT('0 0.6 1')}<Sphere/></Shape>`;
const WHITE = '<Shape><Appearance><Material ambientIntensity="0" specularColor="0 0 0" diffuseColor="1 1 1"/></Appearance><Box/></Shape>';
const LAMP = '<DirectionalLight direction="-0.3 -0.2 -1" intensity="0.6" global="true"/>';
const STRAY = '<DirectionalLight direction="0 0 -1" color="1 0 1" global="false"/>';
const CHECK = '<PixelTexture magnificationFilter="NEAREST_PIXEL" image="4 4 3 0xFF0000 0x00FF00 0x0000FF 0xFFFFFF 0x222222 0xFFFF00 0xFF00FF 0x00FFFF 0x880000 0x008800 0x000088 0x888888 0xFF8800 0x0088FF 0x88FF00 0x444444"/>';
const picture = (st: number[], tt = '') => `<Shape><Appearance><Material ambientIntensity="0" specularColor="0 0 0" diffuseColor="1 1 1"/>${CHECK}${tt}</Appearance><IndexedFaceSet solid="false" coordIndex="0 1 2 3 -1" texCoordIndex="0 1 2 3 -1"><Coordinate point="-2 -2 0 2 -2 0 2 2 0 -2 2 0"/><TextureCoordinate point="${st.map((v) => v.toFixed(6)).join(' ')}"/></IndexedFaceSet></Shape>`;
/** Tc' = -C S R C T Tc (18.4.8), worked out on the coordinates themselves. */
const moved = (t: number[], c: number[], s: number[], r: number) => [0, 0, 1, 0, 1, 1, 0, 1].reduce<number[]>((o, _, i, st) => {
  if (i % 2) return o;
  const x = st[i] + t[0] + c[0], y = st[i + 1] + t[1] + c[1];
  return [...o, s[0] * (Math.cos(r) * x - Math.sin(r) * y) - c[0], s[1] * (Math.sin(r) * x + Math.cos(r) * y) - c[1]];
}, []);
const PLAIN = [0, 0, 1, 0, 1, 1, 0, 1];

const PAIRS: { law: string; clause: string; a: string; b: string; head?: string }[] = [
  { law: 'scaleOrientation turns the axes of the scale', clause: '10.4.4',
    a: `<Transform scale="1 0.4 1" scaleOrientation="0 0 1 0.7854">${BOX}</Transform>`,
    b: `<Transform rotation="0 0 1 0.7854"><Transform scale="1 0.4 1"><Transform rotation="0 0 1 -0.7854">${BOX}</Transform></Transform></Transform>` },
  { law: 'a center is a move there and a move back', clause: '10.4.4',
    a: `<Transform translation="0.5 0 0" center="1 0.5 0" rotation="0 0 1 0.7" scale="1.4 0.5 1" scaleOrientation="0 0 1 0.4">${BOX}</Transform>`,
    b: `<Transform translation="1.5 0.5 0"><Transform rotation="0 0 1 0.7" scale="1.4 0.5 1" scaleOrientation="0 0 1 0.4"><Transform translation="-1 -0.5 0">${BOX}</Transform></Transform></Transform>` },
  { law: 'inside the first range an LOD shows its first child', clause: '23.4.3', a: BOX, b: `<LOD range="100">${BOX}${FAR}</LOD>` },
  { law: 'beyond the last range an LOD shows its last child', clause: '23.4.3', a: BOX, b: `<LOD range="1 2">${FAR}${FAR}${BOX}</LOD>` },
  { law: 'an LOD measures in its own coordinates', clause: '23.4.3', a: `<Transform scale="0.5 0.5 0.5">${BOX}</Transform>`, b: `<Transform scale="0.5 0.5 0.5"><LOD range="15">${FAR}${BOX}</LOD></Transform>` },
  { law: 'a strip is a zigzag of triangles', clause: '11.4.13',
    a: `<Shape>${MAT()}<IndexedFaceSet coordIndex="0 1 2 3 -1"><Coordinate point="-1 -1 0 1 -1 0 1 1 0 -1 1 0"/></IndexedFaceSet></Shape>`,
    b: `<Shape>${MAT()}<TriangleStripSet stripCount="4"><Coordinate point="-1 -1 0 1 -1 0 -1 1 0 1 1 0"/></TriangleStripSet></Shape>` },
  { law: 'moving a texture is moving its coordinates', clause: '18.4.8', a: LAMP + picture(moved([0.3, 0.1], [0, 0], [1, 1], 0)), b: LAMP + picture(PLAIN, '<TextureTransform translation="0.3 0.1"/>') },
  { law: 'turning a texture is turning its coordinates', clause: '18.4.8', a: LAMP + picture(moved([0, 0], [0.5, 0.5], [1, 1], 0.7)), b: LAMP + picture(PLAIN, '<TextureTransform center="0.5 0.5" rotation="0.7"/>') },
  { law: 'the factors of a TextureTransform act in the order of the standard', clause: '18.4.8', a: LAMP + picture(moved([0.2, -0.3], [0.4, 0.1], [1.5, 0.6], 1.1)), b: LAMP + picture(PLAIN, '<TextureTransform translation="0.2 -0.3" center="0.4 0.1" scale="1.5 0.6" rotation="1.1"/>') },
  { law: 'colorIndex says which colour a face takes', clause: '13.3.6',
    a: `<Shape>${MAT('0 0.6 1')}<IndexedFaceSet coordIndex="0 1 2 3 -1"><Coordinate point="-1 -1 0 1 -1 0 1 1 0 -1 1 0"/></IndexedFaceSet></Shape>`,
    b: '<Shape><IndexedFaceSet colorPerVertex="false" coordIndex="0 1 2 3 -1" colorIndex="1"><Coordinate point="-1 -1 0 1 -1 0 1 1 0 -1 1 0"/><Color color="1 0 0 0 0.6 1"/></IndexedFaceSet></Shape>' },
  { law: 'a Cylinder without caps and side shows nothing', clause: '13.3.3', a: BOX, b: `${BOX}<Transform translation="0 0 2"><Shape>${MAT('0 0.6 1')}<Cylinder top="false" bottom="false" side="false"/></Shape></Transform>` },
  { law: 'a Cylinder without its side is two discs', clause: '13.3.3',
    a: `<Transform rotation="1 0 0 0.7"><Transform translation="0 1 0"><Shape>${MAT()}<Cylinder height="0.0001"/></Shape></Transform></Transform>`,
    b: `<Transform rotation="1 0 0 0.7"><Shape>${MAT()}<Cylinder side="false"/></Shape></Transform>` },
  { law: 'a lamp with global FALSE in a group without shapes lights nothing', clause: '17.2.1', a: LAMP + WHITE, b: `${LAMP}${WHITE}<Group>${STRAY}</Group>` },
  { law: 'a lamp with global FALSE stays in its group', clause: '17.2.1', a: `${LAMP}${WHITE}<Transform translation="0 0 -9">${BOX}</Transform>`, b: `${LAMP}${WHITE}<Transform translation="0 0 -9">${STRAY}${BOX}</Transform>` },
  { law: 'a lamp with global FALSE lights all of its own group', clause: '17.2.1', a: LAMP + WHITE, b: `<Group>${LAMP.replace('true', 'false')}${WHITE}</Group>` },
  { law: 'with a UNIT statement angles can be written in degrees', clause: '4.3.6', head: '<unit category="angle" name="degree" conversionFactor="0.017453292519943295"/>',
    a: `<Transform rotation="0 0 1 0.6" scale="1.5 0.5 1" scaleOrientation="0 0 1 0.3">${BOX}</Transform>`,
    b: `<Transform rotation="0 0 1 34.377468" scale="1.5 0.5 1" scaleOrientation="0 0 1 17.188734">${BOX}</Transform>` },
];

const scene = (body: string, head = '') => `<X3D profile="Full" version="4.0">${head && `<head>${head}</head>`}<Scene><NavigationInfo type='"NONE"' headlight="false"/><Background skyColor="0 0 0"/><Viewpoint position="0 0 10" fieldOfView="${head ? 45 : 0.785398}"/>${body}</Scene></X3D>`;

/** The middle of the canvas, as the page shows it. */
async function draw(page: Page, body: string, head?: string) {
  await page.evaluate((xml) => (window as any).__x3dStudio.runtime.open({ name: 'pair.x3d', xml }), scene(body, head));
  const frames = () => page.evaluate(() => (window as any).__x3dStudio.runtime.body.stats.frames);
  const f0 = await frames();
  await expect.poll(frames).toBeGreaterThan(f0 + 2);   // a slow machine may not have drawn the new scene in a fixed time
  await page.waitForTimeout(400);
  const c = (await page.locator('.canvas-host canvas').first().boundingBox())!, side = Math.min(c.width, c.height) * 0.6;
  const png = await page.screenshot({ clip: { x: c.x + (c.width - side) / 2, y: c.y + (c.height - side) / 2, width: side, height: side } });
  return png.toString('base64');
}

// One test for each law, so that a slow machine gets a full time limit for each pair and a failure names its law.
for (const p of PAIRS) {
  test(`two files that mean the same scene are drawn the same: ${p.law} (${p.clause})`, async ({ page }) => {
    await page.goto('./');
    await page.waitForFunction(() => !!(window as any).__x3dStudio?.runtime?.body);
    const [a, b] = [await draw(page, p.a), await draw(page, p.b, p.head)];
    const r = await page.evaluate(async (two) => {
      const [A, B] = await Promise.all(two.map(async (s) => {
        const i = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()), c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d')!;
        g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height);
      }));
      // a pixel counts when the other picture has nothing like it within one pixel
      const lone = (x: ImageData, y: ImageData) => {
        let n = 0;
        for (let v = 1; v < x.height - 1; v++) for (let u = 1; u < x.width - 1; u++) {
          let best = 999;
          for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) {
            let d = 0;
            for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(x.data[4 * (v * x.width + u) + k] - y.data[4 * ((v + dv) * x.width + u + du) + k]));
            best = Math.min(best, d);
          }
          if (best > 40) n++;
        }
        return n;
      };
      let lit = 0; for (let i = 0; i < A.data.length; i += 4) if (A.data[i] + A.data[i + 1] + A.data[i + 2] > 90) lit++;
      return { off: lone(A, B) + lone(B, A), lit };
    }, [a, b]);
    expect(r.lit, 'pixels that show something').toBeGreaterThanOrEqual(400);
    expect(r.off, 'pixels that differ').toBeLessThan(40);
  });
}
