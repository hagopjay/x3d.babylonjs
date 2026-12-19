// The WGSL -> GLSL translator (src/engine/x3d-wgsl-glsl.js) that lets the WebGL2 backend draw what the core writes only in WGSL.
// tests/fixtures/wgsl/ is every distinct WGSL program the engine wrote for the Node Zoo (same corpus as x3d.loom's tools/wgsl-corpus);
// tests/e2e/webgl2-shaders.spec.ts compiles each translation with WebGL2.
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, expect, it } from 'vitest';

let T: any;
beforeAll(async () => { await import('../../src/engine/x3d-wgsl-glsl.js'); T = (globalThis as any).X3DWgslToGlsl; });
const tr = (src: string, stage = 'fragment') => T.translate(src, stage);
const FRAG = (body: string, decl = '') => `uniform a: vec3f;\nuniform s: f32;\nvarying vL: vec3f;\n${decl}\n@fragment\nfn main(input: FragmentInputs) -> FragmentOutputs {\n${body}\n  fragmentOutputs.color = vec4f(1.0);\n}`;

it('every program in the corpus translates', () => {
  const dir = path.resolve('tests/fixtures/wgsl');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.wgsl'));
  expect(files.length).toBeGreaterThanOrEqual(40);
  for (const f of files) {
    const stage = f.includes('.vertex.') ? 'vertex' : 'fragment';
    const g = tr(fs.readFileSync(path.join(dir, f), 'utf8'), stage);
    expect(g).toMatch(/void main\(void\) \{/);
    expect(g).not.toMatch(/\buniforms\.|fragmentInputs|fragmentOutputs|vertexInputs|vertexOutputs|\bvec[234]f\b|\bf32\b|textureSampleLevel|\blet\b/);
    if (stage === 'fragment') expect(g).toMatch(/gl_FragColor/); else expect(g).toMatch(/gl_Position/);
  }
});

it('let gets its type from the expression; abstract integers become floats where GLSL needs them', () => {
  const g = tr(FRAG('  let x = uniforms.s * 2;\n  let v = uniforms.a * 3 + vec3f(1);\n  var k = 0;\n  k = k + 1;'));
  expect(g).toMatch(/float x = \(s \* 2\.0\);/);
  expect(g).toMatch(/vec3 v = \(\(a \* 3\.0\) \+ vec3\(1\.0\)\);/);
  expect(g).toMatch(/int k = 0;/);
});

it('vector comparisons and select become lessThan and mix; a scalar select a ternary', () => {
  const g = tr(FRAG('  let m = select(uniforms.a, vec3f(1e-9), abs(uniforms.a) < vec3f(1e-9));\n  let t = select(0.0, 1.0, uniforms.s > 0.5);\n  if (any(m > vec3f(2.0))) { discard; }'));
  expect(g).toMatch(/mix\(a, vec3\(1e-9\), lessThan\(abs\(a\), vec3\(1e-9\)\)\)/);
  expect(g).toMatch(/\(\(\(s > 0\.5\)\) \? \(1\.0\) : \(0\.0\)\)/);
  expect(g).toMatch(/any\(greaterThan\(m, vec3\(2\.0\)\)\)/);
});

it('float % keeps WGSL truncation (GLSL mod floors)', () => {
  const g = tr(FRAG('  let r = uniforms.s % 2.0;'));
  expect(g).toMatch(/\(s - 2\.0 \* trunc\(s \/ 2\.0\)\)/);
});

it('switch cases end in break (WGSL never falls through); loop becomes for (;;)', () => {
  const g = tr(FRAG('  var c = 0.0;\n  let k = i32(uniforms.s) % 3;\n  switch (k) {\n    case 0: { c = 1.0; }\n    case 1, 2: { c = 2.0; }\n    default: {}\n  }\n  loop { if (c > 3.0) { break; } c = c + 1.0; }'));
  expect(g).toMatch(/case 0: \{\n\s+c = 1\.0;\n\s+\}\n\s+break;/);
  expect(g).toMatch(/case 1: case 2: \{/);
  expect(g).toMatch(/default: \{\n\s+\}\n\s+break;/);
  expect(g).toMatch(/for \(;;\) \{/);
});

it('a local named like a uniform gets a suffix (WGSL reaches uniforms through uniforms.x, GLSL would shadow them)', () => {
  const g = tr(FRAG('  let a = uniforms.a * 0.5;\n  let b = a + uniforms.a;'));
  expect(g).toMatch(/vec3 a_l = \(a \* 0\.5\);/);
  expect(g).toMatch(/vec3 b = \(a_l \+ a\);/);
});

it('textures: samplers vanish, textureSampleLevel becomes textureLod, textureDimensions textureSize', () => {
  const g = tr(FRAG('  let o = vec3f(1.0) / vec3f(textureDimensions(vol, 0));\n  let c = textureSampleLevel(vol, volSampler, o, 0.0);', 'var volSampler: sampler;\nvar vol: texture_3d<f32>;'));
  expect(g).toMatch(/uniform highp sampler3D vol;/);
  expect(g).not.toMatch(/volSampler/);
  expect(g).toMatch(/vec3\(textureSize\(vol, 0\)\)/);
  expect(g).toMatch(/vec4 c = textureLod\(vol, o, 0\.0\);/);
});

it('functions get prototypes, so a call may come before the definition as in WGSL', () => {
  const g = tr(FRAG('  let x = later(uniforms.s);', 'fn later(v: f32) -> f32 { return v * 2.0; }'));
  expect(g).toMatch(/float later\(float v\);\n/);
});

it('what it does not know it refuses (the caller then draws flat)', () => {
  expect(() => tr('struct S { a: f32 };\n' + FRAG(''))).toThrow(/unsupported/);
  expect(() => tr(FRAG('  loop { continuing { } }'))).toThrow(/continuing/);
  expect(() => tr(FRAG('  let p = &x;'))).toThrow(/pointer/);
  expect(() => tr(FRAG('', 'var<private> q: f32;'))).toThrow(/address space/);
});

it('every demo shader translates (the demos write WGSL once; WebGL2 draws the translation)', () => {
  const dir = path.resolve('src/demos');
  let n = 0;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    // a sky body gets its uniforms and its direction varying from fx.ts makeSkyDome, as at run time
    const skyU = /const SKY_UNIFORMS[^=]*=\s*(\[[^;]*\]);/.exec(src);
    const skyHead = skyU ? (JSON.parse(skyU[1].replace(/'/g, '"')) as string[][]).map(([k, t]) => `uniform ${k}: ${t};`).join('\n') + '\nvarying vD: vec3f;\n' : '';
    for (const m of src.matchAll(/const (\w+) = `([\s\S]*?)`;/g)) {
      const [, name, body] = m;
      if (!/@(vertex|fragment)/.test(body) || body.includes('${')) continue;
      const stage = body.includes('@vertex') ? 'vertex' : 'fragment';
      const g = tr((name === 'SKY_FS' ? skyHead : '') + body, stage);
      expect(g, `${f} ${name}`).toMatch(/void main\(void\) \{/);
      expect(g, `${f} ${name}`).not.toMatch(/\buniforms\.|fragmentInputs|vertexInputs|\bvec[234]f\b|\blet\b/);
      n++;
    }
  }
  expect(n).toBeGreaterThanOrEqual(9);
});
