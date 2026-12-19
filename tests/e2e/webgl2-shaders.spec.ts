import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

// Every WGSL program in tests/fixtures/wgsl (all the engine writes for the Node Zoo), translated by x3d-wgsl-glsl.js and
// compiled and linked by the browser's WebGL2, the way Babylon would hand it over (#version 300 es, in / out).
const dir = path.resolve('tests/fixtures/wgsl');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.wgsl')).map((f) => ({ f, src: fs.readFileSync(path.join(dir, f), 'utf8') }));
const translator = fs.readFileSync(path.resolve('src/engine/x3d-wgsl-glsl.js'), 'utf8');

test('every WGSL program the engine writes translates to GLSL that WebGL2 compiles and links', async ({ page }) => {
  await page.goto('about:blank');
  await page.addScriptTag({ content: translator });
  const r = await page.evaluate((list) => {
    const T = (window as any).X3DWgslToGlsl;
    const gl = document.createElement('canvas').getContext('webgl2')!;
    const prep = (g: string, vs: boolean) => '#version 300 es\nprecision highp float;\n' + (vs ? '' : 'out vec4 glFragColor;\n') +
      g.replace(/^attribute /gm, 'in ').replace(/^(flat )?varying /gm, (_m: string, fl: string) => (fl || '') + (vs ? 'out ' : 'in ')).replace(/gl_FragColor/g, 'glFragColor');
    const compile = (src: string, vs: boolean) => { const sh = gl.createShader(vs ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER)!; gl.shaderSource(sh, src); gl.compileShader(sh); return sh; };
    const bad: string[] = [];
    const vsrc = list.find((x: any) => x.f === 'volume.vertex.wgsl')!.src;
    const volVS = compile(prep(T.translate(vsrc, 'vertex'), true), true);
    for (const { f, src } of list) {
      const vs = f.includes('.vertex.');
      let g: string;
      try { g = T.translate(src, vs ? 'vertex' : 'fragment'); } catch (e: any) { bad.push(`${f}: translate: ${e.message}`); continue; }
      const sh = compile(prep(g, vs), vs);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { bad.push(`${f}: ${gl.getShaderInfoLog(sh)}`); continue; }
      if (!vs && !f.startsWith('core-')) {                 // a volume program links with the volume vertex shader
        const p = gl.createProgram()!; gl.attachShader(p, volVS); gl.attachShader(p, sh); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) bad.push(`${f}: link: ${gl.getProgramInfoLog(p)}`);
      }
    }
    return { n: list.length, bad };
  }, files);
  expect(r.n).toBeGreaterThanOrEqual(40);
  expect(r.bad, r.bad.join('\n')).toEqual([]);
});
