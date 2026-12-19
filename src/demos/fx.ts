// Babylon effect helpers shared by the demos: instanced soft sprites, a far-plane sky dome, WGSL materials (translated to
// GLSL on WebGL2 by src/engine/x3d-wgsl-glsl.js, so every demo shader is written once), mulberry32 RNG, colour ramps.
//
// Why instanced quads and not points: WebGPU has no point size, and Babylon's ParticleSystem animates its own particles.
// Here a demo writes positions, colours, sizes and alphas into typed arrays each frame and commits a count: one quad mesh,
// one interleaved instance buffer, `forcedInstanceCount` draws, one buffer upload per frame.

export const rng = (seed: number) => {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};

export type RGB = [number, number, number];
export const ramp = (stops: RGB[], t: number): RGB => {
  t = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t)), f = t - i, a = stops[i], b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
};
export const hexToRgb = (h: string): RGB => {
  const n = parseInt(h.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
export const hsl = (h: number, s: number, l: number): RGB => {
  const k = (n: number) => (n + h * 12) % 12, a = s * Math.min(l, 1 - l), f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
};

const B = () => (window as any).BABYLON;

/** Registers a WGSL program (Babylon's WGSL dialect) and makes a ShaderMaterial for it. */
export function wgslMaterial(scene: any, name: string, vs: string, fs: string, o: { attributes: string[]; uniforms: string[]; samplers?: string[]; blend?: 'add' | 'normal' | 'none'; depthWrite?: boolean; cull?: boolean }) {
  const BA = B(), store = BA.ShaderStore.ShadersStoreWGSL;
  store[name + 'VertexShader'] = vs; store[name + 'FragmentShader'] = fs;
  const m = new BA.ShaderMaterial(name, scene, { vertex: name, fragment: name }, {
    attributes: o.attributes, uniforms: o.uniforms, samplers: o.samplers || [], shaderLanguage: BA.ShaderLanguage.WGSL,
    needAlphaBlending: o.blend === 'add' || o.blend === 'normal',
  });
  if (o.blend === 'add') m.alphaMode = BA.Constants.ALPHA_ONEONE;
  else if (o.blend === 'normal') m.alphaMode = BA.Constants.ALPHA_COMBINE;
  m.disableDepthWrite = o.depthWrite === false || o.blend === 'add' || o.blend === 'normal';
  m.backFaceCulling = o.cull === true;
  return m;
}

const SPRITE_VS = `
attribute position: vec3f;
attribute iPos: vec4f;
attribute iCol: vec4f;
uniform view: mat4x4f;
uniform projection: mat4x4f;
varying vUV: vec2f;
varying vC: vec4f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let c = uniforms.view * vec4f(vertexInputs.iPos.xyz, 1.0);
  let p = c + vec4f(vertexInputs.position.xy * (vertexInputs.iPos.w * 0.5), 0.0, 0.0);
  vertexOutputs.position = uniforms.projection * p;
  vertexOutputs.vUV = vertexInputs.position.xy;
  vertexOutputs.vC = vertexInputs.iCol;
}`;
const SPRITE_FS = `
uniform soft: f32;
uniform gain: f32;
uniform additive: f32;
varying vUV: vec2f;
varying vC: vec4f;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let r = dot(fragmentInputs.vUV, fragmentInputs.vUV);
  if (r > 1.0) { discard; }
  let k = exp(-r * uniforms.soft) * (1.0 - r);
  let a = k * fragmentInputs.vC.a;
  let rgb = fragmentInputs.vC.rgb * uniforms.gain;
  fragmentOutputs.color = select(vec4f(rgb, a), vec4f(rgb * a, 1.0), uniforms.additive > 0.5);
}`;

export interface Sprites {
  mesh: any;
  pos: Float32Array; col: Float32Array; size: Float32Array; alpha: Float32Array;
  material: any;
  visible: boolean;
  commit(n: number): void;
  /** kept for symmetry with the three.js demos: sizes are world units, so nothing follows the camera */
  sync(body?: any): void;
  dispose(): void;
}

let spriteSeq = 0;
/** Soft round sprites with per-sprite size (diameter in world units, as the three.js demos' point size), colour (may exceed 1 for bloom) and alpha. `glow`: the studio's
 *  GlowLayer (look.glow) draws them with their own material, so bright sprites get a halo; otherwise the glow layer skips them. */
export function makeSprites(scene: any, max: number, opts: { soft?: number; blending?: 'add' | 'normal'; depthTest?: boolean; group?: number; glow?: boolean } = {}): Sprites {
  const BA = B(), engine = scene.getEngine();
  const mesh = new BA.Mesh('x3d-sprites-' + (++spriteSeq), scene);
  const vd = new BA.VertexData();
  vd.positions = [-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]; vd.indices = [0, 1, 3, 0, 3, 2];
  vd.applyToMesh(mesh, false);
  const data = new Float32Array(Math.max(1, max) * 8);
  const buf = new BA.Buffer(engine, data, true, 8, false, true);
  mesh.setVerticesBuffer(buf.createVertexBuffer('iPos', 0, 4));
  mesh.setVerticesBuffer(buf.createVertexBuffer('iCol', 4, 4));
  const add = opts.blending !== 'normal';
  const mat = wgslMaterial(scene, 'x3dSprite', SPRITE_VS, SPRITE_FS, { attributes: ['position', 'iPos', 'iCol'], uniforms: ['view', 'projection', 'soft', 'gain', 'additive'], blend: add ? 'add' : 'normal' });
  mat.setFloat('soft', opts.soft ?? 2.2); mat.setFloat('gain', 1); mat.setFloat('additive', add ? 1 : 0);
  if (opts.depthTest === false) mat.depthFunction = BA.Constants.ALWAYS;
  mesh.material = mat;
  mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.doNotSyncBoundingInfo = true;
  mesh.metadata = { aid: true, demo: true, glowOwn: !!opts.glow };
  if (opts.group) mesh.renderingGroupId = opts.group;
  mesh.alphaIndex = add ? 1000 : 900;
  mesh.isVisible = false;
  const pos = new Float32Array(max * 3), col = new Float32Array(max * 3), size = new Float32Array(max), alpha = new Float32Array(max);
  let shown = true;
  const S: Sprites = {
    mesh, pos, col, size, alpha, material: mat,
    get visible() { return shown; },
    set visible(v: boolean) { shown = v; if (!v) mesh.isVisible = false; },
    commit(n: number) {
      n = Math.max(0, Math.min(max, n | 0));
      for (let i = 0; i < n; i++) {
        const o = i * 8;
        data[o] = pos[i * 3]; data[o + 1] = pos[i * 3 + 1]; data[o + 2] = pos[i * 3 + 2]; data[o + 3] = size[i];
        data[o + 4] = col[i * 3]; data[o + 5] = col[i * 3 + 1]; data[o + 6] = col[i * 3 + 2]; data[o + 7] = alpha[i];
      }
      if (n) buf.updateDirectly(data, 0, n);
      mesh.forcedInstanceCount = n;
      mesh.isVisible = shown && n > 0;
    },
    sync() { /* world-unit sizes */ },
    dispose() { buf.dispose(); mesh.dispose(false, true); },
  };
  return S;
}

/** A sky drawn on the far plane from a direction-only view: no radius to outgrow, never clipped, always behind. */
export function makeSkyDome(scene: any, name: string, fsBody: string, uniforms: Array<[string, string]>) {
  const BA = B();
  const VS = `
attribute position: vec3f;
uniform view: mat4x4f;
uniform projection: mat4x4f;
varying vD: vec3f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let c = uniforms.view * vec4f(vertexInputs.position, 0.0);
  let p = uniforms.projection * vec4f(c.xyz, 1.0);
  vertexOutputs.position = vec4f(p.x, p.y, p.w * 0.99999, p.w);
  vertexOutputs.vD = vertexInputs.position;
}`;
  const FS = uniforms.map(([n, t]) => `uniform ${n}: ${t};`).join('\n') + `
varying vD: vec3f;
${fsBody}`;
  const mesh = BA.MeshBuilder.CreateSphere(name, { diameter: 2, segments: 24, sideOrientation: BA.Mesh.DOUBLESIDE }, scene);
  const mat = wgslMaterial(scene, name, VS, FS, { attributes: ['position'], uniforms: ['view', 'projection', ...uniforms.map((u) => u[0])], blend: 'none', depthWrite: false });
  mesh.material = mat; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.applyFog = false; mesh.infiniteDistance = true;
  mesh.metadata = { aid: true, sky: true, demo: true };
  return { mesh, mat };
}

export const c3 = (c: RGB) => new (B().Color3)(c[0], c[1], c[2]);
export const v3 = (x: number, y: number, z: number) => new (B().Vector3)(x, y, z);
