import type { DemoDef, DemoHost, DemoLive, Params } from './types';
import { hsl, makeSkyDome, makeSprites, rng, wgslMaterial, type RGB } from './fx';

/** Winter Village: a procedurally built holiday square (X3D scene) plus Babylon weather, sky, aurora and twinkling lights (WGSL shaders, translated to GLSL on WebGL2). */

const f = (n: number) => +n.toFixed(3);
const v3 = (a: number[]) => a.map(f).join(' ');

// ---------------------------------------------------------------------------------------------------------------- sky palette
interface Sky { top: RGB; mid: RGB; hor: RGB; glow: RGB; stars: number; moon: number; sun: number }
const SKIES: Sky[] = [
  { top: [.004, .009, .04], mid: [.02, .04, .12], hor: [.06, .09, .2], glow: [.1, .15, .3], stars: 1, moon: 1, sun: 0 },      // deep night
  { top: [.03, .05, .2], mid: [.2, .2, .45], hor: [.85, .45, .5], glow: [1, .5, .35], stars: .55, moon: .7, sun: .6 },         // blue hour
  { top: [.12, .17, .42], mid: [.65, .42, .55], hor: [1, .66, .36], glow: [1, .62, .25], stars: .05, moon: .15, sun: 1 },      // golden dusk
];
function skyAt(t: number): Sky {
  const x = Math.max(0, Math.min(1, t)) * 2, i = Math.min(1, Math.floor(x)), k = x - i, a = SKIES[i], b = SKIES[i + 1];
  const mix = (p: RGB, q: RGB): RGB => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
  return { top: mix(a.top, b.top), mid: mix(a.mid, b.mid), hor: mix(a.hor, b.hor), glow: mix(a.glow, b.glow), stars: a.stars + (b.stars - a.stars) * k, moon: a.moon + (b.moon - a.moon) * k, sun: a.sun + (b.sun - a.sun) * k };
}

const LIGHT_MODES: Record<string, RGB[] | 'rainbow'> = {
  warm: [[1, .68, .3], [1, .8, .5], [1, .6, .22]],
  classic: [[1, .15, .12], [1, .75, .15], [.2, .9, .3], [.25, .5, 1], [1, .3, .8]],
  candy: [[1, .1, .15], [1, .95, .95]],
  icy: [[.5, .8, 1], [.85, .95, 1], [1, 1, 1], [.4, .6, 1]],
  rainbow: 'rainbow',
};

const WALLS: RGB[] = [[.93, .85, .7], [.82, .5, .45], [.86, .68, .38], [.58, .68, .58], [.52, .6, .76], [.78, .42, .3], [.9, .78, .78], [.6, .5, .62]];

// ---------------------------------------------------------------------------------------------------------------- X3D generator
function buildX3D(p: Params) {
  const rand = rng(Math.floor(p.seed) * 7919 + 13);
  const used = new Set<string>();
  const A = (name: string, spec: { c: RGB; r?: number; m?: number; e?: RGB; t?: number }) => {
    if (used.has(name)) return `<Appearance USE='${name}'/>`;
    used.add(name);
    return `<Appearance DEF='${name}'><PhysicalMaterial baseColor='${v3(spec.c)}' roughness='${spec.r ?? .8}' metallic='${spec.m ?? 0}'${spec.e ? ` emissiveColor='${v3(spec.e)}'` : ''}${spec.t ? ` transparency='${spec.t}'` : ''}/></Appearance>`;
  };
  const box = (ap: string, s: number[]) => `<Shape>${ap}<Box size='${v3(s)}'/></Shape>`;
  const T = (t: number[], inner: string, ry = 0, sc?: number[], rot?: string) => `<Transform translation='${v3(t)}'${ry ? ` rotation='0 1 0 ${f(ry)}'` : ''}${rot ? ` rotation='${rot}'` : ''}${sc ? ` scale='${v3(sc)}'` : ''}>${inner}</Transform>`;

  const SNOW = A('snow', { c: [.9, .93, 1], r: .9 });
  const SNOW2 = A('snowCap', { c: [.97, .98, 1], r: .85 });
  const WOOD = A('wood', { c: [.28, .17, .1], r: .85 });
  const DARK = A('dark', { c: [.07, .07, .09], r: .7, m: .5 });
  const GLASS = A('win', { c: [.2, .15, .1], r: .4, e: [1, .72, .34] });
  const FIR = A('fir', { c: [.05, .24, .13], r: .9 });
  const IRON = A('iron', { c: [.1, .1, .12], r: .45, m: .8 });

  const out: string[] = [];
  const eaves: Array<{ a: number[]; b: number[] }> = [];
  const chimneys: number[][] = [];
  const winGlows: number[][] = [];

  // --- ground
  out.push(T([0, -.25, 0], `<Shape>${A('ground', { c: [.82, .87, .98], r: .95 })}<Cylinder radius='150' height='.5'/></Shape>`));
  out.push(T([0, .02, 0], `<Shape>${A('plaza', { c: [.62, .66, .78], r: .75 })}<Cylinder radius='17.5' height='.14'/></Shape>`));
  out.push(T([0, .1, 0], `<Shape>${A('plazaIn', { c: [.74, .78, .9], r: .85 })}<Cylinder radius='6.4' height='.12'/></Shape>`));
  // ice rink
  out.push(T([-10.5, .12, 5.5], `<Shape DEF='rink'>${A('ice', { c: [.55, .75, .95], r: .04, m: .15 })}<Cylinder radius='4.6' height='.06'/></Shape>`));
  out.push(T([-10.5, .15, 5.5], `<Shape DEF='rinkEdge'>${A('rinkEdge', { c: [.45, .25, .15], r: .8 })}<Extrusion creaseAngle='1' crossSection='-.12 -.12 .12 -.12 .12 .22 -.12 .22 -.12 -.12' spine='${Array.from({ length: 49 }, (_, i) => v3([4.75 * Math.cos(i / 48 * 6.2832), 0, 4.75 * Math.sin(i / 48 * 6.2832)])).join(' ')}'/></Shape>`));

  // --- fir tree prefab
  const firPrefab = () => {
    let s = T([0, .9, 0], `<Shape>${WOOD}<Cylinder radius='.32' height='1.8'/></Shape>`);
    const tiers = [[1.7, 2.4, 1.6], [1.35, 2.1, 3.0], [1.0, 1.9, 4.3], [.62, 1.6, 5.5]];
    for (const [r, h, y] of tiers) {
      s += T([0, y, 0], `<Shape>${FIR}<Cone bottomRadius='${r}' height='${h}'/></Shape>`);
      s += T([0, y + h * .18, 0], `<Shape>${SNOW2}<Cone bottomRadius='${f(r * .84)}' height='${f(h * .62)}'/></Shape>`);
    }
    return s;
  };
  let firDefined = false;
  const fir = (pos: number[], sc: number, ry: number) => {
    const body = firDefined ? `<Group USE='FIR'/>` : (firDefined = true, `<Group DEF='FIR'>${firPrefab()}</Group>`);
    return T(pos, body, ry, [sc, sc * (.9 + rand() * .3), sc]);
  };

  // --- central tree
  const tiers: Array<{ r: number; h: number; y: number }> = [];
  const TIERS = 7;
  for (let i = 0; i < TIERS; i++) tiers.push({ r: 4.6 - i * .6, h: 3.4, y: 2.9 + i * 1.75 });
  let tree = T([0, 1.3, 0], `<Shape>${WOOD}<Cylinder radius='.7' height='2.6'/></Shape>`);
  tiers.forEach((t, i) => {
    tree += T([0, t.y, 0], `<Shape DEF='treeT${i}'>${A('tree', { c: [.04, .22, .12], r: .92 })}<Cone bottomRadius='${f(t.r)}' height='${f(t.h)}'/></Shape>`);
    tree += T([0, t.y + t.h * .2, 0], `<Shape>${SNOW2}<Cone bottomRadius='${f(t.r * .8)}' height='${f(t.h * .5)}'/></Shape>`);
  });
  tree += T([0, 1.9, 0], `<Shape>${A('treeBase', { c: [.55, .1, .1], r: .7 })}<Cylinder radius='1.5' height='.9'/></Shape>`);
  out.push(T([0, .1, 0], tree));
  const treeTop = tiers[TIERS - 1].y + tiers[TIERS - 1].h / 2 + .1;
  out.push(`<PointLight DEF='treeLight' location='0 4.5 0' color='1 .72 .42' intensity='1.5' radius='26' attenuation='1 0 .01'/>`);
  out.push(`<PointLight DEF='treeLight2' location='0 10 0' color='1 .85 .55' intensity='.7' radius='20' attenuation='1 0 .02'/>`);

  // gifts under the tree
  const giftCols: RGB[] = [[.8, .1, .15], [.1, .5, .25], [.9, .75, .2], [.2, .35, .8], [.7, .25, .7], [.95, .95, .95]];
  for (let i = 0; i < 16; i++) {
    const a = rand() * 6.283, r = 3.4 + rand() * 3.2, s = [.7 + rand() * .9, .5 + rand() * .8, .7 + rand() * .9];
    const c = giftCols[Math.floor(rand() * giftCols.length)], rb: RGB = giftCols[(Math.floor(rand() * giftCols.length) + 2) % giftCols.length];
    out.push(T([Math.cos(a) * r, .17 + s[1] / 2, Math.sin(a) * r],
      box(A('g' + giftCols.indexOf(c), { c, r: .45, m: .1 }), s) + box(A('r' + giftCols.indexOf(rb), { c: rb, r: .35, m: .3 }), [s[0] + .04, s[1] + .04, .14]) + box(A('r' + giftCols.indexOf(rb), { c: rb, r: .35, m: .3 }), [.14, s[1] + .05, s[2] + .04]),
      rand() * 3));
  }

  // --- houses
  const N = Math.max(4, Math.min(16, Math.round(p.houses)));
  for (let i = 0; i < N; i++) {
    const a = (i + .5 + (rand() - .5) * .3) / N * 6.2832, R = 24 + rand() * 3.5;
    const w = 5.4 + rand() * 3, d = 5.2 + rand() * 2.4, stories = rand() < .45 ? 2 : 1, wh = stories * 2.9 + (stories === 1 ? .6 : .2), rh = 2 + rand() * 1.8;
    const yaw = Math.atan2(-Math.cos(a), -Math.sin(a)), pos = [Math.cos(a) * R, 0, Math.sin(a) * R];
    const wallC = WALLS[Math.floor(rand() * WALLS.length)];
    const wallA = A('wall' + WALLS.indexOf(wallC), { c: wallC, r: .85 });
    let h = box(wallA, [w, wh, d]).replace('<Shape>', '<Shape DEF="wallH' + i + '">').replace(/DEF="/, "DEF='").replace(/">/, "'>");
    h = T([0, wh / 2, 0], h);
    // timber frame
    if (rand() < .65) {
      for (const x of [-w / 2, w / 2, 0]) h += T([x, wh / 2, d / 2 + .02], box(WOOD, [.28, wh, .1]));
      for (let s = 0; s <= stories; s++) h += T([0, s * (wh / (stories + .2)) + .1, d / 2 + .02], box(WOOD, [w + .1, .26, .1]));
    }
    // roof: gable prism (ridge along x)
    const gable = (W: number, D: number, H: number, ap: string, y: number, name?: string) => {
      const pts = [[-W / 2, 0, D / 2], [W / 2, 0, D / 2], [W / 2, 0, -D / 2], [-W / 2, 0, -D / 2], [-W / 2, H, 0], [W / 2, H, 0]];
      return T([0, y, 0], `<Shape${name ? ` DEF='${name}'` : ''}>${ap}<IndexedFaceSet solid='false' creaseAngle='0' coordIndex='0 1 5 4 -1 3 4 5 2 -1 0 4 3 -1 1 2 5 -1 0 3 2 1 -1'><Coordinate point='${pts.map(v3).join(' ')}'/></IndexedFaceSet></Shape>`);
    };
    h += gable(w + 1.3, d + 1.1, rh, A('roof', { c: [.22, .13, .1], r: .8 }), wh);
    h += gable(w + 1.0, d + .7, rh + .15, SNOW2, wh + .12);
    // chimney
    const cx = (rand() - .5) * w * .5, cz = -d * .2;
    h += T([cx, wh + rh * .5, cz], box(A('brick', { c: [.5, .22, .18], r: .9 }), [.9, rh + 1.4, .9]));
    h += T([cx, wh + rh * 1.1 + .75, cz], box(SNOW2, [1.0, .22, 1.0]));
    // windows + door
    const cols = Math.max(2, Math.floor(w / 2.3)), doorCol = Math.floor(cols / 2);
    for (let s = 0; s < stories; s++) for (let c = 0; c < cols; c++) {
      const x = (c - (cols - 1) / 2) * (w / cols), y = s * 2.9 + (s ? 1.7 : 1.9);
      if (s === 0 && c === doorCol) continue;
      const lit = rand() < .8;
      h += T([x, y, d / 2 + .05], box(A('winF', { c: [.15, .1, .07], r: .8 }), [1.1, 1.5, .1]));
      h += `<Transform translation='${v3([x, y, d / 2 + .11])}'><Shape DEF='win${i}_${s}_${c}'>${lit ? GLASS : A('winDark', { c: [.05, .08, .14], r: .2, m: .3 })}<Box size='.9 1.3 .06'/></Shape></Transform>`;
      h += T([x, y - .8, d / 2 + .2], box(SNOW2, [1.25, .14, .35]));
      if (lit) winGlows.push([x, y, d / 2]);
    }
    const dx = (doorCol - (cols - 1) / 2) * (w / cols);
    h += T([dx, 1.15, d / 2 + .06], box(A('door', { c: [.38, .1, .1], r: .7 }), [1.3, 2.3, .12]));
    h += T([dx, 1.65, d / 2 + .16], `<Shape>${A('wreath', { c: [.05, .35, .15], r: .9 })}<Extrusion creaseAngle='3' crossSection='${Array.from({ length: 9 }, (_, k) => v3([.09 * Math.cos(k / 8 * 6.2832), .09 * Math.sin(k / 8 * 6.2832)])).join(' ')}' spine='${Array.from({ length: 25 }, (_, k) => v3([.34 * Math.cos(k / 24 * 6.2832), .34 * Math.sin(k / 24 * 6.2832), 0])).join(' ')}'/></Shape>` + T([0, -.34, .08], box(A('bow', { c: [.85, .05, .08], r: .5 }), [.2, .16, .06])));
    h += T([dx, .1, d / 2 + 1.0], box(SNOW2, [1.8, .12, 1.6]));
    // snow drift at the foot
    h += T([0, .12, d / 2 + .7], `<Shape>${SNOW}<Sphere radius='1'/></Shape>`, 0, [w * .55, .32, .55]);
    out.push(T(pos, h, yaw));

    // collect world coordinates for strings/smoke/glows
    const ry = (x: number, y: number, z: number): number[] => [pos[0] + x * Math.cos(yaw) + z * Math.sin(yaw), y, pos[2] - x * Math.sin(yaw) + z * Math.cos(yaw)];
    eaves.push({ a: ry(-w / 2 - .5, wh - .1, d / 2 + .55), b: ry(w / 2 + .5, wh - .1, d / 2 + .55) });
    chimneys.push(ry(cx, wh + rh * 1.1 + .95, cz));
  }

  // --- lamp posts
  const LAMPS = 8, lampTops: number[][] = [];
  for (let i = 0; i < LAMPS; i++) {
    const a = i / LAMPS * 6.2832 + .39, x = Math.cos(a) * 12.5, z = Math.sin(a) * 12.5;
    out.push(T([x, 0, z],
      T([0, 1.9, 0], `<Shape>${IRON}<Cylinder radius='.09' height='3.8'/></Shape>`) +
      T([0, .35, 0], `<Shape>${IRON}<Cylinder radius='.22' height='.7'/></Shape>`) +
      T([0, 4.0, 0], `<Shape DEF='lampG${i}'>${A('lamp', { c: [.3, .2, .1], r: .3, e: [1, .72, .32] })}<Box size='.46 .62 .46'/></Shape>`) +
      T([0, 4.42, 0], `<Shape>${IRON}<Cone bottomRadius='.38' height='.4'/></Shape>`) +
      T([0, 4.62, 0], `<Shape>${SNOW2}<Cone bottomRadius='.3' height='.2'/></Shape>`)));
    lampTops.push([x, 4.0, z]);
    if (i % 2 === 0) out.push(`<PointLight DEF='lampL${i}' location='${v3([x, 4.1, z])}' color='1 .75 .4' intensity='1.0' radius='15' attenuation='1 0 .03'/>`);
  }

  // --- benches
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * 6.2832 + .1, x = Math.cos(a) * 15.6, z = Math.sin(a) * 15.6;
    out.push(T([x, 0, z], T([0, .5, 0], box(WOOD, [1.9, .1, .55])) + T([0, .9, -.26], box(WOOD, [1.9, .5, .08])) + T([-.8, .25, 0], box(IRON, [.1, .5, .5])) + T([.8, .25, 0], box(IRON, [.1, .5, .5])) + T([0, .58, 0], box(SNOW2, [1.9, .08, .45])), Math.atan2(-Math.cos(a), -Math.sin(a))));
  }

  // --- market stalls
  for (let i = 0; i < 4; i++) {
    const a = (i + .5) / 4 * 6.2832 + .78, x = Math.cos(a) * 17.5 * .93, z = Math.sin(a) * 17.5 * .93;
    const c1: RGB = i % 2 ? [.82, .1, .12] : [.1, .45, .25];
    let s = T([0, .55, 0], box(WOOD, [2.6, 1.1, 1.2]));
    for (const sx of [-1.25, 1.25]) s += T([sx, 1.4, -.5], box(WOOD, [.12, 2.8, .12])) + T([sx, 1.4, .5], box(WOOD, [.12, 2.2, .12]));
    for (let k = 0; k < 6; k++) s += T([-1.45 + k * .58, 2.55, 0], box(A('awn' + i + (k % 2), { c: k % 2 ? [.96, .95, .92] : c1, r: .7 }), [.58, .08, 1.7]), 0, undefined, '1 0 0 -.22');
    s += T([0, 2.82, -.2], box(SNOW2, [3.1, .14, 1.2]), 0, undefined, '1 0 0 -.22');
    for (let k = 0; k < 5; k++) s += T([-1 + k * .5, 1.25, 0], `<Shape>${A('item' + k, { c: giftCols[k % giftCols.length], r: .4, e: k % 2 ? [.5, .3, .1] : undefined })}<Sphere radius='.14'/></Shape>`);
    out.push(T([x, 0, z], s, Math.atan2(-Math.cos(a), -Math.sin(a))));
    eaves.push({ a: [x - Math.sin(a) * 0 - 1.4, 2.7, z], b: [x + 1.4, 2.7, z] });
  }

  // --- snowmen
  for (const [x, z, sc, ry] of [[-6.6, 8.6, 1, .6], [7.7, -8.8, 1.2, -2.2], [-13.5, 3.2, .8, 1.2]] as number[][]) {
    const s = (y: number, r: number) => T([0, y, 0], `<Shape>${SNOW2}<Sphere radius='${r}'/></Shape>`);
    out.push(T([x, 0, z], s(.5, .62) + s(1.35, .45) + s(2.0, .33)
      + T([0, 2.0, .3], `<Shape>${A('carrot', { c: [1, .45, .05], r: .6 })}<Cone bottomRadius='.06' height='.4'/></Shape>`, 0, undefined, '1 0 0 1.5708')
      + T([-.12, 2.1, .28], `<Shape>${DARK}<Sphere radius='.04'/></Shape>`) + T([.12, 2.1, .28], `<Shape>${DARK}<Sphere radius='.04'/></Shape>`)
      + T([0, 1.78, 0], `<Shape>${A('scarf', { c: [.8, .1, .12], r: .7 })}<Cylinder radius='.4' height='.12'/></Shape>`)
      + T([0, 2.38, 0], `<Shape>${DARK}<Cylinder radius='.22' height='.3'/></Shape>`) + T([0, 2.22, 0], `<Shape>${DARK}<Cylinder radius='.36' height='.04'/></Shape>`)
      + T([-.7, 1.45, 0], box(WOOD, [.9, .05, .05]), 0, undefined, '0 0 1 .5') + T([.7, 1.45, 0], box(WOOD, [.9, .05, .05]), 0, undefined, '0 0 1 -.5'),
      ry, [sc, sc, sc]));
  }

  // --- forest ring, back drops and drifts
  const FIRS = Math.round(p.firs);
  for (let i = 0; i < FIRS; i++) {
    const a = rand() * 6.2832, R = 36 + Math.pow(rand(), .8) * 60;
    out.push(fir([Math.cos(a) * R, 0, Math.sin(a) * R], 1.3 + rand() * 1.7, rand() * 6));
  }
  for (let i = 0; i < 14; i++) { const a = i / 14 * 6.2832 + rand() * .3, R = 31 + rand() * 3; out.push(fir([Math.cos(a) * R, 0, Math.sin(a) * R], .8 + rand() * .7, rand() * 6)); }
  for (let i = 0; i < 28; i++) {
    const a = rand() * 6.2832, R = 20 + rand() * 20;
    out.push(T([Math.cos(a) * R, .05, Math.sin(a) * R], `<Shape>${SNOW}<Sphere radius='1'/></Shape>`, rand() * 3, [2 + rand() * 4, .3 + rand() * .5, 1.4 + rand() * 2]));
  }

  // --- lights (key moon light + soft hemisphere)
  out.push(`<DirectionalLight DEF='moon' direction='-.45 -.8 -.4' color='.55 .66 1' intensity='.9' shadows='true'/>`);
  out.push(`<DirectionalLight DEF='fill' direction='.5 -.3 .6' color='.35 .4 .7' intensity='.25'/>`);

  const views = [
    ['Plaza', [-3, 5.2, 19], [0, 6.8, -2]], ['Tree', [7, 3.2, 13], [0, 8, 0]], ['Market', [-5, 3, 21], [8, 2.2, 12]],
    ['Rooftops', [30, 22, 30], [0, 4, 0]], ['Aerial', [0.1, 62, 34], [0, 0, 0]], ['Ice rink', [-18, 2.4, 14], [-10, 1, 5]],
  ] as Array<[string, number[], number[]]>;
  const vp = views.map(([n, e, t]) => {
    const dx = t[0] - e[0], dy = t[1] - e[1], dz = t[2] - e[2], yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    // orientation as yaw (Y) then pitch (X): quaternion -> axis-angle
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
    const q = [cy * sp, sy * cp, -sy * sp, cy * cp], ang = 2 * Math.acos(Math.min(1, q[3])), s = Math.sqrt(1 - q[3] * q[3]) || 1;
    return `<Viewpoint description='${n}' position='${v3(e)}' centerOfRotation='${v3(t)}' orientation='${f(q[0] / s)} ${f(q[1] / s)} ${f(q[2] / s)} ${f(ang)}' fieldOfView='.8'/>`;
  }).join('');

  const xml = `<?xml version='1.0' encoding='UTF-8'?>\n<X3D profile='Full' version='4.1'><head><meta name='title' content='Winter Village'/></head><Scene>`
    + `<WorldInfo title='Winter Village' info='"Procedural holiday square generated by x3d.babylonjs" "Seed ${p.seed}"'/>`
    + `<NavigationInfo headlight='false' type='"EXAMINE" "ANY"' speed='4'/><Background skyColor='.02 .03 .09' transparency='1'/><Fog DEF='demoFog' fogType='LINEAR' color='.1 .12 .2' visibilityRange='0'/>`
    + vp + out.join('') + `</Scene></X3D>`;

  return { xml, eaves, chimneys, lampTops, winGlows, tiers, treeTop };
}

// ---------------------------------------------------------------------------------------------------------------- Babylon extras
// Shaders are written once in Babylon's WGSL dialect; on WebGL2 src/engine/x3d-wgsl-glsl.js translates them to GLSL.
const SKY_UNIFORMS: Array<[string, string]> = [['uTop', 'vec3f'], ['uMid', 'vec3f'], ['uHor', 'vec3f'], ['uGlow', 'vec3f'], ['uMoon', 'vec3f'], ['uSun', 'vec3f'], ['uT', 'f32'], ['uStars', 'f32'], ['uMoonK', 'f32'], ['uSunK', 'f32']];
const SKY_FS = `
fn h31(p0: vec3f) -> f32 {
  var p = fract(p0 * 0.3183099 + 0.1);
  p = p * 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
fn n3(x: vec3f) -> f32 {
  let i = floor(x);
  var f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  let a = mix(mix(h31(i), h31(i + vec3f(1.0, 0.0, 0.0)), f.x), mix(h31(i + vec3f(0.0, 1.0, 0.0)), h31(i + vec3f(1.0, 1.0, 0.0)), f.x), f.y);
  let b = mix(mix(h31(i + vec3f(0.0, 0.0, 1.0)), h31(i + vec3f(1.0, 0.0, 1.0)), f.x), mix(h31(i + vec3f(0.0, 1.0, 1.0)), h31(i + vec3f(1.0, 1.0, 1.0)), f.x), f.y);
  return mix(a, b, f.z);
}
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let d = normalize(fragmentInputs.vD);
  let e = d.y;
  var c = mix(uniforms.uHor, uniforms.uMid, smoothstep(0.0, 0.22, e));
  c = mix(c, uniforms.uTop, smoothstep(0.12, 0.75, e));
  c = mix(c, uniforms.uHor * 0.5, 1.0 - smoothstep(-0.25, 0.0, e));
  let sg = max(dot(d, normalize(uniforms.uSun)), 0.0);
  c = c + uniforms.uGlow * (pow(sg, 5.0) * 0.55 + pow(sg, 40.0) * 0.6) * uniforms.uSunK * smoothstep(-0.3, 0.1, e + 0.2);
  let q = d * 230.0;
  let id = floor(q);
  let r = h31(id);
  let dd = length(fract(q) - vec3f(0.5));
  let tw = 0.6 + 0.4 * sin(uniforms.uT * (1.0 + r * 5.0) + r * 40.0);
  let hz = smoothstep(0.0, 0.12, e);
  let st = step(0.965, r) * (1.0 - smoothstep(0.0, 0.34, dd)) * tw * uniforms.uStars * hz;
  let q2 = d * 90.0;
  let r2 = h31(floor(q2) + vec3f(7.0));
  let st2 = step(0.985, r2) * (1.0 - smoothstep(0.0, 0.4, length(fract(q2) - vec3f(0.5)))) * uniforms.uStars * hz;
  c = c + vec3f(0.85, 0.9, 1.0) * (st * 1.8 + st2 * 3.0) * (0.6 + 0.8 * h31(id + vec3f(3.0)));
  let mw = exp(-pow(dot(d, normalize(vec3f(0.35, 0.6, -0.7))) * 4.5, 2.0));
  c = c + vec3f(0.35, 0.4, 0.7) * mw * (0.25 + 0.5 * n3(d * 14.0)) * 0.22 * uniforms.uStars * smoothstep(0.0, 0.2, e);
  let m = dot(d, normalize(vec3f(-0.45, 0.52, 0.48)));
  let mp = max(m, 0.0);
  c = c + uniforms.uMoon * uniforms.uMoonK * (smoothstep(0.99935, 0.9996, m) * 4.5 + pow(mp, 120.0) * 0.9 + pow(mp, 12.0) * 0.1);
  fragmentOutputs.color = vec4f(c, 1.0);
}`;
// the aurora: a curtain on a 720 m arc, drawn like the sky (direction only, on the far plane) so it never clips
const AURORA_VS = `
attribute position: vec3f;
attribute uv: vec2f;
uniform view: mat4x4f;
uniform projection: mat4x4f;
uniform uT: f32;
varying vUv: vec2f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let uv = vertexInputs.uv;
  let a = (uv.x - 0.5) * 2.3;
  let R = 720.0;
  let wob = sin(uv.x * 9.0 + uniforms.uT * 0.25) * 26.0 + sin(uv.x * 23.0 - uniforms.uT * 0.4) * 9.0;
  let p = vec3f(sin(a) * R, 120.0 + uv.y * 330.0 + wob * uv.y, -cos(a) * R);
  let c = uniforms.view * vec4f(p, 0.0);
  let h = uniforms.projection * vec4f(c.xyz, 1.0);
  vertexOutputs.position = vec4f(h.x, h.y, h.w * 0.99998, h.w);
  vertexOutputs.vUv = uv;
}`;
const AURORA_FS = `
uniform uT: f32;
uniform uI: f32;
uniform uA: vec3f;
uniform uB: vec3f;
uniform uC: vec3f;
varying vUv: vec2f;
fn h(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn n(p: vec2f) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2f(1.0, 0.0)), f.x), mix(h(i + vec2f(0.0, 1.0)), h(i + vec2f(1.0, 1.0)), f.x), f.y);
}
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let x = fragmentInputs.vUv.x;
  let y = fragmentInputs.vUv.y;
  let t = uniforms.uT;
  let rays = n(vec2f(x * 70.0 + t * 0.18, t * 0.25)) * 0.55 + n(vec2f(x * 190.0 - t * 0.1, 3.0)) * 0.45;
  let band = smoothstep(0.15, 0.85, n(vec2f(x * 4.2 + t * 0.04, t * 0.03 + 2.0)) + 0.2) * smoothstep(0.0, 0.1, x) * (1.0 - smoothstep(0.9, 1.0, x));
  let fall = pow(1.0 - y, 1.5) * smoothstep(0.0, 0.06, y);
  let a = fall * (0.25 + rays) * band * uniforms.uI;
  var c = mix(uniforms.uA, uniforms.uB, smoothstep(0.15, 0.65, y));
  c = mix(c, uniforms.uC, smoothstep(0.65, 1.0, y) * 0.7);
  fragmentOutputs.color = vec4f(c * a * 2.2, 1.0);
}`;
// GPU snowfall: 26,000 instanced billboards wrapped in an 80 m box that follows the camera; the CPU only sets uniforms
const SNOW_VS = `
attribute position: vec3f;
attribute iB: vec3f;
attribute iR: vec4f;
uniform view: mat4x4f;
uniform projection: mat4x4f;
uniform uT: f32;
uniform uH: f32;
uniform uW: f32;
uniform uSize: f32;
uniform uFrac: f32;
uniform uWind: vec2f;
uniform uCam: vec3f;
varying vA: f32;
varying vQ: vec2f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let aR = vertexInputs.iR;
  let b = vertexInputs.iB;
  let t = uniforms.uT;
  let vis = step(aR.x, uniforms.uFrac);
  let fall = t * (0.6 + aR.y * 0.9);
  let y = fract(b.y - fall / uniforms.uH) * uniforms.uH;
  let drift = uniforms.uWind * t / uniforms.uW + vec2f(sin(t * 0.5 + aR.x * 40.0), cos(t * 0.43 + aR.y * 40.0)) * aR.w * 0.9 / uniforms.uW;
  let q = fract(b.xz + drift - uniforms.uCam.xz / uniforms.uW) - vec2f(0.5);
  let p = vec3f(uniforms.uCam.x + q.x * uniforms.uW, y, uniforms.uCam.z + q.y * uniforms.uW);
  let dist = length(p - uniforms.uCam);
  let s = max((0.045 + aR.z * 0.07) * 0.5 * uniforms.uSize, dist * 0.0006) * vis;
  let c = uniforms.view * vec4f(p, 1.0);
  vertexOutputs.position = uniforms.projection * (c + vec4f(vertexInputs.position.xy * s, 0.0, 0.0));
  vertexOutputs.vA = (0.45 + 0.55 * aR.z) * smoothstep(0.0, 2.0, y) * smoothstep(1.0, 12.0, dist + 6.0);
  vertexOutputs.vQ = vertexInputs.position.xy;
}`;
const SNOW_FS = `
uniform uCol: vec3f;
varying vA: f32;
varying vQ: vec2f;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let r = dot(fragmentInputs.vQ, fragmentInputs.vQ);
  if (r > 1.0) { discard; }
  let k = 1.0 - smoothstep(0.15, 1.0, r);
  fragmentOutputs.color = vec4f(uniforms.uCol, k * fragmentInputs.vA * 0.9);
}`;

function makeLive(data: ReturnType<typeof buildX3D>) {
  return (host: DemoHost, p: Params): DemoLive => {
    const { B: BA, body, scene } = host, engine = scene.getEngine(), rand = rng(Math.floor(p.seed) + 5);
    const st = { ...p } as Params;
    const upd: Array<(t: number, dt: number, eye: any) => void> = [];
    const V = (c: RGB, k = 1) => new BA.Vector3(c[0] * k, c[1] * k, c[2] * k);

    // ---------- sky dome
    const sky = makeSkyDome(scene, 'x3dVillageSky', SKY_FS, SKY_UNIFORMS); host.add(sky.mesh);
    const skyMat = sky.mat;
    skyMat.setVector3('uMoon', new BA.Vector3(1, .97, .88)); skyMat.setVector3('uSun', new BA.Vector3(.8, .02, -.3));

    // ---------- aurora: a 161 x 2 strip whose vertices the shader bends onto the arc
    const aMat = wgslMaterial(scene, 'x3dVillageAurora', AURORA_VS, AURORA_FS, { attributes: ['position', 'uv'], uniforms: ['view', 'projection', 'uT', 'uI', 'uA', 'uB', 'uC'], blend: 'add' });
    aMat.setVector3('uA', new BA.Vector3(.1, 1, .5)); aMat.setVector3('uB', new BA.Vector3(.1, .7, 1)); aMat.setVector3('uC', new BA.Vector3(.7, .25, 1));
    const aur = new BA.Mesh('x3d-village-aurora', scene);
    {
      const S = 160, pos: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let j = 0; j <= 1; j++) for (let i = 0; i <= S; i++) { pos.push(0, 0, 0); uv.push(i / S, j); }
      for (let i = 0; i < S; i++) { const a = i, b = i + 1, c = S + 1 + i, d = S + 2 + i; idx.push(a, b, d, a, d, c); }
      const vd = new BA.VertexData(); vd.positions = pos; vd.uvs = uv; vd.indices = idx; vd.applyToMesh(aur, false);
    }
    aur.material = aMat; aur.alwaysSelectAsActiveMesh = true; aur.applyFog = false;
    host.add(aur);

    // ---------- snow (GPU animated, instanced billboards)
    const NS = 26000, sd = new Float32Array(NS * 7);
    for (let i = 0; i < NS; i++) { const o = i * 7; sd[o] = rand(); sd[o + 1] = rand(); sd[o + 2] = rand(); sd[o + 3] = i / NS; sd[o + 4] = rand(); sd[o + 5] = rand(); sd[o + 6] = rand(); }
    const snowMat = wgslMaterial(scene, 'x3dVillageSnow', SNOW_VS, SNOW_FS, { attributes: ['position', 'iB', 'iR'], uniforms: ['view', 'projection', 'uT', 'uH', 'uW', 'uSize', 'uFrac', 'uWind', 'uCam', 'uCol'], blend: 'normal' });
    snowMat.setFloat('uH', 50); snowMat.setFloat('uW', 80);
    const snow = new BA.Mesh('x3d-village-snow', scene);
    {
      const vd = new BA.VertexData(); vd.positions = [-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]; vd.indices = [0, 1, 3, 0, 3, 2]; vd.applyToMesh(snow, false);
      const buf = new BA.Buffer(engine, sd, false, 7, false, true);
      snow.setVerticesBuffer(buf.createVertexBuffer('iB', 0, 3)); snow.setVerticesBuffer(buf.createVertexBuffer('iR', 3, 4));
      snow.onDisposeObservable.add(() => buf.dispose());
    }
    snow.material = snowMat; snow.forcedInstanceCount = NS; snow.alwaysSelectAsActiveMesh = true; snow.doNotSyncBoundingInfo = true; snow.alphaIndex = 950;
    host.add(snow);

    // ---------- tree: ornaments (thin instances, metallic PBR), the star
    const NO = 140;
    const orn = BA.MeshBuilder.CreateSphere('x3d-village-ornaments', { diameter: .4, segments: 10 }, scene);
    const ornMat = new BA.PBRMaterial('x3d-village-ornaments', scene); ornMat.metallic = .85; ornMat.roughness = .18; ornMat.albedoColor = new BA.Color3(1, 1, 1);
    orn.material = ornMat;
    const ornCols: RGB[] = [[.9, .1, .15], [.95, .75, .2], [.2, .45, 1], [.85, .85, .9], [.15, .8, .4], [.8, .2, .8]];
    const om = new Float32Array(NO * 16), oc = new Float32Array(NO * 4), tiers = data.tiers, Q = BA.Quaternion.Identity();
    for (let i = 0; i < NO; i++) {
      const ti = Math.floor(rand() * tiers.length), t = tiers[ti], fr = .08 + rand() * .55, th = rand() * 6.283, r = t.r * (1 - fr) * 1.01, sc = .7 + rand() * .7;
      BA.Matrix.Compose(new BA.Vector3(sc, sc, sc), Q, new BA.Vector3(Math.cos(th) * r, .1 + t.y - t.h / 2 + fr * t.h, Math.sin(th) * r)).copyToArray(om, i * 16);
      const c = ornCols[Math.floor(rand() * ornCols.length)]; oc.set([c[0], c[1], c[2], 1], i * 4);
    }
    orn.thinInstanceSetBuffer('matrix', om, 16, true); orn.thinInstanceSetBuffer('color', oc, 4, true);
    host.add(orn);
    const star = new BA.Mesh('x3d-village-star', scene);
    {
      const pos: number[] = [0, 0, .2, 0, 0, -.2], idx: number[] = [];
      for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? .38 : .9; pos.push(Math.cos(a) * r, Math.sin(a) * r, .08, Math.cos(a) * r, Math.sin(a) * r, -.08); }
      for (let i = 0; i < 10; i++) {
        const f0 = 2 + i * 2, f1 = 2 + ((i + 1) % 10) * 2;
        idx.push(0, f0, f1, 1, f1 + 1, f0 + 1, f0, f0 + 1, f1 + 1, f0, f1 + 1, f1);
      }
      const vd = new BA.VertexData(), nor: number[] = []; BA.VertexData.ComputeNormals(pos, idx, nor);
      vd.positions = pos; vd.indices = idx; vd.normals = nor; vd.applyToMesh(star, false);
      star.convertToFlatShadedMesh();
    }
    const starMat = new BA.StandardMaterial('x3d-village-star', scene); starMat.disableLighting = true; starMat.emissiveColor = new BA.Color3(3.2, 2.4, .8); starMat.backFaceCulling = false;
    star.material = starMat; star.position.set(0, data.treeTop + .85, 0);
    host.add(star);

    // ---------- string lights
    type Bulb = { x: number; y: number; z: number; ph: number; k: number };
    const bulbs: Bulb[] = [];
    const lines: any[][] = [];
    const strand = (a: number[], b: number[], n: number, sag: number) => {
      const pts: any[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), z = a[2] + (b[2] - a[2]) * t;
        bulbs.push({ x, y, z, ph: rand() * 6.283, k: bulbs.length }); pts.push(new BA.Vector3(x, y, z));
      }
      lines.push(pts);
    };
    data.eaves.forEach((e) => strand(e.a, e.b, 16, .5));
    for (let i = 0; i < data.eaves.length; i++) { const a = data.eaves[i].b, b = data.eaves[(i + 1) % data.eaves.length].a; if (Math.hypot(a[0] - b[0], a[2] - b[2]) < 16) strand(a, b, 12, 1.2); }
    const top = [0, data.treeTop + .3, 0];
    data.lampTops.forEach((l) => strand(top, [l[0], l[1] + .6, l[2]], 34, 2.4));
    for (let i = 0; i < 190; i++) { const t = i / 189, y = 3.2 + t * (data.treeTop - 3.4), R = 4.9 * (1 - t) + .25, a = t * 6.283 * 9; bulbs.push({ x: Math.cos(a) * R, y, z: Math.sin(a) * R, ph: rand() * 6.283, k: bulbs.length }); }
    const NB = bulbs.length;
    const lights = makeSprites(scene, NB + 40, { soft: 2.8, glow: true }); host.add(lights);
    const wires = BA.MeshBuilder.CreateLineSystem('x3d-village-wires', { lines }, scene); wires.color = new BA.Color3(.08, .06, .07);
    host.add(wires);
    const halos = makeSprites(scene, data.lampTops.length + 8, { soft: 1.6 }); host.add(halos);

    // ---------- chimney smoke, shooting star
    const PER = 14, smoke = makeSprites(scene, data.chimneys.length * PER, { soft: 1.4, blending: 'normal' }); host.add(smoke);
    const sAge = Array.from({ length: data.chimneys.length * PER }, (_, i) => (i % PER) / PER);
    let shoot = { t: -1, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
    const shootS = makeSprites(scene, 14, { soft: 2, glow: true }); host.add(shootS);

    // ---------- applying parameters: X3D lights and fog through their fields, emissive materials scaled from their authored value
    const emissive = (re: RegExp, keep: (m: any) => boolean) => {
      const out = new Map<any, [number, number, number]>();
      for (const o of host.objects(re)) { const m = o.material; if (m?.emissiveColor && !out.has(m) && keep(m)) out.set(m, [m.emissiveColor.r, m.emissiveColor.g, m.emissiveColor.b]); }
      return out;
    };
    const winMats = emissive(/^win\d/, (m) => m.emissiveColor.r > .3), lampMats = emissive(/^lampG/, () => true);
    const scaleE = (mats: Map<any, [number, number, number]>, k: number) => mats.forEach((b, m) => m.emissiveColor.set(b[0] * k, b[1] * k, b[2] * k));
    const rinkObjs = host.objects(/^rink/);
    const lampDefs = data.lampTops.map((_, i) => i).filter((i) => i % 2 === 0).map((i) => 'lampL' + i);
    const applyTime = () => {
      const S = skyAt(st.time);
      skyMat.setVector3('uTop', V(S.top)); skyMat.setVector3('uMid', V(S.mid)); skyMat.setVector3('uHor', V(S.hor)); skyMat.setVector3('uGlow', V(S.glow));
      skyMat.setFloat('uStars', S.stars * st.stars); skyMat.setFloat('uMoonK', S.moon); skyMat.setFloat('uSunK', S.sun);
      skyMat.setVector3('uSun', new BA.Vector3(.8, -.12 + S.sun * .16, -.3));
      const night = 1 - S.sun * .7, glowK = .35 + .65 * night;
      host.setField('moon', 'intensity', .35 + .75 * night + .3 * S.sun);
      host.setField('moon', 'color', [.55 + .45 * S.sun, .66 + .1 * S.sun, 1 - .35 * S.sun]);
      host.setField('fill', 'intensity', .15 + .2 * S.sun);
      scaleE(winMats, st.windows * (.5 + night));
      scaleE(lampMats, st.windows * (.6 + night * 1.2));
      for (const d of lampDefs) host.setField(d, 'intensity', st.windows * glowK * 1.1);
      host.setField('treeLight', 'intensity', 1.5 * st.glow * (.5 + night));
      host.setField('treeLight2', 'intensity', .7 * st.glow * (.5 + night));
      host.setField('demoFog', 'color', [S.hor[0] * .6 + S.mid[0] * .2, S.hor[1] * .6 + S.mid[1] * .2, S.hor[2] * .6 + S.mid[2] * .2]);
      host.setField('demoFog', 'visibilityRange', st.fog > 0 ? 60 + 520 / Math.max(st.fog, .05) : 0);
      snowMat.setVector3('uCol', new BA.Vector3(.85 + .45 * S.sun, .92 + .3 * S.sun, 1));
    };
    const applyAll = () => {
      applyTime();
      aur.isVisible = st.aurora > 0.01; aMat.setFloat('uI', st.aurora * (1 - skyAt(st.time).sun * .85));
      snowMat.setFloat('uFrac', st.snow); snowMat.setFloat('uSize', st.flake); snow.isVisible = st.snow > 0;
      const ang = st.windDir * Math.PI / 180; snowMat.setVector2('uWind', new BA.Vector2(Math.cos(ang) * st.wind * 2.4, Math.sin(ang) * st.wind * 2.4));
      orn.isVisible = !!st.ornaments; star.isVisible = !!st.ornaments;
      rinkObjs.forEach((o: any) => { o.isVisible = !!st.rink; });
      body.autoOrbit = st.spin > 0;
      host.applyLook({ bloomWeight: st.bloom, exposure: st.exposure, bloom: true, glow: st.halo > 0, glowIntensity: st.halo, dof: !!st.tilt, dofAperture: 7, dofFocus: 0 });
    };
    applyAll();

    upd.push((t, dt, eye) => {
      const S = skyAt(st.time);
      skyMat.setFloat('uT', t % 1000); aMat.setFloat('uT', (t * st.auroraSpeed) % 4000);
      snowMat.setFloat('uT', (t * st.fall) % 10000); snowMat.setVector3('uCam', eye);
      // lights
      const mode = LIGHT_MODES[st.lightMode], night = 1 - S.sun * .6;
      let n = 0;
      for (let i = 0; i < NB; i++) {
        const b = bulbs[i];
        const c: RGB = mode === 'rainbow' ? hsl((t * .08 + b.k * .021) % 1, .9, .55) : (mode as RGB[])[b.k % (mode as RGB[]).length];
        const tw = st.twinkle <= 0 ? 1 : st.chase ? Math.pow(.5 + .5 * Math.sin(t * st.twinkle * 3 - b.k * .35), 2) : .55 + .45 * Math.sin(t * st.twinkle * 2 + b.ph);
        const k = (1.5 + 2.6 * tw) * st.lightGlow * (.5 + .5 * night);
        lights.pos[n * 3] = b.x; lights.pos[n * 3 + 1] = b.y; lights.pos[n * 3 + 2] = b.z;
        lights.col[n * 3] = c[0] * k; lights.col[n * 3 + 1] = c[1] * k; lights.col[n * 3 + 2] = c[2] * k;
        lights.size[n] = .2 * (.8 + .4 * tw) * st.lightSize; lights.alpha[n] = 1; n++;
      }
      lights.commit(st.lightsOn ? n : 0);
      wires.isVisible = !!st.lightsOn;
      // halos around the lamps
      let m = 0; const nn = 1 - S.sun * .5;
      data.lampTops.forEach((l) => { halos.pos.set([l[0], l[1] + .05, l[2]], m * 3); halos.col.set([1.4, .85, .4], m * 3); halos.size[m] = 1.6; halos.alpha[m] = .55 * st.windows * nn; m++; });
      halos.commit(m);
      // smoke
      let sn = 0;
      if (st.smoke) data.chimneys.forEach((c, ci) => {
        for (let j = 0; j < PER; j++) {
          const idx = ci * PER + j; sAge[idx] += dt * .09; if (sAge[idx] > 1) sAge[idx] -= 1;
          const a = sAge[idx], w = st.wind * 2.4;
          smoke.pos[sn * 3] = c[0] + Math.cos(st.windDir * .01745) * w * a * 5 + Math.sin(idx * 3.1 + t * .4) * .3 * a * 3;
          smoke.pos[sn * 3 + 1] = c[1] + a * 7;
          smoke.pos[sn * 3 + 2] = c[2] + Math.sin(st.windDir * .01745) * w * a * 5 + Math.cos(idx * 1.7 + t * .3) * .3 * a * 3;
          const g = .4 + .2 * S.sun; smoke.col[sn * 3] = g + .15; smoke.col[sn * 3 + 1] = g + .12; smoke.col[sn * 3 + 2] = g + .12;
          smoke.size[sn] = .5 + a * 2.4; smoke.alpha[sn] = Math.sin(a * Math.PI) * .32; sn++;
        }
      });
      smoke.commit(sn);
      // shooting star
      if (st.meteors && shoot.t < 0 && Math.random() < dt * .12 && S.stars > .3) {
        const a = Math.random() * 6.283; shoot = { t: 0, x: Math.cos(a) * 500, y: 300 + Math.random() * 120, z: Math.sin(a) * 500, dx: -Math.sin(a) * 400, dy: -90, dz: Math.cos(a) * 400 };
      }
      let sc = 0;
      if (shoot.t >= 0) {
        shoot.t += dt; const k = shoot.t / 1.1;
        for (let j = 0; j < 12; j++) { const tt = Math.max(0, k - j * .02); shootS.pos.set([eye.x + shoot.x + shoot.dx * tt, eye.y + shoot.y + shoot.dy * tt, eye.z + shoot.z + shoot.dz * tt], j * 3); const b = (1 - j / 12) * 4; shootS.col.set([b, b, b * 1.1], j * 3); shootS.size[j] = 4.5 * (1 - j / 14); shootS.alpha[j] = Math.sin(Math.min(1, k) * Math.PI); sc++; }
        if (k > 1) shoot.t = -1;
      }
      shootS.commit(sc);
      star.rotation.y = t * .6; star.scaling.setAll(1 + .06 * Math.sin(t * 3));
    });

    return {
      set(id, v) {
        st[id] = v;
        if (['lightMode', 'twinkle', 'chase', 'lightsOn', 'lightGlow', 'lightSize', 'meteors', 'smoke', 'auroraSpeed', 'fall'].includes(id)) return;
        applyAll();
      },
      update(t, dt) { const cam = host.camera(); if (!cam) return; const eye = cam.globalPosition; for (const f of upd) f(t, dt, eye); },
      dispose() { body.autoOrbit = false; },
    };
  };
}

export const holidayDemo: DemoDef = {
  id: 'holiday',
  title: 'Winter Village',
  tagline: 'A procedural holiday square with snow, aurora and twinkling lights',
  glyph: '❄',
  accent: '#7ed6ff',
  about: 'Every house, fir, lamp, stall and gift is generated from a seed into a real X3D 4.1 scene (PhysicalMaterial, Extrusion, IndexedFaceSet, lights). The sky, aurora, GPU snowfall, string lights, chimney smoke and shooting stars are Babylon layers on top: one set of WGSL shaders for both WebGPU and WebGL2, a GlowLayer halo on the bulbs, the star and every lit window. Use the controls to change the hour, weather, light colours and layout; Randomize re-rolls the whole village.',
  credit: 'Procedural scene first built for x3d.threejs, ported to Babylon.',
  look: { tone: 'aces', exposure: 1.05, bloom: true, bloomThreshold: 0.85, bloomWeight: 0.5, bloomKernel: 65, vignette: true, vignetteWeight: 1.15, grain: true, grainIntensity: 3, fxaa: true, envPreset: 'observatory', envIntensity: 0.22, shadows: true, shadowResolution: 2048, ao: false, outline: false, glow: true, glowIntensity: 0.35, dof: false },
  controls: [
    { id: 'time', label: 'Hour', type: 'range', min: 0, max: 1, step: 0.01, value: 0.2, group: 'Sky', hint: 'Deep night, blue hour, golden dusk' },
    { id: 'aurora', label: 'Aurora', type: 'range', min: 0, max: 2, step: 0.05, value: 1, group: 'Sky' },
    { id: 'auroraSpeed', label: 'Aurora speed', type: 'range', min: 0, max: 3, step: 0.05, value: 1, group: 'Sky' },
    { id: 'stars', label: 'Stars', type: 'range', min: 0, max: 1.5, step: 0.05, value: 1, group: 'Sky' },
    { id: 'meteors', label: 'Shooting stars', type: 'toggle', value: true, group: 'Sky' },
    { id: 'snow', label: 'Snowfall', type: 'range', min: 0, max: 1, step: 0.02, value: 0.6, group: 'Weather' },
    { id: 'flake', label: 'Flake size', type: 'range', min: 0.3, max: 3, step: 0.05, value: 1, group: 'Weather' },
    { id: 'fall', label: 'Fall speed', type: 'range', min: 0, max: 3, step: 0.05, value: 1, group: 'Weather' },
    { id: 'wind', label: 'Wind', type: 'range', min: 0, max: 4, step: 0.05, value: 0.6, group: 'Weather' },
    { id: 'windDir', label: 'Wind direction', type: 'range', min: 0, max: 360, step: 5, value: 40, group: 'Weather' },
    { id: 'fog', label: 'Fog', type: 'range', min: 0, max: 3, step: 0.05, value: 0.8, group: 'Weather' },
    { id: 'smoke', label: 'Chimney smoke', type: 'toggle', value: true, group: 'Weather' },
    { id: 'lightsOn', label: 'String lights', type: 'toggle', value: true, group: 'Lights' },
    { id: 'lightMode', label: 'Colours', type: 'select', value: 'warm', group: 'Lights', options: [{ value: 'warm', label: 'Warm white' }, { value: 'classic', label: 'Classic multicolour' }, { value: 'candy', label: 'Candy cane' }, { value: 'icy', label: 'Icy blue' }, { value: 'rainbow', label: 'Rainbow cycle' }] },
    { id: 'twinkle', label: 'Twinkle', type: 'range', min: 0, max: 4, step: 0.1, value: 1.2, group: 'Lights' },
    { id: 'chase', label: 'Chase pattern', type: 'toggle', value: false, group: 'Lights' },
    { id: 'lightGlow', label: 'Light glow', type: 'range', min: 0.2, max: 2.5, step: 0.05, value: 1, group: 'Lights' },
    { id: 'lightSize', label: 'Bulb size', type: 'range', min: 0.4, max: 3, step: 0.05, value: 1.2, group: 'Lights' },
    { id: 'windows', label: 'Window & lamp glow', type: 'range', min: 0, max: 2, step: 0.05, value: 1, group: 'Lights' },
    { id: 'glow', label: 'Tree light', type: 'range', min: 0, max: 2.5, step: 0.05, value: 1, group: 'Lights' },
    { id: 'halo', label: 'Glow halo', type: 'range', min: 0, max: 1.5, step: 0.05, value: 0.35, group: 'Look', hint: 'Babylon GlowLayer around bulbs, the star and lit windows' },
    { id: 'ornaments', label: 'Ornaments & star', type: 'toggle', value: true, group: 'Tree' },
    { id: 'rink', label: 'Ice rink', type: 'toggle', value: true, group: 'Village' },
    { id: 'seed', label: 'Seed', type: 'range', min: 1, max: 99, step: 1, value: 12, group: 'Village', rebuild: true },
    { id: 'houses', label: 'Houses', type: 'range', min: 5, max: 16, step: 1, value: 11, group: 'Village', rebuild: true },
    { id: 'firs', label: 'Forest density', type: 'range', min: 0, max: 220, step: 5, value: 110, group: 'Village', rebuild: true },
    { id: 'bloom', label: 'Bloom', type: 'range', min: 0, max: 1.5, step: 0.05, value: 0.5, group: 'Look' },
    { id: 'exposure', label: 'Exposure', type: 'range', min: 0.5, max: 2, step: 0.05, value: 1.05, group: 'Look' },
    { id: 'tilt', label: 'Miniature (depth of field)', type: 'toggle', value: false, group: 'Look', hint: 'Babylon depth of field focused on the centre of the view: the village as a tabletop model' },
    { id: 'spin', label: 'Slow orbit', type: 'toggle', value: false, group: 'Look' },
  ],
  presets: [
    { name: 'Silent night', values: { time: 0.05, aurora: 0.4, snow: 0.45, wind: 0.2, lightMode: 'warm', fog: 0.8, twinkle: 0.8 } },
    { name: 'Blue hour', values: { time: 0.5, aurora: 0.2, snow: 0.5, lightMode: 'warm', fog: 1.2, stars: 0.6 } },
    { name: 'Golden dusk', values: { time: 0.95, aurora: 0, snow: 0.4, lightMode: 'warm', fog: 0.6 } },
    { name: 'Aurora Christmas', values: { time: 0.08, aurora: 1.7, auroraSpeed: 1.4, snow: 0.35, lightMode: 'classic', wind: 0.3 } },
    { name: 'Blizzard', values: { time: 0.2, snow: 1, wind: 3.2, windDir: 20, fall: 1.8, fog: 2.2, aurora: 0.2, flake: 1.2 } },
    { name: 'Candy town', values: { time: 0.3, lightMode: 'candy', chase: true, twinkle: 2.4, lightGlow: 1.6, lightSize: 1.8, snow: 0.5 } },
    { name: 'Snow globe', values: { time: 0.12, tilt: true, snow: 0.9, flake: 1.4, aurora: 0.8, halo: 0.6, spin: true, lightMode: 'classic' } },
    { name: 'Rainbow disco', values: { lightMode: 'rainbow', twinkle: 3, chase: true, lightGlow: 2, bloom: 1, snow: 0.3 } },
  ],
  async build(p) {
    const d = buildX3D(p);
    return { xml: d.xml, name: `Winter Village (seed ${p.seed})`, note: `${p.houses} houses`, live: makeLive(d) };
  },
};
