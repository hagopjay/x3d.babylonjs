import type { DemoDef, DemoHost, DemoLive, Params } from './types';
import { makeSprites, ramp, rng, wgslMaterial, type RGB } from './fx';

/** Fusion Field Lab: exact Solov'ev tokamak, Biot-Savart heliotron and a near-axis quasi-helical stellarator from x3d.scivis,
 *  drawn by the Babylon engine with glowing field lines, ion comets, plasma dust and a physics self-check panel. */

let libs: Promise<any> | null = null;
const load = () => libs || (libs = (async () => {
  await import('./scivis/luxkit.js' as any);
  await import('./scivis/fusion-core.js' as any);
  await import('./scivis/fusion-gen.js' as any);
  return (window as any).__FusionScenes;
})());

const MACHINES: Record<string, { title: string; radius: number; floorY: number }> = {
  tokamak: { title: 'Tokamak', radius: 12, floorY: -6.4 },
  heliotron: { title: 'Heliotron', radius: 8, floorY: -3.8 },
  quasi: { title: 'Stellarator', radius: 8, floorY: -3.2 },
};

const LAYERS: Record<string, RegExp> = {
  coils: /^(coil|col)/, wall: /^wall/, lines: /^line/, surfaces: /^(surf|cap|shell|skin)/, axis: /^(line_axis|axis)/,
};

const PALETTES: Record<string, RGB[]> = {
  plasma: [[1, .55, .2], [1, .25, .45], [.6, .3, 1]],
  ion: [[.3, .9, 1], [.5, .6, 1], [.9, .95, 1]],
  solar: [[1, .95, .7], [1, .7, .2], [1, .4, .15]],
  aurora: [[.2, 1, .6], [.2, .8, 1], [.7, .4, 1]],
};

interface Poly { pts: Float32Array; cum: Float32Array; len: number }

function extractLines(xml: string): Poly[] {
  const out: Poly[] = [];
  const re = /<Shape DEF='(line[^']*)'>.*?spine='([^']*)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const v = m[2].trim().split(/\s+/).map(Number);
    const n = Math.floor(v.length / 3);
    if (n < 4) continue;
    const pts = new Float32Array(n * 3), cum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pts[i * 3] = v[i * 3]; pts[i * 3 + 1] = v[i * 3 + 1]; pts[i * 3 + 2] = v[i * 3 + 2];
      if (i) cum[i] = cum[i - 1] + Math.hypot(pts[i * 3] - pts[i * 3 - 3], pts[i * 3 + 1] - pts[i * 3 - 2], pts[i * 3 + 2] - pts[i * 3 - 1]);
    }
    out.push({ pts, cum, len: cum[n - 1] });
  }
  return out;
}

function at(poly: Poly, s: number, o: Float32Array, k: number) {
  const { cum, pts, len } = poly;
  s = ((s % len) + len) % len;
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
  const t = (s - cum[lo]) / Math.max(1e-9, cum[hi] - cum[lo]);
  o[k] = pts[lo * 3] + (pts[hi * 3] - pts[lo * 3]) * t;
  o[k + 1] = pts[lo * 3 + 1] + (pts[hi * 3 + 1] - pts[lo * 3 + 1]) * t;
  o[k + 2] = pts[lo * 3 + 2] + (pts[hi * 3 + 2] - pts[lo * 3 + 2]) * t;
}

const TRAIL = 9;

const FLOOR_VS = `
attribute position: vec3f;
uniform worldViewProjection: mat4x4f;
varying vP: vec2f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  vertexOutputs.position = uniforms.worldViewProjection * vec4f(vertexInputs.position, 1.0);
  vertexOutputs.vP = vertexInputs.position.xy;
}`;
const FLOOR_FS = (R: number) => `
uniform uT: f32;
uniform uC: vec3f;
uniform uK: f32;
varying vP: vec2f;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let v = fragmentInputs.vP;
  let r = length(v);
  let rings = pow(0.5 + 0.5 * sin(r * 1.6 - uniforms.uT * 0.8), 6.0) * 0.35;
  let fall = pow(clamp(1.0 - r / ${R.toFixed(1)}, 0.0, 1.0), 2.2);
  let spokes = pow(0.5 + 0.5 * cos(atan2(v.y, v.x) * 24.0), 14.0) * 0.07;
  fragmentOutputs.color = vec4f(uniforms.uC * (fall * (0.12 + rings + spokes)) * uniforms.uK, 1.0);
}`;

/** the emissive (or diffuse) colour of a Standard or PBR material, read and written as an RGB triple */
const emis = (m: any) => m.emissiveColor;
const base = (m: any) => m.albedoColor || m.diffuseColor;

function makeLive(xml: string, machine: string) {
  return (host: DemoHost, p: Params): DemoLive => {
    const { B: BA, scene } = host, M = MACHINES[machine], rand = rng(7);
    const polys = extractLines(xml);
    // field lines: darker bodies, the glow carried by the emissive colour (Babylon's GlowLayer and bloom pick it up)
    const glowBase = new Map<any, [number, number, number]>();
    for (const o of host.objects(/^line/)) {
      const m = o.material; if (!m || glowBase.has(m) || !emis(m)) continue;
      const e = emis(m); glowBase.set(m, [e.r, e.g, e.b]);
      const b = base(m); if (b) b.scaleInPlace(0.2);
      if ('roughness' in m) m.roughness = 1;
    }
    // --- ion comets
    const MAXC = 900;
    const cm = makeSprites(scene, MAXC * TRAIL, { soft: 2.6, glow: true }); host.add(cm);
    const st = Array.from({ length: MAXC }, () => ({ l: 0, s: 0, v: 0, h: rand(), z: .6 + rand() * .8 }));
    for (const c of st) { c.l = Math.floor(rand() * Math.max(1, polys.length)); c.s = rand() * (polys[c.l]?.len || 1); c.v = .6 + rand() * .9; }
    // --- dust
    const NDUST = 1400, dust = makeSprites(scene, NDUST, { soft: 1.8 }); host.add(dust);
    const dp = new Float32Array(NDUST * 3), dv = new Float32Array(NDUST * 3);
    for (let i = 0; i < NDUST; i++) {
      const r = M.radius * (.35 + rand() * 1.2), th = rand() * 6.283, ph = Math.acos(2 * rand() - 1);
      dp[i * 3] = r * Math.sin(ph) * Math.cos(th); dp[i * 3 + 1] = r * Math.cos(ph) * .7; dp[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
      dv[i * 3] = (rand() - .5) * .12; dv[i * 3 + 1] = (rand() - .5) * .08; dv[i * 3 + 2] = (rand() - .5) * .12;
      const c = ramp([[.4, .5, 1], [1, .6, .8], [.5, .9, 1]], rand());
      dust.col.set(c, i * 3); dust.size[i] = .018 + rand() * .035; dust.alpha[i] = .15 + rand() * .35;
    }
    // --- floor glow disc (a WGSL program; WebGL2 gets the translated GLSL)
    const R = M.radius * 1.9;
    const floor = BA.MeshBuilder.CreateDisc('fusion-floor', { radius: R, tessellation: 96, sideOrientation: BA.Mesh.DOUBLESIDE }, scene);
    const fm = wgslMaterial(scene, 'x3dFusionFloor', FLOOR_VS, FLOOR_FS(R), { attributes: ['position'], uniforms: ['worldViewProjection', 'uT', 'uC', 'uK'], blend: 'add' });
    fm.setVector3('uC', new BA.Vector3(.3, .5, 1)); fm.setFloat('uK', 1); fm.setFloat('uT', 0);
    floor.material = fm; floor.rotation.x = Math.PI / 2; floor.position.y = M.floorY; floor.alphaIndex = 500;
    host.add(floor);

    const state = { count: p.comets, speed: p.speed, size: p.csize, glow: p.glow, pal: p.palette, dust: p.dust, floor: p.floor, spin: p.spin, trail: p.trail };
    const colorOf = (h: number): RGB => ramp(PALETTES[state.pal] || PALETTES.plasma, h);
    const layer = (k: string, on: boolean) => host.objects(LAYERS[k]).forEach((o: any) => { o.isVisible = on; });
    for (const k of ['coils', 'wall', 'lines', 'surfaces']) layer(k, p[k] !== false);
    host.body.autoOrbit = state.spin > 0;
    const applyGlow = () => glowBase.forEach((b, m: any) => { emis(m).set(b[0] * state.glow, b[1] * state.glow, b[2] * state.glow); });
    applyGlow();
    host.applyLook({ bloom: true, bloomWeight: p.bloom, exposure: p.exposure });
    const tmp = new Float32Array(3);
    return {
      set(id, v) {
        if (id in LAYERS) layer(id, !!v);
        else if (id === 'comets') state.count = v;
        else if (id === 'speed') state.speed = v;
        else if (id === 'csize') state.size = v;
        else if (id === 'trail') state.trail = v;
        else if (id === 'palette') state.pal = v;
        else if (id === 'dust') state.dust = v;
        else if (id === 'floor') state.floor = v;
        else if (id === 'glow') { state.glow = v; applyGlow(); }
        else if (id === 'bloom') host.applyLook({ bloom: true, bloomWeight: v });
        else if (id === 'exposure') host.applyLook({ exposure: v });
        else if (id === 'spin') { state.spin = v; host.body.autoOrbit = v > 0; }
      },
      update(t, dt) {
        const n = Math.min(MAXC, state.count | 0);
        let k = 0;
        if (polys.length) {
          const tl = Math.max(1, Math.min(TRAIL, state.trail | 0));
          for (let i = 0; i < n; i++) {
            const c = st[i], P = polys[c.l % polys.length];
            c.s += c.v * state.speed * dt * 2.2 * (1 + .4 * Math.sin(t * .7 + c.h * 9));
            const col = colorOf(c.h);
            for (let j = 0; j < tl; j++, k++) {
              at(P, c.s - j * .07 * state.size * 1.6, tmp, 0);
              cm.pos[k * 3] = tmp[0]; cm.pos[k * 3 + 1] = tmp[1]; cm.pos[k * 3 + 2] = tmp[2];
              const f = 1 - j / tl, b = j === 0 ? 3.5 : 1.6 * f;
              cm.col[k * 3] = col[0] * b; cm.col[k * 3 + 1] = col[1] * b; cm.col[k * 3 + 2] = col[2] * b;
              cm.size[k] = .1 * state.size * (.35 + .65 * f) * c.z; cm.alpha[k] = f * f;
            }
          }
        }
        cm.commit(k);
        const nd = state.dust > 0 ? Math.floor(NDUST * state.dust) : 0;
        for (let i = 0; i < nd; i++) {
          dp[i * 3] += dv[i * 3] * dt; dp[i * 3 + 1] += dv[i * 3 + 1] * dt; dp[i * 3 + 2] += dv[i * 3 + 2] * dt;
          const tw = .55 + .45 * Math.sin(t * 1.3 + i);
          dust.pos[i * 3] = dp[i * 3]; dust.pos[i * 3 + 1] = dp[i * 3 + 1]; dust.pos[i * 3 + 2] = dp[i * 3 + 2];
          dust.alpha[i] = (.12 + .3 * ((i * 0.618) % 1)) * tw;
        }
        dust.commit(nd);
        floor.isVisible = !!state.floor; fm.setFloat('uT', t % 1000);
      },
      dispose() { glowBase.forEach((b, m: any) => { emis(m).set(b[0], b[1], b[2]); }); host.body.autoOrbit = false; },
    };
  };
}

export const fusionDemo: DemoDef = {
  id: 'fusion',
  title: 'Fusion Field Lab',
  tagline: 'Exact magnetic cages: tokamak, heliotron and stellarator',
  glyph: '☀',
  accent: '#ffb454',
  about: 'Flux surfaces, field lines and coils computed from the real equations: an analytic Solov’ev tokamak equilibrium (R₀ 6.2 m, B₀ 5.3 T, κ 1.7, δ 0.33), a Biot–Savart helical-coil heliotron with traced field lines, and a first-order near-axis quasi-helical stellarator. Ion comets ride the exact field lines. “Run physics checks” re-derives divergence-free B, force balance and the safety factor in your browser, with deliberately broken controls that must fail.',
  credit: 'Physics and generators from x3d.scivis (hagsmac).',
  look: { tone: 'aces', exposure: 1.0, bloom: true, bloomThreshold: 0.8, bloomWeight: 0.4, bloomKernel: 60, vignette: true, vignetteWeight: 1.1, grain: true, grainIntensity: 3, fxaa: true, envPreset: 'observatory', envIntensity: 0.35, shadows: false, showGrid: false, ao: false, glow: true, glowIntensity: 0.45 },
  controls: [
    { id: 'machine', label: 'Machine', type: 'select', group: 'Machine', rebuild: true, value: 'tokamak', options: [{ value: 'tokamak', label: 'Tokamak (ITER-shaped)' }, { value: 'heliotron', label: 'Heliotron (two helical coils)' }, { value: 'quasi', label: 'Quasi-helical stellarator' }] },
    { id: 'open', label: 'Cutaway opening', type: 'range', min: 40, max: 170, step: 5, value: 115, group: 'Machine', rebuild: true, when: (p) => p.machine === 'tokamak', hint: 'How much of the torus is cut away to show the nested flux surfaces.' },
    { id: 'r', label: 'Skin radius', type: 'range', min: 0.03, max: 0.12, step: 0.005, value: 0.085, group: 'Machine', rebuild: true, when: (p) => p.machine === 'quasi' },
    { id: 'coils', label: 'Coils', type: 'toggle', value: true, group: 'Layers', when: (p) => p.machine !== 'quasi' },
    { id: 'wall', label: 'Vessel wall', type: 'toggle', value: true, group: 'Layers', when: (p) => p.machine === 'tokamak' },
    { id: 'surfaces', label: 'Flux surfaces', type: 'toggle', value: true, group: 'Layers' },
    { id: 'lines', label: 'Field lines', type: 'toggle', value: true, group: 'Layers' },
    { id: 'comets', label: 'Ion comets', type: 'range', min: 0, max: 900, step: 10, value: 320, group: 'Particles' },
    { id: 'speed', label: 'Comet speed', type: 'range', min: 0, max: 4, step: 0.05, value: 1.2, group: 'Particles' },
    { id: 'csize', label: 'Comet size', type: 'range', min: 0.3, max: 3, step: 0.05, value: 1.7, group: 'Particles' },
    { id: 'trail', label: 'Trail length', type: 'range', min: 1, max: 9, step: 1, value: 7, group: 'Particles' },
    { id: 'palette', label: 'Comet colours', type: 'select', value: 'plasma', group: 'Particles', options: [{ value: 'plasma', label: 'Plasma' }, { value: 'ion', label: 'Ion blue' }, { value: 'solar', label: 'Solar' }, { value: 'aurora', label: 'Aurora' }] },
    { id: 'dust', label: 'Plasma dust', type: 'range', min: 0, max: 1, step: 0.05, value: 0.7, group: 'Atmosphere' },
    { id: 'floor', label: 'Glow floor', type: 'toggle', value: true, group: 'Atmosphere' },
    { id: 'glow', label: 'Line glow', type: 'range', min: 0, max: 6, step: 0.1, value: 0.8, group: 'Look' },
    { id: 'bloom', label: 'Bloom', type: 'range', min: 0, max: 1.6, step: 0.05, value: 0.4, group: 'Look' },
    { id: 'exposure', label: 'Exposure', type: 'range', min: 0.5, max: 2.2, step: 0.05, value: 1.0, group: 'Look' },
    { id: 'spin', label: 'Auto-rotate', type: 'toggle', value: false, group: 'Look' },
  ],
  presets: [
    { name: 'ITER cutaway', values: { machine: 'tokamak', open: 115, comets: 260, palette: 'plasma' } },
    { name: 'Open book', values: { machine: 'tokamak', open: 165, comets: 420, palette: 'solar' } },
    { name: 'Helical cage', values: { machine: 'heliotron', comets: 360, palette: 'ion' } },
    { name: 'Quasi-helical', values: { machine: 'quasi', comets: 300, palette: 'aurora', r: 0.085 } },
    { name: 'Particle storm', values: { comets: 900, speed: 2.4, trail: 9, csize: 1.4, glow: 3.5, bloom: 0.9 } },
    { name: 'Blueprint calm', values: { comets: 0, dust: 0.2, glow: 1.2, bloom: 0.25, palette: 'ion' } },
  ],
  actions: [{
    id: 'checks',
    label: 'Run physics checks',
    async run(p) {
      const S = await load();
      const sc = S[p.machine] || S.tokamak;
      const rows = await sc.witness({ open: p.open, r: p.r });
      const esc = (s: string) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
      return rows.map((r: any) => {
        const ok = r.control ? r.pass : r.pass;
        const tag = r.control ? (ok ? 'FAILS, AS IT MUST' : 'DID NOT FAIL') : (ok ? 'AGREE' : 'FAR');
        return `<div class="chk ${ok ? 'ok' : 'bad'}"><b>${esc(r.name)}</b><span>${tag}</span><i>${esc(r.value)}</i></div>`;
      }).join('');
    },
  }],
  async build(p) {
    const S = await load();
    const machine = MACHINES[p.machine] ? p.machine : 'tokamak';
    const sc = S[machine];
    const b = await sc.build({ open: p.open, r: p.r });
    const xml: string = b.xml;
    return { xml, name: `Fusion Field Lab · ${MACHINES[machine].title}`, note: sc.sub, live: makeLive(xml, machine) };
  },
};
