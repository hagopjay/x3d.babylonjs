import type { DemoDef, DemoHost, DemoLive, Params } from './types';
import { makeSkyDome, makeSprites, ramp, rng, wgslMaterial, type RGB } from './fx';

/** Khufu, laid stone by stone: the Great Pyramid as up to ~970,000 lit stone splats, one cluster per masonry block, on a relightable
 *  X3D Giza plateau (terrain, Khafre, Menkaure, the queens' pyramids, mastabas, a sphinx). Inspired by the PolyXandria Giza page. */

const f = (n: number) => +n.toFixed(2);
const v3 = (a: number[]) => a.map(f).join(' ');
const B = 230.34, H = 146.6;           // Khufu: base and height in metres
const MAXSPLATS = 970_654;

// ---------------------------------------------------------------------------------------------------------------- sun and sky
const SUN_COL: Array<[number, RGB]> = [[-4, [1, .3, .1]], [3, [1, .5, .22]], [10, [1, .72, .42]], [25, [1, .9, .74]], [60, [1, .96, .9]]];
const HOR: Array<[number, RGB]> = [[-12, [.03, .04, .09]], [-3, [.34, .2, .27]], [3, [1, .55, .3]], [14, [.97, .78, .6]], [40, [.76, .84, .94]], [80, [.7, .8, .95]]];
const ZEN: Array<[number, RGB]> = [[-12, [.005, .008, .03]], [-3, [.05, .07, .2]], [6, [.2, .3, .6]], [25, [.16, .34, .78]], [80, [.12, .3, .82]]];
function byElev(stops: Array<[number, RGB]>, e: number): RGB {
  if (e <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) if (e <= stops[i][0]) { const [e0, c0] = stops[i - 1], [e1, c1] = stops[i], k = (e - e0) / (e1 - e0); return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k]; }
  return stops[stops.length - 1][1];
}
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Shaders are written once in Babylon's WGSL dialect; on WebGL2 src/engine/x3d-wgsl-glsl.js translates them to GLSL.
const SKY_FS = `
fn h31(p0: vec3f) -> f32 {
  var p = fract(p0 * 0.3183099 + 0.1);
  p = p * 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let d = normalize(fragmentInputs.vD);
  let e = d.y;
  let s = normalize(uniforms.uSun);
  var c = mix(uniforms.uHor, uniforms.uZen, pow(smoothstep(-0.05, 0.8, e), 0.6));
  c = mix(c, uniforms.uHor * 0.7, 1.0 - smoothstep(-0.3, 0.0, e));
  let sd = max(dot(d, s), 0.0);
  c = c + uniforms.uSunCol * (pow(sd, 6.0) * 0.25 + pow(sd, 60.0) * 0.5 + smoothstep(0.99982, 0.99994, sd) * 14.0) * (1.0 + uniforms.uHaze * 0.5);
  let q = d * 210.0;
  let r = h31(floor(q));
  let st = step(0.972, r) * (1.0 - smoothstep(0.0, 0.36, length(fract(q) - vec3f(0.5)))) * (0.6 + 0.4 * sin(uniforms.uT * (1.0 + r * 4.0) + r * 30.0)) * uniforms.uStars * smoothstep(0.0, 0.15, e);
  c = c + vec3f(0.8, 0.88, 1.0) * st * 2.2;
  let md = -s;
  c = c + vec3f(0.8, 0.85, 1.0) * (smoothstep(0.9996, 0.9998, dot(d, md)) * 3.0) * uniforms.uStars * step(0.0, md.y);
  fragmentOutputs.color = vec4f(c, 1.0);
}`;
const SKY_UNIFORMS: Array<[string, string]> = [['uZen', 'vec3f'], ['uHor', 'vec3f'], ['uSun', 'vec3f'], ['uSunCol', 'vec3f'], ['uStars', 'f32'], ['uT', 'f32'], ['uHaze', 'f32']];

// Oriented stone surfels. The three.js version drew screen-space points; here every splat is a small elliptical quad laid
// in the plane of its face (sand grains face the eye), stretched along the course, lit per splat on the GPU and drawn opaque
// with a discard: no sorting, no holes at grazing angles, the same look on WebGPU and WebGL2, and a world-space size that
// stays put as the camera moves. Stone colour, normal, block uv and course arrive as bytes: 16 bytes of attributes a splat.
const SPLAT_UNIFORMS = ['viewProjection', 'uEye', 'uSize', 'uSand', 'uProg', 'uRelief', 'uVar', 'uHaze', 'uFlashOn', 'uFlashCos', 'uSandFade',
  'uSun', 'uSunCol', 'uSky', 'uGround', 'uTint', 'uHazeCol', 'uFlashPos', 'uFlashDir', 'uFlashCol'];
const SPLAT_VS = `
attribute position: vec3f;
attribute iP: vec3f;
attribute iC: vec4f;
attribute iN: vec4f;
attribute iU: vec4f;
uniform viewProjection: mat4x4f;
uniform uEye: vec3f;
uniform uSize: f32;
uniform uSand: f32;
uniform uProg: f32;
uniform uRelief: f32;
uniform uVar: f32;
uniform uHaze: f32;
uniform uFlashOn: f32;
uniform uFlashCos: f32;
uniform uSandFade: f32;
uniform uSun: vec3f;
uniform uSunCol: vec3f;
uniform uSky: vec3f;
uniform uGround: vec3f;
uniform uTint: vec3f;
uniform uHazeCol: vec3f;
uniform uFlashPos: vec3f;
uniform uFlashDir: vec3f;
uniform uFlashCol: vec3f;
varying vCol: vec3f;
varying vQ: vec2f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let aN = vertexInputs.iN;
  let aU = vertexInputs.iU;
  let wall = step(0.5, aN.w);
  let vis = step(aU.w, uniforms.uProg + 0.0005);
  let n0 = normalize(aN.xyz + vec3f(0.0, 0.0001, 0.0));
  let u = aU.x;
  let v = aU.y;
  let eu = 1.0 - smoothstep(0.0, 0.14, min(u, 1.0 - u));
  let tv = smoothstep(0.72, 1.0, v);
  let bv = 1.0 - smoothstep(0.0, 0.1, v);
  let rel = uniforms.uRelief * aN.w;
  let up = vec3f(0.0, 1.0, 0.0);
  let c = vertexInputs.iP - n0 * ((tv * 0.2 + eu * 0.1 + bv * 0.05) * rel);
  let N = normalize(n0 + up * (tv * 1.1 * rel) - up * (bv * 0.5 * rel));
  let ao = 1.0 - (eu * 0.35 + tv * 0.15 + bv * 0.3) * rel;
  let ndl = max(dot(N, uniforms.uSun), 0.0);
  let base = pow(vertexInputs.iC.rgb, vec3f(2.2)) * uniforms.uTint * (1.0 + (aU.z - 0.5) * uniforms.uVar);
  let amb = mix(uniforms.uGround, uniforms.uSky, N.y * 0.5 + 0.5);
  var lit = base * (uniforms.uSunCol * ndl + amb) * ao;
  let toP = c - uniforms.uFlashPos;
  let fd = length(toP);
  let fdir = toP / max(fd, 0.001);
  let cone = smoothstep(uniforms.uFlashCos, uniforms.uFlashCos + 0.05, dot(fdir, uniforms.uFlashDir));
  let reach = max(1.0 - fd / 2500.0, 0.0);   // the same range law as the Babylon spot light that lights the X3D buildings
  lit = lit + base * uniforms.uFlashCol * (cone * mix(0.7, max(dot(N, -fdir), 0.0), wall) * uniforms.uFlashOn * reach * reach * 1.6);
  let toE = uniforms.uEye - c;
  let dist = length(toE);
  let fog = 1.0 - exp(-dist * uniforms.uHaze * 0.0005);
  vertexOutputs.vCol = mix(lit, uniforms.uHazeCol, clamp(fog, 0.0, 0.92));
  // size: world units, never below about a pixel; sand thins out with distance
  let sandK = 1.0 - smoothstep(uniforms.uSandFade * 0.5, uniforms.uSandFade, dist);
  let r = max(mix(uniforms.uSand, uniforms.uSize, wall), dist * 0.0011) * vis * mix(sandK, 1.0, wall);
  // basis: the face plane for stone, the eye plane for sand
  let axis = normalize(mix(toE / max(dist, 0.001), n0, wall));
  let tr = cross(up, axis);
  let T = select(normalize(tr), vec3f(1.0, 0.0, 0.0), dot(tr, tr) < 0.000001);
  let Bt = cross(axis, T);
  let q = vertexInputs.position.xy;
  let stretch = mix(1.0, 1.5, wall);
  let p = c + (T * (q.x * stretch) + Bt * q.y) * r + axis * (0.02 * wall);
  vertexOutputs.position = uniforms.viewProjection * vec4f(p, 1.0);
  vertexOutputs.vQ = q;
}`;
const SPLAT_FS = `
varying vCol: vec3f;
varying vQ: vec2f;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let r = dot(fragmentInputs.vQ, fragmentInputs.vQ);
  if (r > 1.0) { discard; }
  fragmentOutputs.color = vec4f(fragmentInputs.vCol * (1.0 - 0.18 * r), 1.0);
}`;

// ---------------------------------------------------------------------------------------------------------------- splat generation
interface SplatData { n: number; pos: Float32Array; col: Uint8Array; nor: Int8Array; uv: Uint8Array; courses: number; groundStart: number }

function genSplats(seed: number): SplatData {
  const rand = rng(seed * 104729 + 3);
  const faces = [0, 1, 2, 3].map((i) => { const a = i * Math.PI / 2; return { c: Math.cos(a), s: Math.sin(a) }; });
  // course heights: thick at the base, thin at the top
  const ys: number[] = [0];
  while (ys[ys.length - 1] < H) { const y = ys[ys.length - 1]; ys.push(Math.min(H, y + (1.15 - .62 * (y / H)) * (.92 + rand() * .16))); }
  const NC = ys.length - 1;
  const half = (y: number) => (B / 2) * (1 - y / H);
  const nF = [0, (B / 2) / H, -1], nl = Math.hypot(nF[1], nF[2]), n0 = [0, nF[1] / nl, nF[2] / nl];
  // pass 1: count blocks to size the arrays
  const GROUND = 150_000, dens = MAXSPLATS / (2 * B * Math.hypot(H, B / 2));
  const total = MAXSPLATS + GROUND;
  const pos = new Float32Array(total * 3), col = new Uint8Array(total * 4), nor = new Int8Array(total * 4), uv = new Uint8Array(total * 4);
  const perm = new Uint32Array(MAXSPLATS); for (let i = 0; i < MAXSPLATS; i++) perm[i] = i;
  for (let i = MAXSPLATS - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  let k = 0;
  const put = (slot: number, p: number[], c: RGB, nn: number[], u: number, v: number, r: number, cs: number, w: number) => {
    pos[slot * 3] = p[0]; pos[slot * 3 + 1] = p[1]; pos[slot * 3 + 2] = p[2];
    col[slot * 4] = Math.max(0, Math.min(255, c[0] * 255)); col[slot * 4 + 1] = Math.max(0, Math.min(255, c[1] * 255)); col[slot * 4 + 2] = Math.max(0, Math.min(255, c[2] * 255));
    nor[slot * 4] = nn[0] * 127; nor[slot * 4 + 1] = nn[1] * 127; nor[slot * 4 + 2] = nn[2] * 127; nor[slot * 4 + 3] = w * 127;
    uv[slot * 4] = u * 255; uv[slot * 4 + 1] = v * 255; uv[slot * 4 + 2] = r * 255; uv[slot * 4 + 3] = cs * 255;
  };
  for (let ci = 0; ci < NC && k < MAXSPLATS; ci++) {
    const y0 = ys[ci], y1 = ys[ci + 1], hh = (y1 - y0) * Math.hypot(1, (B / 2) / H);
    const cst = ci / NC;
    for (let fi = 0; fi < 4; fi++) {
      const { c: ca, s: sa } = faces[fi];
      const wMid = half((y0 + y1) / 2);
      let x = -wMid, firstBlock = ci % 2 === 1;      // odd courses start with a half block: staggered joints
      while (x < wMid && k < MAXSPLATS) {
        const bw = firstBlock ? .35 + rand() * .8 : 1.1 + rand() * 1.1, xe = Math.min(wMid, x + bw);
        firstBlock = false;
        if (xe - x < .25) { x = xe; continue; }
        // block colour: warm limestone with a few paler and darker stones, dust at the foot, a sun-bleached upper third
        const t = rand(), bl = ramp([[.66, .54, .36], [.78, .66, .46], [.86, .77, .58]], t * t * .6 + t * .4 + (rand() - .5) * .1);
        const foot = Math.max(0, 1 - y0 / 14), bleach = smooth(.5, 1, y0 / H) * .06;
        const mean: RGB = [bl[0] * (1 - foot * .25) + foot * .16 + bleach, bl[1] * (1 - foot * .25) + foot * .1 + bleach, bl[2] * (1 - foot * .25) + foot * .02 + bleach];
        const cnt = Math.max(1, Math.round((xe - x) * hh * dens * (.7 + rand() * .6)));
        for (let s = 0; s < cnt && k < MAXSPLATS; s++, k++) {
          const u = (s % Math.ceil(Math.sqrt(cnt)) + rand()) / Math.ceil(Math.sqrt(cnt)), v = (Math.floor(s / Math.ceil(Math.sqrt(cnt))) + rand()) / Math.ceil(Math.sqrt(cnt));
          const uu = Math.min(.999, u), vv = Math.min(.999, v);
          const py = y0 + (y1 - y0) * vv, hp = half(py), px = Math.max(-hp, Math.min(hp, x + (xe - x) * uu)), pz = -hp;
          // rotate around Y by the face
          const wx = px * ca + pz * sa, wz = -px * sa + pz * ca;
          const nx = n0[0] * ca + n0[2] * sa, nz = -n0[0] * sa + n0[2] * ca;
          const jit = (rand() - .5) * .08;
          put(perm[k], [wx + jit, py, wz + jit], [mean[0] * (.92 + rand() * .16), mean[1] * (.92 + rand() * .16), mean[2] * (.92 + rand() * .16)], [nx, n0[1], nz], uu, vv, rand(), cst, 1);
        }
        x = xe;
      }
    }
  }
  // slots the block layout did not reach repeat earlier splats so the buffer has no stray points
  for (let q = k; q < MAXSPLATS && k > 0; q++) { const src = perm[Math.floor(rand() * k)], dst = perm[q]; for (let c = 0; c < 3; c++) pos[dst * 3 + c] = pos[src * 3 + c]; for (let c = 0; c < 4; c++) { col[dst * 4 + c] = col[src * 4 + c]; nor[dst * 4 + c] = nor[src * 4 + c]; uv[dst * 4 + c] = uv[src * 4 + c]; } }
  const nMain = k;
  // sand around the plateau: small points fading with distance
  const g0 = MAXSPLATS;
  for (let i = 0; i < GROUND; i++) {
    const a = rand() * 6.2832, r = 118 + Math.pow(rand(), 1.7) * 900, px = Math.cos(a) * r, pz = Math.sin(a) * r;
    const t = rand(), c = ramp([[.72, .58, .38], [.84, .7, .48], [.9, .8, .6]], t);
    put(g0 + i, [px, .02 + rand() * .2, pz], [c[0], c[1], c[2]], [0, 1, 0], rand(), .5, rand(), 0, 0);
  }
  void nMain;
  return { n: total, pos, col, nor, uv, courses: NC, groundStart: g0 };
}

// ---------------------------------------------------------------------------------------------------------------- X3D scene
const noise2 = (x: number, y: number) => { const h = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }; const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy); return (h(ix, iy) * (1 - ux) + h(ix + 1, iy) * ux) * (1 - uy) + (h(ix, iy + 1) * (1 - ux) + h(ix + 1, iy + 1) * ux) * uy; };

function buildX3D(p: Params) {
  const rand = rng(Math.floor(p.seed) * 31 + 7);
  const ap = (c: RGB, r = .9, m = 0, e?: RGB) => `<Appearance><PhysicalMaterial baseColor='${v3(c)}' roughness='${r}' metallic='${m}'${e ? ` emissiveColor='${v3(e)}'` : ''}/></Appearance>`;
  const out: string[] = [];
  // terrain: a flat plateau with dunes outside it
  const N = 181, SP = 20, CX = 450, CZ = 450, half = (N - 1) / 2 * SP;
  const hts: number[] = [], cols: number[] = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = CX - half + i * SP, z = CZ - half + j * SP, d = Math.hypot(x - CX, z - CZ), m = smooth(1150, 1750, d);
    const dune = Math.pow(noise2(x * .0035 + 3, z * .0035) * .7 + noise2(x * .009, z * .009 + 9) * .3, 1.6) * 70 - 10;
    const ripple = noise2(x * .06, z * .06) * .4;
    hts.push(f(m * dune + (1 - m) * (ripple * .3 - .15) - (d < 1750 ? 0 : 0)));
    const t = noise2(x * .02, z * .02), c = ramp([[.66, .53, .35], [.82, .68, .46], [.9, .8, .6]], t * .8 + (1 - m) * .1);
    cols.push(f(c[0]), f(c[1]), f(c[2]));
  }
  out.push(`<Transform translation='${v3([CX - half, 0, CZ - half])}'><Shape DEF='terrain'><Appearance><PhysicalMaterial baseColor='1 1 1' roughness='1'/></Appearance><ElevationGrid xDimension='${N}' zDimension='${N}' xSpacing='${SP}' zSpacing='${SP}' creaseAngle='1.2' colorPerVertex='true' height='${hts.join(' ')}'><Color color='${cols.join(' ')}'/></ElevationGrid></Shape></Transform>`);

  const pyramid = (x: number, z: number, b: number, h: number, c: RGB, capFrac = 0, name = '') => {
    const hb = b / 2;
    const body = `<Shape${name ? ` DEF='${name}'` : ''}>${ap(c, .85)}<IndexedFaceSet solid='false' creaseAngle='0' coordIndex='0 1 4 -1 1 2 4 -1 2 3 4 -1 3 0 4 -1'><Coordinate point='${v3([-hb, 0, -hb, hb, 0, -hb, hb, 0, hb, -hb, 0, hb, 0, h, 0])}'/></IndexedFaceSet></Shape>`;
    let cap = '';
    if (capFrac > 0) { const ch = h * capFrac, cb = hb * capFrac; cap = `<Shape>${ap([.92, .9, .84], .5)}<IndexedFaceSet solid='false' creaseAngle='0' coordIndex='0 1 4 -1 1 2 4 -1 2 3 4 -1 3 0 4 -1'><Coordinate point='${v3([-cb * 1.003, h - ch, -cb * 1.003, cb * 1.003, h - ch, -cb * 1.003, cb * 1.003, h - ch, cb * 1.003, -cb * 1.003, h - ch, cb * 1.003, 0, h + .3, 0])}'/></IndexedFaceSet></Shape>`; }
    return `<Transform translation='${v3([x, 0, z])}'>${body}${cap}</Transform>`;
  };
  out.push(pyramid(500, 470, 215.3, 143.5, [.78, .67, .5], .22, 'khafre'));
  out.push(pyramid(930, 990, 102.2, 65.5, [.7, .52, .4], 0, 'menkaure'));
  [[-62, 0], [0, 0], [62, 0]].forEach(([dz], i) => out.push(pyramid(185 + 6, dz + 20, 49, i === 1 ? 30 : 28, [.8, .68, .5])));
  [[-.7, 1000], [.7, 1000], [0, 1180]].forEach(([dx, dz]) => out.push(pyramid(930 + dx * 90, 990 + (dz - 1000) * 0.5 + 60, 30, 20, [.74, .6, .44])));
  // mastabas west of Khufu
  for (let i = 0; i < 5; i++) for (let j = 0; j < 12; j++) {
    const x = -230 - i * 36 + (rand() - .5) * 6, z = -170 + j * 30 + (rand() - .5) * 6, w = 12 + rand() * 8, d = 7 + rand() * 6, hh = 3 + rand() * 3;
    out.push(`<Transform translation='${v3([x, hh / 2, z])}'><Shape>${ap([.8, .68, .48], .95)}<Box size='${v3([w, hh, d])}'/></Shape></Transform>`);
  }
  // a low-poly sphinx lying along +z, facing -z
  const sph = (pos: number[], s: number[], c: RGB, d?: string) => `<Transform translation='${v3(pos)}'><Shape${d ? ` DEF='${d}'` : ''}>${ap(c, .9)}<Box size='${v3(s)}'/></Shape></Transform>`;
  const sc: RGB = [.82, .7, .5];
  out.push(`<Transform translation='300 0 250'>${sph([0, 4, 0], [19, 8, 40], sc)}${sph([0, 9, 4], [17, 9, 32], sc)}${sph([-6.5, 2.2, -27], [4.5, 4.4, 20], sc)}${sph([6.5, 2.2, -27], [4.5, 4.4, 20], sc)}${sph([0, 14.5, -17], [8.4, 10, 8], [.78, .66, .46])}${sph([0, 21, -17], [11, 3.2, 9], [.2, .35, .62])}</Transform>`);
  // sun and a soft fill
  out.push(`<DirectionalLight DEF='sun' direction='-.4 -.5 .75' color='1 .9 .75' intensity='1.2' shadows='true'/>`);
  out.push(`<DirectionalLight DEF='skyfill' direction='.3 -.4 -.8' color='.5 .6 .9' intensity='.18'/>`);

  const views: Array<[string, number[], number[]]> = [
    ['Approach down the axis', [0, 11, -760], [0, 62, 0]],
    ['Corner', [330, 34, -330], [0, 72, 0]],
    ['Foot of the wall', [95, 3.2, -138], [10, 46, -115]],
    ['Three pyramids', [-760, 190, 560], [420, 50, 520]],
    ['Bird’s-eye', [260, 470, -560], [0, 10, 40]],
    ['Sphinx and Khufu', [420, 22, 150], [110, 50, -20]],
  ];
  const vp = views.map(([n, e, t]) => {
    const dx = t[0] - e[0], dy = t[1] - e[1], dz = t[2] - e[2], yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
    const q = [cy * sp, sy * cp, -sy * sp, cy * cp], ang = 2 * Math.acos(Math.min(1, q[3])), s = Math.sqrt(1 - q[3] * q[3]) || 1;
    return `<Viewpoint description='${n}' position='${v3(e)}' centerOfRotation='${v3(t)}' orientation='${f(q[0] / s)} ${f(q[1] / s)} ${f(q[2] / s)} ${f(ang)}' fieldOfView='.75'/>`;
  }).join('');
  return `<?xml version='1.0' encoding='UTF-8'?>\n<X3D profile='Full' version='4.1'><head><meta name='title' content='Khufu, laid stone by stone'/></head><Scene><WorldInfo title='Khufu, laid stone by stone' info='"Procedural Giza plateau generated by x3d.babylonjs. Dimensions after survey values: base 230.34 m, height 146.6 m."'/><NavigationInfo headlight='false' type='"EXAMINE" "ANY"' speed='40'/><Background skyColor='.5 .65 .9' transparency='1'/>${vp}${out.join('')}</Scene></X3D>`;
}

// ---------------------------------------------------------------------------------------------------------------- live layer
const TINTS: Record<string, RGB> = { limestone: [1, 1, 1], granite: [1.0, .62, .6], lapis: [.5, .65, 1.6], gold: [1.7, 1.25, .35], ghost: [1.4, 1.45, 1.6], jade: [.6, 1.25, .8] };

function makeLive(splats: SplatData) {
  return (host: DemoHost, p: Params): DemoLive => {
    const { B: BA, body, scene } = host, engine = scene.getEngine();
    const st = { ...p } as Params;
    const sun = new BA.Vector3(0, 1, 0);
    const V = (c: RGB, k = 1) => new BA.Vector3(c[0] * k, c[1] * k, c[2] * k);
    // sky
    const sky = makeSkyDome(scene, 'x3dGizaSky', SKY_FS, SKY_UNIFORMS); host.add(sky.mesh);

    // the splat cloud: one quad, four instanced attribute streams
    const quad = (name: string, first: number, count: number) => {
      const mesh = new BA.Mesh(name, scene);
      const vd = new BA.VertexData(); vd.positions = [-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]; vd.indices = [0, 1, 3, 0, 3, 2]; vd.applyToMesh(mesh, false);
      const P = splats.pos.slice(first * 3, (first + count) * 3), C = splats.col.slice(first * 4, (first + count) * 4);
      const N = splats.nor.slice(first * 4, (first + count) * 4), U = splats.uv.slice(first * 4, (first + count) * 4);
      const VB = BA.VertexBuffer, bufs = [
        new VB(engine, P, 'iP', false, false, 3, true, 0, 3, VB.FLOAT, false, false, 1),
        new VB(engine, C, 'iC', false, false, 4, true, 0, 4, VB.UNSIGNED_BYTE, true, true, 1),
        new VB(engine, N, 'iN', false, false, 4, true, 0, 4, VB.BYTE, true, true, 1),
        new VB(engine, U, 'iU', false, false, 4, true, 0, 4, VB.UNSIGNED_BYTE, true, true, 1),
      ];
      for (const b of bufs) mesh.setVerticesBuffer(b);
      mesh.material = mat; mesh.alwaysSelectAsActiveMesh = true; mesh.doNotSyncBoundingInfo = true; mesh.isPickable = false;
      mesh.forcedInstanceCount = count; mesh.onDisposeObservable.add(() => bufs.forEach((b) => b.dispose()));
      return mesh;
    };
    const mat = wgslMaterial(scene, 'x3dGizaSplat', SPLAT_VS, SPLAT_FS, { attributes: ['position', 'iP', 'iC', 'iN', 'iU'], uniforms: SPLAT_UNIFORMS, blend: 'none' });
    mat.setVector3('uFlashCol', new BA.Vector3(1, .82, .55)); mat.setVector3('uFlashDir', new BA.Vector3(0, 0, 1)); mat.setVector3('uFlashPos', BA.Vector3.Zero());
    mat.setFloat('uSandFade', 700); mat.setFloat('uFlashOn', 0); mat.setFloat('uFlashCos', .97);
    const cloud = host.add(quad('x3d-giza-stone', 0, splats.groundStart));
    const sand = host.add(quad('x3d-giza-sand', splats.groundStart, splats.n - splats.groundStart));
    const setCount = (n: number) => { cloud.forcedInstanceCount = n; cloud.isVisible = n > 0; };

    // stepped core under the splats: a shadow caster drawn up to `progress`
    const core = (() => {
      const NC = splats.courses, pos: number[] = [], idx: number[] = [], sc = .985;
      const hw = (y: number) => (B / 2) * (1 - y / H) * sc;
      let vi = 0;
      for (let c = 0; c < NC; c++) {
        const a = H * c / NC, b = H * (c + 1) / NC, wa = hw(a), wb = hw(b);
        for (const r of [[-wa, a, -wa], [wa, a, -wa], [wa, a, wa], [-wa, a, wa], [-wb, b, -wb], [wb, b, -wb], [wb, b, wb], [-wb, b, wb]]) pos.push(...r);
        const o = vi; vi += 8;
        for (let s = 0; s < 4; s++) { const s1 = (s + 1) % 4; idx.push(o + s, o + 4 + s1, o + s1, o + s, o + 4 + s, o + 4 + s1); }
        idx.push(o + 4, o + 6, o + 5, o + 4, o + 7, o + 6);
      }
      const mesh = new BA.Mesh('x3d-giza-core', scene), vd = new BA.VertexData(), nor: number[] = [];
      BA.VertexData.ComputeNormals(pos, idx, nor);
      vd.positions = pos; vd.indices = idx; vd.normals = nor; vd.applyToMesh(mesh, false);
      const m = new BA.PBRMaterial('x3d-giza-core', scene); m.albedoColor = new BA.Color3(.42, .34, .22); m.metallic = 0; m.roughness = 1; m.backFaceCulling = false;
      mesh.material = m; mesh.receiveShadows = true;
      return { mesh, mat: m, per: 30, NC, verts: vi };
    })();
    host.add(core.mesh);
    const drawCourses = (prog: number) => {
      const n = Math.max(0, Math.min(core.NC, Math.ceil(prog * core.NC))) * core.per;
      core.mesh.isVisible = n > 0;
      core.mesh.subMeshes = [];
      new BA.SubMesh(0, 0, core.verts, 0, Math.max(3, n), core.mesh);
    };
    // electrum capstone
    const capMat = new BA.PBRMaterial('x3d-giza-cap', scene);
    capMat.albedoColor = new BA.Color3(1, .78, .3); capMat.metallic = 1; capMat.roughness = .18; capMat.emissiveColor = new BA.Color3(1, .6, .15);
    const cap = BA.MeshBuilder.CreateCylinder('x3d-giza-cap', { diameterTop: 0, diameterBottom: 8.4, height: 5.8, tessellation: 4 }, scene);
    cap.rotation.y = Math.PI / 4; cap.position.set(0, H - 2.9 + .3, 0); cap.material = capMat;
    host.add(cap);
    // the core and the capstone cast into the studio's shadow map
    for (const l of scene.lights) { const sg = l.getShadowGenerator?.(); if (sg) { sg.addShadowCaster(core.mesh); sg.addShadowCaster(cap); } }
    const glint = makeSprites(scene, 2, { soft: 1.2, glow: true }); host.add(glint);

    // dust drifting over the sand
    const ND = 2200, dust = makeSprites(scene, ND, { soft: 1.2, blending: 'normal' }); host.add(dust);
    const rand = rng(11), dp = new Float32Array(ND * 3), dph = new Float32Array(ND);
    for (let i = 0; i < ND; i++) { const a = rand() * 6.2832, r = 20 + rand() * 900; dp[i * 3] = Math.cos(a) * r; dp[i * 3 + 1] = rand() * 30; dp[i * 3 + 2] = Math.sin(a) * r; dph[i] = rand() * 6.28; }

    // torch ("lights out"): the splats get it in their shader, the X3D buildings from a Babylon spot light
    const torch = new BA.SpotLight('x3d-giza-torch', new BA.Vector3(0, 10, 0), new BA.Vector3(0, 0, 1), .6, 2, scene);
    torch.diffuse = new BA.Color3(1, .85, .63); torch.specular = torch.diffuse; torch.intensity = 0; torch.range = 2500;
    torch.falloffType = BA.Light.FALLOFF_STANDARD;
    host.add(torch);
    const canvas: HTMLCanvasElement = engine.getRenderingCanvas();
    const ptr = { x: -1, y: -1 };
    const onMove = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top; };
    canvas.addEventListener('pointermove', onMove);

    const apply = () => {
      const e = st.sunEl, az = st.sunAz * Math.PI / 180, ce = Math.cos(e * Math.PI / 180);
      sun.set(Math.sin(az) * ce, Math.sin(e * Math.PI / 180), Math.cos(az) * ce).normalize();
      const sunCol = byElev(SUN_COL, e), hor = byElev(HOR, e), zen = byElev(ZEN, e);
      const up = smooth(-5, 4, e);
      const sm = sky.mat;
      sm.setVector3('uZen', V(zen)); sm.setVector3('uHor', V(hor)); sm.setVector3('uSun', sun); sm.setVector3('uSunCol', V(sunCol));
      sm.setFloat('uStars', st.stars * (1 - smooth(-12, 2, e))); sm.setFloat('uHaze', st.haze);
      const day = e > -3, nightK = Math.max(0, Math.min(1, -e / 12 + .5));
      const lightDir = day ? sun.clone() : sun.negate();
      mat.setVector3('uSun', lightDir);
      mat.setVector3('uSunCol', day ? V(sunCol, 1.7 * Math.max(.04, up)) : V([.55, .66, 1], .3 * nightK));
      mat.setVector3('uSky', V([zen[0] * .9 + hor[0] * .25, zen[1] * .9 + hor[1] * .25, zen[2] * .9 + hor[2] * .25], .6));
      mat.setVector3('uGround', new BA.Vector3(hor[0] * .55 * .7, hor[1] * .45 * .7, hor[2] * .35 * .7));
      mat.setVector3('uHazeCol', V(hor));
      mat.setFloat('uHaze', st.haze);
      host.setField('sun', 'direction', [-lightDir.x, -lightDir.y, -lightDir.z]);
      host.setField('sun', 'color', day ? sunCol : [.55, .66, 1]);
      host.setField('sun', 'intensity', day ? 0.2 + 1.2 * up : .25 * nightK + .05);
      host.setField('skyfill', 'intensity', .1 + .12 * up);
      const t = TINTS[st.tint] || TINTS.limestone;
      core.mat.albedoColor.set(.42 * t[0], .34 * t[1], .22 * t[2]);
      glint.visible = e > -2 && st.progress > .995;
    };
    const applyStatic = () => {
      const t = TINTS[st.tint] || TINTS.limestone;
      mat.setVector3('uTint', V(t));
      // splat half-size grows as the count drops, so a thinner cloud still closes up
      mat.setFloat('uSize', st.splat * .32 / Math.sqrt(Math.max(.05, st.detail))); mat.setFloat('uSand', st.splat * .07);
      mat.setFloat('uRelief', st.relief); mat.setFloat('uVar', st.variance); mat.setFloat('uProg', st.progress);
      setCount(Math.floor(MAXSPLATS * st.detail));
      drawCourses(st.progress);
      cap.isVisible = st.capstone && st.progress > .995; capMat.emissiveColor.set(1, .6, .15).scaleInPlace(.5 + .6 * Math.max(0, Math.sin(st.sunEl * Math.PI / 180)));
      sand.isVisible = !!st.sand;
      torch.intensity = st.torch ? 2.2 * st.torchPower : 0; mat.setFloat('uFlashOn', st.torch ? st.torchPower : 0);
      host.applyLook({ bloomWeight: st.bloom, exposure: st.exposure, bloom: true });
      body.autoOrbit = st.spin > 0;
      apply();
    };
    applyStatic();

    return {
      set(id, val) {
        st[id] = val;
        if (id === 'build' && val && st.progress > .99) st.progress = 0;
        applyStatic();
      },
      update(t, dt) {
        const cam = host.camera(); if (!cam) return;
        const eye = cam.globalPosition;
        mat.setVector3('uEye', eye); sky.mat.setFloat('uT', t % 1000);
        if (st.build) {
          st.progress = Math.min(1, st.progress + dt * st.buildSpeed * .02);
          if (st.progress >= 1) { st.progress = 1; if (st.loop) st.progress = 0; else st.build = false; }
          mat.setFloat('uProg', st.progress);
          drawCourses(st.progress);
          cap.isVisible = st.capstone && st.progress > .995; glint.visible = cap.isVisible;
        }
        // the torch follows the pointer (the screen centre until the pointer moves)
        if (st.torch) {
          const x = ptr.x >= 0 ? ptr.x : canvas.clientWidth / 2, y = ptr.y >= 0 ? ptr.y : canvas.clientHeight / 2;
          const ray = scene.createPickingRay(x, y, BA.Matrix.Identity(), cam), d = ray.direction;
          mat.setVector3('uFlashPos', eye); mat.setVector3('uFlashDir', d);
          mat.setFloat('uFlashCos', Math.cos(.3 * (.6 + .4 * st.torchPower)));
          torch.position.copyFrom(eye); torch.direction.copyFrom(d); torch.angle = .6 * (.6 + .4 * st.torchPower);
        }
        // dust
        let n = 0;
        if (st.dust > 0) {
          const nd = Math.floor(ND * st.dust), sk = byElev(HOR, st.sunEl), vis = smooth(-6, 6, st.sunEl) * .5 + .15;
          for (let i = 0; i < nd; i++) {
            dp[i * 3] += (st.wind * 5 + Math.sin(t * .3 + dph[i]) * .8) * dt; dp[i * 3 + 2] += st.wind * 2 * dt;
            if (dp[i * 3] > 920) dp[i * 3] -= 1840; if (dp[i * 3] < -920) dp[i * 3] += 1840;
            dust.pos[i * 3] = dp[i * 3]; dust.pos[i * 3 + 1] = .8 + (dp[i * 3 + 1] % 30); dust.pos[i * 3 + 2] = dp[i * 3 + 2];
            dust.col[i * 3] = sk[0] * .9; dust.col[i * 3 + 1] = sk[1] * .8; dust.col[i * 3 + 2] = sk[2] * .65;
            dust.size[i] = 3 + (i % 7); dust.alpha[i] = .07 * vis * st.dust; n++;
          }
        }
        dust.commit(n);
        // capstone glint
        glint.pos.set([0, H + .6, 0], 0); glint.col.set([5, 3.4, 1.4], 0); glint.size[0] = 8 + 5 * Math.sin(t * 2.4); glint.alpha[0] = Math.max(0, Math.sin(st.sunEl * Math.PI / 180)) * .8;
        glint.commit(glint.visible ? 1 : 0);
      },
      dispose() { canvas.removeEventListener('pointermove', onMove); body.autoOrbit = false; },
    };
  };
}
let cache: { seed: number; data: SplatData } | null = null;

export const gizaDemo: DemoDef = {
  id: 'giza',
  title: 'Khufu, stone by stone',
  tagline: 'The Great Pyramid as ~970,000 lit stone splats on a relightable Giza',
  glyph: '▲',
  accent: '#e9cf8a',
  about: 'Every masonry course of the Great Pyramid (230.34 m base, 146.6 m high) is laid as a cluster of tens of thousands of Gaussian-style stone splats with block-by-block colour, bevelled joints and per-course relief, drawn as oriented surfels by one WGSL shader (translated to GLSL on WebGL2) and relit live by the sun. Around it the plateau is a real X3D scene: terrain, Khafre, Menkaure, the queens’ pyramids, a mastaba field and a sphinx, with a shadow-casting sun. Drag the sun across the sky, build the pyramid course by course, re-tint the stone, or turn the lights out and explore by torchlight.',
  credit: 'Inspired by the PolyXandria Giza demo (hagopjay.github.io/x3d.poc/giza.html). Splats here are generated procedurally, not photographed.',
  look: { tone: 'aces', exposure: 1.0, bloom: true, bloomThreshold: 0.95, bloomWeight: 0.22, bloomKernel: 55, vignette: true, vignetteWeight: 1.0, grain: true, grainIntensity: 2, fxaa: true, envPreset: 'studio', envIntensity: 0.25, shadows: true, shadowResolution: 4096, ao: false, outline: false, glow: true, glowIntensity: 0.3 },
  controls: [
    { id: 'sunEl', label: 'Sun height', type: 'range', min: -12, max: 75, step: 0.5, value: 18, group: 'Sun & sky', hint: 'Negative values put the sun below the horizon: stars and moonlight' },
    { id: 'sunAz', label: 'Sun direction', type: 'range', min: 0, max: 360, step: 1, value: 225, group: 'Sun & sky' },
    { id: 'haze', label: 'Desert haze', type: 'range', min: 0, max: 3, step: 0.05, value: 1, group: 'Sun & sky' },
    { id: 'stars', label: 'Stars', type: 'range', min: 0, max: 1.5, step: 0.05, value: 1, group: 'Sun & sky' },
    { id: 'progress', label: 'Courses laid', type: 'range', min: 0, max: 1, step: 0.005, value: 1, group: 'Construction' },
    { id: 'build', label: 'Build it', type: 'toggle', value: false, group: 'Construction', hint: 'Lay the courses one after another' },
    { id: 'buildSpeed', label: 'Build speed', type: 'range', min: 0.2, max: 6, step: 0.1, value: 1.5, group: 'Construction' },
    { id: 'loop', label: 'Loop', type: 'toggle', value: true, group: 'Construction' },
    { id: 'capstone', label: 'Gilded capstone', type: 'toggle', value: true, group: 'Construction' },
    { id: 'detail', label: 'Splat count', type: 'range', min: 0.05, max: 1, step: 0.01, value: 0.55, group: 'Stone', hint: 'Fraction of the 970,654 splats drawn' },
    { id: 'splat', label: 'Splat size', type: 'range', min: 0.4, max: 2.4, step: 0.05, value: 1, group: 'Stone' },
    { id: 'relief', label: 'Block relief', type: 'range', min: 0, max: 2.5, step: 0.05, value: 1, group: 'Stone' },
    { id: 'variance', label: 'Stone variation', type: 'range', min: 0, max: 1.6, step: 0.05, value: 0.6, group: 'Stone' },
    { id: 'tint', label: 'Material', type: 'select', value: 'limestone', group: 'Stone', options: [{ value: 'limestone', label: 'Tura limestone' }, { value: 'granite', label: 'Aswan granite' }, { value: 'lapis', label: 'Lapis lazuli' }, { value: 'gold', label: 'Gold leaf' }, { value: 'jade', label: 'Jade' }, { value: 'ghost', label: 'Ghost white' }] },
    { id: 'sand', label: 'Sand grains', type: 'toggle', value: true, group: 'Stone' },
    { id: 'dust', label: 'Blowing dust', type: 'range', min: 0, max: 1, step: 0.05, value: 0.5, group: 'Atmosphere' },
    { id: 'wind', label: 'Wind', type: 'range', min: 0, max: 6, step: 0.1, value: 1.5, group: 'Atmosphere' },
    { id: 'torch', label: 'Lights out (torch)', type: 'toggle', value: false, group: 'Torch', hint: 'A flashlight follows your pointer; best with the sun below the horizon' },
    { id: 'torchPower', label: 'Torch power', type: 'range', min: 0.3, max: 3, step: 0.05, value: 1.2, group: 'Torch' },
    { id: 'bloom', label: 'Bloom', type: 'range', min: 0, max: 1.2, step: 0.05, value: 0.22, group: 'Look' },
    { id: 'exposure', label: 'Exposure', type: 'range', min: 0.4, max: 2.2, step: 0.05, value: 1, group: 'Look' },
    { id: 'spin', label: 'Slow orbit', type: 'toggle', value: false, group: 'Look' },
    { id: 'seed', label: 'Seed', type: 'range', min: 1, max: 99, step: 1, value: 7, group: 'Generator', rebuild: true, hint: 'Re-rolls every stone and the dunes' },
  ],
  presets: [
    { name: 'Golden hour', values: { sunEl: 9, sunAz: 235, haze: 1.2, tint: 'limestone', torch: false } },
    { name: 'High noon', values: { sunEl: 62, sunAz: 180, haze: 0.5, tint: 'limestone', torch: false } },
    { name: 'Blue hour', values: { sunEl: -3, sunAz: 245, haze: 1.2, torch: false } },
    { name: 'Moonlit', values: { sunEl: -30, sunAz: 100, stars: 1.3, haze: 0.4, torch: false, exposure: 1.5 } },
    { name: 'Torchlight', values: { sunEl: -30, sunAz: 100, stars: 1.2, torch: true, torchPower: 1.6, exposure: 1.3 } },
    { name: 'Construction', values: { progress: 0, build: true, buildSpeed: 2, loop: true, sunEl: 28, sunAz: 215 } },
    { name: 'Gold pyramid', values: { tint: 'gold', sunEl: 12, sunAz: 235, bloom: 0.5, relief: 1.4 } },
    { name: 'Million splats', values: { detail: 1, splat: 0.8 } },
  ],
  async build(p) {
    const seed = Math.floor(p.seed);
    if (!cache || cache.seed !== seed) cache = { seed, data: genSplats(seed) };
    await new Promise((r) => setTimeout(r, 0));
    return { xml: buildX3D(p), name: 'Khufu, stone by stone', note: `${cache.data.courses} courses`, live: makeLive(cache.data) };
  },
};
