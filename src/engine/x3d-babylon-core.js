// Extracted deterministically from x3d.loom/x3d.webgpu
(function () {
"use strict";
/* One WebGPU adapter request that does not give up early. Babylon asks navigator.gpu.requestAdapter() with its own options (the high-performance
   hint); on some machines only the plain call, the low-power hint or the software adapter answers (x3d.loom PR 14, playbook 4.1). This wraps the
   call so the plain request goes first, then the caller's options, low-power, then the fallback adapter, and records which one answered
   (window.__adapter, window.__adapterVia) so a page can say so on screen and the Timing panel can name the GPU. Loaded before the body starts. */
(() => {
  const gpu = navigator.gpu;
  if (!gpu || gpu.__plainFirst) return;
  const orig = gpu.requestAdapter.bind(gpu);
  gpu.requestAdapter = async (opts) => {
    let a = null;
    for (const o of [undefined, opts, { powerPreference: 'low-power' }, { forceFallbackAdapter: true }]) {
      try { a = await orig(o); } catch (e) { a = null; }
      if (a) { window.__adapter = a; window.__adapterVia = o === undefined ? 'default' : JSON.stringify(o); break; }
    }
    return a;
  };
  gpu.__plainFirst = true;
})();

/* x3d reader for the Babylon body: parser, field tables, event model (copied from viewer-v3, extended with the nodes the brain scenes use) */
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; },
};
const m4 = { ident() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; } };
const quat = {
  fromAxisAngle(ax, ang) { const n = v3.norm(ax); if (!n[0] && !n[1] && !n[2]) return [0, 0, 0, 1]; const s = Math.sin(ang / 2); return [n[0] * s, n[1] * s, n[2] * s, Math.cos(ang / 2)]; },
  mul: (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
                  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]],
  norm(a) { const l = Math.hypot(a[0], a[1], a[2], a[3]) || 1; return [a[0] / l, a[1] / l, a[2] / l, a[3] / l]; },
  rotate(q, v) {
    const u = [q[0], q[1], q[2]], w = q[3], uv = v3.cross(u, v), uuv = v3.cross(u, uv);
    return [v[0] + 2 * (w * uv[0] + uuv[0]), v[1] + 2 * (w * uv[1] + uuv[1]), v[2] + 2 * (w * uv[2] + uuv[2])];
  },
  slerp(a, b, t) { // shortest path, as 19775-1 asks of OrientationInterpolator
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    if (d < 0) { b = b.map((x) => -x); d = -d; }
    if (d > 0.9995) return quat.norm(a.map((x, i) => x + (b[i] - x) * t));
    const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
    return a.map((x, i) => x * wa + b[i] * wb);
  },
  toAxisAngle(q) {
    const w = clamp(q[3], -1, 1), s = Math.sqrt(1 - w * w);
    if (s < 1e-6) return [0, 0, 1, 0];
    return [q[0] / s, q[1] / s, q[2] / s, 2 * Math.acos(w)];
  },
  fromMat(m) { // rotation part of a column-major matrix with uniform scale (the Viewpoint's parent transform)
    const c = (i) => { const l = Math.hypot(m[i], m[i + 1], m[i + 2]) || 1; return [m[i] / l, m[i + 1] / l, m[i + 2] / l]; };
    const a = c(0), b = c(4), d = c(8), tr = a[0] + b[1] + d[2];
    let q;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(b[2] - d[1]) / s, (d[0] - a[2]) / s, (a[1] - b[0]) / s, s / 4]; }
    else if (a[0] > b[1] && a[0] > d[2]) { const s = Math.sqrt(1 + a[0] - b[1] - d[2]) * 2; q = [s / 4, (b[0] + a[1]) / s, (d[0] + a[2]) / s, (b[2] - d[1]) / s]; }
    else if (b[1] > d[2]) { const s = Math.sqrt(1 + b[1] - a[0] - d[2]) * 2; q = [(b[0] + a[1]) / s, s / 4, (d[1] + b[2]) / s, (d[0] - a[2]) / s]; }
    else { const s = Math.sqrt(1 + d[2] - a[0] - b[1]) * 2; q = [(d[0] + a[2]) / s, (d[1] + b[2]) / s, s / 4, (a[1] - b[0]) / s]; }
    return quat.norm(q);
  },
  toMat(q) {
    const [x, y, z, w] = q, m = m4.ident();
    m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y + w * z); m[2] = 2 * (x * z - w * y);
    m[4] = 2 * (x * y - w * z); m[5] = 1 - 2 * (x * x + z * z); m[6] = 2 * (y * z + w * x);
    m[8] = 2 * (x * z + w * y); m[9] = 2 * (y * z - w * x); m[10] = 1 - 2 * (x * x + y * y);
    return m;
  },
};
const R = { hooks: {} };
// IDs identify logical nodes across all execution contexts, including detached
// scenes. Per-parse indices alias event guards and Babylon caches after import.
let nextNodeId = 0;
R.allocNodeId = () => nextNodeId++;
const num = (s) => { const v = parseFloat(s); return Number.isFinite(v) ? v : 0; };
const numList = (s) => { const t = String(s).replace(/,/g, ' ').trim(); return t ? t.split(/\s+/).map(num) : []; };
const chunk = (a, n) => { const o = []; for (let i = 0; i + n <= a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const fixed = (n, d) => (s) => { const a = numList(s); while (a.length < n) a.push(d[a.length] ?? 0); return a.slice(0, n); };
function mfString(s) { const out = []; const re = /"((?:[^"\\]|\\.)*)"/g; let m; while ((m = re.exec(s))) out.push(m[1].replace(/\\(.)/g, '$1')); return out.length || !s.trim() ? out : [s.trim()]; }
const PARSE = {
  SFBool: (s) => /^\s*true\s*$/i.test(s), SFString: (s) => s, SFInt32: (s) => parseInt(s, 10) || 0,
  SFFloat: num, SFTime: num, SFDouble: num,
  SFVec2f: fixed(2, [0, 0]), SFVec4f: fixed(4, [0, 0, 0, 0]), SFVec3f: fixed(3, [0, 0, 0]), SFColor: fixed(3, [0, 0, 0]), SFColorRGBA: fixed(4, [0, 0, 0, 1]), SFRotation: fixed(4, [0, 0, 1, 0]),
  MFFloat: numList, MFInt32: (s) => numList(s).map(Math.trunc), MFTime: numList,
  MFVec2f: (s) => chunk(numList(s), 2), MFVec3f: (s) => chunk(numList(s), 3), MFColor: (s) => chunk(numList(s), 3),
  MFColorRGBA: (s) => chunk(numList(s), 4), MFRotation: (s) => chunk(numList(s), 4), MFString: mfString,
};
const IO = 'io', IN = 'in', OUT = 'out', INIT = 'init';
const LIGHT = { on: ['SFBool', IO, true], color: ['SFColor', IO, [1, 1, 1]], intensity: ['SFFloat', IO, 1], ambientIntensity: ['SFFloat', IO, 0],
                global: ['SFBool', IO, false], shadows: ['SFBool', IO, false], shadowIntensity: ['SFFloat', IO, 1] };
const GROUP = { children: ['MFNode', IO, []], visible: ['SFBool', IO, true] };
const interp = (t) => ({ key: ['MFFloat', IO, []], keyValue: ['MF' + t, IO, []], set_fraction: ['SFFloat', IN, 0], value_changed: ['SF' + t, OUT, null] });
const solid = { solid: ['SFBool', INIT, true] };
const geomNodes = { coord: ['SFNode', IO, null], normal: ['SFNode', IO, null], color: ['SFNode', IO, null], texCoord: ['SFNode', IO, null], attrib: ['MFNode', IO, []],
                    ccw: ['SFBool', INIT, true], colorPerVertex: ['SFBool', INIT, true], normalPerVertex: ['SFBool', INIT, true], ...solid };
const emitter = { position: ['SFVec3f', IO, [0, 0, 0]], direction: ['SFVec3f', IO, [0, 1, 0]], speed: ['SFFloat', IO, 0], variation: ['SFFloat', IO, 0.25],
                  mass: ['SFFloat', IO, 0], surfaceArea: ['SFFloat', IO, 0], on: ['SFBool', IO, true] };
const DEFS = {
  GaussianSplats: { positions: ['MFVec3f', IO, []], scales: ['MFVec3f', IO, []], orientations: ['MFRotation', IO, []], opacities: ['MFFloat', IO, []],
                    sphericalHarmonicsDegree0Coef0: ['MFColor', IO, []], visible: ['SFBool', IO, true], bboxCenter: ['SFVec3f', INIT, [0, 0, 0]], bboxSize: ['SFVec3f', INIT, [-1, -1, -1]] },
  WorldInfo: { title: ['SFString', IO, ''], info: ['MFString', IO, []] },
  NavigationInfo: { type: ['MFString', IO, ['EXAMINE', 'ANY']], headlight: ['SFBool', IO, true], speed: ['SFFloat', IO, 1], set_bind: ['SFBool', IN, false],
                    transitionType: ['MFString', IO, ['LINEAR']], transitionTime: ['SFTime', IO, 1], visibilityLimit: ['SFFloat', IO, 0],
                    avatarSize: ['MFFloat', IO, [0.25, 1.6, 0.75]], isBound: ['SFBool', OUT, false], bindTime: ['SFTime', OUT, 0] },
  Viewpoint: { position: ['SFVec3f', IO, [0, 0, 10]], orientation: ['SFRotation', IO, [0, 0, 1, 0]], fieldOfView: ['SFFloat', IO, 0.7854],
               centerOfRotation: ['SFVec3f', IO, [0, 0, 0]], description: ['SFString', IO, ''], set_bind: ['SFBool', IN, false], jump: ['SFBool', IO, true],
               retainUserOffsets: ['SFBool', IO, false], nearDistance: ['SFFloat', IO, -1], farDistance: ['SFFloat', IO, -1],
               isBound: ['SFBool', OUT, false], bindTime: ['SFTime', OUT, 0] },
  Background: { skyColor: ['MFColor', IO, [[0, 0, 0]]], skyAngle: ['MFFloat', IO, []], groundColor: ['MFColor', IO, []], groundAngle: ['MFFloat', IO, []],
                transparency: ['SFFloat', IO, 0], set_bind: ['SFBool', IN, false] },
  Fog: { color: ['SFColor', IO, [1, 1, 1]], fogType: ['SFString', IO, 'LINEAR'], visibilityRange: ['SFFloat', IO, 0], set_bind: ['SFBool', IN, false] },
  DirectionalLight: { ...LIGHT, direction: ['SFVec3f', IO, [0, 0, -1]] },
  PointLight: { ...LIGHT, global: ['SFBool', IO, true], location: ['SFVec3f', IO, [0, 0, 0]], radius: ['SFFloat', IO, 100], attenuation: ['SFVec3f', IO, [1, 0, 0]] },
  SpotLight: { ...LIGHT, global: ['SFBool', IO, true], location: ['SFVec3f', IO, [0, 0, 0]], direction: ['SFVec3f', IO, [0, 0, -1]], radius: ['SFFloat', IO, 100],
               attenuation: ['SFVec3f', IO, [1, 0, 0]], beamWidth: ['SFFloat', IO, 0.589049], cutOffAngle: ['SFFloat', IO, 1.570796] },
  Transform: { ...GROUP, translation: ['SFVec3f', IO, [0, 0, 0]], rotation: ['SFRotation', IO, [0, 0, 1, 0]], scale: ['SFVec3f', IO, [1, 1, 1]],
               scaleOrientation: ['SFRotation', IO, [0, 0, 1, 0]], center: ['SFVec3f', IO, [0, 0, 0]] },
  Group: { ...GROUP },
  Switch: { ...GROUP, whichChoice: ['SFInt32', IO, -1] },
  Billboard: { ...GROUP, axisOfRotation: ['SFVec3f', IO, [0, 1, 0]] },
  Shape: { appearance: ['SFNode', IO, null], geometry: ['SFNode', IO, null], castShadow: ['SFBool', IO, true], visible: ['SFBool', IO, true] },
  Appearance: { material: ['SFNode', IO, null], shaders: ['MFNode', IO, []], blendMode: ['SFNode', IO, null], depthMode: ['SFNode', IO, null] },
  ComposedShader: { language: ['SFString', INIT, ''], parts: ['MFNode', IO, []], activate: ['SFBool', IN, false], isSelected: ['SFBool', OUT, false], isValid: ['SFBool', OUT, false] },
  ShaderPart: { url: ['MFString', IO, []], type: ['SFString', INIT, 'VERTEX'] },
  BlendMode: { blendColor: ['SFColorRGBA', IO, [0, 0, 0, 0]], sourceColorFactor: ['SFString', IO, 'SRC_ALPHA'], sourceAlphaFactor: ['SFString', IO, 'ONE'],
               destinationColorFactor: ['SFString', IO, 'ONE_MINUS_SRC_ALPHA'], destinationAlphaFactor: ['SFString', IO, 'ONE_MINUS_SRC_ALPHA'],
               colorEquation: ['SFString', IO, 'FUNC_ADD'], alphaEquation: ['SFString', IO, 'FUNC_ADD'] },
  DepthMode: { polygonOffset: ['SFVec2f', IO, [0, 0]], depthRange: ['SFVec2f', IO, [0, 1]], depthTest: ['SFBool', IO, true], depthFunction: ['SFString', IO, 'LESS_EQUAL'],
               depthMask: ['SFBool', IO, true] },
  Material: { diffuseColor: ['SFColor', IO, [0.8, 0.8, 0.8]], specularColor: ['SFColor', IO, [0, 0, 0]], emissiveColor: ['SFColor', IO, [0, 0, 0]],
              shininess: ['SFFloat', IO, 0.2], ambientIntensity: ['SFFloat', IO, 0.2], transparency: ['SFFloat', IO, 0] },
  PhysicalMaterial: { baseColor: ['SFColor', IO, [1, 1, 1]], metallic: ['SFFloat', IO, 1], roughness: ['SFFloat', IO, 1], emissiveColor: ['SFColor', IO, [0, 0, 0]],
                      occlusionStrength: ['SFFloat', IO, 1], transparency: ['SFFloat', IO, 0] },
  UnlitMaterial: { emissiveColor: ['SFColor', IO, [1, 1, 1]], transparency: ['SFFloat', IO, 0] },
  Box: { size: ['SFVec3f', INIT, [2, 2, 2]], ...solid },
  Sphere: { radius: ['SFFloat', INIT, 1], ...solid },
  Cylinder: { radius: ['SFFloat', INIT, 1], height: ['SFFloat', INIT, 2], top: ['SFBool', IO, true], bottom: ['SFBool', IO, true], side: ['SFBool', IO, true], ...solid },
  Cone: { bottomRadius: ['SFFloat', INIT, 1], height: ['SFFloat', INIT, 2], side: ['SFBool', IO, true], bottom: ['SFBool', IO, true], ...solid },
  Coordinate: { point: ['MFVec3f', IO, []] },
  Normal: { vector: ['MFVec3f', IO, []] },
  FloatVertexAttribute: { name: ['SFString', INIT, ''], numComponents: ['SFInt32', INIT, 4], value: ['MFFloat', IO, []] },
  IndexedTriangleSet: { ...geomNodes, index: ['MFInt32', INIT, []], set_index: ['MFInt32', IN, []] },
  TriangleStripSet: { ...geomNodes, stripCount: ['MFInt32', IO, []] },
  IndexedFaceSet: { ...geomNodes, coordIndex: ['MFInt32', INIT, []], normalIndex: ['MFInt32', INIT, []], colorIndex: ['MFInt32', INIT, []], texCoordIndex: ['MFInt32', INIT, []],
                    convex: ['SFBool', INIT, true], creaseAngle: ['SFFloat', INIT, 0], set_coordIndex: ['MFInt32', IN, []] },
  TimeSensor: { cycleInterval: ['SFTime', IO, 1], enabled: ['SFBool', IO, true], loop: ['SFBool', IO, false], startTime: ['SFTime', IO, 0], stopTime: ['SFTime', IO, 0],
                pauseTime: ['SFTime', IO, 0], resumeTime: ['SFTime', IO, 0], description: ['SFString', IO, ''],
                fraction_changed: ['SFFloat', OUT, 0], time: ['SFTime', OUT, 0], cycleTime: ['SFTime', OUT, 0], isActive: ['SFBool', OUT, false],
                elapsedTime: ['SFTime', OUT, 0], isPaused: ['SFBool', OUT, false] },
  TouchSensor: { enabled: ['SFBool', IO, true], description: ['SFString', IO, ''], touchTime: ['SFTime', OUT, 0], isActive: ['SFBool', OUT, false],
                 isOver: ['SFBool', OUT, false], hitPoint_changed: ['SFVec3f', OUT, [0, 0, 0]], hitNormal_changed: ['SFVec3f', OUT, [0, 0, 1]] },
  IntegerSequencer: interp('Int32'),
  ScalarInterpolator: interp('Float'), PositionInterpolator: interp('Vec3f'), OrientationInterpolator: interp('Rotation'), ColorInterpolator: interp('Color'),
  ParticleSystem: { enabled: ['SFBool', IO, true], createParticles: ['SFBool', IO, true], geometryType: ['SFString', INIT, 'QUAD'], maxParticles: ['SFInt32', IO, 200],
                    particleLifetime: ['SFFloat', IO, 5], lifetimeVariation: ['SFFloat', IO, 0.25], particleSize: ['SFVec2f', IO, [0.02, 0.02]],
                    colorKey: ['MFFloat', INIT, []], color: ['SFNode', INIT, null], emitter: ['SFNode', INIT, null], physics: ['MFNode', INIT, []],
                    appearance: ['SFNode', IO, null], geometry: ['SFNode', IO, null], castShadow: ['SFBool', IO, true], visible: ['SFBool', IO, true],
                    isActive: ['SFBool', OUT, false] },
  PointEmitter: { ...emitter },
  ConeEmitter: { ...emitter, angle: ['SFFloat', IO, 0.7854] },
  ForcePhysicsModel: { force: ['SFVec3f', IO, [0, -9.8, 0]], enabled: ['SFBool', IO, true] },
  WindPhysicsModel: { direction: ['SFVec3f', IO, [1, 0, 0]], speed: ['SFFloat', IO, 0.1], gustiness: ['SFFloat', IO, 0.1], turbulence: ['SFFloat', IO, 0], enabled: ['SFBool', IO, true] },
  Color: { color: ['MFColor', IO, []] },
  ColorRGBA: { color: ['MFColorRGBA', IO, []] },
};
const CONTAINER = { Appearance: 'appearance', Material: 'material', PhysicalMaterial: 'material', UnlitMaterial: 'material',
  Box: 'geometry', Sphere: 'geometry', Cylinder: 'geometry', Cone: 'geometry', IndexedTriangleSet: 'geometry', TriangleStripSet: 'geometry', IndexedFaceSet: 'geometry',
  Color: 'color', ColorRGBA: 'color', Coordinate: 'coord', Normal: 'normal', FloatVertexAttribute: 'attrib',
  ComposedShader: 'shaders', ShaderPart: 'parts', BlendMode: 'blendMode', DepthMode: 'depthMode',
  PointEmitter: 'emitter', ConeEmitter: 'emitter', ForcePhysicsModel: 'physics', WindPhysicsModel: 'physics', BoundedPhysicsModel: 'physics' };
// big arrays stay flat typed arrays (a 9,000-track event has about 400,000 vertices)
const FLAT = { 'GaussianSplats.positions': Float32Array, 'GaussianSplats.scales': Float32Array, 'GaussianSplats.orientations': Float32Array, 'GaussianSplats.opacities': Float32Array, 'GaussianSplats.sphericalHarmonicsDegree0Coef0': Float32Array,
  'Coordinate.point': Float32Array, 'TextureCoordinate.point': Float32Array, 'Color.color': Float32Array, 'IndexedLineSet.coordIndex': Int32Array, 'Normal.vector': Float32Array, 'FloatVertexAttribute.value': Float32Array, 'IndexedTriangleSet.index': Int32Array,
  'IndexedFaceSet.coordIndex': Int32Array, 'IndexedFaceSet.normalIndex': Int32Array, 'TriangleStripSet.stripCount': Int32Array };
function flatNums(s, T) { const t = String(s).trim(); if (!t) return new T(0); const parts = t.split(/[\s,]+/), a = new T(parts.length); for (let i = 0; i < parts.length; i++) a[i] = +parts[i] || 0; return a; }
const ACCESS = { initializeOnly: INIT, inputOnly: IN, outputOnly: OUT, inputOutput: IO };
const fdefsOf = (n) => n.fdefs || DEFS[n.type];
const fieldType = (n, f) => (fdefsOf(n)[f] || ['SFString'])[0];
const INTERPOLATORS = new Set(['IntegerSequencer', 'ScalarInterpolator', 'PositionInterpolator', 'OrientationInterpolator', 'ColorInterpolator']);
const SKIP_ATTR = new Set(['DEF', 'USE', 'containerField', 'class', 'id', 'style']);
const clone = (v) => (Array.isArray(v) ? v.map(clone) : v);

function parseX3D(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const perr = doc.getElementsByTagName('parsererror')[0];
  if (perr) throw new Error('The XML does not parse: ' + perr.textContent.replace(/\s+/g, ' ').trim().slice(0, 220));
  const root = doc.documentElement;
  if (root.nodeName !== 'X3D') throw new Error('The root element is <' + root.nodeName + '>, not <X3D>.');
  const sceneEl = [...root.children].find((e) => e.nodeName === 'Scene');
  if (!sceneEl) throw new Error('There is no <Scene> element.');
  const ctx = { defs: new Map(), nodes: [], routeEls: [], warnings: [], skipped: new Map() };
  const children = [];
  for (const el of sceneEl.children) { const r = parseNode(el, ctx); if (r) children.push(r.node); }
  const routes = [];
  for (const el of ctx.routeEls) {
    const fn = el.getAttribute('fromNode'), ff = el.getAttribute('fromField'), tn = el.getAttribute('toNode'), tf = el.getAttribute('toField');
    const label = `${fn}.${ff} → ${tn}.${tf}`;
    const a = ctx.defs.get(fn), b = ctx.defs.get(tn);
    if (!a || !b) { ctx.warnings.push(`ROUTE ${label}: no node named ${!a ? fn : tn}.`); continue; }
    const from = resolveField(a, ff, 'out'), to = resolveField(b, tf, 'in');
    if (!from || !to) { ctx.warnings.push(`ROUTE ${label}: ${!from ? a.type + ' has no output ' + ff : b.type + ' has no input ' + tf}.`); continue; }
    const ta = fieldType(a, from), tb = fieldType(b, to);
    if (ta !== tb) { ctx.warnings.push(`ROUTE ${label}: ${ta} cannot feed ${tb}.`); continue; }
    const r = { from: a, fromField: from, to: b, toField: to, label, discrete: /^(SFBool|SFTime|SFInt32|SFString)$/.test(ta) };
    (a.out ||= {})[from] ||= [];
    if (a.out[from].some((q) => q.to === b && q.toField === to)) continue;        // the same ROUTE written twice is one ROUTE (19775-1 4.4.8.2)
    a.out[from].push(r);
    routes.push(r);
  }
  for (const [k, n] of ctx.skipped) ctx.warnings.push(`${n} × <${k}> is not supported by this small runtime and was skipped.`);
  return { children, nodes: ctx.nodes, defs: ctx.defs, routes, warnings: ctx.warnings };
}
function resolveField(node, name, dir) {
  const fields = fdefsOf(node);
  const f = fields[name];
  if (f && (f[1] === IO || f[1] === (dir === 'out' ? OUT : IN))) return name;
  if (dir === 'out' && name.endsWith('_changed')) { const b = name.slice(0, -8); if (fields[b] && fields[b][1] === IO) return b; }
  if (dir === 'in' && name.startsWith('set_')) { const b = name.slice(4); if (fields[b] && fields[b][1] === IO) return b; }
  return null;
}
function parseNode(el, ctx) {
  const tag = el.nodeName;
  if (tag === 'ROUTE') { ctx.routeEls.push(el); return null; }
  const use = el.getAttribute('USE');
  if (use) {
    const n = ctx.defs.get(use);
    if (!n) { ctx.warnings.push(`USE='${use}' comes before any DEF='${use}'.`); return null; }
    return { node: n, field: el.getAttribute('containerField') || CONTAINER[n.type] || 'children' };
  }
  const def = Object.hasOwn(DEFS, tag) ? DEFS[tag] : null;
  if (!def) { if (!/^(IS|connect|field|fieldValue|meta|head|component|unit)$/.test(tag)) ctx.skipped.set(tag, (ctx.skipped.get(tag) || 0) + 1); return null; }
  const node = { type: tag, def: el.getAttribute('DEF') || null, f: {}, id: R.allocNodeId(), out: null };
  for (const [name, [type, , dflt]] of Object.entries(def)) node.f[name] = type === 'MFNode' ? [] : clone(dflt);
  for (const a of el.attributes) {
    if ((SKIP_ATTR.has(a.name) && !(a.name === 'style' && (tag === 'FontStyle' || tag === 'ScreenFontStyle'))) || a.name.includes(':')) continue;   // `style` is an XML presentation attribute everywhere except FontStyle, where it is the field PLAIN | BOLD | ITALIC | BOLDITALIC
    const fd = Object.hasOwn(def, a.name) ? def[a.name] : null;
    if (!fd || fd[1] === OUT || fd[1] === IN) { ctx.warnings.push(`<${tag}> has no field ${a.name}; ignored.`); continue; }
    const flat = FLAT[tag + '.' + a.name];
    node.f[a.name] = flat ? flatNums(a.value, flat) : PARSE[fd[0]] ? PARSE[fd[0]](a.value) : a.value;
  }
  if (tag === 'ComposedShader') { // author-defined fields (u_phase and friends) join this node's own field table
    node.fdefs = { ...def };
    for (const c of el.children) {
      if (c.nodeName !== 'field') continue;
      const name = c.getAttribute('name'), type = c.getAttribute('type'), acc = ACCESS[c.getAttribute('accessType')];
      if (!name || !type || !acc || /Node$/.test(type) || !PARSE[type]) { ctx.warnings.push(`ComposedShader ${node.def || ''}: field ${name || '?'} (${type}) is not supported here; ignored.`); continue; }
      node.fdefs[name] = [type, acc, null];
      const v = c.getAttribute('value');
      node.f[name] = v != null ? PARSE[type](v) : PARSE[type](type.startsWith('MF') ? '' : type === 'SFBool' ? 'false' : '0');
    }
  }
  if (tag === 'ShaderPart' && !node.f.url.length && el.textContent.trim()) node.f.url = [el.textContent];
  if (node.def) ctx.defs.set(node.def, node);
  ctx.nodes.push(node);
  for (const c of el.children) {
    const r = parseNode(c, ctx);
    if (!r) continue;
    let fld = r.field;
    if (tag === 'ParticleSystem' && fld === 'colorRamp') fld = 'color'; // the X3D 3 name for the same field
    if (tag === 'Switch' && fld === 'choice') fld = 'children';        // the X3D 3 name for Switch children
    const fd = def[fld];
    if (!fd || (fd[0] !== 'MFNode' && fd[0] !== 'SFNode')) { ctx.warnings.push(`<${c.nodeName}> cannot go in ${tag}.${fld}; ignored.`); continue; }
    if (fd[0] === 'MFNode') node.f[fld].push(r.node); else node.f[fld] = r.node;
  }
  return { node, field: el.getAttribute('containerField') || CONTAINER[tag] || 'children' };
}

/* ------------------------------------------------------------ the event model
   One timestamp per frame. Each output field fires at most once per timestamp and each
   ROUTE carries at most one event per timestamp, which also breaks loops (19775-1 4.4.8.3). */
const events = {
  queue: [], firedRoutes: new Set(), firedOut: new Set(), traced: new Set(), ts: 0, count: 0, onLog: null,
  begin(ts) { this.ts = ts; this.firedRoutes.clear(); this.firedOut.clear(); this.traced.clear(); this.count = 0; },
  emit(node, field, value) {
    if (node._disposed) return;
    const key = node.id + '.' + field;
    if (this.firedOut.has(key)) return;
    this.firedOut.add(key);
    const rs = node.out && node.out[field];
    if (!rs) return;
    for (const r of rs) { if (this.firedRoutes.has(r)) continue; this.firedRoutes.add(r); this.queue.push(r, value); }
  },
  drain() {
    let guard = 0;
    while (this.queue.length && guard++ < 100000) {
      const r = this.queue.shift(), v = this.queue.shift();
      this.count++;
      // the log follows a cascade that a discrete event (a touch, a start time) set off in this timestamp
      if ((r.discrete || this.traced.has(r.from.id)) && this.onLog) { this.traced.add(r.to.id); this.onLog(r.label, v, fieldType(r.from, r.fromField)); }
      receive(r.to, r.toField, v);
    }
  },
};
function receive(node, field, value) {
  if (node._disposed) return;
  if (field === 'set_bind') { if (node.type === 'Viewpoint' && R.hooks.bind) R.hooks.bind(node, !!value); return; } // other bindables keep the first one
  if (field === 'set_fraction' && INTERPOLATORS.has(node.type)) {
    const out = interpolate(node, value);
    if (out != null) { node.f.value_changed = out; events.emit(node, 'value_changed', out); }
    return;
  }
  if (node.type === 'TimeSensor' && node.state && node.state.active) {
    if (field === 'startTime') return;                                            // ignored while active; a new cycleInterval is taken at the next tick, which keeps the place in the cycle
    if (field === 'stopTime' && value <= node.f.startTime) return;
  }
  node.f[field] = fitValue(node, field, value);
  node.version = (node.version || 0) + 1;
  if (R.hooks.changed) { R.rx = true; try { R.hooks.changed(node, field); } finally { R.rx = false; } }     // R.rx: the callbacks of this field are raised once, by emit below (an inputOutput echo is one event, as in X_ITE)
  events.emit(node, field, value);
  // a TimeSensor answers an event in the timestamp in which it came, not one frame later (unless its isActive has already gone out in this timestamp: 4.4.8.3)
  if (node.type === 'TimeSensor' && CLOCK_INPUTS.has(field) && events.ts && !events.firedOut.has(node.id + '.isActive')) R.tickTimeSensor(node, events.ts);
}
const CLOCK_INPUTS = new Set(['startTime', 'enabled', 'loop', 'pauseTime', 'resumeTime']);
/* The reader keeps some lists flat (typed arrays) and others as lists of vectors, by field. An event carries the shape of the field it left, so it is turned into the shape of the field it enters. */
const WIDTH = { MFVec2f: 2, MFVec3f: 3, MFColor: 3, MFVec4f: 4, MFRotation: 4, MFColorRGBA: 4 };
function fitValue(node, field, value) {
  const T = FLAT[node.type + '.' + field], w = WIDTH[fieldType(node, field)];
  if (!w) return clone(value);
  if (T) return ArrayBuffer.isView(value) ? value : Array.isArray(value) && Array.isArray(value[0]) ? T.from(value.flat()) : clone(value);
  if (!ArrayBuffer.isView(value)) return clone(value);
  const out = []; for (let i = 0; i + w <= value.length; i += w) out.push(Array.from(value.subarray(i, i + w)));
  return out;
}
function rgb2hsv([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0;
  if (d > 0) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h /= 6; if (h < 0) h += 1; }
  return [h, mx > 0 ? d / mx : 0, mx];
}
function hsv2rgb([h, s, v]) {
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  switch (((i % 6) + 6) % 6) { case 0: return [v, t, p]; case 1: return [q, v, p]; case 2: return [p, v, t]; case 3: return [p, q, v]; case 4: return [t, p, v]; default: return [v, p, q]; }
}
function hsvLerp(a, b, s) { // ColorInterpolator interpolates in HSV space (19775-1 19.4.2)
  const A = rgb2hsv(a), B = rgb2hsv(b);
  if (A[1] === 0) A[0] = B[0];
  if (B[1] === 0) B[0] = A[0];
  let dh = B[0] - A[0]; if (dh > 0.5) dh -= 1; if (dh < -0.5) dh += 1;
  let h = A[0] + dh * s; h -= Math.floor(h);
  return hsv2rgb([h, A[1] + (B[1] - A[1]) * s, A[2] + (B[2] - A[2]) * s]);
}
function interpolate(n, frac) {
  const k = n.f.key, kv = n.f.keyValue, N = Math.min(k.length, kv.length);
  if (!N) return null;
  let i = 0, j = 0, s = 0;
  if (frac <= k[0]) i = j = 0;
  else if (frac >= k[N - 1]) i = j = N - 1;
  else { while (i < N - 1 && frac >= k[i + 1]) i++; j = Math.min(i + 1, N - 1); const span = k[j] - k[i]; s = span > 0 ? (frac - k[i]) / span : 0; }
  const a = kv[i], b = kv[j];
  if (n.type === 'IntegerSequencer') return kv[frac >= k[N - 1] ? N - 1 : Math.max(0, i)];   // a sequencer steps: the value of the last key at or before the fraction
  switch (n.type) {
    case 'ScalarInterpolator': return a + (b - a) * s;
    case 'PositionInterpolator': return [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * s);
    case 'ColorInterpolator': return hsvLerp(a, b, s);
    case 'OrientationInterpolator': return quat.toAxisAngle(quat.slerp(quat.fromAxisAngle(a, a[3]), quat.fromAxisAngle(b, b[3]), s));
  }
  return null;
}
function tickTimeSensor(n, now) {
  const f = n.f, st = n.state || (n.state = { active: false, cycle: -1 });
  const ci = f.cycleInterval > 0 ? f.cycleInterval : 1;
  const stopValid = f.stopTime > f.startTime;
  if (!f.enabled) { if (st.active) { st.active = false; f.isActive = false; events.emit(n, 'isActive', false); } return; }
  if (!st.active) {
    if (now >= f.startTime && !(stopValid && now >= f.stopTime) && (f.loop || now < f.startTime + ci)) {
      st.active = true; f.isActive = true; events.emit(n, 'isActive', true);
      st.origin = f.startTime; st.ci = ci;
      st.cycle = Math.floor((now - f.startTime) / ci);
      f.cycleTime = st.origin + st.cycle * ci; events.emit(n, 'cycleTime', f.cycleTime);      // the moment the cycle began, not the moment of the frame that sees it (8.4.1)
    } else return;
  }
  if (st.ci !== ci) { st.origin = st.last - (st.last - st.origin) / st.ci * ci; st.ci = ci; }   // a new cycleInterval: go on from the same place in the cycle (8.4.1)
  st.last = now;
  const elapsed = now - f.startTime, k = (now - st.origin) / ci, c = Math.floor(k);
  let frac, ending = false, t = now;
  if (stopValid && now >= f.stopTime) { ending = true; t = f.stopTime; const e = (t - st.origin) / ci; frac = e - Math.floor(e); if (frac === 0 && e > 0) frac = 1; }
  else if (!f.loop && c > st.cycle) { ending = true; t = st.origin + (st.cycle + 1) * ci; frac = 1; }   // without loop it ends with the cycle it is in, which need not be the first
  else {
    frac = k - c; if (frac === 0 && elapsed > 0) frac = 1;
    if (c !== st.cycle) { st.cycle = c; f.cycleTime = st.origin + c * ci; events.emit(n, 'cycleTime', f.cycleTime); }
  }
  f.fraction_changed = frac; events.emit(n, 'fraction_changed', frac);
  f.time = t; events.emit(n, 'time', t);
  f.elapsedTime = elapsed; events.emit(n, 'elapsedTime', elapsed);
  if (ending) { st.active = false; f.isActive = false; events.emit(n, 'isActive', false); }
}

/* --------------------------------------------------------------- geometry */

/* ---- nodes added for the brain and torso scenes ---- */
const TEXNODE = { url: ['MFString', IO, []], repeatS: ['SFBool', INIT, true], repeatT: ['SFBool', INIT, true] };
Object.assign(DEFS, {
  ImageTexture: { ...TEXNODE },
  TextureCoordinate: { point: ['MFVec2f', IO, []] },
  IndexedLineSet: { coord: ['SFNode', IO, null], color: ['SFNode', IO, null], coordIndex: ['MFInt32', INIT, []], colorPerVertex: ['SFBool', INIT, true] },
  LineProperties: { applied: ['SFBool', IO, true], linetype: ['SFInt32', IO, 1], linewidthScaleFactor: ['SFFloat', IO, 0] },
  ClipPlane: { enabled: ['SFBool', IO, true], plane: ['SFVec4f', IO, [0, 1, 0, 0]] },
  ComposedCubeMapTexture: { frontTexture: ['SFNode', IO, null], backTexture: ['SFNode', IO, null], leftTexture: ['SFNode', IO, null], rightTexture: ['SFNode', IO, null],
                            topTexture: ['SFNode', IO, null], bottomTexture: ['SFNode', IO, null] },
  EnvironmentLight: { intensity: ['SFFloat', IO, 1], color: ['SFColor', IO, [1, 1, 1]], on: ['SFBool', IO, true], diffuseTexture: ['SFNode', IO, null],
                      specularTexture: ['SFNode', IO, null], diffuseCoefficients: ['MFFloat', IO, []], rotation: ['SFRotation', IO, [0, 0, 1, 0]], global: ['SFBool', IO, false] },
  Text: { string: ['MFString', IO, []], fontStyle: ['SFNode', IO, null], maxExtent: ['SFFloat', IO, 0], length: ['MFFloat', IO, []], solid: ['SFBool', INIT, false] },
  FontStyle: { family: ['MFString', IO, ['SERIF']], size: ['SFFloat', IO, 1], spacing: ['SFFloat', IO, 1], style: ['SFString', IO, 'PLAIN'], justify: ['MFString', IO, ['BEGIN']],
               horizontal: ['SFBool', INIT, true] },
  Sound: { intensity: ['SFFloat', IO, 1], source: ['SFNode', IO, null], location: ['SFVec3f', IO, [0, 0, 0]], spatialize: ['SFBool', INIT, true], priority: ['SFFloat', IO, 0],
           minFront: ['SFFloat', IO, 1], minBack: ['SFFloat', IO, 1], maxFront: ['SFFloat', IO, 10], maxBack: ['SFFloat', IO, 10], direction: ['SFVec3f', IO, [0, 0, 1]] },
  AudioClip: { url: ['MFString', IO, []], loop: ['SFBool', IO, false], startTime: ['SFTime', IO, 0], stopTime: ['SFTime', IO, 0], pitch: ['SFFloat', IO, 1],
               description: ['SFString', IO, ''], isActive: ['SFBool', OUT, false] },
  MetadataString: { name: ['SFString', IO, ''], value: ['MFString', IO, []] },
});
Object.assign(DEFS.PhysicalMaterial, { baseTexture: ['SFNode', IO, null], emissiveTexture: ['SFNode', IO, null], normalTexture: ['SFNode', IO, null],
  metallicRoughnessTexture: ['SFNode', IO, null], occlusionTexture: ['SFNode', IO, null] });
Object.assign(DEFS.UnlitMaterial, { emissiveTexture: ['SFNode', IO, null] });   // 19775-1 4.0 12.4.9: the unlit colour is emissiveColor times this texture
Object.assign(DEFS.Appearance, { texture: ['SFNode', IO, null], lineProperties: ['SFNode', IO, null], textureTransform: ['SFNode', IO, null] });
Object.assign(DEFS.IndexedTriangleSet, { texCoord: ['SFNode', IO, null] });
Object.assign(DEFS.IndexedFaceSet, { texCoord: ['SFNode', IO, null] });
Object.assign(CONTAINER, { ImageTexture: 'texture', TextureCoordinate: 'texCoord', IndexedLineSet: 'geometry', Text: 'geometry', LineProperties: 'lineProperties', FontStyle: 'fontStyle',
  AudioClip: 'source', ComposedCubeMapTexture: 'specularTexture', MetadataString: 'metadata' });
for (const t of ['Appearance','Shape','Group','Switch','Transform','Billboard','Viewpoint','NavigationInfo','Material','PhysicalMaterial','GaussianSplats']) DEFS[t].metadata = ['SFNode', IO, null];
Object.assign(DEFS.Shape, {});
const R_NOTE = new Set(['MetadataString']);

R.FLAT = FLAT; R.DEFS = DEFS; R.parseX3D = parseX3D; R.events = events; R.receive = receive; R.tickTimeSensor = tickTimeSensor; R.fieldType = fieldType; R.fdefsOf = fdefsOf; R.clone = clone;
R.v3 = v3; R.quat = quat; R.clamp = clamp; R.INTERPOLATORS = INTERPOLATORS; R.mfString = mfString; R.PARSE = PARSE; R.CONTAINER = CONTAINER;
R.resolveField = resolveField; R.FLAT = FLAT;

/* Additive reader nodes for the Gobbler 3 scene. Concatenated after brain/reader.js in the same bundle scope, so DEFS, PARSE, FLAT, CONTAINER,
   events, receive and R are visible. Nothing here changes how the brain scenes parse: entries are only added, and `receive` is wrapped. */

// ColorRGBA, Normal and the 3D texture coordinates of the ribbon quads stay flat typed arrays: the deep build carries 100,000+ numbers in them
FLAT['TextureCoordinate3D.point'] = Float32Array; FLAT['ColorRGBA.color'] = Float32Array; FLAT['IndexedFaceSet.texCoordIndex'] = Int32Array; FLAT['IndexedFaceSet.colorIndex'] = Int32Array;
FLAT['VolumeEmitter.coordIndex'] = Int32Array;
PARSE.MFBool = (s) => String(s).replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean).map((t) => /^true$/i.test(t));
PARSE.MFPixel = (s) => String(s).replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean).map((t) => (/^0x/i.test(t) ? parseInt(t, 16) : parseInt(t, 10) || 0));

Object.assign(DEFS, {
  PointSet: { coord: ['SFNode', IO, null], color: ['SFNode', IO, null], attrib: ['MFNode', IO, []] },
  TextureCoordinate3D: { point: ['MFVec3f', IO, []] },
  PixelTexture: { image: ['MFPixel', INIT, [0, 0, 0]], repeatS: ['SFBool', INIT, true], repeatT: ['SFBool', INIT, true] },
  VolumeEmitter: { ...emitter, coordIndex: ['MFInt32', INIT, []], coord: ['SFNode', INIT, null], internal: ['SFBool', INIT, true] },
  BooleanFilter: { set_boolean: ['SFBool', IN, false], inputTrue: ['SFBool', OUT, false], inputFalse: ['SFBool', OUT, false], inputNegate: ['SFBool', OUT, false] },
  BooleanSequencer: { key: ['MFFloat', IO, []], keyValue: ['MFBool', IO, []], set_fraction: ['SFFloat', IN, 0], value_changed: ['SFBool', OUT, false], next: ['SFBool', IN, false], previous: ['SFBool', IN, false] },
});
Object.assign(DEFS.IntegerSequencer, { next: ['SFBool', IN, false], previous: ['SFBool', IN, false] });
// a Coordinate inside a VolumeEmitter is the emitter's own, and ColorRGBA inside a ParticleSystem is its colour ramp
Object.assign(CONTAINER, { PointSet: 'geometry', TextureCoordinate3D: 'texCoord', PixelTexture: 'texture', VolumeEmitter: 'emitter' });
DEFS.Appearance.alphaMode = ['SFString', IO, 'AUTO']; DEFS.Appearance.metadata = ['SFNode', IO, null];

/* Boolean event utilities (19775-1 chapter 31). Both are pure event nodes: a ROUTE into them runs here, their outputs leave through events.emit. */
const _receive = receive;
receive = function (node, field, value) {
  if (node.type === 'BooleanFilter' && field === 'set_boolean') {
    const v = !!value;
    if (v) { node.f.inputTrue = true; events.emit(node, 'inputTrue', true); } else { node.f.inputFalse = false; events.emit(node, 'inputFalse', false); }
    node.f.inputNegate = !v; events.emit(node, 'inputNegate', !v);
    return;
  }
  if ((node.type === 'BooleanSequencer' || node.type === 'IntegerSequencer') && (field === 'set_fraction' || field === 'next' || field === 'previous')) {
    const k = node.f.key, kv = node.f.keyValue, N = Math.min(k.length, kv.length);
    if (!N) return;
    let i;
    if (field !== 'set_fraction' && !value) return;                               // next and previous listen to TRUE only
    if (field === 'set_fraction') { const fr = value; i = 0; if (fr >= k[N - 1]) i = N - 1; else if (fr > k[0]) { while (i < N - 1 && fr >= k[i + 1]) i++; } }
    else { const cur = node.state && node.state.i != null ? node.state.i : -1; i = field === 'next' ? (cur + 1) % N : (cur - 1 + N) % N; }
    node.state = node.state || {}; node.state.i = i;
    node.f.value_changed = kv[i]; events.emit(node, 'value_changed', kv[i]);
    return;
  }
  return _receive(node, field, value);
};
R.receive = receive;

Object.assign(DEFS.Shape, { bboxCenter: ['SFVec3f', INIT, [0, 0, 0]], bboxSize: ['SFVec3f', INIT, [-1, -1, -1]] });   // culling hints: the body does not use them

/* Gobbler demiurge on Babylon WebGPU: reader additions for the nodes the Demiurge scene has on top of Gobbler 3 Deep. Concatenated after gobbler/reader-ext.js in the same
   bundle scope (DEFS, FLAT, CONTAINER, IO, IN, OUT, INIT, GROUP and R are visible). Entries are only added; nothing that parses today parses differently.
     LOD                 children are the levels, range[] the switch distances, measured in the LOD's own frame
     HAnimHumanoid       a Transform whose skeleton (the joint tree) and skin (the bodies) are drawn; joints, segments, sites and viewpoints are lists of USE references, not drawn twice
     HAnimJoint/Segment/Site   a Transform (the joint rotates about its centre)
     ProximitySensor     the box test and the camera pose are the body's (body-dm.js); the page uses a huge one to read the camera
     Inline              url + load; the body fetches, parses and adopts the file when load turns true */

FLAT['HAnimJoint.skinCoordIndex'] = Int32Array; FLAT['HAnimJoint.skinCoordWeight'] = Float32Array;

const _xf = { translation: ['SFVec3f', IO, [0, 0, 0]], rotation: ['SFRotation', IO, [0, 0, 1, 0]], scale: ['SFVec3f', IO, [1, 1, 1]],
              scaleOrientation: ['SFRotation', IO, [0, 0, 1, 0]], center: ['SFVec3f', IO, [0, 0, 0]] };
Object.assign(DEFS, {
  LOD: { ...GROUP, range: ['MFFloat', INIT, []], center: ['SFVec3f', INIT, [0, 0, 0]], forceTransitions: ['SFBool', INIT, false] },
  HAnimJoint: { ...GROUP, ..._xf, name: ['SFString', IO, ''], skinCoordIndex: ['MFInt32', IO, []], skinCoordWeight: ['MFFloat', IO, []], displacements: ['MFNode', IO, []],
                llimit: ['MFFloat', IO, []], ulimit: ['MFFloat', IO, []], limitOrientation: ['SFRotation', IO, [0, 0, 1, 0]] },
  HAnimSegment: { ...GROUP, name: ['SFString', IO, ''], coord: ['SFNode', IO, null], displacers: ['MFNode', IO, []], mass: ['SFFloat', IO, 0], centerOfMass: ['SFVec3f', IO, [0, 0, 0]] },
  HAnimSite: { ...GROUP, ..._xf, name: ['SFString', IO, ''] },
  HAnimHumanoid: { ...GROUP, ..._xf, name: ['SFString', IO, ''], version: ['SFString', INIT, ''], skeletalConfiguration: ['SFString', INIT, ''], info: ['MFString', IO, []],
                   skeleton: ['MFNode', IO, []], skin: ['MFNode', IO, []], skinCoord: ['SFNode', IO, null], skinNormal: ['SFNode', IO, null],
                   joints: ['MFNode', IO, []], segments: ['MFNode', IO, []], sites: ['MFNode', IO, []], viewpoints: ['MFNode', IO, []], skeletonConfig: ['SFString', IO, ''] },
  ProximitySensor: { center: ['SFVec3f', IO, [0, 0, 0]], size: ['SFVec3f', IO, [0, 0, 0]], enabled: ['SFBool', IO, true], isActive: ['SFBool', OUT, false],
                     position_changed: ['SFVec3f', OUT, [0, 0, 0]], orientation_changed: ['SFRotation', OUT, [0, 0, 1, 0]], centerOfRotation_changed: ['SFVec3f', OUT, [0, 0, 0]],
                     enterTime: ['SFTime', OUT, 0], exitTime: ['SFTime', OUT, 0] },
  Inline: { url: ['MFString', IO, []], load: ['SFBool', IO, true], bboxCenter: ['SFVec3f', INIT, [0, 0, 0]], bboxSize: ['SFVec3f', INIT, [-1, -1, -1]] },
});
for (const t of ['HAnimJoint', 'HAnimSegment', 'HAnimSite', 'HAnimHumanoid', 'LOD']) DEFS[t].metadata = ['SFNode', IO, null];
// the humanoid's list fields hold USE references; Coordinate and Normal inside it are the shared skin points
Object.assign(CONTAINER, {});

/* TimeSensor pauseTime and resumeTime (19775-1 8.4.6 rule: paused while pauseTime > resumeTime and pauseTime <= now). The page freezes the bird's Sway for the dive to the village and
   resumes it on the way out; the brain reader has no pause. While paused no event leaves the sensor; on resume the clock carries on from where it stopped (start time shifted by the pause). */
const _tickDM = tickTimeSensor;
tickTimeSensor = function (n, now) {
  const f = n.f, st = n.state || (n.state = { active: false, cycle: -1 });
  // a looping sensor whose startTime was never set starts when the world does (X_ITE counts its elapsedTime from there, not from 1970: a shader that adds time * 0.1 to a noise
  // coordinate would otherwise see 1.8e8 and lose every digit it needs)
  if (!st.active && !st.paused && f.loop && f.enabled && f.startTime === 0 && !st.t0) { st.t0 = now; f.startTime = now; }
  if (st.active || st.paused) {
    if (!st.paused && f.pauseTime > f.resumeTime && now >= f.pauseTime) { st.paused = true; st.pAt = f.pauseTime; f.isPaused = true; events.emit(n, 'isPaused', true); }
    else if (st.paused && f.resumeTime >= f.pauseTime && now >= f.resumeTime) { st.shift = (st.shift || 0) + (f.resumeTime - st.pAt); st.paused = false; f.isPaused = false; events.emit(n, 'isPaused', false); }
    if (st.paused) return;
  }
  return _tickDM(n, now - (st.shift || 0));
};
R.tickTimeSensor = tickTimeSensor;

/* Dynasty Loom on Babylon WebGPU: reader additions on top of the Demiurge set (same bundle scope, entries only added).
     Appearance.alphaMode   AUTO | OPAQUE | BLEND, as X_ITE's Appearance has it: the glow layers are BLEND, the sky and the fibre cores OPAQUE
     Viewpoint.navigationInfo  a NavigationInfo USE'd inside a Viewpoint (the Probe's NONE navigation): kept, not acted on, the page owns the camera */
Object.assign(DEFS.Appearance, { alphaMode: ['SFString', IO, 'AUTO'] });
Object.assign(DEFS.Viewpoint, { navigationInfo: ['SFNode', IO, null] });
Object.assign(CONTAINER, { NavigationInfo: 'navigationInfo' });

/* Additive reader nodes for the Library of PolyXandria hall (port #9). Concatenated after brain/reader.js, drift/drift-ext.js and odyssey/odyssey-ext.js in the same bundle scope, so DEFS,
   CONTAINER, FLAT, IO/IN/OUT/INIT, GROUP, INTERPOLATORS and R are visible, and `interpolate` can be wrapped (it is a function declaration of the reader).
   Eight node types are new here; nothing that parses today is changed.

     Collision                  a Group (19775-1 23.4.1); the hall's "no collision" sun shield is one with enabled FALSE
     CoordinateInterpolator     MFVec3f keyValue, MFVec3f value_changed (19775-1 19.4.3), linear
     CoordinateInterpolator2D   the same for MFVec2f (Interpolation level 3)
     MultiTextureCoordinate     a list of TextureCoordinate nodes; a texture names one with its `mapping` (X3D 4.0, 18.4.1), so the lunette patches carry two channels
     PointProperties            pointSizeScaleFactor, min, max and attenuation of a PointSet (19775-1 12.4.3)
     Disk2D, Rectangle2D        the two flat shapes of Geometry2D, turned into an IndexedFaceSet at parse time (as ElevationGrid is in drift-ext)
     Extrusion                  spine, crossSection, scale, orientation, caps, creaseAngle (19775-1 13.3.5), turned into an IndexedFaceSet at parse time

   The two geometry conversions keep the node's own DEF and place; the body sees an IndexedFaceSet and its crease-angle normals. */
(function () {
  /* ------------------------------------------------------------------ tables */
  const FLATF = Float32Array;
  Object.assign(DEFS, {
    Collision: { ...GROUP, enabled: ['SFBool', IO, true], proxy: ['SFNode', INIT, null] },
    CoordinateInterpolator: { key: ['MFFloat', IO, []], keyValue: ['MFVec3f', IO, []], set_fraction: ['SFFloat', IN, 0], value_changed: ['MFVec3f', OUT, []] },
    CoordinateInterpolator2D: { key: ['MFFloat', IO, []], keyValue: ['MFVec2f', IO, []], set_fraction: ['SFFloat', IN, 0], value_changed: ['MFVec2f', OUT, []] },
    MultiTextureCoordinate: { texCoord: ['MFNode', IO, []] },
    PointProperties: { pointSizeScaleFactor: ['SFFloat', IO, 1], pointSizeMinValue: ['SFFloat', IO, 1], pointSizeMaxValue: ['SFFloat', IO, 1], attenuation: ['SFVec3f', IO, [1, 0, 0]] },
    Disk2D: { innerRadius: ['SFFloat', INIT, 0], outerRadius: ['SFFloat', INIT, 1], ...{ solid: ['SFBool', INIT, false] } },
    Rectangle2D: { size: ['SFVec2f', INIT, [2, 2]], solid: ['SFBool', INIT, false] },
    Extrusion: { beginCap: ['SFBool', INIT, true], endCap: ['SFBool', INIT, true], ccw: ['SFBool', INIT, true], convex: ['SFBool', INIT, true], creaseAngle: ['SFFloat', INIT, 0],
                 crossSection: ['MFVec2f', IO, [[1, 1], [1, -1], [-1, -1], [-1, 1], [1, 1]]], orientation: ['MFRotation', IO, [[0, 0, 1, 0]]], scale: ['MFVec2f', IO, [[1, 1]]],
                 spine: ['MFVec3f', IO, [[0, 0, 0], [0, 1, 0]]], solid: ['SFBool', INIT, true] },    // the four set_ inputs of the standard map to these (a route into set_spine reaches spine); X_ITE accepts them as inputs too
  });
  DEFS.Collision.metadata = ['SFNode', IO, null];
  Object.assign(DEFS.TextureCoordinate, { mapping: ['SFString', IO, ''] });
  Object.assign(DEFS.PhysicalMaterial, { baseTextureMapping: ['SFString', IO, ''], emissiveTextureMapping: ['SFString', IO, ''], normalTextureMapping: ['SFString', IO, ''],
    metallicRoughnessTextureMapping: ['SFString', IO, ''], occlusionTextureMapping: ['SFString', IO, ''] });
  Object.assign(DEFS.Appearance, { pointProperties: ['SFNode', IO, null] });
  Object.assign(CONTAINER, { PointProperties: 'pointProperties', Disk2D: 'geometry', Rectangle2D: 'geometry', Extrusion: 'geometry', MultiTextureCoordinate: 'texCoord' });
  // a MultiTextureCoordinate's own children are TextureCoordinates: the container is its `texCoord` MFNode, which the generic parser already fills
  FLAT['CoordinateInterpolator.keyValue'] = FLATF; FLAT['CoordinateInterpolator2D.keyValue'] = FLATF;
  INTERPOLATORS.add('CoordinateInterpolator'); INTERPOLATORS.add('CoordinateInterpolator2D');

  /* ------------------------------------------------------------ interpolators */
  const _interpolate = interpolate;
  interpolate = function (n, frac) {
    if (n.type !== 'CoordinateInterpolator' && n.type !== 'CoordinateInterpolator2D') return _interpolate(n, frac);
    const k = n.f.key, kv = n.f.keyValue, dim = n.type === 'CoordinateInterpolator' ? 3 : 2, K = k.length;
    if (!K || kv.length < K * dim) return null;
    const m = Math.floor(kv.length / (K * dim)), stride = m * dim;      // points per key
    let i = 0, j = 0, s = 0;
    if (frac <= k[0]) i = j = 0;
    else if (frac >= k[K - 1]) i = j = K - 1;
    else { while (i < K - 1 && frac >= k[i + 1]) i++; j = Math.min(i + 1, K - 1); const span = k[j] - k[i]; s = span > 0 ? (frac - k[i]) / span : 0; }
    const out = new Float32Array(stride);                                 // a new array per event: the geometry holds the last one
    const a = i * stride, b = j * stride;
    if (i === j || s === 0) { for (let q = 0; q < stride; q++) out[q] = kv[a + q]; } else for (let q = 0; q < stride; q++) out[q] = kv[a + q] + (kv[b + q] - kv[a + q]) * s;
    return out;
  };

  /* ---------------------------------------------------------------- geometry */
  const mkNode = (w, type, f) => { const n = { type, def: null, f, id: R.allocNodeId(), out: null }; w.nodes.push(n); return n; };
  const ifs = (w, n, P, UV, ci, ti, crease, ccw, solid) => {
    if (!w) return { P, UV, ci, ti, crease, ccw, solid };          // w === null: the geometry data only (the bridge draws the node as it is, with its fields intact)
    n.type = 'IndexedFaceSet';
    n.f = { coord: mkNode(w, 'Coordinate', { point: Float32Array.from(P) }), normal: null, color: null, texCoord: mkNode(w, 'TextureCoordinate', { point: Float32Array.from(UV), mapping: '' }), attrib: [],
            ccw, colorPerVertex: true, normalPerVertex: true, solid, coordIndex: Int32Array.from(ci), normalIndex: new Int32Array(0), colorIndex: [], texCoordIndex: Array.from(ti),
            convex: true, creaseAngle: crease, set_coordIndex: [], visible: true };
  };
  function disk(w, n) {
    const f = n.f, R1 = f.outerRadius, R0 = Math.max(0, Math.min(R1, f.innerRadius)), S = 96, P = [], UV = [], ci = [], ti = [];
    const ring = (r) => { for (let i = 0; i < S; i++) { const a = i / S * Math.PI * 2, x = Math.cos(a) * r, y = Math.sin(a) * r; P.push(x, y, 0); UV.push(0.5 + x / (2 * R1), 0.5 + y / (2 * R1)); } };
    if (R0 <= 0) {
      ring(R1); for (let i = 0; i < S; i++) { ci.push(i); ti.push(i); } ci.push(-1); ti.push(-1);
    } else {
      ring(R1); ring(R0);
      for (let i = 0; i < S; i++) { const j = (i + 1) % S; ci.push(i, S + i, S + j, j, -1); ti.push(i, S + i, S + j, j, -1); }
    }
    return ifs(w, n, P, UV, ci, ti, 0, true, f.solid);
  }
  function rect(w, n) {
    const sx = n.f.size[0] / 2, sy = n.f.size[1] / 2;
    return ifs(w, n, [-sx, -sy, 0, sx, -sy, 0, sx, sy, 0, -sx, sy, 0], [0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 3, -1], [0, 1, 2, 3, -1], 0, true, n.f.solid);
  }

  /* Extrusion (19775-1 13.3.5): the spine-aligned cross-section plane at every spine point, scaled by `scale`, turned by `orientation`, placed on the spine */
  function extrusion(w, n) {
    const f = n.f, sp = f.spine, cs = f.crossSection, N = sp.length, M = cs.length;
    if (N < 2 || M < 2) { return ifs(w, n, [0, 0, 0], [0, 0], [], [], 0, true, f.solid); }
    const v = R.v3, eq = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6 && (a.length < 3 || Math.abs(a[2] - b[2]) < 1e-6);
    const closedSpine = N > 2 && eq(sp[0], sp[N - 1]), closedCS = M > 2 && eq(cs[0], cs[M - 1]);
    const P3 = (i) => sp[closedSpine ? ((i % (N - 1)) + (N - 1)) % (N - 1) : i];
    // spine-aligned frames: Y along the spine tangent, Z the local binormal, X = Y x Z
    const Y = [], Z = [];
    for (let i = 0; i < N; i++) {
      let y;
      if (i === 0) y = closedSpine ? v.sub(sp[1], sp[N - 2]) : v.sub(sp[1], sp[0]);
      else if (i === N - 1) y = closedSpine ? v.sub(sp[1], sp[N - 2]) : v.sub(sp[N - 1], sp[N - 2]);
      else y = v.sub(sp[i + 1], sp[i - 1]);
      Y.push(v.norm(y));
      let z;
      if (i === 0 && closedSpine) z = v.cross(v.sub(sp[1], sp[0]), v.sub(sp[N - 2], sp[0]));
      else if (i === N - 1 && closedSpine) z = Z[0] ? Z[0].slice() : null;
      else if (i > 0 && i < N - 1) z = v.cross(v.sub(sp[i + 1], sp[i]), v.sub(sp[i - 1], sp[i]));
      else z = null;
      Z.push(z && v.len(z) > 1e-9 ? v.norm(z) : null);
    }
    if (!closedSpine) { const first = Z.find((z) => z); if (first) { if (!Z[0]) Z[0] = first.slice(); if (!Z[N - 1]) { for (let i = N - 2; i >= 0; i--) if (Z[i]) { Z[N - 1] = Z[i].slice(); break; } } } }
    if (!Z.some((z) => z)) {   // a straight spine: turn +Y onto the spine direction by the shortest rotation (19775-1 13.3.5)
      const t = Y[0], up = [0, 1, 0], ax = v.cross(up, t), l = v.len(ax), ang = Math.atan2(l, v.dot(up, t));
      const q = l < 1e-9 ? (v.dot(up, t) >= 0 ? [0, 0, 0, 1] : R.quat.fromAxisAngle([1, 0, 0], Math.PI)) : R.quat.fromAxisAngle(v.norm(ax), ang);
      const z0 = R.quat.rotate(q, [0, 0, 1]); for (let i = 0; i < N; i++) Z[i] = z0.slice();
    } else {
      let prev = null;                                                   // a point where three spine points are collinear takes the previous frame
      for (let i = 0; i < N; i++) { if (!Z[i]) Z[i] = prev ? prev.slice() : Z.find((z) => z).slice(); prev = Z[i]; }
      for (let i = 1; i < N; i++) if (v.dot(Z[i], Z[i - 1]) < 0) Z[i] = Z[i].map((x) => -x);   // no flips along the spine
    }
    const pts = new Array(N);
    for (let i = 0; i < N; i++) {
      const X = v.norm(v.cross(Y[i], Z[i])), sc = f.scale[Math.min(i, f.scale.length - 1)] || [1, 1], o = f.orientation[Math.min(i, f.orientation.length - 1)] || [0, 0, 1, 0];
      const q = R.quat.fromAxisAngle([o[0], o[1], o[2]], o[3]);
      pts[i] = cs.map((c) => { const r = R.quat.rotate(q, [c[0] * sc[0], 0, c[1] * sc[1]]); return [sp[i][0] + X[0] * r[0] + Y[i][0] * r[1] + Z[i][0] * r[2], sp[i][1] + X[1] * r[0] + Y[i][1] * r[1] + Z[i][1] * r[2], sp[i][2] + X[2] * r[0] + Y[i][2] * r[1] + Z[i][2] * r[2]]; });
    }
    // coordinate list: one point per (spine, cross-section) pair, with the closing duplicates folded onto the first ones so a crease angle smooths across the seam
    const Nu = closedSpine ? N - 1 : N, Mu = closedCS ? M - 1 : M, P = [], idx = (i, j) => (closedSpine ? i % (N - 1) : i) * Mu + (closedCS ? j % (M - 1) : j);
    for (let i = 0; i < Nu; i++) for (let j = 0; j < Mu; j++) P.push(...pts[i][j]);
    const UV = [], ci = [], ti = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) UV.push(j / (M - 1), i / (N - 1));
    for (let i = 0; i < N - 1; i++) for (let j = 0; j < M - 1; j++) {
      ci.push(idx(i, j), idx(i, j + 1), idx(i + 1, j + 1), idx(i + 1, j), -1);
      ti.push(i * M + j, i * M + j + 1, (i + 1) * M + j + 1, (i + 1) * M + j, -1);
    }
    // caps: the cross-section polygon, planar texture coordinates
    let minx = 1e30, maxx = -1e30, miny = 1e30, maxy = -1e30;
    for (const c of cs) { minx = Math.min(minx, c[0]); maxx = Math.max(maxx, c[0]); miny = Math.min(miny, c[1]); maxy = Math.max(maxy, c[1]); }
    const capUV0 = UV.length / 2;
    for (const c of cs) UV.push((c[0] - minx) / Math.max(1e-9, maxx - minx), (c[1] - miny) / Math.max(1e-9, maxy - miny));
    const cap = (row, rev) => {
      const ring = [], tr = []; for (let j = 0; j < Mu; j++) { ring.push(idx(row, j)); tr.push(capUV0 + j); }
      if (rev) { ring.reverse(); tr.reverse(); }
      ci.push(...ring, -1); ti.push(...tr, -1);
    };
    if (f.beginCap) cap(0, true);
    if (f.endCap) cap(N - 1, false);
    return ifs(w, n, P, UV, ci, ti, f.creaseAngle, f.ccw, f.solid);
  }
  const parse0 = R.parseX3D;
  R.parseX3D = function (text) {
    const w = parse0(text);
    // a node the bridge kit owns (spec.geometry) stays a Disk2D, Rectangle2D or Extrusion: its fields stay readable and a field change redraws it
    const kept = (n) => R.bridge && R.bridge.specs.has(n.type) && R.bridge.specs.get(n.type).geometry;
    for (const n of w.nodes) { if (kept(n)) continue; if (n.type === 'Disk2D') disk(w, n); else if (n.type === 'Rectangle2D') rect(w, n); else if (n.type === 'Extrusion') extrusion(w, n); }
    return w;
  };
  R.hallGeom = { disk: (n) => disk(null, n), rect: (n) => rect(null, n), extrusion: (n) => extrusion(null, n) };
  /* A disabled TimeSensor forgets its pause (19775-1 8.4.2: disabling stops it and resets its state); the demiurge pause kept st.paused and st.shift across a disable, so a
   seek (disable, set the times, enable) of a paused film stayed frozen at the old time. The page seeks that way in both engines. */
const _tickHL = tickTimeSensor;
tickTimeSensor = function (n, now) {
  const st = n.state;
  if (!n.f.enabled && st && (st.paused || st.shift || st.active)) {              // stop it here: the pause rule would otherwise re-pause an active sensor before the disable is seen
    st.paused = false; st.shift = 0; n.f.isPaused = false;
    if (st.active) { st.active = false; n.f.isActive = false; events.emit(n, 'isActive', false); }
    return;
  }
  return _tickHL(n, now);
};
R.tickTimeSensor = tickTimeSensor;

R.hallInfo = { types: ['Collision', 'CoordinateInterpolator', 'CoordinateInterpolator2D', 'Disk2D', 'Extrusion', 'MultiTextureCoordinate', 'PointProperties', 'Rectangle2D'] };
})();

/* Bridge kit: one registry for the nodes the bridge adds, so each node is a single file (bridge/src/nodes/<Node>.js) and nothing in the older reader files changes.
   Concatenated after brain/reader.js and its extensions inside the same bundle scope (DEFS, PARSE, FLAT, CONTAINER, IO, IN, OUT, INIT, events, receive, parseX3D, R are visible).
   A node file calls BR.node(name, spec); spec may carry:
     defs        the field table, same shape as DEFS (generated from X3DUOM 4.0 by bridge/tools/driver.py scaffold)
     container   the default containerField
     extend      { ExistingNode: { newField: [...] } } fields added to nodes other ports defined
     flat        { 'Node.field': Float32Array|Int32Array } big arrays kept as typed arrays
     init(n, world)           once per parsed world, after the ROUTEs are wired
     dispose(n, world)        optional cleanup when the owner explicitly disposes an unused world
     receive(n, field, v)     an event arrives; return true when it is handled here (the stock handler is skipped)
     tick(n, now)             once per timestamp, before the event queue drains (sensors that poll, followers that move)
     build(body, n, parent, chain)   Babylon side: make what the node draws; return the record body.rec keeps
     geometry(g, body)        Babylon side: vertex data for a geometry node, same shape Body.geometryData returns
     changed(body, n, field)  Babylon side: a field changed after build
     fieldSet(n, field)       the page set a field through the SAI (with or without a body); the field already holds the new value
     preparse(text)           the scene text before it is parsed (language features that are rewritten into plain nodes, ProtoInstance)
     postparse(world)         the parsed world, before init (ProtoInstance connects its fields)
   The kit never touches a node type it does not own, so every earlier port parses and runs as before. */
const BR = (R.bridge = { specs: new Map(), tickers: new Set(), worlds: [], version: 1 });

// field types the older readers never needed (X3DUOM names them): plain number lists, the parsers the generated tables name
const _nums = (s) => numList(s);
for (const t of ['SFVec2d', 'SFVec3d', 'SFVec4d', 'SFMatrix3f', 'SFMatrix3d', 'SFMatrix4f', 'SFMatrix4d']) {
  const k = { SFVec2d: 2, SFVec3d: 3, SFVec4d: 4, SFMatrix3f: 9, SFMatrix3d: 9, SFMatrix4f: 16, SFMatrix4d: 16 }[t];
  if (!PARSE[t]) PARSE[t] = fixed(k, new Array(k).fill(0));
}
if (!PARSE.MFVec2d) PARSE.MFVec2d = (s) => chunk(_nums(s), 2);
if (!PARSE.MFVec3d) PARSE.MFVec3d = (s) => chunk(_nums(s), 3);
if (!PARSE.MFVec4d) PARSE.MFVec4d = (s) => chunk(_nums(s), 4);
if (!PARSE.MFVec4f) PARSE.MFVec4f = (s) => chunk(_nums(s), 4);
if (!PARSE.MFDouble) PARSE.MFDouble = _nums;
if (!PARSE.MFBool) PARSE.MFBool = (s) => String(s).replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean).map((t) => /^true$/i.test(t));
if (!PARSE.MFMatrix3f) PARSE.MFMatrix3f = (s) => chunk(_nums(s), 9);
if (!PARSE.MFMatrix4f) PARSE.MFMatrix4f = (s) => chunk(_nums(s), 16);
if (!PARSE.SFImage) PARSE.SFImage = (s) => _nums(String(s).replace(/0x[0-9a-f]+/gi, (h) => parseInt(h, 16)));

BR.node = function (name, spec) {
  if (BR.specs.has(name)) throw new Error('bridge: ' + name + ' is registered twice');
  BR.specs.set(name, spec);
  if (spec.defs) {
    if (DEFS[name]) throw new Error('bridge: ' + name + ' is already in the reader; extend it instead');
    DEFS[name] = spec.defs; if (!spec.defs.metadata) DEFS[name].metadata = ['SFNode', IO, null];
    // Material-like and texture-like children join a parent through the node's containerField
    CONTAINER[name] = spec.container || 'children';
  }
  for (const [t, extra] of Object.entries(spec.extend || {})) Object.assign(DEFS[t], extra);
  Object.assign(FLAT, spec.flat || {});
  return spec;
};
BR.fieldOr = (n, f, d) => (n.f[f] === undefined ? d : n.f[f]);
BR.emit = (n, field, value) => { if (!n._disposed) { n.f[field] = value; events.emit(n, field, value); } };   // an output event raised by a bridge node

// Detached execution contexts may be imported later, so replacing a world does
// not destroy them. Their owner must explicitly release an unused context.
// This releases runtime ownership; media nodes still need their own dispose hook.
BR.referencesWorld = function (world, activeWorld) {
  if (!activeWorld) return false;
  if (world === activeWorld) return true;
  const owned = new Set(world.nodes), seen = new Set();
  const visit = (n) => {
    if (!n || seen.has(n)) return false;
    if (owned.has(n)) return true;
    seen.add(n);
    for (const [name, [type]] of Object.entries(fdefsOf(n))) {
      if (type === 'SFNode' && visit(n.f[name])) return true;
      if (type === 'MFNode' && (n.f[name] || []).some(visit)) return true;
    }
    return false;
  };
  return (activeWorld.children || []).some(visit);
};
BR.disposeWorld = function (world) {
  if (!world || world.disposed) return false;
  if (BR.referencesWorld(world, BR.body && BR.body.world)) throw new Error('Cannot dispose a world used by the active scene; detach its nodes or replace the scene first.');
  world.disposed = true;
  const nodes = new Set(world.nodes), errors = [];
  const i = BR.worlds.indexOf(world); if (i >= 0) BR.worlds.splice(i, 1);
  for (const n of nodes) { n._disposed = true; BR.tickers.delete(n); }
  const deadRoute = (r) => nodes.has(r.from) || nodes.has(r.to);
  // A route belongs to its source's output list as well as its scene. Retained
  // contexts must release incoming references to nodes in the disposed context.
  for (const liveWorld of BR.worlds) {
    liveWorld.routes = liveWorld.routes.filter((r) => !deadRoute(r));
    for (const n of liveWorld.nodes) if (n.out) for (const field of Object.keys(n.out)) {
      n.out[field] = n.out[field].filter((r) => !deadRoute(r));
      if (!n.out[field].length) delete n.out[field];
    }
  }
  for (const r of events.firedRoutes) if (deadRoute(r)) events.firedRoutes.delete(r);
  world.routes.length = 0;
  const keep = [];
  for (let j = 0; j < events.queue.length; j += 2) { const r = events.queue[j]; if (!nodes.has(r.from) && !nodes.has(r.to)) keep.push(r, events.queue[j + 1]); }
  events.queue.length = 0; for (const item of keep) events.queue.push(item);
  if (BR.body) BR.body.timeSensors = (BR.body.timeSensors || []).filter((n) => !nodes.has(n));
  for (const n of nodes) {
    const s = BR.specs.get(n.type);
    try { if (s && s.dispose) s.dispose(n, world); } catch (e) { errors.push(e); }
    if (n.cbs) for (const c of Object.values(n.cbs)) c.clear();
    n.out = null;
  }
  if (errors.length) throw new AggregateError(errors, 'Bridge world cleanup failed.');
  return true;
};

// every parsed world registers its bridge nodes: init once, then tick each timestamp
const _parse = R.parseX3D;   // preserve extension wrappers (hall converts Disk2D, Rectangle2D and Extrusion here)
parseX3D = function (text) {
  for (const s of BR.specs.values()) if (s.preparse) text = s.preparse(text);      // a node that is a language feature rewrites the text first (ProtoInstance expands PROTOs)
  const w = _parse(text);
  for (const s of BR.specs.values()) if (s.postparse) s.postparse(w);
  BR.worlds.push(w);
  for (const n of w.nodes) { const s = BR.specs.get(n.type); if (!s) continue; if (s.tick) BR.tickers.add(n); }
  for (const n of w.nodes) { const s = BR.specs.get(n.type); if (s && s.init) s.init(n, w); }
  return w;
};
R.parseX3D = parseX3D;

/* a spec's fieldSet(n, field) hears a field the page set through the SAI (the page-side change hook is installed after the kit, so the accessor wraps whatever is assigned later; it runs with or without a body) */
{
  let hook = R.hooks.changed;
  Object.defineProperty(R.hooks, 'changed', { configurable: true, get: () => hook, set: (fn) => { hook = (node, field) => { const s = BR.specs.get(node.type); if (s && s.fieldSet && !node._disposed) s.fieldSet(node, field); if (fn) fn(node, field); }; } });
}

const _recv = receive;
receive = function (node, field, value) {
  if (node._disposed) return;
  if (node.protoIn && node.protoIn[field]) {            // an input of a PROTO instance goes to the nodes it is connected to (and on to the instance's own node when that field is one of its own)
    for (const t of node.protoIn[field]) receive(t.node, t.field, value);
    if (!(node.protoSelf && node.protoSelf[field])) { node.f[field] = value; return; }
  }
  const s = BR.specs.get(node.type);
  if (s && s.receive && s.receive(node, field, value) === true) return;
  return _recv(node, field, value);
};
R.receive = receive;

/* an output of a node that a PROTO instance exposes also reaches the instance's own field: its value is kept there and the page's listeners on the instance hear it */
const _emit = events.emit;
events.emit = function (node, field, value) {
  if (node._disposed) return;
  const r = _emit.call(this, node, field, value);
  if (node.protoOut && node.protoOut[field]) for (const t of node.protoOut[field]) {
    if (t.inst === node && t.name === field) continue;
    t.inst.f[t.name] = value; if (R.hooks && R.hooks.cb) R.hooks.cb(t.inst, t.name, value);
  }
  return r;
};

const _drain = events.drain;
events.drain = function () {
  if (BR.tickers.size) for (const n of BR.tickers) {
    if (n._tickTs === this.ts) continue;     // SAI sets call drain several times in one timestamp; a tick runs once per timestamp
    n._tickTs = this.ts; BR.specs.get(n.type).tick(n, this.ts);
  }
  return _drain.call(this);
};

/* key/keyValue lookup shared by the interpolators before the first key and after the last the end values hold; a zero-width span steps */
BR.lerpKeys = (k, kv, frac, mix) => {
  const N = Math.min(k.length, kv.length);
  if (!N) return null;
  if (frac <= k[0]) return clone(kv[0]);
  if (frac >= k[N - 1]) return clone(kv[N - 1]);
  let i = 0; while (i < N - 1 && frac >= k[i + 1]) i++;
  const j = Math.min(i + 1, N - 1), span = k[j] - k[i];
  return mix(kv[i], kv[j], span > 0 ? (frac - k[i]) / span : 0);
};

/* ---- shared interpolation math ---------------------------------------------------------------------------------------------------------
   keySearch: X3DInterpolatorNode's rule for set_fraction: [index0, index1, weight]; the end values hold outside the key range, a single key holds always. */
BR.keySearch = (key, f) => {
  const N = key.length;
  if (!N) return null;
  if (N === 1) return [0, 0, 0];
  if (f <= key[0]) return [0, 1, 0];
  if (f >= key[N - 1]) return [N - 2, N - 1, 1];
  let i = 0; while (i < N - 2 && f >= key[i + 1]) i++;
  const span = key[i + 1] - key[i];
  return [i, i + 1, span > 0 ? (f - key[i]) / span : 0];
};
{
  const vsub = (a, b) => a.map((x, i) => x - b[i]), vscale = (a, s) => a.map((x) => x * s), vlen = (a) => Math.hypot(...a);
  /* Catmull-Rom tangents for a Hermite spline over n-vectors (SplinePositionInterpolator, ...2D, SplineScalarInterpolator as 1-vectors):
     T[i] = (P[i+1] - P[i-1]) / 2 unless keyVelocity is given; closed wraps the ends; the key spacing scales the two sides (F-); normalizeVelocity rescales given velocities by the path length. */
  BR.splineGen = (closed, key, kv, kvel, normalize) => {
    const n = key.length, T0 = [], T1 = [];
    if (n < 2) { const z = (kv[0] || [0]).map(() => 0); return { T0: [z], T1: [z] }; }
    const Z = () => kv[0].map(() => 0); let T = [];
    if (!kvel.length) {
      T.push(closed ? vscale(vsub(kv[1], kv[kv.length - 2]), 0.5) : Z());
      for (let i = 1; i < kv.length - 1; i++) T.push(vscale(vsub(kv[i + 1], kv[i - 1]), 0.5));
      T.push(T[0].slice());
    } else {
      T = kvel.map((v) => v.slice());
      if (normalize) {
        let D = 0; for (let i = 0; i < kv.length - 1; i++) D += vlen(vsub(kv[i], kv[i + 1]));
        for (let i = 0; i < T.length - 1; i++) { const m = vlen(T[i]); if (m) T[i] = vscale(T[i], D / m); }
      }
    }
    const Fm = [], Fp = [];
    if (closed) { const a = n - 1, b = n - 2, d = key[1] - key[0] + key[a] - key[b]; Fm.push(2 * (key[1] - key[0]) / d); Fp.push(2 * (key[a] - key[b]) / d); }
    else { Fm.push(1); Fp.push(1); }
    for (let i = 1; i < n - 1; i++) { const d = key[i + 1] - key[i - 1]; Fm.push(2 * (key[i + 1] - key[i]) / d); Fp.push(2 * (key[i] - key[i - 1]) / d); }
    Fm.push(Fm[0]); Fp.push(Fp[0]);
    for (let i = 0; i < T.length; i++) { T0.push(vscale(T[i], Fp[i] ?? 1)); T1.push(vscale(T[i], Fm[i] ?? 1)); }
    return { T0, T1 };
  };
  BR.splineAt = (sp, i0, i1, t, kv) => {      // cubic Hermite basis on P[i0], P[i1], T0[i0], T1[i1]
    const t2 = t * t, t3 = t2 * t, h00 = 2 * t3 - 3 * t2 + 1, h01 = -2 * t3 + 3 * t2, h10 = t3 - 2 * t2 + t, h11 = t3 - t2;
    return kv[i0].map((_, c) => h00 * kv[i0][c] + h01 * kv[i1][c] + h10 * sp.T0[i0][c] + h11 * sp.T1[i1][c]);
  };
  /* the node-level driver for the three spline nodes: pads keyValue/keyVelocity to the key count, caches the tangents until a field changes, returns the interpolated vector */
  BR.splineNode = (n, frac, wrap, unwrap) => {
    const f = n.f, key = f.key; if (!key.length) return null;
    let kv = Array.from(f.keyValue, wrap); if (!kv.length) return null;
    const dflt = kv[kv.length - 1].map(() => 0);
    while (kv.length < key.length) kv.push(kv[kv.length - 1].slice());
    let kvel = Array.from(f.keyVelocity, wrap); if (kvel.length) while (kvel.length < key.length) kvel.push(dflt.slice());
    const stamp = [f.keyValue, f.keyVelocity, f.key, f.closed, f.normalizeVelocity];
    if (!n._sp || n._spStamp.some((x, i) => x !== stamp[i])) { n._sp = BR.splineGen(f.closed, key, kv, kvel, f.normalizeVelocity); n._spStamp = stamp; n._spKv = kv; }
    const ks = BR.keySearch(key, frac); if (!ks) return null;
    return unwrap(BR.splineAt(n._sp, ks[0], ks[1], ks[2], n._spKv));
  };
  BR.wrap1 = (x) => [x]; BR.unwrap1 = (a) => a[0]; BR.wrapN = (v) => Array.from(v); BR.unwrapN = (a) => a;

  /* quaternions [x, y, z, w]: log / exp / spline for SQUAD, and a slerp that goes the short way round (the reader's quat.slerp falls back to a normalised lerp very near parallel) */
  const qmul = quat.mul, qdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], qneg = (a) => a.map((x) => -x), qinv = (a) => [-a[0], -a[1], -a[2], a[3]];
  const qlog = (q) => { const v = Math.hypot(q[0], q[1], q[2]), m = Math.hypot(v, q[3]); if (v < 1e-12) return [0, 0, 0, Math.log(m)]; const k = Math.acos(clamp(q[3] / m, -1, 1)) / v; return [q[0] * k, q[1] * k, q[2] * k, Math.log(m)]; };
  const qexp = (q) => { const v = Math.hypot(q[0], q[1], q[2]), e = Math.exp(q[3]); if (v < 1e-12) return [0, 0, 0, e]; const k = e * Math.sin(v) / v; return [q[0] * k, q[1] * k, q[2] * k, e * Math.cos(v)]; };
  const qslerp = (a, b, t, short = true) => {
    let c = qdot(a, b); if (short && c < 0) { c = -c; b = qneg(b); }
    if (c >= 1) return a.slice();
    const w = Math.acos(c), s = Math.sin(w); if (s < 1e-12) return a.map((x, i) => x + (b[i] - x) * t);
    const s0 = Math.sin((1 - t) * w) / s, s1 = Math.sin(t * w) / s; return a.map((x, i) => x * s0 + b[i] * s1);
  };
  const qnorm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
  const qspline = (q0, q1, q2) => {            // the control quaternion s_i of SQUAD: q1 * exp(-(log(q1^-1 q0) + log(q1^-1 q2)) / 4), neighbours put in q1's hemisphere
    if (qdot(q0, q1) < 0) q0 = qneg(q0); if (qdot(q2, q1) < 0) q2 = qneg(q2);
    const i = qinv(q1), a = qlog(qmul(i, q0)), b = qlog(qmul(i, q2));
    return qnorm(qmul(q1, qexp(a.map((x, k) => -(x + b[k]) / 4))));
  };
  BR.squadGen = (closed, key, kv) => {
    const n = key.length, s = [];
    if (n > 1) {
      s.push(closed ? qspline(kv[n - 2], kv[0], kv[1]) : kv[0].slice());
      for (let i = 1; i < n - 1; i++) s.push(qspline(kv[i - 1], kv[i], kv[i + 1]));
      s.push(closed ? qspline(kv[n - 2], kv[n - 1], kv[1]) : kv[n - 1].slice());
    } else if (n) s.push(kv[0].slice());
    return s;
  };
  BR.squadAt = (s, i0, i1, t, kv) => qslerp(qslerp(kv[i0], kv[i1], t), qslerp(s[i0], s[i1], t), 2 * t * (1 - t));
  BR.q = { fromRot: (r) => quat.fromAxisAngle(r, r[3]), toRot: (q) => quat.toAxisAngle(q), slerp: qslerp, mul: qmul, inv: qinv };
}

/* ---- followers (Followers component) ------------------------------------------------------------------------------------------------------
   T converts a node value to an array and back: scalars become [x], vectors stay arrays. Chaser: the 60-stage buffer with a cosine step response over `duration`;
   Damper: `order` cascaded exponential filters with time constant `tau`. Both are driven by the timestamp (tick), not by a frame count, so a slow frame does not slow them. */
BR.T1 = { toA: (v) => [v], fromA: (a) => a[0] };
BR.TN = { toA: (v) => Array.from(v), fromA: (a) => a.slice() };
// lists of vectors (CoordinateChaser, TexCoordChaser2D, ...): followed as one flat array; a list that changes length restarts the buffers at the new length (gap: the new tail starts at 0)
BR.TL = (k) => ({ toA: (v) => Array.from(v).flat(), fromA: (a) => { const o = []; for (let i = 0; i + k <= a.length; i += k) o.push(a.slice(i, i + k)); return o; } });
// rotations as quaternions: slerp the short way, distance = the angle between them, a chaser step turns the output by the stage's delta (OrientationChaser / OrientationDamper)
BR.TR = { toA: (r) => BR.q.fromRot(r), fromA: (q) => BR.q.toRot(q), lerp: (a, b, w) => BR.q.slerp(a, b, w), dist: (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))),
  step: (o, v1, v2, t) => BR.q.slerp(o, BR.q.mul(o, BR.q.mul(BR.q.inv(v2), v1)), t) };
// colours follow in HSV (ColorChaser / ColorDamper), output converted back to RGB
{
  // HSV lerp the short way round the hue circle (the way ColorInterpolator does), and a distance that does the same, so a path across the hue seam still ends
  const hl = (A, B, w) => { A = A.slice(); B = B.slice(); if (A[1] === 0) A[0] = B[0]; if (B[1] === 0) B[0] = A[0]; let dh = B[0] - A[0]; if (dh > 0.5) dh -= 1; if (dh < -0.5) dh += 1; let h = A[0] + dh * w; h -= Math.floor(h); return [h, A[1] + (B[1] - A[1]) * w, A[2] + (B[2] - A[2]) * w]; };
  BR.TC = { toA: (c) => rgb2hsv(c), fromA: (h) => hsv2rgb(h), lerp: hl,
    dist: (a, b) => { let dh = Math.abs(a[0] - b[0]); dh = Math.min(dh, 1 - dh); return Math.hypot(dh, a[1] - b[1], a[2] - b[2]); },
    step: (o, v1, v2, t) => hl(o, o.map((x, c) => x + v1[c] - v2[c]), t) };
}
{
  const lerp = (a, b, w) => a.map((x, i) => x + (b[i] - x) * w), dist = (a, b) => Math.hypot(...a.map((x, i) => x - b[i])), cp = (a) => a.slice();
  const setActive = (n, on) => { const st = n._fl; if (st.active === on) return; st.active = on; n.f.isActive = on; events.emit(n, 'isActive', on); };
  const fit = (st, len) => { const pad = (a) => { a = a.slice(0, len); while (a.length < len) a.push(0); return a; }; if (st.buf[0].length === len && st.buf.every((b) => b.length === len)) return; st.buf = st.buf.map(pad); if (st.prev) st.prev = pad(st.prev); if (st.dest) st.dest = pad(st.dest); };
  const out = (T, n, a) => { n.f.value_changed = T.fromA(a); events.emit(n, 'value_changed', n.f.value_changed); };
  BR.chaserSpec = (T) => { const L = T.lerp || lerp, D = T.dist || dist, STEP = T.step || ((o, v1, v2, t) => o.map((x, c) => x + (v1[c] - v2[c]) * t)); return {
    init(n) {
      const f = n.f, iv = T.toA(f.initialValue), id = T.toA(f.initialDestination);
      const st = (n._fl = { buf: [cp(id)], prev: cp(iv), dest: cp(id), endTime: null, active: false });
      for (let i = 1; i < 60; i++) st.buf.push(cp(iv));
      if (D(id, iv) < 1e-8) f.value_changed = T.fromA(id); else { st.active = true; f.isActive = true; }
    },
    receive(n, field, v) {
      const st = n._fl; if (!st) return false;
      if (field === 'set_value') { if (!st.active) st.endTime = events.ts; const a = T.toA(v); st.buf = st.buf.map(() => cp(a)); st.prev = cp(a); out(T, n, a); setActive(n, true); return true; }
      if (field === 'set_destination') { st.dest = T.toA(v); fit(st, st.dest.length); if (!st.active) st.endTime = events.ts; setActive(n, true); return true; }
      return false;
    },
    tick(n, now) {
      const st = n._fl; if (!st || !st.active) return;
      if (st.endTime === null) st.endTime = now;
      const NB = 60, dur = Math.max(n.f.duration, 1e-9), stepTime = dur / NB;
      const resp = (t) => (t <= 0 ? 0 : t >= dur ? 1 : 0.5 - 0.5 * Math.cos((t / dur) * Math.PI));
      let fr = (now - st.endTime) / stepTime;
      if (fr >= 1) {
        const s = Math.floor(fr); fr -= s;
        if (s < NB) {
          st.prev = cp(st.buf[NB - s]);
          for (let i = NB - 1; i >= s; --i) st.buf[i] = cp(st.buf[i - s]);
          for (let i = 0; i < s; ++i) st.buf[i] = L(st.dest, st.buf[s], i / s);
        } else { st.prev = cp(s === NB ? st.buf[0] : st.dest); for (let i = 0; i < NB; ++i) st.buf[i] = cp(st.dest); }
        st.endTime += s * stepTime;
      }
      let o = L(st.prev, st.buf[NB - 1], resp((NB - 1 + fr) * stepTime));
      for (let i = NB - 2; i >= 0; --i) o = STEP(o, st.buf[i], st.buf[i + 1], resp((i + fr) * stepTime));
      out(T, n, o);
      if (D(o, st.dest) < 1e-8) setActive(n, false);
    },
  }; };
  BR.damperSpec = (T) => { const L = T.lerp || lerp, D = T.dist || dist; return {
    init(n) {
      const f = n.f, iv = T.toA(f.initialValue), id = T.toA(f.initialDestination), order = clamp(f.order, 0, 5);
      const st = (n._fl = { buf: [cp(id)], active: false, last: null });
      for (let i = 1; i <= order; i++) st.buf.push(cp(iv));
      if (D(id, iv) < (f.tolerance < 0 ? 1e-4 : f.tolerance)) f.value_changed = T.fromA(id); else { st.active = true; f.isActive = true; }
    },
    receive(n, field, v) {
      const st = n._fl; if (!st) return false;
      if (field === 'set_value') { const a = T.toA(v); for (let i = 1; i < st.buf.length; i++) st.buf[i] = cp(a); if (!st.active) st.last = events.ts; out(T, n, a); setActive(n, true); return true; }
      if (field === 'set_destination') {
        const a = T.toA(v); fit(st, a.length); st.buf[0] = a; if (!st.active) st.last = events.ts;
        if (!n.f.tau) { for (let i = 1; i < st.buf.length; i++) st.buf[i] = cp(a); out(T, n, a); return true; }   // tau 0: the value goes straight through, in the same timestamp
        setActive(n, true); return true;
      }
      return false;
    },
    tick(n, now) {
      const st = n._fl; if (!st || !st.active) return;
      const f = n.f, want = clamp(f.order, 0, 5) + 1, tol = f.tolerance < 0 ? 1e-4 : f.tolerance;
      while (st.buf.length < want) st.buf.push(cp(st.buf[st.buf.length - 1])); st.buf.length = want;
      let order = want - 1;
      if (f.tau) {
        const dt = st.last == null ? 1 / 60 : Math.max(0, now - st.last); st.last = now; const alpha = Math.exp(-dt / f.tau);
        for (let i = 0; i < order; i++) st.buf[i + 1] = L(st.buf[i], st.buf[i + 1], alpha);
        out(T, n, st.buf[order]);
        if (D(st.buf[order], st.buf[0]) >= tol) return;
      } else { out(T, n, st.buf[0]); order = 0; }
      for (let i = 1; i < st.buf.length; i++) st.buf[i] = cp(st.buf[order]);
      setActive(n, false);
    },
  }; };
}

/* every node can carry a metadata child (19775-1 7.2.2 X3DNode.metadata): add the field to the older tables that lack it */
for (const t of Object.keys(DEFS)) if (!DEFS[t].metadata) DEFS[t].metadata = ['SFNode', IO, null];

/* ---- pointer drag sensors (PointingDeviceSensor) -----------------------------------------------------------------------------------------------
   The Babylon body (body-br.js) turns a pointer press on a Shape into dragStart/dragMove/dragEnd calls on the sensors that are children of the Shape's nearest group. The ray
   arrives in that group's local frame as it was at the press (the group may move while it is dragged, the frame does not). The sensor does the geometry and raises its outputs
   through BR.fire. Tests call the same three methods through BR.drag with synthetic rays. */
BR.fire = (n, f, v) => { if (!n._disposed) return R.hooks && R.hooks.fire ? R.hooks.fire(n, f, v) : (n.f[f] = v, events.emit(n, f, v)); };
/* fetch and parse an X3D file for node n (relative urls resolve against the node's own base, data: urls work), gzip detected by its magic; resolves with the parsed world (its roots are world.children).
   The roots are built by the caller (body.build under a group of its own). Used by GeoLOD; rejects on a failed request. */
BR.loadWorld = async (n, url) => {
  const abs = new URL(url, n.base || location.href).href, res = await fetch(abs); if (!res.ok) throw new Error(res.status + ' for ' + abs);
  const u = new Uint8Array(await res.arrayBuffer());
  const text = u[0] === 0x1f && u[1] === 0x8b ? await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(u);
  return (await X3DSAI.B.createX3DFromString(text, abs))._world;
};
BR.drag = {
  start(n, c) { const s = BR.specs.get(n.type); if (n.f.enabled === false) return; n._dragging = true; s.dragStart(n, c); },
  move(n, c) { if (n._dragging) BR.specs.get(n.type).dragMove(n, c); },
  end(n) { if (n._dragging) { n._dragging = false; BR.specs.get(n.type).dragEnd(n); } },
};
{
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], len = (a) => Math.hypot(a[0], a[1], a[2]);
  BR.geo = {
    dot, sub, len,
    at: (o, d, t) => [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]],
    /* ray against a sphere about the origin: the nearest hit in front, else the point of the sphere nearest to the ray */
    raySphere(o, d, r) {
      const a = dot(d, d), b = 2 * dot(o, d), c = dot(o, o) - r * r, disc = b * b - 4 * a * c;
      if (disc >= 0 && a > 1e-12) { const q = Math.sqrt(disc); let t = (-b - q) / (2 * a); if (t < 0) t = (-b + q) / (2 * a); if (t >= 0) return BR.geo.at(o, d, t); }
      const t = a > 1e-12 ? -b / (2 * a) : 0, p = BR.geo.at(o, d, t), l = len(p) || 1; return p.map((x) => (x / l) * r);
    },
    /* ray against the cylinder x^2 + z^2 = r^2 (axis Y): nearest hit in front, else the nearest point to the ray pushed out to the radius */
    rayCylinder(o, d, r) {
      const a = d[0] * d[0] + d[2] * d[2], b = 2 * (o[0] * d[0] + o[2] * d[2]), c = o[0] * o[0] + o[2] * o[2] - r * r, disc = b * b - 4 * a * c;
      if (a > 1e-12) {
        if (disc >= 0) { const q = Math.sqrt(disc); let t = (-b - q) / (2 * a); if (t < 0) t = (-b + q) / (2 * a); if (t >= 0) return BR.geo.at(o, d, t); }
        const p = BR.geo.at(o, d, -b / (2 * a)), l = Math.hypot(p[0], p[2]) || 1; return [(p[0] / l) * r, p[1], (p[2] / l) * r];
      }
      return null;
    },
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; },
    /* ray (o, d) against the plane through p with normal n: the point, or null when they are parallel */
    rayPlane(o, d, p, n) { const den = dot(n, d); if (Math.abs(den) < 1e-12) return null; return BR.geo.at(o, d, dot(n, sub(p, o)) / den); },
    /* the point of the line (p, u) nearest to the line (o, d); null when they are parallel */
    nearOnLine(p, u, o, d) {
      const w = sub(p, o), a = dot(u, u), b = dot(u, d), c = dot(d, d), e = dot(u, w), f = dot(d, w), den = a * c - b * b;
      if (Math.abs(den) < 1e-12 * Math.max(1, a * c)) return null;
      return BR.geo.at(p, u, (b * f - c * e) / den);
    },
  };
}

/* the point of a line (p, u in the sensor's frame) that the pointer picks: the point of the line nearest the pointer on the screen (the line is projected, the pointer is dropped on it, the
   ray through that screen point is taken back to the line). Where X_ITE does the same; a line that points at the viewer still has an answer. c carries pointer, ray(x, y) and scr(point). */
BR.lineTrack = (c, line) => {
  const a = c.scr(line.p), b = c.scr(BR.geo.add(line.p, BR.geo.scale(line.u, 1e8))), ab = [b[0] - a[0], b[1] - a[1]], l2 = ab[0] * ab[0] + ab[1] * ab[1];
  const t = l2 > 1e-12 ? ((c.pointer[0] - a[0]) * ab[0] + (c.pointer[1] - a[1]) * ab[1]) / l2 : 0, rl = c.ray(a[0] + ab[0] * t, a[1] + ab[1] * t);
  return BR.geo.nearOnLine(line.p, line.u, rl.o, rl.d);
};

/* CylinderSensor's tracking point (see the node): d holds the cylinder (y axis, radius r, the billboarded x and z normals), c the pointer ray */
BR.cylTrack = (d, c) => {
  const G = BR.geo, ray = { o: c.o, d: G.norm(c.d) };
  if (d.disk) return G.rayPlane(ray.o, ray.d, d.hp, d.y);
  const z = G.rayPlane(ray.o, ray.d, d.hp, d.back); if (!z) return null;
  const axisPoint = G.scale(d.y, G.dot(z, d.y)), dist = G.dot(d.sx, z) / d.r, section = Math.floor((dist + 1) / 2);
  const sinp = BR.interval(dist, -1, 1), phi = section === 0 ? Math.asin(sinp) : sinp * Math.PI / 2, ang = phi + section * Math.PI;
  const k = G.scale(d.sz, d.r), s = Math.sin(ang), co = Math.cos(ang), cr = G.cross(d.y, k), dt = G.dot(d.y, k);    // Rodrigues about the axis
  const rot = [k[0] * co + cr[0] * s + d.y[0] * dt * (1 - co), k[1] * co + cr[1] * s + d.y[1] * dt * (1 - co), k[2] * co + cr[2] * s + d.y[2] * dt * (1 - co)];
  return G.add(rot, axisPoint);
};


/* ---- picking (Picking component): the engine the five pick nodes share --------------------------------------------------------------------------------
   X_ITE 16.6.0 (Components/Picking, read for the rules): a pick sensor looks at every Shape that lies under a PickableGroup (pickable true, objectType not NONE) and under a node named in its pickTarget;
   objectType and matchCriterion filter the PickableGroups a sensor may look through. The sensor's picking geometry lives in the frame of the sensor's parent. BOUNDS intersects the oriented boxes of the
   picking geometry and of the target geometry; GEOMETRY tests the geometry itself (LinePickSensor: line segments against the triangles; PointPickSensor: points inside the convex hull of the target;
   PrimitivePickSensor and VolumePickSensor: convex hull against convex hull, GJK). sortOrder: CLOSEST and ANY report one geometry, ALL and ALL_SORTED all of them (distance between the box centres). */
BR.pick = (() => {
  const G = () => BR.geo, V = (p) => new BABYLON.Vector3(p[0], p[1], p[2]), arr = (v) => [v.x, v.y, v.z];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], neg = (a) => [-a[0], -a[1], -a[2]];
  const xf = (p, M) => arr(BABYLON.Vector3.TransformCoordinates(V(p), M)), xd = (p, M) => arr(BABYLON.Vector3.TransformNormal(V(p), M));
  const CHILD_LISTS = ['children'];

  /* ---- shapes of the picking geometry, in the sensor's frame: bounds, and what each test needs ---- */
  const circle = (r, y, n = 24) => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), y, r * Math.sin((2 * Math.PI * i) / n)]);
  const ico = (() => { const t = (1 + Math.sqrt(5)) / 2, v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((p) => { const l = Math.hypot(...p); return p.map((x) => x / l); });
    const f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const mid = (a, b) => { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], l = Math.hypot(...m); return m.map((x) => x / l); };
    let pts = v.slice(); for (const [a, b, c] of f) { pts.push(mid(v[a], v[b]), mid(v[b], v[c]), mid(v[c], v[a])); } const seen = new Map(); pts.forEach((p) => seen.set(p.map((x) => x.toFixed(5)).join(), p)); return [...seen.values()]; })();
  /* a description of a geometry node by its vertices (the convex hull is taken by the tests), its segments or points; null when the node is not one the picking supports */
  function describe(g, body) {
    if (!g) return null; const f = g.f;
    const flat = (a) => { const o = []; for (let i = 0; i + 2 < a.length; i += 3) o.push([a[i], a[i + 1], a[i + 2]]); return o; };
    switch (g.type) {
      case 'Box': { const [x, y, z] = f.size.map((s) => s / 2); return { verts: [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => [a * x, b * y, c * z]))) }; }
      case 'Sphere': return { verts: ico.map((p) => p.map((x) => x * f.radius)) };
      case 'Cylinder': { const h = f.height / 2; return { verts: [...circle(f.radius, -h), ...circle(f.radius, h)] }; }
      case 'Cone': { const h = f.height / 2; return { verts: [...circle(f.bottomRadius, -h), [0, h, 0]] }; }
      case 'PointSet': { const c = f.coord && BR.geo.coordOf(f.coord).f.point; return c ? { points: flat(c), verts: flat(c) } : null; }
      case 'IndexedLineSet': { const c = f.coord && BR.geo.coordOf(f.coord).f.point; if (!c) return null; const P = flat(c), segs = []; let run = [];
        const flush = () => { for (let i = 0; i + 1 < run.length; i++) segs.push([P[run[i]], P[run[i + 1]]]); run = []; };
        for (const i of f.coordIndex) { if (i < 0) flush(); else run.push(i); } flush(); return { segs, verts: P }; }
      case 'LineSet': { const c = f.coord && BR.geo.coordOf(f.coord).f.point; if (!c) return null; const P = flat(c), segs = []; let at = 0;
        for (const n of f.vertexCount) { for (let i = 0; i + 1 < n; i++) segs.push([P[at + i], P[at + i + 1]]); at += n; } return { segs, verts: P }; }
      default: { if (!body || (!g.f.coord && !(R.bridge.specs.get(g.type) || {}).geometry)) return null; try { const d = body.geometryData(g); if (d && d.pos && d.pos.length) return { verts: flat(d.pos) }; } catch (e) { /* not a geometry the body can read */ } return null; }
    }
  }
  const boundsOf = (verts) => { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (const p of verts) for (let k = 0; k < 3; k++) { if (p[k] < mn[k]) mn[k] = p[k]; if (p[k] > mx[k]) mx[k] = p[k]; } return { mn, mx }; };
  /* an oriented box: centre and the three half-axes in the world */
  const obb = (b, M) => { const c = [(b.mn[0] + b.mx[0]) / 2, (b.mn[1] + b.mx[1]) / 2, (b.mn[2] + b.mx[2]) / 2], h = [(b.mx[0] - b.mn[0]) / 2, (b.mx[1] - b.mn[1]) / 2, (b.mx[2] - b.mn[2]) / 2];
    return { c: xf(c, M), u: [xd([h[0], 0, 0], M), xd([0, h[1], 0], M), xd([0, 0, h[2]], M)] }; };
  /* separating axis test of two parallelepipeds: the three face normals of each and the nine edge crossings */
  function obbHit(A, B) {
    const axes = []; for (const O of [A, B]) { axes.push(cross(O.u[0], O.u[1]), cross(O.u[1], O.u[2]), cross(O.u[2], O.u[0])); }
    for (const a of A.u) for (const b of B.u) axes.push(cross(a, b));
    const d = sub(B.c, A.c);
    for (const ax of axes) { const l = Math.hypot(...ax); if (l < 1e-9) continue; const n = [ax[0] / l, ax[1] / l, ax[2] / l];
      const ra = A.u.reduce((s, u) => s + Math.abs(dot(n, u)), 0), rb = B.u.reduce((s, u) => s + Math.abs(dot(n, u)), 0); if (Math.abs(dot(n, d)) > ra + rb + 1e-9) return false; }
    return true;
  }
  /* GJK: do two convex vertex sets (world coordinates) touch or overlap */
  function gjk(A, B) {
    const sup = (S, d) => { let best = S[0], bd = dot(S[0], d); for (let i = 1; i < S.length; i++) { const t = dot(S[i], d); if (t > bd) { bd = t; best = S[i]; } } return best; };
    const mink = (d) => sub(sup(A, d), sup(B, neg(d)));
    let dir = [1, 0, 0], sx = [mink(dir)]; dir = neg(sx[0]); if (Math.hypot(...dir) < 1e-12) return true;
    for (let it = 0; it < 64; it++) {
      const a = mink(dir); if (dot(a, dir) < -1e-9) return false;
      sx.unshift(a);
      if (sx.length === 2) { const [A_, B_] = sx, ab = sub(B_, A_), ao = neg(A_); if (dot(ab, ao) > 0) dir = cross(cross(ab, ao), ab); else { sx = [A_]; dir = ao; } if (Math.hypot(...dir) < 1e-12) return true; }
      else if (sx.length === 3) {
        const [A_, B_, C_] = sx, ab = sub(B_, A_), ac = sub(C_, A_), ao = neg(A_), abc = cross(ab, ac);
        if (dot(cross(abc, ac), ao) > 0) { if (dot(ac, ao) > 0) { sx = [A_, C_]; dir = cross(cross(ac, ao), ac); } else { sx = [A_, B_]; if (dot(ab, ao) > 0) dir = cross(cross(ab, ao), ab); else { sx = [A_]; dir = ao; } } }
        else if (dot(cross(ab, abc), ao) > 0) { sx = [A_, B_]; if (dot(ab, ao) > 0) dir = cross(cross(ab, ao), ab); else { sx = [A_]; dir = ao; } }
        else { if (dot(abc, ao) > 0) dir = abc; else { sx = [A_, C_, B_]; dir = neg(abc); } if (Math.hypot(...dir) < 1e-12) return true; }
      } else if (sx.length === 4) {
        const [A_, B_, C_, D_] = sx, ao = neg(A_), ab = sub(B_, A_), ac = sub(C_, A_), ad = sub(D_, A_), abc = cross(ab, ac), acd = cross(ac, ad), adb = cross(ad, ab);
        if (dot(abc, ao) > 0) { sx = [A_, B_, C_]; dir = abc; } else if (dot(acd, ao) > 0) { sx = [A_, C_, D_]; dir = acd; } else if (dot(adb, ao) > 0) { sx = [A_, D_, B_]; dir = adb; } else return true;
      }
    }
    return false;
  }
  /* segment against triangle (Moller-Trumbore, t in [0, 1]); the barycentric weights for the point, normal and texture coordinate */
  function segTri(p, q, a, b, c) {
    const e1 = sub(b, a), e2 = sub(c, a), d = sub(q, p), h = cross(d, e2), det = dot(e1, h); if (Math.abs(det) < 1e-12) return null;
    const s = sub(p, a), u = dot(s, h) / det; if (u < 0 || u > 1) return null; const qv = cross(s, e1), v = dot(d, qv) / det; if (v < 0 || u + v > 1) return null; const t = dot(e2, qv) / det; return t < 0 || t > 1 ? null : { u, v, w: 1 - u - v, t };
  }

  /* ---- the world: which Shapes a sensor may look at ---- */
  const types = (a) => (Array.isArray(a) ? a : []).filter((x) => typeof x === 'string');
  function matches(sensor, groupTypes) {
    const st = types(sensor.f.objectType); if (!st.length || st.includes('ALL')) return true;
    let hit = 0; for (const t of st) if (groupTypes.includes(t)) hit++;
    switch (sensor.f.matchCriterion) { case 'MATCH_EVERY': return hit === st.length; case 'MATCH_ONLY_ONE': return hit === 1; default: return hit > 0; }
  }
  const layerOf = (sensor) => { for (let p = sensor._tn; p; p = p.parent) if (p.metadata && p.metadata.layer) return p.metadata.layer; return null; };
  function targetsOf(body, sensor) {
    const out = [], want = new Set((sensor.f.pickTarget || []).filter(Boolean)); if (!want.size || !body.world) return out;
    const walk = (n, st) => {
      if (!n || n.f.visible === false) return;
      if (n.type === 'PickableGroup') {
        if (n.f.pickable === false) return; const gt = types(n.f.objectType); if (gt.includes('NONE')) return;
        if (!(gt.includes('ALL') || !gt.length) && !matches(sensor, gt)) return; st = { pickable: true, hier: st.hier };
      }
      const hier = st.hier.concat([n]);
      if (n.type === 'Shape') {
        if (!st.pickable || !n.f.geometry || !hier.some((x) => want.has(x))) return;
        const r = body.rec.get(n.id), m = r && r.meshes && r.meshes[0]; if (!m || !m.isEnabled(true)) return;
        out.push({ shape: n, geometry: n.f.geometry, mesh: m }); return;
      }
      if (n.type === 'Switch') { const k = n.f.children[n.f.whichChoice]; if (k) walk(k, { pickable: st.pickable, hier }); return; }
      for (const k of n.f.children || []) walk(k, { pickable: st.pickable, hier });
    };
    const lay = layerOf(sensor);      // a sensor sees the Shapes of its own layer only; a Layer is a PickableGroup of its own (its pickable and objectType), as in X_ITE 16.6.0
    if (lay) { const gt = types(lay.f.objectType); if (lay.f.pickable !== false && !gt.includes('NONE') && ((gt.includes('ALL') || !gt.length) || matches(sensor, gt))) for (const n of lay.f.children || []) walk(n, { pickable: true, hier: [] }); return out; }
    for (const n of body.world.children) walk(n, { pickable: false, hier: [] });
    return out;
  }
  const meshWorld = (m) => m.computeWorldMatrix(true), meshBounds = (m) => { const b = m.getBoundingInfo().boundingBox; return { mn: arr(b.minimum), mx: arr(b.maximum) }; };
  const meshVerts = (m) => { const p = m.getVerticesData(BABYLON.VertexBuffer.PositionKind) || [], o = []; for (let i = 0; i + 2 < p.length; i += 3) o.push([p[i], p[i + 1], p[i + 2]]); return o; };

  /* what a sensor evaluates each timestamp; returns { geometries: [..], points, normals, texCoords } or null when the sensor cannot be evaluated yet */
  function evaluate(n, kind) {
    const body = R.bridge.body, f = n.f; if (!body || !n._tn || !body.world) return null;
    const ot = types(f.objectType); if (!f.enabled || ot.includes('NONE')) return { geometries: [], points: [], normals: [], texCoords: [] };
    const pg = f.pickingGeometry; if (!pg) return { geometries: [], points: [], normals: [], texCoords: [] };
    if (kind === 'line' && !(pg.type === 'IndexedLineSet' || pg.type === 'LineSet')) return null;
    if (kind === 'point' && pg.type !== 'PointSet') return null;
    if (kind === 'primitive' && !['Box', 'Cone', 'Cylinder', 'Sphere'].includes(pg.type)) return null;
    const desc = n._desc && n._descFor === pg ? n._desc : (n._desc = describe(pg, body), n._descFor = pg, n._desc); if (!desc || !desc.verts || !desc.verts.length) return { geometries: [], points: [], normals: [], texCoords: [] };
    const M = n._tn.computeWorldMatrix(true), pb = obb(boundsOf(desc.verts), M), geo = f.intersectionType === 'GEOMETRY';
    const hits = [];
    for (const t of targetsOf(body, n)) {
      const W = meshWorld(t.mesh), tb = obb(meshBounds(t.mesh), W); if (!obbHit(pb, tb)) continue;
      const rec = { t, dist: Math.hypot(...sub(pb.c, tb.c)), points: [], normals: [], texCoords: [] };
      if (geo) {
        if (kind === 'line') {
          const inv = W.clone().invert(), pos = t.mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind), idx = t.mesh.getIndices(), nrm = t.mesh.getVerticesData(BABYLON.VertexBuffer.NormalKind), uv = t.mesh.getVerticesData(BABYLON.VertexBuffer.UVKind);
          const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
          for (const [s0, s1] of desc.segs) {
            const p = xf(xf(s0, M), inv), q = xf(xf(s1, M), inv);
            for (let k = 0; k + 2 < idx.length; k += 3) {
              const i = idx[k], j = idx[k + 1], l = idx[k + 2], h = segTri(p, q, P(i), P(j), P(l)); if (!h) continue;
              const mix = (a, c) => [0, 1, 2].map((x) => h.w * a[x] + h.u * c[0][x] + h.v * c[1][x]);
              rec.points.push([0, 1, 2].map((x) => h.w * P(i)[x] + h.u * P(j)[x] + h.v * P(l)[x]));
              const N = (q2) => nrm ? [nrm[q2 * 3], nrm[q2 * 3 + 1], nrm[q2 * 3 + 2]] : null;
              rec.normals.push(nrm ? [0, 1, 2].map((x) => h.w * N(i)[x] + h.u * N(j)[x] + h.v * N(l)[x]) : G().norm(cross(sub(P(j), P(i)), sub(P(l), P(i)))));
              rec.texCoords.push(uv ? [h.w * uv[i * 2] + h.u * uv[j * 2] + h.v * uv[l * 2], h.w * uv[i * 2 + 1] + h.u * uv[j * 2 + 1] + h.v * uv[l * 2 + 1], 0] : [0, 0, 0]);
            }
          }
          if (!rec.points.length) continue;
        } else {
          const tv = meshVerts(t.mesh).map((p) => xf(p, W));
          if (kind === 'point') { for (const p of desc.points) if (gjk([xf(p, M)], tv)) rec.points.push(p); if (!rec.points.length) continue; }
          else if (!gjk(desc.verts.map((p) => xf(p, M)), tv)) continue;
        }
      }
      hits.push(rec);
    }
    const order = f.sortOrder || 'CLOSEST'; if (order === 'CLOSEST' || order === 'ALL_SORTED') hits.sort((a, b) => a.dist - b.dist);
    const chosen = order === 'CLOSEST' || order === 'ANY' ? hits.slice(0, 1) : hits;
    return { geometries: chosen.map((h) => h.t.geometry), points: chosen.flatMap((h) => h.points), normals: chosen.flatMap((h) => h.normals), texCoords: chosen.flatMap((h) => h.texCoords) };
  }
  const same = (a, b) => a.length === b.length && a.every((x, i) => (Array.isArray(x) ? x.length === b[i].length && x.every((y, k) => Math.abs(y - b[i][k]) < 1e-7) : x === b[i]));
  /* the shared tick: evaluate, then raise the events that changed */
  function tick(n, kind) {
    const r = evaluate(n, kind); if (!r) return; const f = n.f, act = r.geometries.length > 0;
    if (act !== !!f.isActive) BR.fire(n, 'isActive', act);
    if (!same(r.geometries, f.pickedGeometry || [])) BR.fire(n, 'pickedGeometry', r.geometries);
    if (f.pickedPoint !== undefined && n.f.intersectionType === 'GEOMETRY' || kind === 'line' || kind === 'point') {
      if ('pickedPoint' in f && !same(r.points, f.pickedPoint || [])) BR.fire(n, 'pickedPoint', r.points);
      if ('pickedNormal' in f && !same(r.normals, f.pickedNormal || [])) BR.fire(n, 'pickedNormal', r.normals);
      if ('pickedTextureCoordinate' in f && !same(r.texCoords, f.pickedTextureCoordinate || [])) BR.fire(n, 'pickedTextureCoordinate', r.texCoords);
    }
  }
  return { tick, evaluate, describe, obbHit, gjk, segTri };
})();

/* key helpers shared by KeySensor and StringSensor: modifier keys, action key codes (X3D: F1-F12 = 1-12, Home 13, End 14, PageUp 15, PageDown 16, arrows 17-20), the text a key stands for */
BR.keys = {
  mod: { Shift: 'shiftKey', Control: 'controlKey', Alt: 'altKey' },
  action: { F1: 1, F2: 2, F3: 3, F4: 4, F5: 5, F6: 6, F7: 7, F8: 8, F9: 9, F10: 10, F11: 11, F12: 12, Home: 13, End: 14, PageUp: 15, PageDown: 16, ArrowUp: 17, ArrowDown: 18, ArrowLeft: 19, ArrowRight: 20 },
  text(e) {
    switch (e.key) {
      case 'AltGraph': case 'CapsLock': case 'Insert': return null;
      case 'Backspace': return String.fromCharCode(8);
      case 'Delete': return String.fromCharCode(127);
      case 'Enter': return '\n';
      case 'Escape': return String.fromCharCode(27);
      case 'Tab': return '\t';
      default: return e.key && e.key.length === 1 ? e.key : null;
    }
  },
};
// a url from a node as the page would load it: through the body's resolver when there is one, else against the page
BR.resolveUrl = (u) => { const b = R.bridge.body; try { return b && b.resolve ? b.resolve(u, b.baseUrl) : new URL(u, document.baseURI).href; } catch (e) { return u; } };

/* ---- geometry sets -------------------------------------------------------------------------------------------------------------------------------
   The node gives its triangles as source vertex numbers (3 per triangle) and the face each triangle belongs to (a fan, a strip, a quad); compose() turns that into the vertex data
   the body draws: one corner per triangle vertex, so per-face colours and normals work. Winding follows ccw. A missing normal is made here: smooth over the shared source vertex when
   normalPerVertex, else flat per face. Colours drop alpha (the body draws RGB). */
BR.tcWidth = (t) => (!t ? 2 : t.type === 'TextureCoordinate4D' ? 4 : t.type === 'TextureCoordinate3D' ? 3 : 2);      // numbers per texture coordinate: 3D and 4D coordinates feed volume textures
BR.compose = (g, tri, faceOf) => {
  const f = g.f, P = (f.coord && BR.geo.coordOf(f.coord).f.point) || [], nc = tri.length, flip = f.ccw === false;
  const pos = new Float32Array(nc * 3), idx = new Uint32Array(nc), nrm = new Float32Array(nc * 3), perV = f.normalPerVertex !== false, cperV = f.colorPerVertex !== false;
  const C = f.color && f.color.f.color, cw = f.color && f.color.type === 'ColorRGBA' ? 4 : 3, N = f.normal && f.normal.f.vector, tcn = f.texCoord && f.texCoord.type === 'MultiTextureCoordinate' ? (f.texCoord.f.texCoord || [])[0] : f.texCoord, T = tcn && tcn.f.point, tcw = BR.tcWidth(tcn);
  const col = C ? new Float32Array(nc * 3) : null, uv = T ? new Float32Array(nc * 2) : null, uvw = T && tcw > 2 ? new Float32Array(nc * 4) : null, alpha = C && cw === 4 ? new Float32Array(nc).fill(1) : null;
  for (let c = 0; c < nc; c++) {
    const v = tri[c], face = faceOf[(c / 3) | 0];
    pos[c * 3] = P[v * 3]; pos[c * 3 + 1] = P[v * 3 + 1]; pos[c * 3 + 2] = P[v * 3 + 2];
    if (uv) { uv[c * 2] = T[v * tcw]; uv[c * 2 + 1] = T[v * tcw + 1]; if (uvw) { uvw[c * 4] = T[v * tcw]; uvw[c * 4 + 1] = T[v * tcw + 1]; uvw[c * 4 + 2] = T[v * tcw + 2]; uvw[c * 4 + 3] = tcw > 3 ? T[v * tcw + 3] : 1; } }
    if (col) { const k = (cperV ? v : face) * cw; col[c * 3] = C[k]; col[c * 3 + 1] = C[k + 1]; col[c * 3 + 2] = C[k + 2]; if (alpha) alpha[c] = C[k + 3]; }
  }
  for (let t = 0; t < nc; t += 3) { if (flip) { idx[t] = t; idx[t + 1] = t + 2; idx[t + 2] = t + 1; } else { idx[t] = t; idx[t + 1] = t + 1; idx[t + 2] = t + 2; } }
  const fn = new Float32Array(nc);                    // face normal of each triangle, from the emitted order, unnormalised
  const tn = new Array(nc / 3);
  for (let t = 0; t < nc; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, d = idx[t + 2] * 3;
    const u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], w = [pos[d] - pos[a], pos[d + 1] - pos[a + 1], pos[d + 2] - pos[a + 2]];
    tn[t / 3] = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  }
  const nl = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  if (N) {
    for (let c = 0; c < nc; c++) { const k = (perV ? tri[c] : faceOf[(c / 3) | 0]) * 3; nrm[c * 3] = N[k]; nrm[c * 3 + 1] = N[k + 1]; nrm[c * 3 + 2] = N[k + 2]; }
  } else if (perV) {
    const acc = new Map();
    for (let t = 0; t < nc / 3; t++) for (let k = 0; k < 3; k++) { const v = tri[t * 3 + k], a = acc.get(v) || [0, 0, 0]; a[0] += tn[t][0]; a[1] += tn[t][1]; a[2] += tn[t][2]; acc.set(v, a); }
    for (let c = 0; c < nc; c++) { const n = nl(acc.get(tri[c])); nrm[c * 3] = n[0]; nrm[c * 3 + 1] = n[1]; nrm[c * 3 + 2] = n[2]; }
  } else {
    for (let c = 0; c < nc; c++) { const n = nl(tn[(c / 3) | 0]); nrm[c * 3] = n[0]; nrm[c * 3 + 1] = n[1]; nrm[c * 3 + 2] = n[2]; }
  }
  return { pos, nrm, col, uv, uvw, idx, alpha };      // alpha: per corner, only with a ColorRGBA (the body draws it as vertex alpha)
};
// index lists with -1 separators -> list of runs
BR.runs = (index) => { const out = []; let cur = []; for (const i of index || []) { if (i < 0) { if (cur.length) out.push(cur); cur = []; } else cur.push(i); } if (cur.length) out.push(cur); return out; };

/* ---- 2D curves and fills ------------------------------------------------------------------------------------------------------------------------
   Arc2D, ArcClose2D, Circle2D follow X_ITE 16.6.0's tessellation (dimension 40 over a full turn): sweep from start to end angle counter-clockwise, equal start and end is a full turn. */
BR.TAU = Math.PI * 2;
BR.interval = (v, lo, hi) => { const d = hi - lo; return (((v - lo) % d) + d) % d + lo; };
BR.sweep = (s, e) => { const a = BR.interval(s, 0, BR.TAU), b = BR.interval(e, 0, BR.TAU); if (a === b) return BR.TAU; const w = Math.abs(b - a); if (a > b) return BR.TAU - w; return isNaN(w) ? 0 : w; };
BR.DIM2D = 40;
/* points of an arc, n of them evenly from start over sweep (the last at start + sweep) */
BR.arc = (r, start, sweep, n) => { const out = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const t = start + sweep * (n === 1 ? 0 : i / (n - 1)); out[i * 2] = r * Math.cos(t); out[i * 2 + 1] = r * Math.sin(t); } return out; };
/* fill a set of triangles given as flat xy corners (3 per triangle): +z normals, texture coordinates from a callback, indices in order */
BR.fill2D = (xy, uvOf) => {
  const n = xy.length / 2, pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), idx = new Uint32Array(n), uv = uvOf ? new Float32Array(n * 2) : null;
  for (let i = 0; i < n; i++) { pos[i * 3] = xy[i * 2]; pos[i * 3 + 1] = xy[i * 2 + 1]; nrm[i * 3 + 2] = 1; idx[i] = i; if (uv) { const u = uvOf(xy[i * 2], xy[i * 2 + 1]); uv[i * 2] = u[0]; uv[i * 2 + 1] = u[1]; } }
  return { pos, nrm, col: null, uv, idx };
};
/* the faces of a hall node (Disk2D, Rectangle2D, Extrusion) as vertex data: the hall's converter makes an IndexedFaceSet worth of points and indices, and the body's own IndexedFaceSet code turns it into
   positions, normals (creaseAngle), texture coordinates and triangles. h = { P, UV, ci, ti, crease, ccw, solid } */
BR.hallFaces = (g, h, body) => {
  const pt = (type, flat) => ({ id: g.id + type, type, version: g.version || 0, def: null, f: { point: Float32Array.from(flat), mapping: '' } });
  const f = { coord: pt('Coordinate', h.P), normal: null, color: null, texCoord: pt('TextureCoordinate', h.UV), attrib: [], ccw: h.ccw, colorPerVertex: true, normalPerVertex: true, solid: h.solid,
              coordIndex: Int32Array.from(h.ci), normalIndex: new Int32Array(0), colorIndex: [], texCoordIndex: Array.from(h.ti), convex: true, creaseAngle: h.crease, set_coordIndex: [], visible: true };
  return body.geometryData(Object.create(g, { type: { value: 'IndexedFaceSet' }, f: { value: f } }));
};
BR.pt3 = (p) => { const o = new Float32Array(p.length / 2 * 3); for (let i = 0; i < p.length / 2; i++) { o[i * 3] = p[i * 2]; o[i * 3 + 1] = p[i * 2 + 1]; } return o; };   // flat xy -> flat xyz at z = 0

/* NURBS math for the bridge (component NURBS, X3D 4.0 19775-1 chapter 27): knot vectors, rational B-spline curves and tensor-product surfaces with first derivatives, the tessellation rules of the
   spec, the closed (periodic) curve and surface layout, and the extrusion that turns two curves into a swung surface. Concatenated after kit.js and before src/nodes/*.js; node files call BR.nurbs.*.

   Written from the standard formulas (Piegl and Tiller, The NURBS Book, A2.1 span search, A2.3 basis function derivatives, eq. 4.8 / 4.20 for the rational derivative), NOT copied from X_ITE.
   Rules that are X_ITE 16.6.0's and that this file follows on purpose, because they decide which curve a scene means (each is measured against X_ITE in the fixtures):
     - tessellation t: t > 0 is the number of segments, t < 0 is -t per control point, 0 is 2 per control point; the picture has one more point than segments;
     - a knot vector that is not dimension + order long, decreases, or repeats a knot more than `order` times is replaced by the uniform one (pinned for an open curve, periodic for a closed one), scaled to 0..1;
     - closed = TRUE only takes effect when the first and last control point are the same and, with weights, the first and last weight are the same; the curve is then periodic over the other points;
     - a weight list only counts when it has one weight per control point.
   Where X_ITE 16.6.0 is wrong against the standard (rational curves drawn with the weights not applied the way a rational B-spline needs, interpolators that ignore weights) this file does the standard
   thing and the fixtures say so in xiteDisagrees; see knowledge/NURBS-FINDINGS.md. Control points are flat number lists (Coordinate.point) or lists of pairs (MFVec2d). */
BR.nurbs = (() => {
  const T = {};

  /* number of segments for tessellation field `t` over `dim` control points (19775-1 27.3.1) */
  T.tessellation = (t, dim) => (t > 0 ? t : t < 0 ? -t * dim : 2 * dim);

  /* the knot vector the curve really uses: the given one when it is a legal vector of length dim + order, else the uniform one; closed curves get the periodic extension (order - 2 more knots) */
  T.knots = (closed, order, dim, knot) => {
    const length = dim + order; let k = Array.from(knot || [], Number), generate = true;
    if (k.length === length) {
      generate = false; let same = 0;
      for (let i = 1; i < length; i++) { if (k[i] === k[i - 1]) same++; else same = 0; if (same > order - 1) generate = true; if (k[i - 1] > k[i]) generate = true; }
    }
    if (generate) {
      k = [];
      if (closed) for (let i = 0; i < length; i++) k[i] = i;                         // periodic uniform
      else { let i = 0, v = 1; for (; i < order; i++) k[i] = 0; for (const l = length - order; i < l; i++, v++) k[i] = v; for (; i < length; i++) k[i] = v; }    // pinned uniform
      const max = k[length - 1]; for (let i = 0; i < length; i++) k[i] /= max;
    }
    if (closed) for (let i = 1; i < order - 1; i++) k.push(k[k.length - 1] + (k[i] - k[i - 1]));
    return k;
  };

  /* A2.1: the knot span index s with U[s] <= u < U[s+1], u clamped into the domain [U[p], U[n]]; n = number of control points */
  const span = (n, p, u, U) => {
    if (u >= U[n]) { let s = n - 1; while (s > p && U[s] >= U[s + 1]) s--; return s; }
    if (u <= U[p]) return p;
    let lo = p, hi = n, mid = (lo + hi) >> 1;
    while (u < U[mid] || u >= U[mid + 1]) { if (u < U[mid]) hi = mid; else lo = mid; mid = (lo + hi) >> 1; }
    return mid;
  };

  /* A2.3: the p + 1 non-zero basis functions of span s and their derivatives up to order nd: ders[k][j]. 0 / 0 (two equal knots) counts as 0, as the book says. */
  const basisDers = (s, u, p, nd, U) => {
    const ndu = [], left = [], right = [], a = [new Array(p + 1).fill(0), new Array(p + 1).fill(0)], ders = [];
    for (let j = 0; j <= p; j++) ndu.push(new Array(p + 1).fill(0));
    ndu[0][0] = 1;
    for (let j = 1; j <= p; j++) {
      left[j] = u - U[s + 1 - j]; right[j] = U[s + j] - u; let saved = 0;
      for (let r = 0; r < j; r++) {
        ndu[j][r] = right[r + 1] + left[j - r];
        const t = ndu[j][r] === 0 ? 0 : ndu[r][j - 1] / ndu[j][r];
        ndu[r][j] = saved + right[r + 1] * t; saved = left[j - r] * t;
      }
      ndu[j][j] = saved;
    }
    for (let k = 0; k <= nd; k++) ders.push(new Array(p + 1).fill(0));
    for (let j = 0; j <= p; j++) ders[0][j] = ndu[j][p];
    for (let r = 0; r <= p; r++) {
      let s1 = 0, s2 = 1; a[0][0] = 1;
      for (let k = 1; k <= nd; k++) {
        let d = 0; const rk = r - k, pk = p - k;
        if (r >= k) { a[s2][0] = ndu[pk + 1][rk] === 0 ? 0 : a[s1][0] / ndu[pk + 1][rk]; d = a[s2][0] * ndu[rk][pk]; }
        const j1 = rk >= -1 ? 1 : -rk, j2 = r - 1 <= pk ? k - 1 : p - r;
        for (let j = j1; j <= j2; j++) { a[s2][j] = ndu[pk + 1][rk + j] === 0 ? 0 : (a[s1][j] - a[s1][j - 1]) / ndu[pk + 1][rk + j]; d += a[s2][j] * ndu[rk + j][pk]; }
        if (r <= pk) { a[s2][k] = ndu[pk + 1][r] === 0 ? 0 : -a[s1][k - 1] / ndu[pk + 1][r]; d += a[s2][k] * ndu[r][pk]; }
        ders[k][r] = d; const t = s1; s1 = s2; s2 = t;
      }
    }
    let f = p; for (let k = 1; k <= nd; k++) { for (let j = 0; j <= p; j++) ders[k][j] *= f; f *= p - k; }
    return ders;
  };

  /* ---- control point lists ------------------------------------------------------------------------------------------------------------------ */
  // a list of points as [[x,y,z], ...] from a flat list (any typed array) or a list of lists; D numbers each
  T.points = (v, D) => {
    if (!v || !v.length) return [];
    if (typeof v[0] === 'object' && v[0] !== null && v[0].length !== undefined) return Array.from(v, (p) => Array.from(p).slice(0, D));
    const out = []; for (let i = 0; i + D <= v.length; i += D) { const p = []; for (let c = 0; c < D; c++) p.push(+v[i + c]); out.push(p); } return out;
  };
  const same = (a, b) => a.every((x, i) => x === b[i]);

  /* a rational curve: {domain, at(u) -> [..D], deriv(u) -> {p, d}}. opts {pts: [[..]], order, knot, weight, closed} ; returns null when the data cannot make a curve (order < 2 or fewer points than the order) */
  T.curve = (o) => {
    const order = o.order | 0, dim = o.pts.length;
    if (order < 2 || dim < order) return null;
    const D = o.pts[0].length, weights = o.weight && o.weight.length === dim ? Array.from(o.weight, Number) : null;
    let closed = false;
    if (o.closed && same(o.pts[0], o.pts[dim - 1]) && (!weights || weights[0] === weights[dim - 1])) closed = true;
    const idx = Array.from({ length: dim }, (_, i) => i); if (closed) for (let i = 1; i < order - 1; i++) idx.push(i);
    const H = idx.map((i) => { const w = weights ? weights[i] : 1; return [...o.pts[i].map((x) => x * w), w]; });
    const U = T.knots(closed, order, dim, o.knot), p = order - 1, n = H.length, domain = [U[p], U[n]];
    const eval1 = (u, nd) => {
      const s = span(n, p, u, U), ders = basisDers(s, u, p, nd, U), A = [];
      for (let k = 0; k <= nd; k++) { const a = new Array(D + 1).fill(0); for (let j = 0; j <= p; j++) for (let c = 0; c <= D; c++) a[c] += ders[k][j] * H[s - p + j][c]; A.push(a); }
      const w = A[0][D], P = A[0].slice(0, D).map((x) => x / w);
      if (nd === 0) return { p: P };
      const wd = A[1][D]; return { p: P, d: P.map((c, i) => (A[1][i] - wd * c) / w) };
    };
    return { D, closed, order, domain, dim, rational: !!weights, at: (u) => eval1(u, 0).p, deriv: (u) => eval1(u, 1), param: (f) => domain[0] + (domain[1] - domain[0]) * f };
  };

  /* the points of a curve at tessellation t: segments + 1 points, flat; a closed curve ends on its first point */
  T.sample = (c, tess) => {
    const nu = T.tessellation(tess, c.dim), out = new Float32Array((nu + 1) * c.D), dist = c.domain[1] - c.domain[0];
    for (let i = 0; i <= nu; i++) { const u = c.domain[0] + dist * (c.closed ? i % nu : i) / nu, p = c.at(u); for (let k = 0; k < c.D; k++) out[i * c.D + k] = p[k]; }
    return out;
  };

  /* ---- surfaces ------------------------------------------------------------------------------------------------------------------------------ */
  /* o {pts: [[x,y,z]] (u fastest: index = v * uDim + u), uDim, vDim, uOrder, vOrder, uKnot, vKnot, weight, uClosed, vClosed}; null when the data cannot make a surface */
  T.surface = (o) => {
    const uO = o.uOrder | 0, vO = o.vOrder | 0, uD = o.uDim | 0, vD = o.vDim | 0;
    if (uO < 2 || vO < 2 || uD < uO || vD < vO || o.pts.length < uD * vD) return null;
    const D = o.pts[0].length, W = o.weight && o.weight.length === uD * vD ? o.weight : null, at = (u, v) => v * uD + u;
    // closed in u: the first and last point of every row (same v) agree, and so do their weights; closed in v: the same for every column
    const uClosed = !!o.uClosed && Array.from({ length: vD }, (_, v) => v).every((v) => same(o.pts[at(0, v)], o.pts[at(uD - 1, v)]) && (!W || W[at(0, v)] === W[at(uD - 1, v)]));
    const vClosed = !!o.vClosed && Array.from({ length: uD }, (_, u) => u).every((u) => same(o.pts[at(u, 0)], o.pts[at(u, vD - 1)]) && (!W || W[at(u, 0)] === W[at(u, vD - 1)]));
    const ext = (dim, order, closed) => { const l = Array.from({ length: dim }, (_, i) => i); if (closed) for (let i = 1; i < order - 1; i++) l.push(i); return l; };
    const ui = ext(uD, uO, uClosed), vi = ext(vD, vO, vClosed);
    const G = ui.map((u) => vi.map((v) => { const k = at(u, v), w = W ? W[k] : 1; return [...o.pts[k].map((x) => x * w), w]; }));
    const Uu = T.knots(uClosed, uO, uD, o.uKnot), Uv = T.knots(vClosed, vO, vD, o.vKnot), pu = uO - 1, pv = vO - 1, nU = G.length, nV = G[0].length;
    const uDomain = [Uu[pu], Uu[nU]], vDomain = [Uv[pv], Uv[nV]];
    const eval1 = (u, v, deriv) => {
      const su = span(nU, pu, u, Uu), sv = span(nV, pv, v, Uv), nd = deriv ? 1 : 0, bu = basisDers(su, u, pu, nd, Uu), bv = basisDers(sv, v, pv, nd, Uv);
      const comb = (ku, kv) => { const a = new Array(D + 1).fill(0); for (let i = 0; i <= pu; i++) for (let j = 0; j <= pv; j++) { const f = bu[ku][i] * bv[kv][j], h = G[su - pu + i][sv - pv + j]; for (let c = 0; c <= D; c++) a[c] += f * h[c]; } return a; };
      const A = comb(0, 0), w = A[D], S = A.slice(0, D).map((x) => x / w);
      if (!deriv) return { p: S };
      const Au = comb(1, 0), Av = comb(0, 1);
      return { p: S, du: S.map((s, i) => (Au[i] - Au[D] * s) / w), dv: S.map((s, i) => (Av[i] - Av[D] * s) / w) };
    };
    return { D, uClosed, vClosed, uDomain, vDomain, uDim: uD, vDim: vD, uOrder: uO, vOrder: vO, rational: !!W, at: (u, v) => eval1(u, v, false).p, deriv: (u, v) => eval1(u, v, true),
      uParam: (f) => uDomain[0] + (uDomain[1] - uDomain[0]) * f, vParam: (f) => vDomain[0] + (vDomain[1] - vDomain[0]) * f,
      // the same knots and closedness for a second set of values (texture coordinates): an unweighted surface over the control points `vals`
      sibling: (vals) => T.surface({ pts: vals, uDim: uD, vDim: vD, uOrder: uO, vOrder: vO, uKnot: o.uKnot, vKnot: o.vKnot, uClosed: o.uClosed, vClosed: o.vClosed }) };
  };

  /* a grid of nu x nv segments over the surface: positions, analytic normals (dS/du x dS/dv; a point where that vanishes takes the mean of the neighbouring faces), uv in the unit square or from
     `tc` (a surface over texture coordinate control points), two triangles per cell wound counter-clockwise round the normal */
  T.mesh = (s, nu, nv, tc) => {
    nu = Math.max(1, nu | 0); nv = Math.max(1, nv | 0);
    const W = nu + 1, n = W * (nv + 1), pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = new Uint32Array(nu * nv * 6), bad = [];
    for (let iv = 0; iv <= nv; iv++) for (let iu = 0; iu <= nu; iu++) {
      const i = iv * W + iu, u = s.uParam(iu / nu), v = s.vParam(iv / nv), e = s.deriv(u, v), a = e.du, b = e.dv;
      pos[i * 3] = e.p[0]; pos[i * 3 + 1] = e.p[1]; pos[i * 3 + 2] = e.p[2];
      const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0], l = Math.hypot(x, y, z);
      if (l > 1e-12 * (1 + Math.hypot(a[0], a[1], a[2]) * Math.hypot(b[0], b[1], b[2]))) { nrm[i * 3] = x / l; nrm[i * 3 + 1] = y / l; nrm[i * 3 + 2] = z / l; } else bad.push(i);
      if (tc) { const t = tc.uParam ? tc.at(tc.uParam(iu / nu), tc.vParam(iv / nv)) : tc.at(u, v); uv[i * 2] = t[0]; uv[i * 2 + 1] = t[1]; } else { uv[i * 2] = iu / nu; uv[i * 2 + 1] = iv / nv; }   // a texture surface with its own knots is read over its own domain, on the same grid
    }
    let k = 0;
    for (let iv = 0; iv < nv; iv++) for (let iu = 0; iu < nu; iu++) { const p0 = iv * W + iu, p1 = p0 + 1, p2 = p1 + W, p3 = p0 + W; idx[k++] = p0; idx[k++] = p1; idx[k++] = p2; idx[k++] = p0; idx[k++] = p2; idx[k++] = p3; }
    if (bad.length) fillNormals(pos, nrm, idx, bad);
    return { pos, nrm, uv, idx, col: null };
  };
  // normals for the vertices in `bad` (a pole, a collapsed edge): the sum of the unnormalised face normals of the triangles that use them
  const fillNormals = (pos, nrm, idx, bad) => {
    const set = new Set(bad), acc = new Map();
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3, u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], w = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
      const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      for (const v of [idx[t], idx[t + 1], idx[t + 2]]) if (set.has(v)) { const s = acc.get(v) || [0, 0, 0]; s[0] += f[0]; s[1] += f[1]; s[2] += f[2]; acc.set(v, s); }
    }
    for (const [v, s] of acc) { const l = Math.hypot(s[0], s[1], s[2]) || 1; nrm[v * 3] = s[0] / l; nrm[v * 3 + 1] = s[1] / l; nrm[v * 3 + 2] = s[2] / l; }
  };

  /* ---- rotation of the Z axis onto a direction (NurbsOrientationInterpolator): the shortest turn, as an axis angle [x, y, z, angle]; opposite directions turn half a circle about the first axis that is not parallel */
  T.rotateTo = (from, to) => {
    const nl = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }, a = nl(from), b = nl(to);
    const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], cl = Math.hypot(c[0], c[1], c[2]), dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
    if (cl < 1e-12) {
      if (dot > 0) return [0, 0, 1, 0];
      let t = [a[1] * 0 - a[2] * 0, a[2] * 1 - a[0] * 0, a[0] * 0 - a[1] * 1];          // from x X_AXIS
      if (Math.hypot(t[0], t[1], t[2]) < 1e-12) t = [a[1] * 0 - a[2] * 1, a[2] * 0 - a[0] * 0, a[0] * 1 - a[1] * 0];   // else from x Y_AXIS
      const q = nl(t); return [q[0], q[1], q[2], Math.PI];
    }
    return [c[0] / cl, c[1] / cl, c[2] / cl, Math.atan2(cl, dot)];
  };

  /* ---- extrusion (19775-1 13.3.5 geometry that NurbsSwungSurface and NurbsSweptSurface are defined by) -------------------------------------------------
     spine [[x,y,z]], cross-section [[x,z]]: the spine-aligned frame (Y along the spine, Z the local binormal, X = Y x Z) at every spine point; closed spine / cross-section when the ends coincide.
     The same frame rules as the Library hall port of Extrusion (hall/reader-ext-hl.js); no scale, orientation or caps (the NURBS nodes use none). creaseAngle = pi: smooth everywhere. */
  const v3 = { sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    len: (a) => Math.hypot(a[0], a[1], a[2]), norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; } };
  T.extrude = (sp, cs) => {
    const N = sp.length, M = cs.length;
    if (N < 2 || M < 2) return null;
    const eq = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-6), closedSpine = N > 2 && eq(sp[0], sp[N - 1]), closedCS = M > 2 && eq(cs[0], cs[M - 1]);
    const Y = [], Z = [];
    for (let i = 0; i < N; i++) {
      let y;
      if (i === 0) y = closedSpine ? v3.sub(sp[1], sp[N - 2]) : v3.sub(sp[1], sp[0]);
      else if (i === N - 1) y = closedSpine ? v3.sub(sp[1], sp[N - 2]) : v3.sub(sp[N - 1], sp[N - 2]);
      else y = v3.sub(sp[i + 1], sp[i - 1]);
      Y.push(v3.norm(y));
      let z;
      if (i === 0 && closedSpine) z = v3.cross(v3.sub(sp[1], sp[0]), v3.sub(sp[N - 2], sp[0]));
      else if (i === N - 1 && closedSpine) z = Z[0] ? Z[0].slice() : null;
      else if (i > 0 && i < N - 1) z = v3.cross(v3.sub(sp[i + 1], sp[i]), v3.sub(sp[i - 1], sp[i]));
      else z = null;
      Z.push(z && v3.len(z) > 1e-9 ? v3.norm(z) : null);
    }
    if (!closedSpine) { const first = Z.find((z) => z); if (first) { if (!Z[0]) Z[0] = first.slice(); if (!Z[N - 1]) { for (let i = N - 2; i >= 0; i--) if (Z[i]) { Z[N - 1] = Z[i].slice(); break; } } } }
    if (!Z.some((z) => z)) {      // a straight spine: turn +Y onto the spine direction by the shortest rotation
      const t = Y[0], r = T.rotateTo([0, 1, 0], t), ax = r.slice(0, 3), c = Math.cos(r[3]), s = Math.sin(r[3]), z0 = [0, 0, 1], d = v3.dot(ax, z0), x = v3.cross(ax, z0);
      const z1 = z0.map((q, i) => q * c + x[i] * s + ax[i] * d * (1 - c)); for (let i = 0; i < N; i++) Z[i] = z1.slice();
    } else {
      let prev = null; for (let i = 0; i < N; i++) { if (!Z[i]) Z[i] = prev ? prev.slice() : Z.find((z) => z).slice(); prev = Z[i]; }
      for (let i = 1; i < N; i++) if (v3.dot(Z[i], Z[i - 1]) < 0) Z[i] = Z[i].map((x) => -x);
    }
    const pts = new Array(N);
    for (let i = 0; i < N; i++) {
      const X = v3.norm(v3.cross(Y[i], Z[i]));
      pts[i] = cs.map((c) => [sp[i][0] + X[0] * c[0] + Z[i][0] * c[1], sp[i][1] + X[1] * c[0] + Z[i][1] * c[1], sp[i][2] + X[2] * c[0] + Z[i][2] * c[1]]);
    }
    // one vertex per (spine, cross-section) pair; the closing duplicates are folded onto the first ones so the normals are smooth across the seam, the texture coordinates keep their own run 0..1
    const Nu = closedSpine ? N - 1 : N, Mu = closedCS ? M - 1 : M, P = new Float32Array(Nu * Mu * 3), at = (i, j) => (closedSpine ? i % (N - 1) : i) * Mu + (closedCS ? j % (M - 1) : j);
    for (let i = 0; i < Nu; i++) for (let j = 0; j < Mu; j++) P.set(pts[i][j], (i * Mu + j) * 3);
    // corners: every quad keeps its four corners separate so texture coordinates can differ across the seam; the position and the smoothed normal come from the shared vertex
    const quads = (N - 1) * (M - 1), cn = quads * 4, pos = new Float32Array(cn * 3), uv = new Float32Array(cn * 2), idx = new Uint32Array(quads * 6), vert = new Uint32Array(cn), acc = new Float32Array(Nu * Mu * 3);
    let q = 0;
    for (let i = 0; i < N - 1; i++) for (let j = 0; j < M - 1; j++, q++) {
      const ring = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
      ring.forEach(([a, b], k) => { const v = at(a, b), c = q * 4 + k; vert[c] = v; pos[c * 3] = P[v * 3]; pos[c * 3 + 1] = P[v * 3 + 1]; pos[c * 3 + 2] = P[v * 3 + 2]; uv[c * 2] = b / (M - 1); uv[c * 2 + 1] = a / (N - 1); });
      const b0 = q * 4; idx.set([b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3], q * 6);
      // face normal of the quad (two triangles): area weighted onto its four shared vertices
      for (const [x, y, z] of [[b0, b0 + 1, b0 + 2], [b0, b0 + 2, b0 + 3]]) {
        const u = [pos[y * 3] - pos[x * 3], pos[y * 3 + 1] - pos[x * 3 + 1], pos[y * 3 + 2] - pos[x * 3 + 2]], w = [pos[z * 3] - pos[x * 3], pos[z * 3 + 1] - pos[x * 3 + 1], pos[z * 3 + 2] - pos[x * 3 + 2]], f = v3.cross(u, w);
        for (const c of [x, y, z]) { const v = vert[c]; acc[v * 3] += f[0]; acc[v * 3 + 1] += f[1]; acc[v * 3 + 2] += f[2]; }
      }
    }
    const nrm = new Float32Array(cn * 3);
    for (let c = 0; c < cn; c++) { const v = vert[c], l = Math.hypot(acc[v * 3], acc[v * 3 + 1], acc[v * 3 + 2]) || 1; nrm[c * 3] = acc[v * 3] / l; nrm[c * 3 + 1] = acc[v * 3 + 1] / l; nrm[c * 3 + 2] = acc[v * 3 + 2] / l; }
    return { pos, nrm, uv, idx, col: null, closedSpine, closedCS, rows: N, cols: M };
  };

  /* reverse the winding and the normals of a mesh (ccw = FALSE: the vertices are listed clockwise seen from outside) */
  T.flip = (m) => { for (let t = 0; t < m.idx.length; t += 3) { const x = m.idx[t + 1]; m.idx[t + 1] = m.idx[t + 2]; m.idx[t + 2] = x; } for (let i = 0; i < m.nrm.length; i++) m.nrm[i] = -m.nrm[i]; return m; };

  /* ---- 2D control curves (X3DNurbsControlCurveNode: NurbsCurve2D, ContourPolyline2D) --------------------------------------------------------------
     the points of the curve as one flat list: type 0 [x, y, ...] (a cross-section), type 1 [x, 0, y, ...] (a spine in the XZ plane), type 2 [x, y, 0, ...] (a trimming contour in the u-v plane) */
  T.control2D = (n, type) => {
    let xy;
    if (n.type === 'NurbsCurve2D') {
      const c = T.curve({ pts: T.points(n.f.controlPoint, 2), order: n.f.order, knot: n.f.knot, weight: n.f.weight, closed: n.f.closed });
      xy = c ? Array.from(T.sample(c, n.f.tessellation)) : [];
    } else if (n.type === 'ContourPolyline2D') xy = T.points(n.f.controlPoint, 2).flat();
    else return null;
    if (type === 0) return xy;
    const out = []; for (let i = 0; i + 1 < xy.length; i += 2) { if (type === 1) out.push(xy[i], 0, xy[i + 1]); else out.push(xy[i], xy[i + 1], 0); }
    return out;
  };
  T.isControl2D = (n) => !!n && (n.type === 'NurbsCurve2D' || n.type === 'ContourPolyline2D');
  /* the trimming contour of a Contour2D: every child that is a NurbsCurve2D or ContourPolyline2D, tessellated in the u-v plane and joined into one run [x, y, 0, ...] */
  T.contour = (n) => { const out = []; for (const c of n.f.children || []) if (T.isControl2D(c)) out.push(...T.control2D(c, 2)); return out; };

  /* a swung surface that has `n` as its profile or trajectory draws again when `n` changes */
  T.redrawUsers = (body, n) => {
    if (!body.world) return;
    for (const x of body.world.nodes) {
      if (x.type === 'NurbsSwungSurface' && (x.f.profileCurve === n || x.f.trajectoryCurve === n)) body.regeo(x);
      else if (x.type === 'NurbsSweptSurface' && (x.f.crossSectionCurve === n || x.f.trajectoryCurve === n)) body.regeo(x);
      else if (x.type === 'NurbsTrimmedSurface' && (x.f.trimmingContour || []).some((c) => c === n || (c && c.type === 'Contour2D' && (c.f.children || []).includes(n)))) body.regeo(x);
    }
  };

  /* ---- trimming (NurbsTrimmedSurface) ---------------------------------------------------------------------------------------------------------------
     X_ITE 16.6.0 cuts the default grid of the patch with the trimming contours as 2D polygons: the unit square (the surface's u-v domain) and every Contour2D (one closed run of u-v points,
     scaled to the unit square) go to a tessellator with the ODD winding rule, so what is kept is the part of the square that lies inside an ODD number of contours; the new corners take their
     position, normal and texture coordinate from the grid triangle they fall in. No contour with points: the surface is not trimmed.
     Here: every grid triangle (in the unit square of parameters) is cut against the same region. The region inside a triangle is a union of trapezoids (the triangle split into vertical slabs at
     every contour vertex, each slab cut by the contour edges that cross it, odd intervals kept), each trapezoid is clipped to the triangle (Sutherland and Hodgman) and the pieces are fans of triangles. */
  T.trimRegion = (tri, polys) => {
    // tri: three [x, y] counter-clockwise; polys: closed polylines [[x, y], ...]. Returns convex pieces (lists of [x, y]) covering the triangle where an odd number of polys contain the point.
    const xs = tri.map((p) => p[0]), lo = Math.min(...xs), hi = Math.max(...xs);
    const edges = [];
    for (const P of polys) for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length]; if (a[0] === b[0]) continue;
      const e = a[0] < b[0] ? [a, b] : [b, a];
      if (e[1][0] <= lo || e[0][0] >= hi) continue;
      edges.push(e);
    }
    const cuts = new Set([lo, hi]); for (const [a, b] of edges) { if (a[0] > lo && a[0] < hi) cuts.add(a[0]); if (b[0] > lo && b[0] < hi) cuts.add(b[0]); }
    const X = [...cuts].sort((p, q) => p - q), out = [];
    const yAt = (e, x) => e[0][1] + (e[1][1] - e[0][1]) * (x - e[0][0]) / (e[1][0] - e[0][0]);
    const clip = (poly) => {                                    // convex polygon (counter-clockwise) against the triangle (counter-clockwise)
      let P = poly;
      for (let i = 0; i < 3 && P.length; i++) {
        const a = tri[i], b = tri[(i + 1) % 3], side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]), R2 = [];
        for (let j = 0; j < P.length; j++) {
          const p = P[j], q = P[(j + 1) % P.length], sp = side(p), sq = side(q);
          if (sp >= 0) R2.push(p);
          if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) { const t = sp / (sp - sq); R2.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
        }
        P = R2;
      }
      return P;
    };
    for (let k = 0; k + 1 < X.length; k++) {
      const x0 = X[k], x1 = X[k + 1]; if (x1 - x0 < 1e-12) continue;
      const mid = (x0 + x1) / 2, cross = edges.filter((e) => e[0][0] <= mid && e[1][0] >= mid).sort((p, q) => yAt(p, mid) - yAt(q, mid));
      for (let j = 0; j + 1 < cross.length; j += 2) {            // parity: between the 1st and 2nd edge, 3rd and 4th, ... the point is inside an odd number of polygons
        const a = cross[j], b = cross[j + 1];
        const piece = clip([[x0, yAt(a, x0)], [x1, yAt(a, x1)], [x1, yAt(b, x1)], [x0, yAt(b, x0)]]);
        if (piece.length >= 3) out.push(piece);
      }
    }
    return out;
  };
  /* trim a grid mesh {pos, nrm, uv, idx} over nu x nv cells: the contours are polylines in the surface's u-v domain; returns the trimmed mesh (triangles in the order of the grid, pieces as fans) */
  T.trim = (m, nu, nv, contours, uDomain, vDomain) => {
    const polys = []; for (const c of contours) { const P = []; for (let i = 0; i + 2 < c.length; i += 3) P.push([(c[i] - uDomain[0]) / (uDomain[1] - uDomain[0]), (c[i + 1] - vDomain[0]) / (vDomain[1] - vDomain[0])]); if (P.length >= 3) polys.push(P); }
    if (!polys.length) return m;
    const W = nu + 1, pos = [], nrm = [], uv = [], idx = [], par = (v) => [(v % W) / nu, Math.floor(v / W) / nv];
    const put = (b, t3, A) => {                                   // a corner at barycentric b in the grid triangle with vertex indices t3
      const q = [0, 0, 0], n = [0, 0, 0], t = [0, 0];
      for (let i = 0; i < 3; i++) for (let c = 0; c < 3; c++) { q[c] += b[i] * m.pos[t3[i] * 3 + c]; n[c] += b[i] * m.nrm[t3[i] * 3 + c]; }
      for (let i = 0; i < 3; i++) { t[0] += b[i] * m.uv[t3[i] * 2]; t[1] += b[i] * m.uv[t3[i] * 2 + 1]; }
      const l = Math.hypot(n[0], n[1], n[2]) || 1; pos.push(q[0], q[1], q[2]); nrm.push(n[0] / l, n[1] / l, n[2] / l); uv.push(t[0], t[1]); return pos.length / 3 - 1;
    };
    for (let t = 0; t < m.idx.length; t += 3) {
      const t3 = [m.idx[t], m.idx[t + 1], m.idx[t + 2]], tri = t3.map(par), area = (tri[1][0] - tri[0][0]) * (tri[2][1] - tri[0][1]) - (tri[1][1] - tri[0][1]) * (tri[2][0] - tri[0][0]);
      const ccw = area >= 0, T3 = ccw ? tri : [tri[0], tri[2], tri[1]], ids = ccw ? t3 : [t3[0], t3[2], t3[1]];
      for (const piece of T.trimRegion(T3, polys)) {
        const bary = (p) => { const [a, b, c] = T3, d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]), l1 = ((b[1] - c[1]) * (p[0] - c[0]) + (c[0] - b[0]) * (p[1] - c[1])) / d, l2 = ((c[1] - a[1]) * (p[0] - c[0]) + (a[0] - c[0]) * (p[1] - c[1])) / d; return [l1, l2, 1 - l1 - l2]; };
        const v = piece.map((p) => put(bary(p), ids));
        for (let i = 1; i + 1 < v.length; i++) { const a = piece[0], b = piece[i], c = piece[i + 1]; if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2 < 1e-6 / (nu * nv)) continue; if (ccw) idx.push(v[0], v[i], v[i + 1]); else idx.push(v[0], v[i + 1], v[i]); }
      }
    }
    return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), idx: Uint32Array.from(idx), col: null };
  };

  return T;
})();

/* AcousticProperties (Shape level 5): AcousticProperties specifies the interaction of sound waves with characteristics of geometric objects in the scene.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('AcousticProperties', {
  component: 'Shape', level: 5,
  container: 'acousticProperties',
  defs: {
    absorption: ['SFFloat', IO, 0],
    description: ['SFString', IO, ""],
    diffuse: ['SFFloat', IO, 0],
    enabled: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    refraction: ['SFFloat', IO, 0],
    specular: ['SFFloat', IO, 0],
  },
  extend: { Appearance: { acousticProperties: ['SFNode', IO, null] } },
  // Data for the sound side: nothing is drawn and the stock Sound node does not model reflection, so the values are held as given. BR.acoustics(appearance) hands them to a sound port:
  // { absorption, diffuse, specular, refraction } of the shape's AcousticProperties, or null when there is none or it is switched off (enabled false).
});
BR.acoustics = (appearance) => {
  const a = appearance && appearance.f && appearance.f.acousticProperties;
  return a && a.f.enabled !== false ? { absorption: a.f.absorption, diffuse: a.f.diffuse, specular: a.f.specular, refraction: a.f.refraction } : null;
};

/* Analyser (Sound level 2): Analyser provides real-time frequency and time-domain analysis information, without any signal-processing change to the audio stream which is passed unprocessed
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */

/* ---- the foundation of the Sound group (first file alphabetically, so the later Sound nodes can use it) ---------------------------------------------------------------------------------
   BR.td: the clock part of X3DTimeDependentNode, as the TimeSensor family does it: a node starts when time reaches startTime (once per new startTime), stops at stopTime (when that is after the
          start), pauses at pauseTime and resumes at resumeTime. isActive, isPaused and elapsedTime are the outputs; disabling an active node stops it.
   BR.audio: one lazily made Web Audio context shared by the group (nothing is made until a node needs it, so the headless event tests need no audio device), and a place to keep each node's audio
          graph pieces on the node (n._au). The graph is the same shape X_ITE builds: per node a source gain and a destination gain, and the processing node between them. */
BR.td = {
  state: (n) => (n._td ||= { start: 0, t0: 0, pausedAt: 0, pausedAcc: 0 }),
  end(n, now) {                                   // stop an active node now (stopTime reached, disabled, or a one-shot source ran out)
    const f = n.f, st = BR.td.state(n); if (!f.isActive) return null;
    if (f.isPaused) BR.fire(n, 'isPaused', false); BR.fire(n, 'isActive', false); BR.fire(n, 'elapsedTime', now - st.t0 - st.pausedAcc); return 'stop';
  },
  tick(n, now) {
    const f = n.f, st = BR.td.state(n);
    if (!f.isActive) {
      if (f.enabled !== false && f.startTime > 0 && f.startTime > st.start && now >= f.startTime && !(f.stopTime > f.startTime && now >= f.stopTime)) {
        st.start = f.startTime; st.t0 = now; st.pausedAcc = 0; BR.fire(n, 'isActive', true); BR.fire(n, 'elapsedTime', 0); return 'start';
      }
      return null;
    }
    const stop = () => BR.td.end(n, now);
    if ((f.stopTime > st.start && now >= f.stopTime) || f.enabled === false) return stop();
    if (!f.isPaused) {
      if (f.pauseTime > f.resumeTime && now >= f.pauseTime && f.pauseTime >= st.start) { st.pausedAt = now; BR.fire(n, 'isPaused', true); return 'pause'; }
      BR.fire(n, 'elapsedTime', now - st.t0 - st.pausedAcc); return 'run';
    }
    if (f.resumeTime >= f.pauseTime && now >= f.resumeTime) { st.pausedAcc += now - st.pausedAt; BR.fire(n, 'isPaused', false); return 'resume'; }
    return 'paused';
  },
};
BR.audio = {
  ctx() {
    if (BR.audio._c !== undefined) return BR.audio._c;
    try { BR.audio._c = typeof AudioContext !== 'undefined' ? new AudioContext() : null; } catch (e) { BR.audio._c = null; }
    BR.audio.unlock(BR.audio._c);
    return BR.audio._c;
  },
  /* a browser keeps the context suspended until the visitor does something: resume on the first click, tap or key (and again if it is suspended later) */
  unlock(c) {
    if (!c || !c.resume || typeof document === 'undefined' || !document.addEventListener) return;
    const go = () => { if (c.state === 'suspended') c.resume().catch(() => {}); };
    for (const k of ['pointerdown', 'keydown', 'touchend']) document.addEventListener(k, go, true);
  },
};

/* BR.snd: the Web Audio graph of the Sound nodes, built the way X_ITE 16.6.0 builds it so the two can be compared piece by piece. Every Sound node owns n._au = { in, out, proc }:
     in   a gain stage at the node's input (X_ITE: audioDestination) that holds gain, channelCount, channelCountMode and channelInterpretation
     out  the node's output (X_ITE: audioSource); the children's outputs feed `in`, a parent takes `out`
     proc the node's own Web Audio node between the two (a BiquadFilterNode, an AnalyserNode, a ChannelSplitterNode, ...), or null
   enabled = false lets the signal pass unmodified for processing and channel nodes (in goes straight to out, gain 1, mode max, speakers) and blocks it for a destination.
   A type is described by BR.snd.types[type] = { make(c, n) -> proc, apply(n, field), dest, source, merge }. With no AudioContext (no Web Audio at all) nothing is made and the node keeps its fields. */
BR.snd = {
  types: {},
  MODE: { MAX: 'max', 'CLAMPED-MAX': 'clamped-max', CLAMPED_MAX: 'clamped-max', EXPLICIT: 'explicit' },
  INTERP: { SPEAKERS: 'speakers', DISCRETE: 'discrete' },
  clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, v)),
  init(n, w) {
    const c = BR.audio.ctx(), T = BR.snd.types[n.type]; n._w = w; if (!c || !T) return;
    const au = n._au = { c, in: c.createGain(), out: c.createGain(), proc: null };
    au.in.gain.value = 0; au.out.gain.value = T.source ? 0 : 1;
    if (T.make) au.proc = T.make(c, n);
    if (T.dest) au.out.connect(T.sink ? T.sink(c, n, au) : c.destination);     // a destination type may end its graph somewhere else than the speakers (a media stream)
    BR.snd.settle(n); BR.snd.wire(n);
    for (const p of w.nodes) if (p._au && p !== n && ((p.f.children || []).includes(n) || (p.f.outputs || []).includes(n))) BR.snd.wire(p);
    if (T.dest) n.f.isActive = n.f.enabled !== false;
  },
  /* all the input-stage fields at once, then the type's own */
  settle(n) {
    const au = n._au, f = n.f, T = BR.snd.types[n.type], en = f.enabled !== false;
    if (!au) return;
    if (T.own) { T.apply(n, null); return; }          // a type that sets up its own stages (SpatialSound)
    au.in.channelCount = BR.snd.clamp(f.channelCount | 0, 1, 32);
    if (en) { au.in.gain.value = f.gain; au.in.channelCountMode = BR.snd.MODE[f.channelCountMode] || 'max'; au.in.channelInterpretation = BR.snd.INTERP[f.channelInterpretation] || 'speakers'; }
    else if (!T.dest) { au.in.gain.value = 1; au.in.channelCountMode = 'max'; au.in.channelInterpretation = 'speakers'; }
    if (T.apply) T.apply(n, null);
    au.in.disconnect();
    if (T.dest) { if (en) au.in.connect(au.out); }
    else if (T.merge || T.wireOut || !au.proc || !en) au.in.connect(au.out);
    else au.in.connect(au.proc);
    if (au.proc && !T.merge && !T.wireOut && !T.dest) { try { au.proc.disconnect(); } catch (e) { /* none */ } au.proc.connect(au.out, T.outPort ? T.outPort(n) : 0); }
  },
  wire(n) {                                       // children's outputs into this node's input (or, for a merger, into its numbered inputs)
    const au = n._au, T = BR.snd.types[n.type]; if (!au) return;
    const kids = (n.f.children || []).filter((k) => k && k._au);
    if (au._kids) for (const [k, i] of au._kids) { try { k._au.out.disconnect(i === null ? au.in : au.proc); } catch (e) { /* not connected */ } }
    au._kids = [];
    if (T.merge) BR.snd.merger(n, kids);
    if (T.wireOut) T.wireOut(n);
    kids.forEach((k, i) => {
      if (T.merge && au.proc) { if (i < 32) { k._au.out.connect(au.proc, 0, i); au._kids.push([k, i]); } }
      else { k._au.out.connect(au.in); au._kids.push([k, null]); }
    });
  },
  merger(n, kids) {                               // ChannelMerger: one input per child, 1 to 32; none while disabled
    const au = n._au, c = au.c, en = n.f.enabled !== false;
    if (au.proc) { try { au.proc.disconnect(); } catch (e) { /* none */ } }
    if (!en) { au.proc = null; return; }
    const num = BR.snd.clamp(kids.length, 1, 32);
    if (!au.proc || au.proc.numberOfInputs !== num) au.proc = c.createChannelMerger(num);
    au.proc.connect(au.in);
  },
  receive(n, field, v) {                          // the field is stored by the stock handler afterwards, so the change is applied on the next microtask
    if (!n._au) return false;
    Promise.resolve().then(() => { const T = BR.snd.types[n.type]; if (field === 'children' || field === 'outputs' || ((T.merge || T.wireOut) && field === 'enabled')) BR.snd.wire(n); BR.snd.settle(n); if (field === 'enabled' && T.dest) BR.fire(n, 'isActive', n.f.enabled !== false); });
    return false;
  },
};

/* view space: Web Audio's panner and listener are placed in the camera's own space (the listener at the origin looking down -z), as X_ITE does. Sound nodes that sit in the scene (SpatialSound,
   ListenerPointSource) get a Babylon TransformNode under their parent in build(); once per frame the node's world pose is taken through the camera's view matrix and handed to the audio node. */
BR.snd.space = {
  anchor(body, n, parent) {
    const S = (body._space ||= { world: null, list: new Set() });
    if (S.world !== body.world) { S.world = body.world; S.list.clear(); }
    if (!S.hook) { S.hook = true; body.scene.onBeforeRenderObservable.add(() => { for (const e of S.list) BR.snd.space.update(body, e); }); }
    const a = new BABYLON.TransformNode((n.def || n.type) + '-snd', body.scene); a.parent = parent; n._anchor = a;
    const T = BR.snd.types[n.type]; if (T && T.pose) T.pose(n);
    S.list.add(n); return a;
  },
  update(body, n) {
    const a = n._anchor, cam = body.scene.activeCamera, T = BR.snd.types[n.type]; if (!a || !cam || a.isDisposed() || !T.place) return;
    const V = cam.getViewMatrix(), W = a.computeWorldMatrix(true), M = W.multiply(V), P = BABYLON.Vector3.TransformCoordinates(BABYLON.Vector3.Zero(), M);
    const dir = (x, y, z) => BABYLON.Vector3.TransformNormal(new BABYLON.Vector3(x, y, z), M).normalize();
    T.place(n, P, dir);
  },
};

BR.node('Analyser', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    fftSize: ['SFInt32', IO, 2048],
    frequencyBinCount: ['SFInt32', OUT, 1024],
    gain: ['SFFloat', IO, 1],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    maxDecibels: ['SFFloat', IO, -30],
    metadata: ['SFNode', IO, null],
    minDecibels: ['SFFloat', IO, -100],
    pauseTime: ['SFTime', IO, 0],
    resumeTime: ['SFTime', IO, 0],
    smoothingTimeConstant: ['SFFloat', IO, 0.8],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
    tailTime: ['SFTime', IO, 0],
    byteFrequencyData: ['MFInt32', OUT, []],
    byteTimeDomainData: ['MFInt32', OUT, []],
    floatFrequencyData: ['MFFloat', OUT, []],
    floatTimeDomainData: ['MFFloat', OUT, []],
  },
  /* fftSize is rounded up to a power of two and held to 32..32768 (the Web Audio limits); frequencyBinCount is half of that. The four data outputs follow the AnalyserNode in the node's graph every tick
     while the node is active (silence reads 0 in the byte arrays and -Infinity in the float frequency array). The field values stay as written, as in X_ITE 16.6.0. minDecibels, maxDecibels and
     smoothingTimeConstant go to the audio node (decibels held at or below 0, the pair ordered, smoothing held to 0..1). With no audio context (no Web Audio) the node keeps its fields, clock and
     frequencyBinCount and gives no data. */
  init: BR.snd.init,
  receive(n, field, v) {
    if (field === 'fftSize') BR.fire(n, 'frequencyBinCount', BR.analyser.bins(v));
    return BR.snd.receive(n, field, v);
  },
  tick(n, now) {
    const what = BR.td.tick(n, now); if (!what) return;
    if (what === 'run' || what === 'start') BR.analyser.data(n);
  },
});
BR.analyser = {
  bins: (v) => Math.min(32768, Math.max(32, 2 ** Math.ceil(Math.log2(Math.max(1, v | 0))))) / 2,
  data(n) {
    const au = n._au; if (!au || !au.proc) return; const a = au.proc, N = a.frequencyBinCount;
    const bf = new Uint8Array(N), bt = new Uint8Array(N), ff = new Float32Array(N), ft = new Float32Array(N);
    a.getByteFrequencyData(bf); a.getByteTimeDomainData(bt); a.getFloatFrequencyData(ff); a.getFloatTimeDomainData(ft);
    BR.fire(n, 'byteFrequencyData', Array.from(bf)); BR.fire(n, 'byteTimeDomainData', Array.from(bt)); BR.fire(n, 'floatFrequencyData', Array.from(ff)); BR.fire(n, 'floatTimeDomainData', Array.from(ft));
  },
};
BR.snd.types.Analyser = {
  make: (c) => c.createAnalyser(),
  apply(n) {
    const a = n._au.proc, f = n.f; if (!a) return;
    a.fftSize = BR.analyser.bins(f.fftSize) * 2;
    const lo = Math.min(f.minDecibels, 0), hi = Math.min(f.maxDecibels, 0); a.minDecibels = Math.min(lo, hi); a.maxDecibels = Math.max(lo, hi);
    a.smoothingTimeConstant = BR.snd.clamp(f.smoothingTimeConstant, 0, 1);
  },
};

/* Anchor (Networking level 2): Anchor is a Grouping node that can contain most nodes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Anchor', {
  component: 'Networking', level: 2,
  container: 'children',
  defs: {
    addChildren: ['MFNode', IN, []],
    autoRefresh: ['SFTime', IO, 0],
    autoRefreshTimeLimit: ['SFTime', IO, 3600],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    load: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    parameter: ['MFString', IO, []],
    removeChildren: ['MFNode', IN, []],
    url: ['MFString', IO, []],
    visible: ['SFBool', IO, true],
  },
  // Grouping + UrlObject: a click (press and release on the same spot) on anything below it follows url. '#Name' binds the Viewpoint with that DEF; any other url goes to the host
  // (body.opts.onAnchor({ url, target, node })); a page with no handler gets a note and stays where it is. javascript: is never run. load=false switches it off. addChildren and
  // removeChildren change the children list (BR.addRemove); a child already in the list is not added twice.
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  build(body, n, parent, chain) { return body.buildGroup(n, parent, chain); },
  changed(body, n, field) {
    const r = body.rec.get(n.id); if (!r) return;
    if (field === 'children') body.rebuildGroup(n); else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false);
  },
  activate(body, n) {
    const target = ((n.f.parameter || []).map((p) => /^\s*target\s*=\s*(.*)$/i.exec(p)).find(Boolean) || [])[1];
    for (const u of n.f.url || []) {
      if (/^(?:javascript|vbscript):/i.test(String(u).replace(/[\u0000-\u0020\u00a0\u2028\u2029\ufeff]/g, ''))) { body.note('Anchor: javascript: url not run'); continue; }   // a URL parser drops tabs, line breaks and leading control characters, so the test does too
      if (u[0] === '#') {
        const vp = body.world && body.world.nodes.find((x) => x.type === 'Viewpoint' && x.def === u.slice(1));
        if (vp) { R.hooks.bind(vp, true); return true; }
        continue;
      }
      if (body.opts.onAnchor) { body.opts.onAnchor({ url: u, target, node: n, description: n.f.description }); return true; }
      body.note('Anchor: no host handler for ' + u); return false;
    }
    return false;
  },
});

/* Arc2D (Geometry2D level 2): Arc2D is a line-based geometry node that defines a linear circular arc with center (0,0) in X-Y plane, with angles measured starting at positive x-axis and swee
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Arc2D', {
  component: 'Geometry2D', level: 2,
  container: 'geometry',
  defs: {
    endAngle: ['SFFloat', INIT, 1.570796],
    metadata: ['SFNode', IO, null],
    radius: ['SFFloat', INIT, 1],
    startAngle: ['SFFloat', INIT, 0],
  },
  // X3DLineGeometryNode: the arc of radius `radius` from startAngle to endAngle, counter-clockwise (equal angles: a full turn), max(3, floor(sweep * 40 / 2pi)) segments.
  lines(g) {
    const r = Math.abs(g.f.radius), sw = BR.sweep(g.f.startAngle, g.f.endAngle), steps = Math.max(3, Math.floor(sw * BR.DIM2D / BR.TAU)), pt = BR.arc(r, g.f.startAngle, sw, steps + 1), ci = [];
    for (let i = 0; i <= steps; i++) ci.push(i); ci.push(-1);
    return { coord: BR.pt3(pt), coordIndex: Int32Array.from(ci) };
  },
  changed(body, n, field) { if (field === 'radius' || field === 'startAngle' || field === 'endAngle') body.regeo(n); },
});

/* ArcClose2D (Geometry2D level 2): ArcClose2D is a polygonal geometry node that defines a linear circular arc, closed by PIE or CHORD line segments, with center (0,0) in X-Y plane, with angles me
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ArcClose2D', {
  component: 'Geometry2D', level: 2,
  container: 'geometry',
  defs: {
    closureType: ['SFString', INIT, "PIE"],
    endAngle: ['SFFloat', INIT, 1.570796],
    metadata: ['SFNode', IO, null],
    radius: ['SFFloat', INIT, 1],
    solid: ['SFBool', INIT, false],
    startAngle: ['SFFloat', INIT, 0],
  },
  // X3DGeometryNode: the arc closed to a filled shape. PIE joins the ends to the centre (steps - 1 triangles), CHORD joins them with a straight line (steps - 2), steps = max(4,
  // floor(sweep * 40 / 2pi)) points. Normals +z, texture coordinates mapped over the circle's square.
  geometry(g) {
    const r = Math.abs(g.f.radius), sw = BR.sweep(g.f.startAngle, g.f.endAngle), steps = Math.max(4, Math.floor(sw * BR.DIM2D / BR.TAU)), P = BR.arc(r, g.f.startAngle, sw, steps), xy = [];
    const pt = (i) => [P[i * 2], P[i * 2 + 1]];
    if (g.f.closureType === 'CHORD') for (let i = 1; i < steps - 1; i++) xy.push(...pt(0), ...pt(i), ...pt(i + 1));
    else for (let i = 0; i < steps - 1; i++) xy.push(0, 0, ...pt(i), ...pt(i + 1));
    return BR.fill2D(xy, r > 0 ? (x, y) => [0.5 + x / (2 * r), 0.5 + y / (2 * r)] : null);
  },
  changed(body, n, field) { if (field === 'radius' || field === 'startAngle' || field === 'endAngle' || field === 'closureType') body.regeo(n); },
});

/* AudioClip (Sound level 1), shared by the Babylon and the three.js bodies: it has no engine code. Who places it in space is the body's Sound node
   (x3d.threejs/bridge/src/nodes/Sound.js, x3d.webgpu/bridge/src/body-sound.js). */
{
  const BR = R.bridge;
  /* AudioClip: the first url that decodes is held as an AudioBuffer and played by a buffer source from startTime to stopTime (the clock is BR.td, the one the other sound sources use), again
     and again with loop, at pitch times the recorded speed; duration_changed is the length in seconds (-1 until it is known). gain is the source's level (X3D 4.0). */
  BR.node('AudioClip', {
    extend: { AudioClip: { enabled: ['SFBool', IO, true], gain: ['SFFloat', IO, 1], pauseTime: ['SFTime', IO, 0], resumeTime: ['SFTime', IO, 0], isPaused: ['SFBool', OUT, false], elapsedTime: ['SFTime', OUT, 0],
                           duration_changed: ['SFTime', OUT, -1], load: ['SFBool', IO, true] } },
    init: BR.snd.init, receive: BR.snd.receive,
    tick(n, now) {
      let what = BR.td.tick(n, now); const au = n._au, C = BR.clip; if (!au) return; const st = BR.td.state(n);
      if (!what && BR.clip.autostart(n, st)) { st.auto = true; st.t0 = now; st.pausedAcc = 0; BR.fire(n, 'isActive', true); BR.fire(n, 'elapsedTime', 0); what = 'start'; }
      if (what === 'start') { st.pos = 0; C.play(n, 0); } else if (what === 'pause') { st.pos = C.pos(n); C.halt(n); } else if (what === 'resume') C.play(n, st.pos || 0); else if (what === 'stop') C.halt(n);
      else if (n.f.isActive && n._ended) { n._ended = false; BR.td.end(n, now); C.halt(n); }
    },
  });
  BR.clip = {
    /* 19775-1 8.2: a looping clip whose startTime and stopTime are left at 0 is active from the moment the world loads, once. BR.td only starts on a startTime above 0. */
    autostart: (n, st) => { const f = n.f; return !f.isActive && !st.auto && f.enabled !== false && !!f.loop && f.startTime <= 0 && f.stopTime <= 0 && !!(f.url && f.url.length); },
    async load(n) {
      const au = n._au, urls = (n.f.url || []).slice(), key = JSON.stringify(urls); if (!au || au._url === key) return; au._url = key; let b = null;
      for (const u of urls) { try { const r = await fetch(BR.resolveUrl(u)); b = await au.c.decodeAudioData(await r.arrayBuffer()); break; } catch (e) { /* the next url */ } }
      if (au._url !== key) return;   // the url changed while this one was loading
      au.buf = b; BR.fire(n, 'duration_changed', b ? b.duration : -1); if (b && n.f.isActive && !au.src) BR.clip.play(n, 0);
    },
    play(n, at) {
      const au = n._au, f = n.f; if (!au) return; BR.clip.halt(n); if (!au.buf) return;
      const s = au.c.createBufferSource(), rate = f.pitch > 0 ? f.pitch : 1; s.buffer = au.buf; s.loop = !!f.loop; s.playbackRate.value = rate; s.connect(au.out);
      s.onended = () => { if (au.src === s) { au.src = null; n._ended = true; } };
      au.t0 = au.c.currentTime - at / rate; au.src = s; s.start(0, at % au.buf.duration);
    },
    halt(n) { const au = n._au; if (au && au.src) { const s = au.src; au.src = null; s.onended = null; try { s.stop(); s.disconnect(); } catch (e) { /* not started */ } } },
    pos: (n) => { const au = n._au; return au && au.src ? (au.c.currentTime - au.t0) * (n.f.pitch > 0 ? n.f.pitch : 1) : 0; },
  };
  BR.snd.types.AudioClip = {
    source: true,
    apply(n) { const au = n._au, f = n.f; if (!au) return; au.out.gain.value = f.gain; if (f.load !== false) BR.clip.load(n); if (au.src) { au.src.playbackRate.value = f.pitch > 0 ? f.pitch : 1; au.src.loop = !!f.loop; } },
  };
}

/* AudioDestination (Sound level 2): AudioDestination node represents the final audio destination and is what user ultimately hears, typically from the speakers of user device.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('AudioDestination', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    isActive: ['SFBool', OUT, false],
    maxChannelCount: ['SFInt32', IO, 2],
    mediaDeviceID: ['SFString', IO, ""],
    metadata: ['SFNode', IO, null],
  },
  /* Where a Sound graph ends: its children feed a gain stage that goes to the page's audio output. enabled = false blocks the signal (the other Sound nodes pass it through); isActive follows enabled.
     maxChannelCount is what the audio device reports. mediaDeviceID picks the output device the way X_ITE 16.6.0 does: the signal goes through a media stream into an Audio element whose sinkId is the
     device (setSinkId); an empty id is the default output and uses the context's own destination. A device that does not exist (or no setSinkId in the browser) writes the error to the console and the
     signal stays on the default output. */
  init: BR.snd.init,
  receive(n, field, v) {
    if (field === 'maxChannelCount') return true;
    if (field === 'mediaDeviceID') BR.audioDest.route(n, String(v || ''));
    return BR.snd.receive(n, field, v);
  },
});

BR.audioDest = {
  route(n, id) {
    const au = n._au; if (!au) return;
    const c = au.c, off = (a, b) => { try { a.disconnect(b); } catch (e) { /* it was not connected */ } };
    if (id === '' || typeof Audio === 'undefined' || !c.createMediaStreamDestination) {          // the default output
      if (au.ms) { off(au.out, au.ms); au.ms = null; }
      if (au.el) { au.el.pause(); au.el.srcObject = null; au.el = null; }
      off(au.out, c.destination); au.out.connect(c.destination); return;
    }
    if (!au.ms) { au.ms = c.createMediaStreamDestination(); au.el = new Audio(); au.el.srcObject = au.ms.stream; }
    const el = au.el; off(au.out, c.destination); au.out.connect(au.ms);
    const done = (el.sinkId === id || !el.setSinkId ? Promise.resolve() : el.setSinkId(id)).then(() => el.play());
    done.catch((e) => { console.error(e && e.message ? e.message : e); if (au.el === el) { off(au.out, au.ms); au.out.connect(c.destination); au.failed = id; } });
    au.sinkTry = id;
  },
};

BR.snd.types.AudioDestination = {
  dest: true,
  make(c, n) { n.f.maxChannelCount = c.destination.maxChannelCount; if (n.f.mediaDeviceID) Promise.resolve().then(() => BR.audioDest.route(n, String(n.f.mediaDeviceID))); return null; },
};

/* BallJoint (RigidBodyPhysics level 2): BallJoint represents an unconstrained joint between two bodies that pivot about a common anchor point.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('BallJoint', {
  component: 'RigidBodyPhysics', level: 2,
  container: 'joints',
  defs: {
    anchorPoint: ['SFVec3f', IO, [0, 0, 0]],
    body1: ['SFNode', IO, null],
    body1AnchorPoint: ['SFVec3f', OUT, [0, 0, 0]],
    body2: ['SFNode', IO, null],
    body2AnchorPoint: ['SFVec3f', OUT, [0, 0, 0]],
    forceOutput: ['MFString', IO, ["NONE"]],
    metadata: ['SFNode', IO, null],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* BiquadFilter (Sound level 2): BiquadFilter node is an AudioNode processor implementing common low-order filters.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('BiquadFilter', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    detune: ['SFFloat', IO, 0],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    frequency: ['SFFloat', IO, 350],
    gain: ['SFFloat', IO, 1],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    pauseTime: ['SFTime', IO, 0],
    qualityFactor: ['SFFloat', IO, 1],
    resumeTime: ['SFTime', IO, 0],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
    tailTime: ['SFTime', IO, 0],
    type: ['SFString', IO, "LOWPASS"],
  },
  /* A filter: lowpass by default, frequency 350 Hz, Q 1. type is one of the eight Web Audio filter types (anything else reads as lowpass), frequency is held at 0 or more, qualityFactor to
     0.0001..1000, detune in cents. The clock fields start and stop the node as for every time dependent node. */
  init: BR.snd.init,
  receive: BR.snd.receive,
  tick(n, now) { BR.td.tick(n, now); },
});

BR.snd.types.BiquadFilter = {
  TYPES: { LOWPASS: 'lowpass', HIGHPASS: 'highpass', BANDPASS: 'bandpass', LOWSHELF: 'lowshelf', HIGHSHELF: 'highshelf', PEAKING: 'peaking', NOTCH: 'notch', ALLPASS: 'allpass' },
  make: (c) => c.createBiquadFilter(),
  apply(n) {
    const b = n._au.proc, f = n.f; if (!b) return;
    b.detune.value = f.detune; b.type = BR.snd.types.BiquadFilter.TYPES[f.type] || 'lowpass';
    b.frequency.value = Math.max(f.frequency, 0); b.Q.value = BR.snd.clamp(f.qualityFactor, 0.0001, 1000);
  },
};

/* BlendedVolumeStyle (VolumeRendering level 3): BlendedVolumeStyle combines rendering of two voxel data sets into one by blending voxel values.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('BlendedVolumeStyle', {
  component: 'VolumeRendering', level: 3,
  container: 'renderStyle',
  defs: {
    enabled: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    renderStyle: ['SFNode', IO, null],
    voxels: ['SFNode', IO, null],
    weightConstant1: ['SFFloat', IO, 0.5],
    weightConstant2: ['SFFloat', IO, 0.5],
    weightFunction1: ['SFString', IO, "CONSTANT"],
    weightFunction2: ['SFString', IO, "CONSTANT"],
    weightTransferFunction1: ['SFNode', IO, null],
    weightTransferFunction2: ['SFNode', IO, null],
  },
  changed(body, n) { BR.volr.touch(body, n); },
});

/* X_ITE 16.6.0: a sample becomes clamp(c * w1 + b * w2, 0, 1) over all four channels (alpha too), c = what the chain holds now (the default ramp's (r, r, r, r) for a lone Blended) and b the second
   volume at the same normalised position, sent through the default ramp (so only its red channel counts) and then through the nested renderStyle (which sees the SECOND volume as its voxels). The weights:
   CONSTANT the constant, ALPHA1 / ONE_MINUS_ALPHA1 the alpha of the first (the primary) volume and ALPHA2 / ONE_MINUS_ALPHA2 the alpha of the second (the schema's names), ALPHA0 and ONE_MINUS_ALPHA0 as
   aliases of the first (the names X_ITE really implements); TABLE reads weightTransferFunctionN at (alpha of the first, alpha of the second), its first channel. Any other word is CONSTANT. Without
   voxels (or enabled false) the node is a pass-through and its renderStyle is ignored.
   Deliberate differences: X_ITE's ALPHA1 and ONE_MINUS_ALPHA1 produce a shader that does not compile (a stray space), so the whole volume vanishes, and ALPHA2 is silently CONSTANT; two Blended nodes in
   one volume are a GLSL redefinition there and draw nothing. The bridge honours the schema names and any number of Blended nodes. */
(BR.volr ||= { styles: {} }).styles.BlendedVolumeStyle = (n, C) => {
  const f = n.f; if (f.enabled === false || !f.voxels || !BR.volr.is3D(f.voxels)) return null;
  const id = C.id, v2 = C.tex('v2_' + id, f.voxels, 3), vx = 'vox_' + id;
  const nest = f.renderStyle && BR.volr.composable.has(f.renderStyle.type) && BR.volr.styles[f.renderStyle.type] ? C.sub(f.renderStyle, { vox: vx, vol: v2 }) : null;
  const wf = (k) => {
    const fn = String(f['weightFunction' + k]), con = C.fl(f['weightConstant' + k]);
    switch (fn) {
      case 'ALPHA0': case 'ALPHA1': return 'c.a';
      case 'ONE_MINUS_ALPHA0': case 'ONE_MINUS_ALPHA1': return '(1.0 - c.a)';
      case 'ALPHA2': return 'b.a';
      case 'ONE_MINUS_ALPHA2': return '(1.0 - b.a)';
      case 'TABLE': { const t = f['weightTransferFunction' + k]; if (t && t.type === 'PixelTexture') { const s = C.tex('wt' + k + '_' + id, t, 2); return `textureSampleLevel(${s}, ${s}Sampler, vec2f(c.a, b.a), 0.0).r`; } return con; }
      default: return con;
    }
  };
  return { name: 'st_' + id, lights: !!(nest && nest.lights), fn: `fn ${vx}(tc: vec3f) -> vec4f { return textureSampleLevel(${v2}, ${v2}Sampler, tc, 0.0); }
fn st_${id}(c: vec4f, tc: vec3f, vp: vec3f) -> vec4f {
  var b = defMap(${vx}(tc));
  ${nest ? `b = ${nest.name}(b, tc, vp);` : ''}
  let w1 = ${wf(1)};
  let w2 = ${wf(2)};
  return clamp(c * w1 + b * w2, vec4f(0.0), vec4f(1.0));
}` };
};

/* BooleanToggle (EventUtilities level 1): BooleanToggle maintains state and negates output when a true input is provided.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('BooleanToggle', {
  component: 'EventUtilities', level: 1,
  container: 'children',
  defs: {
    metadata: ['SFNode', IO, null],
    set_boolean: ['SFBool', IN, false],
    toggle: ['SFBool', IO, false],
  },
  // EventUtilities: a true set_boolean negates the stored value and sends it; a false set_boolean does nothing
  receive(n, field, v) {
    if (field !== 'set_boolean') return false;
    if (v) { n.f.toggle = !n.f.toggle; events.emit(n, 'toggle', n.f.toggle); }
    return true;
  },
});

/* BooleanTrigger (EventUtilities level 1): BooleanTrigger converts time events to boolean true events.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('BooleanTrigger', {
  component: 'EventUtilities', level: 1,
  container: 'children',
  defs: {
    metadata: ['SFNode', IO, null],
    set_triggerTime: ['SFTime', IN, 0],
    triggerTrue: ['SFBool', OUT, false],
  },
  // EventUtilities: any set_triggerTime event sends triggerTrue = TRUE
  receive(n, field, v) {
    if (field !== 'set_triggerTime') return false;
    n.f.triggerTrue = true; events.emit(n, 'triggerTrue', true);
    return true;
  },
});

/* BoundaryEnhancementVolumeStyle (VolumeRendering level 2): BoundaryEnhancementVolumeStyle provides boundary enhancement for the volume rendering style.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('BoundaryEnhancementVolumeStyle', {
  component: 'VolumeRendering', level: 2,
  container: 'renderStyle',
  defs: {
    boundaryOpacity: ['SFFloat', IO, 0.9],
    enabled: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    opacityFactor: ['SFFloat', IO, 2],
    retainedOpacity: ['SFFloat', IO, 0.2],
  },
  changed(body, n) { BR.volr.touch(body, n); },
});

/* X_ITE 16.6.0: not a gradient magnitude: f = |voxel(r) - voxel(r + one voxel)| along the third texture axis of the red channel only, alpha times (retainedOpacity + boundaryOpacity f^opacityFactor),
   colour untouched. A constant volume stays visible at retainedOpacity times its alpha. */
(BR.volr ||= { styles: {} }).styles.BoundaryEnhancementVolumeStyle = (n, C) => {
  if (n.f.enabled === false) return null;
  const id = C.id;
  return { name: 'st_' + id, fn: `fn st_${id}(c: vec4f, tc: vec3f, vp: vec3f) -> vec4f {
  let o = 1.0 / f32(textureDimensions(${C.vol}, 0).z);
  let f = abs(${C.vox}(tc).r - ${C.vox}(tc + vec3f(0.0, 0.0, o)).r);
  return vec4f(c.rgb, c.a * (${C.fl(n.f.retainedOpacity)} + ${C.fl(n.f.boundaryOpacity)} * pow(f, ${C.fl(n.f.opacityFactor)})));
}` };
};

/* BoundedPhysicsModel (ParticleSystems level 2): BoundedPhysicsModel provides user-defined geometrical boundaries for particle motion.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('BoundedPhysicsModel', {
  component: 'ParticleSystems', level: 2,
  container: 'physics',
  defs: {
    enabled: ['SFBool', IO, true],
    geometry: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* BufferAudioSource (Sound level 2): BufferAudioSource node represents a memory-resident audio asset that can contain one or more channels.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('BufferAudioSource', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    autoRefresh: ['SFTime', IO, 0],
    autoRefreshTimeLimit: ['SFTime', IO, 3600],
    buffer: ['MFFloat', IO, []],
    bufferDuration: ['SFTime', IO, 0],
    bufferlength: ['SFInt32', OUT, 0],
    bufferLength: ['SFInt32', IO, 0],
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    description: ['SFString', IO, ""],
    detune: ['SFFloat', IO, 0],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    length: ['SFInt32', OUT, 0],
    load: ['SFBool', IO, true],
    loop: ['SFBool', IO, false],
    loopEnd: ['SFFloat', IO, 0],
    loopStart: ['SFFloat', IO, 0],
    metadata: ['SFNode', IO, null],
    numberOfChannels: ['SFInt32', IO, 0],
    pauseTime: ['SFTime', IO, 0],
    playbackRate: ['SFFloat', IO, 1],
    resumeTime: ['SFTime', IO, 0],
    sampleRate: ['SFFloat', IO, 0],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
    url: ['MFString', IO, []],
  },
  /* A sound held in memory: numberOfChannels (1..32) x bufferlength samples of buffer, channel after channel, at sampleRate (3000..768000). With load = TRUE (the default) the sound comes from url
     instead (fetched and decoded; the four values and bufferDuration are then filled in). bufferDuration is bufferLength / sampleRate in seconds, -1 while there is no buffer. Plays from startTime,
     stops at stopTime or when it runs out (unless loop), pauses and resumes like the other time dependent nodes (a Web Audio buffer source cannot pause, so pausing stops it and resuming starts
     again at the paused position). detune, playbackRate, loopStart and loopEnd go to the playing source. The UOM and the XSD call the length field bufferlength and make it output only; X_ITE
     16.6.0 has bufferLength, input output. Both exist here. */
  init(n, w) { BR.snd.init(n, w); n.f.bufferDuration = -1; },
  receive: BR.snd.receive,
  tick(n, now) {
    const what = BR.td.tick(n, now), au = n._au; if (!au) return;
    const st = BR.td.state(n);
    if (what === 'start') { st.pos = 0; BR.buf.play(n, 0); }
    else if (what === 'pause') { st.pos = BR.buf.pos(n); BR.buf.halt(n); }
    else if (what === 'resume') BR.buf.play(n, st.pos || 0);
    else if (what === 'stop') BR.buf.halt(n);
    else if (n.f.isActive && n._ended) { n._ended = false; BR.td.end(n, now); BR.buf.halt(n); }
  },
});

BR.buf = {
  make(n) {                                       // the AudioBuffer from the node's own samples
    const au = n._au, f = n.f; if (!au) return;
    if (f.load) { if (f.url && f.url.length && !n._loading) BR.buf.load(n); return; }
    const ch = BR.snd.clamp(f.numberOfChannels | 0, 1, 32), rate = BR.snd.clamp(f.sampleRate || 0, 3000, 768000), len = Math.max(f.bufferLength | 0, 0);
    if (!len) { au.buf = null; f.bufferDuration = -1; BR.fire(n, 'bufferDuration', -1); return; }
    const b = au.c.createBuffer(ch, len, rate), s = f.buffer || [];
    if (s.length >= len * ch) for (let i = 0; i < ch; i++) b.copyToChannel(Float32Array.from(s.slice(i * len, (i + 1) * len)), i);
    au.buf = b; BR.fire(n, 'bufferDuration', len / rate);
  },
  async load(n) {                                 // load = TRUE: fetch the first url that decodes
    const au = n._au; n._loading = true;
    try {
      for (const u of n.f.url) {
        try { const r = await fetch(BR.resolveUrl(u)); au.buf = await au.c.decodeAudioData(await r.arrayBuffer()); break; } catch (e) { /* next url */ }
      }
      const b = au.buf; if (!b) return;
      const d = new Float32Array(b.length * b.numberOfChannels); for (let i = 0; i < b.numberOfChannels; i++) d.set(b.getChannelData(i), i * b.length);
      n.f.load = true; BR.fire(n, 'numberOfChannels', b.numberOfChannels); BR.fire(n, 'sampleRate', b.sampleRate); BR.fire(n, 'bufferLength', b.length); BR.fire(n, 'buffer', Array.from(d)); BR.fire(n, 'bufferDuration', b.duration);
    } finally { n._loading = false; }
  },
  play(n, at) {
    const au = n._au; if (!au || !au.buf) return; BR.buf.halt(n);
    const s = au.c.createBufferSource(), f = n.f; s.buffer = au.buf; s.loop = !!f.loop; s.loopStart = Math.max(f.loopStart || 0, 0); s.loopEnd = Math.max(f.loopEnd || 0, 0);
    s.playbackRate.value = f.playbackRate; s.detune.value = f.detune || 0; s.connect(au.out);
    s.onended = () => { if (au.src === s) { au.src = null; n._ended = true; } };
    au.t0 = au.c.currentTime - at / (f.playbackRate || 1); au.src = s; s.start(0, at % au.buf.duration);
  },
  halt(n) { const au = n._au; if (au && au.src) { const s = au.src; au.src = null; s.onended = null; try { s.stop(); } catch (e) { /* not started */ } } },
  pos: (n) => { const au = n._au; return au && au.src ? (au.c.currentTime - au.t0) * (n.f.playbackRate || 1) : 0; },
};
BR.snd.types.BufferAudioSource = {
  source: true,
  apply(n, field) {
    const f = n.f, au = n._au; if (!au) return;
    au.out.gain.value = f.gain;
    if (field === null || ['load', 'url', 'numberOfChannels', 'sampleRate', 'bufferLength', 'buffer'].includes(field)) BR.buf.make(n);
    if (au.src) { au.src.playbackRate.value = f.playbackRate; au.src.detune.value = f.detune || 0; au.src.loop = !!f.loop; au.src.loopStart = Math.max(f.loopStart || 0, 0); au.src.loopEnd = Math.max(f.loopEnd || 0, 0); }
  },
};

/* CADAssembly (CADGeometry level 2): CADAssembly holds a set of Computer-Aided Design (CAD) assemblies or parts grouped together.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CADAssembly', {
  component: 'CADGeometry', level: 2,
  container: 'children',
  defs: {
    addChildren: ['MFNode', IN, []],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    children: ['MFNode', IO, []],
    metadata: ['SFNode', IO, null],
    name: ['SFString', IO, ""],
    removeChildren: ['MFNode', IN, []],
    visible: ['SFBool', IO, true],
  },
  // X3DProductStructureChildNode grouping: a Group with a name (the assembly of CAD parts and sub-assemblies). `visible` hides the subtree; addChildren / removeChildren work as on Group.
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  build(body, n, parent, chain) { return body.buildGroup(n, parent, chain); },
  changed(body, n, field) {
    const r = body.rec.get(n.id); if (!r) return;
    if (field === 'children') body.rebuildGroup(n); else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false);
  },
});

/* CADFace (CADGeometry level 2): CADFace holds geometry representing one face in a Computer-Aided Design (CAD) CADPart.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CADFace', {
  component: 'CADGeometry', level: 2,
  container: 'children',
  defs: {
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    metadata: ['SFNode', IO, null],
    name: ['SFString', IO, ""],
    shape: ['SFNode', IO, null],
    visible: ['SFBool', IO, true],
  },
  // X3DProductStructureChildNode + X3DBoundedObject: one face of a part. Its `shape` (Shape, LOD or Transform) is drawn; `visible` hides it. A CADFace without a shape draws nothing.
  build(body, n, parent, chain) {
    const tn = new BABYLON.TransformNode(n.def || 'CADFace', body.scene); tn.parent = parent;
    const r = { node: n, tn, kids: [], chain: [n, ...chain] }; body.rec.set(n.id, r);
    if (n.f.shape) r.kids.push(body.build(n.f.shape, tn, r.chain));
    if (n.f.visible === false) tn.setEnabled(false);
    return r;
  },
  changed(body, n, field) {
    const r = body.rec.get(n.id); if (!r) return;
    if (field === 'visible') r.tn.setEnabled(n.f.visible !== false);
    else if (field === 'shape') { for (const k of r.kids) body.disposeRec(k); r.kids = []; if (n.f.shape) r.kids.push(body.build(n.f.shape, r.tn, r.chain)); }
  },
});

/* CADLayer (CADGeometry level 2): CADLayer nodes define a hierarchy that shows layer structure for a Computer-Aided Design (CAD) model.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CADLayer', {
  component: 'CADGeometry', level: 2,
  container: 'children',
  defs: {
    addChildren: ['MFNode', IN, []],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    children: ['MFNode', IO, []],
    metadata: ['SFNode', IO, null],
    name: ['SFString', IO, ""],
    removeChildren: ['MFNode', IN, []],
    visible: ['SFBool', IO, true],
  },
  // X3DProductStructureChildNode grouping: a layer of the CAD model (CADAssembly, CADPart and shapes inside); `visible` shows or hides the layer's content, as a Group's does.
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  build(body, n, parent, chain) { return body.buildGroup(n, parent, chain); },
  changed(body, n, field) {
    const r = body.rec.get(n.id); if (!r) return;
    if (field === 'children') body.rebuildGroup(n); else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false);
  },
});

/* CADPart (CADGeometry level 2): CADPart is an atomic part that defines both coordinate-system location and the faces that constitute a part in a Computer-Aided Design (CAD) model.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CADPart', {
  component: 'CADGeometry', level: 2,
  container: 'children',
  defs: {
    addChildren: ['MFNode', IN, []],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    center: ['SFVec3f', IO, [0, 0, 0]],
    children: ['MFNode', IO, []],
    metadata: ['SFNode', IO, null],
    name: ['SFString', IO, ""],
    removeChildren: ['MFNode', IN, []],
    rotation: ['SFRotation', IO, [0, 0, 1, 0]],
    scale: ['SFVec3f', IO, [1, 1, 1]],
    scaleOrientation: ['SFRotation', IO, [0, 0, 1, 0]],
    translation: ['SFVec3f', IO, [0, 0, 0]],
    visible: ['SFBool', IO, true],
  },
  // X3DProductStructureChildNode + Transform fields: the part is a Transform (T C R SR S -SR -C) with a name; the body's applyTransform reads the fields as it does for Transform.
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  build(body, n, parent, chain) {
    const r = body.buildGroup(n, parent, chain); body.applyTransform(n, r.tn); return r;
  },
  changed(body, n, field) {
    const r = body.rec.get(n.id); if (!r) return;
    if (field === 'children') body.rebuildGroup(n); else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false);
    else if (['translation', 'rotation', 'scale', 'scaleOrientation', 'center'].includes(field)) body.applyTransform(n, r.tn);
  },
});

/* CartoonVolumeStyle (VolumeRendering level 3): CartoonVolumeStyle generates cartoon-style non-photorealistic rendering of associated volumetric data.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CartoonVolumeStyle', {
  component: 'VolumeRendering', level: 3,
  container: 'renderStyle',
  defs: {
    colorSteps: ['SFInt32', IO, 4],
    enabled: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    orthogonalColor: ['SFColorRGBA', IO, [1, 1, 1, 1]],
    parallelColor: ['SFColorRGBA', IO, [0, 0, 0, 1]],
    surfaceNormals: ['SFNode', IO, null],
  },
  changed(body, n) { BR.volr.touch(body, n); },
});

/* X_ITE 16.6.0: the angle between the normal and the direction from the eye to the sample picks one of colorSteps bands, and the colour is orthogonalColor to parallelColor mixed in HSV with
   t = cos(band * 90 degrees / (colorSteps - 1)). The angle is measured against +vertex (the direction eye to sample), where ShadedVolumeStyle uses -vertex, so a surface whose normal points
   away from the eye (the far side of a solid) draws and the near side is dropped: replicated on purpose. Alpha comes from the voxel. */
(BR.volr ||= { styles: {} }).styles.CartoonVolumeStyle = (n, C) => {
  if (n.f.enabled === false) return null;
  const id = C.id, sn = n.f.surfaceNormals && BR.volr.is3D(n.f.surfaceNormals) ? C.tex('sn_' + id, n.f.surfaceNormals, 3) : null, steps = Math.max(1, Math.min(64, n.f.colorSteps | 0));
  return { name: 'st_' + id, lib: [`${BR.volr.hsvLib}`], fn: `${C.normalFn(id, sn)}
fn st_${id}(c: vec4f, tc: vec3f, vp: vec3f) -> vec4f {
  let sn = nrm_${id}(tc);
  if (sn.w == 0.0) { return vec4f(0.0); }
  let steps = ${C.fl(steps)};
  let stp = 1.5707963267948966 / steps;
  let cosT = min(dot(sn.xyz, normalize(vp)), 1.0);
  if (cosT < 0.0) { return vec4f(0.0); }
  var mk = 1.0;
  if (steps > 1.0) { mk = steps / (steps - 1.0); }
  let k = min(floor(acos(cosT) / stp) * mk, steps);
  return vec4f(hsv2rgb(mixHsv(rgb2hsv(${C.v3(n.f.orthogonalColor || [1, 1, 1])}), rgb2hsv(${C.v3(n.f.parallelColor || [0, 0, 0])}), cos(k * stp))), c.a);
}` };
};

(BR.volr ||= { styles: {} }).hsvLib = '\nfn rgb2hsv(c: vec3f) -> vec3f {\n  let mx = max(c.r, max(c.g, c.b));\n  let mn = min(c.r, min(c.g, c.b));\n  let d = mx - mn;\n  var h = 0.0;\n  if (d != 0.0) {\n    if (mx == c.r) { h = (c.g - c.b) / d; } else if (mx == c.g) { h = 2.0 + (c.b - c.r) / d; } else { h = 4.0 + (c.r - c.g) / d; }\n    h = h * 1.0471975511965976;\n    if (h < 0.0) { h = h + 6.283185307179586; }\n  }\n  var s = 0.0;\n  if (mx != 0.0) { s = d / mx; }\n  return vec3f(h, s, mx);\n}\nfn hsv2rgb(c: vec3f) -> vec3f {\n  let s = clamp(c.y, 0.0, 1.0);\n  let v = clamp(c.z, 0.0, 1.0);\n  if (s == 0.0) { return vec3f(v); }\n  let h6 = c.x * 3.0 / 3.141592653589793;\n  let i = floor(h6);\n  let f = h6 - i;\n  let p = v * (1.0 - s);\n  let q = v * (1.0 - s * f);\n  let t = v * (1.0 - s * (1.0 - f));\n  let k = i32(i) % 6;\n  switch (k) {\n    case 0: { return vec3f(v, t, p); }\n    case 1: { return vec3f(q, v, p); }\n    case 2: { return vec3f(p, v, t); }\n    case 3: { return vec3f(p, q, v); }\n    case 4: { return vec3f(t, p, v); }\n    default: { return vec3f(v, p, q); }\n  }\n}\nfn mixHsv(a: vec3f, b: vec3f, t: f32) -> vec3f {\n  var ha = a.x;\n  var hb = b.x;\n  if (a.y == 0.0) { ha = hb; }\n  if (b.y == 0.0) { hb = ha; }\n  let range = abs(hb - ha);\n  var h = 0.0;\n  if (range <= 3.141592653589793) { h = mix(ha, hb, t); }\n  else {\n    let st = (6.283185307179586 - range) * t;\n    if (ha < hb) { h = ha - st; } else { h = ha + st; }\n    if (h < 0.0) { h = h + 6.283185307179586; }\n    if (h > 6.283185307179586) { h = h - 6.283185307179586; }\n  }\n  return vec3f(h, mix(a.y, b.y, t), mix(a.z, b.z, t));\n}';

/* ChannelMerger (Sound level 2): ChannelMerger unites different input channels into a single output channel.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ChannelMerger', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    metadata: ['SFNode', IO, null],
  },
  /* Joins its children into one multichannel signal: one input per child (1 to 32; a child past the 32nd is not connected), child i becomes channel i. While disabled there is no merger and the
     children pass straight through. */
  init: BR.snd.init,
  receive: BR.snd.receive,
});

BR.snd.types.ChannelMerger = { merge: true };

/* ChannelSelector (Sound level 2): ChannelSelector selects a single channel output from all input channels.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ChannelSelector', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    channelSelection: ['SFInt32', IO, 0],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    metadata: ['SFNode', IO, null],
  },
  /* Passes on one channel of its input: channelSelection 0 to 31 (held to that range) picks the output of a ChannelSplitter. */
  init: BR.snd.init,
  receive: BR.snd.receive,
});

BR.snd.types.ChannelSelector = {
  outPort: (n) => BR.snd.clamp(n.f.channelSelection | 0, 0, 31),
  apply(n) {                                      // a splitter with sel + 1 outputs; output sel goes on
    const au = n._au, sel = BR.snd.clamp(n.f.channelSelection | 0, 0, 31);
    if (!au.proc || au.proc.numberOfOutputs !== sel + 1) { if (au.proc) { try { au.proc.disconnect(); } catch (e) { /* none */ } } au.proc = au.c.createChannelSplitter(sel + 1); }
  },
};

/* ChannelSplitter (Sound level 2): ChannelSplitter separates the different channels of a single audio source into a set of monophonic output channels.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ChannelSplitter', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    metadata: ['SFNode', IO, null],
    outputs: ['MFNode', IO, []],
  },
  /* Sends the channels of its input to the nodes listed in outputs: channel i to output node i (the splitter has one output per listed node, 1 to 32). While disabled there is no splitter and
     the whole signal goes to every output node. */
  init: BR.snd.init,
  receive: BR.snd.receive,
});

BR.snd.types.ChannelSplitter = {
  wireOut(n) {
    const au = n._au, en = n.f.enabled !== false; if (!au) return;
    for (const o of au._outs || []) { try { au.out.disconnect(o._au.in); } catch (e) { /* not connected */ } }
    if (au.proc) { try { au.out.disconnect(au.proc); au.proc.disconnect(); } catch (e) { /* none */ } }
    const outs = (n.f.outputs || []).filter((o) => o && o._au && !BR.snd.types[o.type].source && !BR.snd.types[o.type].dest);
    au._outs = outs;
    if (!en) { au.proc = null; for (const o of outs) au.out.connect(o._au.in); return; }
    const num = BR.snd.clamp(outs.length, 1, 32);
    if (!au.proc || au.proc.numberOfOutputs !== num) au.proc = au.c.createChannelSplitter(num);
    au.out.connect(au.proc); outs.slice(0, 32).forEach((o, i) => au.proc.connect(o._au.in, i));
  },
};

/* Circle2D (Geometry2D level 2): Circle2D is a geometry node that defines a linear X-Y circle with center (0,0) in X-Y plane.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Circle2D', {
  component: 'Geometry2D', level: 2,
  container: 'geometry',
  defs: {
    metadata: ['SFNode', IO, null],
    radius: ['SFFloat', INIT, 1],
  },
  // X3DLineGeometryNode: an outline of radius `radius`, 40 segments, in the z=0 plane.
  lines(g) {
    const N = BR.DIM2D, r = Math.abs(g.f.radius), pt = BR.arc(r, 0, BR.TAU * (N - 1) / N, N), ci = [];
    for (let i = 0; i <= N; i++) ci.push(i % N); ci.push(-1);
    return { coord: BR.pt3(pt), coordIndex: Int32Array.from(ci) };
  },
  changed(body, n, field) { if (field === 'radius') body.regeo(n); },
});

/* CollidableOffset (RigidBodyPhysics level 1): CollidableOffset repositions geometry relative to center of owning body.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CollidableOffset', {
  component: 'RigidBodyPhysics', level: 1,
  container: 'children',
  defs: {
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    collidable: ['SFNode', INIT, null],
    enabled: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    rotation: ['SFRotation', IO, [0, 0, 1, 0]],
    translation: ['SFVec3f', IO, [0, 0, 0]],
    visible: ['SFBool', IO, true],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* CollidableShape (RigidBodyPhysics level 1): CollidableShape connects the collision detection system, the rigid body model, and the renderable scene graph.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CollidableShape', {
  component: 'RigidBodyPhysics', level: 1,
  container: 'children',
  defs: {
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    enabled: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    rotation: ['SFRotation', IO, [0, 0, 1, 0]],
    shape: ['SFNode', INIT, null],
    translation: ['SFVec3f', IO, [0, 0, 0]],
    visible: ['SFBool', IO, true],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* Collision (Navigation level 2): a Group that tells the browser whether the viewer may pass through its children. The hall port gave it the fields (the same as Group plus enabled and proxy).
   The bridge draws it as a Group, the proxy is never drawn, and navigation never collides here, so isActive and collideTime stay silent (X_ITE 16.6.0 raises them only when its navigation hits the group). */
BR.node('Collision', {
  component: 'Navigation', level: 2,
  container: 'children',
  build(body, n, parent, chain) { return body.buildGroup(n, parent, chain); },
  changed(body, n, field) { const r = body.rec.get(n.id); if (!r) return; if (field === 'children') body.rebuildGroup(n); else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false); },
});

/* CollisionCollection (RigidBodyPhysics level 1): CollisionCollection holds a collection of objects that can be managed as a single entity for resolution of inter-object collisions.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CollisionCollection', {
  component: 'RigidBodyPhysics', level: 1,
  container: 'collider',
  defs: {
    appliedParameters: ['MFString', IO, ["BOUNCE"]],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    bounce: ['SFFloat', IO, 0],
    collidables: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    frictionCoefficients: ['SFVec2f', IO, [0, 0]],
    metadata: ['SFNode', IO, null],
    minBounceSpeed: ['SFFloat', IO, 0.1],
    slipFactors: ['SFVec2f', IO, [0, 0]],
    softnessConstantForceMix: ['SFFloat', IO, 0.0001],
    softnessErrorCorrection: ['SFFloat', IO, 0.8],
    surfaceSpeed: ['SFVec2f', IO, [0, 0]],
    visible: ['SFBool', IO, true],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* CollisionSensor (RigidBodyPhysics level 1): CollisionSensor generates collision-detection events.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CollisionSensor', {
  component: 'RigidBodyPhysics', level: 1,
  container: 'children',
  defs: {
    collider: ['SFNode', IO, null],
    contacts: ['MFNode', OUT, []],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    intersections: ['MFNode', OUT, []],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
  },
  /* Reads the contacts the physics world left after its last sub-step (BR.phys, RigidBodyCollection.js) once per timestamp. A contact counts when at least one of its two bodies owns a collidable that
     the sensor's OWN collider lists (CollisionSpaces flattened; the world's collider is another job). Only the top-level geometry of a body is a collidable here (list the CollidableOffset, not what it
     holds), and a body with several listed collidables is named by the last one. Touching or penetrating contacts only (the bridge world makes a contact from depth 0). Events, as in X_ITE 16.6.0:
     isActive when it changes; then `intersections` (the listed collidables that took part) and `contacts` (Contact nodes of a pool, the same objects overwritten every frame) on EVERY frame while a
     contact exists; neither is ever cleared, so after the touch ends they keep their last value. `enabled` is read only at load and when `collider` is written (a later change does nothing): X_ITE's
     quirk, copied. A Contact carries the sensor collider's material (appliedParameters, bounce, minBounceSpeed, frictionCoefficients, surfaceSpeed, softness*, slipFactors as slipCoefficients), the
     contact point, the unit normal (pointing from the second body to the first) and the depth; body1, body2, geometry1 and geometry2 are the pair (null in X_ITE, a typo there). */
  init(n, w) { n._w = w; n._pool = []; n._live = n.f.enabled !== false && !!n.f.collider; },
  receive(n, field, v) { if (field === 'collider') n._live = n.f.enabled !== false && !!v && v.type === 'CollisionCollection'; return false; },
  tick(n, now) {
    const col = n.f.collider, w = n._w; if (!n._live || !col || !w) return;
    const listed = BR.phys.flatten(col.f.collidables), sts = w.nodes.filter((x) => x.type === 'RigidBodyCollection' && x._ph).map((x) => x._ph);
    const idx = new Map();                                                    // body -> the last listed collidable it owns
    for (const c of listed) for (const st of sts) for (const B of st.all) if (B.shapes.some((s) => s.root === c)) idx.set(B, c);
    const hits = [], seen = new Set();
    for (const st of sts) for (const c of st.last || []) {
      if (!(c.depth >= 0) || !(idx.has(c.ba) || idx.has(c.bb))) continue;
      hits.push(c); for (const B of [c.ba, c.bb]) if (idx.has(B)) seen.add(idx.get(B));
    }
    const active = hits.length > 0;
    if (active !== !!n.f.isActive) BR.fire(n, 'isActive', active);
    if (!active) return;
    const f = col.f, pool = n._pool, out = [];
    hits.forEach((c, i) => {
      let k = pool[i];
      if (!k) {
        k = { type: 'Contact', def: null, f: {}, id: R.allocNodeId(), out: null };
        for (const [name, [, , d]] of Object.entries(R.DEFS.Contact)) k.f[name] = R.clone(d);
        w.nodes.push(k); pool[i] = k;
      }
      const sw = c.a !== c.ba;                                                // a, b follow the solver (a sphere-box pair may be swapped), ba, bb follow the pair of shapes
      const kf = k.f; kf.position = c.p.slice(); kf.contactNormal = [-c.n[0], -c.n[1], -c.n[2]]; kf.depth = c.depth;
      kf.appliedParameters = f.appliedParameters.slice(); kf.bounce = f.bounce; kf.minBounceSpeed = f.minBounceSpeed; kf.frictionCoefficients = f.frictionCoefficients.slice(); kf.surfaceSpeed = f.surfaceSpeed.slice();
      kf.slipCoefficients = f.slipFactors.slice(); kf.softnessConstantForceMix = f.softnessConstantForceMix; kf.softnessErrorCorrection = f.softnessErrorCorrection;
      kf.body1 = c.a.node; kf.body2 = c.b.node; kf.geometry1 = sw ? c.gb : c.ga; kf.geometry2 = sw ? c.ga : c.gb;
      out.push(k);
    });
    BR.fire(n, 'intersections', [...seen]); BR.fire(n, 'contacts', out);
  },
});

/* CollisionSpace (RigidBodyPhysics level 1): CollisionSpace holds collection of objects considered together for resolution of inter-object collisions.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CollisionSpace', {
  component: 'RigidBodyPhysics', level: 1,
  container: 'children',
  defs: {
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    collidables: ['MFNode', IO, []],
    enabled: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    useGeometry: ['SFBool', IO, false],
    visible: ['SFBool', IO, true],
  },
  // Only a list: a CollisionSensor flattens `collidables` through nested spaces (BR.phys.flatten, RigidBodyCollection.js) on every frame. X_ITE 16.6.0 never reads `enabled` or `useGeometry`, and the physics world
  // ignores a space in its own collider; the bridge copies that. No build.
});

/* ColorChaser (Followers level 1): ColorChaser generates a series of SFColor values that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ColorChaser', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    duration: ['SFTime', INIT, 1],
    initialDestination: ['SFColor', INIT, [0.8, 0.8, 0.8]],
    initialValue: ['SFColor', INIT, [0.8, 0.8, 0.8]],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    set_destination: ['SFColor', IN, [0, 0, 0]],
    set_value: ['SFColor', IN, [0, 0, 0]],
    value_changed: ['SFColor', OUT, [0, 0, 0]],
  },
  ...BR.chaserSpec(BR.TC),     // Followers: as ScalarChaser, followed in HSV
});

/* ColorDamper (Followers level 1): ColorDamper generates a series of RGB color values that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ColorDamper', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    initialDestination: ['SFColor', INIT, [0.8, 0.8, 0.8]],
    initialValue: ['SFColor', INIT, [0.8, 0.8, 0.8]],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    order: ['SFInt32', INIT, 3],
    set_destination: ['SFColor', IN, [0, 0, 0]],
    set_value: ['SFColor', IN, [0, 0, 0]],
    tau: ['SFTime', IO, 0.3],
    tolerance: ['SFFloat', IO, -1],
    value_changed: ['SFColor', OUT, [0, 0, 0]],
  },
  ...BR.damperSpec(BR.TC),     // Followers: as ScalarDamper, followed in HSV
});

/* ComposedTexture3D (Texturing3D level 1): ComposedTexture3D defines a 3D image-based texture map as a collection of 2D texture sources at various depths.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ComposedTexture3D', {
  component: 'Texturing3D', level: 1,
  container: 'texture',
  defs: {
    description: ['SFString', IO, ""],
    metadata: ['SFNode', IO, null],
    repeatR: ['SFBool', INIT, false],
    repeatS: ['SFBool', INIT, false],
    repeatT: ['SFBool', INIT, false],
    texture: ['MFNode', IO, []],
    textureProperties: ['SFNode', INIT, null],
  },
  /* The slices are the 2D textures of `texture` (ImageTexture or PixelTexture), in depth order, stacked into one Babylon RawTexture3D (BR.vol, body-br.js; slices of another size are resampled to the
     first slice's). Sampled by the (s, t, r) of the 3D / 4D texture coordinates, or at r = 0 by 2D coordinates (the first slice, as X_ITE 16.6.0 does). Nearest filtering by default. */
  build() { return null; },
  changed(body, n, field) { if (field === 'texture' || field === 'repeatS' || field === 'repeatT' || field === 'repeatR') BR.vol.reload(body, n); },
});

/* ComposedVolumeStyle (VolumeRendering level 3): ComposedVolumeStyle allows compositing multiple rendering styles into single rendering pass.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ComposedVolumeStyle', {
  component: 'VolumeRendering', level: 3,
  container: 'renderStyle',
  defs: {
    enabled: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    renderStyle: ['MFNode', IO, []],
  },
  changed(body, n) { BR.volr.touch(body, n); },
});

/* X_ITE 16.6.0: a chain, not a sum. Every child in list order gets the colour the one before returned and replaces it (the first gets the default ramp's (r, r, r, r)), so the last style that ignores
   its input wins and the order matters. Only composable styles are kept: a ProjectionVolumeStyle child is dropped, a disabled child contributes nothing, an empty or disabled Composed is a
   pass-through. Composed inside Composed works. */
(BR.volr ||= { styles: {} }).styles.ComposedVolumeStyle = (n, C) => {
  if (n.f.enabled === false) return null;
  const kids = (Array.isArray(n.f.renderStyle) ? n.f.renderStyle : n.f.renderStyle ? [n.f.renderStyle] : []).map((k) => C.sub(k)).filter(Boolean);
  if (!kids.length) return null;
  const id = C.id;
  return { name: 'st_' + id, lights: kids.some((k) => k.lights), fn: `fn st_${id}(c: vec4f, tc: vec3f, vp: vec3f) -> vec4f {
  var x = c;
${kids.map((k) => `  x = ${k.name}(x, tc, vp);`).join('\n')}
  return x;
}` };
};

/* Cone (Geometry3D level 2): the stock body drew Box, Cylinder, Sphere and the indexed sets only, so a Cone was skipped with a note. The reader already knows the node; this module gives it
   geometry (the kit draws it like a geometry set): a smooth side with the slope normal, a flat bottom disc, `side` and `bottom` switch the parts, 48 segments like the stock Cylinder.
   No field table: the reader's own. Apex at +y height/2, base at -y height/2 (19775-1 13.3.1). */
BR.node('Cone', {
  component: 'Geometry3D', level: 2,
  geometry(g) {
    const r = g.f.bottomRadius, h = g.f.height, N = 48, pos = [], nrm = [], uv = [], idx = [];
    const slope = Math.hypot(h, r) || 1, ny = r / slope, nr = h / slope;
    if (g.f.side !== false) {
      for (let i = 0; i <= N; i++) {
        const t = (i / N) * Math.PI * 2, x = Math.sin(t), z = Math.cos(t), tm = ((i + 0.5) / N) * Math.PI * 2;
        pos.push(0, h / 2, 0, x * r, -h / 2, z * r);                                    // apex copy (normal at the middle of the segment) and base rim
        nrm.push(nr * Math.sin(tm), ny, nr * Math.cos(tm), nr * x, ny, nr * z);
        uv.push(1 - (i + 0.5) / N, 1, 1 - i / N, 0);
      }
      for (let i = 0; i < N; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, b, d, a, d, c); }        // apex, rim i, rim i+1 counter-clockwise seen from outside
    }
    if (g.f.bottom !== false) {
      const base = pos.length / 3; pos.push(0, -h / 2, 0); nrm.push(0, -1, 0); uv.push(0.5, 0.5);
      for (let i = 0; i <= N; i++) { const t = (i / N) * Math.PI * 2, x = Math.sin(t), z = Math.cos(t); pos.push(x * r, -h / 2, z * r); nrm.push(0, -1, 0); uv.push(0.5 + x / 2, 0.5 - z / 2); }
      for (let i = 0; i < N; i++) idx.push(base, base + 2 + i, base + 1 + i);
    }
    return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), col: null, uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
  },
  changed(body, n, field) { if (['bottomRadius', 'height', 'side', 'bottom'].includes(field)) body.regeo(n); },
});

/* Contact (RigidBodyPhysics level 2): Contact nodes are produced as output events when two collidable objects or spaces make contact.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Contact', {
  component: 'RigidBodyPhysics', level: 2,
  container: 'contacts',
  defs: {
    appliedParameters: ['MFString', IO, ["BOUNCE"]],
    body1: ['SFNode', IO, null],
    body2: ['SFNode', IO, null],
    bounce: ['SFFloat', IO, 0],
    contactNormal: ['SFVec3f', IO, [0, 1, 0]],
    depth: ['SFFloat', IO, 0],
    frictionCoefficients: ['SFVec2f', IO, [0, 0]],
    frictionDirection: ['SFVec3f', IO, [0, 1, 0]],
    geometry1: ['SFNode', IO, null],
    geometry2: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    minBounceSpeed: ['SFFloat', IO, 0],
    position: ['SFVec3f', IO, [0, 0, 0]],
    slipCoefficients: ['SFVec2f', IO, [0, 0]],
    softnessConstantForceMix: ['SFFloat', IO, 0.0001],
    softnessErrorCorrection: ['SFFloat', IO, 0.8],
    surfaceSpeed: ['SFVec2f', IO, [0, 0]],
  },
  // A data node. The CollisionSensor fills a pool of these with the contacts it sees (CollisionSensor.js); a Contact written in a scene, or routed to set_contacts of a RigidBodyCollection, is held and
  // does nothing (X_ITE 16.6.0: the set_contacts handler is empty). Defaults as in X_ITE: appliedParameters BOUNCE, minBounceSpeed 0 (the CollisionCollection's is 0.1).
});

/* Contour2D (NURBS level 4): Contour2D groups a set of curve segments into a composite contour.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Contour2D', {
  component: 'NURBS', level: 4,
  container: 'trimmingContour',
  defs: {
    addChildren: ['MFNode', IN, []],
    children: ['MFNode', IO, []],
    metadata: ['SFNode', IO, null],
    removeChildren: ['MFNode', IN, []],
  },
  // A trimming contour (the hole or outer edge of a NurbsTrimmedSurface): the NurbsCurve2D and ContourPolyline2D children, in order, as one run of u-v points (BR.nurbs.contour; other
  // children stay in the list and are skipped). addChildren adds the nodes that are not in the list yet, removeChildren takes nodes out; the list is announced as children.
  // Nothing is drawn where it sits; the trimmed surface (a later batch) reads spec.contour(node).
  contour: (n) => BR.nurbs.contour(n),
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  changed(body, n) { BR.nurbs.redrawUsers(body, n); },
});

/* ContourPolyline2D (NURBS level 3): ContourPolyline2D defines a linear curve segment as part of a trimming contour in the u-v domain of a NURBS surface.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ContourPolyline2D', {
  component: 'NURBS', level: 3,
  container: 'children',
  defs: {
    controlPoint: ['MFVec2d', IO, []],
    metadata: ['SFNode', IO, null],
  },
  // A data node like NurbsCurve2D: the segment is the polyline through its control points (type 0 [x, y, ...], 1 [x, 0, y, ...], 2 [x, y, 0, ...]); a swung surface or a Contour2D reads it.
  tessellate: (n, type) => BR.nurbs.control2D(n, type),
  changed(body, n) { BR.nurbs.redrawUsers(body, n); },
});

/* Convolver (Sound level 2): Convolver performs a linear convolution on a given AudioBuffer, often used to achieve a reverberation effect.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Convolver', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    buffer: ['MFFloat', IO, []],
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    normalize: ['SFBool', IO, false],
    numberOfChannels: ['SFInt32', IO, 0],      // X_ITE 16.6.0 has it; the 4.0 UOM and XSD do not list it
    pauseTime: ['SFTime', IO, 0],
    resumeTime: ['SFTime', IO, 0],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
    tailTime: ['SFTime', IO, 0],
  },
  /* Convolution reverb: buffer holds the impulse response, numberOfChannels (1..32; Web Audio takes 1, 2 or 4) channels one after the other, at the audio context's own sample rate;
     normalize scales the response. Empty buffer = one silent sample. */
  init: BR.snd.init,
  receive: BR.snd.receive,
  tick(n, now) { BR.td.tick(n, now); },
});

BR.snd.types.Convolver = {
  make: (c) => c.createConvolver(),
  apply(n) {
    const au = n._au, f = n.f, v = au.proc; if (!v) return;
    const ch = BR.snd.clamp(f.numberOfChannels | 0, 1, 32), b = f.buffer || [], len = Math.max(Math.floor(b.length / ch), 1);
    try {
      const ab = au.c.createBuffer(ch, len, au.c.sampleRate);
      if (b.length >= len * ch) for (let i = 0; i < ch; i++) ab.copyToChannel(Float32Array.from(b.slice(i * len, (i + 1) * len)), i);
      v.buffer = ab;
    } catch (e) { /* Web Audio refuses 3 or more than 4 channels: the old response stays */ }
    v.normalize = !!f.normalize;
  },
};

/* CoordinateChaser (Followers level 1): CoordinateChaser generates a series of coordinate arrays that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CoordinateChaser', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    duration: ['SFTime', INIT, 1],
    initialDestination: ['MFVec3f', INIT, []],
    initialValue: ['MFVec3f', INIT, []],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    set_destination: ['MFVec3f', IN, []],
    set_value: ['MFVec3f', IN, []],
    value_changed: ['MFVec3f', OUT, []],
  },
  ...BR.chaserSpec(BR.TL(3)),  // Followers: as ScalarChaser, over a list of SFVec3f (followed as one flat array)
});

/* CoordinateDamper (Followers level 1): CoordinateDamper generates a series of coordinate arrays that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CoordinateDamper', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    initialDestination: ['MFVec3f', INIT, []],
    initialValue: ['MFVec3f', INIT, []],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    order: ['SFInt32', INIT, 3],
    set_destination: ['MFVec3f', IN, []],
    set_value: ['MFVec3f', IN, []],
    tau: ['SFTime', IO, 0.3],
    tolerance: ['SFFloat', IO, -1],
    value_changed: ['MFVec3f', OUT, []],
  },
  ...BR.damperSpec(BR.TL(3)),  // Followers: as ScalarDamper, over a list of SFVec3f
});

/* CoordinateDouble (Rendering level 1): CoordinateDouble builds geometry by defining a set of 3D coordinate (triplet) point values.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CoordinateDouble', {
  component: 'Rendering', level: 1,
  container: 'coord',
  defs: {
    metadata: ['SFNode', IO, null],
    point: ['MFVec3d', IO, []],
  },
  // The same job as Coordinate with 64-bit values in the file. The geometry code reads coord.f.point as a flat list, so the point list is kept flat (32-bit in memory: positions are drawn
  // in 32-bit anyway; values beyond float range or finer than 7 digits are not kept, logged as a gap). A change redraws every geometry that holds the node.
  flat: { 'CoordinateDouble.point': Float32Array },
  changed(body, n) { body.geometryChanged(n); },
});

/* CoordinateInterpolator (Interpolation level 3): key frames of a list of points, linearly interpolated (19775-1 19.4.3). Fields and the interpolation come from the Library hall port
   (hall/reader-ext-hl.js: keyValue is a flat Float32Array, value_changed a new array per event); this file registers the node with the bridge and gives it its fixture. */
BR.node('CoordinateInterpolator', { component: 'Interpolation', level: 3, container: 'children' });

/* CoordinateInterpolator2D (Interpolation level 3): the same for lists of 2D points. Fields and interpolation: the Library hall port (hall/reader-ext-hl.js). */
BR.node('CoordinateInterpolator2D', { component: 'Interpolation', level: 3, container: 'children' });

/* CylinderSensor (PointingDeviceSensor level 1): CylinderSensor converts pointer motion (for example, a mouse or wand) into rotation values using an invisible cylinder aligned with local Y-axis.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('CylinderSensor', {
  component: 'PointingDeviceSensor', level: 1,
  container: 'children',
  defs: {
    autoOffset: ['SFBool', IO, true],
    axisRotation: ['SFRotation', IO, [0, 0, 1, 0]],
    description: ['SFString', IO, ""],
    diskAngle: ['SFFloat', IO, 0.26179167],
    enabled: ['SFBool', IO, true],
    isActive: ['SFBool', OUT, false],
    isOver: ['SFBool', OUT, false],
    maxAngle: ['SFFloat', IO, -1],
    metadata: ['SFNode', IO, null],
    minAngle: ['SFFloat', IO, 0],
    offset: ['SFFloat', IO, 0],
    rotation_changed: ['SFRotation', OUT, [0, 0, 0, 0]],
    trackPoint_changed: ['SFVec3f', OUT, [0, 0, 0]],
  },
  // PointingDeviceSensor, the geometry of X_ITE 16.6.0 (trackPoint_changed compared numerically): the axis is the Y axis turned by axisRotation, the radius is the press point's distance from
  // it. Seen along the axis (the view direction within diskAngle of it) the point is the pointer ray's hit on the plane through the press point; otherwise the pointer ray goes through the
  // screen-aligned plane at the press point and the point is put on the cylinder with Inventor's billboarded section rule (asin across the cylinder, linear beyond it), which stays
  // continuous when the ray leaves the cylinder. The angle is the signed turn of that point about the axis since the press, a press on the far half turns the other way. Unlike X_ITE,
  // which returns a rotation of at most half a turn, the angle is accumulated from the wrapped step between samples, so it runs past a half turn; minAngle <= maxAngle clamps it;
  // the press raises trackPoint_changed and rotation_changed (= offset); autoOffset keeps the result as the next offset.
  dragStart(n, c) {
    const G = BR.geo, q = BR.q.fromRot(n.f.axisRotation), y = R.quat.rotate(q, [0, 1, 0]), back = c.cam.back, hp = c.hit.slice();
    const perp = (p) => G.sub(p, G.scale(y, G.dot(p, y))), r = G.len(perp(hp)) || 1;
    const sx = G.norm(G.cross(y, c.cam.pos)), sz = G.norm(G.cross(sx, y));
    // behind: the press point lies nearer the exit of the ray through the cylinder than the entry
    let behind = false; { const o = c.o, d = G.norm(c.d), po = perp(o), pd = perp(d), a = G.dot(pd, pd), b = 2 * G.dot(po, pd), cc = G.dot(po, po) - r * r, disc = b * b - 4 * a * cc;
      if (a > 1e-12 && disc >= 0) { const sq = Math.sqrt(disc), t1 = (-b - sq) / (2 * a), t2 = (-b + sq) / (2 * a), e1 = G.at(o, d, Math.min(t1, t2)), e2 = G.at(o, d, Math.max(t1, t2)); behind = G.len(G.sub(hp, e1)) > G.len(G.sub(hp, e2)); } }
    const d = (n._d = { q, y, back, eye: c.cam.pos, r, sx, sz, hp, behind, disk: Math.abs(G.dot(back, y)) > Math.cos(n.f.diskAngle), perp, off: n.f.offset, acc: 0, total: n.f.offset, prev: 0 });
    const tp = BR.cylTrack(d, c), from = d.perp(tp); d.from = from; d.tp = tp;
    BR.fire(n, 'isActive', true); BR.fire(n, 'trackPoint_changed', tp); BR.fire(n, 'rotation_changed', [y[0], y[1], y[2], n.f.offset]);
  },
  dragMove(n, c) {
    const d = n._d, G = BR.geo, tp = BR.cylTrack(d, c); if (!tp) return;
    const a = d.perp(tp), f = d.from, th0 = Math.atan2(G.dot(d.y, G.cross(f, a)), G.dot(f, a));
    let th = th0; if (d.behind && !d.disk) th = -th;
    if (d.disk && G.dot(G.sub(tp, d.eye), d.back) > 0) th += Math.PI;
    let inc = th - d.prev; while (inc > Math.PI) inc -= 2 * Math.PI; while (inc < -Math.PI) inc += 2 * Math.PI;
    d.prev = th; d.acc += inc; d.tp = tp; let t = d.off + d.acc;
    if (n.f.minAngle <= n.f.maxAngle) t = clamp(t, n.f.minAngle, n.f.maxAngle);
    d.total = t;
    BR.fire(n, 'trackPoint_changed', tp); BR.fire(n, 'rotation_changed', [d.y[0], d.y[1], d.y[2], t]);
  },
  dragEnd(n) { const d = n._d; if (n.f.autoOffset) { n.f.offset = d.total; events.emit(n, 'offset', n.f.offset); } BR.fire(n, 'isActive', false); },
});

/* DISEntityManager (DIS level 2): DISEntityManager notifies a scene when new DIS ESPDU entities arrive or current entities leave.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('DISEntityManager', {
  component: 'DIS', level: 2,
  container: 'children',
  defs: {
    addedEntities: ['MFNode', OUT, []],
    address: ['SFString', IO, "localhost"],
    applicationID: ['SFInt32', IO, 0],
    children: ['MFNode', IO, []],
    metadata: ['SFNode', IO, null],
    port: ['SFInt32', IO, 0],
    removedEntities: ['MFNode', OUT, []],
    siteID: ['SFInt32', IO, 0],
  },
  // X_ITE 16.6.0 marks the DIS component as not supported: the node holds its fields and its children; no socket is opened, addedEntities and removedEntities never fire, and it draws nothing (neither the children nor the node). The bridge copies that (no build).
});

/* DISEntityTypeMapping (DIS level 2): DISEntityTypeMapping provides a best-match mapping from DIS ESPDU entity type information to a specific X3D model, thus providing a visual and behavioral repres
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('DISEntityTypeMapping', {
  component: 'DIS', level: 2,
  container: 'children',
  defs: {
    autoRefresh: ['SFTime', IO, 0],
    autoRefreshTimeLimit: ['SFTime', IO, 3600],
    category: ['SFInt32', INIT, 0],
    country: ['SFInt32', INIT, 0],
    description: ['SFString', IO, ""],
    domain: ['SFInt32', INIT, 0],
    extra: ['SFInt32', INIT, 0],
    kind: ['SFInt32', INIT, 0],
    load: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    specific: ['SFInt32', INIT, 0],
    subcategory: ['SFInt32', INIT, 0],
    url: ['MFString', IO, []],
  },
  // X_ITE 16.6.0 marks the DIS component as not supported: the node holds its url and never loads it; loadState and loadCount are not fields of the node and the mapping is never resolved, it draws nothing. The bridge copies that (no build).
});

/* Delay (Sound level 2): Delay causes a time delay between the arrival of input data and subsequent propagation to the output.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Delay', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    children: ['MFNode', IO, []],
    delayTime: ['SFTime', IO, 0],
    description: ['SFString', IO, ""],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    maxDelayTime: ['SFTime', IO, 1],
    metadata: ['SFNode', IO, null],
    pauseTime: ['SFTime', IO, 0],
    resumeTime: ['SFTime', IO, 0],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
    tailTime: ['SFTime', IO, 0],
  },
  /* A delay line: delayTime seconds (held to 0..maxDelayTime), maxDelayTime the longest it can be made. A new maxDelayTime builds a new Web Audio delay (that is how Web Audio does it). Web Audio
     takes a maximum above 0 and below 180 s; X_ITE 16.6.0 throws outside that, the bridge holds it to 0.001..179.999. */
  init: BR.snd.init,
  receive: BR.snd.receive,
  tick(n, now) { BR.td.tick(n, now); },
});

BR.snd.types.Delay = {
  apply(n) {
    const au = n._au, f = n.f, max = BR.snd.clamp(Math.max(f.maxDelayTime, 0), 0.001, 179.999);
    if (!au.proc || au._max !== max) { if (au.proc) { try { au.proc.disconnect(); } catch (e) { /* none */ } } au._max = max; au.proc = au.c.createDelay(max); }
    au.proc.delayTime.value = BR.snd.clamp(f.delayTime, 0, Math.max(f.maxDelayTime, 0));
  },
};

/* DirectionalLight (Lighting level 1): parallel light. The stock body made one Babylon DirectionalLight in world space for every DirectionalLight and ignored where it sat in the tree. Here it is a Babylon
   light under the TransformNode of its parent (as PointLight and SpotLight, see PointLight.js for BR.light), so the direction is in the coordinate system of the parent group as 19775-1 section 17.4.1 says
   and a Transform above it turns the light. global = FALSE lights only the meshes below the parent group. color, intensity and on follow the fields; ambientIntensity is not used (no ambient term).
   A page that sets opts.lightScale still scales the intensity, as for the stock light. */
BR.node('DirectionalLight', {
  component: 'Lighting', level: 1,
  build(body, n, parent) { BR.light.make(body, n, parent); return null; },
  changed(body, n, field) { if (n._light) { BR.light.refresh(n._light, n); if (field === 'global') BR.light.scope(body); } },
});

/* Disk2D (Geometry2D level 2): a filled or ring-shaped disc of outerRadius (innerRadius 0 = full) in the z=0 plane, normal +z, 96 segments (X_ITE 16.6.0 uses a polygon too).
   The fields come from the Library hall port (hall/reader-ext-hl.js), which also owns the vertex maths: this spec draws the node as a node (its fields stay readable and a change redraws it). */
BR.node('Disk2D', {
  component: 'Geometry2D', level: 2,
  container: 'geometry',
  geometry(g, body) { return BR.hallFaces(g, R.hallGeom.disk(g), body); },
  changed(body, n, field) { if (field === 'innerRadius' || field === 'outerRadius' || field === 'solid') body.regeo(n); },
});

/* DoubleAxisHingeJoint (RigidBodyPhysics level 2): DoubleAxisHingeJoint has two independent axes located around a common anchor point.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('DoubleAxisHingeJoint', {
  component: 'RigidBodyPhysics', level: 2,
  container: 'joints',
  defs: {
    anchorPoint: ['SFVec3f', IO, [0, 0, 0]],
    axis1: ['SFVec3f', IO, [1, 0, 0]],
    axis2: ['SFVec3f', IO, [0, 1, 0]],
    body1: ['SFNode', IO, null],
    body1AnchorPoint: ['SFVec3f', OUT, [0, 0, 0]],
    body1Axis: ['SFVec3f', OUT, [0, 0, 0]],
    body2: ['SFNode', IO, null],
    body2AnchorPoint: ['SFVec3f', OUT, [0, 0, 0]],
    body2Axis: ['SFVec3f', OUT, [0, 0, 0]],
    desiredAngularVelocity1: ['SFFloat', IO, 0],
    desiredAngularVelocity2: ['SFFloat', IO, 0],
    forceOutput: ['MFString', IO, ["NONE"]],
    hinge1Angle: ['SFFloat', OUT, 0],
    hinge1AngleRate: ['SFFloat', OUT, 0],
    hinge2Angle: ['SFFloat', OUT, 0],
    hinge2AngleRate: ['SFFloat', OUT, 0],
    maxAngle1: ['SFFloat', IO, 3.141592653],
    maxTorque1: ['SFFloat', IO, 0],
    maxTorque2: ['SFFloat', IO, 0],
    metadata: ['SFNode', IO, null],
    minAngle1: ['SFFloat', IO, -3.141592653],
    stop1Bounce: ['SFFloat', IO, 0],
    stop1ConstantForceMix: ['SFFloat', IO, 0.001],
    stop1ErrorCorrection: ['SFFloat', IO, 0.8],
    suspensionErrorCorrection: ['SFFloat', IO, 0.8],
    suspensionForce: ['SFFloat', IO, 0],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* DynamicsCompressor (Sound level 2): DynamicsCompressor node implements a dynamics compression effect, lowering volume of loudest parts of signal and raising volume of softest parts.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('DynamicsCompressor', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    attack: ['SFTime', IO, 0.003],
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    knee: ['SFFloat', IO, 30],
    metadata: ['SFNode', IO, null],
    pauseTime: ['SFTime', IO, 0],
    ratio: ['SFFloat', IO, 12],
    reduction: ['SFFloat', OUT, 0],
    release: ['SFTime', IO, 0.25],
    resumeTime: ['SFTime', IO, 0],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
    tailTime: ['SFTime', IO, 0],
    threshold: ['SFFloat', IO, -24],
  },
  /* A compressor: attack 0..1 s, knee 0..40 dB, ratio 1..20, release 0..1 s, threshold -100..0 dB (each held to its range). reduction is the gain reduction in dB, sent every tick while the
     node is active. */
  init: BR.snd.init,
  receive: BR.snd.receive,
  tick(n, now) { const w = BR.td.tick(n, now); if (n.f.isActive && n._au && n._au.proc) BR.fire(n, 'reduction', n._au.proc.reduction); },
});

BR.snd.types.DynamicsCompressor = {
  make: (c) => c.createDynamicsCompressor(),
  apply(n) {
    const d = n._au.proc, f = n.f, k = BR.snd.clamp; if (!d) return;
    d.attack.value = k(f.attack, 0, 1); d.knee.value = k(f.knee, 0, 40); d.ratio.value = k(f.ratio, 1, 20); d.release.value = k(f.release, 0, 1); d.threshold.value = k(f.threshold, -100, 0);
  },
};

/* EaseInEaseOut (Interpolation level 4): EaseInEaseOut enables gradual animation transitions by modifying TimeSensor fraction outputs.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('EaseInEaseOut', {
  component: 'Interpolation', level: 4,
  container: 'children',
  defs: {
    easeInEaseOut: ['MFVec2f', IO, []],
    key: ['MFFloat', IO, []],
    metadata: ['SFNode', IO, null],
    modifiedFraction_changed: ['SFFloat', OUT, 0],
    set_fraction: ['SFFloat', IN, 0],
  },
  // Reshapes a TimeSensor fraction. Per key i the pair is (easeIn, easeOut): the share of the interval that ends at key i is eased in, the share that starts at key i is eased out.
  // Inside one interval the weight w maps to a parabola in, a straight run, a parabola out (X3D 4.0 Interpolation 10.4.2); a pair summing above 1 is scaled down to 1; a negative sum means "no easing".
  // The list is padded to the key count with its last pair (zeros when empty), the same as X_ITE. No key: no output.
  receive(n, field, v) {
    if (field !== 'set_fraction') return false;
    const key = n.f.key, ks = BR.keySearch(key, v); if (!ks) return true;
    const ee = n.f.easeInEaseOut, at = (i) => ee[Math.min(i, ee.length - 1)] || [0, 0];
    let easeOut = at(ks[0])[1], easeIn = at(ks[1])[0], w = ks[2], o;
    const sum = easeOut + easeIn;
    if (sum < 0) o = w;
    else {
      if (sum > 1) { easeIn /= sum; easeOut /= sum; }
      const t = 1 / (2 - easeOut - easeIn);
      if (w < easeOut) o = (t / easeOut) * w * w;
      else if (w <= 1 - easeIn) o = t * (2 * w - easeOut);
      else { const u = 1 - w; o = 1 - (t * u * u) / easeIn; }
    }
    n.f.modifiedFraction_changed = o; events.emit(n, 'modifiedFraction_changed', o);
    return true;
  },
});

/* EdgeEnhancementVolumeStyle (VolumeRendering level 2): EdgeEnhancementVolumeStyle specifies edge enhancement for the volume rendering style.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('EdgeEnhancementVolumeStyle', {
  component: 'VolumeRendering', level: 2,
  container: 'renderStyle',
  defs: {
    edgeColor: ['SFColorRGBA', IO, [0, 0, 0, 1]],
    enabled: ['SFBool', IO, true],
    gradientThreshold: ['SFFloat', IO, 0.4],
    metadata: ['SFNode', IO, null],
    surfaceNormals: ['SFNode', IO, null],
  },
  changed(body, n) { BR.volr.touch(body, n); },
});

/* X_ITE 16.6.0: angle = |N dot normalize(eye to sample)|; at or above cos(gradientThreshold) the colour stays, below it the colour mixes from edgeColor (weight 1 - angle on the edge colour, angle on the
   voxel colour) with alpha kept (edgeColor's alpha is not used). A sample with no gradient is dropped, so a constant volume vanishes. */
(BR.volr ||= { styles: {} }).styles.EdgeEnhancementVolumeStyle = (n, C) => {
  if (n.f.enabled === false) return null;
  const id = C.id, sn = n.f.surfaceNormals && BR.volr.is3D(n.f.surfaceNormals) ? C.tex('sn_' + id, n.f.surfaceNormals, 3) : null;
  return { name: 'st_' + id, fn: `${C.normalFn(id, sn)}
fn st_${id}(c: vec4f, tc: vec3f, vp: vec3f) -> vec4f {
  let sn = nrm_${id}(tc);
  if (sn.w == 0.0) { return vec4f(0.0); }
  let ang = abs(dot(sn.xyz, normalize(vp)));
  if (ang >= cos(${C.fl(n.f.gradientThreshold)})) { return c; }
  return vec4f(mix(${C.v3(n.f.edgeColor || [0, 0, 0])}, c.rgb, ang), c.a);
}` };
};

/* EspduTransform (DIS level 1): EspduTransform is a networked Transform node that can contain most nodes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('EspduTransform', {
  component: 'DIS', level: 1,
  container: 'children',
  defs: {
    addChildren: ['MFNode', IN, []],
    address: ['SFString', IO, "localhost"],
    applicationID: ['SFInt32', IO, 0],
    articulationParameterArray: ['MFFloat', IO, []],
    articulationParameterChangeIndicatorArray: ['MFInt32', IO, []],
    articulationParameterCount: ['SFInt32', IO, 0],
    articulationParameterDesignatorArray: ['MFInt32', IO, []],
    articulationParameterIdPartAttachedToArray: ['MFInt32', IO, []],
    articulationParameterTypeArray: ['MFInt32', IO, []],
    articulationParameterValue0_changed: ['SFFloat', OUT, 0],
    articulationParameterValue1_changed: ['SFFloat', OUT, 0],
    articulationParameterValue2_changed: ['SFFloat', OUT, 0],
    articulationParameterValue3_changed: ['SFFloat', OUT, 0],
    articulationParameterValue4_changed: ['SFFloat', OUT, 0],
    articulationParameterValue5_changed: ['SFFloat', OUT, 0],
    articulationParameterValue6_changed: ['SFFloat', OUT, 0],
    articulationParameterValue7_changed: ['SFFloat', OUT, 0],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    center: ['SFVec3f', IO, [0, 0, 0]],
    children: ['MFNode', IO, []],
    collideTime: ['SFTime', OUT, -1],
    collisionType: ['SFInt32', IO, 0],
    deadReckoning: ['SFInt32', IO, 0],
    description: ['SFString', IO, ""],
    detonateTime: ['SFTime', OUT, -1],
    detonationLocation: ['SFVec3f', IO, [0, 0, 0]],
    detonationRelativeLocation: ['SFVec3f', IO, [0, 0, 0]],
    detonationResult: ['SFInt32', IO, 0],
    enabled: ['SFBool', IO, true],
    entityCategory: ['SFInt32', IO, 0],
    entityCountry: ['SFInt32', IO, 0],
    entityDomain: ['SFInt32', IO, 0],
    entityExtra: ['SFInt32', IO, 0],
    entityID: ['SFInt32', IO, 0],
    entityKind: ['SFInt32', IO, 0],
    entitySpecific: ['SFInt32', IO, 0],
    entitySubcategory: ['SFInt32', IO, 0],
    eventApplicationID: ['SFInt32', IO, 0],
    eventEntityID: ['SFInt32', IO, 0],
    eventNumber: ['SFInt32', IO, 0],
    eventSiteID: ['SFInt32', IO, 0],
    fired1: ['SFBool', IO, false],
    fired2: ['SFBool', IO, false],
    firedTime: ['SFTime', OUT, -1],
    fireMissionIndex: ['SFInt32', IO, 0],
    firingRange: ['SFFloat', IO, 0],
    firingRate: ['SFInt32', IO, 0],
    forceID: ['SFInt32', IO, 0],
    fuse: ['SFInt32', IO, 0],
    geoCoords: ['SFVec3d', IO, [0, 0, 0]],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    isActive: ['SFBool', OUT, false],
    isCollided: ['SFBool', OUT, false],
    isDetonated: ['SFBool', OUT, false],
    isNetworkReader: ['SFBool', OUT, false],
    isNetworkWriter: ['SFBool', OUT, false],
    isRtpHeaderHeard: ['SFBool', OUT, false],
    isStandAlone: ['SFBool', OUT, false],
    linearAcceleration: ['SFVec3f', IO, [0, 0, 0]],
    linearVelocity: ['SFVec3f', IO, [0, 0, 0]],
    marking: ['SFString', IO, ""],
    metadata: ['SFNode', IO, null],
    multicastRelayHost: ['SFString', IO, ""],
    multicastRelayPort: ['SFInt32', IO, 0],
    munitionApplicationID: ['SFInt32', IO, 0],
    munitionEndPoint: ['SFVec3f', IO, [0, 0, 0]],
    munitionEntityID: ['SFInt32', IO, 0],
    munitionQuantity: ['SFInt32', IO, 0],
    munitionSiteID: ['SFInt32', IO, 0],
    munitionStartPoint: ['SFVec3f', IO, [0, 0, 0]],
    networkMode: ['SFString', IO, "standAlone"],
    port: ['SFInt32', IO, 0],
    readInterval: ['SFTime', IO, 0.1],
    removeChildren: ['MFNode', IN, []],
    rotation: ['SFRotation', IO, [0, 0, 1, 0]],
    rtpHeaderExpected: ['SFBool', IO, false],
    scale: ['SFVec3f', IO, [1, 1, 1]],
    scaleOrientation: ['SFRotation', IO, [0, 0, 1, 0]],
    set_articulationParameterValue0: ['SFFloat', IN, 0],
    set_articulationParameterValue1: ['SFFloat', IN, 0],
    set_articulationParameterValue2: ['SFFloat', IN, 0],
    set_articulationParameterValue3: ['SFFloat', IN, 0],
    set_articulationParameterValue4: ['SFFloat', IN, 0],
    set_articulationParameterValue5: ['SFFloat', IN, 0],
    set_articulationParameterValue6: ['SFFloat', IN, 0],
    set_articulationParameterValue7: ['SFFloat', IN, 0],
    siteID: ['SFInt32', IO, 0],
    timestamp: ['SFTime', OUT, -1],
    translation: ['SFVec3f', IO, [0, 0, 0]],
    visible: ['SFBool', IO, true],
    warhead: ['SFInt32', IO, 0],
    writeInterval: ['SFTime', IO, 1.0],
  },
  // X_ITE 16.6.0 marks the DIS component as not supported: EspduTransform is a plain Group whose translation, rotation, scale, center and scaleOrientation are stored and never applied. No socket is
  // opened, no dead reckoning runs, and none of the outputs (isActive, isStandAlone, isNetworkReader, isNetworkWriter, timestamp, firedTime, detonateTime, collideTime, articulationParameterValueN_changed)
  // ever fires. The bridge copies that. `visible` hides the subtree; addChildren / removeChildren as on Group.
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  build(body, n, parent, chain) { return body.buildGroup(n, parent, chain); },
  changed(body, n, field) { const r = body.rec.get(n.id); if (!r) return; if (field === 'children') body.rebuildGroup(n); else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false); },
});

/* ExplosionEmitter (ParticleSystems level 1): ExplosionEmitter generates all particles from a specific point in space at the initial time enabled.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ExplosionEmitter', {
  component: 'ParticleSystems', level: 1,
  container: 'emitter',
  defs: {
    mass: ['SFFloat', IO, 0],
    metadata: ['SFNode', IO, null],
    on: ['SFBool', IO, true],
    position: ['SFVec3f', IO, [0, 0, 0]],
    speed: ['SFFloat', IO, 0],
    surfaceArea: ['SFFloat', IO, 0],
    variation: ['SFFloat', IO, 0.25],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* Extrusion (Geometry3D level 4): crossSection swept along spine with scale and orientation per spine point, optional caps and creaseAngle (19775-1 13.3.5).
   Vertex maths: the Library hall port (hall/reader-ext-hl.js); this spec draws the node as a node, so its fields stay readable and a change redraws it. */
BR.node('Extrusion', {
  component: 'Geometry3D', level: 4,
  container: 'geometry',
  geometry(g, body) { return BR.hallFaces(g, R.hallGeom.extrusion(g), body); },
  changed(body, n, field) { if (/^(beginCap|endCap|ccw|convex|creaseAngle|crossSection|orientation|scale|solid|spine)$/.test(field)) body.regeo(n); },
});

/* FillProperties (Shape level 3): FillProperties indicates whether appearance is filled or hatched for associated geometry nodes inside the same Shape.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('FillProperties', {
  component: 'Shape', level: 3,
  container: 'fillProperties',
  defs: {
    filled: ['SFBool', IO, true],
    hatchColor: ['SFColor', IO, [1, 1, 1]],
    hatched: ['SFBool', IO, true],
    hatchStyle: ['SFInt32', IO, 1],
    metadata: ['SFNode', IO, null],
  },
  // X3DAppearanceChildNode: filled=false hides the fill, hatched=true draws a line pattern (hatchStyle 1 horizontal, 2 vertical, 3 slope up, 4 slope down, 5 cross, 6 diagonal cross;
  // 7 to 19 are drawn as 6, gap) in hatchColor over the surface using the geometry's texture coordinates. Applied when a Shape is built (body-br applyFill).
  extend: { Appearance: { fillProperties: ['SFNode', IO, null] } },
  changed(body, n) { for (const r of body.rec.values()) if (r.node && r.node.type === 'Shape' && r.node.f.appearance && r.node.f.appearance.f.fillProperties === n && r.tn) body.rebuildShapeIn(r); },
});

/* FogCoordinate (EnvironmentalEffects level 4): FogCoordinate defines a set of explicit fog depths on a per-vertex basis, overriding Fog visibilityRange.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('FogCoordinate', {
  component: 'EnvironmentalEffects', level: 4,
  container: 'fogCoord',
  defs: {
    depth: ['MFFloat', IO, []],
    metadata: ['SFNode', IO, null],
  },
  /* the geometry nodes the stock reader draws get the fogCoord field (the bridged geometry sets have it from X3DUOM already). Drawing is in LocalFog.js (BR.fog.coord): a vertex's fog amount is
     its depth (0 clear, 1 fully fogged) in place of the distance law, and only where a LocalFog or the Fog covers the shape. Vertices past the end of depth read as 0. */
  extend: { IndexedTriangleSet: { fogCoord: ['SFNode', IO, null] } },
  changed(body) { body._fcN = (body._fcN || 0) + 1; },
});

/* Gain (Sound level 2): The Gain node amplifies or deamplifies the input signal.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Gain', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    pauseTime: ['SFTime', IO, 0],
    resumeTime: ['SFTime', IO, 0],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
    tailTime: ['SFTime', IO, 0],
  },
  /* The plain volume control: the node's own gain stage is all there is (gain on the input stage, none on a node of its own). */
  init: BR.snd.init,
  receive: BR.snd.receive,
  tick(n, now) { BR.td.tick(n, now); },
});

BR.snd.types.Gain = {};

/* GeneratedCubeMapTexture (CubeMapTexturing level 3): GeneratedCubeMapTexture is a texture node that defines a cubic environment map that sources its data from internally generated images.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('GeneratedCubeMapTexture', {
  component: 'CubeMapTexturing', level: 3,
  container: 'texture',
  defs: {
    description: ['SFString', IO, ""],
    metadata: ['SFNode', IO, null],
    size: ['SFInt32', INIT, 128],
    textureProperties: ['SFNode', INIT, null],
    update: ['SFString', IO, "NONE"],
  },
  /* The six faces are drawn by a Babylon ReflectionProbe at the origin of the Shape that uses the texture, looking along the six axes, with the Shape itself left out. update NONE: no picture is
     taken (black, transparent); NEXT_FRAME_ONLY: one picture on the next frame, then update goes back to NONE (an event, as in X_ITE); ALWAYS: a picture every frame. size is the edge of a face
     in pixels. Gap: the faces of the cube are not turned like X_ITE's (flat colours cannot show it), the probe sees the Background spheres only if they are in the world. */
  build() { return null; },
  changed(body, n, field) { if (field === 'update') BR.cube.generatedUpdate(body, n); },
});
BR.cube ||= {};                                        // this file loads before ImageCubeMapTexture.js, which adds the rest
Object.assign(BR.cube, {
  generated(body, mat, node, mesh) {
    const key = 'cube:' + node.id; let e = body.texCache.get(key);
    if (!e) {
      const size = node.f.size > 0 ? node.f.size : 128;
      const probe = new BABYLON.ReflectionProbe('gcm-' + node.id, size, body.scene, false);
      probe.cubeTexture.coordinatesMode = BABYLON.Texture.CUBIC_MODE; probe.cubeTexture.clearColor = new BABYLON.Color4(0, 0, 0, 0);
      const flipY = BABYLON.Matrix.Scaling(1, -1, 1); probe.cubeTexture.getReflectionTextureMatrix = () => flipY;   // the render-target faces come out upside down on WebGPU: the top face is read as the bottom one
      probe.attachToMesh(mesh);
      e = { tex: probe.cubeTexture, probe, mats: [], node, mesh }; body.texCache.set(key, e);
      (body._gcm ||= new Set()).add(e);
      BR.cube.generatedUpdate(body, node);
    }
    e.mats.push(mat); mat.reflectionTexture = e.tex;
  },
  generatedUpdate(body, node) {
    const e = body.texCache.get('cube:' + node.id); if (!e || !e.probe) return;
    const upd = String(node.f.update || 'NONE'), rtt = e.tex, mine = new Set([e.mesh]); for (const m of e.mats) for (const x of body.scene.meshes) if (x.material === m) mine.add(x);
    const list = () => body.scene.meshes.filter((m) => !mine.has(m) && !(m.material && m.material.reflectionTexture && m.material.reflectionTexture.isRenderTarget));
    if (upd === 'NONE') { e.probe.renderList.length = 0; rtt.refreshRate = BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE; rtt.resetRefreshCounter(); return; }
    e.probe.renderList.length = 0; for (const m of list()) e.probe.renderList.push(m);
    if (upd === 'ALWAYS') rtt.refreshRate = BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME;
    else {                                            // NEXT_FRAME_ONLY (and anything else): one picture, then back to NONE
      rtt.refreshRate = BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE; rtt.resetRefreshCounter();
      const ob = rtt.onAfterRenderObservable.addOnce(() => { node.f.update = 'NONE'; events.emit(node, 'update', 'NONE'); });
    }
  },
  generatedFrame(body) {                              // the list of what the probes draw follows the world while a probe takes pictures
    if (!body._gcm) return;
    for (const e of body._gcm) {
      if (String(e.node.f.update) !== 'ALWAYS' || e.probe.cubeTexture.isDisposed?.()) continue;
      const mine = new Set([e.mesh]); for (const m of e.mats) for (const x of body.scene.meshes) if (x.material === m) mine.add(x);
      const rl = e.probe.renderList; rl.length = 0;
      for (const m of body.scene.meshes) if (!mine.has(m) && !(m.material && m.material.reflectionTexture && m.material.reflectionTexture.isRenderTarget)) rl.push(m);
    }
  },
});

/* GeoCoordinate (Geospatial level 1): GeoCoordinate builds geometry as a set of geographic 3D coordinates.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written.

   This file also holds BR.geo, the maths every Geospatial node shares (the other Geo* files only call it at run time, so load order does not matter). Everything is double precision and follows
   X_ITE 16.6.0 (GeospatialComponent.js), which the tests compare against; WHY-geospatial-batch.md has the reading.
     system(geoSystem)        -> { sys:'GD'|'UTM'|'GC', a, c, lonFirst, eastFirst, zone, south }   (first match wins, unknown tokens are ignored, the default is GD with the WE ellipsoid)
     toECEF(S, v)             geographic triple -> geocentric metres      fromECEF(S, p)   the way back (in the system's own axis order)
     normal(S, p)             geodetic surface normal at a geocentric point (the ellipsoid normal, not the radial direction)
     frame(S, p)              the local frame at p as a row-vector matrix: rows east, up (normal), south, translation p       (X_ITE getStandardLocationMatrix)
     ctx(n)                   the node's geoSystem and its GeoOrigin (origin vector, rotateYUp, the origin matrix and its inverse)
     local(n, v)              a geographic triple as X_ITE draws it: geocentric minus the origin, or in the origin's east/up/south frame when rotateYUp   (getLocalCoord)
     locationMatrix(n, v)     the placement matrix GeoLocation, GeoTransform and GeoViewpoint use (getLocationMatrix)
     geoOf(n, l)              the inverse of local()
   Matrices are 16 numbers, row-vector convention (point * M, translation at 12..14), the same as Babylon's Matrix and X_ITE's Matrix4. */
BR.geo ||= {};
{
  const G = BR.geo, D2R = Math.PI / 180, K0 = 0.9996, E0 = 5e5, N0 = 1e7;
  // reference ellipsoids: [a, 1/f] (X_ITE's table; two-axis bodies as [a, c, true]); an unknown code falls back to WE. X_ITE has a typo for URANUS (a = 2555000); the right value is used here.
  const EL = {
    AA: [6377563.396, 299.3249646], AM: [6377340.189, 299.3249646], AN: [6378160, 298.25], BN: [6377483.865, 299.1528128], BR: [6377397.155, 299.1528128], CC: [6378206.4, 294.9786982],
    CD: [6378249.145, 293.465], EA: [6377276.345, 300.8017], EB: [6377298.556, 300.8017], EC: [6377301.243, 300.8017], ED: [6377295.664, 300.8017], EE: [6377304.063, 300.8017],
    EF: [6377309.613, 300.8017], FA: [6378155, 298.3], HE: [6378200, 298.3], HO: [6378270, 297], ID: [6378160, 298.247], IN: [6378388, 297], KA: [6378245, 298.3], RF: [6378137, 298.257222101],
    SA: [6378160, 298.25], WD: [6378135, 298.26], WE: [6378137, 298.257223563],
    MERCURY: [2439700, 2439700, true], VENUS: [6051800, 6051800, true], MOON: [1738140, 1735970, true], MARS: [3395428, 3377678, true], JUPITER: [71492000, 66854000, true],
    SATURN: [60268000, 54364000, true], URANUS: [25559000, 24973000, true], NEPTUNE: [24764000, 24341000, true], PLUTO: [1153000, 1153000, true],
  };
  const SYS = { GD: 'GD', GDC: 'GD', UTM: 'UTM', GC: 'GC', GCC: 'GC', GS: 'GC' };
  G.system = (gs) => {
    const t = Array.from(gs || []).map(String);
    let sys = 'GD', ell = 'WE', zone = 1, south = false;
    for (const s of t) if (SYS[s]) { sys = SYS[s]; break; }
    for (const s of t) if (EL[s]) { ell = s; break; }
    for (const s of t) { const m = /^Z(\d+)$/.exec(s); if (m) { zone = +m[1]; break; } }
    for (const s of t) if (s === 'S') south = true;
    const e = EL[ell], a = e[0], c = e[2] ? e[1] : a * (1 - 1 / e[1]);
    return { sys, a, c, lonFirst: t.includes('longitude_first'), eastFirst: t.includes('easting_first'), zone, south, key: t.join(' ') };
  };
  const ecc2 = (S) => 1 - (S.c / S.a) * (S.c / S.a);
  const geodetic = (S, lat, lon, h) => {     // radians -> geocentric
    const e2 = ecc2(S), s = Math.sin(lat), N = S.a / Math.sqrt(1 - e2 * s * s), c2a2 = 1 - e2;
    return [(N + h) * Math.cos(lat) * Math.cos(lon), (N + h) * Math.cos(lat) * Math.sin(lon), (N * c2a2 + h) * s];
  };
  const inverse = (S, p) => {                // geocentric -> [lat, lon, h] in radians / metres (iteration; the exact pole is handled, X_ITE's pole branch is a bug and is not copied)
    const e2 = ecc2(S), P = Math.hypot(p[0], p[1]), lon = Math.atan2(p[1], p[0]);
    if (P < 1e-9) return [p[2] >= 0 ? Math.PI / 2 : -Math.PI / 2, lon, Math.abs(p[2]) - S.c];   // on the pole the longitude is whatever the rounding left (atan2 of the tiny x, y), which keeps a key at (90, 90, 0) at (90, 90, 0)
    let lat = Math.atan2(p[2], P * (1 - e2)), N = S.a;
    for (let i = 0; i < 30; i++) { const s = Math.sin(lat); N = S.a / Math.sqrt(1 - e2 * s * s); const nl = Math.atan2(p[2] + e2 * N * s, P); const d = Math.abs(nl - lat); lat = nl; if (d < 1e-14) break; }
    const s = Math.sin(lat); N = S.a / Math.sqrt(1 - e2 * s * s);
    const h = Math.abs(lat) < 1.4 ? P / Math.cos(lat) - N : Math.abs(p[2]) / Math.abs(s) - N * (1 - e2);
    return [lat, lon, h];
  };
  const utmToGeodetic = (S, northing, easting) => {   // Snyder 8-17..8-25, the series X_ITE uses; returns radians
    let south = S.south;
    if (northing < 0) { south = !south; northing = -northing; }
    if (south) northing -= N0;
    const x = easting - E0, e2 = ecc2(S), ep2 = e2 / (1 - e2), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    const A = K0 * S.a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256), mu = northing / A;
    const phi1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
    const s = Math.sin(phi1), c = Math.cos(phi1), t = Math.tan(phi1), C1 = ep2 * c * c, T1 = t * t, N1 = S.a / Math.sqrt(1 - e2 * s * s), R1 = S.a * (1 - e2) / (1 - e2 * s * s) ** 1.5, D = x / (N1 * K0);
    const lat = phi1 - (N1 * t / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
    const lon = (S.zone * 6 - 183) * D2R + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / c;
    return [lat, lon];
  };
  const geodeticToUtm = (S, lat, lon) => {            // Snyder 8-9..8-13; [northing, easting]
    const e2 = ecc2(S), ep2 = e2 / (1 - e2), s = Math.sin(lat), c = Math.cos(lat), t = Math.tan(lat), N = S.a / Math.sqrt(1 - e2 * s * s), T = t * t, C = ep2 * c * c;
    const A = (lon - (S.zone * 6 - 183) * D2R) * c;
    const M = S.a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * lat - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * lat) + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * lat) - (35 * e2 ** 3 / 3072) * Math.sin(6 * lat));
    const x = K0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120);
    const y = K0 * (M + N * t * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    return [y + (S.south ? N0 : 0), x + E0];
  };
  G.toECEF = (S, v) => {
    if (S.sys === 'GC') return [v[0], v[1], v[2]];
    if (S.sys === 'UTM') { const [n, e] = S.eastFirst ? [v[1], v[0]] : [v[0], v[1]]; const [lat, lon] = utmToGeodetic(S, n, e); return geodetic(S, lat, lon, v[2]); }
    const [lat, lon] = S.lonFirst ? [v[1], v[0]] : [v[0], v[1]];
    return geodetic(S, lat * D2R, lon * D2R, v[2]);
  };
  G.fromECEF = (S, p) => {
    if (S.sys === 'GC') return [p[0], p[1], p[2]];
    const [lat, lon, h] = inverse(S, p);
    if (S.sys === 'UTM') { const [n, e] = geodeticToUtm(S, lat, lon); return S.eastFirst ? [e, n, h] : [n, e, h]; }
    return S.lonFirst ? [lon / D2R, lat / D2R, h] : [lat / D2R, lon / D2R, h];
  };
  G.normal = (S, p) => { const [lat, lon] = inverse(S, p); return [Math.cos(lon) * Math.cos(lat), Math.sin(lon) * Math.cos(lat), Math.sin(lat)]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l ? [a[0] / l, a[1] / l, a[2] / l] : a; };
  const ID = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const mul = (a, b) => {                              // a * b, row vectors: apply a first, then b
    const o = new Array(16);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { let s = 0; for (let k = 0; k < 4; k++) s += a[r * 4 + k] * b[k * 4 + c]; o[r * 4 + c] = s; }
    return o;
  };
  const inv = (m) => {                                 // general 4x4 inverse (Gauss-Jordan)
    const a = m.slice(), b = ID();
    for (let i = 0; i < 4; i++) {
      let p = i; for (let r = i + 1; r < 4; r++) if (Math.abs(a[r * 4 + i]) > Math.abs(a[p * 4 + i])) p = r;
      if (p !== i) for (let c = 0; c < 4; c++) { [a[i * 4 + c], a[p * 4 + c]] = [a[p * 4 + c], a[i * 4 + c]]; [b[i * 4 + c], b[p * 4 + c]] = [b[p * 4 + c], b[i * 4 + c]]; }
      const d = a[i * 4 + i]; if (!d) return ID();
      for (let c = 0; c < 4; c++) { a[i * 4 + c] /= d; b[i * 4 + c] /= d; }
      for (let r = 0; r < 4; r++) if (r !== i) { const f = a[r * 4 + i]; if (f) for (let c = 0; c < 4; c++) { a[r * 4 + c] -= f * a[i * 4 + c]; b[r * 4 + c] -= f * b[i * 4 + c]; } }
    }
    return b;
  };
  G.mul = mul; G.inv = inv; G.identity = ID;
  G.frame = (S, p) => {                                // east, up, south at the geocentric point p (X_ITE getStandardLocationMatrix)
    const y = G.normal(S, p);
    let x = cross([0, 0, 1], y); if (x[0] === 0 && x[1] === 0 && x[2] === 0) x = [1, 0, 0];
    let z = cross(x, y); x = norm(x); z = norm(z);
    return [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, p[0], p[1], p[2], 1];
  };
  /* the node's context: its own system and its GeoOrigin. The origin vector uses the GeoOrigin's own geoSystem, the orientation uses the consumer's ellipsoid (X_ITE does the same). Cached on the
     node and keyed on what it depends on, so a run time change of the GeoOrigin (or of a field of it) gives a new context at the next call. */
  G.ctx = (n) => {
    const f = n.f, o = f.geoOrigin, S = G.system(f.geoSystem);
    const key = S.key + '|' + (o ? [Array.from(o.f.geoCoords).join(','), o.f.rotateYUp, Array.from(o.f.geoSystem || []).join(' ')].join('|') : '');
    if (n._geoCtx && n._geoCtx.key === key) return n._geoCtx;
    let origin = [0, 0, 0], rot = false, M = null, Mi = null;
    if (o) {
      origin = G.toECEF(G.system(o.f.geoSystem), o.f.geoCoords); rot = !!o.f.rotateYUp;
      M = G.frame(S, origin); Mi = inv(M);
    }
    return (n._geoCtx = { key, S, origin, rot, M, Mi });
  };
  const pt = (m, p) => [p[0] * m[0] + p[1] * m[4] + p[2] * m[8] + m[12], p[0] * m[1] + p[1] * m[5] + p[2] * m[9] + m[13], p[0] * m[2] + p[1] * m[6] + p[2] * m[10] + m[14]];
  const dir = (m, p) => [p[0] * m[0] + p[1] * m[4] + p[2] * m[8], p[0] * m[1] + p[1] * m[5] + p[2] * m[9], p[0] * m[2] + p[1] * m[6] + p[2] * m[10]];
  G.pt = pt; G.dir = dir;
  G.local = (n, v) => {
    const C = G.ctx(n), g = G.toECEF(C.S, v);
    return C.rot ? pt(C.Mi, g) : [g[0] - C.origin[0], g[1] - C.origin[1], g[2] - C.origin[2]];
  };
  G.geoOf = (n, l) => {
    const C = G.ctx(n);
    return G.fromECEF(C.S, C.rot ? pt(C.M, l) : [l[0] + C.origin[0], l[1] + C.origin[1], l[2] + C.origin[2]]);
  };
  G.locationMatrix = (n, v) => {
    const C = G.ctx(n), m = G.frame(C.S, G.toECEF(C.S, v));
    if (C.rot) return mul(m, C.Mi);
    m[12] -= C.origin[0]; m[13] -= C.origin[1]; m[14] -= C.origin[2]; return m;
  };
  G.upAt = (n, l) => {                                 // up vector at a local point, in local axes (X_ITE getGeoUpVector)
    const C = G.ctx(n);
    if (C.rot) return dir(C.Mi, G.normal(C.S, pt(C.M, l)));
    return G.normal(C.S, [l[0] + C.origin[0], l[1] + C.origin[1], l[2] + C.origin[2]]);
  };
  /* the nodes of a world that hold a given GeoOrigin; the owner calls this to learn who to redraw */
  G.users = (world, origin) => (world ? world.nodes.filter((x) => x.f && x.f.geoOrigin === origin) : []);
  /* a GeoCoordinate seen as a plain coordinate list (flat local metres), cached on the node under its own version and the context key; what the geometry code reads in place of f.point */
  G.view = (c) => {
    const C = G.ctx(c), P = c.f.point || [], key = (c.version || 0) + '|' + C.key + '|' + P.length;
    if (c._geoView && c._geoView.key === key) return c._geoView;
    const out = new Float32Array(P.length - (P.length % 3));
    for (let i = 0; i + 2 < P.length; i += 3) { const l = G.local(c, [P[i], P[i + 1], P[i + 2]]); out[i] = l[0]; out[i + 1] = l[1]; out[i + 2] = l[2]; }
    return (c._geoView = { type: 'Coordinate', id: c.id, def: c.def, version: key, key, f: { point: out } });
  };
  G.coordOf = (c) => (c && c.type === 'GeoCoordinate' ? G.view(c) : c);        // the coordinate node a consumer should read points from
}
BR.node('GeoCoordinate', {
  component: 'Geospatial', level: 1,
  container: 'coord',
  defs: {
    geoOrigin: ['SFNode', INIT, null],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    metadata: ['SFNode', IO, null],
    point: ['MFVec3d', IO, []],
  },
  /* An X3DCoordinateNode whose points are geographic. The geometry nodes read the local metres through BR.geo.coordOf (the body wraps geometryData, picking and the line code the same way);
     a change of point redraws every geometry that holds the node. A GeoOrigin change reaches it through GeoOrigin's own `changed`. */
  flat: { 'GeoCoordinate.point': Float64Array },      // the point list stays flat and 64-bit: geographic values need the digits (6e6 m with a millimetre)
  changed(body, n) { body.geometryChanged(n); },
});

/* GeoElevationGrid (Geospatial level 1): GeoElevationGrid is a geometry node defining a rectangular height field, with default values for a 1m by 1m square at height 0.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('GeoElevationGrid', {
  component: 'Geospatial', level: 1,
  container: 'geometry',
  defs: {
    ccw: ['SFBool', INIT, true],
    color: ['SFNode', IO, null],
    colorPerVertex: ['SFBool', INIT, true],
    creaseAngle: ['SFDouble', INIT, 0],
    geoGridOrigin: ['SFVec3d', INIT, [0, 0, 0]],
    geoOrigin: ['SFNode', INIT, null],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    height: ['MFDouble', INIT, [0, 0]],
    metadata: ['SFNode', IO, null],
    normal: ['SFNode', IO, null],
    normalPerVertex: ['SFBool', INIT, true],
    set_height: ['MFDouble', IN, []],
    solid: ['SFBool', INIT, true],
    texCoord: ['SFNode', IO, null],
    xDimension: ['SFInt32', INIT, 0],
    xSpacing: ['SFDouble', INIT, 1.0],
    yScale: ['SFFloat', IO, 1],
    zDimension: ['SFInt32', INIT, 0],
    zSpacing: ['SFDouble', INIT, 1.0],
  },
  /* X_ITE 16.6.0: the grid point (x, z) is (zSpacing * z, xSpacing * x, height * yScale) + geoGridOrigin in latitude / longitude order (xSpacing * x, zSpacing * z for longitude_first and
     easting_first), so x runs east and z runs north (local -Z with rotateYUp) and the spacing is in DEGREES in GD, metres in UTM. yScale multiplies only the height, not the origin's elevation.
     Every point is converted on its own (BR.geo.local), so the surface follows the ellipsoid. Fewer than 2 x 2 points draws nothing; a short height list is padded with 0. Each cell is two
     triangles (i1, i3, i2) and (i1, i4, i3) with i1 = (x, z), i2 = (x, z+1), i3 = (x+1, z+1), i4 = (x+1, z): counter-clockwise seen from above, so ccw TRUE shows the top. Normals: the face
     normal of each triangle, negated when ccw is FALSE; with normalPerVertex, the sum of the normals of all triangles at the vertex that are within creaseAngle of this one (strictly: cos of the
     angle between them > cos(creaseAngle)), unweighted, so the default creaseAngle 0 stays faceted. Texture coordinates (x / (xDimension - 1), z / (zDimension - 1)); colours per vertex or per
     cell. set_height rebuilds the grid. */
  geometry(g) {
    const f = g.f, xd = f.xDimension | 0, zd = f.zDimension | 0, G = BR.geo;
    if (xd < 2 || zd < 2) return { pos: new Float32Array(0), nrm: new Float32Array(0), col: null, uv: null, idx: new Uint32Array(0) };
    const C = G.ctx(g), std = !(C.S.lonFirst || C.S.eastFirst) || C.S.sys === 'GC', H = f.height || [], O = f.geoGridOrigin, P = new Float64Array(xd * zd * 3);
    for (let z = 0; z < zd; z++) for (let x = 0; x < xd; x++) {
      const i = x + z * xd, h = (H[i] ?? 0) * f.yScale, p = std ? [f.zSpacing * z, f.xSpacing * x, h] : [f.xSpacing * x, f.zSpacing * z, h];
      const l = G.local(g, [p[0] + O[0], p[1] + O[1], p[2] + O[2]]); P[i * 3] = l[0]; P[i * 3 + 1] = l[1]; P[i * 3 + 2] = l[2];
    }
    const nT = (xd - 1) * (zd - 1) * 2, tri = new Uint32Array(nT * 3), face = new Uint32Array(nT);
    let t = 0;
    for (let z = 0; z < zd - 1; z++) for (let x = 0; x < xd - 1; x++) {
      const i1 = x + z * xd, i2 = x + (z + 1) * xd, i3 = x + 1 + (z + 1) * xd, i4 = x + 1 + z * xd, cell = x + z * (xd - 1);
      tri.set([i1, i3, i2], t * 3); face[t++] = cell; tri.set([i1, i4, i3], t * 3); face[t++] = cell;
    }
    const nc = nT * 3, pos = new Float32Array(nc * 3), idx = new Uint32Array(nc), nrm = new Float32Array(nc * 3), ccw = f.ccw !== false, perV = f.normalPerVertex !== false;
    const fn = new Array(nT), nl = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    for (let k = 0; k < nT; k++) {
      const a = tri[k * 3] * 3, b = tri[k * 3 + 1] * 3, c = tri[k * 3 + 2] * 3;
      const u = [P[c] - P[b], P[c + 1] - P[b + 1], P[c + 2] - P[b + 2]], w = [P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]];
      const n = nl([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]); fn[k] = ccw ? n : [-n[0], -n[1], -n[2]];
    }
    const UN = f.normal && f.normal.f.vector, CO = f.color && f.color.f.color, cw = f.color && f.color.type === 'ColorRGBA' ? 4 : 3, TC = f.texCoord && f.texCoord.f.point, tcw = BR.tcWidth(f.texCoord);
    const col = CO ? new Float32Array(nc * 3) : null, uv = new Float32Array(nc * 2), cper = f.colorPerVertex !== false;
    const byV = new Map();                                      // vertex -> the triangle corners that meet there
    if (perV && !UN) for (let k = 0; k < nT; k++) for (let j = 0; j < 3; j++) { const v = tri[k * 3 + j]; (byV.get(v) || byV.set(v, []).get(v)).push(k); }
    const cc = Math.cos(Math.min(Math.max(f.creaseAngle || 0, 0), Math.PI));
    for (let k = 0; k < nT; k++) for (let j = 0; j < 3; j++) {
      const c = k * 3 + j, v = tri[c], x = v % xd, z = (v / xd) | 0;
      pos[c * 3] = P[v * 3]; pos[c * 3 + 1] = P[v * 3 + 1]; pos[c * 3 + 2] = P[v * 3 + 2];
      if (ccw) { idx[c] = c; } else { idx[k * 3] = k * 3; idx[k * 3 + 1] = k * 3 + 2; idx[k * 3 + 2] = k * 3 + 1; }
      let n;
      if (UN) { const i = (perV ? v : face[k]) * 3; n = [UN[i], UN[i + 1], UN[i + 2]]; }
      else if (!perV || cc >= 1) n = fn[k];
      else { let s = [0, 0, 0]; for (const q of byV.get(v)) { const d = fn[q][0] * fn[k][0] + fn[q][1] * fn[k][1] + fn[q][2] * fn[k][2]; if (d > cc) { s[0] += fn[q][0]; s[1] += fn[q][1]; s[2] += fn[q][2]; } } n = nl(s); }
      nrm[c * 3] = n[0]; nrm[c * 3 + 1] = n[1]; nrm[c * 3 + 2] = n[2];
      if (col) { const i = (cper ? v : face[k]) * cw; col[c * 3] = CO[i]; col[c * 3 + 1] = CO[i + 1]; col[c * 3 + 2] = CO[i + 2]; }
      if (TC) { uv[c * 2] = TC[v * tcw]; uv[c * 2 + 1] = TC[v * tcw + 1]; } else { uv[c * 2] = x / (xd - 1); uv[c * 2 + 1] = z / (zd - 1); }
    }
    return { pos, nrm, col, uv, idx };
  },
  receive(n, field, v) { if (field !== 'set_height') return false; BR.emit(n, 'height', v); return true; },
  changed(body, n, field) { if (field === 'height' || field === 'yScale' || field === 'ccw' || field === 'colorPerVertex' || field === 'normalPerVertex') body.regeo(n); },
});

/* GeoLOD (Geospatial level 1): Note that MFNode rootNode field can contain multiple nodes and has accessType inputOutput. Meanwhile MFNode children field is outputOnly, unlike other X3DGroupi
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('GeoLOD', {
  component: 'Geospatial', level: 1,
  container: 'children',
  defs: {
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    center: ['SFVec3d', INIT, [0, 0, 0]],
    child1Url: ['MFString', INIT, []],
    child2Url: ['MFString', INIT, []],
    child3Url: ['MFString', INIT, []],
    child4Url: ['MFString', INIT, []],
    children: ['MFNode', OUT, []],
    geoOrigin: ['SFNode', INIT, null],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    level_changed: ['SFInt32', OUT, -1],
    metadata: ['SFNode', IO, null],
    range: ['SFFloat', INIT, 10],
    rootNode: ['MFNode', INIT, []],
    rootUrl: ['MFString', INIT, []],
    visible: ['SFBool', IO, true],
  },
  /* Two levels (X_ITE 16.6.0 GeospatialComponent): level 0 draws the root (rootNode, or the scene of rootUrl), level 1 draws the four child scenes together (child1Url .. child4Url, in that order, in the
     GeoLOD's own frame, not placed by position). The level is decided on every frame as `distance < range ? 1 : 0` (strict), the distance being the length of `center` (through the node's geoSystem and
     GeoOrigin, like a GeoLocation) in EYE space, so a parent scale counts; range 0 or below is always level 0; range and center are read on every frame, so they follow a change at run time.
     level_changed starts at -1 and is announced before anything else changes (level_changed, then children). rootNode wins over rootUrl, but rootUrl is fetched anyway. The children are fetched when
     level 1 is first reached (nothing before) and never unloaded or fetched twice. Level 1 is announced at once but the picture keeps the root until all four are finished (loaded, failed or an empty
     url, the latter two count as finished and contribute nothing); `children` then carries the child roots in order. A failed child or an empty list leaves the level 1 picture without it (no urls at all:
     an empty picture). Going back to level 0 sends level_changed 0 and `children` with the root's nodes again. A data:model/x3d+xml url works (fetch). */
  build(body, n, parent, chain) {
    const B = BABYLON, tn = new B.TransformNode(n.def || 'GeoLOD', body.scene); tn.parent = parent;
    const r = { node: n, tn, kids: [], chain: [n, ...chain], lv: -1, rootTN: new B.TransformNode('root', body.scene), kidTN: [], root: { st: 'idle', nodes: [] }, kid: [0, 1, 2, 3].map(() => ({ st: 'idle', nodes: [] })), kidsDone: false };
    r.rootTN.parent = tn;
    for (let i = 0; i < 4; i++) { const t = new B.TransformNode('child' + (i + 1), body.scene); t.parent = tn; t.setEnabled(false); r.kidTN.push(t); }
    body.rec.set(n.id, r); n._r = r; n._ok = null;
    for (const c of n.f.rootNode) r.kids.push(body.build(c, r.rootTN, r.chain));
    if (n.f.visible === false) tn.setEnabled(false);
    R.bridge.live('geolod').add(n);
    if (n.f.rootUrl.length) { r.root.st = 'loading'; BR.loadWorld(n, n.f.rootUrl[0]).then((w) => { if (tn.isDisposed()) return; r.root.st = 'complete'; r.root.nodes = w.children.slice(); if (!n.f.rootNode.length) for (const c of r.root.nodes) r.kids.push(body.build(c, r.rootTN, r.chain)); if (r.lv === 0) BR.geoLodChildren(n); }).catch(() => { r.root.st = 'failed'; }); }
    else r.root.st = 'complete';
    return r;
  },
  changed(body, n, field) { const r = n._r; if (r && !r.tn.isDisposed() && field === 'visible') r.tn.setEnabled(n.f.visible !== false); },
  tick(n, now) {
    const body = R.bridge.body, r = n._r; if (!body || !r || r.tn.isDisposed() || !body.scene.activeCamera) return;
    const V = BABYLON.Vector3, f = n.f, l = BR.geo.local(n, f.center), p = V.TransformCoordinates(new V(l[0], l[1], l[2]), r.tn.computeWorldMatrix(true));
    const lv = V.Distance(p, body.scene.activeCamera.globalPosition) < Math.fround(f.range) ? 1 : 0;
    if (lv === r.lv) return;
    r.lv = lv; BR.fire(n, 'level_changed', lv);
    if (lv === 0) { r.kidsDone = false; BR.geoLodShow(r); BR.geoLodChildren(n); return; }
    for (let i = 0; i < 4; i++) {
      const k = r.kid[i], u = f['child' + (i + 1) + 'Url'];
      if (k.st !== 'idle') continue;
      if (!u.length) { k.st = 'complete'; continue; }
      k.st = 'loading';
      BR.loadWorld(n, u[0]).then((w) => { if (r.tn.isDisposed()) return; k.nodes = w.children.slice(); for (const c of k.nodes) r.kids.push(body.build(c, r.kidTN[i], r.chain)); k.st = 'complete'; BR.geoLodKids(n); }).catch(() => { k.st = 'failed'; BR.geoLodKids(n); });
    }
    BR.geoLodKids(n);
  },
});
BR.geoLodShow = (r) => { const on = r.lv === 1 && r.kidsDone; r.rootTN.setEnabled(!on); r.kidTN.forEach((t) => t.setEnabled(on)); };
BR.geoLodChildren = (n) => { const r = n._r; if (r.lv !== 0) return; const rn = n.f.rootNode; if (rn.length) BR.fire(n, 'children', rn.slice()); else if (r.root.st === 'complete') BR.fire(n, 'children', r.root.nodes.slice()); };
BR.geoLodKids = (n) => {             // level 1: once all four are finished the children replace the root
  const r = n._r; if (r.lv !== 1 || r.kid.some((k) => k.st === 'idle' || k.st === 'loading')) return;
  r.kidsDone = true; BR.geoLodShow(r); BR.fire(n, 'children', r.kid.flatMap((k) => k.nodes));
};

/* GeoLocation (Geospatial level 1): GeoLocation positions a regular X3D model onto the earth's surface.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('GeoLocation', {
  component: 'Geospatial', level: 1,
  container: 'children',
  defs: {
    addChildren: ['MFNode', IN, []],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    children: ['MFNode', IO, []],
    geoCoords: ['SFVec3d', IO, [0, 0, 0]],
    geoOrigin: ['SFNode', INIT, null],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    metadata: ['SFNode', IO, null],
    removeChildren: ['MFNode', IN, []],
    visible: ['SFBool', IO, true],
  },
  /* A Transform whose matrix is the placement at geoCoords: local +Y is the ellipsoid normal (up), +X east, -Z north, whether or not the GeoOrigin has rotateYUp; the origin is subtracted from
     the translation (or, with rotateYUp, the whole frame is expressed in the origin's frame). Children are drawn in that frame. The matrix is computed in double precision (BR.geo.locationMatrix)
     and handed to a TransformNode. A change of geoCoords or of the GeoOrigin moves the children in the same timestamp. */
  build(body, n, parent, chain) { const r = body.buildGroup(n, parent, chain); BR.geo.place(body, n, r); return r; },
  changed(body, n, field) {
    const r = body.rec.get(n.id); if (!r || !r.tn) return;
    if (field === 'geoCoords') BR.geo.place(body, n, r); else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false);
  },
});
/* placement shared by GeoLocation and GeoTransform: compute the 4x4 in double precision, then give the TransformNode position, rotation and scale (decomposed here so the translation keeps its
   digits until Babylon builds its own 32-bit world matrix) */
{
  const G = BR.geo, mul = (a, b) => G.mul(a, b);
  const rotM = (a, ang) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1, x = a[0] / l, y = a[1] / l, z = a[2] / l, c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
    return [c + x * x * t, x * y * t + z * s, x * z * t - y * s, 0, x * y * t - z * s, c + y * y * t, y * z * t + x * s, 0, x * z * t + y * s, y * z * t - x * s, c + z * z * t, 0, 0, 0, 0, 1];
  };
  const scaleM = (s) => [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, 0, 0, 0, 1];
  const transM = (t) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1];
  G.transformMatrix = (T, R, S, SR) => [rotM(SR, -SR[3]), scaleM(S), rotM(SR, SR[3]), rotM(R, R[3]), transM(T)].reduce((a, b) => mul(a, b));
  G.matrixOf = (n) => {
    const f = n.f;
    if (n.type === 'GeoLocation') return G.locationMatrix(n, f.geoCoords);
    const L = G.locationMatrix(n, f.geoCenter);                         // GeoTransform: L^-1 * M * L
    return mul(mul(G.inv(L), G.transformMatrix(f.translation, f.rotation, f.scale, f.scaleOrientation)), L);
  };
  G.apply = (tn, m) => {                                                  // row-vector 4x4 (doubles) -> position, rotationQuaternion, scaling of a TransformNode
    const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
    const det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]), fl = det < 0 ? -1 : 1;
    const R = BABYLON.Matrix.FromValues(m[0] / sx, m[1] / sx, m[2] / sx, 0, m[4] / sy, m[5] / sy, m[6] / sy, 0, m[8] / sz, m[9] / sz, m[10] / sz, 0, 0, 0, 0, 1);
    tn.position.set(m[12], m[13], m[14]); tn.scaling.set(sx, sy, sz * fl);
    if (fl < 0) { R.setRowFromFloats(2, -R.m[8], -R.m[9], -R.m[10], 0); }
    tn.rotationQuaternion = BABYLON.Quaternion.FromRotationMatrix(R);
  };
  G.place = (body, n, r) => {
    r ||= body.rec.get(n.id); if (!r || !r.tn) return;
    G.apply(r.tn, G.matrixOf(n));
  };
}

/* GeoMetadata (Geospatial level 1): GeoMetadata includes a generic subset of metadata about the geographic data.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('GeoMetadata', {
  component: 'Geospatial', level: 1,
  container: 'children',
  defs: {
    autoRefresh: ['SFTime', IO, 0],
    autoRefreshTimeLimit: ['SFTime', IO, 3600],
    data: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    load: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    summary: ['MFString', IO, []],
    url: ['MFString', IO, []],
  },
  // X_ITE 16.6.0: the node stores its fields and does nothing else. The url is never fetched (requestImmediateLoad is an empty function there: not at load, not after `load` or `url` change), `summary` is never
  // read, and the nodes in `data` are parsed and never drawn (a node DEFined in `data` can still be USEd elsewhere and drawn there). No build: the body ignores the node and does not walk its `data`.
});

/* GeoOrigin (Geospatial level 1): GeoOrigin is deprecated and discouraged (but nevertheless allowed) in X3D version 3.3. GeoOrigin is restored in X3D version 4.0 for special use on devices with
   limited precision.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('GeoOrigin', {
  component: 'Geospatial', level: 1,
  container: 'geoOrigin',
  defs: {
    geoCoords: ['SFVec3d', IO, [0, 0, 0]],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    metadata: ['SFNode', IO, null],
    rotateYUp: ['SFBool', INIT, false],
  },
  /* A data holder: it draws nothing and emits nothing but geoCoords_changed. The nodes that name it as geoOrigin (GeoCoordinate, GeoLocation, GeoTransform, GeoViewpoint, GeoElevationGrid) read
     it at use (BR.geo.ctx), and a run time change of geoCoords makes each of them redo its part in the same timestamp: the geometry data is dropped, a placement matrix is rebuilt, the camera is
     placed again. X_ITE does the same (the dependent node is dirtied after the origin matrix is rebuilt, so it never sees a stale origin). */
  changed(body, n, field) {
    if (field !== 'geoCoords' && field !== 'geoSystem' && field !== 'rotateYUp') return;
    for (const u of BR.geo.users(body.world, n)) {
      u._geoCtx = null; u.version = (u.version || 0) + 1;
      if (u.type === 'GeoCoordinate') body.geometryChanged(u);
      else if (u.type === 'GeoElevationGrid') body.regeo(u);
      else if (u.type === 'GeoLocation' || u.type === 'GeoTransform') BR.geo.place(body, u);
      else if (u.type === 'GeoViewpoint') body.viewpointChanged(u, 'position');
    }
  },
});

/* GeoPositionInterpolator (Geospatial level 1): GeoPositionInterpolator animates objects within a geographic coordinate system.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('GeoPositionInterpolator', {
  component: 'Geospatial', level: 1,
  container: 'children',
  defs: {
    geoOrigin: ['SFNode', INIT, null],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    geovalue_changed: ['SFVec3d', OUT, [0, 0, 0]],
    key: ['MFFloat', IO, []],
    keyValue: ['MFVec3d', IO, []],
    metadata: ['SFNode', IO, null],
    set_fraction: ['SFFloat', IN, 0],
    value_changed: ['SFVec3f', OUT, [0, 0, 0]],
  },
  /* X_ITE 16.6.0: the keys pick a segment like any interpolator (a fraction equal to an inner key takes the LATER segment at weight 0, so duplicate keys make a step; below the first key the first
     value, above the last the last), and the path inside it is a great circle about the earth's centre (about the GeoOrigin's point when there is one) with the radius changed linearly: the
     middle of latitude 0 to latitude 60 is latitude 30.083 and 2.66 km below the ellipsoid, not (30, 0, 0). value_changed is that point in local metres (BR.geo.local frame), geovalue_changed the
     same point in the node's geoSystem. Both are sent on every set_fraction, geovalue_changed first, also when the value did not change. Before any input both hold the first key value. */
  init(n) { BR.geo.interp(n, 0, false); },
  receive(n, field, v) {
    if (field !== 'set_fraction') return false;
    n.f.set_fraction = v; BR.geo.interp(n, v, true); return true;
  },
});
{
  const G = BR.geo;
  G.interp = (n, fr, emit) => {
    const key = n.f.key || [], len = key.length; if (!len) return;
    let kvs = n.f.keyValue || []; if (kvs.length && typeof kvs[0] === 'number') { const t = []; for (let i = 0; i + 2 < kvs.length; i += 3) t.push([kvs[i], kvs[i + 1], kvs[i + 2]]); kvs = t; }   // a list set through the SAI is flat
    const kv = (i) => { const e = kvs[Math.min(i, kvs.length - 1)]; return e ? Array.from(e) : [0, 0, 0]; };   // a short keyValue is padded with its last value
    const at = (i0, i1, t) => {
      const k0 = G.local(n, kv(i0)), k1 = G.local(n, kv(i1)), L0 = Math.hypot(...k0), L1 = Math.hypot(...k1);
      const u0 = L0 ? k0.map((x) => x / L0) : [0, 0, 0], u1 = L1 ? k1.map((x) => x / L1) : [0, 0, 0];
      const c = u0[0] * u1[0] + u0[1] * u1[1] + u0[2] * u1[2], om = Math.acos(Math.max(-1, Math.min(1, c)));
      let d; if (c >= 1) d = u0; else { const s = Math.sin(om), a = Math.sin((1 - t) * om) / s, b = Math.sin(t * om) / s; d = [a * u0[0] + b * u1[0], a * u0[1] + b * u1[1], a * u0[2] + b * u1[2]]; }
      const r = L0 + t * (L1 - L0), p = [d[0] * r, d[1] * r, d[2] * r];
      return [p, G.geoOf(n, p)];
    };
    let out;
    if (len === 1) out = at(0, 0, 0);
    else if (fr <= key[0]) out = at(0, 1, 0);
    else {
      let i1 = 0; while (i1 < len && !(key[i1] > fr)) i1++;
      if (i1 === len) out = at(len - 2, len - 1, 1);
      else { const i0 = i1 - 1, w = Math.max(0, Math.min(1, (fr - key[i0]) / (key[i1] - key[i0]))); out = at(i0, i1, w); }
    }
    n.f.geovalue_changed = out[1]; n.f.value_changed = out[0];
    if (emit) { BR.emit(n, 'geovalue_changed', out[1]); BR.emit(n, 'value_changed', out[0]); }
  };
}

/* GeoProximitySensor (Geospatial level 2): GeoProximitySensor generates events when the viewer enters, exits and moves within a region of space (defined by a box).
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('GeoProximitySensor', {
  component: 'Geospatial', level: 2,
  container: 'children',
  defs: {
    center: ['SFVec3d', IO, [0, 0, 0]],
    centerOfRotation_changed: ['SFVec3f', OUT, [0, 0, 0]],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    enterTime: ['SFTime', OUT, 0],
    exitTime: ['SFTime', OUT, 0],
    geoCenter: ['SFVec3d', IO, [0, 0, 0]],
    geoCoord_changed: ['SFVec3d', OUT, [0, 0, 0]],
    geoOrigin: ['SFNode', INIT, null],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    orientation_changed: ['SFRotation', OUT, [0, 0, 1, 0]],
    position_changed: ['SFVec3f', OUT, [0, 0, 0]],
    size: ['SFVec3f', IO, [0, 0, 0]],
  },
  /* A ProximitySensor that also reports the viewer's geographic position (X_ITE 16.6.0 wraps one). Active while the camera is inside the box `size` around `center`, in the frame of the sensor's parent;
     size 0 0 0 is never active, size -1 -1 -1 is always inside, the test is inclusive. `geoCenter` is copied raw to `center` when it is WRITTEN at run time (no conversion), the attribute in a file is
     ignored. Enter: isActive, enterTime, geoCoord_changed, position_changed, orientation_changed, centerOfRotation_changed (all sent). While inside each is sent only when it changes. Exit: the last
     position outside is announced first (geoCoord_changed, position_changed), then isActive false, exitTime. geoCoord_changed is the sensor-local position read through the geoSystem and GeoOrigin
     (BR.geo.geoOf), as X_ITE does. Checked every frame against the pose of the camera (the body has no frame of lag where X_ITE has one). Disabled while active: one isActive false and one exitTime
     (X_ITE sends both twice). */
  receive(n, field, v) { if (field === 'geoCenter') R.receive(n, 'center', v); return false; },
  build(body, n, parent) { n._tn = parent; return null; },
  tick(n, now) {
    const body = R.bridge.body, f = n.f; if (!body || !n._tn || !body.pose) return;
    const V = BABYLON.Vector3, P = body.pose, M = n._tn.computeWorldMatrix(true), inv = M.clone().invert();
    const loc = (a) => { const p = V.TransformCoordinates(new V(a[0], a[1], a[2]), inv); return [p.x, p.y, p.z]; };
    const sz = f.size, off = sz[0] === 0 && sz[1] === 0 && sz[2] === 0, always = sz[0] === -1 && sz[1] === -1 && sz[2] === -1;
    let inside = false, pos = null, ori = null, cor = null;
    if (f.enabled !== false && !off) {
      pos = loc(P.pos); cor = loc(P.center);
      const s = new V(), q = new BABYLON.Quaternion(), t = new V(); M.decompose(s, q, t);
      ori = BR.q.toRot(BR.q.mul(BR.q.inv([q.x, q.y, q.z, q.w]), P.q));
      const c = f.center, h = sz.map((x) => x / 2);
      inside = always || (pos[0] >= c[0] - h[0] && pos[0] <= c[0] + h[0] && pos[1] >= c[1] - h[1] && pos[1] <= c[1] + h[1] && pos[2] >= c[2] - h[2] && pos[2] <= c[2] + h[2]);
    }
    const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-9);
    const out = (all) => {
      if (all || !same(n._pos, pos)) { if (n.type === 'GeoProximitySensor') BR.fire(n, 'geoCoord_changed', Array.from(BR.geo.geoOf(n, pos))); BR.fire(n, 'position_changed', pos); }
      if (all || !same(n._ori, ori)) BR.fire(n, 'orientation_changed', ori);
      if (all || !same(n._cor, cor)) BR.fire(n, 'centerOfRotation_changed', cor);
      n._pos = pos; n._ori = ori; n._cor = cor;
    };
    if (inside) {
      if (!f.isActive) { BR.fire(n, 'isActive', true); BR.fire(n, 'enterTime', now); out(true); } else out(false);
    } else if (f.isActive) {
      if (pos) out(false);                                  // the position outside is announced before the exit
      BR.fire(n, 'isActive', false); BR.fire(n, 'exitTime', now); n._pos = n._ori = n._cor = null;
    }
  },
});

/* ProximitySensor (EnvironmentalSensor level 1): the box test of the sensor above, without the geographic output. Its fields are in the reader's own table. */
BR.node('ProximitySensor', { build(body, n, parent) { n._tn = parent; return null; }, tick(n, now) { BR.specs.get('GeoProximitySensor').tick(n, now); } });

/* GeoTouchSensor (Geospatial level 1): GeoTouchSensor returns geographic coordinates for the object being selected.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('GeoTouchSensor', {
  component: 'Geospatial', level: 1,
  container: 'children',
  defs: {
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    geoOrigin: ['SFNode', INIT, null],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    hitGeoCoord_changed: ['SFVec3d', OUT, [0, 0, 0]],
    hitNormal_changed: ['SFVec3f', OUT, [0, 0, 0]],
    hitPoint_changed: ['SFVec3f', OUT, [0, 0, 0]],
    hitTexCoord_changed: ['SFVec2f', OUT, [0, 0]],
    isActive: ['SFBool', OUT, false],
    isOver: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    touchTime: ['SFTime', OUT, 0],
  },
  /* A TouchSensor that also reports where it was hit in geographic terms. The output is `hitGeoCoord_changed` (there is no geoCoords_changed). Hover order: isOver, hitTexCoord_changed,
     hitNormal_changed, hitPoint_changed, hitGeoCoord_changed. hitPoint and hitNormal are in the sensor's own (parent group) frame; hitGeoCoord is that LOCAL hitPoint read through the sensor's geoSystem
     and GeoOrigin (BR.geo.geoOf), which X_ITE 16.6.0 does and which is only the true position of the hit when no Transform or GeoLocation sits above the sensor: followed on purpose. The pointer handling is in
     body-br.js (sensorsFor, setOver, geoHit); a click is the press and release together (isActive true then false, touchTime) and the hit outputs follow it. */
});

/* GeoTransform (Geospatial level 2): GeoTransform is a Grouping node that can contain most nodes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('GeoTransform', {
  component: 'Geospatial', level: 2,
  container: 'children',
  defs: {
    addChildren: ['MFNode', IN, []],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    children: ['MFNode', IO, []],
    geoCenter: ['SFVec3d', IO, [0, 0, 0]],
    geoOrigin: ['SFNode', INIT, null],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    metadata: ['SFNode', IO, null],
    removeChildren: ['MFNode', IN, []],
    rotation: ['SFRotation', IO, [0, 0, 1, 0]],
    scale: ['SFVec3f', IO, [1, 1, 1]],
    scaleOrientation: ['SFRotation', IO, [0, 0, 1, 0]],
    translation: ['SFVec3f', IO, [0, 0, 0]],
    visible: ['SFBool', IO, true],
  },
  /* A Transform conjugated by the local frame at geoCenter: matrix = L^-1 * M * L (X_ITE 16.6.0), L = the placement at geoCenter, M = translation, rotation, scale and scaleOrientation about
     the frame's origin. With no field set the matrix is the identity, so the children stay where the file puts them; translation is along the local axes (east, up, south) at geoCenter, and
     rotation and scale pivot on the geoCenter point. A scale under a scaleOrientation that is not uniform is a shear, which a TransformNode cannot keep (dropped, noted). */
  build(body, n, parent, chain) { const r = body.buildGroup(n, parent, chain); BR.geo.place(body, n, r); return r; },
  changed(body, n, field) {
    const r = body.rec.get(n.id); if (!r || !r.tn) return;
    if (['translation', 'rotation', 'scale', 'scaleOrientation', 'geoCenter'].includes(field)) BR.geo.place(body, n, r); else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false);
  },
});

/* GeoViewpoint (Geospatial level 1): GeoViewpoint specifies viewpoints using geographic coordinates.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('GeoViewpoint', {
  component: 'Geospatial', level: 1,
  container: 'children',
  defs: {
    bindTime: ['SFTime', OUT, 0],
    centerOfRotation: ['SFVec3d', IO, [0, 0, 0]],
    description: ['SFString', IO, ""],
    farDistance: ['SFFloat', IO, -1],
    fieldOfView: ['SFFloat', IO, 0.785398],
    geoOrigin: ['SFNode', INIT, null],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    isBound: ['SFBool', OUT, false],
    jump: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    navigationInfo: ['SFNode', IO, null],
    nearDistance: ['SFFloat', IO, -1],
    orientation: ['SFRotation', IO, [0, 0, 1, 0]],
    position: ['SFVec3d', IO, [0, 0, 100000]],
    retainUserOffsets: ['SFBool', IO, false],
    set_bind: ['SFBool', IN, false],
    speedFactor: ['SFFloat', INIT, 1.0],
    viewAll: ['SFBool', IO, false],
  },
  /* A camera node bound like Viewpoint. X_ITE 16.6.0 (and the 4.0 XSD) has no set_position, set_orientation, position_changed, geoCoord, elevationScale or navType: this table has none either, and
     the camera never writes `position` (navigation keeps private offsets). The pose is computed in BR.geo (see body-br.js "GeoViewpoint"): position = the local metres of `position`, orientation =
     the frame at `position` (east, up, south: identity looks NORTH with up along the ellipsoid normal, right = east) composed with the field orientation applied inside that frame; centerOfRotation
     is a geographic point too. fieldOfView outside (0, pi) falls back to pi/4 as in X_ITE; near is nearDistance or 0.125, far farDistance or 1e9. The speed factor is (max(height, 0) + 10) / 10
     times speedFactor (X_ITE's own model; reported by BR.geo.speedOf). */
  receive(n, field, v) { if (field !== 'set_bind') return false; if (R.hooks && R.hooks.bind) R.hooks.bind(n, !!v); return true; },
  build(body, n, parent) {
    const r = { node: n, parent, tn: parent }; body.rec.set(n.id, r);
    (body.viewpoints ||= []).includes(n) || body.viewpoints.push(n); (body.vpParent ||= new Map()).set(n, parent);
    return r;
  },
  changed(body, n, field) {
    if (n !== body.bound || !['position', 'orientation', 'centerOfRotation', 'fieldOfView', 'nearDistance', 'farDistance'].includes(field)) return;
    body.pose = body.vpPose(n); body.tr = null; body.applyCamera();
  },
});
BR.geo.speedOf = (n) => {                                  // X_ITE's navigation speed: (height above the ellipsoid, at least 0, + 10) / 10 times speedFactor
  const C = BR.geo.ctx(n), g = BR.geo.toECEF(C.S, n.f.position), h = BR.geo.fromECEF(Object.assign({}, C.S, { sys: 'GD', lonFirst: false }), g)[2];
  return (Math.max(h, 0) + 10) / 10 * (n.f.speedFactor ?? 1);
};

/* HAnimDisplacer (HAnim level 1): displaces the coordinates of a joint's skin (or a segment's shapes) by `displacements` on the coordinates in `coordIndex`, scaled by `weight`.
   Babylon: one MorphTarget per displacer and skin mesh (HAnimHumanoid.js morphFor), influence = weight, so the weight can be routed and animated. X_ITE 16.6.0 adds the displacement after the skin
   matrices as joint rotation * (displacement * weight); Babylon morphs before skinning, which is the same for a vertex that follows the displacer's joint alone. */
BR.node('HAnimDisplacer', {
  component: 'HAnim', level: 1,
  container: 'displacers',
  defs: {
    coordIndex: ['MFInt32', IO, []],
    description: ['SFString', IO, ''],
    displacements: ['MFVec3f', IO, []],
    metadata: ['SFNode', IO, null],
    name: ['SFString', IO, ''],
    weight: ['SFFloat', IO, 0.0],
  },
  changed(body, n, field) {
    if (field === 'weight') { for (const x of body.world.nodes) { const st = x._hs; if (st && st.disp) for (const t of st.disp.get(n) || []) t.influence = n.f.weight; } }
    else if (field === 'coordIndex' || field === 'displacements') {
      for (const x of body.world.nodes) { if (x.type === 'HAnimHumanoid' && x._hs) BR.hanim.bindSkin(body, x); else if (x.type === 'HAnimSegment' && x._hs) BR.hanim.bindSegment(body, x); }
    }
  },
});

/* HAnimHumanoid (HAnim level 1): the humanoid root. With HAnimJoint, HAnimSegment and HAnimSite (their specs are in the files beside this one) and HAnimDisplacer / HAnimMotion it is the skinned
   character of ISO 19774. The reader knew these four before the bridge (demiurge: a Transform whose skeleton and skin are drawn in their rest pose); this file adds the missing fields and the skin.
   Babylon side: the joints are TransformNodes under the humanoid's own (segments and sites ride them); the skin is real Babylon skinning: one Skeleton whose Bone i is `joints[i]` (its matrix is the
   joint's transform chain in the humanoid's frame, set every frame; the inverse bind matrix is jointBindingPositions/Rotations/Scales as X_ITE 16.6.0 applies them), skinCoordIndex/skinCoordWeight
   turned into per vertex MatricesIndices/Weights (up to 8 influences), a bone with the identity matrix that takes the weight a vertex does not give to joints (X_ITE: skin = v + sum w (J v - v)), and
   the displacers as MorphTargets (weight = influence). The skin is every Shape of the humanoid whose geometry coord is the humanoid's skinCoord (X_ITE's rule). See bridge/knowledge/HANIM-FINDINGS.md. */
{
const H = (BR.hanim ||= {});
const V3 = () => BABYLON.Vector3, MX = () => BABYLON.Matrix;

// X3D Transform fields to a Babylon (row vector) matrix: T * C * R * SR * S * -SR * -C
H.xform = (f) => {
  const M = BABYLON.Matrix, tr = (v) => M.Translation(v[0], v[1], v[2]), rq = (q) => { const m = new M(); new BABYLON.Quaternion(...R.quat.fromAxisAngle(q, q[3])).toRotationMatrix(m); return m; };
  const c = f.center || [0, 0, 0], sr = f.scaleOrientation || [0, 0, 1, 0], S = f.scale || [1, 1, 1], rot = f.rotation || [0, 0, 1, 0], T = f.translation || [0, 0, 0];
  let out = M.Identity();
  for (const p of [tr([-c[0], -c[1], -c[2]]), rq([sr[0], sr[1], sr[2], -sr[3]]), M.Scaling(S[0], S[1], S[2]), rq(sr), rq(rot), tr(c), tr(T)]) out = out.multiply(p);
  return out;
};
// the binding matrix of the joint at index i of `joints` (jointBindingPositions / Rotations / Scales), applied first, as X_ITE does: matrix = Compose(scale, rotation, translation)
H.bind = (hum, i) => {
  const t = hum.f.jointBindingPositions[i], r = hum.f.jointBindingRotations[i], s = hum.f.jointBindingScales[i];
  return BABYLON.Matrix.Compose(new (V3())(...(s || [1, 1, 1])), new BABYLON.Quaternion(...R.quat.fromAxisAngle(r || [0, 0, 1, 0], (r || [0, 0, 1, 0])[3])), new (V3())(...(t || [0, 0, 0])));
};
H.jointParents = (hum) => {      // joint -> parent joint over the skeleton tree
  const parent = new Map();
  const walk = (n, p) => {
    if (!n || parent.has(n)) return;
    if (n.type === 'HAnimJoint') { parent.set(n, p); for (const c of n.f.children) walk(c, n); }
    else if (n.type === 'HAnimSegment' || n.type === 'HAnimSite') for (const c of n.f.children) walk(c, p);
  };
  for (const s of hum.f.skeleton) walk(s, null);
  return parent;
};
H.abs = (j, parents, cache) => {      // the joint's matrix in the humanoid's frame
  if (cache.has(j)) return cache.get(j);
  const p = parents.get(j), m = H.xform(j.f).multiply(p ? H.abs(p, parents, cache) : BABYLON.Matrix.Identity());
  cache.set(j, m); return m;
};
// the coord index of every vertex of the mesh the body made for a geometry node (the same walk geometryData does), or null when the geometry is not one this can follow
H.cornerCoords = (g) => {
  if (g.type === 'IndexedTriangleSet') return { n: g.f.coord.f.point.length / 3, of: (k) => k };
  if (g.type !== 'IndexedFaceSet') return null;
  const ci = g.f.coordIndex, out = []; let face = 0;
  for (let i = 0; i <= ci.length; i++) { if (i === ci.length || ci[i] < 0) { if (face >= 3) for (let k = i - face; k < i; k++) out.push(ci[k]); face = 0; } else face++; }
  return { n: out.length, of: (k) => out[k], list: out };
};

H.skinMeshes = (body, hum, coordNode) => {      // [{ shape record, mesh, geometry node }] for the shapes under hum whose geometry coord is coordNode
  const out = [];
  for (const r of body.rec.values()) {
    if (!r.node || r.node.type !== 'Shape' || !r.meshes || !r.chain.includes(hum)) continue;
    const g = r.node.f.geometry; if (!g || !g.f || g.f.coord !== coordNode) continue;
    for (const mesh of r.meshes) out.push({ r, mesh, g });
  }
  return out;
};

H.unbind = (body, hum) => {
  const st = hum._hs; if (!st) return;
  for (const m of st.meshes || []) { if (m.isDisposed && m.isDisposed()) continue; m.skeleton = null; m.morphTargetManager = null; }
  if (st.skeleton) { try { st.skeleton.dispose(); } catch (e) { /* gone */ } }
  for (const mgr of st.managers || []) { try { mgr.dispose(); } catch (e) { /* gone */ } }
  hum._hs = null;
};

/* build the skeleton, weights and morph targets for a humanoid whose body record exists; safe to call again after any change of the fields it reads */
H.bindSkin = (body, hum) => {
  H.unbind(body, hum);
  const coord = hum.f.skinCoord; if (!coord || !coord.f || !coord.f.point) return;
  const pts = coord.f.point, nC = pts.length / 3, scene = body.scene;
  const parents = H.jointParents(hum);
  const listed = []; hum.f.joints.forEach((j, i) => { if (j && j.type === 'HAnimJoint') listed.push({ j, i }); });
  const sk = new BABYLON.Skeleton('hanim-' + (hum.f.name || hum.def || hum.id), 'hanim' + hum.id, scene);
  const st = (hum._hs = { skeleton: sk, listed, parents, bones: [], meshes: [], managers: [], disp: new Map(), rest: null });
  for (const { j, i } of listed) {
    const bind = H.bind(hum, i), absBind = BABYLON.Matrix.Invert(bind);
    st.bones.push(new BABYLON.Bone(String(j.f.name || j.def || 'joint' + i), sk, null, H.abs(j, parents, new Map()), null, absBind));
  }
  st.rest = new BABYLON.Bone('hanim-rest', sk, null, BABYLON.Matrix.Identity(), null, BABYLON.Matrix.Identity());
  const restIdx = st.bones.length;
  // influences per coord index: joint-centric skinCoordIndex / skinCoordWeight to vertex-centric (bone, weight)
  const infl = Array.from({ length: nC }, () => []);
  listed.forEach(({ j }, bi) => { const ix = j.f.skinCoordIndex, w = j.f.skinCoordWeight; for (let k = 0; k < ix.length; k++) { const wt = w[k]; if (!wt) continue; if (ix[k] >= 0 && ix[k] < nC) infl[ix[k]].push([bi, wt]); } });
  let trimmed = 0;
  for (const meshInfo of H.skinMeshes(body, hum, coord)) {
    const { mesh, g } = meshInfo, cc = H.cornerCoords(g); if (!cc) { body.note('HAnimHumanoid: skin geometry <' + g.type + '> is not skinned'); continue; }
    const nv = cc.n, idx = new Float32Array(nv * 4), wts = new Float32Array(nv * 4), idx2 = new Float32Array(nv * 4), wts2 = new Float32Array(nv * 4);
    let need8 = false;
    for (let v = 0; v < nv; v++) {
      const c = cc.of(v), list = (infl[c] || []).slice(), sum = list.reduce((a, b) => a + b[1], 0);
      if (Math.abs(1 - sum) > 1e-6) list.push([restIdx, 1 - sum]);      // X_ITE: skin = v + sum w (J v - v): the weight not given to joints stays on the rest position
      if (list.length > 8) { list.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])); list.length = 8; trimmed++; }
      if (!list.length) list.push([restIdx, 1]);
      for (let k = 0; k < list.length; k++) { const o = v * 4 + (k % 4); if (k < 4) { idx[o] = list[k][0]; wts[o] = list[k][1]; } else { idx2[o] = list[k][0]; wts2[o] = list[k][1]; need8 = true; } }
    }
    const geo = mesh.geometry; if (!geo) continue;
    geo.setVerticesData(BABYLON.VertexBuffer.MatricesIndicesKind, idx, false, 4);
    geo.setVerticesData(BABYLON.VertexBuffer.MatricesWeightsKind, wts, false, 4);
    if (need8) { geo.setVerticesData(BABYLON.VertexBuffer.MatricesIndicesExtraKind, idx2, false, 4); geo.setVerticesData(BABYLON.VertexBuffer.MatricesWeightsExtraKind, wts2, false, 4); }
    mesh.numBoneInfluencers = need8 ? 8 : 4; mesh.skeleton = sk; mesh.alwaysSelectAsActiveMesh = true;      // the rest pose bounds would cull a bent skin
    st.meshes.push(mesh); (st.info ||= []).push(meshInfo);
  }
  if (trimmed) body.note('HAnimHumanoid: ' + trimmed + ' skin vertices have more than 8 joint influences; the 8 largest are kept (X_ITE 16.6.0 has no limit)');
  H.bindMorphs(body, hum, coord, st.info || []);
  H.update(hum);
};

/* displacers as morph targets: one target per displacer and mesh, dense (rest positions + the displacements of the displacer's coordIndex entries), influence = weight */
H.morphFor = (body, st, mesh, g, displacers) => {
  const cc = H.cornerCoords(g); if (!cc || !displacers.length) return;
  const geo = mesh.geometry, base = geo && geo.getVerticesData(BABYLON.VertexBuffer.PositionKind); if (!base) return;
  const mgr = new BABYLON.MorphTargetManager(body.scene); st.managers.push(mgr);
  for (const d of displacers) {
    const pos = Float32Array.from(base), ci = d.f.coordIndex, dp = d.f.displacements; let any = false;
    for (let v = 0; v < cc.n; v++) { const c = cc.of(v); for (let k = 0; k < ci.length; k++) if (ci[k] === c && dp[k]) { pos[v * 3] += dp[k][0]; pos[v * 3 + 1] += dp[k][1]; pos[v * 3 + 2] += dp[k][2]; any = true; } }
    if (!any) continue;
    const t = new BABYLON.MorphTarget('hanim-disp-' + (d.f.name || d.def || d.id), d.f.weight, body.scene); t.setPositions(pos); mgr.addTarget(t);
    (st.disp.get(d) || st.disp.set(d, []).get(d)).push(t);
  }
  if (mgr.numTargets) mesh.morphTargetManager = mgr; else { mgr.dispose(); st.managers.pop(); }
};
H.bindMorphs = (body, hum, coord, info) => {
  const st = hum._hs, byJoint = [];
  for (const { j } of st.listed) for (const d of j.f.displacers || []) if (d && d.type === 'HAnimDisplacer') byJoint.push(d);
  for (const { mesh, g } of info) H.morphFor(body, st, mesh, g, byJoint);
};
// a segment's displacers move the vertices of the coord it names, in the segment's own frame, on the shapes inside the segment
H.bindSegment = (body, seg) => {
  H.unbindSegment(seg);
  const coord = seg.f.coord, ds = (seg.f.displacers || []).filter((d) => d && d.type === 'HAnimDisplacer'); if (!coord || !ds.length) return;
  const st = (seg._hs = { managers: [], disp: new Map(), meshes: [] });
  for (const r of body.rec.values()) {
    if (!r.node || r.node.type !== 'Shape' || !r.meshes || !r.chain.includes(seg)) continue;
    const g = r.node.f.geometry; if (!g || !g.f || g.f.coord !== coord) continue;
    for (const mesh of r.meshes) { H.morphFor(body, st, mesh, g, ds); st.meshes.push(mesh); }
  }
};
H.unbindSegment = (seg) => {
  const st = seg._hs; if (!st) return;
  for (const m of st.meshes) if (!(m.isDisposed && m.isDisposed())) m.morphTargetManager = null;
  for (const mgr of st.managers) { try { mgr.dispose(); } catch (e) { /* gone */ } }
  seg._hs = null;
};

// the joint matrices of every bone, every frame (cheap: one product chain per joint)
H.update = (hum) => {
  const st = hum._hs; if (!st) return;
  const cache = new Map();
  st.listed.forEach(({ j }, i) => st.bones[i].updateMatrix(H.abs(j, st.parents, cache), false, true));
};
// numbers for the tests: the bone matrices (flat, Babylon row vector layout) and the skinned position of every coord index
H.probe = (body, def) => {
  const hum = body.world.nodes.find((n) => n.def === def && n.type === 'HAnimHumanoid'); if (!hum || !hum._hs) return null;
  const st = hum._hs; st.skeleton.prepare(true);
  const mats = Array.from(st.skeleton.getTransformMatrices(st.meshes[0]) || []);
  const bones = st.listed.map((_, i) => mats.slice(i * 16, i * 16 + 16));
  // the skinned position of every coord index by the vertex shader's own formula on the mesh's buffers (Babylon's CPU skinning, mesh.getPositionData, skips weights <= 0, and a vertex whose joints weigh more than 1 gets a negative weight on the rest bone)
  const pos = {};
  for (const { mesh, g } of st.info || []) {
    const cc = H.cornerCoords(g), geo = mesh.geometry; if (!cc || !geo) continue;
    const K = BABYLON.VertexBuffer, P = geo.getVerticesData(K.PositionKind), I = geo.getVerticesData(K.MatricesIndicesKind), W = geo.getVerticesData(K.MatricesWeightsKind);
    const I2 = geo.getVerticesData(K.MatricesIndicesExtraKind), W2 = geo.getVerticesData(K.MatricesWeightsExtraKind), mgr = mesh.morphTargetManager;
    for (let v = 0; v < cc.n; v++) {
      const c = cc.of(v); if (pos[c]) continue;
      let p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
      if (mgr) for (let t = 0; t < mgr.numTargets; t++) { const tg = mgr.getTarget(t), tp = tg.getPositions(); for (let a = 0; a < 3; a++) p[a] += (tp[v * 3 + a] - P[v * 3 + a]) * tg.influence; }
      const m = new Array(16).fill(0), add = (bi, w) => { for (let k = 0; k < 16; k++) m[k] += mats[bi * 16 + k] * w; };
      for (let k = 0; k < 4; k++) { add(I[v * 4 + k], W[v * 4 + k]); if (I2) add(I2[v * 4 + k], W2[v * 4 + k]); }
      pos[c] = [p[0] * m[0] + p[1] * m[4] + p[2] * m[8] + m[12], p[0] * m[1] + p[1] * m[5] + p[2] * m[9] + m[13], p[0] * m[2] + p[1] * m[6] + p[2] * m[10] + m[14]];
    }
  }
  return { bones, rest: mats.slice(st.listed.length * 16, st.listed.length * 16 + 16), coords: Object.keys(pos).map(Number).sort((a, b) => a - b).map((c) => pos[c]) };
};

H.buildGroup = (body, n, parent, chain, transform) => {      // joint, segment, site: a TransformNode, children built
  const tn = new BABYLON.TransformNode(n.def || n.type, body.scene); tn.parent = parent;
  const r = { node: n, tn, kids: [], chain: [n, ...chain] };
  body.rec.set(n.id, r);
  if (transform) body.applyTransform(n, tn);
  for (const c of n.f.children) r.kids.push(body.build(c, tn, r.chain));
  if (n.f.visible === false) tn.setEnabled(false);
  return r;
};
H.groupChanged = (body, n, field, transform) => {
  const r = body.rec.get(n.id); if (!r || !r.tn) return;
  if (field === 'children') { body.rebuildGroup(n); if (n.type === 'HAnimSegment') H.bindSegment(body, n); H.rebindAll(body); }
  else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false);
  else if (transform && ['translation', 'rotation', 'scale', 'center', 'scaleOrientation'].includes(field)) body.applyTransform(n, r.tn);
};
H.rebindAll = (body) => { for (const r of body.rec.values()) if (r.node && r.node.type === 'HAnimHumanoid' && r.hum) H.bindSkin(body, r.node); };

const EXT = {
  description: ['SFString', IO, ''], addChildren: ['MFNode', IN, []], removeChildren: ['MFNode', IN, []],
  bboxCenter: ['SFVec3f', INIT, [0, 0, 0]], bboxSize: ['SFVec3f', INIT, [-1, -1, -1]], bboxDisplay: ['SFBool', IO, false],
};
H.EXT = EXT;

BR.node('HAnimHumanoid', {
  component: 'HAnim', level: 1,
  extend: { HAnimHumanoid: {
    description: EXT.description, loa: ['SFInt32', IO, -1],
    bboxCenter: EXT.bboxCenter, bboxSize: EXT.bboxSize, bboxDisplay: EXT.bboxDisplay,
    jointBindingPositions: ['MFVec3f', IO, []], jointBindingRotations: ['MFRotation', IO, []], jointBindingScales: ['MFVec3f', IO, []],
    motions: ['MFNode', IO, []], motionsEnabled: ['MFBool', IO, []], skinBindingCoords: ['SFNode', IO, null], skinBindingNormals: ['SFNode', IO, null],
    displacers: ['MFNode', IO, []],
  } },
  build(body, n, parent, chain) {
    const tn = new BABYLON.TransformNode(n.def || 'HAnimHumanoid', body.scene); tn.parent = parent;
    const r = { node: n, tn, kids: [], chain: [n, ...chain], hum: true };
    body.rec.set(n.id, r);
    body.applyTransform(n, tn);
    for (const c of [...n.f.skeleton, ...n.f.skin]) r.kids.push(body.build(c, tn, r.chain));
    if (n.f.visible === false) tn.setEnabled(false);
    for (const x of body.world.nodes) if (x.type === 'HAnimSegment' && x.f.displacers.length && body.rec.get(x.id)) H.bindSegment(body, x);
    H.bindSkin(body, n);
    if (!body._hanimObs) {
      body._hanimObs = body.scene.onBeforeRenderObservable.add(() => { for (const rec of body.rec.values()) if (rec.hum && rec.node._hs) H.update(rec.node); });
    }
    tn.onDisposeObservable.add(() => H.unbind(body, n));
    return r;
  },
  changed(body, n, field) {
    const r = body.rec.get(n.id); if (!r || !r.tn) return;
    if (['translation', 'rotation', 'scale', 'center', 'scaleOrientation'].includes(field)) body.applyTransform(n, r.tn);
    else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false);
    else if (['skinCoord', 'joints', 'jointBindingPositions', 'jointBindingRotations', 'jointBindingScales', 'skinNormal', 'skin'].includes(field)) {
      if (field === 'skin') { for (const k of r.kids.slice(n.f.skeleton.length)) body.disposeRec(k); r.kids = r.kids.slice(0, n.f.skeleton.length); for (const c of n.f.skin) r.kids.push(body.build(c, r.tn, r.chain)); }
      H.bindSkin(body, n);
    }
  },
  dispose(n) { n._hs = null; },
});

}

/* HAnimJoint (HAnim level 1): a joint of the skeleton, a Transform (translation, rotation, scale, center ...) with the skin binding lists skinCoordIndex / skinCoordWeight and the displacers.
   The reader knew it before the bridge; the skin it moves is bound in HAnimHumanoid.js (one Babylon Bone per entry of the humanoid's joints list). */
BR.node('HAnimJoint', {
  component: 'HAnim', level: 1,
  extend: { HAnimJoint: Object.assign({}, BR.hanim.EXT, { displacers: ['MFNode', IO, []], stiffness: ['MFFloat', IO, [0, 0, 0]], llimit: ['MFFloat', IO, [0, 0, 0]], ulimit: ['MFFloat', IO, [0, 0, 0]] }) },
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  build(body, n, parent, chain) { return BR.hanim.buildGroup(body, n, parent, chain, true); },
  changed(body, n, field) {
    BR.hanim.groupChanged(body, n, field, true);
    if (field === 'skinCoordIndex' || field === 'skinCoordWeight' || field === 'displacers') BR.hanim.rebindAll(body);
  },
});

/* HAnimMotion (HAnim level 2): frame by frame playback of motion data (BVH style channels) onto the joints of the HAnimHumanoid that lists the motion in `motions`.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written and follows X_ITE 16.6.0 where the standard is silent (see bridge/knowledge/HANIM-FINDINGS.md):
     channels      "N chan chan ..., N chan ..." one group per entry of `joints`; names Xposition .. Zscale, the number is the channel count of the group. Rotation channels are Euler angles in
                   degrees, composed in the order the channels appear (a group with fewer than three rotation channels is padded with the missing axes in X Y Z order)
     values        frameCount x (all channels) numbers; frameCount = floor(values / channels), written to the output field frameCount
     playback      a TimeSensor-like cycle of (frameCount - 1) * frameDuration seconds over the fraction range startFrame .. endFrame, started at load and by enabled TRUE, driving the joints
                   through a linear (position, scale) or slerp (rotation) interpolation between the frames; frameIndex poses the joints at one frame while the motion is not playing
   Joints are found by name among the humanoid's `joints` list ("HumanoidRoot" is also humanoid_root, a joint named IGNORED is skipped). */
{
const H = (BR.hanim ||= {});

// the gl-matrix Euler to quaternion formulas (MIT), one per axis order: the order a BVH channel list has is the order the rotations compose in
H.euler = (x, y, z, order) => {
  x /= 2; y /= 2; z /= 2;
  const sx = Math.sin(x), sy = Math.sin(y), sz = Math.sin(z), cx = Math.cos(x), cy = Math.cos(y), cz = Math.cos(z);
  switch (order) {
    case 'ZYX': return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
    case 'YXZ': return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
    case 'ZXY': return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz + sx * sy * cz, cx * cy * cz - sx * sy * sz];
    case 'YZX': return [sx * cy * cz + cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz - sx * sy * sz];
    case 'XZY': return [sx * cy * cz - cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz + sx * sy * cz, cx * cy * cz + sx * sy * sz];
    default: return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz + sx * sy * cz, cx * cy * cz - sx * sy * sz];      // XYZ
  }
};
const fract = (x) => x - Math.floor(x), clampN = (x, a, b) => Math.min(Math.max(x, a), b);
const words = (s) => String(s).replace(/^[\s,]+|[\s,]+$/g, '').split(/[\s,]+/).filter((w) => w.length);
H.motionJoints = (s) => String(s).replace(/^[\s,]+|[\s,]+$/g, '').split(/[\s,]+/);      // an empty string is one empty name, as the reference does
H.motionChannels = (s) => String(s).replace(/^[\s,\d]+|[\s,\d]+$/g, '').split(/[\s,]+\d+[\s,]+/).map((g) => words(g));

/* the animation tables: per joint { translation, rotation, scale } each { k: [key], v: [value] } (rotation values are quaternions x y z w); frameCount */
H.motionTables = (n) => {
  const chan = H.motionChannels(n.f.channels), vals = n.f.values, total = chan.reduce((a, c) => a + c.length, 0);
  const fc = Math.floor(total ? vals.length / total : 0), tabs = chan.map(() => ({}));
  for (let frame = 0, v = 0; frame < fc; frame++) {
    const key = frame / (fc - 1);
    for (let j = 0; j < chan.length; j++) {
      let P = [0, 0, 0], pc = false, E = [0, 0, 0], ord = '', S = [1, 1, 1], sc = false;
      for (const c of chan[j]) {
        const ax = 'XYZ'.indexOf(c[0]), kind = c.slice(1);
        if (ax >= 0 && kind === 'position') { pc = true; P[ax] = vals[v++]; }
        else if (ax >= 0 && kind === 'rotation') { ord += c[0]; E[ax] = vals[v++] * Math.PI / 180; }
        else if (ax >= 0 && kind === 'scale') { sc = true; S[ax] = vals[v++]; }
        else v++;
      }
      const t = tabs[j];
      if (pc) { const a = (t.translation ||= { k: [], v: [] }); a.k.push(key); a.v.push(P); }
      if (ord.length) {
        const a = (t.rotation ||= { k: [], v: [] });
        if (ord.length < 3) { for (const o of 'XYZ') if (!ord.includes(o)) ord += o; }
        else if (ord.length > 3) ord = ord.slice(0, 3);
        a.k.push(key); a.v.push(H.euler(E[0], E[1], E[2], ord));
      }
      if (sc) { const a = (t.scale ||= { k: [], v: [] }); a.k.push(key); a.v.push(S); }
    }
  }
  return { fc, tabs };
};
H.motionSample = (tab, name, f) => {
  const ks = BR.keySearch(tab.k, f); if (!ks) return null;
  const a = tab.v[ks[0]], b = tab.v[ks[1]], w = ks[2];
  if (name === 'rotation') return BR.q.toRot(BR.q.slerp(a, b, w));
  return a.map((x, i) => x + (b[i] - x) * w);
};

/* the joints a motion drives: the humanoid that lists it (and has not switched it off in motionsEnabled), joints found by name */
H.motionTarget = (n) => {
  const h = n._hm.h; if (!h) return null;
  const i = h.f.motions.indexOf(n), en = h.f.motionsEnabled || [];
  if (i < 0 || (i < en.length && !en[i])) return null;
  const idx = new Map();
  for (const j of h.f.joints) if (j && j.type === 'HAnimJoint') idx.set(String(j.f.name).trim(), j);
  idx.delete('IGNORED'); idx.set('HumanoidRoot', idx.get('humanoid_root'));
  return idx;
};

H.motionApply = (n, frac) => {
  const st = n._hm; st.lastFrac = frac;
  const idx = H.motionTarget(n); if (!idx || !st.tabs) return;
  const names = H.motionJoints(n.f.joints), en = n.f.channelsEnabled || [];
  for (let j = 0; j < st.tabs.length; j++) {
    if (j < en.length && !en[j]) continue;
    const jn = idx.get(names[j]); if (!jn) continue;
    for (const name of ['translation', 'rotation', 'scale']) {
      const tab = st.tabs[j][name]; if (!tab) continue;
      const v = H.motionSample(tab, name, frac); if (v) receive(jn, name, v);
    }
  }
};

// the TimeSensor range of the motion: fraction at start, first and last fraction of the play range
const range = (n) => {
  const st = n._hm, fc = st.fc, f = n.f;
  const a = clampN(f.startFrame, 0, fc), b = clampN(f.endFrame, 0, fc);
  st.startFrame = Math.min(a, b); st.endFrame = Math.max(a, b);
  st.r1 = fc > 1 ? st.startFrame / (fc - 1) : 0; st.r2 = fc > 1 ? st.endFrame / (fc - 1) : 0;
};
const cycleInterval = (n) => (n._hm.fc > 1 ? (n._hm.fc - 1) * Math.max(n.f.frameDuration, 0) : 0);
const setRange = (n, fraction0, first, last, now) => {            // TimeSensor.setRange without the start offset
  const st = n._hm, ci = cycleInterval(n);
  st.first = clampN(first, 0, 1); st.last = clampN(last, 0, 1); st.scale = st.last - st.first; st.interval = ci * st.scale;
  st.fraction = fract(fraction0); st.cycle = now - (st.fraction - st.first) * ci;
};
const getFraction = (st, time) => st.first + (st.interval ? fract((time - st.cycle) / st.interval) : 0) * st.scale;
const emit = (n, field, v) => { n.f[field] = v; events.emit(n, field, v); };

H.motionRebuild = (n, now) => {
  const st = n._hm, t = H.motionTables(n);
  st.tabs = t.tabs; st.fc = t.fc; st.lastFrac = 0;
  // the reference resets these three here: values written in the file for frameIndex, startFrame and endFrame are overwritten at load
  n.f.frameIndex = 0; n.f.startFrame = 0; n.f.endFrame = Math.max(t.fc - 1, 0); range(n); st.r0 = 0;
  emit(n, 'frameIndex', 0); emit(n, 'startFrame', 0); emit(n, 'endFrame', n.f.endFrame); emit(n, 'frameCount', t.fc);
};
const poseFrame = (n) => {      // frameIndex changed: remember the fraction, and pose the joints when the motion is not playing
  const st = n._hm, fc = st.fc, fraction = fc > 1 ? clampN(n.f.frameIndex, 0, fc) / (fc - 1) : 0;
  st.r0 = fraction;
  if (!st.active) H.motionApply(n, fraction);
};
const start = (n, now) => {
  const st = n._hm; if (st.active || !n.f.frameIncrement) return;
  st.active = true; setRange(n, st.r0, st.r1, st.r2, now);
  st.t0 = now; emit(n, 'cycleTime', now); emit(n, 'elapsedTime', 0);
  H.motionApply(n, st.fraction);
};
const stop = (n) => { n._hm.active = false; };

BR.node('HAnimMotion', {
  component: 'HAnim', level: 2,
  container: 'motions',
  defs: {
    channels: ['SFString', IO, ''],
    channelsEnabled: ['MFBool', IO, []],
    cycleTime: ['SFTime', OUT, 0],
    description: ['SFString', IO, ''],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    endFrame: ['SFInt32', IO, 0],
    frameCount: ['SFInt32', OUT, 0],
    frameDuration: ['SFTime', IO, 0.1],
    frameIncrement: ['SFInt32', IO, 1],
    frameIndex: ['SFInt32', IO, 0],
    joints: ['SFString', IO, ''],
    loa: ['SFInt32', IO, -1],
    loop: ['SFBool', IO, false],
    metadata: ['SFNode', IO, null],
    name: ['SFString', IO, ''],
    next: ['SFBool', IN, false],
    previous: ['SFBool', IN, false],
    startFrame: ['SFInt32', IO, 0],
    values: ['MFFloat', IO, []],
  },
  init(n, world) {
    n._hm = { h: world.nodes.find((x) => x.type === 'HAnimHumanoid' && x.f.motions.includes(n)) || null, active: false, started: false, fc: 0, lastFrac: 0, r0: 0, r1: 0, r2: 0, stopped: false };
    H.motionRebuild(n, 0);
  },
  receive(n, field, v) {
    const st = n._hm; if (!st) return false;
    const now = events.ts || (performance.timeOrigin + performance.now()) / 1000;
    switch (field) {
      case 'channels': case 'values': n.f[field] = Array.isArray(v) || typeof v === 'string' ? v : Array.from(v); events.emit(n, field, n.f[field]); H.motionRebuild(n, now); return true;
      case 'joints': case 'channelsEnabled': return false;
      case 'enabled':
        n.f.enabled = !!v; events.emit(n, 'enabled', !!v);
        if (v) { st.stopped = false; start(n, now); } else { if (st.active) stop(n); st.stopped = true; }
        return true;
      case 'loop': n.f.loop = !!v; events.emit(n, 'loop', !!v); if (v && n.f.enabled && !st.stopped && n.f.frameIncrement) start(n, now); return true;
      case 'frameIncrement': n.f.frameIncrement = v | 0; events.emit(n, 'frameIncrement', v | 0); if (!n.f.frameIncrement) stop(n); else if (n.f.loop && n.f.enabled && !st.stopped) start(n, now); return true;
      case 'frameDuration':
        n.f.frameDuration = +v; events.emit(n, 'frameDuration', +v);
        if (st.active) { const fr = st.fraction; setRange(n, fr, st.r1, st.r2, now); }
        return true;
      case 'startFrame': case 'endFrame':
        n.f[field] = v | 0; events.emit(n, field, v | 0); range(n);
        if (st.active) { setRange(n, st.r0, st.r1, st.r2, now); st.fraction = getFraction(st, now); H.motionApply(n, st.fraction); }
        return true;
      case 'frameIndex': n.f.frameIndex = v | 0; events.emit(n, 'frameIndex', v | 0); poseFrame(n); return true;
      case 'next': case 'previous': {
        if (!v) return true;
        const dir = field === 'next' ? 1 : -1, fc = st.fc, idx = (fc > 1 ? Math.floor(st.lastFrac * (fc - 1)) : 0) + n.f.frameIncrement * dir;
        let to;
        if (idx > st.endFrame) { if (!n.f.loop) return true; to = st.startFrame; }
        else if (idx < st.startFrame) { if (!n.f.loop) return true; to = st.endFrame; }
        else to = idx;
        n.f.frameIndex = to; events.emit(n, 'frameIndex', to); poseFrame(n);
        return true;
      }
    }
    return false;
  },
  tick(n, now) {
    const st = n._hm; if (!st) return;
    if (!st.started) { st.started = true; if (n.f.enabled && n.f.frameIncrement && st.tabs) start(n, now); return; }     // the reference starts every enabled motion at load
    if (!st.active) return;
    emit(n, 'elapsedTime', now - st.t0);
    if (now - st.cycle >= st.interval) {
      if (n.f.loop && st.interval) { st.cycle += st.interval * Math.floor((now - st.cycle) / st.interval); emit(n, 'cycleTime', now); st.fraction = getFraction(st, now); }
      else { st.fraction = st.last; H.motionApply(n, st.fraction); stop(n); return; }
    } else st.fraction = getFraction(st, now);
    H.motionApply(n, st.fraction);
  },
});
}

/* HAnimSegment (HAnim level 1): the body part attached to a joint, a group of shapes with mass data. Its coord and displacers move the vertices of the shapes inside it that use that coord
   (HAnimHumanoid.js bindSegment: morph targets in the segment's own frame). */
BR.node('HAnimSegment', {
  component: 'HAnim', level: 1,
  extend: { HAnimSegment: Object.assign({}, BR.hanim.EXT, { momentsOfInertia: ['MFFloat', IO, [0, 0, 0, 0, 0, 0, 0, 0, 0]] }) },
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  build(body, n, parent, chain) { const r = BR.hanim.buildGroup(body, n, parent, chain, false); BR.hanim.bindSegment(body, n); return r; },
  changed(body, n, field) {
    BR.hanim.groupChanged(body, n, field, false);
    if (field === 'coord' || field === 'displacers') BR.hanim.bindSegment(body, n);
  },
});

/* HAnimSite (HAnim level 1): an end effector, attachment point or viewpoint site of the skeleton: a Transform whose children ride the joint it is under. */
BR.node('HAnimSite', {
  component: 'HAnim', level: 1,
  extend: { HAnimSite: Object.assign({}, BR.hanim.EXT) },
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  build(body, n, parent, chain) { return BR.hanim.buildGroup(body, n, parent, chain, true); },
  changed(body, n, field) { BR.hanim.groupChanged(body, n, field, true); },
});

/* ImageCubeMapTexture (CubeMapTexturing level 2): ImageCubeMapTexture is a texture node that defines a cubic environment map source as a single file format that contains multiple images, one for each side.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ImageCubeMapTexture', {
  component: 'CubeMapTexturing', level: 2,
  container: 'texture',
  defs: {
    autoRefresh: ['SFTime', IO, 0],
    autoRefreshTimeLimit: ['SFTime', IO, 3600],
    description: ['SFString', IO, ""],
    load: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    textureProperties: ['SFNode', INIT, null],
    url: ['MFString', IO, []],
  },
  /* One image in the layout X_ITE 16.6.0 reads: a 4:3 cross (left front right back across, top above and bottom below the front) or a 2:1 panorama. A Shape that has the cube map as its texture is
     drawn as an environment mirror: the cube is sampled with the reflection of the view on the surface (like a TextureCoordinateGenerator of mode CAMERASPACEREFLECTIONVECTOR in X_ITE). Not read: KTX2,
     DDS. Gaps: the Material is added to the reflection, not multiplied with it; the reflection is of the world, so it turns with the world, not with the camera; the face images are not turned
     to the orientation of X_ITE's (flat colours cannot show it); a panorama's orientation is not compared. */
  build() { return null; },
  changed(body, n, field) { if (field === 'url' || field === 'load') BR.cube.reload(body, n); },
});
BR.cube ||= {};
Object.assign(BR.cube, {
  FACES: { px: [2, 1], py: [1, 0], pz: [3, 1], nx: [0, 1], ny: [1, 2], nz: [1, 1] },       // X3D right, top, back, left, bottom, front, in the cross (column, row)
  canvasFaces(img) {                                  // -> six canvases in the order of Babylon's cube [px, py, pz, nx, ny, nz], or null
    const W = img.naturalWidth, H = img.naturalHeight, ar = W / H, mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    const order = ['px', 'py', 'pz', 'nx', 'ny', 'nz'];
    if (Math.abs(ar - 4 / 3) < 0.01) {
      const w = Math.floor(W / 4), h = Math.floor(H / 3);
      return order.map((k) => { const c = mk(w, h), [ox, oy] = BR.cube.FACES[k]; c.getContext('2d').drawImage(img, ox * w, oy * h, w, h, 0, 0, w, h); return c; });
    }
    if (Math.abs(ar - 2) < 0.01) {                    // equirectangular: the middle of the picture looks along -z, the left edge to the right of it going round
      const S = Math.min(256, Math.floor(H / 2)), src = mk(W, H), sg = src.getContext('2d'); sg.drawImage(img, 0, 0); const sd = sg.getImageData(0, 0, W, H).data;
      const dir = { px: (u, v) => [1, -v, -u], nx: (u, v) => [-1, -v, u], py: (u, v) => [u, 1, v], ny: (u, v) => [u, -1, -v], pz: (u, v) => [u, -v, 1], nz: (u, v) => [-u, -v, -1] };
      return order.map((k) => {
        const c = mk(S, S), g = c.getContext('2d'), out = g.createImageData(S, S);
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
          const [dx, dy, dz] = dir[k](2 * (x + 0.5) / S - 1, 2 * (y + 0.5) / S - 1), L = Math.hypot(dx, dy, dz);
          const lon = Math.atan2(dx, -dz), lat = Math.asin(dy / L), sx = Math.min(W - 1, Math.max(0, Math.floor((0.5 + lon / (2 * Math.PI)) * W))), sy = Math.min(H - 1, Math.max(0, Math.floor((0.5 - lat / Math.PI) * H)));
          out.data.set(sd.subarray((sy * W + sx) * 4, (sy * W + sx) * 4 + 4), (y * S + x) * 4);
        }
        g.putImageData(out, 0, 0); return c;
      });
    }
    return null;
  },
  entry(body, n) { const key = 'cube:' + n.id; let e = body.texCache.get(key); if (!e) { e = { tex: null, mats: [], node: n }; body.texCache.set(key, e); } return e; },
  load(body, n) {                                     // the image -> a Babylon cube texture; every material waiting for it gets it
    const e = BR.cube.entry(body, n), u = (n.f.url || [])[0];
    if (e.tex) { e.tex.dispose(); e.tex = null; }
    for (const m of e.mats) m.reflectionTexture = null;
    if (!u || n.f.load === false) return;
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => {
      const cs = BR.cube.canvasFaces(img); if (!cs) { body.note('ImageCubeMapTexture: image ' + img.naturalWidth + 'x' + img.naturalHeight + ' is neither a 4:3 cross nor a 2:1 panorama'); return; }
      const t = BABYLON.CubeTexture.CreateFromImages(cs.map((c) => c.toDataURL('image/png')), body.scene, true);
      t.coordinatesMode = BABYLON.Texture.CUBIC_MODE; e.tex = t;
      for (const m of e.mats) m.reflectionTexture = t;
    };
    img.onerror = () => body.note('ImageCubeMapTexture: image not loaded');
    img.src = body.resolve(u, body.baseUrl);
  },
  reload(body, n) { if (body.texCache.get('cube:' + n.id)) BR.cube.load(body, n); },
  apply(body, mat, node, mesh) {                      // a material that mirrors the cube map
    if (node.type === 'GeneratedCubeMapTexture') return BR.cube.generated(body, mat, node, mesh);
    const e = BR.cube.entry(body, node); e.mats.push(mat);
    if (e.tex) mat.reflectionTexture = e.tex; else if (!e.loading) { e.loading = true; BR.cube.load(body, node); }
  },
});

/* ImageTexture3D (Texturing3D level 2): ImageTexture3D defines a 3D image-based texture map by specifying a single image file that contains complete 3D data.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ImageTexture3D', {
  component: 'Texturing3D', level: 2,
  container: 'texture',
  defs: {
    autoRefresh: ['SFTime', IO, 0],
    autoRefreshTimeLimit: ['SFTime', IO, 3600],
    description: ['SFString', IO, ""],
    load: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    repeatR: ['SFBool', INIT, false],
    repeatS: ['SFBool', INIT, false],
    repeatT: ['SFBool', INIT, false],
    textureProperties: ['SFNode', INIT, null],
    url: ['MFString', IO, []],
  },
  /* A volume of 3D texture data from a file: DDS (uncompressed volume, RGBA / RGB / luminance 8 bit) and NRRD (raw, gzip or ascii; uchar, one or four values per voxel). The file is read in the page
     (fetch) and handed to the volume material (BR.vol); until it has arrived the shape is drawn with a 1 voxel transparent volume. DICOM and compressed DDS are not read. */
  changed(body, n, field) { if (field === 'url' || field === 'repeatS' || field === 'repeatT' || field === 'repeatR') BR.vol.reload(body, n); },
});

/* ---- volume textures: data in, Babylon RawTexture3D out ----------------------------------------------------------------------------------------------------------------------------------
   BR.vol.data(body, node, done): done({ w, h, d, rgba: Uint8Array (x fastest, y = 0 is the bottom row, z = slice) }) as soon as the voxels are known (at once for PixelTexture3D, after the pictures or the
   file have loaded for ComposedTexture3D and ImageTexture3D). The Babylon side (texture, material) is in body-br.js. */
BR.vol = {
  is3D: (t) => !!t && (t.type === 'PixelTexture3D' || t.type === 'ComposedTexture3D' || t.type === 'ImageTexture3D'),
  data(body, node, done) {
    if (node.type === 'PixelTexture3D') {
      const im = node.f.image || [], c = im[0], w = im[1], h = im[2], d = im[3];
      if (!(w > 0 && h > 0 && d > 0 && c >= 1 && c <= 4) || im.length < 4 + w * h * d) return done(null);
      const rgba = new Uint8Array(w * h * d * 4);
      for (let i = 0; i < w * h * d; i++) {
        const p = im[4 + i] >>> 0; let r, g, b, a = 255;
        if (c === 1) r = g = b = p & 255; else if (c === 2) { r = g = b = (p >>> 8) & 255; a = p & 255; } else if (c === 3) { r = (p >>> 16) & 255; g = (p >>> 8) & 255; b = p & 255; } else { r = (p >>> 24) & 255; g = (p >>> 16) & 255; b = (p >>> 8) & 255; a = p & 255; }
        rgba.set([r, g, b, a], i * 4);
      }
      return done({ w, h, d, rgba });
    }
    if (node.type === 'ComposedTexture3D') {
      const slices = (node.f.texture || []).filter((t) => t.type === 'PixelTexture' || t.type === 'ImageTexture'); if (!slices.length) return done(null);
      const pics = new Array(slices.length); let left = slices.length;
      const finish = () => {
        const w = pics[0].w, h = pics[0].h, d = pics.length, rgba = new Uint8Array(w * h * d * 4);
        pics.forEach((p, k) => rgba.set(p.w === w && p.h === h ? p.rgba : BR.vol.resample(p, w, h), k * w * h * 4)); done({ w, h, d, rgba });
      };
      slices.forEach((t, k) => {
        if (t.type === 'PixelTexture') { const px = BR.tex3.decode(t); pics[k] = px ? { w: px.w, h: px.h, rgba: new Uint8Array(px.data.buffer, px.data.byteOffset, px.data.length) } : { w: 1, h: 1, rgba: new Uint8Array(4) }; if (!--left) finish(); return; }
        const u = t.f.url && t.f.url[0], im = new Image(); im.crossOrigin = 'anonymous';
        im.onload = () => { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const px = g.getImageData(0, 0, c.width, c.height).data, o = new Uint8Array(px.length), row = c.width * 4;
          for (let y = 0; y < c.height; y++) o.set(px.subarray(y * row, (y + 1) * row), (c.height - 1 - y) * row); pics[k] = { w: c.width, h: c.height, rgba: o }; if (!--left) finish(); };
        im.onerror = () => { pics[k] = { w: 1, h: 1, rgba: new Uint8Array(4) }; if (!--left) finish(); };
        im.src = u ? BR.resolveUrl(u) : '';
      });
      return;
    }
    if (node.type === 'ImageTexture3D') {
      const u = (node.f.url || [])[0]; if (!u || node.f.load === false) return done(null);
      fetch(BR.resolveUrl(u)).then((r) => r.arrayBuffer()).then((b) => BR.vol.parse(new Uint8Array(b), u)).then(done, () => done(null));
    }
  },
  resample(p, w, h) { const o = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const sx = Math.min(p.w - 1, Math.floor((x + 0.5) * p.w / w)), sy = Math.min(p.h - 1, Math.floor((y + 0.5) * p.h / h)); o.set(p.rgba.subarray((sy * p.w + sx) * 4, (sy * p.w + sx) * 4 + 4), (y * w + x) * 4); } return o; },
  async parse(bytes, url) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes[0] === 0x44 && bytes[1] === 0x44 && bytes[2] === 0x53 && bytes[3] === 0x20) {                       // DDS: height, width, depth, then the pixel format
      const h = dv.getUint32(12, true), w = dv.getUint32(16, true), d = Math.max(1, dv.getUint32(24, true)), flags = dv.getUint32(80, true), bits = dv.getUint32(88, true), rgba = new Uint8Array(w * h * d * 4);
      const m = [dv.getUint32(92, true), dv.getUint32(96, true), dv.getUint32(100, true), dv.getUint32(104, true)], lum = (flags & 0x20000) !== 0, bpp = bits / 8, base = 128;
      const shift = (mask) => (mask ? Math.log2(mask & -mask) : 0);
      for (let i = 0; i < w * h * d; i++) {
        let v = 0; for (let k = 0; k < bpp; k++) v |= bytes[base + i * bpp + k] << (8 * k);
        v >>>= 0;
        if (lum) rgba.set([v & 255, v & 255, v & 255, 255], i * 4);
        else rgba.set([(v & m[0]) >>> shift(m[0]), (v & m[1]) >>> shift(m[1]), (v & m[2]) >>> shift(m[2]), (flags & 1) ? (v & m[3]) >>> shift(m[3]) : 255], i * 4);
      }
      return { w, h, d, rgba };
    }
    if (bytes[0] === 0x4e && bytes[1] === 0x52 && bytes[2] === 0x52 && bytes[3] === 0x44) {                       // NRRD: a text header, an empty line, the data
      let end = 0; while (end < bytes.length - 1 && !(bytes[end] === 10 && bytes[end + 1] === 10)) end++;
      const head = new TextDecoder().decode(bytes.subarray(0, end)), field = (k) => { const m = head.match(new RegExp('^' + k + ':\\s*(.*)$', 'mi')); return m ? m[1].trim() : ''; };
      const sizes = field('sizes').split(/\s+/).map(Number), enc = field('encoding').toLowerCase(), type = field('type').toLowerCase();
      if (!/^(uchar|uint8|unsigned char)/.test(type)) throw new Error('NRRD type ' + type + ' is not read (uchar only)');
      let body = bytes.subarray(end + 2);
      if (/gz/.test(enc)) body = new Uint8Array(await new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
      else if (/ascii|text/.test(enc)) body = Uint8Array.from(new TextDecoder().decode(body).trim().split(/\s+/).map(Number));
      const comps = sizes.length === 4 ? sizes[0] : 1, [w, h, d] = sizes.length === 4 ? sizes.slice(1) : sizes, rgba = new Uint8Array(w * h * d * 4);
      for (let i = 0; i < w * h * d; i++) { if (comps === 1) rgba.set([body[i], body[i], body[i], 255], i * 4); else if (comps === 2) rgba.set([body[i * 2], body[i * 2], body[i * 2], body[i * 2 + 1]], i * 4); else rgba.set([body[i * comps], body[i * comps + 1], body[i * comps + 2], comps > 3 ? body[i * comps + 3] : 255], i * 4); }
      return { w, h, d, rgba };
    }
    throw new Error('ImageTexture3D: ' + url + ' is neither a DDS nor an NRRD volume');
  },
  /* tc' = T C R S -C (TextureTransform3D) or the given matrix (TextureTransformMatrix3D), as a row-vector 4 x 4 (translation in elements 12 to 14), the layout both X3D and Babylon use */
  matrix(tt) {
    const f = tt && tt.f; if (!f) return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    if (tt.type === 'TextureTransformMatrix3D') return Array.from(f.matrix);
    const mul = (a, b) => { const o = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c]; return o; };
    const T = (v) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, v[0], v[1], v[2], 1], S = (v) => [v[0], 0, 0, 0, 0, v[1], 0, 0, 0, 0, v[2], 0, 0, 0, 0, 1];
    const q = R.quat.fromAxisAngle(f.rotation, f.rotation[3]), [x, y, z, w] = q, Rm = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1];
    // row vectors: p' = p * (T(-C) * S * R * T(C) * T(t)) is the X3D order t C R S -C read for column vectors
    return mul(mul(mul(mul(T(f.center.map((v) => -v)), S(f.scale)), Rm), T(f.center)), T(f.translation));
  },
  refreshTransform(body, n) { for (const m of body.rec.values()) { const a = m.node && m.node.type === 'Shape' && m.node.f.appearance; if (a && a.f.textureTransform === n && R.bridge.vol && m.meshes) for (const mesh of m.meshes) if (mesh.material && mesh.material._vol) mesh.material.setMatrix('texMat', BABYLON.Matrix.FromArray(BR.vol.matrix(n))); } },
  reload() {},
};

/* IndexedQuadSet (CADGeometry level 1): IndexedQuadSet is a geometry node that defines quadrilaterals.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('IndexedQuadSet', {
  component: 'CADGeometry', level: 1,
  container: 'geometry',
  defs: {
    attrib: ['MFNode', IO, []],
    ccw: ['SFBool', INIT, true],
    color: ['SFNode', IO, null],
    colorPerVertex: ['SFBool', INIT, true],
    coord: ['SFNode', IO, null],
    fogCoord: ['SFNode', IO, null],
    index: ['MFInt32', INIT, []],
    metadata: ['SFNode', IO, null],
    normal: ['SFNode', IO, null],
    normalPerVertex: ['SFBool', INIT, true],
    set_index: ['MFInt32', IN, []],
    solid: ['SFBool', INIT, true],
    texCoord: ['SFNode', IO, null],
  },
  // X3DComposedGeometryNode: index lists 4 coord numbers per quad (no -1 separators), each quad drawn as two triangles. set_index replaces the list.
  geometry(g) {
    const ix = g.f.index || [], tri = [], faceOf = [];
    for (let q = 0; q + 3 < ix.length; q += 4) { tri.push(ix[q], ix[q + 1], ix[q + 2], ix[q], ix[q + 2], ix[q + 3]); faceOf.push(q / 4, q / 4); }
    return BR.compose(g, tri, faceOf);
  },
  receive(n, field, v) { if (field === 'set_index') { n.f.index = v.slice ? v.slice() : v; n.version = (n.version || 0) + 1; events.emit(n, 'index', n.f.index); if (R.bridge.body) R.bridge.body.regeo(n); return true; } },
  changed(body, n, field) { if (field === 'index' || field === 'ccw' || field === 'colorPerVertex' || field === 'normalPerVertex') body.regeo(n); },
});

/* IndexedTriangleFanSet (Rendering level 3): IndexedTriangleFanSet is a geometry node containing a Coordinate|CoordinateDouble node, and can also contain Color|ColorRGBA, Normal and TextureCoordinate nodes
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('IndexedTriangleFanSet', {
  component: 'Rendering', level: 3,
  container: 'geometry',
  defs: {
    attrib: ['MFNode', IO, []],
    ccw: ['SFBool', INIT, true],
    color: ['SFNode', IO, null],
    colorPerVertex: ['SFBool', INIT, true],
    coord: ['SFNode', IO, null],
    fogCoord: ['SFNode', IO, null],
    index: ['MFInt32', INIT, []],
    metadata: ['SFNode', IO, null],
    normal: ['SFNode', IO, null],
    normalPerVertex: ['SFBool', INIT, true],
    set_index: ['MFInt32', IN, []],
    solid: ['SFBool', INIT, true],
    texCoord: ['SFNode', IO, null],
  },
  // X3DComposedGeometryNode: index lists fans separated by -1; fan [a b c d ..] is the triangles (a,b,c) (a,c,d) ... set_index replaces the list.
  geometry(g) {
    const tri = [], faceOf = [];
    BR.runs(g.f.index).forEach((r, i) => { for (let k = 1; k + 1 < r.length; k++) { tri.push(r[0], r[k], r[k + 1]); faceOf.push(i); } });
    return BR.compose(g, tri, faceOf);
  },
  receive(n, field, v) { if (field === 'set_index') { n.f.index = v.slice ? v.slice() : v; n.version = (n.version || 0) + 1; events.emit(n, 'index', n.f.index); if (R.bridge.body) R.bridge.body.regeo(n); return true; } },
  changed(body, n, field) { if (field === 'index' || field === 'ccw' || field === 'colorPerVertex' || field === 'normalPerVertex') body.regeo(n); },
});

/* IndexedTriangleStripSet (Rendering level 3): IndexedTriangleStripSet is a geometry node containing a Coordinate|CoordinateDouble node, and can also contain Color|ColorRGBA, Normal and TextureCoordinate nod
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('IndexedTriangleStripSet', {
  component: 'Rendering', level: 3,
  container: 'geometry',
  defs: {
    attrib: ['MFNode', IO, []],
    ccw: ['SFBool', INIT, true],
    color: ['SFNode', IO, null],
    colorPerVertex: ['SFBool', INIT, true],
    coord: ['SFNode', IO, null],
    fogCoord: ['SFNode', IO, null],
    index: ['MFInt32', INIT, []],
    metadata: ['SFNode', IO, null],
    normal: ['SFNode', IO, null],
    normalPerVertex: ['SFBool', INIT, true],
    set_index: ['MFInt32', IN, []],
    solid: ['SFBool', INIT, true],
    texCoord: ['SFNode', IO, null],
  },
  // X3DComposedGeometryNode: index lists strips separated by -1; triangle i of a strip is (i, i+1, i+2), every odd one with its first two swapped so all keep the same winding.
  geometry(g) {
    const tri = [], faceOf = [];
    BR.runs(g.f.index).forEach((r, i) => { for (let k = 0; k + 2 < r.length; k++) { if (k % 2) tri.push(r[k + 1], r[k], r[k + 2]); else tri.push(r[k], r[k + 1], r[k + 2]); faceOf.push(i); } });
    return BR.compose(g, tri, faceOf);
  },
  receive(n, field, v) { if (field === 'set_index') { n.f.index = v.slice ? v.slice() : v; n.version = (n.version || 0) + 1; events.emit(n, 'index', n.f.index); if (R.bridge.body) R.bridge.body.regeo(n); return true; } },
  changed(body, n, field) { if (field === 'index' || field === 'ccw' || field === 'colorPerVertex' || field === 'normalPerVertex') body.regeo(n); },
});

/* IntegerTrigger (EventUtilities level 1): IntegerTrigger converts set_boolean true input events to an integer value (for example, useful when animating whichChoice in a Switch node).
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('IntegerTrigger', {
  component: 'EventUtilities', level: 1,
  container: 'children',
  defs: {
    integerKey: ['SFInt32', IO, -1],
    metadata: ['SFNode', IO, null],
    set_boolean: ['SFBool', IN, false],
    triggerValue: ['SFInt32', OUT, 0],
  },
  // EventUtilities: a true set_boolean sends integerKey as triggerValue; false is ignored
  receive(n, field, v) {
    if (field !== 'set_boolean') return false;
    if (v) { n.f.triggerValue = n.f.integerKey; events.emit(n, 'triggerValue', n.f.triggerValue); }
    return true;
  },
});

/* IsoSurfaceVolumeData (VolumeRendering level 2): IsoSurfaceVolumeData displays one or more surfaces extracted from a voxel dataset.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('IsoSurfaceVolumeData', {
  component: 'VolumeRendering', level: 2,
  container: 'children',
  defs: {
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    contourStepSize: ['SFFloat', IO, 0],
    dimensions: ['SFVec3f', IO, [1, 1, 1]],
    gradients: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    renderStyle: ['MFNode', IO, []],
    surfaceTolerance: ['SFFloat', IO, 0],
    surfaceValues: ['MFFloat', IO, []],
    visible: ['SFBool', IO, true],
    voxels: ['SFNode', IO, null],
  },
  build(body, n, parent, chain) { return BR.volr.build(body, n, parent, chain); },
  changed(body, n, field) { BR.volr.changed(body, n, field); },
});

/* KeySensor (KeyDeviceSensor level 1): KeySensor generates events as the user presses keys on the keyboard.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('KeySensor', {
  component: 'KeyDeviceSensor', level: 1,
  container: 'children',
  defs: {
    actionKeyPress: ['SFInt32', OUT, 0],
    actionKeyRelease: ['SFInt32', OUT, 0],
    altKey: ['SFBool', OUT, false],
    controlKey: ['SFBool', OUT, false],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    isActive: ['SFBool', OUT, false],
    keyPress: ['SFString', OUT, ""],
    keyRelease: ['SFString', OUT, ""],
    metadata: ['SFNode', IO, null],
    shiftKey: ['SFBool', OUT, false],
  },
  // KeyDeviceSensor: key events from the canvas (it takes focus). Same field rules as X_ITE 16.6.0: isActive goes true on the first key down and false on a key up,
  // Shift/Control/Alt set their flags, action keys (F1-F12 = 1-12, Home End PageUp PageDown = 13-16, arrows = 17-20) go to actionKeyPress/Release, characters to keyPress/Release.
  build(body, n) { R.bridge.live('key').add(n); return null; },
  keydown(n, e) {
    if (!n.f.enabled) return false;
    if (!n.f.isActive) BR.fire(n, 'isActive', true);
    const m = BR.keys.mod[e.key], a = BR.keys.action[e.key], t = BR.keys.text(e);
    if (m) BR.fire(n, m, true); else if (a) BR.fire(n, 'actionKeyPress', a); else if (t !== null) BR.fire(n, 'keyPress', t);
    return true;
  },
  keyup(n, e) {
    if (!n.f.enabled) return false;
    const m = BR.keys.mod[e.key], a = BR.keys.action[e.key], t = BR.keys.text(e);
    if (m) BR.fire(n, m, false); else if (a) BR.fire(n, 'actionKeyRelease', a); else if (t !== null) BR.fire(n, 'keyRelease', t);
    if (n.f.isActive) BR.fire(n, 'isActive', false);
    return true;
  },
  release(n) { for (const m of ['shiftKey', 'controlKey', 'altKey']) if (n.f[m]) BR.fire(n, m, false); if (n.f.isActive) BR.fire(n, 'isActive', false); },
});

/* Layer (Layering level 1): Layer contains a list of children nodes that define the contents of the layer.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
/* addChildren / removeChildren of the grouping nodes of Layering and Layout: change the children list, tell the body. Returns true when the field was one of the two. */
BR.addRemove = (n, field, v) => {
  if (field !== 'addChildren' && field !== 'removeChildren') return false;
  const cur = n.f.children || [], list = [...v];
  n.f.children = field === 'addChildren' ? cur.concat(list.filter((x) => !cur.includes(x))) : cur.filter((x) => !list.includes(x));
  events.emit(n, 'children', n.f.children);
  if (R.bridge.body) R.bridge.body.changed(n, 'children');
  return true;
};
BR.node('Layer', {
  component: 'Layering', level: 1,
  container: 'layers',
  defs: {
    addChildren: ['MFNode', IN, []],
    children: ['MFNode', IO, []],
    metadata: ['SFNode', IO, null],
    objectType: ['MFString', IO, ['ALL']],
    pickable: ['SFBool', IO, true],
    pointerEvents: ['SFBool', IO, true],        // X_ITE 16.6.0 has it; the 4.0 UOM calls the pair pickable / objectType
    removeChildren: ['MFNode', IN, []],
    viewport: ['SFNode', IO, null],
    visible: ['SFBool', IO, true],
  },
  /* A layer is drawn by its LayerSet (LayerSet.js): its children are built under a node of their own, seen by a camera of their own (the layer's first Viewpoint, or one at 0 0 10 looking down -z),
     on top of the layers before it. visible = FALSE takes it out of the draw order. addChildren and removeChildren change the list. pointerEvents FALSE passes the pointer over the layer (Body.pickMesh in body-br.js); pickable and objectType gate the pick sensors inside it (kit.js, targetsOf);
     viewport is the layer camera's clip rectangle (LayerSet.js, pose). */
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  changed(body, n, field) { BR.layers.layerChanged(body, n, field); },
});

/* LayerSet (Layering level 1): LayerSet defines a list of layers and a rendering order.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('LayerSet', {
  component: 'Layering', level: 1,
  container: 'children',
  defs: {
    activeLayer: ['SFInt32', IO, 0],
    layers: ['MFNode', IO, []],
    metadata: ['SFNode', IO, null],
    order: ['MFInt32', IO, [0]],
  },
  /* Layers are drawn one over the other. Layer 0 is the world itself (everything outside the LayerSet); layers 1, 2, ... are the nodes of `layers`. `order` lists which of them are drawn and in
     what order (default: just the world); the depth buffer is cleared between two layers, so a later layer is always in front of an earlier one. In Babylon each layer is a Babylon camera
     with its own layer mask: the meshes of a layer carry that layer's bit, and the scene renders its cameras in order (scene.activeCameras), which clears depth between them. activeLayer (which
     layer the user navigates) is held. */
  build(body, n, parent, chain) { return BR.layers.make(body, n, parent, chain); },
  changed(body, n, field) { if (field === 'layers') BR.layers.remake(body); else if (field === 'order') BR.layers.refresh(body); },
});

/* A Viewport node in the world (Viewport.js): X_ITE 16.6.0 keeps the projection of the whole canvas and only narrows the rectangle, so the picture is squeezed into it. (The viewport of a Layer is
   different: the layer's projection is made for the rectangle's own aspect, which is what Babylon does by itself.) A perspective camera gets the canvas aspect as a frozen projection; an orthographic one is left to Babylon. */
BR.squeeze = (body, cam) => {
  const v = cam.viewport, full = Math.abs(v.width - 1) < 1e-6 && Math.abs(v.height - 1) < 1e-6 && Math.abs(v.x) < 1e-6 && Math.abs(v.y) < 1e-6;
  if (cam._squeezed) { cam.unfreezeProjectionMatrix(); cam._squeezed = false; }
  if (full || cam.mode !== BABYLON.Camera.PERSPECTIVE_CAMERA) return;
  const asp = (body.canvas.clientWidth || 1) / (body.canvas.clientHeight || 1);
  const mk = body.scene.useRightHandedSystem ? BABYLON.Matrix.PerspectiveFovRH : BABYLON.Matrix.PerspectiveFovLH;
  cam.freezeProjectionMatrix(mk(cam.fov, asp, cam.minZ, cam.maxZ, body.engine.isNDCHalfZRange)); cam._squeezed = true;
};
BR.layers = {
  make(body, set, parent, chain) {
    BR.layers.drop(body);
    const sc = body.scene, tn = new BABYLON.TransformNode(set.def || 'LayerSet', sc); tn.parent = parent;
    const st = body._layers = { set, parent, chain, tn, items: [] };
    (set.f.layers || []).forEach((layer, i) => {
      if (!layer || (layer.type !== 'Layer' && layer.type !== 'LayoutLayer')) { st.items.push(null); return; }
      const bit = 1 << (i + 1), lt = new BABYLON.TransformNode(layer.def || 'Layer' + (i + 1), sc); lt.parent = tn; lt.metadata = { layerBit: bit, layer };
      const saved = body.viewpoints; body.viewpoints = [];                                  // a Viewpoint of the layer belongs to the layer, not to the world
      const isLay = layer.type === 'LayoutLayer', host = isLay ? new BABYLON.TransformNode((layer.def || 'LayoutLayer' + (i + 1)) + '-layout', sc) : lt;     // a LayoutLayer lays its children out with its Layout (LayoutGroup.js)
      if (isLay) host.parent = lt;
      const ch2 = [layer, ...chain], kids = (layer.f.children || []).map((c) => body.build(c, host, ch2));
      if (isLay) BR.layout.add(body, { n: layer, tn: host, chain: ch2 });
      const vps = body.viewpoints; body.viewpoints = saved;
      const cam = new BABYLON.FreeCamera('layer-cam-' + (i + 1), new BABYLON.Vector3(0, 0, 10), sc); cam.layerMask = bit;
      st.items.push({ layer, lt, cam, vps, kids, bit, isLay });
    });
    body.cam.layerMask = 1;
    if (!body._layerHook) { body._layerHook = true; sc.onBeforeRenderObservable.add(() => BR.layers.frame(body)); }
    BR.layers.refresh(body);
    const r = { node: set, tn, kids: [], chain: [set, ...chain] }; body.rec.set(set.id, r); return r;
  },
  drop(body) {                                    // cameras and nodes of the previous LayerSet
    const st = body._layers; if (!st) return;
    for (const it of st.items) if (it) it.cam.dispose();
    if (!st.tn.isDisposed()) st.tn.dispose(false, false);
    body.scene.activeCameras = []; body._layers = null;
  },
  remake(body) { const st = body._layers; if (st) BR.layers.make(body, st.set, st.parent, st.chain); },
  pose(body, it) {                                // the layer's camera: its first Viewpoint, else the default one
    const vp = it.vps[0], p = vp ? body.vpPose(vp) : it.isLay ? { pos: [0, 0, 10], q: [0, 0, 0, 1], center: [0, 0, 0], fov: 0.7854, ortho: { f: [-1, -1, 1, 1], near: 0.1, far: 1e4, scale: 1 } }   // a LayoutLayer looks through an OrthoViewpoint of its own
      : { pos: [0, 0, 10], q: [0, 0, 0, 1], center: [0, 0, 0], fov: Math.PI / 4 };
    const vpn = it.layer.f.viewport, cb = vpn && vpn.type === 'Viewport' ? vpn.f.clipBoundary || [] : [], cl = (v, d) => Math.min(1, Math.max(0, v ?? d));
    const l = cl(cb[0], 0), r = cl(cb[1], 1), b = cl(cb[2], 0), t = cl(cb[3], 1);                     // the layer's Viewport: a clip rectangle, in fractions of the canvas
    if (it.cam.viewport.x !== l || it.cam.viewport.y !== b || it.cam.viewport.width !== Math.max(r - l, 1e-6) || it.cam.viewport.height !== Math.max(t - b, 1e-6)) it.cam.viewport = new BABYLON.Viewport(l, b, Math.max(r - l, 1e-6), Math.max(t - b, 1e-6));
    const cam = body.cam, pose = body.pose; body.cam = it.cam; body.pose = p;
    try { body.applyCamera(); } finally { body.cam = cam; body.pose = pose; }
  },
  refresh(body) {                                 // the drawing order: the cameras of the layers in `order` that are visible
    const st = body._layers; if (!st) return;
    const cams = [];
    for (const idx of st.set.f.order || [0]) {
      if (idx === 0) cams.push(body.cam, ...BR.wvp.cams(body));
      else { const it = st.items[idx - 1]; if (it && it.layer.f.visible !== false) cams.push(it.cam); }
    }
    body.scene.activeCameras = cams.length ? cams : [];
    for (const it of st.items) if (it) BR.layers.pose(body, it);
  },
  layerChanged(body, n, field) {
    const st = body._layers; if (!st || !st.items.some((it) => it && it.layer === n)) return;
    if (field === 'visible') BR.layers.refresh(body); else if (field === 'children' || field === 'layout') BR.layers.remake(body); else if (field === 'viewport') BR.layers.refresh(body);
  },
  frame(body) {                                   // every mesh carries the bit of the layer it sits under; the world's own meshes carry bit 0
    const st = body._layers; if (!st) return;
    for (const m of body.scene.meshes) {
      let bit = 1;
      if (!(m.metadata && m.metadata.background)) for (let p = m.parent; p; p = p.parent) if (p.metadata && p.metadata.layerBit) { bit = p.metadata.layerBit; break; }
      if (m.layerMask !== bit) m.layerMask = bit;
    }
    for (const it of st.items) if (it) BR.layers.pose(body, it);
    BR.layout.frame(body);
  },
};

/* Layout (Layout level 1): Layout node is used as layout field of LayoutLayer and LayoutGroup nodes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Layout', {
  component: 'Layout', level: 1,
  container: 'layout',
  defs: {
    align: ['MFString', IO, ['CENTER', 'CENTER']],              // defaults as in X_ITE 16.6.0 (the 4.0 UOM lists none)
    metadata: ['SFNode', IO, null],
    offset: ['MFFloat', IO, [0, 0]],
    offsetUnits: ['MFString', IO, ['WORLD', 'WORLD']],
    scaleMode: ['MFString', IO, ['NONE', 'NONE']],
    size: ['MFFloat', IO, [1, 1]],
    sizeUnits: ['MFString', IO, ['WORLD', 'WORLD']],
  },
  /* A Layout draws nothing; the LayoutGroup or LayoutLayer that holds it reads its fields every frame (LayoutGroup.js, BR.layout), so a change shows on the next frame. */
  build() { return null; },
});

/* LayoutGroup (Layout level 1): LayoutGroup is a Grouping node that can contain most nodes, whose children are related by a common layout within a parent layout.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('LayoutGroup', {
  component: 'Layout', level: 1,
  container: 'children',
  defs: {
    addChildren: ['MFNode', IN, []],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    children: ['MFNode', IO, []],
    layout: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    removeChildren: ['MFNode', IN, []],
    viewport: ['SFNode', IO, null],
    visible: ['SFBool', IO, true],
  },
  /* The children hang under a node of their own that BR.layout moves and scales every frame so that they sit in the rectangle the Layout describes (see BR.layout below). Without a Layout the
     group changes nothing. viewport is held (gap: the camera is shared with the rest of the world). */
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  build(body, n, parent, chain) { const r = body.buildGroup(n, parent, chain); BR.layout.add(body, { n, tn: r.tn, chain: r.chain }); return r; },
  changed(body, n, field) {
    const r = body.rec.get(n.id); if (!r) return;
    if (field === 'children') body.rebuildGroup(n); else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false);
  },
});

/* The layout engine, the same arithmetic as X_ITE 16.6.0's Layout.push: a layout is a rectangle (x y width height, in metres of the viewport) inside the rectangle of the layout around it
   (the first one: the whole viewport). The size and offset units are FRACTION (of the parent rectangle), PIXEL, or WORLD (= the unit of the layout around it, FRACTION at the top); align puts the
   rectangle inside its parent; the scale is NONE (as is), FRACTION (the rectangle's size), PIXEL (one unit is one pixel) or STRETCH (fit the rectangle). The viewport in metres is the
   orthographic extent for an orthographic camera and the near plane for a perspective one. The group is positioned in view space like X_ITE does it: its view-space position and rotation stay,
   the translation and scale are put on top. Each frame, before drawing; parents come before their children. */
BR.layout = {
  add(body, rec) {
    rec.tn.metadata = { ...(rec.tn.metadata || {}), layoutRec: rec };
    (body._lay ||= []).push(rec); BR.layout.hook(body);
  },
  hook(body) { if (!body._layoutHook) { body._layoutHook = true; body.scene.onBeforeRenderObservable.add(() => BR.layout.frame(body)); } },
  camOf(body, tn) {                                    // the camera that looks at a node: the one of the layer it sits in, else the world's
    for (let p = tn; p; p = p.parent) {
      const bit = p.metadata && p.metadata.layerBit, st = body._layers;
      if (bit && st) { const it = st.items.find((x) => x && x.bit === bit); if (it) return it.cam; }
    }
    return body.cam;
  },
  frame(body) {
    const L = body._lay; if (!L) return;
    const id = body.scene.getFrameId(); if (body._layFrame === id) return; body._layFrame = id;
    const live = L.filter((r) => !r.tn.isDisposed()); body._lay = live;
    const depth = (tn) => { let d = 0; for (let p = tn.parent; p; p = p.parent) d++; return d; };
    for (const r of live) r.depth = depth(r.tn);
    live.sort((a, b) => a.depth - b.depth);
    for (const r of live) BR.layout.place(body, r);
  },
  placeScreen(body, r) {                               // ScreenGroup: one unit = one pixel, the rotation of the group's place in the world, the origin where it is
    const tn = r.tn, B = BABYLON, cam = BR.layout.camOf(body, tn), cw = body.canvas.clientWidth || 1, ch = body.canvas.clientHeight || 1, vp = cam.viewport, wpx = cw * vp.width, hpx = ch * vp.height;
    const par = tn.parent ? tn.parent.getWorldMatrix() : B.Matrix.Identity(), V = cam.getViewMatrix(true), MV = par.multiply(V);
    const cs = new B.Vector3(), cq = new B.Quaternion(), ct = new B.Vector3(); MV.decompose(cs, cq, ct);
    let s;
    if (cam.mode === B.Camera.ORTHOGRAPHIC_CAMERA) s = (cam.orthoTop - cam.orthoBottom) / hpx;
    else { const fm = hpx <= wpx ? cam.fov : 2 * Math.atan(Math.tan(cam.fov / 2) * wpx / hpx); s = Math.abs(ct.z) * Math.tan(fm / 2) * 2 / Math.min(wpx, hpx); }
    const rotM = new B.Matrix(); B.Matrix.FromQuaternionToRef(cq, rotM);
    const M2 = B.Matrix.Scaling(s, s, s).multiply(rotM).multiply(B.Matrix.Translation(ct.x, ct.y, ct.z)), loc = M2.multiply(V.clone().invert()).multiply(par.clone().invert());
    const s2 = new B.Vector3(), q2 = new B.Quaternion(), p2 = new B.Vector3(); loc.decompose(s2, q2, p2);
    tn.scaling.copyFrom(s2); tn.rotationQuaternion = q2; tn.position.copyFrom(p2);
  },
  place(body, r) {
    if (r.screen) return BR.layout.placeScreen(body, r);
    const tn = r.tn, ln = r.n.f.layout, B = BABYLON, F = 1, P = 2, W = 0, N = 0, S = 3;
    if (!ln || ln.type !== 'Layout') { tn.position.set(0, 0, 0); tn.rotationQuaternion = null; tn.rotation.set(0, 0, 0); tn.scaling.set(1, 1, 1); r.rect = null; return; }
    const parents = [];                                  // the Layout nodes around this one, outermost first; prect = the rectangle of the innermost
    let prect = null;
    for (let p = tn.parent; p; p = p.parent) { const pr = p.metadata && p.metadata.layoutRec; if (pr && pr.n.f.layout && pr.n.f.layout.type === 'Layout') { parents.unshift(pr.n.f.layout); if (!prect) prect = pr.rect; } }
    const cam = BR.layout.camOf(body, tn), cw = body.canvas.clientWidth || 1, ch = body.canvas.clientHeight || 1, vp = cam.viewport, wpx = cw * vp.width, hpx = ch * vp.height;
    let mw, mh;
    if (cam.mode === B.Camera.ORTHOGRAPHIC_CAMERA) { mw = cam.orthoRight - cam.orthoLeft; mh = cam.orthoTop - cam.orthoBottom; }
    else { const size = (cam.minZ || 0.1) * Math.tan(cam.fov / 2) * 2, ratio = wpx / hpx; if (ratio > 1) { mw = size * ratio; mh = size; } else { mw = size; mh = size / ratio; } }
    const pr = prect || [0, 0, mw, mh], index = parents.length - 1, px = mw / wpx, py = mh / hpx;
    const str = (v) => (Array.isArray(v) ? v : []), pick = (v, k) => (k === 0 ? v[0] : v.length > 1 ? v[1] : v[0]);
    const unit = (node, key, k, i) => {                  // FRACTION / PIXEL / WORLD -> inherit
      const s = pick(str(node.f[key]), k), u = s === 'FRACTION' ? F : s === 'PIXEL' ? P : W;
      return u === W ? (i >= 0 ? unit(parents[i], key, k, i - 1) : F) : u;
    };
    const num = (v, k) => (k === 0 ? v[0] ?? 0 : v[1] ?? v[0] ?? 0);
    const sizeX = num(str(ln.f.size), 0), sizeY = num(str(ln.f.size), 1), offX = num(str(ln.f.offset), 0), offY = num(str(ln.f.offset), 1);
    const rect = [0, 0, 0, 0], sux = unit(ln, 'sizeUnits', 0, index), suy = unit(ln, 'sizeUnits', 1, index);
    if (sux === F) rect[2] = sizeX * pr[2]; else if (sux === P) rect[2] = sizeX * px;
    if (suy === F) rect[3] = sizeY * pr[3]; else if (suy === P) rect[3] = sizeY * py;
    const al = str(ln.f.align), ax = al[0] === 'LEFT' ? -1 : al[0] === 'RIGHT' ? 1 : 0, ay = al[1] === 'BOTTOM' ? -1 : al[1] === 'TOP' ? 1 : 0;
    const tr = [0, 0, 0];
    if (ax) tr[0] = ax * (pr[2] - rect[2]) / 2; else if (sux === P && (Math.round(wpx) & 1)) tr[0] = -px / 2;
    if (ay) tr[1] = ay * (pr[3] - rect[3]) / 2; else if (sux === P && (Math.round(hpx) & 1)) tr[1] = -py / 2;
    const oux = unit(ln, 'offsetUnits', 0, index), ouy = unit(ln, 'offsetUnits', 1, index), off = [0, 0, 0];
    if (oux === F) off[0] = offX * pr[2]; else if (oux === P) off[0] = offX * mw / wpx;
    if (ouy === F) off[1] = offY * pr[3]; else if (ouy === P) off[1] = offY * mh / hpx;
    const sm = (k) => { const s = pick(str(ln.f.scaleMode), k), m = s === 'FRACTION' ? F : s === 'PIXEL' ? P : s === 'STRETCH' ? S : N; return !parents.length && m === N ? F : m; };
    const smx = sm(0), smy = sm(1);
    const par = tn.parent ? tn.parent.getWorldMatrix() : B.Matrix.Identity(), V = cam.getViewMatrix(true), MV = par.multiply(V);
    const cs = new B.Vector3(), cq = new B.Quaternion(), ct = new B.Vector3(); MV.decompose(cs, cq, ct);
    const sc = [1, 1, 1];
    if (smx === N) sc[0] = cs.x; else if (smx === F) sc[0] = rect[2]; else if (smx === P) sc[0] = mw / wpx;
    if (smy === N) sc[1] = cs.y; else if (smy === F) sc[1] = rect[3]; else if (smy === P) sc[1] = mh / hpx;
    if (smx === S) {
      if (smy === S) { if (rect[2] > rect[3]) { sc[0] = rect[2]; sc[1] = sc[0]; } else { sc[1] = rect[3]; sc[0] = sc[1]; } } else sc[0] = sc[1];
    } else if (smy === S) sc[1] = sc[0];
    tr[0] += off[0]; tr[1] += off[1]; rect[0] = tr[0]; rect[1] = tr[1]; r.rect = rect;
    const rotM = new B.Matrix(); B.Matrix.FromQuaternionToRef(cq, rotM);
    const M2 = B.Matrix.Scaling(sc[0], sc[1], sc[2]).multiply(B.Matrix.Translation(tr[0], tr[1], tr[2])).multiply(rotM).multiply(B.Matrix.Translation(ct.x, ct.y, ct.z));
    const loc = M2.multiply(V.clone().invert()).multiply(par.clone().invert());
    const s2 = new B.Vector3(), q2 = new B.Quaternion(), p2 = new B.Vector3(); loc.decompose(s2, q2, p2);
    tn.scaling.copyFrom(s2); tn.rotationQuaternion = q2; tn.position.copyFrom(p2);
  },
};

/* LayoutLayer (Layout level 1): LayoutLayer is a Grouping node that can contain most nodes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('LayoutLayer', {
  component: 'Layout', level: 1,
  container: 'layers',
  defs: {
    addChildren: ['MFNode', IN, []],
    children: ['MFNode', IO, []],
    layout: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    objectType: ['MFString', IO, ['ALL']],
    pickable: ['SFBool', IO, true],
    pointerEvents: ['SFBool', IO, true],        // X_ITE 16.6.0 has it
    removeChildren: ['MFNode', IN, []],
    viewport: ['SFNode', IO, null],
    visible: ['SFBool', IO, true],
  },
  /* A LayoutLayer is a Layer (LayerSet.js) that looks through an orthographic camera of its own (an OrthoViewpoint at 0 0 10, field of view -1 -1 1 1, so the canvas is 2 units high) and holds its
     children in an implicit LayoutGroup that uses the layer's layout (LayoutGroup.js). The viewport clips it like it does a Layer. pickable, objectType and pointerEvents are held. */
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  changed(body, n, field) { BR.layers.layerChanged(body, n, field); },
});

/* LinePickSensor (Picking level 1): LinePickSensor uses one or more pickingGeometry line segments to compute intersections with pickTarget shapes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('LinePickSensor', {
  component: 'Picking', level: 1,
  container: 'children',
  defs: {
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    intersectionType: ['SFString', INIT, "BOUNDS"],
    isActive: ['SFBool', OUT, false],
    matchCriterion: ['SFString', IO, "MATCH_ANY"],
    metadata: ['SFNode', IO, null],
    objectType: ['MFString', IO, ['ALL']],
    pickedGeometry: ['MFNode', OUT, []],
    pickedNormal: ['MFVec3f', OUT, []],
    pickedPoint: ['MFVec3f', OUT, []],
    pickedTextureCoordinate: ['MFVec3f', OUT, []],
    pickingGeometry: ['SFNode', IO, null],
    pickTarget: ['MFNode', IO, []],
    sortOrder: ['SFString', INIT, "CLOSEST"],
  },
  // X3DPickSensorNode: once per timestamp the sensor looks at the Shapes under its pickTarget that lie in a PickableGroup it may see (BR.pick, kit.js) and raises isActive and pickedGeometry
  // when the answer changes. The picking geometry is read in the frame of the sensor's parent. BOUNDS: the box of the line set against the box of the target. GEOMETRY: each line segment against each triangle of the target; pickedPoint, pickedNormal and pickedTextureCoordinate hold one entry per hit, in the target's own coordinates (as X_ITE 16.6.0).
  build(body, n, parent) { n._tn = parent; return null; },
  tick(n) { BR.pick.tick(n, 'line'); },
});

/* LineSet (Rendering level 1): LineSet is a geometry node that can contain a Coordinate|CoordinateDouble node and optionally a Color|ColorRGBA node.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('LineSet', {
  component: 'Rendering', level: 1,
  container: 'geometry',
  defs: {
    attrib: ['MFNode', IO, []],
    color: ['SFNode', IO, null],
    coord: ['SFNode', IO, null],
    fogCoord: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    normal: ['SFNode', IO, null],
    vertexCount: ['MFInt32', IO, []],
  },
  // X3DLineGeometryNode: vertexCount[i] coord vertices in a row are polyline i (drawn through the body's screen-width line path, as IndexedLineSet is). Colour is per vertex.
  lines(g) {
    const ci = []; let s = 0;
    for (const n of g.f.vertexCount || []) { for (let k = 0; k < n; k++) ci.push(s + k); ci.push(-1); s += n; }
    return { coord: null, coordIndex: Int32Array.from(ci) };
  },
  changed(body, n, field) { if (field === 'vertexCount') body.regeo(n); },
});

/* ListenerPointSource (Sound level 2): ListenerPointSource node represents position and orientation of a person listening to virtual sound in the audio scene, and provides single or multiple sound ch
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ListenerPointSource', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    description: ['SFString', IO, ""],
    dopplerEnabled: ['SFBool', IO, false],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    interauralDistance: ['SFFloat', IO, 0],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    orientation: ['SFRotation', IO, [0, 0, 1, 0]],
    pauseTime: ['SFTime', IO, 0],
    position: ['SFVec3f', IO, [0, 0, 0]],
    resumeTime: ['SFTime', IO, 0],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
    trackCurrentView: ['SFBool', IO, false],
  },
  /* Where the audio listener is: position and orientation of this node in the scene (through its parents' transforms), handed to Web Audio in the camera's space once per frame. With
     trackCurrentView the listener sits at the camera (the origin of view space, looking down -z). enabled = false leaves the listener alone. interauralDistance, gain and dopplerEnabled are
     held (Web Audio has no use for them). */
  build(body, n, parent) { BR.snd.space.anchor(body, n, parent); BR.snd.types.ListenerPointSource.pose(n); return null; },
  changed(body, n) { BR.snd.types.ListenerPointSource.pose(n); BR.snd.types.ListenerPointSource.track(n); },
  init(n, w) { BR.snd.types.ListenerPointSource.track(n); },
  receive(n) { Promise.resolve().then(() => { BR.snd.types.ListenerPointSource.pose(n); BR.snd.types.ListenerPointSource.track(n); }); return false; },
});

BR.snd.types.ListenerPointSource = {
  place(n, P, dir) {
    if (n.f.enabled === false || n.f.trackCurrentView) return;
    const c = BR.audio.ctx(); if (!c) return; const L = n._lis = c.listener, F = dir(0, 0, -1), U = dir(0, 1, 0);
    L.positionX.value = P.x; L.positionY.value = P.y; L.positionZ.value = P.z; L.forwardX.value = F.x; L.forwardY.value = F.y; L.forwardZ.value = F.z; L.upX.value = U.x; L.upY.value = U.y; L.upZ.value = U.z;
  },
  pose(n) {
    const a = n._anchor; if (!a) return; const p = n.f.position, o = n.f.orientation;
    a.position.set(p[0], p[1], p[2]); a.rotationQuaternion = BABYLON.Quaternion.RotationAxis(new BABYLON.Vector3(o[0], o[1], o[2]).normalize(), o[3]);
  },
  track(n) {
    if (n.f.enabled === false || !n.f.trackCurrentView) return; const c = BR.audio.ctx(); if (!c) return; const L = n._lis = c.listener;
    L.positionX.value = 0; L.positionY.value = 0; L.positionZ.value = 0; L.forwardX.value = 0; L.forwardY.value = 0; L.forwardZ.value = -1; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
  },
};

/* LoadSensor (Networking level 3): LoadSensor generates events as watchList child nodes are either loaded or fail to load.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('LoadSensor', {
  component: 'Networking', level: 3,
  container: 'children',
  defs: {
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    isActive: ['SFBool', OUT, false],
    isLoaded: ['SFBool', OUT, false],
    loadTime: ['SFTime', OUT, 0],
    metadata: ['SFNode', IO, null],
    progress: ['SFFloat', OUT, 0],
    timeOut: ['SFTime', IO, 0],
  },
  // NetworkSensor: watches the children that carry a url (textures, Inline, audio, ...). isActive from the first count until all are loaded, one failed, or timeOut passed;
  // progress = loaded / total; loadTime when all loaded. The count rules are X_ITE 16.6.0's (an aborted sensor still reports isLoaded when the last child later completes).
  init(n) {
    const L = n._ls = { objs: [], recs: new Map(), aborted: false, timer: 0 };
    const set = (f, v) => { if (JSON.stringify(n.f[f]) !== JSON.stringify(v)) BR.fire(n, f, v); };
    const now = () => performance.timeOrigin / 1000 + performance.now() / 1000;
    const setTimeOut = () => {
      if (!n.f.isActive) return; clearTimeout(L.timer); L.aborted = false;
      if (n.f.timeOut > 0) L.timer = setTimeout(() => { clearTimeout(L.timer); L.aborted = true; if (n.f.enabled) count(); }, n.f.timeOut * 1000);
    };
    const count = () => {
      const u = L.objs;
      if (!u.length) { set('isActive', false); set('isLoaded', false); set('progress', 0); return; }
      const complete = u.filter((o) => o.state === 'complete').length, failed = u.filter((o) => o.state === 'failed').length, loaded = complete === u.length, progress = complete / u.length;
      if (L.aborted || failed || loaded) { clearTimeout(L.timer); set('isActive', false); set('isLoaded', loaded); set('progress', progress); if (loaded) BR.fire(n, 'loadTime', now()); }
      else if (n.f.isActive) set('progress', progress);
      else { set('isActive', true); set('progress', progress); setTimeOut(); }
    };
    const load = (o) => {
      const urls = (o.node.f.url || []).slice(); o.state = 'loading';
      const next = () => {
        if (!urls.length) { o.state = 'failed'; return count(); }
        const u = BR.resolveUrl(urls.shift());
        if (o.node.type === 'ImageTexture') { const im = new Image(); im.onload = () => { o.state = 'complete'; count(); }; im.onerror = next; im.src = u; }
        else fetch(u).then((r) => { if (r.ok) { o.state = 'complete'; count(); } else next(); }, next);
      };
      next();
    };
    // X_ITE 16.6.0 reset(): forget the list, and when enabled take the children that carry a url (a child that loaded earlier counts at once), then count. A change of children or of enabled to true runs it again.
    const remove = () => { clearTimeout(L.timer); L.objs = []; };
    const reset = () => {
      remove(); if (!n.f.enabled) return;
      const fresh = [];
      L.objs = (n.f.children || []).filter((c) => c.f && Array.isArray(c.f.url)).map((node) => {
        let o = L.recs.get(node); if (!o) { o = { node, state: 'loading' }; L.recs.set(node, o); fresh.push(o); } return o;
      });
      count(); for (const o of fresh) load(o);
    };
    L.reset = reset; L.remove = remove;
    L.abort = () => { clearTimeout(L.timer); L.aborted = true; if (n.f.enabled) count(); };
    setTimeout(reset, 0);
  },
  fieldSet(n, field) { if (field === 'children' && n._ls) n._ls.reset(); },
  receive(n, field, v) {
    const L = n._ls; if (!L || !(field === 'enabled' || field === 'children' || field === 'timeOut')) return false;
    n.f[field] = v; events.emit(n, field, v);
    if (field === 'enabled') { if (v) L.reset(); else { L.abort(); L.remove(); } }
    else if (field === 'children') L.reset();
    else if (n.f.isActive) { clearTimeout(L.timer); L.aborted = false; if (v > 0) L.timer = setTimeout(L.abort, v * 1000); }
    return true;
  },
});

/* LocalFog (EnvironmentalEffects level 4): LocalFog simulates atmospheric effects by blending distant objects with fog color.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('LocalFog', {
  component: 'EnvironmentalEffects', level: 4,
  container: 'children',
  defs: {
    color: ['SFColor', IO, [1, 1, 1]],
    enabled: ['SFBool', IO, true],
    fogType: ['SFString', IO, "LINEAR"],
    metadata: ['SFNode', IO, null],
    visibilityRange: ['SFFloat', IO, 0],
  },
  /* LocalFog is a child node: it fogs the geometry of the group it sits in (its siblings and everything under them), nothing outside. visibilityRange is the distance at which an object
     is fully hidden (0 turns the fog off). Babylon's fog is scene wide, so the body keeps a small registry of LocalFog scopes and, once per frame, switches each mesh's applyFog on for the
     meshes inside a scope (re-evaluated every frame, so enabled, colour, range and type changes show at once), and just before a mesh is drawn loads that scope's colour and range into the scene's fog values (mesh.onBeforeRenderObservable). That works while the materials of
     two meshes with different fogs are not the same object, which holds here (one material per shape). Fog colour is blended after the material colour, as in X_ITE. */
  build(body, n, parent) { BR.fog.add(body, n, parent); return null; },
});

BR.fog = {
  reg(body) {                                   // one registry per world on screen, replaced when the world is
    let F = body._fog;
    if (!F) {
      F = body._fog = { world: null, by: new Map(), of: new WeakMap(), mode: -1 };
      body.scene.onBeforeRenderObservable.add(() => { BR.fog.frame(body); BR.fog.fcFrame(body); });
    }
    if (F.world !== body.world) { F.world = body.world; F.by.clear(); F.mode = -1; body.scene.fogMode = BABYLON.Scene.FOGMODE_NONE; }
    return F;
  },
  add(body, n, tn) { const F = BR.fog.reg(body), l = F.by.get(tn) || []; l.push(n); F.by.set(tn, l); },
  live: (n) => n.f.enabled !== false && n.f.visibilityRange > 0,
  /* the fog of a mesh: the nearest group above it that holds an active LocalFog (the first active one when a group holds several) */
  scope(F, m) { for (let p = m.parent; p; p = p.parent) { const l = F.by.get(p); if (l) { const f = l.find(BR.fog.live); if (f) return f; } } return BR.fog.world(F); },
  world: (F) => (F.world && F.world.nodes.find((x) => x.type === 'Fog' && x.f.isBound && BR.fog.live(x))) || null,   // the bound Fog of the world, when it is on
  /* Babylon's three fog laws for X3D's: LINEAR is the same law (0 to visibilityRange); EXPONENTIAL (exp(-d / (range - d)) in X3D) becomes Babylon's EXP and EXPONENTIAL2 its EXP2, both
     scaled to the same 37% (1/e) at half the range, which is a near match in the first half and softer at the end, where X3D's reaches full fog at the range */
  params(sc, n) {
    const r = n.f.visibilityRange, c = n.f.color, t = String(n.f.fogType || 'LINEAR').toUpperCase();
    sc.fogColor.set(c[0], c[1], c[2]);
    if (sc.fogMode === BABYLON.Scene.FOGMODE_LINEAR) { sc.fogStart = 0; sc.fogEnd = r; } else sc.fogDensity = 2 / r;
    return t;
  },
  frame(body) {
    const F = BR.fog.reg(body), sc = body.scene, S = BABYLON.Scene;
    const act = [...F.by.values()].flat().filter(BR.fog.live), wf = BR.fog.world(F); if (wf) act.push(wf);
    const want = !act.length ? S.FOGMODE_NONE : { EXPONENTIAL: S.FOGMODE_EXP, EXPONENTIAL2: S.FOGMODE_EXP2 }[String(act[0].f.fogType || 'LINEAR').toUpperCase()] || S.FOGMODE_LINEAR;
    let changed = false;
    if (sc.fogMode !== want) { sc.fogMode = want; changed = true; }
    if (want === S.FOGMODE_NONE) return;
    for (const m of sc.meshes) {
      if (m.metadata && (m.metadata.background || m.metadata.fogOverlay)) continue;
      if (F.fc && F.fc.has(m)) { m.applyFog = false; continue; }      // a mesh with a FogCoordinate is fogged by its overlay (below), not by the scene fog
      const f = BR.fog.scope(F, m); if (F.of.get(m) !== (f || null)) { F.of.set(m, f || null); m.applyFog = !!f; changed = true; }
      if (!m.__fogHook) { m.__fogHook = true; m.onBeforeRenderObservable.add(() => { const g = F.of.get(m); if (g) BR.fog.params(sc, g); }); }
    }
    if (changed) sc.markAllMaterialsAsDirty(BABYLON.Constants.MATERIAL_MiscDirtyFlag);
  },
  /* FogCoordinate: the fog amount of a vertex comes from the node (depth 0 = clear, 1 = fully fogged) instead of from the distance. X_ITE blends colour = mix(fogColor, color, 1 - depth), and so does a
     second copy of the mesh drawn over the first, unlit, with vertex colour = the scope's fog colour and vertex alpha = depth. It is only on while a LocalFog or the Fog covers the mesh. */
  coord(body, shape, r) {
    const g = shape.f.geometry, fc = g && g.f && g.f.fogCoord; if (!fc || !r.meshes) return;
    const F = BR.fog.reg(body), over = [];
    F.fc ||= new Set(); F.list ||= [];
    for (const m of r.meshes) {
      if (!m.getTotalVertices || !m.getTotalVertices()) continue;
      const o = m.clone(m.name + '-fog', m.parent, true); o.makeGeometryUnique(); o.isPickable = false; o.metadata = { fogOverlay: true };
      const mat = new BABYLON.StandardMaterial('fogmat-' + shape.id, body.scene);
      mat.disableLighting = true; mat.emissiveColor.set(1, 1, 1); mat.diffuseColor.set(0, 0, 0); mat.specularColor.set(0, 0, 0); mat.backFaceCulling = m.material ? m.material.backFaceCulling : false; if (m.material) mat.sideOrientation = m.material.sideOrientation;
      mat.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND; mat.zOffset = -1; mat.fogEnabled = false;
      o.material = mat; o.useVertexColors = true; o.hasVertexAlpha = true; o.applyFog = false; o.setEnabled(false);
      m.applyFog = false; F.fc.add(m); over.push(o); F.list.push({ base: m, over: o, fc, key: '' });
    }
    r.hatch = (r.hatch || []).concat(over);
  },
  fcFrame(body) {
    const F = body._fog; if (!F || !F.list) return;
    F.list = F.list.filter((e) => !e.base.isDisposed() && !e.over.isDisposed() ? true : (F.fc.delete(e.base), !e.over.isDisposed() && e.over.dispose(false, true), false));
    for (const e of F.list) {
      const f = BR.fog.scope(F, e.base), on = !!f && e.base.isEnabled(); e.over.setEnabled(on); if (!on) continue;
      const d = e.fc.f.depth || [], c = f.f.color, key = c.join() + '|' + (e.fc.version || 0) + '|' + (body._fcN || 0) + '|' + d.length;
      if (key === e.key) continue; e.key = key;
      const nv = e.over.getTotalVertices(), rgba = new Float32Array(nv * 4);
      for (let i = 0; i < nv; i++) { rgba[i * 4] = c[0]; rgba[i * 4 + 1] = c[1]; rgba[i * 4 + 2] = c[2]; rgba[i * 4 + 3] = Math.min(1, Math.max(0, d[i] || 0)); }
      e.over.setVerticesData(BABYLON.VertexBuffer.ColorKind, rgba, true);
    }
  },
};

/* Matrix3VertexAttribute (Shaders level 1): Matrix3VertexAttribute defines a set of per-vertex 3x3 matrix attributes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Matrix3VertexAttribute', {
  component: 'Shaders', level: 1,
  container: 'attrib',
  defs: {
    metadata: ['SFNode', IO, null],
    name: ['xs:NMTOKEN', INIT, ""],
    value: ['MFMatrix3f', IO, []],
  },
  /* Per-vertex matrix attributes are read by a shader program, and the bridge has none (the body runs WGSL ports of known shaders, not GLSL source): the node keeps its name and its values and
     draws nothing (gap). */
  build() { return null; },
});

/* Matrix4VertexAttribute (Shaders level 1): Matrix4VertexAttribute defines a set of per-vertex 4x4 matrix attributes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Matrix4VertexAttribute', {
  component: 'Shaders', level: 1,
  container: 'attrib',
  defs: {
    metadata: ['SFNode', IO, null],
    name: ['xs:NMTOKEN', INIT, ""],
    value: ['MFMatrix4f', IO, []],
  },
  /* As Matrix3VertexAttribute: held for a shader program that the bridge does not run (gap). */
  build() { return null; },
});

/* MetadataBoolean (Core level 1): The metadata provided by this node is contained in the Boolean values of the value field.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('MetadataBoolean', {
  component: 'Core', level: 1,
  container: 'value',
  defs: {
    metadata: ['SFNode', IO, null],
    name: ['SFString', IO, ""],
    reference: ['SFString', IO, ""],
    value: ['MFBool', IO, []],
  },
  // Core: data only. The reader keeps name, reference and value; an application reads them through the SAI. Nothing is drawn.
});

/* MetadataFloat (Core level 1): The metadata provided by this node is contained in the single-precision floating point numbers of the value field.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('MetadataFloat', {
  component: 'Core', level: 1,
  container: 'value',
  defs: {
    metadata: ['SFNode', IO, null],
    name: ['SFString', IO, ""],
    reference: ['SFString', IO, ""],
    value: ['MFFloat', IO, []],
  },
  // Core: data only. The reader keeps name, reference and value; an application reads them through the SAI. Nothing is drawn.
});

/* MicrophoneSource (Sound level 2): MicrophoneSource captures input from a physical microphone in the real world.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('MicrophoneSource', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    description: ['SFString', IO, ""],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    streamIdentifier: ['MFString', IO, []],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    mediaDeviceID: ['SFString', IO, ""],
    metadata: ['SFNode', IO, null],
    pauseTime: ['SFTime', IO, 0],
    resumeTime: ['SFTime', IO, 0],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
  },
  /* The microphone as a sound source: starts when the clock starts it, asking the browser for the microphone (mediaDeviceID picks the device); stops when the clock stops it. Without a
     microphone, or without permission, nothing plays and the error is written to the console, as in X_ITE. */
  init: BR.snd.init,
  receive: BR.snd.receive,
  tick(n, now) {
    const what = BR.td.tick(n, now), au = n._au; if (!au) return;
    if (what === 'start' || what === 'resume') BR.mic.start(n);
    else if (what === 'pause' || what === 'stop') BR.mic.stop(n);
  },
});

BR.mic = {
  start(n) {
    const au = n._au; if (!au || typeof navigator === 'undefined' || !navigator.mediaDevices) return;
    navigator.mediaDevices.getUserMedia({ audio: { deviceId: n.f.mediaDeviceID } }).then((ms) => {
      if (!n.f.isActive) { ms.getTracks().forEach((t) => t.stop()); return; }
      au.mic = au.c.createMediaStreamSource(ms); au.mic.connect(au.out);
    }).catch((e) => console.error(e.message));
  },
  stop(n) { const au = n._au; if (au && au.mic) { au.mic.disconnect(); au.mic.mediaStream.getTracks().forEach((t) => t.stop()); au.mic = null; } },
};
BR.snd.types.MicrophoneSource = { source: true, apply(n) { const au = n._au; if (au) au.out.gain.value = n.f.gain; } };

/* MotorJoint (RigidBodyPhysics level 2): MotorJoint drives relative angular velocities between body1 and body2 within a common reference frame.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('MotorJoint', {
  component: 'RigidBodyPhysics', level: 2,
  container: 'joints',
  defs: {
    autoCalc: ['SFBool', INIT, false],
    axis1Angle: ['SFFloat', IO, 0],
    axis1Torque: ['SFFloat', IO, 0],
    axis2Angle: ['SFFloat', IO, 0],
    axis2Torque: ['SFFloat', IO, 0],
    axis3Angle: ['SFFloat', IO, 0],
    axis3Torque: ['SFFloat', IO, 0],
    body1: ['SFNode', IO, null],
    body2: ['SFNode', IO, null],
    enabledAxes: ['SFInt32', IO, 1],
    forceOutput: ['MFString', IO, ["NONE"]],
    metadata: ['SFNode', IO, null],
    motor1Angle: ['SFFloat', OUT, 0],
    motor1AngleRate: ['SFFloat', OUT, 0],
    motor1Axis: ['SFVec3f', IO, [1, 0, 0]],
    motor2Angle: ['SFFloat', OUT, 0],
    motor2AngleRate: ['SFFloat', OUT, 0],
    motor2Axis: ['SFVec3f', IO, [0, 1, 0]],
    motor3Angle: ['SFFloat', OUT, 0],
    motor3AngleRate: ['SFFloat', OUT, 0],
    motor3Axis: ['SFVec3f', IO, [0, 0, 1]],
    stop1Bounce: ['SFFloat', IO, 0],
    stop1ErrorCorrection: ['SFFloat', IO, 0.8],
    stop2Bounce: ['SFFloat', IO, 0],
    stop2ErrorCorrection: ['SFFloat', IO, 0.8],
    stop3Bounce: ['SFFloat', IO, 0],
    stop3ErrorCorrection: ['SFFloat', IO, 0.8],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* MovieTexture (Texturing level 3): MovieTexture applies a 2D movie image to surface geometry, or provides audio for a Sound node.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('MovieTexture', {
  component: 'Texturing', level: 3,
  container: 'texture',
  defs: {
    autoRefresh: ['SFTime', IO, 0],
    autoRefreshTimeLimit: ['SFTime', IO, 3600],
    description: ['SFString', IO, ""],
    duration_changed: ['SFTime', OUT, 0],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    load: ['SFBool', IO, true],
    loop: ['SFBool', IO, false],
    metadata: ['SFNode', IO, null],
    pauseTime: ['SFTime', IO, 0],
    pitch: ['SFFloat', IO, 1.0],
    repeatS: ['SFBool', INIT, true],
    repeatT: ['SFBool', INIT, true],
    resumeTime: ['SFTime', IO, 0],
    speed: ['SFFloat', IO, 1.0],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
    textureProperties: ['SFNode', INIT, null],
    url: ['MFString', IO, []],
  },
  // X3DTexture2DNode + TimeDependentNode: a video file shown as a texture. Starts when time reaches startTime, stops at stopTime (when it is after startTime) or when a non-looping
  // clip ends, pauses at pauseTime and resumes at resumeTime, as the TimeSensor family does. The page's <video> element (muted, so it may play unattended) is the source; speed is its
  // playbackRate. duration_changed fires when the file's length is known; elapsedTime counts the playing time. Needs a document; the picture is shown by the body (body-br tex).
  init(n) {
    if (typeof document === 'undefined') return;
    const v = n._video = document.createElement('video'), st = n._mt = { start: 0, t0: 0, pausedAt: 0, pausedAcc: 0 };
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    v.addEventListener('loadedmetadata', () => BR.fire(n, 'duration_changed', v.duration));
    v.addEventListener('ended', () => { if (n.f.isActive && !n.f.loop) st.ended = true; });
    setTimeout(() => { if (n.f.load && n.f.enabled && n.f.url && n.f.url.length) v.src = BR.resolveUrl(n.f.url[0]); }, 0);
  },
  tick(n, now) {
    const v = n._video, st = n._mt, f = n.f; if (!v || !st) return;
    if (v.playbackRate !== f.speed && f.speed > 0) v.playbackRate = f.speed;
    v.loop = !!f.loop;
    if (!f.isActive) {
      if (f.enabled && f.startTime > 0 && f.startTime > st.start && now >= f.startTime && !(f.stopTime > f.startTime && now >= f.stopTime)) {
        st.start = f.startTime; st.t0 = now; st.pausedAcc = 0; st.ended = false; v.currentTime = 0; v.play().catch(() => {});
        BR.fire(n, 'isActive', true);
      }
      return;
    }
    const stop = () => { v.pause(); if (f.isPaused) BR.fire(n, 'isPaused', false); BR.fire(n, 'isActive', false); BR.fire(n, 'elapsedTime', now - st.t0 - st.pausedAcc); };
    if ((f.stopTime > st.start && now >= f.stopTime) || st.ended) return stop();
    if (!f.isPaused) {
      if (f.pauseTime > f.resumeTime && now >= f.pauseTime && f.pauseTime >= st.start) { v.pause(); st.pausedAt = now; BR.fire(n, 'isPaused', true); }
      else BR.fire(n, 'elapsedTime', now - st.t0 - st.pausedAcc);
    } else if (f.resumeTime >= f.pauseTime && now >= f.resumeTime) { st.pausedAcc += now - st.pausedAt; v.play().catch(() => {}); BR.fire(n, 'isPaused', false); }
  },
});

/* MultiTexture (Texturing level 2): MultiTexture applies several individual textures to a single geometry node, enabling a variety of visual effects that include light mapping and environment mapp
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('MultiTexture', {
  component: 'Texturing', level: 2,
  container: 'texture',
  defs: {
    alpha: ['SFFloat', IO, 1],
    color: ['SFColor', IO, [1, 1, 1]],
    description: ['SFString', IO, ""],
    function: ['MFString', IO, []],
    metadata: ['SFNode', IO, null],
    mode: ['MFString', IO, []],
    source: ['MFString', IO, []],
    texture: ['MFNode', IO, []],
  },
  // X3DTextureNode: several textures laid over each other. Combined on a canvas into one texture when the images have loaded (body-br): mode[i] says how texture i meets the result
  // so far (REPLACE, MODULATE, MODULATE2X, MODULATE4X, ADD; anything else is MODULATE with a note). function, source, color and alpha are read and not used (gap).
  changed(body, n, field) { const t = body.texCache.get(n.id); if (t && t.redraw) t.redraw(); },
});

/* MultiTextureCoordinate (Texturing level 3): a list of TextureCoordinate nodes, one per texture channel (19775-1 18.4.5). The geometry's vertex data reads channel 0 (body-br.js, the outermost
   geometryData wrapper); a MultiTexture carries channel i as the affine map from channel 0 to channel i in its combine step. Fields: the Library hall port. */
BR.node('MultiTextureCoordinate', { component: 'Texturing', level: 3, container: 'texCoord' });

/* MultiTextureTransform (Texturing level 2): MultiTextureTransform contains multiple TextureTransform nodes, each provided for use by corresponding ImageTexture MovieTexture or PixelTexture nodes within a 
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
// TextureTransform lives in the Kansei extension (drift-ext.js) in the older readers; the same table is declared here when no extension has, so this node's children parse anywhere
if (!DEFS.TextureTransform) { DEFS.TextureTransform = { translation: ['SFVec2f', IO, [0, 0]], rotation: ['SFFloat', IO, 0], scale: ['SFVec2f', IO, [1, 1]], center: ['SFVec2f', IO, [0, 0]], metadata: ['SFNode', IO, null] }; CONTAINER.TextureTransform = 'textureTransform'; }
BR.node('MultiTextureTransform', {
  component: 'Texturing', level: 2,
  container: 'textureTransform',
  defs: {
    metadata: ['SFNode', IO, null],
    textureTransform: ['MFNode', IO, []],
  },
  // X3DTextureTransformNode: one TextureTransform per stage of a MultiTexture; a single TextureTransform in the Appearance applies to every stage. The body (body-br) moves each stage's
  // image on the combining canvas by the inverse of the texture-coordinate transform (tc' = T + C + R S (tc - C)). Read when the MultiTexture is built; later edits are not followed (gap).
});

/* NormalInterpolator (Interpolation level 2): NormalInterpolator generates a series of normal (perpendicular) 3-tuple SFVec3f values.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('NormalInterpolator', {
  component: 'Interpolation', level: 2,
  container: 'children',
  defs: {
    key: ['MFFloat', IO, []],
    keyValue: ['MFVec3f', IO, []],
    metadata: ['SFNode', IO, null],
    set_fraction: ['SFFloat', IN, 0],
    value_changed: ['MFVec3f', OUT, []],
  },
  // Interpolation component: keyValue holds (keyValue.length / key.length) unit normals per key; value_changed is that many normals, each slerped between the two keys
  receive(n, field, v) {
    if (field !== 'set_fraction') return false;
    const key = n.f.key, kv = n.f.keyValue; if (!key.length) return true;
    const size = Math.floor(kv.length / key.length), ks = BR.keySearch(key, v); if (!size || !ks) return true;
    const out = [];
    for (let j = 0; j < size; j++) {
      const a = kv[ks[0] * size + j], b = kv[(key.length > 1 ? ks[1] : ks[0]) * size + j], t = ks[2];
      const c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      if (c >= 1) { out.push(a.slice()); continue; }
      const w = Math.acos(Math.max(-1, c)), s = Math.sin(w);
      if (s < 1e-12) { out.push(a.map((x, i) => x + (b[i] - x) * t)); continue; }   // antiparallel normals: no unique arc, fall back to a plain lerp (gap G1)
      const s0 = Math.sin((1 - t) * w) / s, s1 = Math.sin(t * w) / s; out.push(a.map((x, i) => x * s0 + b[i] * s1));
    }
    n.f.value_changed = out; events.emit(n, 'value_changed', out);
    return true;
  },
});

/* NurbsCurve (NURBS level 1): NurbsCurve is a 3D curve analogous to NurbsPatchSurface.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('NurbsCurve', {
  component: 'NURBS', level: 1,
  container: 'geometry',
  defs: {
    closed: ['SFBool', INIT, false],
    controlPoint: ['SFNode', IO, null],
    knot: ['MFDouble', INIT, []],
    metadata: ['SFNode', IO, null],
    order: ['SFInt32', INIT, 3],
    tessellation: ['SFInt32', IO, 0],
    weight: ['MFDouble', IO, []],
  },
  // The curve is a line geometry (the body's screen-width line path, the one IndexedLineSet uses): tessellation + 1 points of the rational B-spline over the control points of a Coordinate or
  // CoordinateDouble (BR.nurbs in src/nurbs.js). Fewer control points than the order, or an order below 2, draws nothing. A change of controlPoint's points redraws it (refs).
  refs: ['controlPoint'],
  lines(g) {
    const f = g.f, N = BR.nurbs, c = N.curve({ pts: N.points(f.controlPoint && f.controlPoint.f.point, 3), order: f.order, knot: f.knot, weight: f.weight, closed: f.closed });
    if (!c) return { coord: new Float32Array(0), coordIndex: new Int32Array(0) };
    const p = N.sample(c, f.tessellation), n = p.length / 3, ci = new Int32Array(n + 1); for (let i = 0; i < n; i++) ci[i] = i; ci[n] = -1;
    return { coord: p, coordIndex: ci };
  },
  changed(body, n, field) { if (field === 'tessellation' || field === 'weight' || field === 'controlPoint') { body.regeo(n); BR.nurbs.redrawUsers(body, n); } },   // a swept surface that sweeps along this curve draws again
});

/* NurbsCurve2D (NURBS level 3): NurbsCurve2D defines a trimming segment that is part of a trimming contour in the u-v domain of a surface.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('NurbsCurve2D', {
  component: 'NURBS', level: 3,
  container: 'children',
  defs: {
    closed: ['SFBool', INIT, false],
    controlPoint: ['MFVec2d', IO, []],
    knot: ['MFDouble', INIT, []],
    metadata: ['SFNode', IO, null],
    order: ['SFInt32', INIT, 3],
    tessellation: ['SFInt32', IO, 0],
    weight: ['MFDouble', IO, []],
  },
  // A data node: nothing is drawn where it sits (it is the profile or trajectory of a swung surface, or a piece of a Contour2D). spec.tessellate(node, type) is what those nodes read:
  // type 0 [x, y, ...], type 1 [x, 0, y, ...], type 2 [x, y, 0, ...] (BR.nurbs.control2D). A change redraws the swung surfaces that use it.
  tessellate: (n, type) => BR.nurbs.control2D(n, type),
  changed(body, n) { BR.nurbs.redrawUsers(body, n); },
});

/* NurbsOrientationInterpolator (NURBS level 1): NurbsOrientationInterpolator describes a 3D NURBS curve and outputs interpolated orientation values.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('NurbsOrientationInterpolator', {
  component: 'NURBS', level: 1,
  container: 'children',
  defs: {
    controlPoint: ['SFNode', IO, null],
    knot: ['MFDouble', IO, []],
    metadata: ['SFNode', IO, null],
    order: ['SFInt32', IO, 3],
    set_fraction: ['SFFloat', IN, 0],
    value_changed: ['SFRotation', OUT, [0, 0, 0, 0]],
    weight: ['MFDouble', IO, []],
  },
  // value_changed turns the +Z axis onto the direction of the curve at set_fraction (the first derivative of the rational B-spline, so an object that points along +Z follows the curve): the
  // shortest turn, and for a curve that runs along -Z half a circle about +Y (the same choice as X_ITE 16.6.0). A stopped curve (zero derivative) raises no event.
  receive(n, field, v) {
    if (field !== 'set_fraction') return false;
    n.f.set_fraction = v; const c = BR.nurbsCurveOf(n);
    if (c) { const d = c.deriv(c.param(Math.max(0, Math.min(1, v)))).d; if (Math.hypot(d[0], d[1], d[2]) > 1e-12) BR.emit(n, 'value_changed', BR.nurbs.rotateTo([0, 0, 1], d)); }
    return true;
  },
});

/* NurbsPatchSurface (NURBS level 1): NurbsPatchSurface defines a contiguous 3D Non-Uniform Rational B-Spline (NURBS) surface.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
/* the surface of a NurbsPatchSurface (and, later, the base of a trimmed one): null when the data cannot make a surface */
BR.nurbsPatchOf = (g) => {
  const f = g.f, N = BR.nurbs;
  return N.surface({ pts: N.points(f.controlPoint && f.controlPoint.f.point, 3), uDim: f.uDimension, vDim: f.vDimension, uOrder: f.uOrder, vOrder: f.vOrder, uKnot: f.uKnot, vKnot: f.vKnot, weight: f.weight, uClosed: f.uClosed, vClosed: f.vClosed });
};
/* the segments over the surface: the tessellation field (BR.nurbs.tessellation) times the tessellationScale of the NurbsSet that holds it, rounded down, at least 1 */
BR.nurbsGrid = (g, s) => {
  const f = g.f, k = g._tessScale === undefined ? 1 : g._tessScale;
  return [Math.max(1, Math.floor(BR.nurbs.tessellation(f.uTessellation, f.uDimension) * k)), Math.max(1, Math.floor(BR.nurbs.tessellation(f.vTessellation, f.vDimension) * k))];
};
BR.node('NurbsPatchSurface', {
  component: 'NURBS', level: 1,
  container: 'geometry',
  defs: {
    controlPoint: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    solid: ['SFBool', INIT, true],
    texCoord: ['SFNode', IO, null],
    uClosed: ['SFBool', INIT, false],
    uDimension: ['SFInt32', INIT, 0],
    uKnot: ['MFDouble', INIT, []],
    uOrder: ['SFInt32', INIT, 3],
    uTessellation: ['SFInt32', IO, 0],
    vClosed: ['SFBool', INIT, false],
    vDimension: ['SFInt32', INIT, 0],
    vKnot: ['MFDouble', INIT, []],
    vOrder: ['SFInt32', INIT, 3],
    vTessellation: ['SFInt32', IO, 0],
    weight: ['MFDouble', IO, []],
  },
  // A geometry node drawn through the triangle path: a (nu + 1) x (nv + 1) grid of the rational surface, two triangles a cell, counter-clockwise round the normal dS/du x dS/dv; the normals are the
  // analytic ones (smooth, not the face normals X_ITE averages); texture coordinates run 0..1 over the grid, or come from a TextureCoordinate node with one coordinate per control point (it is
  // evaluated over the same knots, the way the standard says), or a NurbsTextureCoordinate (a surface of its own, BR.nurbsTexSurface). The grid is drawn again when a tessellation, the weights, the control points or the
  // texture coordinates change, and when a NurbsSet changes its tessellationScale.
  refs: ['controlPoint'],
  geometry(g) {
    const s = BR.nurbsPatchOf(g), N = BR.nurbs;
    if (!s) return { pos: new Float32Array(0), nrm: new Float32Array(0), uv: null, idx: new Uint32Array(0), col: null };
    const [nu, nv] = BR.nurbsGrid(g), t = g.f.texCoord, tp = t && ['TextureCoordinate', 'TextureCoordinate3D', 'TextureCoordinate4D'].includes(t.type) ? t.f.point : null;
    const w = t && t.type === 'TextureCoordinate4D' ? 4 : t && t.type === 'TextureCoordinate3D' ? 3 : 2, tpts = tp ? N.points(tp, w).map((p) => p.slice(0, 2)) : [];
    return N.mesh(s, nu, nv, tpts.length >= s.uDim * s.vDim ? s.sibling(tpts) : t && t.type === 'NurbsTextureCoordinate' ? BR.nurbsTexSurface(t) : null);
  },
  changed(body, n, field) { if (field === 'uTessellation' || field === 'vTessellation' || field === 'weight' || field === 'controlPoint' || field === 'texCoord') body.regeo(n); },
});

/* NurbsPositionInterpolator (NURBS level 1): NurbsPositionInterpolator describes a 3D NURBS curve and outputs interpolated position values.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
/* the open curve of an interpolator node (no closed field): null when order and control points cannot make one */
BR.nurbsCurveOf = (n) => { const f = n.f, N = BR.nurbs; return N.curve({ pts: N.points(f.controlPoint && f.controlPoint.f.point, 3), order: f.order, knot: f.knot, weight: f.weight, closed: false }); };
BR.node('NurbsPositionInterpolator', {
  component: 'NURBS', level: 1,
  container: 'children',
  defs: {
    controlPoint: ['SFNode', IO, null],
    knot: ['MFDouble', IO, []],
    metadata: ['SFNode', IO, null],
    order: ['SFInt32', IO, 3],
    set_fraction: ['SFFloat', IN, 0],
    value_changed: ['SFVec3f', OUT, [0, 0, 0]],
    weight: ['MFDouble', IO, []],
  },
  // set_fraction (clamped to 0..1) walks the whole parameter domain of the curve, knot[order - 1] to knot[last - order + 1]; value_changed is the point of the rational B-spline there. The curve is
  // read from the node's fields at every event, so a changed control point, weight, order or knot shows in the next value. No curve (order < 2, fewer points than the order): no event.
  receive(n, field, v) {
    if (field !== 'set_fraction') return false;
    n.f.set_fraction = v; const c = BR.nurbsCurveOf(n);
    if (c) BR.emit(n, 'value_changed', c.at(c.param(Math.max(0, Math.min(1, v)))));
    return true;
  },
});

/* NurbsSet (NURBS level 2): NurbsSet collects a set of NurbsSurface nodes into a common group and treats NurbsSurface set as a unit during tessellation, thereby enforcing tessellation continuity along borders.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
/* the surfaces of a NurbsSet take its tessellationScale (negative counts as 0, the segments are floored and kept at 1 or more); a surface that leaves the set goes back to scale 1 */
BR.nurbsSetApply = (set, dropped) => {
  const body = R.bridge.body, scale = Math.max(0, +set.f.tessellationScale), isSurf = (g) => !!g && (g.type === 'NurbsPatchSurface' || g.type === 'NurbsTrimmedSurface');
  for (const g of dropped || []) if (isSurf(g) && g._tessScale !== undefined) { g._tessScale = undefined; if (body) body.regeo(g); }
  for (const g of set.f.geometry || []) if (isSurf(g) && g._tessScale !== scale) { g._tessScale = scale; if (body) body.regeo(g); }
};
BR.node('NurbsSet', {
  component: 'NURBS', level: 2,
  container: 'children',
  defs: {
    addGeometry: ['MFNode', IN, []],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    geometry: ['MFNode', IO, []],
    metadata: ['SFNode', IO, null],
    removeGeometry: ['MFNode', IN, []],
    tessellationScale: ['SFFloat', IO, 1.0],
    visible: ['SFBool', IO, true],
  },
  // The set draws nothing itself (the surfaces it lists sit in Shapes elsewhere, by DEF / USE, with their own Appearance, exactly as in X_ITE 16.6.0): it scales the tessellation of all of them
  // together so that neighbouring patches keep matching borders, and it is the one place to turn a whole model's detail up or down. geometry, addGeometry and removeGeometry change the list.
  init(n) { BR.nurbsSetApply(n); },
  receive(n, field, v) {
    if (field === 'tessellationScale') { n.f.tessellationScale = v; events.emit(n, 'tessellationScale', v); BR.nurbsSetApply(n); return true; }
    if (field === 'addGeometry' || field === 'removeGeometry' || field === 'geometry') {
      const cur = n.f.geometry || [], list = [...v];
      n.f.geometry = field === 'addGeometry' ? cur.concat(list.filter((x) => !cur.includes(x))) : field === 'removeGeometry' ? cur.filter((x) => !list.includes(x)) : list;
      events.emit(n, 'geometry', n.f.geometry); BR.nurbsSetApply(n, cur.filter((x) => !n.f.geometry.includes(x)));
      return true;
    }
    return false;
  },
});

/* NurbsSurfaceInterpolator (NURBS level 1): NurbsSurfaceInterpolator describes a 3D NURBS curve and outputs interpolated position and normal values.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.nurbsSurfaceOf = (n) => {
  const f = n.f, N = BR.nurbs;
  return N.surface({ pts: N.points(f.controlPoint && f.controlPoint.f.point, 3), uDim: f.uDimension, vDim: f.vDimension, uOrder: f.uOrder, vOrder: f.vOrder, uKnot: f.uKnot, vKnot: f.vKnot, weight: f.weight, uClosed: false, vClosed: false });
};
BR.node('NurbsSurfaceInterpolator', {
  component: 'NURBS', level: 1,
  container: 'children',
  defs: {
    controlPoint: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    normal_changed: ['SFVec3f', OUT, [0, 0, 0]],
    position_changed: ['SFVec3f', OUT, [0, 0, 0]],
    set_fraction: ['SFVec2f', IN, [0, 0]],
    uDimension: ['SFInt32', INIT, 0],
    uKnot: ['MFDouble', INIT, []],
    uOrder: ['SFInt32', INIT, 3],
    vDimension: ['SFInt32', INIT, 0],
    vKnot: ['MFDouble', INIT, []],
    vOrder: ['SFInt32', INIT, 3],
    weight: ['MFDouble', IO, []],
  },
  // set_fraction (x for u, y for v, each clamped to 0..1) walks the parameter domain of the surface; position_changed is the point of the rational surface there and normal_changed is the
  // UNIT normal dS/du x dS/dv (X_ITE 16.6.0 sends the same direction with the length of the cross product; zero where the surface is degenerate). The control points are read at every event.
  receive(n, field, v) {
    if (field !== 'set_fraction') return false;
    n.f.set_fraction = v; const s = BR.nurbsSurfaceOf(n);
    if (!s) return true;
    const cl = (x) => Math.max(0, Math.min(1, x)), e = s.deriv(s.uParam(cl(v[0])), s.vParam(cl(v[1]))), a = e.du, b = e.dv;
    const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0], l = Math.hypot(x, y, z);
    BR.emit(n, 'normal_changed', l > 1e-12 ? [x / l, y / l, z / l] : [0, 0, 0]);
    BR.emit(n, 'position_changed', e.p);
    return true;
  },
});

/* NurbsSweptSurface (NURBS level 3): a crossSectionCurve (a NurbsCurve2D or ContourPolyline2D, the points in x, y of the cross-section plane) swept along a trajectoryCurve (a NurbsCurve in 3D, the spine).
   X_ITE 16.6.0 builds it as an Extrusion: crossSection = the tessellated cross-section, spine = the tessellated trajectory, no caps, creaseAngle pi (smooth shading), solid and ccw as given; the
   bridge does the same through BR.nurbs.extrude (the swung surface's extrusion). A trajectory that is not a NurbsCurve, or either curve missing or with fewer than two points, draws nothing.
   ccw FALSE reverses the faces and the normals. */
BR.node('NurbsSweptSurface', {
  component: 'NURBS', level: 3,
  container: 'geometry',
  defs: {
    ccw: ['SFBool', INIT, true],
    crossSectionCurve: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    solid: ['SFBool', INIT, true],
    trajectoryCurve: ['SFNode', IO, null],
  },
  geometry(g) {
    const N = BR.nurbs, cs = g.f.crossSectionCurve, tr = g.f.trajectoryCurve, none = { pos: new Float32Array(0), nrm: new Float32Array(0), uv: null, idx: new Uint32Array(0), col: null };
    if (!N.isControl2D(cs) || !tr || tr.type !== 'NurbsCurve') return none;
    const c = N.curve({ pts: N.points(tr.f.controlPoint && BR.geo.coordOf(tr.f.controlPoint).f.point, 3), order: tr.f.order, knot: tr.f.knot, weight: tr.f.weight, closed: tr.f.closed });
    if (!c) return none;
    const pair = (a, k) => { const o = []; for (let i = 0; i + k <= a.length; i += k) o.push(Array.from(a.slice(i, i + k))); return o; };
    const m = N.extrude(pair(N.sample(c, tr.f.tessellation), 3), pair(N.control2D(cs, 0), 2));
    if (!m) return none;
    return g.f.ccw === false ? N.flip(m) : m;
  },
  changed(body, n, field) { if (field === 'crossSectionCurve' || field === 'trajectoryCurve') body.regeo(n); },
});

/* NurbsSwungSurface (NURBS level 3): NurbsSwungSurface contains a profileCurve and a trajectoryCurve [X3DNurbsControlCurveNode].
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('NurbsSwungSurface', {
  component: 'NURBS', level: 3,
  container: 'geometry',
  defs: {
    ccw: ['SFBool', INIT, true],
    metadata: ['SFNode', IO, null],
    profileCurve: ['SFNode', IO, null],
    solid: ['SFBool', INIT, true],
    trajectoryCurve: ['SFNode', IO, null],
  },
  // The profile curve (a NurbsCurve2D or ContourPolyline2D, tessellated to points in x, y) is the cross-section and the trajectory curve (the same kinds, points in x, z of the XZ plane) is the spine
  // of an extrusion with smooth shading and no caps, which is the swung surface: the profile's x runs along the spine's local X axis, its y along the local Z axis (BR.nurbs.extrude). Both curves are
  // tessellated by their own tessellation fields. ccw FALSE reverses the faces and the normals. A missing curve, or one with fewer than two points, draws nothing.
  geometry(g) {
    const N = BR.nurbs, p = g.f.profileCurve, t = g.f.trajectoryCurve, none = { pos: new Float32Array(0), nrm: new Float32Array(0), uv: null, idx: new Uint32Array(0), col: null };
    if (!N.isControl2D(p) || !N.isControl2D(t)) return none;
    const pair = (a, k) => { const o = []; for (let i = 0; i + k <= a.length; i += k) o.push(a.slice(i, i + k)); return o; };
    const m = N.extrude(pair(N.control2D(t, 1), 3), pair(N.control2D(p, 0), 2));
    if (!m) return none;
    return g.f.ccw === false ? N.flip(m) : m;
  },
  changed(body, n, field) { if (field === 'profileCurve' || field === 'trajectoryCurve') body.regeo(n); },
});

/* NurbsTextureCoordinate (NURBS level 1): the texture coordinates of a NurbsPatchSurface or NurbsTrimmedSurface as a NURBS surface of their own (its own orders, knots and control points in the
   (s, t) plane), read over its own parametric domain on the same grid as the surface it is the texCoord of. X_ITE 16.6.0 builds the control points as (x, y, 0, w) but samples them with
   haveWeights false, so the weights never divide anything: the texture coordinates are the plain B-spline of the control points and the weight field has no effect. This does the same on
   purpose (a gap is logged: the standard calls the surface rational). An invalid one (order below 2, fewer control points than the dimension needs) is ignored and the surface gets its
   default 0..1 coordinates. */
BR.nurbsTexSurface = (t) => {
  const N = BR.nurbs, f = t.f, uD = f.uDimension | 0, vD = f.vDimension | 0, pts = N.points(f.controlPoint, 2);
  if ((f.uOrder | 0) < 2 || (f.vOrder | 0) < 2 || uD < (f.uOrder | 0) || vD < (f.vOrder | 0) || pts.length < uD * vD) return null;
  const s = N.surface({ pts: pts.slice(0, uD * vD).map((p) => [p[0], p[1], 1]), uDim: uD, vDim: vD, uOrder: f.uOrder, vOrder: f.vOrder, uKnot: f.uKnot, vKnot: f.vKnot });
  return s && { uParam: s.uParam, vParam: s.vParam, at: (u, v) => { const p = s.at(u, v); return [p[0] / p[2], p[1] / p[2]]; } };
};
BR.node('NurbsTextureCoordinate', {
  component: 'NURBS', level: 1,
  container: 'texCoord',
  defs: {
    controlPoint: ['MFVec2f', IO, []],
    metadata: ['SFNode', IO, null],
    uDimension: ['SFInt32', INIT, 0],
    uKnot: ['MFDouble', INIT, []],
    uOrder: ['SFInt32', INIT, 3],
    vDimension: ['SFInt32', INIT, 0],
    vKnot: ['MFDouble', INIT, []],
    vOrder: ['SFInt32', INIT, 3],
    weight: ['MFDouble', IO, []],
  },
  // a change of the control points or the weights draws the surfaces that use it again
  changed(body, n, field) { if (body.world && (field === 'controlPoint' || field === 'weight')) for (const x of body.world.nodes) if ((x.type === 'NurbsPatchSurface' || x.type === 'NurbsTrimmedSurface') && x.f.texCoord === n) body.regeo(x); },
});

/* NurbsTrimmedSurface (NURBS level 4): a NurbsPatchSurface (the same fields and the same grid) cut by trimming contours (Contour2D: closed runs of u-v points in the surface's parametric domain).
   X_ITE 16.6.0: the unit square and every contour (scaled by the knot range) are cut with the ODD winding rule, so a point of the surface is kept when it lies inside an ODD number of contours
   (one contour keeps what is inside it; a contour inside another is a hole whichever way it runs), and the new corners take position, normal and texture coordinate from the grid triangle they
   fall in. No contour with points: the whole surface. The bridge does the same cut, exactly, per grid triangle (BR.nurbs.trim). addTrimmingContour adds the nodes that are not in the list yet,
   removeTrimmingContour takes nodes out; the list is announced as trimmingContour.
   Known difference: the trimming grid is the same as the patch's, so the cut edge of a contour is straight between grid corners only where the triangle edge is; the contour itself is the
   tessellation of its curves (BR.nurbs.control2D, the same rule as X_ITE). */
BR.node('NurbsTrimmedSurface', {
  component: 'NURBS', level: 4,
  container: 'geometry',
  defs: {
    addTrimmingContour: ['MFNode', IN, []],
    controlPoint: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    removeTrimmingContour: ['MFNode', IN, []],
    solid: ['SFBool', INIT, true],
    texCoord: ['SFNode', IO, null],
    trimmingContour: ['MFNode', IO, []],
    uClosed: ['SFBool', INIT, false],
    uDimension: ['SFInt32', INIT, 0],
    uKnot: ['MFDouble', INIT, []],
    uOrder: ['SFInt32', INIT, 3],
    uTessellation: ['SFInt32', IO, 0],
    vClosed: ['SFBool', INIT, false],
    vDimension: ['SFInt32', INIT, 0],
    vKnot: ['MFDouble', INIT, []],
    vOrder: ['SFInt32', INIT, 3],
    vTessellation: ['SFInt32', IO, 0],
    weight: ['MFDouble', IO, []],
  },
  refs: ['controlPoint'],
  geometry(g) {
    const N = BR.nurbs, s = BR.nurbsPatchOf(g), none = { pos: new Float32Array(0), nrm: new Float32Array(0), uv: null, idx: new Uint32Array(0), col: null };
    if (!s) return none;
    const [nu, nv] = BR.nurbsGrid(g), t = g.f.texCoord, tp = t && ['TextureCoordinate', 'TextureCoordinate3D', 'TextureCoordinate4D'].includes(t.type) ? t.f.point : null;
    const w = t && t.type === 'TextureCoordinate4D' ? 4 : t && t.type === 'TextureCoordinate3D' ? 3 : 2, tpts = tp ? N.points(tp, w).map((p) => p.slice(0, 2)) : [];
    const m = N.mesh(s, nu, nv, tpts.length >= s.uDim * s.vDim ? s.sibling(tpts) : t && t.type === 'NurbsTextureCoordinate' ? BR.nurbsTexSurface(t) : null);
    const contours = (g.f.trimmingContour || []).filter((c) => c && c.type === 'Contour2D').map((c) => N.contour(c)).filter((c) => c.length);
    return contours.length ? N.trim(m, nu, nv, contours, s.uDomain, s.vDomain) : m;
  },
  receive(n, field, v) {
    if (field === 'addTrimmingContour' || field === 'removeTrimmingContour' || field === 'trimmingContour') {
      const cur = n.f.trimmingContour || [], list = [...v];
      n.f.trimmingContour = field === 'addTrimmingContour' ? cur.concat(list.filter((x) => !cur.includes(x))) : field === 'removeTrimmingContour' ? cur.filter((x) => !list.includes(x)) : list;
      n.version = (n.version || 0) + 1; events.emit(n, 'trimmingContour', n.f.trimmingContour); const b = R.bridge.body; if (b) b.regeo(n);
      return true;
    }
    return false;
  },
  changed(body, n, field) { if (field === 'uTessellation' || field === 'vTessellation' || field === 'weight' || field === 'controlPoint' || field === 'texCoord' || field === 'trimmingContour') body.regeo(n); },
});

/* OpacityMapVolumeStyle (VolumeRendering level 1): OpacityMapVolumeStyle specifies that volumetric data is rendered using opacity mapped to a transfer function texture.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('OpacityMapVolumeStyle', {
  component: 'VolumeRendering', level: 1,
  container: 'renderStyle',
  defs: {
    enabled: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    transferFunction: ['SFNode', IO, null],
  },
  changed(body, n) { BR.volr.touch(body, n); },
});

/* The transfer function is looked up at (r, g) (2D) or (r, g, b) (3D) of the colour the default OpacityMap already made, which is (r, r, r, r) of the voxel: the diagonal of the table, as X_ITE does (not
   intensity against gradient as the specification says). With no transfer function the style maps the colour through the default ramp a second time. */
(BR.volr ||= { styles: {} }).styles.OpacityMapVolumeStyle = (n, C) => {
  if (n.f.enabled === false) return null;
  const tf = n.f.transferFunction, id = C.id; let b = 'return defMap(c);';
  if (tf && (tf.type === 'PixelTexture' || BR.volr.is3D(tf))) { const d3 = BR.volr.is3D(tf), s = C.tex('tf_' + id, tf, d3 ? 3 : 2); b = `return textureSampleLevel(${s}, ${s}Sampler, c.${d3 ? 'rgb' : 'rg'}, 0.0);`; }
  return { name: 'st_' + id, fn: `fn st_${id}(c: vec4f, tc: vec3f, vp: vec3f) -> vec4f { ${b} }` };
};

/* OrientationChaser (Followers level 1): OrientationChaser generates a series of 4-tuple axis-angle SFRotation values that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('OrientationChaser', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    duration: ['SFTime', INIT, 1],
    initialDestination: ['SFRotation', INIT, [0, 1, 0, 0]],
    initialValue: ['SFRotation', INIT, [0, 1, 0, 0]],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    set_destination: ['SFRotation', IN, [0, 0, 0, 0]],
    set_value: ['SFRotation', IN, [0, 0, 0, 0]],
    value_changed: ['SFRotation', OUT, [0, 0, 0, 0]],
  },
  ...BR.chaserSpec(BR.TR),     // Followers: as ScalarChaser, over rotations (quaternion slerp)
});

/* OrientationDamper (Followers level 1): OrientationDamper generates a series of 4-tuple axis-angle SFRotation values that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('OrientationDamper', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    initialDestination: ['SFRotation', INIT, [0, 1, 0, 0]],
    initialValue: ['SFRotation', INIT, [0, 1, 0, 0]],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    order: ['SFInt32', INIT, 3],
    set_destination: ['SFRotation', IN, [0, 0, 0, 0]],
    set_value: ['SFRotation', IN, [0, 0, 0, 0]],
    tau: ['SFTime', IO, 0.3],
    tolerance: ['SFFloat', IO, -1],
    value_changed: ['SFRotation', OUT, [0, 0, 0, 0]],
  },
  ...BR.damperSpec(BR.TR),     // Followers: as ScalarDamper, over rotations; `tolerance` is an angle in radians
});

/* OrthoViewpoint (Navigation level 3): OrthoViewpoint provides an orthographic perspective-free view of a scene from a specific location and direction.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('OrthoViewpoint', {
  component: 'Navigation', level: 3,
  container: 'children',
  defs: {
    bindTime: ['SFTime', OUT, 0],
    centerOfRotation: ['SFVec3f', IO, [0, 0, 0]],
    description: ['SFString', IO, ""],
    farDistance: ['SFFloat', IO, -1],
    fieldOfView: ['MFFloat', IO, []],
    isBound: ['SFBool', OUT, false],
    jump: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    navigationInfo: ['SFNode', IO, null],
    nearDistance: ['SFFloat', IO, -1],
    orientation: ['SFRotation', IO, [0, 0, 1, 0]],
    position: ['SFVec3f', IO, [0, 0, 10]],
    retainUserOffsets: ['SFBool', IO, false],
    set_bind: ['SFBool', IN, false],
    viewAll: ['SFBool', IO, false],
  },
  /* A camera node, bound the same way as Viewpoint (set_bind goes to the body's bindViewpoint). The body side (body-br.js, "OrthoViewpoint") turns the Babylon camera orthographic:
     fieldOfView is [minX, minY, maxX, maxY], the view shows at least that area; when the window is wider than that area the height is kept and the width grows around the centre of
     [minX, maxX], otherwise the width is kept and the height grows around the centre of [minY, maxY] (X_ITE's rule). The first viewpoint of a world, when it is an OrthoViewpoint, is bound at load.
     A bind that involves an OrthoViewpoint is a cut (no fly-through between a perspective and an orthographic view). */
  receive(n, field, v) { if (field !== 'set_bind') return false; if (R.hooks && R.hooks.bind) R.hooks.bind(n, !!v); return true; },
  build(body, n, parent) {
    const r = { node: n, parent, tn: parent }; body.rec.set(n.id, r);
    (body.viewpoints ||= []).includes(n) || body.viewpoints.push(n); (body.vpParent ||= new Map()).set(n, parent);
    return r;
  },
  changed(body, n, field) {
    if (n !== body.bound || !['position', 'orientation', 'centerOfRotation', 'fieldOfView', 'nearDistance', 'farDistance'].includes(field)) return;
    body.pose = body.vpPose(n); body.tr = null; body.applyCamera();
  },
});

/* OscillatorSource (Sound level 2): OscillatorSource node represents an audio source generating a periodic waveform, providing a constant tone.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('OscillatorSource', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    description: ['SFString', IO, ""],
    detune: ['SFFloat', IO, 0],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    frequency: ['SFFloat', IO, 440],
    gain: ['SFFloat', IO, 1],
    streamIdentifier: ['MFString', IO, []],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    pauseTime: ['SFTime', IO, 0],
    periodicWave: ['SFNode', IO, null],
    resumeTime: ['SFTime', IO, 0],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
  },
  /* A tone generator: starts an oscillator when the clock starts it (and a new one after a pause), frequency in Hz (0 or more), detune in cents, the wave from periodicWave (the default wave is
     a square one). Stopping fades the tone out over 30 ms. gain is the source's output level. */
  init: BR.snd.init,
  receive: BR.snd.receive,
  tick(n, now) {
    const what = BR.td.tick(n, now), au = n._au; if (!au) return;
    if (what === 'start' || what === 'resume') BR.osc.start(n);
    else if (what === 'pause' || what === 'stop') BR.osc.stop(n);
  },
});

BR.osc = {
  wave: (n) => (n.f.periodicWave && n.f.periodicWave.type === 'PeriodicWave' ? n.f.periodicWave : null),
  TYPES: { SINE: 'sine', SQUARE: 'square', SAWTOOTH: 'sawtooth', TRIANGLE: 'triangle', CUSTOM: 'custom' },
  type(n) {                                       // the oscillator's wave type, or the custom wave
    const o = n._au && n._au.osc; if (!o) return;
    const w = BR.osc.wave(n), t = w ? BR.osc.TYPES[w.f.type] || 'square' : 'square';
    if (t === 'custom') { const pw = w.createPeriodicWave && w.createPeriodicWave(); if (pw) o.setPeriodicWave(pw); } else o.type = t;
  },
  refresh(n) { for (const x of n._w ? n._w.nodes : []) if (x.type === 'OscillatorSource' && BR.osc.wave(x) === n) BR.osc.type(x); },
  start(n) {
    const au = n._au, f = n.f; BR.osc.stop(n, true);
    const o = au.osc = au.c.createOscillator();
    au.out.gain.cancelScheduledValues(0); au.out.gain.value = f.gain;
    o.detune.value = f.detune; o.frequency.value = Math.max(f.frequency, 0); BR.osc.type(n); o.connect(au.out); o.start();
  },
  stop(n, hard) {                                 // 30 ms exponential fade out, then stop (immediately when a new tone replaces it)
    const au = n._au; if (!au || !au.osc) return; const o = au.osc, t = au.c.currentTime;
    if (hard) { try { o.stop(); o.disconnect(); } catch (e) { /* not started */ } return; }
    au.out.gain.setValueAtTime(au.out.gain.value, t); au.out.gain.exponentialRampToValueAtTime(1e-3, t + 0.03); try { o.stop(t + 0.03); } catch (e) { /* not started */ }
  },
};
BR.snd.types.OscillatorSource = {
  source: true,
  apply(n, field) {
    const au = n._au, f = n.f, o = au.osc; if (!au) return;
    if (f.isActive || !o) au.out.gain.value = f.gain;                 // a running tone follows gain at once (not while the 30 ms stop fade is playing out)
    if (o) { o.detune.value = f.detune; o.frequency.value = Math.max(f.frequency, 0); BR.osc.type(n); }
  },
};

/* PackagedShader (Shaders level 1): PackagedShader can contain field declarations, but no CDATA section of plain-text source code.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('PackagedShader', {
  component: 'Shaders', level: 1,
  container: 'shaders',
  defs: {
    activate: ['SFBool', IN, false],
    autoRefresh: ['SFTime', IO, 0],
    autoRefreshTimeLimit: ['SFTime', IO, 3600],
    description: ['SFString', IO, ""],
    field: ['MFNode', IO, []],
    IS: ['SFNode', IO, null],
    isSelected: ['SFBool', OUT, false],
    isValid: ['SFBool', OUT, false],
    language: ['SFString', INIT, ""],
    load: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    url: ['MFString', IO, []],
  },
  /* X_ITE 16.6.0 marks this node "not supported": it keeps its fields, never compiles anything, so isValid and isSelected stay FALSE and activate does nothing. The bridge does the same: a
     packaged shader needs a shader language the WebGPU body cannot run (it runs WGSL ports of the known GLSL parts). Author-defined fields (<field>) are not read for this node (the stock reader
     reads them for ComposedShader only) - gap. */
  build() { return null; },
});

/* ParticleSystem drawn (ParticleSystems component): the reader has long known the node and its PointEmitter, ConeEmitter, ForcePhysicsModel and WindPhysicsModel, but the stock body skipped it
   ("skipped <ParticleSystem>"). This module draws it with a Babylon 9 CPU ParticleSystem whose emitter shape is the X3D emitter and whose physics are the X3D physics models:
     emitters   PointEmitter, ConeEmitter, VolumeEmitter (coord, coordIndex: random point inside the box of the coordinates, or on the faces when internal is FALSE), PolylineEmitter (random point
                on the line), SurfaceEmitter (random point on the faces of `surface`, area weighted, emitted along the face normal), ExplosionEmitter (all particles at once from one point, any direction)
     physics    ForcePhysicsModel (force / mass), WindPhysicsModel (the particle's velocity is pulled toward the wind, with gusts and turbulence), BoundedPhysicsModel (a particle that leaves the box or
                ball of `geometry` bounces back; the bound is the geometry's box, or its radius for a Sphere)
     look       geometryType POINT (round dots a few pixels wide), LINE (stretched along the velocity), TRIANGLE, QUAD, SPRITE (camera facing quads); the Appearance's texture or the Material colour
                (emissive, else diffuse), transparency, colorKey / color ramp over the particle's life (ColorRGBA keeps its alpha), particleSize.
   One system = one Babylon ParticleSystem with isLocal = true on a hidden emitter mesh under the node's parent, so the particles follow a moving Transform. */
const PS = (BR.ps = {
  rnd: Math.random,
  unit(v) { const l = Math.hypot(v[0], v[1], v[2]); return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : null; },
  sphereDir() { const z = 2 * PS.rnd() - 1, t = PS.rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z); return [r * Math.cos(t), z, r * Math.sin(t)]; },
  /* triangles (flat xyz x 3) of a geometry node: Box, Sphere (UV tessellation), the bridge geometry sets, IndexedFaceSet / IndexedTriangleSet, ElevationGrid is not read */
  tris(body, g) {
    if (!g) return [];
    const out = [], P = (a) => a.length ? a : [];
    if (g.type === 'Box') { const [x, y, z] = g.f.size.map((v) => v / 2); const v = [[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]]; for (const q of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]]) out.push([v[q[0]], v[q[1]], v[q[2]]], [v[q[0]], v[q[2]], v[q[3]]]); return out; }
    if (g.type === 'Sphere') { const r = g.f.radius, N = 16, M = 12, p = (i, j) => { const t = (i / N) * Math.PI * 2, f = (j / M) * Math.PI; return [r * Math.sin(f) * Math.cos(t), r * Math.cos(f), r * Math.sin(f) * Math.sin(t)]; }; for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = p(i, j), b = p(i + 1, j), c = p(i + 1, j + 1), d = p(i, j + 1); out.push([a, c, d], [a, b, c]); } return out; }
    let d = null; try { d = body.geometryData(g); } catch (e) { /* no vertex data */ }
    if (d && d.pos && d.idx) { for (let i = 0; i + 2 < d.idx.length; i += 3) { const v = [0, 1, 2].map((k) => [d.pos[d.idx[i + k] * 3], d.pos[d.idx[i + k] * 3 + 1], d.pos[d.idx[i + k] * 3 + 2]]); out.push(v); } return out; }
    return out;
  },
  area(t) { const u = [t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]], v = [t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]]; const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; return { a: 0.5 * Math.hypot(...c), n: PS.unit(c) || [0, 1, 0] }; },
  faces(em) {   // triangles of a VolumeEmitter / PolylineEmitter's own coordinates
    const P = em.f.coord && em.f.coord.f.point, ci = em.f.coordIndex || [], out = []; if (!P) return out; let face = [];
    const flush = () => { for (let i = 1; i + 1 < face.length; i++) out.push([face[0], face[i], face[i + 1]].map((k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]])); face = []; };
    for (const k of ci) { if (k < 0) flush(); else face.push(k); } if (face.length) flush(); return out;
  },
  segs(em) { const P = em.f.coord && em.f.coord.f.point, ci = em.f.coordIndex || [], out = []; if (!P) return out; let line = []; const fl = () => { for (let i = 0; i + 1 < line.length; i++) out.push([line[i], line[i + 1]].map((k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]])); line = []; }; for (const k of ci) { if (k < 0) fl(); else line.push(k); } fl(); return out; },
  box(P) { const lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30]; for (let i = 0; i + 2 < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); } return P.length ? { lo, hi } : null; },
  /* the speed of one particle: speed * (1 +- variation), the sign random */
  speedOf(em) { const s = em.f.speed || 0, v = Math.min(1, Math.max(0, em.f.variation || 0)); return s * (1 + v * (2 * PS.rnd() - 1)); },
  /* emitter shape as a Babylon IParticleEmitterType: start position and start direction (times speed) of one particle in the emitter's local space */
  shape(body, ps) {
    const em = ps.f.emitter, f = em.f; let cache = null;
    const dir0 = PS.unit(f.direction || [0, 0, 0]);
    const along = (d, sp) => (d ? [d[0] * sp, d[1] * sp, d[2] * sp] : ((e) => [e[0] * sp, e[1] * sp, e[2] * sp])(PS.sphereDir()));
    let pos = () => (f.position ? f.position.slice() : [0, 0, 0]), dir = () => along(dir0, PS.speedOf(em));
    if (em.type === 'ConeEmitter') {
      dir = () => {   // a direction inside the cone of half angle `angle` around the emitter's direction, uniform over the cap
        const ang = Math.max(0, f.angle ?? 0.7854), d = dir0 || [0, 1, 0], ct = 1 - PS.rnd() * (1 - Math.cos(ang)), st = Math.sqrt(1 - ct * ct), ph = PS.rnd() * Math.PI * 2;
        const a = Math.abs(d[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0], u = PS.unit([d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]]), w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], sp = PS.speedOf(em);
        return [0, 1, 2].map((k) => (d[k] * ct + st * (Math.cos(ph) * u[k] + Math.sin(ph) * w[k])) * sp);
      };
    } else if (em.type === 'ExplosionEmitter') dir = () => along(null, PS.speedOf(em));
    else if (em.type === 'VolumeEmitter') {
      const P = em.f.coord && em.f.coord.f.point, bx = P && PS.box(P), faces = PS.faces(em), cum = []; let A = 0; for (const t of faces) { A += PS.area(t).a; cum.push(A); }
      const inside = (p) => { if (!faces.length) return true; let hits = 0; const d = [0.5773, 0.5773, 0.5773]; for (const t of faces) { const e1 = [t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]], e2 = [t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]], h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], a = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2]; if (Math.abs(a) < 1e-9) continue; const s = [p[0] - t[0][0], p[1] - t[0][1], p[2] - t[0][2]], u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / a; if (u < 0 || u > 1) continue; const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / a; if (v < 0 || u + v > 1) continue; if ((e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / a > 1e-7) hits++; } return hits % 2 === 1; };
      pos = () => {
        if (!bx) return f.position.slice();
        if (f.internal === false && faces.length) { const r = PS.rnd() * A; let i = cum.findIndex((c) => c >= r); if (i < 0) i = faces.length - 1; return PS.onTri(faces[i]).p; }
        for (let k = 0; k < 40; k++) { const p = [0, 1, 2].map((a) => bx.lo[a] + PS.rnd() * (bx.hi[a] - bx.lo[a])); if (inside(p)) return p; }
        return [0, 1, 2].map((a) => (bx.lo[a] + bx.hi[a]) / 2);
      };
    } else if (em.type === 'PolylineEmitter') {
      const sg = PS.segs(em), len = sg.map((s) => Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1], s[1][2] - s[0][2])), tot = len.reduce((a, b) => a + b, 0);
      pos = () => { if (!sg.length) return f.position.slice(); let r = PS.rnd() * tot, i = 0; while (i < sg.length - 1 && r > len[i]) { r -= len[i]; i++; } const t = len[i] ? r / len[i] : 0, s = sg[i]; return [0, 1, 2].map((k) => s[0][k] + (s[1][k] - s[0][k]) * t); };
    } else if (em.type === 'SurfaceEmitter') {
      const tris = (cache = PS.tris(body, f.surface)), cum = []; let A = 0; for (const t of tris) { A += PS.area(t).a; cum.push(A); }
      // Babylon asks for the start direction and the start position of a particle in either order; both must come from the same point of the surface, so the pair is made on the first call and used up on the second
      let cur = null; const fresh = () => { if (!tris.length) return { p: [0, 0, 0], n: [0, 1, 0] }; const r = PS.rnd() * A; let k = cum.findIndex((c) => c >= r); if (k < 0) k = tris.length - 1; return PS.onTri(tris[k]); };
      pos = () => { if (!cur || cur.pd) cur = Object.assign(fresh(), { pd: false, dd: false }); cur.pd = true; const o = cur.p; if (cur.dd) cur = null; return o; };
      dir = () => { if (!cur || cur.dd) cur = Object.assign(fresh(), { pd: false, dd: false }); cur.dd = true; const sp = PS.speedOf(em), n = cur.n; if (cur.pd) cur = null; return [n[0] * sp, n[1] * sp, n[2] * sp]; };
    }
    const set = (v, a) => v.copyFromFloats(a[0], a[1], a[2]);
    return {
      startPositionFunction(wm, p) { set(p, pos()); },
      startDirectionFunction(wm, d) { set(d, dir()); },
      clone() { return this; }, applyToShader() {}, buildUniformLayout() {}, getEffectDefines() { return ''; }, getClassName() { return 'X3DEmitter'; }, serialize() { return {}; }, parse() {},
    };
  },
  drop(body, r) { if (r.dotObs) body.scene.onBeforeRenderObservable.remove(r.dotObs); if (r.ps) r.ps.dispose(); if (r.anchor) r.anchor.dispose(); if (r.tn) r.tn.dispose(); },
  onTri(t) { let a = PS.rnd(), b = PS.rnd(); if (a + b > 1) { a = 1 - a; b = 1 - b; } const p = [0, 1, 2].map((k) => t[0][k] + (t[1][k] - t[0][k]) * a + (t[2][k] - t[0][k]) * b); return { p, n: PS.area(t).n }; },
  /* sprite textures: the Appearance's picture, or a drawn mask for the geometry type */
  mask(body, type) {
    const key = 'psmask:' + type; if (body.texCache.has(key)) return body.texCache.get(key);
    const S = 64, dt = new BABYLON.DynamicTexture(key, { width: S, height: S }, body.scene, true), c = dt.getContext(); c.clearRect(0, 0, S, S); c.fillStyle = '#fff';
    if (type === 'TRIANGLE') { c.beginPath(); c.moveTo(S / 2, 3); c.lineTo(S - 3, S - 3); c.lineTo(3, S - 3); c.closePath(); c.fill(); }
    else if (type === 'QUAD' || type === 'LINE') c.fillRect(0, 0, S, S);
    else { const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(type === 'POINT' ? 0.85 : 0.55, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, S, S); }
    dt.hasAlpha = true; dt.update(); body.texCache.set(key, dt); return dt;
  },
  /* the physics of the system: runs after Babylon's own step, on the particle's direction (the velocity) and position */
  physics(body, ps, bps) {
    const models = ps.f.physics || [], em = ps.f.emitter, mass = Math.max((em && em.f.mass) || 0, 0) || 1;
    const bounds = models.filter((m) => m.type === 'BoundedPhysicsModel').map((m) => ({ m, g: m.f.geometry, box: null }));
    for (const b of bounds) { if (!b.g) continue; if (b.g.type === 'Sphere') b.r = b.g.f.radius; else if (b.g.type === 'Box') { const s = b.g.f.size; b.box = { lo: s.map((v) => -v / 2), hi: s.map((v) => v / 2) }; } else { const t = PS.tris(body, b.g); const flat = []; for (const tr of t) for (const v of tr) flat.push(...v); b.box = PS.box(flat); } }
    let t0 = 0;
    return (parts, dt) => {
      t0 += dt;
      let wind = null; const wm = models.find((m) => m.type === 'WindPhysicsModel' && m.f.enabled !== false);
      if (wm) { const d = PS.unit(wm.f.direction) || [1, 0, 0], g = 1 + (wm.f.gustiness || 0) * Math.sin(t0 * 1.7) * Math.sin(t0 * 0.43 + 1), sp = Math.max(0, wm.f.speed) * g; wind = d.map((v) => v * sp); }
      for (const p of parts) {
        if (wind) { const k = Math.min(1, 0.8 * dt / mass); p.direction.x += (wind[0] - p.direction.x) * k; p.direction.y += (wind[1] - p.direction.y) * k; p.direction.z += (wind[2] - p.direction.z) * k;
          const tb = wm.f.turbulence || 0; if (tb > 0) { p.direction.x += (PS.rnd() - 0.5) * tb * dt * 4; p.direction.y += (PS.rnd() - 0.5) * tb * dt * 4; p.direction.z += (PS.rnd() - 0.5) * tb * dt * 4; } }
        for (const b of bounds) {
          if (b.m.f.enabled === false) continue;
          if (b.r !== undefined) { const L = p.position.length(); if (L > b.r && L > 0) { const n = p.position.scale(1 / L), vn = p.direction.x * n.x + p.direction.y * n.y + p.direction.z * n.z; if (vn > 0) { p.direction.x -= 2 * vn * n.x; p.direction.y -= 2 * vn * n.y; p.direction.z -= 2 * vn * n.z; } p.position.copyFrom(n.scale(b.r)); } }
          else if (b.box) for (const [k, a] of [[0, 'x'], [1, 'y'], [2, 'z']]) { if (p.position[a] < b.box.lo[k]) { p.position[a] = b.box.lo[k]; p.direction[a] = Math.abs(p.direction[a]); } else if (p.position[a] > b.box.hi[k]) { p.position[a] = b.box.hi[k]; p.direction[a] = -Math.abs(p.direction[a]); } }
        }
      }
    };
  },
});

BR.node('ParticleSystem', {
  component: 'ParticleSystems', level: 1,
  extend: { ParticleSystem: { texCoordKey: ['MFFloat', INIT, []], texCoord: ['SFNode', INIT, null], bboxCenter: ['SFVec3f', INIT, [0, 0, 0]], bboxSize: ['SFVec3f', INIT, [-1, -1, -1]] } },
  build(body, n, parent, chain) {
    const f = n.f, r = { node: n, chain: [n, ...chain], kids: [] }; body.rec.set(n.id, r);
    const tn = new BABYLON.TransformNode('ps-' + (n.def || n.id), body.scene); tn.parent = parent; r.tn = tn;
    if (f.visible === false) tn.setEnabled(false);
    if (!f.emitter) return r;
    const cap = Math.max(1, Math.min(20000, f.maxParticles | 0)), em = f.emitter, burst = em.type === 'ExplosionEmitter';
    const ps = new BABYLON.ParticleSystem('psys-' + (n.def || n.id), cap, body.scene), anchor = new BABYLON.Mesh('pse-' + n.id, body.scene);
    anchor.parent = tn; anchor.isVisible = false; anchor.isPickable = false; ps.emitter = anchor; ps.isLocal = true; ps.disposeOnStop = false;
    r.ps = ps; r.anchor = anchor; r.burst = burst;
    ps.minEmitPower = ps.maxEmitPower = 1; ps.updateSpeed = 1 / 60;
    const L = Math.max(0.05, f.particleLifetime), v = Math.min(1, Math.max(0, f.lifetimeVariation));
    ps.minLifeTime = L * (1 - v); ps.maxLifeTime = L * (1 + v); r.life = L;
    ps.particleEmitterType = PS.shape(body, n);
    // look
    const ap = f.appearance, mat = ap && ap.f.material, tex = ap && ap.f.texture, type = String(f.geometryType || 'QUAD').toUpperCase(), sz = f.particleSize || [0.02, 0.02];
    const t = tex && body.tex(tex); ps.particleTexture = t || PS.mask(body, type === 'GEOMETRY' ? 'SPRITE' : type);
    ps.minSize = ps.maxSize = 1;
    if (type === 'POINT') {          // a dot a few pixels wide whatever the distance: the size is re-set from the camera distance before each frame (applies to the particles emitted from then on)
      const px = R.bridge.pointSize || 3, wp = new BABYLON.Vector3();
      r.dotObs = body.scene.onBeforeRenderObservable.add(() => { const c = body.cam; anchor.getAbsolutePosition && wp.copyFrom(anchor.getAbsolutePosition()); const d = Math.max(0.1, BABYLON.Vector3.Distance(c.position, wp)), s = (2 * d * Math.tan(c.fov / 2) / (body.canvas.clientHeight || 240)) * px; ps.minScaleX = ps.maxScaleX = ps.minScaleY = ps.maxScaleY = s; });
      ps.minScaleX = ps.maxScaleX = ps.minScaleY = ps.maxScaleY = 0.05;
    }
    else { ps.minScaleX = ps.maxScaleX = sz[0]; ps.minScaleY = ps.maxScaleY = sz[1]; }
    if (type === 'LINE') ps.billboardMode = BABYLON.ParticleSystem.BILLBOARDMODE_STRETCHED;
    ps.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
    const lit = type !== 'POINT' && type !== 'LINE' && (() => { const ni = body.world && body.world.nodes.find((x) => x.type === 'NavigationInfo'); return !ni || ni.f.headlight !== false; })(),      // a quad, triangle or sprite particle is a surface: emissive + diffuse * headlight (it faces the camera, N . V = 1), as X_ITE 16.6.0 draws it; points and lines are emissive only
      tint = mat ? (() => { const e = mat.f.emissiveColor || [0, 0, 0], d = mat.f.diffuseColor || [0.8, 0.8, 0.8]; return (e[0] || e[1] || e[2]) || lit ? [0, 1, 2].map((i) => Math.min(1, e[i] + (lit ? d[i] : 0))) : d; })() : [1, 1, 1], tr = mat ? 1 - (mat.f.transparency || 0) : 1;
    const ramp = f.color, keys = f.colorKey || [], cs = ramp && ramp.f.color, w = ramp && ramp.type === 'ColorRGBA' ? 4 : 3;
    ps.color1 = ps.color2 = new BABYLON.Color4(tint[0], tint[1], tint[2], tr); ps.colorDead = new BABYLON.Color4(tint[0], tint[1], tint[2], tr);   // no fade at the end of life unless a colorRamp says so (X_ITE 16.6.0 draws none)
    if (cs && cs.length >= w) {
      const nC = cs.length / w;
      for (let i = 0; i < nC; i++) { const k = keys.length === nC ? keys[i] : i / Math.max(1, nC - 1); ps.addColorGradient(Math.min(1, Math.max(0, k)), new BABYLON.Color4(cs[i * w] * tint[0], cs[i * w + 1] * tint[1], cs[i * w + 2] * tint[2], (w === 4 ? cs[i * w + 3] : 1) * tr)); }
    }
    ps.renderingGroupId = 0;
    const base = ps.updateFunction, phys = PS.physics(body, n, ps);
    ps.updateFunction = function (parts) { base.call(this, parts); phys(parts, this._scaledUpdateSpeed || 1 / 60); };
    const force = new BABYLON.Vector3(0, 0, 0), mass = Math.max(em.f.mass || 0, 0) || 1;
    for (const m of f.physics || []) if (m.type === 'ForcePhysicsModel' && m.f.enabled !== false) force.addInPlace(new BABYLON.Vector3(m.f.force[0], m.f.force[1], m.f.force[2]).scale(1 / mass));
    ps.gravity = force;
    r.start = () => {
      if (n.f.enabled === false || em.f.on === false) { ps.emitRate = 0; ps.manualEmitCount = 0; return; }
      if (burst) { ps.emitRate = 0; ps.manualEmitCount = cap; } else { ps.manualEmitCount = -1; ps.emitRate = n.f.createParticles ? cap / L : 0; }
    };
    r.start(); ps.start();
    BR.emit(n, 'isActive', !!(n.f.enabled && n.f.createParticles));
    return r;
  },
  changed(body, n, field) {
    const r = body.rec.get(n.id); if (!r) return;
    if (field === 'visible') r.tn.setEnabled(n.f.visible !== false);
    else if (['enabled', 'createParticles'].includes(field) && r.ps) { r.start(); BR.emit(n, 'isActive', !!(n.f.enabled && n.f.createParticles)); }
    else if (['maxParticles', 'particleLifetime', 'lifetimeVariation', 'particleSize', 'geometryType', 'emitter', 'physics', 'colorKey', 'color', 'appearance'].includes(field)) {   // the look or the physics changed: build the system again in place
      const parent = r.tn.parent, chain = r.chain.slice(1); BR.ps.drop(body, r);
      const nr = BR.specs.get('ParticleSystem').build(body, n, parent, chain);
      for (const pr of body.rec.values()) if (pr.kids) { const i = pr.kids.indexOf(r); if (i >= 0) pr.kids[i] = nr; }
    }
  },
});

/* PeriodicWave (Sound level 2): PeriodicWave defines a periodic waveform that can be used to shape the output of an Oscillator.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('PeriodicWave', {
  component: 'Sound', level: 2,
  container: 'periodicWave',
  defs: {
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    optionsImag: ['MFFloat', IO, []],
    optionsReal: ['MFFloat', IO, []],
    type: ['SFString', IO, "SQUARE"],
  },
  /* A waveform for an OscillatorSource: type SINE, SQUARE (the default), SAWTOOTH, TRIANGLE or CUSTOM; CUSTOM is built from optionsReal and optionsImag (the cosine and sine terms, at least
     two each). createPeriodicWave() is what the oscillator calls (kept on the node, as in X_ITE 16.6.0); its arrays are real and imag. */
  init(n, w) {
    n._w = w;                                     // the wave finds the oscillators of its world to tell them about a change
    n.real = new Float32Array(2); n.imag = new Float32Array(2);
    n.createPeriodicWave = () => {
      const c = BR.audio.ctx(), re = n.f.optionsReal || [], im = n.f.optionsImag || [], len = Math.max(re.length, im.length, 2);
      if (n.real.length !== len) { n.real = new Float32Array(len); n.imag = new Float32Array(len); }
      n.real.set(re); n.imag.set(im);
      return c ? c.createPeriodicWave(n.real, n.imag) : null;
    };
  },
  receive(n, field) { if (field === 'type' || field === 'optionsReal' || field === 'optionsImag') Promise.resolve().then(() => BR.osc.refresh(n)); return false; },
});


/* PickableGroup (Picking level 1): PickableGroup is a Grouping node that can contain most nodes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('PickableGroup', {
  component: 'Picking', level: 1,
  container: 'children',
  defs: {
    addChildren: ['MFNode', IN, []],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    metadata: ['SFNode', IO, null],
    objectType: ['MFString', IO, ['ALL']],
    pickable: ['SFBool', IO, true],
    removeChildren: ['MFNode', IN, []],
    visible: ['SFBool', IO, true],
  },
  // X3DGroupingNode that marks what pick sensors may see: pickable false hides the subtree from them, objectType (default ALL, NONE hides) filters by the sensor's objectType and matchCriterion
  // (BR.pick, kit.js). Drawn as a Group; `visible` hides the subtree from drawing and from picking. addChildren / removeChildren as on Group.
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  build(body, n, parent, chain) { return body.buildGroup(n, parent, chain); },
  changed(body, n, field) { const r = body.rec.get(n.id); if (!r) return; if (field === 'children') body.rebuildGroup(n); else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false); },
});

/* PixelTexture3D (Texturing3D level 1): PixelTexture3D defines a 3D image-based texture map as an explicit array of pixel values (image field).
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('PixelTexture3D', {
  component: 'Texturing3D', level: 1,
  container: 'texture',
  defs: {
    description: ['SFString', IO, ""],
    image: ['MFInt32', IO, []],                       // components width height depth, then width*height*depth pixels (the first slice first)
    metadata: ['SFNode', IO, null],
    repeatR: ['SFBool', INIT, false],
    repeatS: ['SFBool', INIT, false],
    repeatT: ['SFBool', INIT, false],
    textureProperties: ['SFNode', INIT, null],
  },
  /* The volume is a Babylon RawTexture3D (BR.vol, body-br.js): sampled by the (s, t, r) of the geometry's 3D or 4D texture coordinates, or r = 0 for the 2D coordinates of a Box and the like (the first
     slice, as X_ITE 16.6.0 does). Nearest filtering unless a TextureProperties asks for more (19775-1 18.4 default FASTEST). A change of `image` uploads the volume again. */
  build() { return null; },
  changed(body, n, field) { if (field === 'image' || field === 'repeatS' || field === 'repeatT' || field === 'repeatR') BR.vol.reload(body, n); },
});
/* pixel arrays -> a Babylon texture: components 1 grey, 2 grey+alpha, 3 RGB, 4 RGBA; one integer per pixel, the first byte is the first component; the first row is the bottom row */
BR.tex3 = {
  decode(node) {                                      // -> { w, h, c, data (RGBA bytes, row 0 = bottom) } or null
    const im = node.f.image || [], d3 = node.type === 'PixelTexture3D';
    const c = d3 ? im[0] : im[2], w = d3 ? im[1] : im[0], h = d3 ? im[2] : im[1], off = d3 ? 4 : 3;
    if (!(w > 0 && h > 0 && c >= 1 && c <= 4) || im.length < off + w * h) return null;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const p = im[off + i] >>> 0; let r, g, b, a = 255;
      if (c === 1) r = g = b = p & 255;
      else if (c === 2) { r = g = b = (p >>> 8) & 255; a = p & 255; }
      else if (c === 3) { r = (p >>> 16) & 255; g = (p >>> 8) & 255; b = p & 255; }
      else { r = (p >>> 24) & 255; g = (p >>> 16) & 255; b = (p >>> 8) & 255; a = p & 255; }
      data.set([r, g, b, a], i * 4);
    }
    return { w, h, c, data };
  },
  paint(tex, node) {                                  // draws the first slice into a DynamicTexture
    const px = BR.tex3.decode(node), ctx = tex.getContext(), cv = ctx.canvas;
    if (!px) { ctx.clearRect(0, 0, cv.width, cv.height); tex.update(); return; }
    cv.width = px.w; cv.height = px.h;
    const img = new ImageData(new Uint8ClampedArray(px.data.length), px.w, px.h);
    for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) img.data.set(px.data.subarray((y * px.w + x) * 4, (y * px.w + x) * 4 + 4), (y * px.w + x) * 4);
    ctx.putImageData(img, 0, 0); tex.hasAlpha = px.c === 2 || px.c === 4; tex.update(false);
  },
  make(body, node) {
    const px = BR.tex3.decode(node), w = px ? px.w : 1, h = px ? px.h : 1;
    const t = new BABYLON.DynamicTexture('px-' + node.id, { width: w, height: h }, body.scene, false, BABYLON.Texture.NEAREST_SAMPLINGMODE);
    t.wrapU = node.f.repeatS === false ? BABYLON.Texture.CLAMP_ADDRESSMODE : BABYLON.Texture.WRAP_ADDRESSMODE;
    t.wrapV = node.f.repeatT === false ? BABYLON.Texture.CLAMP_ADDRESSMODE : BABYLON.Texture.WRAP_ADDRESSMODE;
    BR.tex3.paint(t, node); return t;
  },
  refresh(body, node) {                               // a field changed: paint again, shapes keep their material
    const t = body.texCache.get(node.id); if (!t || !t.getContext) return;
    BR.tex3.paint(t, node);
  },
};

/* PlaneSensor (PointingDeviceSensor level 1): PlaneSensor converts pointing device motion into 2D translation parallel to the local Z=0 plane.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('PlaneSensor', {
  component: 'PointingDeviceSensor', level: 1,
  container: 'children',
  defs: {
    autoOffset: ['SFBool', IO, true],
    axisRotation: ['SFRotation', IO, [0, 0, 1, 0]],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    isActive: ['SFBool', OUT, false],
    isOver: ['SFBool', OUT, false],
    maxPosition: ['SFVec2f', IO, [-1, -1]],
    metadata: ['SFNode', IO, null],
    minPosition: ['SFVec2f', IO, [0, 0]],
    offset: ['SFVec3f', IO, [0, 0, 0]],
    trackPoint_changed: ['SFVec3f', OUT, [0, 0, 0]],
    translation_changed: ['SFVec3f', OUT, [0, 0, 0]],
  },
  // PointingDeviceSensor, the arithmetic of X_ITE 16.6.0 (checked numerically against it, trackPoint_changed too). The sensor's frame is the parent's frame at the press; axisRotation turns
  // the plane (its normal is the turned +z through the hit point). Equal min and max on one axis turns the sensor into a line sensor along the other axis: the point is the one of the
  // line nearest the pointer on the screen, not the plane intersection, so a line that runs towards the viewer still works. translation = offset + drag, taken apart in the turned
  // frame, clamped per axis where min <= max, and reported in the sensor's frame (the frame a ROUTE into the sibling Transform needs). X_ITE 16.6.0 computes that last turn and drops the
  // result, so for axisRotation other than the identity its translation_changed is still in the turned frame: the two engines differ by exactly that rotation (the test relates them).
  // The press itself raises trackPoint_changed and translation_changed (= offset), as the standard asks and X_ITE does. autoOffset keeps the last translation as the next offset.
  dragStart(n, c) {
    const f = n.f, q = BR.q.fromRot(f.axisRotation), qi = BR.q.inv(q), mn = f.minPosition, mx = f.maxPosition, rot = (v) => R.quat.rotate(q, v);
    const d = (n._d = { q, qi, line: null, plane: null, tr: f.offset.slice(), start: null, off: f.offset.slice(), c0: c, hitPoint: c.hit.slice() });
    if (mn[0] === mx[0] || mn[1] === mx[1]) {
      const dir = mn[0] === mx[0] ? rot([0, Math.abs(mx[1] - mn[1]), 0]) : rot([Math.abs(mx[0] - mn[0]), 0, 0]);
      d.line = { p: c.hit.slice(), u: R.v3.len(dir) > 1e-12 ? R.v3.norm(dir) : R.v3.norm(rot(mn[0] === mx[0] ? [0, 1, 0] : [1, 0, 0])) };
    } else d.plane = { p: c.hit.slice(), n: rot([0, 0, 1]) };
    BR.fire(n, 'isActive', true);
    const first = d.line ? BR.lineTrack(c, d.line) : BR.geo.rayPlane(c.o, c.d, d.plane.p, d.plane.n);
    if (!first) return;
    d.start = first; d.trackPoint = d.line ? BR.lineTrack(c, { p: [0, 0, 0], u: d.line.u }) || first : first;
    BR.fire(n, 'trackPoint_changed', d.trackPoint); BR.fire(n, 'translation_changed', f.offset.slice()); d.out = f.offset.slice();
  },
  dragMove(n, c) {
    const d = n._d, f = n.f; if (!d.start) return;
    const end = d.line ? BR.lineTrack(c, d.line) : BR.geo.rayPlane(c.o, c.d, d.plane.p, d.plane.n); if (!end) return;
    const tp = d.line ? BR.lineTrack(c, { p: [0, 0, 0], u: d.line.u }) || end : end;
    const tr = R.quat.rotate(d.qi, R.v3.sub(R.v3.add(end, d.off), d.start)), mn = f.minPosition, mx = f.maxPosition;
    if (!(mn[0] > mx[0])) tr[0] = clamp(tr[0], mn[0], mx[0]);
    if (!(mn[1] > mx[1])) tr[1] = clamp(tr[1], mn[1], mx[1]);
    const out = R.quat.rotate(d.q, tr);
    if (!d.trackPoint || tp.some((x, i) => Math.abs(x - d.trackPoint[i]) > 1e-9)) { d.trackPoint = tp; BR.fire(n, 'trackPoint_changed', tp); }
    if (!d.out || out.some((x, i) => Math.abs(x - d.out[i]) > 1e-9)) { d.out = out; BR.fire(n, 'translation_changed', out); }
  },
  dragEnd(n) { const d = n._d; if (n.f.autoOffset && d.out) { n.f.offset = d.out.slice(); events.emit(n, 'offset', n.f.offset); } BR.fire(n, 'isActive', false); },
});

/* PointLight, SpotLight (and DirectionalLight, see DirectionalLight.js) in the world (Lighting component). The reader knows them; the stock body skipped the first two ("skipped <PointLight>") and drew a DirectionalLight in world space only.
   Each is now a Babylon light under the TransformNode of its parent, so the Transform chain above moves and turns it:
     PointLight   location, color, intensity, radius (no light past it), attenuation (a0 a1 a2)
     SpotLight    the same plus direction, beamWidth (full intensity cone) and cutOffAngle (no light outside), both half angles as X3D gives them
   attenuation 1 0 0 (the default) is a light with no fall-off up to its radius. Otherwise the Babylon light range is set where 1 / (a0 + a1 d + a2 d^2) drops under 1/32, which is a close fit,
   not X_ITE's per pixel polynomial (logged as a difference). global = FALSE lights only the meshes below the parent group (BR.light.scope, run after each build). on = FALSE switches it off.
   ambientIntensity feeds the scene ambient colour (BR.light.ambient). */
BR.light = {
  make(body, n, parent) {
    const f = n.f, sc = body.scene, name = (n.def || n.type) + '-light', V = BABYLON.Vector3;
    const l = n.type === 'SpotLight'
      ? new BABYLON.SpotLight(name, new V(...f.location), new V(...f.direction), Math.min(Math.PI, 2 * f.cutOffAngle), 1, sc)
      : n.type === 'DirectionalLight' ? new BABYLON.DirectionalLight(name, new V(...f.direction), sc) : new BABYLON.PointLight(name, new V(...f.location), sc);
    l.parent = parent; l.node = n; l._body = body; n._light = l; (body._x3dLights ||= []).push(l);
    sc.materials.forEach((m) => { if (m.maxSimultaneousLights !== undefined) m.maxSimultaneousLights = 8; });
    BR.light.refresh(l, n); return l;
  },
  patchFalloff() {   // once: Babylon's StandardMaterial point light falloff, max(0, 1 - d / range), becomes the X3D polynomial; `range` carries a1 and a2 (see refresh)
    if (BR.light._pf) return; BR.light._pf = true;
    const from = 'max(0.,1.0-length(direction)/range)';
    const to = '(1.0/(1.0+0.001*(((range-1.0)-floor((range-1.0)/4096.0)*4096.0)*length(direction)+floor((range-1.0)/4096.0)*dot(direction,direction))))';
    const fix = (t) => (typeof t === 'string' ? t.split(from).join(to) : t);
    // Babylon registers a shader include again when it loads the shader that uses it, which would bring the stock text back: the entry keeps the patch through a setter
    let hit = 0;
    for (const st of [BABYLON.ShaderStore.IncludesShadersStoreWGSL, BABYLON.ShaderStore.IncludesShadersStore]) for (const k of Object.keys(st)) {
      if (typeof st[k] !== 'string' || !st[k].includes(from)) continue;
      let v = fix(st[k]); hit++; Object.defineProperty(st, k, { configurable: true, enumerable: true, get: () => v, set: (x) => { v = fix(x); } });
    }
    if (!hit) console.warn('Babylon point light falloff text not found: attenuation stays linear to range (update BR.light.patchFalloff)');
  },
  /* ambientIntensity: X3D adds light.color * light.ambientIntensity * material.ambientIntensity * diffuseColor for every light that is on (17.2.2.4). Babylon has one scene ambient colour times the
     material's ambientColor: the scene colour is the sum over the enabled bridge lights, the material's is ambientIntensity * diffuseColor (refreshPhong in body-br). The scene colour is global:
     the ambient of a light with global FALSE reaches every shape, not only its group (logged), and the light's attenuation and cone do not weigh it. */
  ambient(body) {
    const a = [0, 0, 0]; for (const l of body._x3dLights || []) { const f = l.node.f; if (l.isEnabled() && f.ambientIntensity > 0) for (let i = 0; i < 3; i++) a[i] += f.color[i] * f.ambientIntensity; }
    body.scene.ambientColor.set(Math.min(1, a[0]), Math.min(1, a[1]), Math.min(1, a[2]));
  },
  refresh(l, n) {
    const f = n.f, c = f.color, a = f.attenuation || [1, 0, 0], R_ = f.radius > 0 ? f.radius : 1e4;
    l.diffuse = new BABYLON.Color3(c[0], c[1], c[2]); l.specular = l.diffuse.clone(); l.intensity = f.intensity * ((l._body && l._body.opts && l._body.opts.lightScale) ?? 1); l.setEnabled(f.on !== false);
    if (l._body) BR.light.ambient(l._body);
    if (n.type === 'DirectionalLight') { l.direction.set(f.direction[0], f.direction[1], f.direction[2]); return; }
    l.position.set(f.location[0], f.location[1], f.location[2]);
    // attenuation (19775-1 17.2.2.4): 1 / (a0 + a1 d + a2 d^2). Babylon's stock falloff is linear to its range. The patched Standard falloff (BR.light.patchFalloff) reads the polynomial out of `range`:
    // 1 + a1q + 4096 a2q, a1/a0 and a2/a0 in thousandths (0 = flat). The hard edge of `radius` is the per-mesh cull below, not the range.
    { const a0 = Math.max(a[0], 1e-6), q = (v) => Math.min(4095, Math.max(0, Math.round(v / a0 * 1000))); l.range = 1 + q(a[1]) + 4096 * q(a[2]); l.intensity /= a0; BR.light.patchFalloff(); }
    if (n.type === 'SpotLight') {
      l.direction.set(f.direction[0], f.direction[1], f.direction[2]); l.angle = Math.min(Math.PI * 0.98, 2 * f.cutOffAngle); l.innerAngle = Math.min(l.angle, 2 * f.beamWidth); l.exponent = 0;
      BR.light.cone(l, f.beamWidth, Math.min(Math.PI * 0.49, f.cutOffAngle));
    }
  },
  /* SpotLight cone (19775-1 section 17.4.4): full intensity inside beamWidth, a linear ramp in the angle down to nothing at cutOffAngle. Babylon's own spot term is pow(cos, exponent) with a hard cut,
     which cannot hold a flat core and an edge that ends at zero, so the exponent is 0 and the shape is a projection texture (SpotLight.projectionTexture, a radial table over tan(angle)). */
  cone(l, beam, cut) {
    const key = beam.toFixed(4) + '/' + cut.toFixed(4); if (l._coneKey === key) return; l._coneKey = key;
    const N = 256, data = new Uint8Array(N * N * 4), tc = Math.tan(cut);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const r = Math.hypot((x + 0.5) / N * 2 - 1, (y + 0.5) / N * 2 - 1), th = Math.atan(r * tc);
      const v = r >= 1 ? 0 : th <= beam ? 255 : Math.round(255 * Math.max(0, (cut - th) / (cut - beam || 1e-6)));
      const k = (y * N + x) * 4; data[k] = data[k + 1] = data[k + 2] = v; data[k + 3] = 255;
    }
    const t = BABYLON.RawTexture.CreateRGBATexture(data, N, N, l.getScene(), false, false, BABYLON.Texture.BILINEAR_SAMPLINGMODE);
    t.wrapU = t.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE; if (l.projectionTexture) l.projectionTexture.dispose();
    l.projectionTexture = t; l.projectionTextureLightNear = 0.01; l.projectionTextureLightFar = 1e4;
  },
  /* radius: Babylon's range is a smooth fall-off, X3D's radius a hard edge. With no attenuation the range is left open (so the light is flat like X_ITE's) and the edge is made per mesh:
     a mesh whose bounding sphere lies wholly beyond the radius is left out of the light (excludedMeshes), once per frame and only when the set changes. A mesh that straddles the edge is lit whole. */
  cull(body) {
    if (body._lightCull) return; body._lightCull = body.scene.onBeforeRenderObservable.add(() => {
      if (body.scene.meshes.length !== body._lightMeshCount) BR.light.scope(body);   // children added or removed after load: the scope of a global FALSE light follows
      for (const l of body._x3dLights || []) {
        if (l.node.type === 'SpotLight') { const d = l.getShadowDirection(); l.projectionTextureUpDirection = Math.abs(d.y) < 0.99 ? new BABYLON.Vector3(0, 1, 0) : new BABYLON.Vector3(0, 0, 1); l._projectionTextureViewLightDirty = true; }   // follows a moving parent group
        const f = l.node.f, a = f.attenuation || [1, 0, 0]; if (!(f.radius > 0) || a[1] !== 0 || a[2] !== 0 || !l.isEnabled()) { if (l.excludedMeshes.length && l._cut) { l.excludedMeshes = []; l._cut = ''; } continue; }
        const p = l.getAbsolutePosition(), out = [];
        for (const m of body.scene.meshes) { if (!m.isEnabled() || !m.getBoundingInfo) continue; const s = m.getBoundingInfo().boundingSphere; if (BABYLON.Vector3.Distance(p, s.centerWorld) - s.radiusWorld > f.radius) out.push(m); }
        const key = out.map((m) => m.uniqueId).join(','); if (key !== l._cut) { l._cut = key; l.excludedMeshes = out; }
      }
    });
  },
  scope(body) {
    BR.light.cull(body);
    for (const l of body._x3dLights || []) l.includedOnlyMeshes = l.node.f.global === false && l.parent ? l.parent.getChildMeshes(false) : [];
    body._lightMeshCount = body.scene.meshes.length; BR.light.ambient(body);
  },
};
BR.node('PointLight', {
  component: 'Lighting', level: 2,
  build(body, n, parent) { BR.light.make(body, n, parent); return null; },
  changed(body, n, field) { if (n._light) { BR.light.refresh(n._light, n); if (field === 'global') BR.light.scope(body); } },
});

/* PointPickSensor (Picking level 1): PointPickSensor tests one or more pickingGeometry points in space as lying inside the provided pickTarget geometry.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('PointPickSensor', {
  component: 'Picking', level: 1,
  container: 'children',
  defs: {
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    intersectionType: ['SFString', INIT, "BOUNDS"],
    isActive: ['SFBool', OUT, false],
    matchCriterion: ['SFString', IO, "MATCH_ANY"],
    metadata: ['SFNode', IO, null],
    objectType: ['MFString', IO, ['ALL']],
    pickedGeometry: ['MFNode', OUT, []],
    pickedPoint: ['MFVec3f', OUT, []],
    pickingGeometry: ['SFNode', IO, null],
    pickTarget: ['MFNode', IO, []],
    sortOrder: ['SFString', INIT, "CLOSEST"],
  },
  // X3DPickSensorNode: once per timestamp the sensor looks at the Shapes under its pickTarget that lie in a PickableGroup it may see (BR.pick, kit.js) and raises isActive and pickedGeometry
  // when the answer changes. The picking geometry is read in the frame of the sensor's parent. BOUNDS: the box of the PointSet against the box of the target. GEOMETRY: each point of the PointSet that lies in the convex hull of the target goes to pickedPoint (in the sensor's frame, as X_ITE).
  build(body, n, parent) { n._tn = parent; return null; },
  tick(n) { BR.pick.tick(n, 'point'); },
});

/* PointProperties (Shape level 4): pointSizeScaleFactor, pointSizeMinValue, pointSizeMaxValue and attenuation of a PointSet's points (19775-1 12.4.3). WebGPU has no point size, so a PointSet with
   PointProperties is drawn as camera-facing squares (body-br.js, the points block) whose size is clamp(scale / (a + b d + c d^2), min, max) pixels; a field change of it (or of the Material, Coordinate or Color) builds the points again (body-br.js, regeoPointSets). */
BR.node('PointProperties', { component: 'Shape', level: 4, container: 'pointProperties' });

/* Polyline2D (Geometry2D level 1): Polyline2D is a geometry node that defines a connected set of vertices in a contiguous set of line segments in X-Y plane.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Polyline2D', {
  component: 'Geometry2D', level: 1,
  container: 'geometry',
  defs: {
    lineSegments: ['MFVec2f', INIT, []],
    metadata: ['SFNode', IO, null],
  },
  // X3DLineGeometryNode: lineSegments (x y pairs) joined in order into one open polyline in the z=0 plane. Despite the name, the points are consecutive, not segment pairs.
  lines(g) {
    const V = g.f.lineSegments || [], F = V.length && typeof V[0] === 'object' ? V.flat() : V;
    const n = F.length / 2, ci = []; for (let i = 0; i < n; i++) ci.push(i); ci.push(-1);
    return { coord: BR.pt3(Float32Array.from(F)), coordIndex: Int32Array.from(ci) };
  },
  changed(body, n, field) { if (field === 'lineSegments') body.regeo(n); },
});

/* Polypoint2D (Geometry2D level 1): Polypoint2D is a geometry node that defines a set of 2D points in X-Y plane.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Polypoint2D', {
  component: 'Geometry2D', level: 1,
  container: 'geometry',
  defs: {
    metadata: ['SFNode', IO, null],
    point: ['MFVec2f', IO, []],
  },
  // X3DGeometryNode: a point at each (x y) in the z=0 plane, drawn with the Material's emissive colour. WebGPU draws every point one pixel (no point size): gap.
  points(g) {
    const V = g.f.point || [], F = V.length && typeof V[0] === 'object' ? V.flat() : V;
    return BR.pt3(Float32Array.from(F));
  },
  changed(body, n, field) { if (field === 'point') body.regeo(n); },
});

/* PositionChaser (Followers level 1): PositionChaser generates a series of position values that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('PositionChaser', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    duration: ['SFTime', INIT, 1],
    initialDestination: ['SFVec3f', INIT, [0, 0, 0]],
    initialValue: ['SFVec3f', INIT, [0, 0, 0]],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    set_destination: ['SFVec3f', IN, [0, 0, 0]],
    set_value: ['SFVec3f', IN, [0, 0, 0]],
    value_changed: ['SFVec3f', OUT, [0, 0, 0]],
  },
  ...BR.chaserSpec(BR.TN),     // Followers: as ScalarChaser, over SFVec3f
});

/* PositionChaser2D (Followers level 1): PositionChaser2D generates a series of 2D position values that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('PositionChaser2D', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    duration: ['SFTime', INIT, 1],
    initialDestination: ['SFVec2f', INIT, [0, 0]],
    initialValue: ['SFVec2f', INIT, [0, 0]],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    set_destination: ['SFVec2f', IN, [0, 0]],
    set_value: ['SFVec2f', IN, [0, 0]],
    value_changed: ['SFVec2f', OUT, [0, 0]],
  },
  ...BR.chaserSpec(BR.TN),     // Followers: as ScalarChaser, over SFVec2f
});

/* PositionDamper (Followers level 1): PositionDamper generates a series of position values that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('PositionDamper', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    initialDestination: ['SFVec3f', INIT, [0, 0, 0]],
    initialValue: ['SFVec3f', INIT, [0, 0, 0]],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    order: ['SFInt32', INIT, 3],
    set_destination: ['SFVec3f', IN, [0, 0, 0]],
    set_value: ['SFVec3f', IN, [0, 0, 0]],
    tau: ['SFTime', IO, 0.3],
    tolerance: ['SFFloat', IO, -1],
    value_changed: ['SFVec3f', OUT, [0, 0, 0]],
  },
  ...BR.damperSpec(BR.TN),     // Followers: as ScalarDamper, over SFVec3f
});

/* PositionDamper2D (Followers level 1): PositionDamper2D generates a series of 2D floating-point values that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('PositionDamper2D', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    initialDestination: ['SFVec2f', INIT, [0, 0]],
    initialValue: ['SFVec2f', INIT, [0, 0]],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    order: ['SFInt32', INIT, 3],
    set_destination: ['SFVec2f', IN, [0, 0]],
    set_value: ['SFVec2f', IN, [0, 0]],
    tau: ['SFTime', IO, 0.3],
    tolerance: ['SFFloat', IO, -1],
    value_changed: ['SFVec2f', OUT, [0, 0]],
  },
  ...BR.damperSpec(BR.TN),     // Followers: as ScalarDamper, over SFVec2f
});

/* PositionInterpolator2D (Interpolation level 3): PositionInterpolator2D generates a series of SFVec2f values.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('PositionInterpolator2D', {
  component: 'Interpolation', level: 3,
  container: 'children',
  defs: {
    key: ['MFFloat', IO, []],
    keyValue: ['MFVec2f', IO, []],
    metadata: ['SFNode', IO, null],
    set_fraction: ['SFFloat', IN, 0],
    value_changed: ['SFVec2f', OUT, [0, 0]],
  },
  // Interpolation component: linear interpolation of SFVec2f; outside the key range the end values hold (same rule as PositionInterpolator)
  receive(n, field, v) {
    if (field !== 'set_fraction') return false;
    const o = BR.lerpKeys(n.f.key, n.f.keyValue, v, (a, b, s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]);
    if (o) { n.f.value_changed = o; events.emit(n, 'value_changed', o); }
    return true;
  },
});

/* PrimitivePickSensor (Picking level 2): If a non-uniform scale is applied to the pick sensor, correct results may require level 3 support.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('PrimitivePickSensor', {
  component: 'Picking', level: 2,
  container: 'children',
  defs: {
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    intersectionType: ['SFString', INIT, "BOUNDS"],
    isActive: ['SFBool', OUT, false],
    matchCriterion: ['SFString', IO, "MATCH_ANY"],
    metadata: ['SFNode', IO, null],
    objectType: ['MFString', IO, ['ALL']],
    pickedGeometry: ['MFNode', OUT, []],
    pickingGeometry: ['SFNode', IO, null],
    pickTarget: ['MFNode', IO, []],
    sortOrder: ['SFString', INIT, "CLOSEST"],
  },
  // X3DPickSensorNode: once per timestamp the sensor looks at the Shapes under its pickTarget that lie in a PickableGroup it may see (BR.pick, kit.js) and raises isActive and pickedGeometry
  // when the answer changes. The picking geometry is read in the frame of the sensor's parent. BOUNDS: oriented box against oriented box. GEOMETRY: the convex hulls of the Box, Cone, Cylinder or Sphere and of the target (GJK); a Sphere is a 162 point hull, so it is 0.4 percent smaller than the true sphere.
  build(body, n, parent) { n._tn = parent; return null; },
  tick(n) { BR.pick.tick(n, 'primitive'); },
});

/* ProgramShader (Shaders level 1): ProgramShader contains no field declarations and no plain-text source code.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ProgramShader', {
  component: 'Shaders', level: 1,
  container: 'shaders',
  defs: {
    activate: ['SFBool', IN, false],
    isSelected: ['SFBool', OUT, false],
    isValid: ['SFBool', OUT, false],
    language: ['SFString', INIT, ""],
    metadata: ['SFNode', IO, null],
    programs: ['MFNode', IO, []],
  },
  /* "Not supported" in X_ITE 16.6.0 and here: the node holds its programs and never becomes valid or selected. */
  build() { return null; },
});

/* ProjectionVolumeStyle (VolumeRendering level 2): ProjectionVolumeStyle uses voxel data to directly generate output color.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ProjectionVolumeStyle', {
  component: 'VolumeRendering', level: 2,
  container: 'renderStyle',
  defs: {
    enabled: ['SFBool', IO, true],
    intensityThreshold: ['SFFloat', IO, 0],
    metadata: ['SFNode', IO, null],
    type: ['SFString', IO, "MAX"],
  },
  changed(body, n) { BR.volr.touch(body, n); },
});

/* X_ITE 16.6.0 does not cast a ray: each of the 400 slice fragments of a pixel runs its own 16 step march of 0.0884 along the slice normal (towards the viewer, in volume axes), starting 0.7071 behind
   the point tc + n * dot(tc - 0.5, n) (the slice's own offset along n is doubled, a sign slip), skipping steps outside the unit cube, and returns a grey P (MAX: the largest raw red value, with
   intensityThreshold the first local maximum at or above it; MIN: the smallest, starting from 1.0; AVERAGE: the sum over the steps / 16, always 16) with the alpha the default ramp gave THIS slice's
   voxel. The slices then blend as usual. Any other type word is MAX. The bridge runs the same march per slice sample, so it reproduces the arithmetic and its quirks (front slices are darker in AVERAGE;
   MIN with no hit is white); the slice normal is the view direction for cubes, not divided by dimensions (as in X_ITE). */
(BR.volr ||= { styles: {} }).styles.ProjectionVolumeStyle = (n, C) => {
  if (n.f.enabled === false) return null;
  const id = C.id, type = n.f.type === 'MIN' || n.f.type === 'AVERAGE' ? n.f.type : 'MAX', thr = C.fl(n.f.intensityThreshold);
  const body = type === 'AVERAGE' ? 'p = p + inten;'
    : `if (inten < ${thr}) { continue; }
    if (first && ${thr} > 0.0) { break; }
    ${type === 'MAX' ? 'if (inten <= p) { first = true; continue; }' : 'if (inten >= p) { first = true; continue; }'}
    p = inten;`;
  return { name: 'st_' + id, fn: `fn st_${id}(c: vec4f, tc: vec3f, vp: vec3f) -> vec4f {
  var p = ${type === 'MIN' ? '1.0' : '0.0'};
  let nn = uniforms.viewTex;
  let start = tc + nn * dot(tc - vec3f(0.5), nn) - nn * 0.7071067811865476;
  let stp = nn * (1.4142135623730951 / 16.0);
  var first = false;
  for (var i = 0; i < 16; i = i + 1) {
    let ray = start + stp * f32(i);
    if (any(abs(ray - vec3f(0.5)) > vec3f(0.5))) { continue; }
    let inten = vox(ray).r;
    ${body}
  }
  ${type === 'AVERAGE' ? 'p = p / 16.0;' : ''}
  return vec4f(vec3f(p), c.a);
}` };
};

/* ProtoInstance (Core level 2): ProtoInstance can override field default values via fieldValue initializations. Non-recursive nested ProtoInstance and ProtoDeclare statements are allowed within a ProtoDeclare.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written.

   The reader had no PROTO support, so a ProtoInstance is expanded before parsing (spec.preparse): the scene text is read as XML, every <ProtoDeclare> is taken out, and every
   <ProtoInstance> is replaced by a copy of the declaration's <ProtoBody> in which
     - DEF and USE names (and the ROUTEs between them) get a prefix that is unique to the instance, so two instances never share a name;
     - the first node of the body takes the instance's DEF and containerField (it is the node the instance stands for; the other top-level nodes of the body follow it);
     - an <IS><connect nodeField protoField/></IS> becomes the value: the fieldValue the instance gives, else the default of the <field>, written as an attribute (SF and MF values) or as a child
       node with containerField=nodeField (SFNode and MFNode); the events of the field are connected to the node's field: ROUTEs in the scene that name the instance's field are rewritten to the
       inner node's field (an input reaches every node connected to it);
     - nested ProtoInstances in the body are expanded the same way (depth limit 12; a PROTO cannot contain itself).
   After parsing (spec.postparse) the node that stands for an instance gets the PROTO's field names too, so the page's SAI can set, read and listen to them (node.fdefs, node.protoIn,
   node.protoOut; the kit's receive and events.emit forward). */
BR.node('ProtoInstance', {
  component: 'Core', level: 2,
  container: 'children',
  defs: {
    fieldValue: ['MFNode', IO, []],
    metadata: ['SFNode', IO, null],
    name: ['SFString', IO, ""],
  },
  preparse(text) { return /<ProtoInstance[\s>\/]/.test(text) ? BR.proto.expand(text) : text; },
  postparse(w) { BR.proto.connect(w); },
});

BR.proto = {
  pending: [],                           // [{ def, fields: { name: { type, access, value, targets: [{ def, field }] } } }] of the last expansion, consumed by connect()
  expand(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror')[0]) return text;                // the stock parser reports it
    const scene = [...doc.documentElement.children].find((e) => e.nodeName === 'Scene'); if (!scene) return text;
    const P = BR.proto, warn = (m) => (P.warnings ||= []).push(m);
    P.pending = []; P.warnings = []; P.done = new WeakSet();
    const inst = new Map(), uid = { n: 0 };                                        // final DEF of an instance -> its connected fields; the element name of its first node
    P.run(doc, scene, new Map(), 0, inst, uid, warn);
    P.routes(doc, inst, warn);                                                     // ROUTEs outside every instance (the ones inside were done as each instance was built)
    for (const [def, rec] of inst) P.pending.push({ def, fields: rec.fields });
    return new XMLSerializer().serializeToString(doc);
  },
  /* the instance field a ROUTE names: the field itself, or set_x / x_changed for an inputOutput field */
  pick(fields, name, dir) {
    if (fields[name]) return name;
    if (dir === 'in' && name.startsWith('set_') && fields[name.slice(4)]) return name.slice(4);
    if (dir === 'out' && name.endsWith('_changed') && fields[name.slice(0, -8)]) return name.slice(0, -8);
    return name;
  },
  /* ROUTEs that name an instance's field now name the inner node's field. Run for the ROUTEs inside a body right after its nested instances are built (the instance's DEF is the same
     name as its first node's, so the nested record must be read before the outer one replaces it), and once more for the rest of the scene. Each ROUTE is rewritten once. */
  routes(root, inst, warn) {
    const P = BR.proto, done = (P.done ||= new WeakSet());
    for (const r of [...root.getElementsByTagName('ROUTE')]) {
      if (done.has(r)) continue; done.add(r);
      for (const [end, nodeAttr, fieldAttr] of [['to', 'toNode', 'toField'], ['from', 'fromNode', 'fromField']]) {
        const rec = inst.get(r.getAttribute(nodeAttr)); if (!rec) continue;
        const pf = r.getAttribute(fieldAttr), key = P.pick(rec.fields, pf, end === 'to' ? 'in' : 'out'), f = rec.fields[key];
        if (!f || !f.targets.length) { warn(`ROUTE ${r.getAttribute('fromNode')}.${r.getAttribute('fromField')} -> ${r.getAttribute('toNode')}.${r.getAttribute('toField')}: the PROTO has no connected field ${pf}`); continue; }
        const live = f.targets.filter((t) => (end === 'to' ? t.access !== 'outputOnly' : t.access !== 'inputOnly')), use = live.length ? live : f.targets;
        r.setAttribute(nodeAttr, use[0].def); r.setAttribute(fieldAttr, use[0].field);
        for (const extra of use.slice(1)) { const c = r.cloneNode(true); c.setAttribute(nodeAttr, extra.def); c.setAttribute(fieldAttr, extra.field); done.add(c); r.parentNode.insertBefore(c, r.nextSibling); }
      }
    }
  },
  /* one level of statements: declare, instantiate, descend into everything else (a Group's children, an instance's fieldValue nodes) */
  run(doc, parent, protos, depth, inst, uid, warn) {
    const scope = new Map(protos);
    for (const el of [...parent.children]) {
      const tag = el.nodeName;
      if (tag === 'ProtoDeclare') { scope.set(el.getAttribute('name'), el); parent.removeChild(el); }
      else if (tag === 'ExternProtoDeclare') { scope.set(el.getAttribute('name'), null); parent.removeChild(el); warn('ExternProtoDeclare ' + el.getAttribute('name') + ' is not supported (external files are not loaded)'); }
    }
    for (const el of [...parent.children]) {
      if (el.nodeName === 'ProtoInstance') {
        const out = BR.proto.instantiate(doc, el, scope, depth, inst, uid, warn);
        for (const n of out) parent.insertBefore(n, el);
        parent.removeChild(el);
      } else if (el.nodeName !== 'IS') BR.proto.run(doc, el, scope, depth, inst, uid, warn);
    }
  },
  instantiate(doc, el, scope, depth, inst, uid, warn) {
    const name = el.getAttribute('name'), decl = scope.get(name);
    if (el.getAttribute('USE')) {                                                   // <ProtoInstance USE="x"/> is a USE of the node that stands for x
      const rec = inst.get(el.getAttribute('USE'));
      if (!rec) { warn('ProtoInstance USE ' + el.getAttribute('USE') + ' names no instance'); return []; }
      const u = doc.createElement(rec.tag); u.setAttribute('USE', el.getAttribute('USE')); if (el.getAttribute('containerField')) u.setAttribute('containerField', el.getAttribute('containerField')); return [u];
    }
    if (!decl) { warn('ProtoInstance ' + name + ': ' + (decl === null ? 'declared by ExternProtoDeclare, not loaded' : 'no ProtoDeclare of that name')); return []; }
    if (depth > 12) { warn('ProtoInstance ' + name + ': nesting deeper than 12, probably a PROTO that contains itself'); return []; }
    const kids = (e, tag) => [...e.children].filter((c) => c.nodeName === tag);
    const iface = decl.getElementsByTagName('ProtoInterface')[0], body = kids(decl, 'ProtoBody')[0];
    if (!body) { warn('ProtoDeclare ' + name + ' has no ProtoBody'); return []; }
    // the fields: declared defaults, replaced by the instance's fieldValue
    const fields = {};
    for (const f of iface ? kids(iface, 'field') : []) {
      fields[f.getAttribute('name')] = { type: f.getAttribute('type'), access: f.getAttribute('accessType') || 'initializeOnly', value: f.hasAttribute('value') ? f.getAttribute('value') : null, nodes: [...f.children].filter((c) => c.nodeName !== 'IS'), targets: [] };
    }
    for (const fv of kids(el, 'fieldValue')) {
      const f = fields[fv.getAttribute('name')]; if (!f) { warn(`ProtoInstance ${name}: no field ${fv.getAttribute('name')}`); continue; }
      BR.proto.run(doc, fv, scope, depth, inst, uid, warn);                         // instances inside a fieldValue first
      if (fv.hasAttribute('value')) { f.value = fv.getAttribute('value'); f.nodes = []; } else { f.nodes = [...fv.children]; f.value = null; }
    }
    // names: every DEF in the body is prefixed with this instance's number, the body's first node takes the instance's DEF
    const id = 'P' + (++uid.n) + '_', map = new Map(), tops = [...body.children], first = tops.find((c) => !/^(ProtoDeclare|ExternProtoDeclare|ROUTE|IMPORT|EXPORT)$/.test(c.nodeName));
    const instDef = el.getAttribute('DEF');
    for (const d of body.querySelectorAll('[DEF]')) if (!map.has(d.getAttribute('DEF'))) map.set(d.getAttribute('DEF'), id + d.getAttribute('DEF'));
    if (first && instDef && first.getAttribute('DEF')) map.set(first.getAttribute('DEF'), instDef);
    const box = doc.createElement('ProtoBody'); let k = 0;
    for (const t of tops) box.appendChild(t.cloneNode(true));
    const firstClone = first ? box.children[tops.indexOf(first)] : null;
    if (firstClone && instDef) firstClone.setAttribute('DEF', instDef);
    const ctx = { fields, map, id, nextDef: () => id + 'n' + (++k), doc, warn, skip: new Set(), isFirst: firstClone };
    for (const c of [...box.children]) BR.proto.sub(c, ctx);
    BR.proto.run(doc, box, scope, depth + 1, inst, uid, warn);                      // nested ProtoDeclare and ProtoInstance
    BR.proto.routes(box, inst, warn);
    const out = [...box.children];
    // the node that stands for the instance: the first body node, or, when that was itself a ProtoInstance, the first node of its expansion (it carries the DEF given above)
    const head = !firstClone ? null : firstClone.parentNode === box ? firstClone : out.find((c) => c.getAttribute('DEF') === firstClone.getAttribute('DEF')) || null;
    if (head && el.getAttribute('containerField')) head.setAttribute('containerField', el.getAttribute('containerField'));
    if (head && head.getAttribute('DEF')) {
      const rec = { tag: head.nodeName, fields };
      inst.set(head.getAttribute('DEF'), rec);
    }
    return out;
  },
  /* names and IS inside one cloned body element (not into nested declarations: they keep their own scope) */
  sub(e, ctx) {
    const m = ctx.map;
    if (e.nodeName === 'ProtoDeclare' || e.nodeName === 'ExternProtoDeclare') return;
    if (e.hasAttribute('DEF') && m.has(e.getAttribute('DEF'))) e.setAttribute('DEF', m.get(e.getAttribute('DEF')));
    if (e.hasAttribute('USE') && m.has(e.getAttribute('USE'))) e.setAttribute('USE', m.get(e.getAttribute('USE')));
    if (e.nodeName === 'ROUTE') for (const a of ['fromNode', 'toNode']) if (m.has(e.getAttribute(a))) e.setAttribute(a, m.get(e.getAttribute(a)));
    const kids = [...e.children];
    for (const c of kids) if (c.nodeName !== 'IS') BR.proto.sub(c, ctx);
    const is = kids.find((c) => c.nodeName === 'IS');
    if (!is) return;
    e.removeChild(is);
    for (const c of [...is.children]) if (c.nodeName === 'connect') BR.proto.connectField(e, c.getAttribute('nodeField'), c.getAttribute('protoField'), ctx);
  },
  connectField(e, nodeField, protoField, ctx) {
    const f = ctx.fields[protoField];
    if (!f) { ctx.warn(`IS: the PROTO has no field ${protoField}`); return; }
    const isScriptField = e.nodeName === 'field', host = isScriptField ? e.parentNode : e;
    const carries = f.access === 'initializeOnly' || f.access === 'inputOutput';
    if (carries && e.nodeName === 'ProtoInstance') {                                // a nested instance takes the value through a fieldValue
      const fv = ctx.doc.createElement('fieldValue'); fv.setAttribute('name', nodeField);
      if (f.value !== null) fv.setAttribute('value', f.value); else for (const n of f.nodes) fv.appendChild(n.cloneNode(true));
      if (f.value !== null || f.nodes.length) e.appendChild(fv);
      return;
    }
    if (carries) {
      if (/^(SF|MF)Node$/.test(f.type)) {
        for (const n of f.type === 'SFNode' ? f.nodes.slice(0, 1) : f.nodes) { const c = n.cloneNode(true); c.setAttribute('containerField', nodeField); e.appendChild(c); }
      } else if (f.value !== null) e.setAttribute(isScriptField ? 'value' : nodeField, f.value);
    }
    if (f.access !== 'initializeOnly' && !/Node$/.test(f.type)) {                    // events: the node needs a DEF so a ROUTE can name it
      if (!host.getAttribute('DEF')) host.setAttribute('DEF', ctx.nextDef());
      f.targets.push({ def: host.getAttribute('DEF'), field: isScriptField ? e.getAttribute('name') : nodeField, access: f.access });
    }
  },
  /* after parsing: the node that stands for an instance answers to the PROTO's field names */
  connect(w) {
    const pend = BR.proto.pending; BR.proto.pending = [];
    for (const { def, fields } of pend) {
      const n = w.defs.get(def); if (!n) continue;
      n.fdefs = { ...(n.fdefs || DEFS[n.type]) };
      for (const [pf, f] of Object.entries(fields)) {
        if (/Node$/.test(f.type) || !PARSE[f.type]) continue;
        const acc = f.access === 'inputOnly' ? IN : f.access === 'outputOnly' ? OUT : f.access === 'inputOutput' ? IO : IO;
        if (!n.fdefs[pf]) { n.fdefs[pf] = [f.type, acc, null]; n.f[pf] = PARSE[f.type](f.value !== null ? f.value : f.type.startsWith('MF') ? '' : f.type === 'SFBool' ? 'false' : '0'); }
        for (const t of f.targets) {
          const inner = w.defs.get(t.def); if (!inner) continue;
          if (t.access !== 'outputOnly') { (n.protoIn ||= {})[pf] ||= []; if (inner === n && t.field === pf) (n.protoSelf ||= {})[pf] = true; else n.protoIn[pf].push({ node: inner, field: t.field }); }
          if (t.access !== 'inputOnly') ((inner.protoOut ||= {})[t.field] ||= []).push({ inst: n, name: pf });
        }
      }
    }
  },
};

/* QuadSet (CADGeometry level 1): QuadSet is a geometry node that defines quadrilaterals.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('QuadSet', {
  component: 'CADGeometry', level: 1,
  container: 'geometry',
  defs: {
    attrib: ['MFNode', IO, []],
    ccw: ['SFBool', INIT, true],
    color: ['SFNode', IO, null],
    colorPerVertex: ['SFBool', INIT, true],
    coord: ['SFNode', IO, null],
    fogCoord: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    normal: ['SFNode', IO, null],
    normalPerVertex: ['SFBool', INIT, true],
    solid: ['SFBool', INIT, true],
    texCoord: ['SFNode', IO, null],
  },
  // X3DComposedGeometryNode: every 4 coord vertices are a quad, drawn as two triangles (0,1,2) (0,2,3). Colour, normal, texCoord per vertex, or per quad.
  geometry(g) {
    const tri = [], faceOf = [], nq = Math.floor(((g.f.coord && g.f.coord.f.point.length) || 0) / 12);
    for (let q = 0; q < nq; q++) { const b = q * 4; tri.push(b, b + 1, b + 2, b, b + 2, b + 3); faceOf.push(q, q); }
    return BR.compose(g, tri, faceOf);
  },
  changed(body, n, field) { if (field === 'ccw' || field === 'colorPerVertex' || field === 'normalPerVertex') body.regeo(n); },
});

/* ReceiverPdu (DIS level 1): ReceiverPdu is a networked Protocol Data Unit (PDU) information node that transmits the state of radio frequency (RF) receivers modeled in a simulation.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ReceiverPdu', {
  component: 'DIS', level: 1,
  container: 'children',
  defs: {
    address: ['SFString', IO, "localhost"],
    applicationID: ['SFInt32', IO, 0],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    entityID: ['SFInt32', IO, 0],
    geoCoords: ['SFVec3d', IO, [0, 0, 0]],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    isActive: ['SFBool', OUT, false],
    isNetworkReader: ['SFBool', OUT, false],
    isNetworkWriter: ['SFBool', OUT, false],
    isRtpHeaderHeard: ['SFBool', OUT, false],
    isStandAlone: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    multicastRelayHost: ['SFString', IO, ""],
    multicastRelayPort: ['SFInt32', IO, 0],
    networkMode: ['SFString', IO, "standAlone"],
    port: ['SFInt32', IO, 0],
    radioID: ['SFInt32', IO, 0],
    readInterval: ['SFTime', IO, 0.1],
    receivedPower: ['SFFloat', IO, 0.0],
    receiverState: ['SFInt32', IO, 0],
    rtpHeaderExpected: ['SFBool', IO, false],
    siteID: ['SFInt32', IO, 0],
    timestamp: ['SFTime', OUT, -1],
    transmitterApplicationID: ['SFInt32', IO, 0],
    transmitterEntityID: ['SFInt32', IO, 0],
    transmitterRadioID: ['SFInt32', IO, 0],
    transmitterSiteID: ['SFInt32', IO, 0],
    visible: ['SFBool', IO, true],
    whichGeometry: ['SFInt32', IO, 1],
    writeInterval: ['SFTime', IO, 1.0],
  },
  // X_ITE 16.6.0 marks the DIS component as not supported: the node stores its fields and does nothing else. It draws nothing, accepts no children, opens no connection and never fires an output
  // (isActive, isStandAlone, isNetworkReader, isNetworkWriter, isRtpHeaderHeard, timestamp stay at their defaults). The bridge copies that; no build, no events.
});

/* Rectangle2D (Geometry2D level 2): a rectangle of `size` centred on the origin in the z=0 plane, normal +z. Vertex maths: the Library hall port (hall/reader-ext-hl.js). */
BR.node('Rectangle2D', {
  component: 'Geometry2D', level: 2,
  container: 'geometry',
  geometry(g, body) { return BR.hallFaces(g, R.hallGeom.rect(g), body); },
  changed(body, n, field) { if (field === 'size' || field === 'solid') body.regeo(n); },
});

/* RigidBody (RigidBodyPhysics level 2): RigidBody describes a collection of shapes with a mass distribution that is affected by the physics model.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('RigidBody', {
  component: 'RigidBodyPhysics', level: 2,
  container: 'bodies',
  defs: {
    angularDampingFactor: ['SFFloat', IO, 0.001],
    angularVelocity: ['SFVec3f', IO, [0, 0, 0]],
    autoDamp: ['SFBool', IO, false],
    autoDisable: ['SFBool', IO, false],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    centerOfMass: ['SFVec3f', IO, [0, 0, 0]],
    disableAngularSpeed: ['SFFloat', IO, 0],
    disableLinearSpeed: ['SFFloat', IO, 0],
    disableTime: ['SFTime', IO, 0],
    enabled: ['SFBool', IO, true],
    finiteRotationAxis: ['SFVec3f', IO, [0, 1, 0]],
    fixed: ['SFBool', IO, false],
    forces: ['MFVec3f', IO, []],
    geometry: ['MFNode', IO, []],
    inertia: ['SFMatrix3f', IO, [1, 0, 0, 0, 1, 0, 0, 0, 1]],
    linearDampingFactor: ['SFFloat', IO, 0.001],
    linearVelocity: ['SFVec3f', IO, [0, 0, 0]],
    mass: ['SFFloat', IO, 1],
    massDensityModel: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    orientation: ['SFRotation', IO, [0, 0, 1, 0]],
    position: ['SFVec3f', IO, [0, 0, 0]],
    torques: ['MFVec3f', IO, []],
    useFiniteRotation: ['SFBool', IO, false],
    useGlobalGravity: ['SFBool', IO, true],
    visible: ['SFBool', IO, true],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* RigidBodyCollection (RigidBodyPhysics level 2): RigidBodyCollection represents a system of bodies that interact within a single physics model.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('RigidBodyCollection', {
  component: 'RigidBodyPhysics', level: 2,
  container: 'children',
  defs: {
    autoDisable: ['SFBool', IO, false],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    bodies: ['MFNode', IO, []],
    collider: ['SFNode', INIT, null],
    constantForceMix: ['SFFloat', IO, 0.0001],
    contactSurfaceThickness: ['SFFloat', IO, 0],
    disableAngularSpeed: ['SFFloat', IO, 0],
    disableLinearSpeed: ['SFFloat', IO, 0],
    disableTime: ['SFTime', IO, 0],
    enabled: ['SFBool', IO, true],
    errorCorrection: ['SFFloat', IO, 0.8],
    gravity: ['SFVec3f', IO, [0, -9.8, 0]],
    iterations: ['SFInt32', IO, 10],
    joints: ['MFNode', IO, []],
    maxCorrectionSpeed: ['SFFloat', IO, -1],
    metadata: ['SFNode', IO, null],
    preferAccuracy: ['SFBool', IO, false],
    set_contacts: ['MFNode', IN, []],
    visible: ['SFBool', IO, true],
  },

  /* The world steps itself. Every timestamp (tick) the collection advances its bodies to the clock in fixed sub-steps (BR.phys, below): gravity and forces, contacts from the shapes of the bodies and the
     collider, a sequential-impulse solve with `iterations` passes, then the new position, orientation and both velocities are raised as events on each moving RigidBody. A ROUTE from RigidBody.position
     to a Transform then moves what you see, exactly as in X_ITE, whose own Bullet engine (Ammo) does the same job; the numbers differ a little (see the gaps). */
  init(n, w) { n._w = w; n._ph = null; },
  tick(n, now) { BR.phys.tick(n, now); },
});

/* ---- BR.phys: a small rigid body engine for RigidBodyCollection. Spheres and boxes (cylinders and cones stand in as their bounding sphere), one global friction and bounce from the CollisionCollection,
   no joints yet (their own batch). Everything is plain arrays: vec3 [x,y,z], quaternion [x,y,z,w], rotation matrix as 9 numbers in rows. ------------------------------------------------------------- */
BR.phys = (() => {
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(a[0], a[1], a[2]);
  const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const qnorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
  const fromAA = (r) => { const l = Math.hypot(r[0], r[1], r[2]); if (l < 1e-12) return [0, 0, 0, 1]; const s = Math.sin(r[3] / 2) / l; return [r[0] * s, r[1] * s, r[2] * s, Math.cos(r[3] / 2)]; };
  const toAA = (q) => { q = qnorm(q); if (q[3] < 0) q = [-q[0], -q[1], -q[2], -q[3]]; const s = Math.hypot(q[0], q[1], q[2]); if (s < 1e-9) return [0, 0, 1, 0]; return [q[0] / s, q[1] / s, q[2] / s, 2 * Math.atan2(s, q[3])]; };
  const toM = (q) => { const [x, y, z, w] = q; return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]; };
  const mv = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];
  const mtv = (M, v) => [M[0] * v[0] + M[3] * v[1] + M[6] * v[2], M[1] * v[0] + M[4] * v[1] + M[7] * v[2], M[2] * v[0] + M[5] * v[1] + M[8] * v[2]];
  const mm = (A, B) => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return o; };
  const mT = (A) => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
  const inv3 = (A) => { const [a, b, c, d, e, f, g, h, i] = A, det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); if (Math.abs(det) < 1e-20) return [0, 0, 0, 0, 0, 0, 0, 0, 0]; const k = 1 / det;
    return [(e * i - f * h) * k, (c * h - b * i) * k, (b * f - c * e) * k, (f * g - d * i) * k, (a * i - c * g) * k, (c * d - a * f) * k, (d * h - e * g) * k, (b * g - a * h) * k, (a * e - b * d) * k]; };
  const col = (R, j) => [R[j], R[3 + j], R[6 + j]];

  /* ---- reading the scene: a body's shapes, flattened to {kind, half | r, lp, lq} in the body frame ------------------------------------------------------------------------------------------------------ */
  const shapesOf = (node, lp, lq, out) => {
    if (!node || node.f.enabled === false) return out;
    const p = add(lp, mv(toM(lq), node.f.translation || [0, 0, 0])), q = qmul(lq, fromAA(node.f.rotation || [0, 0, 1, 0]));
    if (node.type === 'CollidableOffset') return shapesOf(node.f.collidable, p, q, out);
    const sh = node.f.shape, g = sh && ([sh.f.geometry].concat(sh.f.children || []).find((k) => k && k.f && ('size' in k.f || 'radius' in k.f || 'bottomRadius' in k.f)));
    if (!g) return out;
    if (g.type === 'Box') out.push({ kind: 'box', half: mul(g.f.size, 0.5), lp: p, lq: q });
    else if (g.type === 'Sphere') out.push({ kind: 'sphere', r: g.f.radius, lp: p, lq: q });
    else if (g.type === 'Cylinder') out.push({ kind: 'sphere', r: Math.hypot(g.f.radius, g.f.height / 2), lp: p, lq: q, approx: 'Cylinder' });
    else if (g.type === 'Cone') out.push({ kind: 'sphere', r: Math.hypot(g.f.bottomRadius, g.f.height / 2), lp: p, lq: q, approx: 'Cone' });
    return out;
  };
  const volume = (s) => (s.kind === 'box' ? 8 * s.half[0] * s.half[1] * s.half[2] : (4 / 3) * Math.PI * s.r ** 3);
  const buildBody = (rb) => {
    const f = rb.f, shapes = [], geo = f.geometry || [];
    for (const g of geo) { const k0 = shapes.length; shapesOf(g, [0, 0, 0], [0, 0, 0, 1], shapes); for (let i = k0; i < shapes.length; i++) shapes[i].root = g; }     // root: the top-level collidable of the body (a CollisionSensor names those)
    return makeBody(rb, shapes, !!f.fixed || !(f.mass > 0));
  };
  const makeBody = (rb, shapes, fixed) => {
    const f = rb ? rb.f : {}, m = rb ? f.mass : 0, tot = shapes.reduce((a, s) => a + volume(s), 0) || 1;
    const I = [0, 0, 0, 0, 0, 0, 0, 0, 0];            // inertia about the body origin from the shapes (X_ITE's Bullet also derives it from the shapes and ignores the inertia field)
    for (const s of shapes) {
      const mi = (m || 0) * volume(s) / tot, d = s.kind === 'box' ? [mi / 3 * (s.half[1] ** 2 + s.half[2] ** 2), mi / 3 * (s.half[0] ** 2 + s.half[2] ** 2), mi / 3 * (s.half[0] ** 2 + s.half[1] ** 2)] : [0.4 * mi * s.r ** 2, 0.4 * mi * s.r ** 2, 0.4 * mi * s.r ** 2];
      const R = toM(s.lq), D = [d[0], 0, 0, 0, d[1], 0, 0, 0, d[2]], Is = mm(mm(R, D), mT(R)), p = s.lp, pp = dot(p, p);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) I[i * 3 + j] += Is[i * 3 + j] + mi * ((i === j ? pp : 0) - p[i] * p[j]);
    }
    return { node: rb || null, fixed, invMass: fixed ? 0 : 1 / m, invIb: fixed ? [0, 0, 0, 0, 0, 0, 0, 0, 0] : inv3(I), shapes,
      x: rb ? f.position.slice() : [0, 0, 0], q: rb ? fromAA(f.orientation) : [0, 0, 0, 1], v: rb ? f.linearVelocity.slice() : [0, 0, 0], w: rb ? f.angularVelocity.slice() : [0, 0, 0], out: null };
  };

  /* ---- contacts: each has a (body A), b (body B), n pointing from A to B, a point, a depth ------------------------------------------------------------------------------------------------------------- */
  const sphereSphere = (A, sa, B, sb, out) => { const d = sub(sb.wp, sa.wp), l = len(d), dep = sa.r + sb.r - l; if (dep < 0) return; const n = l > 1e-12 ? mul(d, 1 / l) : [0, 1, 0]; out.push({ a: A, b: B, n, p: add(sa.wp, mul(n, sa.r - dep / 2)), depth: dep }); };
  const sphereBox = (A, sph, B, bx, out, flip) => {     // contact normal first computed from the box to the sphere
    const c = mtv(bx.wR, sub(sph.wp, bx.wp)), h = bx.half, q = [Math.max(-h[0], Math.min(h[0], c[0])), Math.max(-h[1], Math.min(h[1], c[1])), Math.max(-h[2], Math.min(h[2], c[2]))];
    let nl, dep, pl;
    if (q[0] === c[0] && q[1] === c[1] && q[2] === c[2]) {   // the centre is inside: leave through the nearest face
      let k = 0, best = Infinity; for (let i = 0; i < 3; i++) { const e = h[i] - Math.abs(c[i]); if (e < best) { best = e; k = i; } }
      nl = [0, 0, 0]; nl[k] = c[k] >= 0 ? 1 : -1; dep = best + sph.r; pl = c.slice(); pl[k] = nl[k] * h[k];
    } else { const d = sub(c, q), l = len(d); if (l > sph.r) return; nl = mul(d, 1 / l); dep = sph.r - l; pl = q; }
    const nBS = mv(bx.wR, nl), p = add(bx.wp, mv(bx.wR, pl));      // from the box to the sphere
    if (flip) out.push({ a: B, b: A, n: nBS, p, depth: dep }); else out.push({ a: A, b: B, n: mul(nBS, -1), p, depth: dep });
  };
  const boxBox = (A, ba, B, bb, out) => {
    const Aa = [col(ba.wR, 0), col(ba.wR, 1), col(ba.wR, 2)], Bb = [col(bb.wR, 0), col(bb.wR, 1), col(bb.wR, 2)], d = sub(bb.wp, ba.wp), ha = ba.half, hb = bb.half;
    let best = Infinity, ax = null, kind = '', ia = 0, ib = 0;
    const test = (L, k, i, j, bias) => { const l = len(L); if (l < 1e-9) return true; L = mul(L, 1 / l); const ra = ha[0] * Math.abs(dot(Aa[0], L)) + ha[1] * Math.abs(dot(Aa[1], L)) + ha[2] * Math.abs(dot(Aa[2], L)), rb = hb[0] * Math.abs(dot(Bb[0], L)) + hb[1] * Math.abs(dot(Bb[1], L)) + hb[2] * Math.abs(dot(Bb[2], L));
      const o = ra + rb - Math.abs(dot(d, L)); if (o < 0) return false; if (o * bias < best) { best = o * bias; ax = dot(d, L) >= 0 ? L : mul(L, -1); kind = k; ia = i; ib = j; } return true; };
    for (let i = 0; i < 3; i++) if (!test(Aa[i], 'A', i, 0, 1)) return;
    for (let i = 0; i < 3; i++) if (!test(Bb[i], 'B', 0, i, 1)) return;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (!test(cross(Aa[i], Bb[j]), 'E', i, j, 1 / 0.95)) return;
    const n = ax, depth = best * (kind === 'E' ? 0.95 : 1), pts = [];
    if (kind === 'A' || kind === 'B') {
      const ref = kind === 'A' ? ba : bb, inc = kind === 'A' ? bb : ba, refAx = kind === 'A' ? Aa : Bb, ri = kind === 'A' ? ia : ib, nr = kind === 'A' ? n : mul(n, -1);   // nr = outward normal of the reference face
      const vs = []; for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) vs.push(add(inc.wp, add(add(mul(col(inc.wR, 0), sx * inc.half[0]), mul(col(inc.wR, 1), sy * inc.half[1])), mul(col(inc.wR, 2), sz * inc.half[2]))));
      for (const v of vs) { const r = sub(v, ref.wp), s = dot(r, nr) - ref.half[ri]; if (s > 0.002) continue; let inside = true; for (let k = 0; k < 3; k++) if (k !== ri && Math.abs(dot(r, refAx[k])) > ref.half[k] + 0.002) inside = false; if (inside) pts.push({ p: v, depth: Math.max(0, -s) }); }
    } else {
      const sa = [0, 0, 0], sb = [0, 0, 0]; for (let k = 0; k < 3; k++) { if (k !== ia) sa[k] = Math.sign(dot(Aa[k], n)) * ha[k]; if (k !== ib) sb[k] = -Math.sign(dot(Bb[k], n)) * hb[k]; }
      const pa = add(ba.wp, add(add(mul(Aa[0], sa[0]), mul(Aa[1], sa[1])), mul(Aa[2], sa[2]))), pb = add(bb.wp, add(add(mul(Bb[0], sb[0]), mul(Bb[1], sb[1])), mul(Bb[2], sb[2])));
      const u = Aa[ia], v = Bb[ib], w0 = sub(pa, pb), a = 1, b = dot(u, v), c = 1, dd = dot(u, w0), e = dot(v, w0), den = a * c - b * b || 1e-9, s = (b * e - c * dd) / den, t = (a * e - b * dd) / den;
      pts.push({ p: mul(add(add(pa, mul(u, s)), add(pb, mul(v, t))), 0.5), depth });
    }
    if (!pts.length) pts.push({ p: mul(add(ba.wp, bb.wp), 0.5), depth });
    for (const c of pts) out.push({ a: A, b: B, n, p: c.p, depth: c.depth });
  };

  /* ---- the world ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- */
  const H = 1 / 240;
  const prepare = (B) => { B.R = toM(B.q); B.iw = B.invMass ? mm(mm(B.R, B.invIb), mT(B.R)) : B.invIb; for (const s of B.shapes) { s.wp = add(B.x, mv(B.R, s.lp)); s.wR = mm(B.R, toM(s.lq)); s.rad = s.kind === 'box' ? len(s.half) : s.r; } };
  const velAt = (B, r) => add(B.v, cross(B.w, r));
  const applyImpulse = (B, J, r) => { if (!B.invMass) return; B.v = add(B.v, mul(J, B.invMass)); B.w = add(B.w, mv(B.iw, cross(r, J))); };

  /* ---- joints: scalar constraint rows (Jacobian rows on the two bodies) solved with the contacts. A row says  jla.vA + jaa.wA + jlb.vB + jab.wB = rhs  within [lo, hi] (impulse, accumulated). Anchors and axes are given in
     world coordinates at load and are stored in each body's frame, so they follow the bodies. Joint error is eased out at rate JERP per step (Baumgarte). ---------------------------------------------------- */
  const JERP = 0.2, TWO_PI = Math.PI * 2, Z3 = [0, 0, 0];
  const unitAxes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const perp = (a) => { const t1 = norm(Math.abs(a[1]) < 0.9 ? cross(a, [0, 1, 0]) : cross(a, [1, 0, 0])); return [t1, cross(a, t1)]; };
  const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
  const row = (A, B, jla, jaa, jlb, jab, rhs, lo = -Infinity, hi = Infinity) => ({ A, B, jla, jaa, jlb, jab, rhs, lo, hi, acc: 0 });
  const prepRow = (r) => { const A = r.A, B = r.B, ia = mv(A.iw, r.jaa), ib = mv(B.iw, r.jab); r.ia = ia; r.ib = ib; const k = A.invMass * dot(r.jla, r.jla) + dot(r.jaa, ia) + B.invMass * dot(r.jlb, r.jlb) + dot(r.jab, ib); r.m = k > 0 ? 1 / k : 0; };
  const solveRow = (r) => {
    const A = r.A, B = r.B; if (!r.m) return;
    const vel = dot(r.jla, A.v) + dot(r.jaa, A.w) + dot(r.jlb, B.v) + dot(r.jab, B.w);
    let l = r.m * (r.rhs - vel); const n = Math.max(r.lo, Math.min(r.hi, r.acc + l)); l = n - r.acc; r.acc = n;
    if (A.invMass) { A.v = add(A.v, mul(r.jla, A.invMass * l)); A.w = add(A.w, mul(r.ia, l)); }
    if (B.invMass) { B.v = add(B.v, mul(r.jlb, B.invMass * l)); B.w = add(B.w, mul(r.ib, l)); }
  };
  const worldAnchor = (B, loc) => add(B.x, mv(B.R, loc));
  const pointRows = (J, h, rows) => {                     // the two anchor points stay together
    const A = J.A, B = J.B, wa = worldAnchor(A, J.pa), wb = worldAnchor(B, J.pb), e = sub(wb, wa), ra = sub(wa, A.x), rb = sub(wb, B.x);
    for (let i = 0; i < 3; i++) { const n = unitAxes[i]; rows.push(row(A, B, mul(n, -1), mul(cross(ra, n), -1), n, cross(rb, n), -JERP * e[i] / h)); }
  };
  const alignRows = (J, a1, a2, h, rows) => {            // axis a1 (world, from body A) and axis a2 (from body B) stay parallel
    const e = cross(a1, a2), [t1, t2] = perp(a1);
    for (const t of [t1, t2]) rows.push(row(J.A, J.B, Z3, mul(t, -1), Z3, t, -JERP * dot(e, t) / h));
  };
  const perpRow = (J, a1, a2, h, rows) => { const c = cross(a1, a2); rows.push(row(J.A, J.B, Z3, c, Z3, mul(c, -1), -JERP * dot(a1, a2) / h)); };   // axis a1 and axis a2 stay at 90 degrees
  const twist = (J, a) => {                                // signed angle of body B relative to body A about the world axis a, continuous
    const qt = qmul(J.A.q, J.qrel0), qe = qmul(J.B.q, qconj(qt)), w = qe[3] < 0 ? -1 : 1, th = 2 * Math.atan2(w * dot([qe[0], qe[1], qe[2]], a), Math.abs(qe[3]));
    let t = th; if (J.lastTh !== undefined) { while (t - J.lastTh > Math.PI) t -= TWO_PI; while (t - J.lastTh < -Math.PI) t += TWO_PI; } J.lastTh = t; return t;
  };
  const lockRotation = (J, h, rows) => {                   // the whole relative rotation is locked
    const qt = qmul(J.A.q, J.qrel0), qe = qmul(J.B.q, qconj(qt)), w = qe[3] < 0 ? -1 : 1, th = mul([qe[0], qe[1], qe[2]], 2 * w);
    for (let i = 0; i < 3; i++) { const n = unitAxes[i]; rows.push(row(J.A, J.B, Z3, mul(n, -1), Z3, n, -JERP * th[i] / h)); }
  };
  const limitRows = (J, a, th, lo, hi, bounce, erp, rows, h) => {
    const rel = dot(sub(J.B.w, J.A.w), a);
    if (th < lo) rows.push(row(J.A, J.B, Z3, mul(a, -1), Z3, a, erp * (lo - th) / h + (rel < -0.5 ? -bounce * rel : 0), 0, Infinity));
    else if (th > hi) rows.push(row(J.A, J.B, Z3, a, Z3, mul(a, -1), erp * (th - hi) / h + (rel > 0.5 ? bounce * rel : 0), 0, Infinity));
  };
  const motorRow = (J, a, speed, maxT, h, rows) => { if (maxT > 0) rows.push(row(J.A, J.B, Z3, mul(a, -1), Z3, a, speed, -maxT * h, maxT * h)); };
  const JOINT_KINDS = {
    BallJoint: {
      rows(J, h, rows) { pointRows(J, h, rows); },
      out(J) { return { body1AnchorPoint: J.pa, body2AnchorPoint: J.pb }; },
    },
    SingleAxisHingeJoint: {
      rows(J, h, rows) {
        const f = J.node.f, a1 = mv(J.A.R, J.axA), a2 = mv(J.B.R, J.axB);
        pointRows(J, h, rows); alignRows(J, a1, a2, h, rows);
        J.th = twist(J, a1); limitRows(J, a1, J.th, f.minAngle, f.maxAngle, f.stopBounce, Math.min(1, f.stopErrorCorrection), rows, h);
      },
      out(J, h) { const th = J.th || 0, rate = J.prevTh === undefined ? 0 : (th - J.prevTh) / h; J.prevTh = th; return { body1AnchorPoint: J.pa, body2AnchorPoint: J.pb, angle: th, angleRate: rate }; },
    },
    DoubleAxisHingeJoint: {            // hinge-2: the anchors meet, axis 1 sits on body 1, axis 2 on body 2, and the two axes stay at 90 degrees; motors turn each
      rows(J, h, rows) {
        const f = J.node.f, a1 = mv(J.A.R, J.axA), a2 = mv(J.B.R, J.axB);
        pointRows(J, h, rows); perpRow(J, a1, a2, h, rows);
        J.th = twist(J, a1); limitRows(J, a1, J.th, f.minAngle1, f.maxAngle1, f.stop1Bounce, Math.min(1, f.stop1ErrorCorrection), rows, h);
        motorRow(J, a1, f.desiredAngularVelocity1, f.maxTorque1, h, rows); motorRow(J, a2, f.desiredAngularVelocity2, f.maxTorque2, h, rows);
      },
      out(J, h) { const th = J.th || 0, rate = J.prevTh === undefined ? 0 : (th - J.prevTh) / h; J.prevTh = th; return { body1AnchorPoint: J.pa, body2AnchorPoint: J.pb, body1Axis: mv(J.A.R, J.axA), body2Axis: mv(J.B.R, J.axB), hinge1Angle: th, hinge1AngleRate: rate, hinge2Angle: 0, hinge2AngleRate: dot(sub(J.B.w, J.A.w), mv(J.B.R, J.axB)) }; },
    },
    UniversalJoint: {                  // the anchors meet and the two axes stay at 90 degrees: a cardan joint
      rows(J, h, rows) { pointRows(J, h, rows); perpRow(J, mv(J.A.R, J.axA), mv(J.B.R, J.axB), h, rows); },
      out(J) { return { body1AnchorPoint: J.pa, body2AnchorPoint: J.pb, body1Axis: mv(J.A.R, J.axA), body2Axis: mv(J.B.R, J.axB) }; },
    },
    SliderJoint: {                     // body B slides along an axis fixed in body A; rotation is locked; separation is measured along the axis between the two body origins, as X_ITE's Bullet slider does
      rows(J, h, rows) {
        const f = J.node.f, A = J.A, B = J.B, ax = mv(A.R, J.axA), d = sub(B.x, A.x), pl = mv(A.R, J.d0), [n1, n2] = perp(ax);
        for (const n of [n1, n2]) { const e = dot(sub(d, pl), n) - dot(mul(ax, dot(sub(d, pl), ax)), n); rows.push(row(A, B, mul(n, -1), Z3, n, Z3, -JERP * dot(sub(d, pl), n) / h)); }
        lockRotation(J, h, rows);
        const s = dot(d, ax); J.sep = s;
        if (s < f.minSeparation) rows.push(row(A, B, mul(ax, -1), Z3, ax, Z3, Math.min(1, f.stopErrorCorrection) * (f.minSeparation - s) / h, 0, Infinity));
        else if (s > f.maxSeparation) rows.push(row(A, B, ax, Z3, mul(ax, -1), Z3, Math.min(1, f.stopErrorCorrection) * (s - f.maxSeparation) / h, 0, Infinity));
        if (f.sliderForce) { const F = mul(ax, f.sliderForce * h); if (B.invMass) B.v = add(B.v, mul(F, B.invMass)); if (A.invMass) A.v = sub(A.v, mul(F, A.invMass)); }
      },
      out(J, h) { const s = J.sep || 0, rate = J.prevSep === undefined ? 0 : (s - J.prevSep) / h; J.prevSep = s; return { separation: s, separationRate: rate }; },
    },
    MotorJoint: {                      // user torques: axisNTorque about motorNAxis (fixed in body 1) on body 2, the opposite on body 1; the angles are the twist of body 2 about each axis
      rows(J, h, rows) {
        const f = J.node.f, n = Math.max(0, Math.min(3, f.enabledAxes | 0)), T = [f.axis1Torque, f.axis2Torque, f.axis3Torque], X = [f.motor1Axis, f.motor2Axis, f.motor3Axis];
        for (let i = 0; i < 3; i++) {
          const a = norm(mv(J.A.R, norm(X[i]))); J.angles ||= [0, 0, 0]; J.lastTh3 ||= [undefined, undefined, undefined];
          J.lastTh = J.lastTh3[i]; J.angles[i] = twist(J, a); J.lastTh3[i] = J.lastTh;
          if (i < n && T[i]) { const t = mul(a, T[i] * h); if (J.B.invMass) J.B.w = add(J.B.w, mv(J.B.iw, t)); if (J.A.invMass) J.A.w = sub(J.A.w, mv(J.A.iw, t)); }
        }
      },
      out(J, h) { const a = J.angles || [0, 0, 0], p = J.prevAng || a, r = a.map((x, i) => (x - p[i]) / h); J.prevAng = a.slice(); return { motor1Angle: a[0], motor2Angle: a[1], motor3Angle: a[2], motor1AngleRate: r[0], motor2AngleRate: r[1], motor3AngleRate: r[2] }; },
    },
  };
  const makeJoint = (st, node) => {
    const kind = JOINT_KINDS[node.type]; if (!kind) return null;
    const A = st.bodies.find((b) => b.node === node.f.body1), B = st.bodies.find((b) => b.node === node.f.body2); if (!A || !B) return null;
    prepare(A); prepare(B);
    const f = node.f, anchor = f.anchorPoint || [0, 0, 0], ax1 = f.axis || f.axis1 || [1, 0, 0], ax2 = f.axis || f.axis2 || [1, 0, 0];
    const J = { node, kind, A, B, pa: mtv(A.R, sub(anchor, A.x)), pb: mtv(B.R, sub(anchor, B.x)), axA: mtv(A.R, norm(ax1)), axB: mtv(B.R, norm(node.type === 'DoubleAxisHingeJoint' || node.type === 'UniversalJoint' ? ax2 : ax1)),
      qrel0: qmul(qconj(A.q), B.q), d0: mtv(A.R, sub(B.x, A.x)), last: null };
    if (node.type === 'SliderJoint') { J.axA = mtv(A.R, norm(f.axis)); J.axB = mtv(B.R, norm(f.axis)); }
    if (node.type === 'MotorJoint') { J.pa = Z3; J.pb = Z3; }
    return J;
  };
  const step = (st, h) => {
    const n = st.node, g = n.f.gravity, cn = n.f.collider, col = cn && cn.f.enabled !== false ? cn : null, ap = col ? col.f.appliedParameters || [] : [];
    // as in X3D 4.0 and X_ITE: the CollisionCollection only supplies what appliedParameters names (BOUNCE by default, friction only with FRICTION_COEFFICIENT-2); without it bodies still collide, with the engine's own friction 0.5 and no bounce
    const mu = col && (ap.includes('FRICTION_COEFFICIENT-2') || ap.includes('FRICTION_COEFFICIENT_2')) ? col.f.frictionCoefficients[0] : 0.5, bounce = col && ap.includes('BOUNCE') ? col.f.bounce : 0, minB = col ? col.f.minBounceSpeed : 0;
    const cap = n.f.maxCorrectionSpeed, erp = Math.min(1, Math.max(0, n.f.errorCorrection));
    for (const B of st.bodies) {
      if (B.invMass && B.node.f.enabled !== false) {
        const f = B.node.f; let F = [0, 0, 0], T = [0, 0, 0]; for (const k of f.forces || []) F = add(F, k); for (const k of f.torques || []) T = add(T, k);
        B.v = add(B.v, add(f.useGlobalGravity === false ? [0, 0, 0] : mul(g, h), mul(F, h * B.invMass))); B.w = add(B.w, mv(B.iw || B.invIb, mul(T, h)));
        const dl = Math.pow(1 - Math.min(0.999, f.linearDampingFactor), h), da = Math.pow(1 - Math.min(0.999, f.angularDampingFactor), h); B.v = mul(B.v, dl); B.w = mul(B.w, da);
      }
    }
    for (const B of st.all) prepare(B);
    const cs = [];
    {
      const L = st.all;
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        const A = L[i], B = L[j]; if (!A.invMass && !B.invMass) continue; if (A.node && A.node.f.enabled === false && B.node && B.node.f.enabled === false) continue;
        for (const sa of A.shapes) for (const sb of B.shapes) {
          if (len(sub(sa.wp, sb.wp)) > sa.rad + sb.rad) continue;
          const k0 = cs.length;
          if (sa.kind === 'sphere' && sb.kind === 'sphere') sphereSphere(A, sa, B, sb, cs);
          else if (sa.kind === 'sphere') sphereBox(A, sa, B, sb, cs, false); else if (sb.kind === 'sphere') sphereBox(B, sb, A, sa, cs, true);
          else boxBox(A, sa, B, sb, cs);
          for (let k = k0; k < cs.length; k++) { cs[k].ga = sa.root; cs[k].gb = sb.root; cs[k].ba = A; cs[k].bb = B; }     // the pair of top-level collidables and bodies of this contact (a, b may be swapped, these follow sa, sb)
        }
      }
    }
    for (const c of cs) {                                 // set up each contact
      c.ra = sub(c.p, c.a.x); c.rb = sub(c.p, c.b.x);
      const t1 = Math.abs(c.n[1]) < 0.9 ? norm(cross(c.n, [0, 1, 0])) : norm(cross(c.n, [1, 0, 0])); c.t1 = t1; c.t2 = cross(c.n, t1);
      const em = (d) => { const ra = cross(c.ra, d), rb = cross(c.rb, d); const k = c.a.invMass + c.b.invMass + dot(ra, mv(c.a.iw, ra)) + dot(rb, mv(c.b.iw, rb)); return k > 0 ? 1 / k : 0; };
      c.mn = em(c.n); c.m1 = em(t1); c.m2 = em(c.t2); c.jn = 0; c.j1 = 0; c.j2 = 0;
      const vn = dot(sub(velAt(c.b, c.rb), velAt(c.a, c.ra)), c.n);
      c.bounceV = vn < -Math.max(minB, 1e-9) && bounce > 0 ? -bounce * vn : 0;
      let bias = erp * Math.max(0, c.depth - 0.005) / h; if (cap >= 0) bias = Math.min(bias, cap); c.bias = bias;
    }
    const jrows = []; for (const J of st.joints) J.kind.rows(J, h, jrows); for (const r of jrows) prepRow(r);
    const its = Math.max(1, n.f.iterations | 0);
    for (let it = 0; it < its; it++) { for (const r of jrows) solveRow(r); for (const c of cs) {
      let vr = sub(velAt(c.b, c.rb), velAt(c.a, c.ra)), vn = dot(vr, c.n);
      let dj = c.mn * (-(vn) + Math.max(c.bounceV, c.bias)), nj = Math.max(0, c.jn + dj); dj = nj - c.jn; c.jn = nj; const Jn = mul(c.n, dj); applyImpulse(c.a, mul(Jn, -1), c.ra); applyImpulse(c.b, Jn, c.rb);
      if (mu > 0) for (const [t, m, k] of [[c.t1, c.m1, 'j1'], [c.t2, c.m2, 'j2']]) {
        vr = sub(velAt(c.b, c.rb), velAt(c.a, c.ra)); const lim = mu * c.jn; let d = -m * dot(vr, t); const nv = Math.max(-lim, Math.min(lim, c[k] + d)); d = nv - c[k]; c[k] = nv; const J = mul(t, d); applyImpulse(c.a, mul(J, -1), c.ra); applyImpulse(c.b, J, c.rb);
      }
    } }
    for (const B of st.bodies) if (B.invMass && B.node.f.enabled !== false) { B.x = add(B.x, mul(B.v, h)); const dq = qmul([B.w[0] * h * 0.5, B.w[1] * h * 0.5, B.w[2] * h * 0.5, 0], B.q); B.q = qnorm([B.q[0] + dq[0], B.q[1] + dq[1], B.q[2] + dq[2], B.q[3] + dq[3]]); }
    st.contacts = cs.length; st.last = cs;      // the contacts of the last sub-step: what a CollisionSensor reads
  };
  const build = (n) => {
    const st = { node: n, bodies: [], all: [], t: null, acc: 0, contacts: 0 };
    for (const rb of n.f.bodies || []) { if (!rb || rb.type !== 'RigidBody') continue; const B = buildBody(rb); st.bodies.push(B); st.all.push(B); }
    st.joints = []; for (const j of n.f.joints || []) { const J = j && makeJoint(st, j); if (J) st.joints.push(J); }
    return st;
  };
  /* a joint raises the outputs named in forceOutput (ALL for every one; the default NONE raises none) when they change */
  const jointOutputs = (st, dt) => {
    for (const J of st.joints) {
      const fo = J.node.f.forceOutput || []; if (!fo.length || (fo.length === 1 && fo[0] === 'NONE')) continue;
      const o = J.kind.out(J, Math.max(dt, 1e-6)), names = fo.includes('ALL') ? Object.keys(o) : fo.filter((k) => k in o);
      for (const k of names) { const v = o[k], old = J.node.f[k]; const ch = Array.isArray(v) ? !(Array.isArray(old) && same(old, v)) : Math.abs((old || 0) - v) > 1e-9; if (ch) { J.node.f[k] = v; events.emit(J.node, k, v); } }
    }
  };
  const same = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-12);
  const tick = (n, now) => {
    if (n.f.enabled === false) { if (n._ph) n._ph.t = null; return; }
    const st = (n._ph ||= build(n));
    for (const B of st.bodies) {                           // a page that set position, orientation or a velocity gets its value taken up
      const f = B.node.f, o = B.out; if (!o) continue;
      if (f.position !== o.position) B.x = f.position.slice(); if (f.orientation !== o.orientation) B.q = fromAA(f.orientation); if (f.linearVelocity !== o.linearVelocity) B.v = f.linearVelocity.slice(); if (f.angularVelocity !== o.angularVelocity) B.w = f.angularVelocity.slice();
    }
    if (st.t === null) { st.t = now; return; }
    st.acc += Math.min(0.5, Math.max(0, now - st.t)); st.t = now;
    const dtT = now - (st.lastOut ?? now); let ran = false; while (st.acc >= H) { (st.engine?.step || step)(st, H); st.acc -= H; ran = true; }
    if (!ran) return;
    st.lastOut = now; jointOutputs(st, dtT);
    for (const B of st.bodies) {
      if (!B.invMass) continue; const f = B.node.f, o = B.out || {}, pos = B.x.slice(), ori = toAA(B.q), lv = B.v.slice(), av = B.w.slice();
      B.out = { position: pos, orientation: ori, linearVelocity: lv, angularVelocity: av };
      if (!o.position || !same(o.position, pos)) { f.position = pos; events.emit(B.node, 'position', pos); }
      if (!o.orientation || !same(o.orientation, ori)) { f.orientation = ori; events.emit(B.node, 'orientation', ori); }
      if (!o.linearVelocity || !same(o.linearVelocity, lv)) { f.linearVelocity = lv; events.emit(B.node, 'linearVelocity', lv); }
      if (!o.angularVelocity || !same(o.angularVelocity, av)) { f.angularVelocity = av; events.emit(B.node, 'angularVelocity', av); }
      B.out = { position: f.position, orientation: f.orientation, linearVelocity: f.linearVelocity, angularVelocity: f.angularVelocity };
    }
  };
  /* the collidables a collider lists, nested CollisionSpaces flattened (anything else is skipped, a space met twice is walked once) */
  const flatten = (list, out = [], seen = new Set()) => {
    for (const c of list || []) {
      if (!c || seen.has(c)) continue; seen.add(c);
      if (c.type === 'CollisionSpace') flatten(c.f.collidables, out, seen); else if (c.type === 'CollidableShape' || c.type === 'CollidableOffset') out.push(c);
    }
    return out;
  };
  return { tick, build, step, toAA, fromAA, flatten };
})();

/* ScalarChaser (Followers level 1): ScalarChaser generates a series of single floating-point values that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ScalarChaser', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    duration: ['SFTime', INIT, 1],
    initialDestination: ['SFFloat', INIT, 0],
    initialValue: ['SFFloat', INIT, 0],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    set_destination: ['SFFloat', IN, 0],
    set_value: ['SFFloat', IN, 0],
    value_changed: ['SFFloat', OUT, 0],
  },
  ...BR.chaserSpec(BR.T1),     // Followers: 60-stage chaser, cosine step response over `duration`
});

/* ScalarDamper (Followers level 1): ScalarDamper generates a series of floating-point values that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ScalarDamper', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    initialDestination: ['SFFloat', INIT, 0],
    initialValue: ['SFFloat', INIT, 0],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    order: ['SFInt32', INIT, 3],
    set_destination: ['SFFloat', IN, 0],
    set_value: ['SFFloat', IN, 0],
    tau: ['SFTime', IO, 0.3],
    tolerance: ['SFFloat', IO, -1],
    value_changed: ['SFFloat', OUT, 0],
  },
  ...BR.damperSpec(BR.T1),     // Followers: `order` cascaded exponential filters, time constant `tau`, stops within `tolerance` (default 1e-4)
});

/* ScreenFontStyle (Layout level 2): ScreenFontStyle is an X3DFontStyleNode defines the size, family, justification, and other styles used within a screen layout.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ScreenFontStyle', {
  component: 'Layout', level: 2,
  container: 'fontStyle',
  defs: {
    family: ['MFString', IO, ['SERIF']],              // defaults as in X_ITE 16.6.0
    horizontal: ['SFBool', IO, true],
    justify: ['MFString', IO, ['BEGIN']],
    language: ['SFString', IO, ""],
    leftToRight: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    pointSize: ['SFFloat', IO, 12.0],
    spacing: ['SFFloat', IO, 1.0],
    style: ['SFString', IO, "PLAIN"],
    topToBottom: ['SFBool', IO, true],
  },
  /* Fields only. The body draws a Text through its own font path (FontStyle: family, style, size, justify), where this node's fields are not read; the point size in pixels is the missing part
     (gap, and the text is not drawn in screen pixels). */
  build() { return null; },
});

/* ScreenGroup (Layout level 2): ScreenGroup is a Grouping node that can contain most nodes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ScreenGroup', {
  component: 'Layout', level: 2,
  container: 'children',
  defs: {
    addChildren: ['MFNode', IN, []],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    children: ['MFNode', IO, []],
    metadata: ['SFNode', IO, null],
    removeChildren: ['MFNode', IN, []],
    visible: ['SFBool', IO, true],
  },
  /* The children are drawn in screen pixels: one unit of the group is one pixel of the canvas, at the place where the group's origin is. The group keeps the rotation of its place in the world (its
     axes are normalised, so a scale above it changes nothing) and the pixel size is set from the depth of its origin (BR.layout.placeScreen in LayoutGroup.js, the arithmetic of X_ITE's
     getScreenScaleMatrix without the snap to whole pixels, which X_ITE does not use for ScreenGroup either). A move of the group in depth never changes how large the children look. */
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  build(body, n, parent, chain) { const r = body.buildGroup(n, parent, chain); BR.layout.add(body, { n, tn: r.tn, chain: r.chain, screen: true }); return r; },
  changed(body, n, field) {
    const r = body.rec.get(n.id); if (!r) return;
    if (field === 'children') body.rebuildGroup(n); else if (field === 'visible') r.tn.setEnabled(n.f.visible !== false);
  },
});

/* Script (Scripting level 1): Script contains author-programmed event behaviors for a scene.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Script', {
  component: 'Scripting', level: 1,
  container: 'children',
  defs: {
    autoRefresh: ['SFTime', IO, 0],
    autoRefreshTimeLimit: ['SFTime', IO, 3600],
    description: ['SFString', IO, ""],
    directOutput: ['SFBool', INIT, false],
    field: ['MFNode', IO, []],
    load: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    mustEvaluate: ['SFBool', INIT, false],
    sourceCode: ['SFString', IO, ""],
    url: ['MFString', IO, []],
  },
  // Scripting: the scene's ECMAScript. OFF unless the page sets R.bridge.allowScripts = true, because it runs code that comes with the scene, with the page's own rights.
  // <field> children declare the script's own fields; the source is the CDATA text (or sourceCode, or an "ecmascript:" url). The source runs in a scope where every field is a
  // variable: reading gives the current value, assigning an output (or inputOutput) field sends it when the handler returns. A function named like an inputOnly field (or set_name for an
  // inputOutput field) is called with (value, timestamp); initialize() runs once after load, eventsProcessed() after each batch. SFVec2f/3f/4f, SFColor and SFRotation are plain objects
  // (x y z, r g b, x y z angle) with the common vector methods; MF fields are arrays. Browser has println, print, getName, getVersion, getCurrentTime. Gaps: shutdown(), node-valued
  // fields, directOutput, external script files, the rest of the classic object methods.
  init(n) {
    if (!R.bridge.allowScripts) { n._off = true; return; }
    const fd = R.fdefsOf(n), custom = Object.keys(fd).filter((k) => !DEFS.Script[k]);
    let src = (n.f.sourceCode || '').trim();
    if (!src) { const u = (n.f.url || []).find((x) => /^\s*(ecmascript|javascript):/i.test(x)); if (u) src = u; }
    src = src.replace(/^\s*(ecmascript|javascript):/i, '');
    if (!src) return;
    const T = (type) => type.replace(/^MF/, 'SF'), isMF = (type) => type.startsWith('MF');
    const toJS = (type, v) => isMF(type) ? Array.from(typeof v[0] === 'number' ? chunkFor(T(type), v) : v || []).map((e) => toJS(T(type), e)) : one(type, v);
    const chunkFor = (t, v) => { const k = { SFVec2f: 2, SFVec3f: 3, SFVec4f: 4, SFColor: 3, SFRotation: 4 }[t]; if (!k) return Array.from(v); const o = []; for (let i = 0; i + k <= v.length; i += k) o.push(Array.from(v.slice(i, i + k))); return o; };
    const one = (type, v) => { switch (type) { case 'SFVec2f': return new SFVec2f(v[0], v[1]); case 'SFVec3f': return new SFVec3f(v[0], v[1], v[2]); case 'SFVec4f': return new SFVec4f(v[0], v[1], v[2], v[3]); case 'SFColor': return new SFColor(v[0], v[1], v[2]); case 'SFRotation': return new SFRotation(v[0], v[1], v[2], v[3]); default: return v; } };
    const arr = (type, v) => { switch (type) { case 'SFVec2f': return [v.x ?? v[0], v.y ?? v[1]]; case 'SFVec3f': return [v.x ?? v[0], v.y ?? v[1], v.z ?? v[2]]; case 'SFVec4f': return [v.x ?? v[0], v.y ?? v[1], v.z ?? v[2], v.w ?? v[3]]; case 'SFColor': return [v.r ?? v[0], v.g ?? v[1], v.b ?? v[2]]; case 'SFRotation': return [v.x ?? v[0], v.y ?? v[1], v.z ?? v[2], v.angle ?? v[3]]; default: return v; } };
    const fromJS = (type, v) => isMF(type) ? Array.from(v || []).map((e) => arr(T(type), e)) : arr(type, v);
    const cur = {}, pending = new Map(), now = () => (events.ts !== undefined ? events.ts : performance.timeOrigin / 1000 + performance.now() / 1000);
    const Browser = { name: 'x3d.webgpu bridge', version: '1', getName: () => 'x3d.webgpu bridge', getVersion: () => '1', getCurrentTime: now, println: (...a) => console.log(...a), print: (...a) => console.log(...a) };
    const scope = new Proxy({}, {
      has: (t, k) => typeof k === 'string' && (custom.includes(k) || k === 'Browser' || k in CTORS),
      get: (t, k) => { if (k === Symbol.unscopables) return undefined; if (k === 'Browser') return Browser; if (k in CTORS) return CTORS[k]; return k in cur ? cur[k] : toJS(fd[k][0], n.f[k]); },
      set: (t, k, v) => { const [type, acc] = fd[k]; cur[k] = v; if (acc === OUT || acc === IO) pending.set(k, fromJS(type, v)); else n.f[k] = fromJS(type, v); return true; },
    });
    const names = ['initialize', 'eventsProcessed', ...custom.flatMap((k) => [k, 'set_' + k])].filter((k) => /^[A-Za-z_$][\w$]*$/.test(k));
    let h;
    try { h = new Function('S', 'with (S) {\n' + src + '\n}\nreturn {' + names.map((k) => JSON.stringify(k) + ': typeof ' + k + " === 'function' ? " + k + ' : null').join(',') + '};')(scope); }
    catch (e) { n._err = String(e); console.warn('Script ' + (n.def || '') + ': ' + e); return; }
    const flush = (fire) => { for (const [k, v] of pending) { delete cur[k]; if (fire) BR.fire(n, k, v); else { n.f[k] = v; events.emit(n, k, v); } } pending.clear(); };
    const call = (fn, args, fire) => { try { fn.apply(null, args); } catch (e) { n._err = String(e); console.warn('Script ' + (n.def || '') + ': ' + e); } flush(fire); };
    n._script = { h, call, cur, toJS, fd };
    setTimeout(() => { if (h.initialize) call(h.initialize, [], true); }, 0);
  },
  receive(n, field, v) {
    const S = n._script; if (!S) return n._off ? true : false;
    const fd = S.fd[field]; if (!fd || DEFS.Script[field]) return false;
    n.f[field] = clone(v); delete S.cur[field];
    const fn = S.h[field] || S.h['set_' + field], t = events.ts;
    if (fn) S.call(fn, [S.toJS(fd[0], v), t], false);
    if (S.h.eventsProcessed) S.call(S.h.eventsProcessed, [t], false);
    return true;
  },
});

// the script's value types: plain objects with the usual vector methods
class SFVec2f { constructor(x = 0, y = 0) { this.x = x; this.y = y; } add(o) { return new SFVec2f(this.x + o.x, this.y + o.y); } subtract(o) { return new SFVec2f(this.x - o.x, this.y - o.y); } multiply(k) { return new SFVec2f(this.x * k, this.y * k); } divide(k) { return new SFVec2f(this.x / k, this.y / k); } negate() { return new SFVec2f(-this.x, -this.y); } dot(o) { return this.x * o.x + this.y * o.y; } length() { return Math.hypot(this.x, this.y); } normalize() { const l = this.length() || 1; return new SFVec2f(this.x / l, this.y / l); } toString() { return this.x + ' ' + this.y; } }
class SFVec3f { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } add(o) { return new SFVec3f(this.x + o.x, this.y + o.y, this.z + o.z); } subtract(o) { return new SFVec3f(this.x - o.x, this.y - o.y, this.z - o.z); } multiply(k) { return new SFVec3f(this.x * k, this.y * k, this.z * k); } divide(k) { return new SFVec3f(this.x / k, this.y / k, this.z / k); } negate() { return new SFVec3f(-this.x, -this.y, -this.z); } dot(o) { return this.x * o.x + this.y * o.y + this.z * o.z; } cross(o) { return new SFVec3f(this.y * o.z - this.z * o.y, this.z * o.x - this.x * o.z, this.x * o.y - this.y * o.x); } length() { return Math.hypot(this.x, this.y, this.z); } normalize() { const l = this.length() || 1; return new SFVec3f(this.x / l, this.y / l, this.z / l); } toString() { return this.x + ' ' + this.y + ' ' + this.z; } }
class SFVec4f { constructor(x = 0, y = 0, z = 0, w = 0) { this.x = x; this.y = y; this.z = z; this.w = w; } toString() { return [this.x, this.y, this.z, this.w].join(' '); } }
class SFColor { constructor(r = 0, g = 0, b = 0) { this.r = r; this.g = g; this.b = b; } toString() { return this.r + ' ' + this.g + ' ' + this.b; } }
class SFRotation { constructor(x = 0, y = 0, z = 1, angle = 0) { this.x = x; this.y = y; this.z = z; this.angle = angle; } toString() { return [this.x, this.y, this.z, this.angle].join(' '); } }
const CTORS = { SFVec2f, SFVec3f, SFVec4f, SFColor, SFRotation, MFFloat: (...a) => a, MFInt32: (...a) => a, MFString: (...a) => a, MFVec3f: (...a) => a, MFVec2f: (...a) => a, MFColor: (...a) => a, MFRotation: (...a) => a };
// the script field declarations and source text come from the XML: <field name type accessType value/> children and the CDATA body
{
  const _pn = parseNode;
  parseNode = function (el, ctx) {
    const r = _pn(el, ctx);
    if (el.nodeName !== 'Script' || !r || el.getAttribute('USE')) return r;
    const node = r.node; node.fdefs = { ...DEFS.Script };
    for (const c of el.children) {
      if (c.nodeName !== 'field') continue;
      const name = c.getAttribute('name'), type = c.getAttribute('type'), acc = ACCESS[c.getAttribute('accessType')];
      if (!name || !type || !acc || /Node$/.test(type) || !PARSE[type]) { ctx.warnings.push(`Script ${node.def || ''}: field ${name || '?'} (${type}) is not supported here; ignored.`); continue; }
      node.fdefs[name] = [type, acc, null];
      const v = c.getAttribute('value');
      node.f[name] = v != null ? PARSE[type](v) : PARSE[type](type.startsWith('MF') ? '' : type === 'SFBool' ? 'false' : type === 'SFString' ? '' : '0');
    }
    if (!node.f.sourceCode) { const t = Array.from(el.childNodes).filter((x) => x.nodeType === 3 || x.nodeType === 4).map((x) => x.nodeValue).join('').trim(); if (t) node.f.sourceCode = t; }
    return r;
  };
}

/* SegmentedVolumeData (VolumeRendering level 2): SegmentedVolumeData displays a segmented voxel dataset with different RenderStyle nodes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('SegmentedVolumeData', {
  component: 'VolumeRendering', level: 2,
  container: 'children',
  defs: {
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    dimensions: ['SFVec3f', IO, [1, 1, 1]],
    metadata: ['SFNode', IO, null],
    renderStyle: ['MFNode', IO, []],
    segmentEnabled: ['MFBool', IO, []],
    segmentIdentifiers: ['SFNode', IO, null],
    visible: ['SFBool', IO, true],
    voxels: ['SFNode', IO, null],
  },
  build(body, n, parent, chain) { return BR.volr.build(body, n, parent, chain); },
  changed(body, n, field) { BR.volr.changed(body, n, field); },
});

/* ShadedVolumeStyle (VolumeRendering level 3): All fields fully supported except shadows supported with at least Phong shading at level 3. All fields fully supported with at least Phong shading and Henyey-Gr
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ShadedVolumeStyle', {
  component: 'VolumeRendering', level: 3,
  container: 'renderStyle',
  defs: {
    enabled: ['SFBool', IO, true],
    lighting: ['SFBool', IO, false],
    material: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    phaseFunction: ['SFString', INIT, "Henyey-Greenstein"],
    shadows: ['SFBool', IO, false],
    surfaceNormals: ['SFNode', IO, null],
  },
  changed(body, n) { BR.volr.touch(body, n); },
});

/* X_ITE 16.6.0: the normal is the negative gradient of the voxel red channel (one voxel on each side), lighting is OFF by default (the sample keeps its colour), and with lighting on the colour is
   diffuse (the voxel colour, or the Material's diffuseColor) times N dot L plus specular, summed over the lights, plus emissiveColor once per light. No lights means black. shadows and
   phaseFunction are read and not used (X_ITE does not use them either); attenuation, radius and spot cones are not applied (gap). */
(BR.volr ||= { styles: {} }).styles.ShadedVolumeStyle = (n, C) => {
  if (n.f.enabled === false) return null;
  const id = C.id, m = n.f.material, mf = m ? m.f : null, g = (k, d) => (mf && mf[k] !== undefined ? mf[k] : d);
  const df = g('diffuseColor', [0.8, 0.8, 0.8]), sp = g('specularColor', [0, 0, 0]), em = g('emissiveColor', [0, 0, 0]), shin = g('shininess', 0.2), tr = g('transparency', 0), amb = g('ambientIntensity', 0.2);
  const sn = n.f.surfaceNormals && BR.volr.is3D(n.f.surfaceNormals) ? C.tex('sn_' + id, n.f.surfaceNormals, 3) : null;
  let b;
  if (!n.f.lighting) b = m ? `return vec4f(${C.v3(df)}, c0.a * ${C.fl(1 - tr)});` : 'return c0;';
  else b = `var col = vec4f(0.0);
  var df = ${m ? C.v3(df) : 'c0.rgb'};
  col.a = ${m ? `c0.a * ${C.fl(1 - tr)}` : 'c0.a'};
  let N = sn.xyz;
  let V = normalize(-vp);
  for (var i = 0u; i < 4u; i++) {
    let Lt = lightAt(i);
    if (Lt.w < 0.5) { continue; }
    var L = Lt.xyz;
    if (Lt.w > 1.5) { L = normalize(Lt.xyz - vp); }
    let H = normalize(L + V);
    let dif = df * max(dot(N, L), 0.0);
    var sf = 1.0;
    ${shin > 0 ? `sf = pow(max(dot(N, H), 0.0), ${C.fl(shin * 128)});` : ''}
    col = vec4f(col.rgb + lightCol(i) * (dif + ${C.v3(sp)} * sf) + ${C.v3(em)}, col.a);
  }
  return col;`;
  return { name: 'st_' + id, lights: !!n.f.lighting, lib: [], fn: `${C.normalFn(id, sn)}\nfn st_${id}(c0: vec4f, tc: vec3f, vp: vec3f) -> vec4f {\n  let sn = nrm_${id}(tc);\n  if (sn.w == 0.0) { return vec4f(0.0); }\n  ${b}\n}` };
};

/* ShaderProgram (Shaders level 1): ShaderProgram defines a single vertex or fragment program of a ProgramShader.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ShaderProgram', {
  component: 'Shaders', level: 1,
  container: 'programs',
  defs: {
    autoRefresh: ['SFTime', IO, 0],
    autoRefreshTimeLimit: ['SFTime', IO, 3600],
    description: ['SFString', IO, ""],
    field: ['MFNode', IO, []],
    load: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    type: ['SFString', INIT, "VERTEX"],
    url: ['MFString', IO, []],
  },
  /* "Not supported" in X_ITE 16.6.0 (it has no sourceCode field either: the 4.0 UOM lists one, the XSD does not accept it as an attribute). A holder here too: the program is kept and never run,
     the ProgramShader that holds it never becomes valid. */
  build() { return null; },
});

/* SignalPdu (DIS level 1): SignalPdu is a networked Protocol Data Unit (PDU) information node that communicates the transmission of voice, audio or other data modeled in a simulation.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('SignalPdu', {
  component: 'DIS', level: 1,
  container: 'children',
  defs: {
    address: ['SFString', IO, "localhost"],
    applicationID: ['SFInt32', IO, 0],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    data: ['MFInt32', IO, []],
    dataLength: ['SFInt32', IO, 0],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    encodingScheme: ['SFInt32', IO, 0],
    entityID: ['SFInt32', IO, 0],
    geoCoords: ['SFVec3d', IO, [0, 0, 0]],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    isActive: ['SFBool', OUT, false],
    isNetworkReader: ['SFBool', OUT, false],
    isNetworkWriter: ['SFBool', OUT, false],
    isRtpHeaderHeard: ['SFBool', OUT, false],
    isStandAlone: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    multicastRelayHost: ['SFString', IO, ""],
    multicastRelayPort: ['SFInt32', IO, 0],
    networkMode: ['SFString', IO, "standAlone"],
    port: ['SFInt32', IO, 0],
    radioID: ['SFInt32', IO, 0],
    readInterval: ['SFTime', IO, 0.1],
    rtpHeaderExpected: ['SFBool', IO, false],
    sampleRate: ['SFInt32', IO, 0],
    samples: ['SFInt32', IO, 0],
    siteID: ['SFInt32', IO, 0],
    tdlType: ['SFInt32', IO, 0],
    timestamp: ['SFTime', OUT, -1],
    visible: ['SFBool', IO, true],
    whichGeometry: ['SFInt32', IO, 1],
    writeInterval: ['SFTime', IO, 1.0],
  },
  // X_ITE 16.6.0 marks the DIS component as not supported: the node stores its fields and does nothing else. It draws nothing, accepts no children, opens no connection and never fires an output
  // (isActive, isStandAlone, isNetworkReader, isNetworkWriter, isRtpHeaderHeard, timestamp stay at their defaults). The bridge copies that; no build, no events.
});

/* SilhouetteEnhancementVolumeStyle (VolumeRendering level 2): SilhouetteEnhancementVolumeStyle specifies that volumetric data is rendered with silhouette enhancement.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('SilhouetteEnhancementVolumeStyle', {
  component: 'VolumeRendering', level: 2,
  container: 'renderStyle',
  defs: {
    enabled: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    silhouetteBoundaryOpacity: ['SFFloat', IO, 0],
    silhouetteRetainedOpacity: ['SFFloat', IO, 1],
    silhouetteSharpness: ['SFFloat', IO, 0.5],
    surfaceNormals: ['SFNode', IO, null],
  },
  changed(body, n) { BR.volr.touch(body, n); },
});

/* X_ITE 16.6.0: alpha times (silhouetteRetainedOpacity + silhouetteBoundaryOpacity (1 - |N dot normalize(eye to sample)|)^silhouetteSharpness), colour untouched; a sample with no gradient is
   dropped, so a constant volume vanishes whatever the parameters. */
(BR.volr ||= { styles: {} }).styles.SilhouetteEnhancementVolumeStyle = (n, C) => {
  if (n.f.enabled === false) return null;
  const id = C.id, sn = n.f.surfaceNormals && BR.volr.is3D(n.f.surfaceNormals) ? C.tex('sn_' + id, n.f.surfaceNormals, 3) : null;
  return { name: 'st_' + id, fn: `${C.normalFn(id, sn)}
fn st_${id}(c: vec4f, tc: vec3f, vp: vec3f) -> vec4f {
  let sn = nrm_${id}(tc);
  if (sn.w == 0.0) { return vec4f(0.0); }
  return vec4f(c.rgb, c.a * (${C.fl(n.f.silhouetteRetainedOpacity)} + ${C.fl(n.f.silhouetteBoundaryOpacity)} * pow(max(1.0 - abs(dot(sn.xyz, normalize(vp))), 0.0), ${C.fl(n.f.silhouetteSharpness)})));
}` };
};

/* SingleAxisHingeJoint (RigidBodyPhysics level 2): SingleAxisHingeJoint has single axis about which to rotate, similar to a traditional door hinge. Contains two RigidBody nodes (containerField values body1, body
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('SingleAxisHingeJoint', {
  component: 'RigidBodyPhysics', level: 2,
  container: 'joints',
  defs: {
    anchorPoint: ['SFVec3f', IO, [0, 0, 0]],
    angle: ['SFFloat', OUT, 0],
    angleRate: ['SFFloat', OUT, 0],
    axis: ['SFVec3f', IO, [0, 1, 0]],
    body1: ['SFNode', IO, null],
    body1AnchorPoint: ['SFVec3f', OUT, [0, 0, 0]],
    body2: ['SFNode', IO, null],
    body2AnchorPoint: ['SFVec3f', OUT, [0, 0, 0]],
    forceOutput: ['MFString', IO, ["NONE"]],
    maxAngle: ['SFFloat', IO, 3.141592653],
    metadata: ['SFNode', IO, null],
    minAngle: ['SFFloat', IO, -3.141592653],
    stopBounce: ['SFFloat', IO, 0],
    stopErrorCorrection: ['SFFloat', IO, 0.8],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* SliderJoint (RigidBodyPhysics level 2): SliderJoint constrains all movement between body1 and body2 along a single axis. Contains two RigidBody nodes (containerField values body1, body2).
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('SliderJoint', {
  component: 'RigidBodyPhysics', level: 2,
  container: 'joints',
  defs: {
    axis: ['SFVec3f', IO, [0, 1, 0]],
    body1: ['SFNode', IO, null],
    body2: ['SFNode', IO, null],
    forceOutput: ['MFString', IO, ["NONE"]],
    maxSeparation: ['SFFloat', IO, 1],
    metadata: ['SFNode', IO, null],
    minSeparation: ['SFFloat', IO, 0],
    separation: ['SFFloat', OUT, 0],
    separationRate: ['SFFloat', OUT, 0],
    sliderForce: ['SFFloat', IO, 0],
    stopBounce: ['SFFloat', IO, 0],
    stopErrorCorrection: ['SFFloat', IO, 1],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* SpatialSound (Sound level 2): The SpatialSound node controls the 3D spatialization of sound playback by a child AudioClip or MovieTexture node.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('SpatialSound', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    children: ['MFNode', IO, []],
    coneInnerAngle: ['SFFloat', IO, 6.2832],
    coneOuterAngle: ['SFFloat', IO, 6.2832],
    coneOuterGain: ['SFFloat', IO, 0],
    description: ['SFString', IO, ""],
    direction: ['SFVec3f', IO, [0, 0, 1]],
    distanceModel: ['SFString', IO, "INVERSE"],
    dopplerEnabled: ['SFBool', IO, false],
    enabled: ['SFBool', IO, true],
    enableHRTF: ['SFBool', IO, false],
    gain: ['SFFloat', IO, 1],
    intensity: ['SFFloat', IO, 1],
    location: ['SFVec3f', IO, [0, 0, 0]],
    maxDistance: ['SFFloat', IO, 10000],
    metadata: ['SFNode', IO, null],
    priority: ['SFFloat', IO, 0],
    referenceDistance: ['SFFloat', IO, 1],
    rolloffFactor: ['SFFloat', IO, 1],
    spatialize: ['SFBool', INIT, true],
  },
  /* A sound with a place: its children play through a Web Audio panner (equal power, or HRTF with enableHRTF) put at location and pointing along direction, both taken through the node's
     parents and the camera once per frame. intensity (0..1) times gain is the level; the cone angles (radians in the file, degrees in Web Audio, 0..360), coneOuterGain, distanceModel
     (LINEAR, INVERSE, EXPONENTIAL), rolloffFactor, maxDistance and referenceDistance go to the panner. spatialize = FALSE (set at load) bypasses the panner. dopplerEnabled and priority are held
     (Web Audio dropped doppler; there is only one voice per node). */
  init: BR.snd.init,
  receive: BR.snd.receive,
  build(body, n, parent) { BR.snd.space.anchor(body, n, parent); return null; },
});

BR.snd.types.SpatialSound = {
  own: true, dist: { LINEAR: 'linear', INVERSE: 'inverse', EXPONENTIAL: 'exponential' },
  make: (c) => c.createPanner(),
  pose(n) { if (n._anchor) n._anchor.position.set(n.f.location[0], n.f.location[1], n.f.location[2]); },
  place(n, P, dir) {
    const p = n._au && n._au.proc; if (!p) return; const F = dir(n.f.direction[0], n.f.direction[1], n.f.direction[2]);
    p.positionX.value = P.x; p.positionY.value = P.y; p.positionZ.value = P.z; p.orientationX.value = F.x; p.orientationY.value = F.y; p.orientationZ.value = F.z;
  },
  apply(n) {
    const au = n._au, f = n.f, p = au.proc, g = au.in, k = BR.snd.clamp, deg = (r) => r * 180 / Math.PI; if (!p) return;
    BR.snd.types.SpatialSound.pose(n);
    if (!au._set) { au._set = true; g.channelCount = 2; g.channelCountMode = 'explicit'; g.channelInterpretation = 'speakers'; g.connect(p); p.connect(au.out); }
    g.gain.value = k(f.intensity, 0, 1) * f.gain;
    p.coneOuterGain = k(f.coneOuterGain, 0, 1); p.coneInnerAngle = k(deg(f.coneInnerAngle), 0, 360); p.coneOuterAngle = k(deg(f.coneOuterAngle), 0, 360);
    p.distanceModel = BR.snd.types.SpatialSound.dist[f.distanceModel] || 'inverse';
    p.rolloffFactor = p.distanceModel === 'linear' ? Math.min(Math.max(f.rolloffFactor, 0), 1) : Math.max(f.rolloffFactor, 0);
    try { p.maxDistance = Math.max(f.maxDistance, 0); } catch (e) { /* Web Audio wants a maximum above 0: the old one stays */ }
    p.refDistance = Math.max(f.referenceDistance, 0); p.panningModel = f.enableHRTF ? 'HRTF' : 'equalpower';
    const on = f.enabled !== false, off = (a, b) => { try { a.disconnect(b); } catch (e) { /* it was not connected */ } };     // only its own routes: whatever else listens to these nodes stays connected
    au.out.gain.value = on ? 1 : 0;     // a disabled node is silent at its output, not only at the speakers (so a listener on the node, as in X_ITE, hears nothing either)
    off(au.out, au.c.destination); if (on) au.out.connect(au.c.destination);
    off(g, au.c.destination); off(g, p); if (f.spatialize === false) { if (on) g.connect(au.c.destination); } else g.connect(p);
  },
};

/* SphereSensor (PointingDeviceSensor level 1): SphereSensor converts pointing device motion into a spherical rotation about the origin of the local coordinate system.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('SphereSensor', {
  component: 'PointingDeviceSensor', level: 1,
  container: 'children',
  defs: {
    autoOffset: ['SFBool', IO, true],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    isActive: ['SFBool', OUT, false],
    isOver: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    offset: ['SFRotation', IO, [0, 1, 0, 0]],
    rotation_changed: ['SFRotation', OUT, [0, 0, 0, 0]],
    trackPoint_changed: ['SFVec3f', OUT, [0, 0, 0]],
  },
  // PointingDeviceSensor, the arithmetic of X_ITE 16.6.0 (compared numerically, trackPoint_changed included). The sphere is about the sensor's origin through the press point; the point is
  // the near hit of the pointer ray (the far one when the press was on the far half). A ray that misses the sphere goes through the screen-aligned plane at the last point and is carried
  // back onto the sphere (a point on the silhouette, then one turned behind it), so the ball keeps turning past the rim. rotation = offset * (press point -> track point); the press
  // raises trackPoint_changed (the press point) and rotation_changed (= offset). autoOffset keeps the result as the next offset.
  dragStart(n, c) {
    const hp = c.hit.slice();
    n._d = { hp, r: BR.geo.len(hp) || 1, behind: BR.geo.dot(c.cam.back, hp) < 0, zp: [0, 0, 0], off: BR.q.fromRot(n.f.offset), rot: n.f.offset.slice() };
    BR.fire(n, 'isActive', true); BR.fire(n, 'trackPoint_changed', hp); BR.fire(n, 'rotation_changed', n.f.offset.slice());
  },
  dragMove(n, c) {
    const d = n._d, G = BR.geo, o = c.o, dir = G.norm(c.d), back = c.cam.back;
    const hits = (p, u) => { const b = 2 * G.dot(p, u), cc = G.dot(p, p) - d.r * d.r, core = b * b - 4 * cc; if (core < 0) return null; const sq = Math.sqrt(core), t1 = (-b - sq) / 2, t2 = (-b + sq) / 2; return [G.at(p, u, Math.min(t1, t2)), G.at(p, u, Math.max(t1, t2))]; };
    const h = hits(o, dir); let tp;
    if (h) { tp = d.behind ? h[1] : h[0]; d.zp = tp; }
    else {
      const tg = G.rayPlane(o, dir, d.zp, back); if (!tg) return;
      const near = (p) => hits(p, G.norm(G.scale(p, -1)));
      const a = near(tg); if (!a) return; tp = a[0];
      const tri = G.norm(G.cross(tp, d.hp)), nrm = G.norm(G.cross(tri, G.norm(tp))), p1 = G.sub(tp, G.scale(nrm, G.len(G.sub(tg, tp))));
      const b = near(p1); if (!b) return; tp = b[0];
    }
    const a = R.v3.norm(d.hp), b = R.v3.norm(tp), ang = Math.acos(clamp(G.dot(a, b), -1, 1)), ax = R.v3.cross(a, b);
    let dq = G.len(ax) < 1e-12 ? [0, 0, 0, 1] : R.quat.fromAxisAngle(ax, ang); if (d.behind) dq = BR.q.inv(dq);
    d.rot = BR.q.toRot(R.quat.norm(R.quat.mul(d.off, dq)));
    BR.fire(n, 'trackPoint_changed', tp); BR.fire(n, 'rotation_changed', d.rot);
  },
  dragEnd(n) { const d = n._d; if (n.f.autoOffset) { n.f.offset = d.rot.slice(); events.emit(n, 'offset', n.f.offset); } BR.fire(n, 'isActive', false); },
});

/* SplinePositionInterpolator (Interpolation level 4): SplinePositionInterpolator performs non-linear interpolation among paired lists of 3-tuple values and velocities to produce an SFVec3f value_changed output even
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('SplinePositionInterpolator', {
  component: 'Interpolation', level: 4,
  container: 'children',
  defs: {
    closed: ['SFBool', IO, false],
    key: ['MFFloat', IO, []],
    keyValue: ['MFVec3f', IO, []],
    keyVelocity: ['MFVec3f', IO, []],
    metadata: ['SFNode', IO, null],
    normalizeVelocity: ['SFBool', IO, false],
    set_fraction: ['SFFloat', IN, 0],
    value_changed: ['SFVec3f', OUT, [0, 0, 0]],
  },
  // Interpolation component: cubic Hermite spline through keyValue with Catmull-Rom tangents (keyVelocity overrides them); closed joins the ends; the end values hold outside the keys
  receive(n, field, v) {
    if (field !== 'set_fraction') return false;
    const o = BR.splineNode(n, v, BR.wrapN, BR.unwrapN);
    if (o) { n.f.value_changed = o; events.emit(n, 'value_changed', o); }
    return true;
  },
});

/* SplinePositionInterpolator2D (Interpolation level 4): SplinePositionInterpolator2D performs non-linear interpolation among paired lists of 2-tuple values and velocities to produce an SFVec2f value_changed output ev
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('SplinePositionInterpolator2D', {
  component: 'Interpolation', level: 4,
  container: 'children',
  defs: {
    closed: ['SFBool', IO, false],
    key: ['MFFloat', IO, []],
    keyValue: ['MFVec2f', IO, []],
    keyVelocity: ['MFVec2f', IO, []],
    metadata: ['SFNode', IO, null],
    normalizeVelocity: ['SFBool', IO, false],
    set_fraction: ['SFFloat', IN, 0],
    value_changed: ['SFVec2f', OUT, [0, 0]],
  },
  // as SplinePositionInterpolator, over SFVec2f
  receive(n, field, v) {
    if (field !== 'set_fraction') return false;
    const o = BR.splineNode(n, v, BR.wrapN, BR.unwrapN);
    if (o) { n.f.value_changed = o; events.emit(n, 'value_changed', o); }
    return true;
  },
});

/* SplineScalarInterpolator (Interpolation level 4): SplineScalarInterpolator performs non-linear interpolation among paired lists of float values and velocities to produce an SFFloat value_changed output event.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('SplineScalarInterpolator', {
  component: 'Interpolation', level: 4,
  container: 'children',
  defs: {
    closed: ['SFBool', IO, false],
    key: ['MFFloat', IO, []],
    keyValue: ['MFFloat', IO, []],
    keyVelocity: ['MFFloat', IO, []],
    metadata: ['SFNode', IO, null],
    normalizeVelocity: ['SFBool', IO, false],
    set_fraction: ['SFFloat', IN, 0],
    value_changed: ['SFFloat', OUT, 0],
  },
  // as SplinePositionInterpolator, over SFFloat (a one-component spline)
  receive(n, field, v) {
    if (field !== 'set_fraction') return false;
    const o = BR.splineNode(n, v, BR.wrap1, BR.unwrap1);
    if (o !== null) { n.f.value_changed = o; events.emit(n, 'value_changed', o); }
    return true;
  },
});

/* SpotLight (Lighting level 2): the cone light; see PointLight.js for the shared Babylon light (BR.light), the attenuation fit and the global = FALSE scope. Here: direction, beamWidth (full
   intensity half angle) and cutOffAngle (no light beyond, half angle) map to a Babylon SpotLight whose angle is the full cone and innerAngle the full inner cone. */
BR.node('SpotLight', {
  component: 'Lighting', level: 2,
  build(body, n, parent) { BR.light.make(body, n, parent); return null; },
  changed(body, n, field) { if (n._light) { BR.light.refresh(n._light, n); if (field === 'global') BR.light.scope(body); } },
});

/* SquadOrientationInterpolator (Interpolation level 5): SquadOrientationInterpolator performs non-linear interpolation among paired lists of rotation values to produce an SFRotation value_changed output event.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('SquadOrientationInterpolator', {
  component: 'Interpolation', level: 5,
  container: 'children',
  defs: {
    key: ['MFFloat', IO, []],
    keyValue: ['MFRotation', IO, []],
    metadata: ['SFNode', IO, null],
    normalizeVelocity: ['SFBool', IO, false],
    set_fraction: ['SFFloat', IN, 0],
    value_changed: ['SFRotation', OUT, [0, 0, 0, 0]],
  },
  // Interpolation component: SQUAD (spherical cubic) interpolation of rotations; the control quaternions are built from the neighbours and cached until keyValue changes.
  // The 4.0 field table has no `closed` (an open path); normalizeVelocity is read and has no effect on a rotation spline (X_ITE also marks it unsupported)
  receive(n, field, v) {
    if (field !== 'set_fraction') return false;
    const key = n.f.key; if (!key.length || !n.f.keyValue.length) return true;
    if (!n._sq || n._sqKv !== n.f.keyValue || n._sqKey !== key) {
      const q = Array.from(n.f.keyValue, BR.q.fromRot); while (q.length < key.length) q.push(q[q.length - 1].slice());
      n._sq = BR.squadGen(!!n.f.closed, key, q); n._sqQ = q; n._sqKv = n.f.keyValue; n._sqKey = key;
    }
    const ks = BR.keySearch(key, v); if (!ks) return true;
    const o = BR.q.toRot(BR.squadAt(n._sq, ks[0], ks[1], ks[2], n._sqQ));
    n.f.value_changed = o; events.emit(n, 'value_changed', o);
    return true;
  },
});

/* StaticGroup (Grouping level 3): StaticGroup is similar to Group node but does not allow access to children after creation time.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('StaticGroup', {
  component: 'Grouping', level: 3,
  container: 'children',
  defs: {
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    children: ['MFNode', INIT, []],
    metadata: ['SFNode', IO, null],
    visible: ['SFBool', IO, true],
  },
  // X3DChildNode grouping: a Group whose children the browser may merge and not touch again (no sensors inside). Drawn as a Group; `visible` is read at build.
  build(body, n, parent, chain) { return body.buildGroup(n, parent, chain); },
  changed(body, n, field) { const r = body.rec.get(n.id); if (r && field === 'visible') r.tn.setEnabled(n.f.visible !== false); },
});

/* StreamAudioDestination (Sound level 2): StreamAudioDestination node represents the final audio destination via a media stream.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('StreamAudioDestination', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    isActive: ['SFBool', OUT, false],
    mediaDeviceID: ['SFString', IO, ""],
    metadata: ['SFNode', IO, null],
    streamIdentifier: ['MFString', IO, []],
  },
  /* Sends the sound to a media stream: the children go through a gain stage into a MediaStreamAudioDestinationNode, and its MediaStream is published under every name in streamIdentifier in
     BR.snd.streams (a Map from name to MediaStream), where a StreamAudioSource with one of the names takes it up, and where the page can read it (a WebRTC connection, a recorder).
     enabled = false blocks the signal and isActive follows enabled, as for AudioDestination. X_ITE 16.6.0 marks this node as not supported: it makes no stream and sets no isActive; the fields are held there.
     mediaDeviceID has no meaning for a stream and is held. */
  init: BR.snd.init,
  receive(n, field, v) { if (field === 'streamIdentifier') BR.snd.publish(n, v || []); return BR.snd.receive(n, field, v); },
});

BR.snd.streams = new Map();
BR.snd.publish = (n, ids) => {
  const au = n._au; if (!au || !au.msd) return;
  for (const id of au.ids || []) if (BR.snd.streams.get(id) === au.msd.stream) BR.snd.streams.delete(id);
  au.ids = Array.from(ids, String).filter((q) => q !== ''); for (const id of au.ids) BR.snd.streams.set(id, au.msd.stream);
};
BR.snd.types.StreamAudioDestination = {
  dest: true,
  sink(c, n, au) { au.msd = c.createMediaStreamDestination(); Promise.resolve().then(() => BR.snd.publish(n, n.f.streamIdentifier || [])); return au.msd; },
};

/* StreamAudioSource (Sound level 2): StreamAudioSource operates as an audio source whose media is received from a MediaStream obtained using the WebRTC or Media Capture and Streams APIs.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('StreamAudioSource', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    description: ['SFString', IO, ""],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    pauseTime: ['SFTime', IO, 0],
    resumeTime: ['SFTime', IO, 0],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
    streamIdentifier: ['MFString', IO, []],
  },
  /* A sound coming from a media stream: when the node starts it takes the stream that BR.snd.streams holds under one of the names in streamIdentifier (a StreamAudioDestination publishes its stream
     there; a page can add a stream of its own, for instance from WebRTC or getUserMedia: BR.snd.streams.set('name', mediaStream)) and plays it through gain; while the stream is not there yet it keeps
     looking every frame as long as the node is active; pause and stop let go of it. X_ITE 16.6.0 marks this node as not supported: only the clock runs there (isActive, isPaused, elapsedTime), no sound. */
  init: BR.snd.init,
  receive(n, field, v) { const r = BR.snd.receive(n, field, v); if (field === 'streamIdentifier' && n._au && n._au.src) BR.stream.drop(n); return r; },
  tick(n, now) {
    const what = BR.td.tick(n, now), au = n._au; if (!au) return;
    if (what === 'pause' || what === 'stop') BR.stream.drop(n);
    else if (n.f.isActive && !n.f.isPaused && !au.src) BR.stream.take(n);
  },
});

BR.stream = {
  take(n) {
    const au = n._au; for (const id of n.f.streamIdentifier || []) {
      const ms = BR.snd.streams && BR.snd.streams.get(String(id)); if (!ms || !ms.getAudioTracks().length) continue;
      try { au.src = au.c.createMediaStreamSource(ms); au.src.connect(au.out); } catch (e) { au.src = null; console.error(e.message); }
      return;
    }
  },
  drop(n) { const au = n._au; if (au && au.src) { try { au.src.disconnect(); } catch (e) { /* none */ } au.src = null; } },
};
BR.snd.types.StreamAudioSource = { source: true, apply(n) { const au = n._au; if (au) au.out.gain.value = n.f.gain; } };

/* StringSensor (KeyDeviceSensor level 2): StringSensor generates events as the user presses keys on the keyboard.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('StringSensor', {
  component: 'KeyDeviceSensor', level: 2,
  container: 'children',
  defs: {
    deletionAllowed: ['SFBool', IO, true],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    enteredText: ['SFString', OUT, ""],
    finalText: ['SFString', OUT, ""],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
  },
  // KeyDeviceSensor: collects typed characters. First character starts it (isActive, enteredText restarts); Backspace deletes when deletionAllowed;
  // Enter sends enteredText as finalText, clears it and stops; Escape clears and stops. Same rules as X_ITE 16.6.0.
  build(body, n) { R.bridge.live('key').add(n); return null; },
  keydown(n, e) {
    if (!n.f.enabled) return false;
    const f = n.f;
    switch (e.key) {
      case 'Backspace': if (f.isActive && f.deletionAllowed && f.enteredText.length) BR.fire(n, 'enteredText', f.enteredText.slice(0, -1)); break;
      case 'Enter': BR.fire(n, 'finalText', f.enteredText); BR.fire(n, 'enteredText', ''); if (f.isActive) BR.fire(n, 'isActive', false); break;
      case 'Escape': BR.fire(n, 'enteredText', ''); if (f.isActive) BR.fire(n, 'isActive', false); break;
      case 'Tab': break;
      default:
        if (e.key.length === 1) {
          if (!f.isActive) { BR.fire(n, 'isActive', true); BR.fire(n, 'enteredText', ''); }
          BR.fire(n, 'enteredText', f.enteredText + e.key);
        }
    }
    return true;
  },
  keyup() { return false; },
  release() {},
});

/* SurfaceEmitter (ParticleSystems level 2): SurfaceEmitter generates particles from the surface of an object.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('SurfaceEmitter', {
  component: 'ParticleSystems', level: 2,
  container: 'emitter',
  defs: {
    mass: ['SFFloat', IO, 0],
    metadata: ['SFNode', IO, null],
    on: ['SFBool', IO, true],
    speed: ['SFFloat', IO, 0],
    surface: ['SFNode', INIT, null],
    surfaceArea: ['SFFloat', IO, 0],
    variation: ['SFFloat', IO, 0.25],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* TexCoordChaser2D (Followers level 1): TexCoordChaser2D generates a series of single floating-point values that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('TexCoordChaser2D', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    duration: ['SFTime', INIT, 1],
    initialDestination: ['MFVec2f', INIT, []],
    initialValue: ['MFVec2f', INIT, []],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    set_destination: ['MFVec2f', IN, []],
    set_value: ['MFVec2f', IN, []],
    value_changed: ['MFVec2f', OUT, []],
  },
  ...BR.chaserSpec(BR.TL(2)),  // Followers: as ScalarChaser, over a list of SFVec2f
});

/* TexCoordDamper2D (Followers level 1): TexCoordDamper2D generates a series of 2D floating-point arrays that progressively change from initial value to destination value.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('TexCoordDamper2D', {
  component: 'Followers', level: 1,
  container: 'children',
  defs: {
    initialDestination: ['MFVec2f', INIT, []],
    initialValue: ['MFVec2f', INIT, []],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    order: ['SFInt32', INIT, 3],
    set_destination: ['MFVec2f', IN, []],
    set_value: ['MFVec2f', IN, []],
    tau: ['SFTime', IO, 0.3],
    tolerance: ['SFFloat', IO, -1],
    value_changed: ['MFVec2f', OUT, []],
  },
  ...BR.damperSpec(BR.TL(2)),  // Followers: as ScalarDamper, over a list of SFVec2f
});

/* TextureBackground (EnvironmentalEffects level 3): TextureBackground simulates ground and sky, using vertical arrays of wraparound color values, TextureBackground can also provide backdrop texture images on all six sides of the background.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */

/* ---- the bind stack, shared by Background and TextureBackground (and used by Fog, with a stack of its own) -----------------------------------------------------------------------
   X3D keeps one stack for both node types. The first one of a world is bound at load; set_bind TRUE moves a node to the top (the one under it is unbound), set_bind FALSE takes it out
   (when it was on top, the next one down is bound again; an empty stack binds nothing). Every change of isBound also sets bindTime. Same results as X_ITE 16.6.0 step for step
   (receipts/TextureBackground.json). The stock Background only knew its first node, so its isBound and bindTime are added here (extend) and its set_bind joins the same stack. */
const BG_KINDS = ['Background', 'TextureBackground'];
BR.bg = {
  now: () => (events.ts > 1e9 ? events.ts : Date.now() / 1000),
  stack: (w, n) => (w[n.type === 'Fog' ? 'fogStack' : 'bgStack'] ||= []),      // Background and TextureBackground share one stack; Fog has its own
  set(n, on) {                      // one node changes state: the output events and the body hear about it
    n.f.isBound = on; n.f.bindTime = BR.bg.now();
    events.emit(n, 'isBound', on); events.emit(n, 'bindTime', n.f.bindTime);
    if (R.bridge.body) R.bridge.body.changed(n, 'isBound');
  },
  bind(n, on) {
    const st = BR.bg.stack(n._w, n), top = st[st.length - 1], i = st.indexOf(n);
    if (on) {
      if (top === n) return;
      if (i >= 0) st.splice(i, 1);
      st.push(n); if (top) BR.bg.set(top, false);
      BR.bg.set(n, true);
    } else if (i >= 0) {
      st.splice(i, 1);
      if (top === n) { BR.bg.set(n, false); const next = st[st.length - 1]; if (next) BR.bg.set(next, true); }
    }
  },
  init(n, w) {                      // runs for every Background and TextureBackground once the world is parsed; the first one is bound
    n._w = w; const st = BR.bg.stack(w, n);
    if (!st.length) { st.push(n); n.f.isBound = true; n.f.bindTime = BR.bg.now(); }
  },
  receive(n, field, v) { if (field !== 'set_bind') return false; BR.bg.bind(n, !!v); return true; },
};
/* Background: the stock body took only the horizon colour as the clear colour, so a sky gradient, a ground and the six face pictures (backUrl ... topUrl) were never drawn. The sky sphere and the face
   squares of TextureBackground (BR.bg.make below) now draw the plain Background too: the same arithmetic, the faces from the url fields. The clear colour stays as the stock body set it
   (it only shows where the sphere is transparent). */
BR.node('Background', { component: 'EnvironmentalEffects', level: 1,
  extend: { Background: { isBound: ['SFBool', OUT, false], bindTime: ['SFTime', OUT, 0], backUrl: ['MFString', IO, []], bottomUrl: ['MFString', IO, []], frontUrl: ['MFString', IO, []], leftUrl: ['MFString', IO, []], rightUrl: ['MFString', IO, []], topUrl: ['MFString', IO, []] } },
  init: BR.bg.init, receive: BR.bg.receive,
  build(body, n) { BR.bg.make(body, n); return null; },
  changed(body, n, field) { if (field === 'isBound') BR.bg.show(n); else if (field !== 'set_bind' && field !== 'bindTime' && field !== 'metadata') BR.bg.make(body, n); } });

/* Fog (the world's own fog, EnvironmentalEffects level 2; kept here because it shares the bind code above): like Background, one stack per world, the first Fog is bound at load, set_bind moves one to the top. The stock body never drew it; the bridge
   treats it as the fog of every mesh that no LocalFog covers (a LocalFog above a mesh wins, as in X3D). isBound and bindTime are added on the stock node. */
BR.node('Fog', { component: 'EnvironmentalEffects', level: 2, extend: { Fog: { isBound: ['SFBool', OUT, false], bindTime: ['SFTime', OUT, 0] } }, init: BR.bg.init, receive: BR.bg.receive });

BR.node('TextureBackground', {
  component: 'EnvironmentalEffects', level: 3,
  container: 'children',
  defs: {
    backTexture: ['SFNode', IO, null],
    bindTime: ['SFTime', OUT, 0],
    bottomTexture: ['SFNode', IO, null],
    frontTexture: ['SFNode', IO, null],
    groundAngle: ['MFFloat', IO, []],
    groundColor: ['MFColor', IO, []],
    isBound: ['SFBool', OUT, false],
    leftTexture: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    rightTexture: ['SFNode', IO, null],
    set_bind: ['SFBool', IN, false],
    skyAngle: ['MFFloat', IO, []],
    skyColor: ['MFColor', IO, []],
    topTexture: ['SFNode', IO, null],
    transparency: ['SFFloat', IO, 0],
  },
  init: BR.bg.init,
  receive: BR.bg.receive,

  /* Babylon side. Two things are drawn around the camera (infiniteDistance, so they follow it and never come closer): a sphere of vertex colours for the sky and ground (angles from the
     zenith for the sky, from the nadir for the ground; the last colour holds to the end, the ground covers at least the lower half), and six textured squares for the cube faces, in front of the
     sphere. Both only exist visibly while the node is bound. The six faces use the corner and u-v tables of X_ITE's cube so the pictures stand the same way up. */
  build(body, n) { BR.bg.make(body, n); return null; },
  changed(body, n, field) {
    if (field === 'isBound') BR.bg.show(n);
    else if (field !== 'set_bind' && field !== 'bindTime' && field !== 'metadata') { BR.bg.make(body, n); }
  },
});

{
  const PI = Math.PI, SKY_R = 900, BOX_R = 500, SEG = 48;
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  /* colour at an angle: angles[i] is the angle of colors[i + 1], colors[0] sits at angle 0; before the first and after the last angle the end colour holds */
  const ramp = (colors, angles, a) => {
    if (!colors.length) return [0, 0, 0];
    const A = [0, ...angles], N = Math.min(colors.length, A.length);
    if (a <= A[0] || N === 1) return colors[0];
    for (let i = 0; i < N - 1; i++) if (a <= A[i + 1]) return mix(colors[i], colors[i + 1], A[i + 1] > A[i] ? (a - A[i]) / (A[i + 1] - A[i]) : 1);
    return colors[N - 1];
  };
  BR.bg.dome = (f) => {                        // rings from the zenith (theta 0) to the nadir (theta PI)
    const sky = f.skyColor.length ? f.skyColor : [[0, 0, 0]], hasG = f.groundColor.length > 0;
    const gA = f.groundAngle, gExt = hasG ? Math.max(PI / 2, gA.length ? gA[gA.length - 1] : 0) : 0, edge = PI - gExt;
    const th = new Set([0, PI]);
    for (let i = 1; i < 32; i++) th.add(PI * i / 32);
    for (const a of f.skyAngle) if (a > 0 && a < PI) th.add(a);
    if (hasG) { for (const a of gA) if (a > 0 && a < PI) th.add(PI - a); th.add(edge); }
    const rings = [...th].sort((a, b) => a - b).flatMap((t) => {
      const sk = { t, c: ramp(sky, f.skyAngle, t) }, gd = hasG ? { t, c: ramp(f.groundColor, gA, PI - t) } : null;
      if (!hasG || t < edge - 1e-9) return [sk];
      if (t > edge + 1e-9) return [gd];
      return [sk, gd];                         // the ground's upper edge: a hard step from sky to ground at the same angle
    });
    const pos = [], col = [], idx = [];
    for (const r of rings) for (let j = 0; j <= SEG; j++) {
      const p = 2 * PI * j / SEG, s = Math.sin(r.t);
      pos.push(SKY_R * s * Math.cos(p), SKY_R * Math.cos(r.t), SKY_R * s * Math.sin(p)); col.push(r.c[0], r.c[1], r.c[2], 1);
    }
    for (let k = 0; k < rings.length - 1; k++) for (let j = 0; j < SEG; j++) { const a = k * (SEG + 1) + j, b = a + SEG + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    return { positions: pos, colors: col, indices: idx };
  };
  // X_ITE's cube: [name, three corners + the fourth, uv of the corners]; the corners are those of its two triangles (v0 v1 v2) (v0 v2 v5)
  const FACES = {
    frontTexture: [[1, 1, -1], [-1, 1, -1], [-1, -1, -1], [1, -1, -1]], backTexture: [[-1, 1, 1], [1, 1, 1], [1, -1, 1], [-1, -1, 1]],
    leftTexture: [[-1, 1, -1], [-1, 1, 1], [-1, -1, 1], [-1, -1, -1]], rightTexture: [[1, 1, 1], [1, 1, -1], [1, -1, -1], [1, -1, 1]],
    topTexture: [[1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1]], bottomTexture: [[1, -1, -1], [-1, -1, -1], [-1, -1, 1], [1, -1, 1]],
  };
  const UV = [1, 1, 0, 1, 0, 0, 1, 0];
  BR.bg.make = (body, n) => {
    const st = (body._bg ||= new Map()), old = st.get(n); if (old) for (const m of old) m.dispose(false, false);
    const f = n.f, out = [], sc = body.scene;
    const dome = BR.bg.dome(f), mesh = new BABYLON.Mesh((n.def || 'TextureBackground') + '-sky', sc), vd = new BABYLON.VertexData();
    vd.positions = dome.positions; vd.colors = dome.colors; vd.indices = dome.indices; vd.applyToMesh(mesh, false);
    const raw = () => { const c = new BABYLON.ImageProcessingConfiguration(); c.isEnabled = false; return c; };   // the colours are shown as authored: no tone map, no exposure
    const mat = new BABYLON.StandardMaterial('bg-sky', sc), own = raw(); mat.imageProcessingConfiguration = own;
    /* A viewer that tone maps in a post process (DefaultRenderingPipeline) expects linear colour from every material: the sky then takes the scene's
       configuration, as other materials do. Keeping its own would gamma encode it twice and wash it out. The pipeline can come and go, so look each frame. */
    const sync = () => { const c = sc.imageProcessingConfiguration, want = c.applyByPostProcess ? c : own; if (mat.imageProcessingConfiguration !== want) { mat.imageProcessingConfiguration = want; mat.markAsDirty(BABYLON.Material.AllDirtyFlag); } };
    const watch = sc.onBeforeRenderObservable.add(sync); mat.onDisposeObservable.add(() => sc.onBeforeRenderObservable.remove(watch));
    mat.disableLighting = true; mat.emissiveColor.set(1, 1, 1); mat.diffuseColor.set(0, 0, 0); mat.specularColor.set(0, 0, 0); mat.backFaceCulling = false; mat.fogEnabled = false;
    mesh.material = mat; mesh.useVertexColors = true; mesh.hasVertexAlpha = false; out.push(mesh);
    for (const [fld, c] of Object.entries(FACES)) {
      const urls = f[fld.replace('Texture', 'Url')], tn = f[fld] || (urls && urls.length ? { id: n.id + ':' + fld + ':' + urls.join(','), type: 'ImageTexture', f: { url: urls, repeatS: false, repeatT: false } } : null);   // Background has url lists, TextureBackground texture nodes
      const t = tn && body.tex(tn); if (!t) continue;
      const m = new BABYLON.Mesh((n.def || 'TextureBackground') + '-' + fld, sc), v = new BABYLON.VertexData();
      v.positions = c.flatMap((p) => [p[0] * BOX_R, p[1] * BOX_R, p[2] * BOX_R]); v.uvs = UV; v.indices = [0, 1, 2, 0, 2, 3]; v.applyToMesh(m, false);
      BABYLON.ShaderStore.ShadersStoreWGSL['unlitVertexShader'] = VERT_UNLIT; BABYLON.ShaderStore.ShadersStoreWGSL['unlitFragmentShader'] = FRAG_UNLIT;   // the body's own unlit textured shader
      const q = new BABYLON.ShaderMaterial('bg-' + fld, sc, { vertex: 'unlit', fragment: 'unlit' },
        { attributes: ['position', 'uv'], uniforms: ['worldViewProjection', 'opacity'], samplers: ['tex0'], shaderLanguage: BABYLON.ShaderLanguage.WGSL, needAlphaBlending: true });
      q.setTexture('tex0', t); q.setFloat('opacity', 1 - Math.min(1, Math.max(0, f.transparency || 0)));
      q.alphaMode = BABYLON.Engine.ALPHA_COMBINE; q.backFaceCulling = false; q.disableDepthWrite = true;
      m.material = q; m.alphaIndex = -1000; out.push(m);
    }
    for (const m of out) { m.infiniteDistance = true; m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m.applyFog = false; if (m === mesh) m.visibility = 1 - Math.min(1, Math.max(0, f.transparency || 0)); m.metadata = { background: true }; }
    st.set(n, out); BR.bg.show(n);
  };
  BR.bg.show = (n) => {
    const body = R.bridge.body, list = body && body._bg && body._bg.get(n); if (!list) return;
    for (const m of list) m.setEnabled(!!n.f.isBound);
  };
}

/* TextureCoordinate4D (Texturing3D level 1): TextureCoordinate4D specifies a set of 4D (homogeneous 3D) texture coordinates used by vertex-based geometry nodes (such as IndexedFaceSet or ElevationGrid) to 
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('TextureCoordinate4D', {
  component: 'Texturing3D', level: 1,
  container: 'texCoord',
  defs: {
    mapping: ['SFString', IO, ""],
    metadata: ['SFNode', IO, null],
    point: ['MFVec4f', IO, []],
  },
  // X3DSingleTextureCoordinateNode: homogeneous coordinates (s, t, r, q); a volume texture is read at (s/q, t/q, r/q). Only a volume texture uses the third and fourth number; a 2D texture on
  // the same geometry reads s and t. Held flat like the other coordinate lists.
  flat: { 'TextureCoordinate4D.point': Float32Array },
  changed(body, n) { for (const x of body.world.nodes) if (x.f && x.f.texCoord === n) body.regeo(x); },
});

/* TextureCoordinateGenerator (Texturing level 2): TextureCoordinateGenerator computes 2D (s,t) texture-coordinate points, used by vertex-based geometry nodes (such as IndexedFaceSet or ElevationGrid) to map tex
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('TextureCoordinateGenerator', {
  component: 'Texturing', level: 2,
  container: 'texCoord',
  defs: {
    mapping: ['SFString', IO, ""],
    metadata: ['SFNode', IO, null],
    mode: ['SFString', IO, "SPHERE"],
    parameter: ['MFFloat', IO, []],
  },
  // X3DTextureCoordinateNode: texture coordinates made from the geometry. Done per vertex when the geometry is built (see body-br genUV): SPHERE, SPHERE-LOCAL and CAMERASPACENORMAL
  // from the normal, COORD, COORD-EYE and CAMERASPACEPOSITION from the position. NOISE and NOISE-EYE use X_ITE's Perlin2 value noise (see body-br tcg.perlin); the reflection modes follow the camera.
  changed(body, n, field) { for (const x of body.world.nodes) if (x.f && x.f.texCoord === n) body.regeo(x); },
});

/* TextureProjector (TextureProjection level 2) and TextureProjectorParallel (TextureProjectorParallel.js): a picture projected onto the lit shapes of the scene, as X_ITE 16.6.0 does it.
   Not a Babylon light: X_ITE multiplies the DIFFUSE colour of every lit shape inside the projection volume by mix(1, picture.rgb * color, picture.a * intensity), on faces that look towards the
   projector, with no shadow and no occlusion (TextureProjection component, Texture2.glsl getTextureProjectorColor). Babylon's SpotLight.projectionTexture would add light instead (a different
   result on a dark face), so the bridge adds a MaterialPluginBase to every StandardMaterial and PBRMaterial of the scene that carries the same few lines of WGSL: the world position is multiplied by
   a matrix (world -> projector -> projection -> 0..1 texture space) built here every frame with X_ITE's own recipe, the picture is read texel by texel with textureLoad (nearest, no smoothing and no mip levels, as X_ITE shows it), the result tints diffuseColor (Standard) or
   surfaceAlbedo (PBR) before the lights are summed. Up to four projectors at a time (X_ITE's maxTextures), the first four that are on.
   Matrix, as X_ITE's TextureProjectorContainer.renderShadowMap (row vector convention, Babylon's own):
       projector space -> world   = R * T(location) * parentWorld        R: rotation from +Z to -direction, straightened to upVector (Rotation4.straighten)
       M = inverse(that) * P * bias        P: Camera.perspective(fieldOfView, near, far, w, h) (the field of view is the SHORT side) or Camera.ortho (parallel)
   nearDistance / farDistance below 0 mean "default": near 0.125, far 100000, and the depth is clamped to 0..1 so nothing is cut by depth; given, the depth is clamped to -1..2 and a point outside the
   volume is cut. A point BEHIND a perspective projector with the default distances still lands inside 0..1 on the side pictures after the divide by a negative w, so X_ITE draws a mirrored copy
   there; the bridge computes the same numbers and therefore the same thing. The picture's own first row is the bottom (X3D texture coordinates); the body's texture is already that way.
   global = FALSE: only the meshes below the parent group are projected on (the same scope rule as the lights). aspectRatio is the picture's width / height, raised when the picture is known.
   An unlit Standard material (disableLighting, what a Shape with no Material becomes) is tinted whole (X_ITE tints an unlit shape's colour); a lit one only in its diffuse colour (its emissive and specular stay, as in X_ITE). Differences kept (logged in the batch): a shape drawn by a ShaderMaterial (a textured UnlitMaterial, points, lines, volumes) is not tinted. Both backends: the plugin carries the lines in WGSL (WebGPU) and in GLSL ES 3.0 (WebGL2). shadows, shadowColor, shadowIntensity and shadowMapSize are stored, nothing is shadowed (X_ITE 16.6.0 does not shadow a projector either). */
BR.proj = {
  MAX: 4,
  // X_ITE Rotation4.setVectors(from, to) -> quaternion (Coin3D): shortest arc, any perpendicular axis when the two are opposed
  arc(from, to) {
    const V = BABYLON.Vector3, a = from.normalizeToNew(), b = to.normalizeToNew(), c = Math.max(-1, Math.min(1, V.Dot(a, b))), x = V.Cross(a, b), len = x.length();
    if (len === 0) {
      if (c > 0) return new BABYLON.Quaternion(0, 0, 0, 1);
      let t = V.Cross(a, new V(1, 0, 0)); if (t.lengthSquared() === 0) t = V.Cross(a, new V(0, 1, 0)); t.normalize(); return new BABYLON.Quaternion(t.x, t.y, t.z, 0);
    }
    x.normalize(); const h = Math.acos(c) / 2, s = Math.sin(h); return new BABYLON.Quaternion(x.x * s, x.y * s, x.z * s, Math.cos(h));
  },
  // X_ITE Rotation4.straighten(upVector): turn the rotation about its own Z axis until the local X axis is Z x up
  straighten(q, up) {
    const V = BABYLON.Vector3, upN = up.normalizeToNew(), lx = new V(-1, 0, 0).rotateByQuaternionToRef(q, new V()), lz = new V(0, 0, 1).rotateByQuaternionToRef(q, new V());
    if (Math.abs(V.Dot(lz, upN)) >= 1) return q;
    const nx = V.Cross(lz, upN).normalize();
    if (V.Dot(nx, lx) <= -1) return BABYLON.Quaternion.RotationAxis(new V(0, 0, 1), Math.PI).multiply(q);   // turned about the local Z first, then the rotation
    return q.multiply(BR.proj.arc(lx, nx));                                                                    // the rotation first, then the turn that brings the X axis to Z x up
  },
  frustum(l, r, b, t, n, f) {
    const rl = r - l, tb = t - b, fn = f - n;
    return BABYLON.Matrix.FromValues(2 * n / rl, 0, 0, 0, 0, 2 * n / tb, 0, 0, (r + l) / rl, (t + b) / tb, -(f + n) / fn, -1, 0, 0, -2 * n * f / fn, 0);
  },
  perspective(fov, n, f, w, h) {
    const ratio = Math.tan(fov / 2) * n;
    return w > h ? BR.proj.frustum(-w * ratio / h, w * ratio / h, -ratio, ratio, n, f) : BR.proj.frustum(-ratio, ratio, -h * ratio / w, h * ratio / w, n, f);
  },
  ortho(l, r, b, t, n, f) {
    const rl = r - l, tb = t - b, fn = f - n;
    return BABYLON.Matrix.FromValues(2 / rl, 0, 0, 0, 0, 2 / tb, 0, 0, 0, 0, -2 / fn, 0, -(r + l) / rl, -(t + b) / tb, -(f + n) / fn, 1);
  },
  BIAS: () => BABYLON.Matrix.FromValues(0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0.5, 0.5, 0.5, 1),
  // the size of the picture in pixels; 0 x 0 until it is known
  size(body, n) {
    const t = n.f.texture; if (!t) return null;
    if (t.type === 'PixelTexture') { const im = t.f.image || [0, 0, 0]; return im[0] > 0 && im[1] > 0 ? { width: im[0], height: im[1] } : null; }
    const bt = body.tex(t); if (!bt || !bt.isReady || !bt.isReady()) return null;
    const s = bt.getSize(); return s.width > 0 && s.height > 0 ? s : null;
  },
  // one projector's data for this frame: the matrix, the colour and intensity, the location in world space, the depth clamp
  frame(body, n, parent) {
    const f = n.f, sz = BR.proj.size(body, n), bt = f.texture ? body.tex(f.texture) : null;
    if (!sz || !bt || f.on === false) return null;
    const V = BABYLON.Vector3, model = parent ? parent.computeWorldMatrix(true) : BABYLON.Matrix.Identity();
    let q = BR.proj.arc(new V(0, 0, 1), new V(-f.direction[0], -f.direction[1], -f.direction[2]));
    q = BR.proj.straighten(q, new V(f.upVector[0], f.upVector[1], f.upVector[2]));
    const t2w = BABYLON.Matrix.FromQuaternionToRef(q, new BABYLON.Matrix()).multiply(BABYLON.Matrix.Translation(f.location[0], f.location[1], f.location[2])).multiply(model);
    const nearGiven = f.nearDistance >= 0, farGiven = f.farDistance >= 0, near = nearGiven ? f.nearDistance : 0.125, far = farGiven ? f.farDistance : 100000;
    const P = n.type === 'TextureProjector' ? BR.proj.perspective(f.fieldOfView > 0 && f.fieldOfView < Math.PI ? f.fieldOfView : Math.PI / 4, near, far, sz.width, sz.height) : BR.proj.parallel(n, near, far, sz);
    const M = BABYLON.Matrix.Invert(t2w).multiply(P).multiply(BR.proj.BIAS()), loc = V.TransformCoordinates(new V(f.location[0], f.location[1], f.location[2]), model);
    return { n, tex: bt, M, color: f.color, intensity: f.intensity, loc, params: [nearGiven ? -1 : 0, farGiven ? 2 : 1], parent, global: f.global !== false };
  },
  parallel(n, near, far, sz) {
    const fv = n.f.fieldOfView, minX = fv[0], minY = fv[1], maxX = fv[2], maxY = fv[3], sizeX = maxX - minX, sizeY = maxY - minY, ratio = sz.width / sz.height;
    if (ratio > sizeX / sizeY) { const c = (minX + maxX) / 2, h = sizeY * ratio / 2; return BR.proj.ortho(c - h, c + h, minY, maxY, near, far); }
    const c = (minY + maxY) / 2, h = sizeX / ratio / 2; return BR.proj.ortho(minX, maxX, c - h, c + h, near, far);
  },
  aspect(body, n) {
    const sz = BR.proj.size(body, n), a = sz ? sz.width / sz.height : 1;
    if (n.f.aspectRatio !== a) BR.emit(n, 'aspectRatio', a);
    return !!sz;
  },
  /* one MaterialPluginBase per Standard / PBR material of a world that has a projector (the code is a no-op until a projector is on: its defines X3D_PROJ_n stay off) */
  plugin(body) {
    if (BR.proj._cls) return BR.proj._cls;
    const WG = (i) => `var projTex${i}Sampler: sampler; var projTex${i}: texture_2d<f32>;`;
    const DEF = `
fn x3dProjUV(M: mat4x4f, P: vec4f, L: vec4f, pos: vec3f, N: vec3f) -> vec4f {
  var tc: vec4f = M * vec4f(pos, 1.0);
  var stp: vec3f = tc.xyz / tc.w;
  stp.z = clamp(stp.z, P.x, P.y);
  if (any(abs(stp - vec3f(0.5)) > vec3f(0.5))) { return vec4f(0.0); }
  if (dot(N, L.xyz - pos) < 0.0) { return vec4f(0.0); }
  return vec4f(stp.x, stp.y, L.w, 0.0);
}`;
    const USE = (i) => `
#ifdef X3D_PROJ_${i + 1}
{ let r${i} = x3dProjUV(uniforms.projM${i}, uniforms.projP${i}, uniforms.projL${i}, fragmentInputs.vPositionW, normalW);
  if (r${i}.z > 0.5) { let d${i} = vec2f(textureDimensions(projTex${i})); let T${i} = textureLoad(projTex${i}, vec2i(clamp(floor(r${i}.xy * d${i}), vec2f(0.0), d${i} - vec2f(1.0))), 0); x3dTint = x3dTint * mix(vec3f(1.0), T${i}.rgb * uniforms.projC${i}.rgb, T${i}.a * uniforms.projC${i}.a); } }
#endif`;
    const TINT = '\nvar x3dTint: vec3f = vec3f(1.0);' + [0, 1, 2, 3].map(USE).join('');
    /* the same lines in GLSL ES 3.0 for Babylon's WebGL2 engine (the uniforms go into the material's uniform block by name, as in WGSL) */
    const GL = (i) => `uniform sampler2D projTex${i};`;
    const DEF_GL = `
vec4 x3dProjUV(mat4 M, vec4 P, vec4 L, vec3 pos, vec3 N) {
  vec4 tc = M * vec4(pos, 1.0);
  vec3 stp = tc.xyz / tc.w;
  stp.z = clamp(stp.z, P.x, P.y);
  if (any(greaterThan(abs(stp - vec3(0.5)), vec3(0.5)))) return vec4(0.0);
  if (dot(N, L.xyz - pos) < 0.0) return vec4(0.0);
  return vec4(stp.x, stp.y, L.w, 0.0);
}`;
    const USE_GL = (i) => `
#ifdef X3D_PROJ_${i + 1}
{ vec4 r${i} = x3dProjUV(projM${i}, projP${i}, projL${i}, vPositionW, normalW);
  if (r${i}.z > 0.5) { vec2 d${i} = vec2(textureSize(projTex${i}, 0)); vec4 T${i} = texelFetch(projTex${i}, ivec2(clamp(floor(r${i}.xy * d${i}), vec2(0.0), d${i} - vec2(1.0))), 0); x3dTint = x3dTint * mix(vec3(1.0), T${i}.rgb * projC${i}.rgb, T${i}.a * projC${i}.a); } }
#endif`;
    const TINT_GL = '\nvec3 x3dTint = vec3(1.0);' + [0, 1, 2, 3].map(USE_GL).join('');
    class P extends BABYLON.MaterialPluginBase {
      constructor(material) { super(material, 'X3DTextureProjector', 190, { X3D_PROJ_1: false, X3D_PROJ_2: false, X3D_PROJ_3: false, X3D_PROJ_4: false, X3D_PROJ_UNLIT: false }); this.body = null; this._enable(true); }
      getClassName() { return 'X3DTextureProjectorPlugin'; }
      isCompatible(lang) { return lang === BABYLON.ShaderLanguage.WGSL || lang === BABYLON.ShaderLanguage.GLSL; }
      get state() { return this.body && this.body._projState; }
      prepareDefines(defines) { defines.X3D_PROJ_UNLIT = !!this._material.disableLighting; const k = this.state ? this.state.list.length : 0; for (let i = 1; i <= 4; i++) defines['X3D_PROJ_' + i] = i <= k; }
      isReadyForSubMesh() { const s = this.state; return !s || s.list.every((p) => p.tex.isReady()); }
      getSamplers(samplers) { for (let i = 0; i < 4; i++) samplers.push('projTex' + i); }
      getUniforms() { return { ubo: [0, 1, 2, 3].flatMap((i) => [{ name: 'projM' + i, size: 16, type: 'mat4' }, { name: 'projC' + i, size: 4, type: 'vec4' }, { name: 'projL' + i, size: 4, type: 'vec4' }, { name: 'projP' + i, size: 4, type: 'vec4' }]) }; }
      hasTexture(t) { const s = this.state; return !!s && s.list.some((p) => p.tex === t); }
      getActiveTextures(a) { const s = this.state; if (s) for (const p of s.list) a.push(p.tex); return a; }
      bindForSubMesh(ub, scene, engine, subMesh) {
        const s = this.state; if (!s) return;
        const meshes = this._material.getBindedMeshes ? this._material.getBindedMeshes() : [];
        s.list.forEach((p, i) => {
          let inScope = p.global; if (!inScope) inScope = meshes.some((m) => { for (let a = m.parent; a; a = a.parent) if (a === p.parent) return true; return false; });
          ub.updateMatrix('projM' + i, p.M); ub.updateFloat4('projC' + i, p.color[0], p.color[1], p.color[2], p.intensity);
          ub.updateFloat4('projL' + i, p.loc.x, p.loc.y, p.loc.z, inScope ? 1 : 0); ub.updateFloat4('projP' + i, p.params[0], p.params[1], 0, 0); ub.setTexture('projTex' + i, p.tex);
        });
      }
      getCustomCode(shaderType, lang) {
        if (shaderType !== 'fragment') return null;
        const std = this._material instanceof BABYLON.StandardMaterial;
        if (lang === BABYLON.ShaderLanguage.GLSL) {
          const declGL = [0, 1, 2, 3].map((i) => `#ifdef X3D_PROJ_${i + 1}\n${GL(i)}\n#endif`).join('\n');
          return { CUSTOM_FRAGMENT_DEFINITIONS: declGL + DEF_GL,
            [std ? 'CUSTOM_FRAGMENT_UPDATE_DIFFUSE' : 'CUSTOM_FRAGMENT_BEFORE_LIGHTS']: TINT_GL + (std ? '\n#ifdef X3D_PROJ_UNLIT\nbaseColor = vec4(baseColor.rgb * x3dTint, baseColor.a);\n#else\ndiffuseColor = diffuseColor * x3dTint;\n#endif' : '\nsurfaceAlbedo = surfaceAlbedo * x3dTint;') };
        }
        if (lang !== BABYLON.ShaderLanguage.WGSL) return null;
        const decl = [0, 1, 2, 3].map((i) => `#ifdef X3D_PROJ_${i + 1}\n${WG(i)}\n#endif`).join('\n');
        return { CUSTOM_FRAGMENT_DEFINITIONS: decl + DEF,
          [std ? 'CUSTOM_FRAGMENT_UPDATE_DIFFUSE' : 'CUSTOM_FRAGMENT_BEFORE_LIGHTS']: TINT + (std ? '\n#ifdef X3D_PROJ_UNLIT\nbaseColor = vec4f(baseColor.rgb * x3dTint, baseColor.a);\n#else\ndiffuseColor = diffuseColor * x3dTint;\n#endif' : '\nsurfaceAlbedo = surfaceAlbedo * x3dTint;') };
      }
    }
    return (BR.proj._cls = P);
  },
  /* once per body: the per-frame pass (matrices for the projectors that are on, a plugin for every material the scene has made since) */
  start(body) {
    if (body._projObs) return; body._projState = { list: [], key: '' }; body._projectors = body._projectors || [];
    const sc = body.scene, P = BR.proj.plugin(body);
    body._projObs = sc.onBeforeRenderObservable.add(() => {
      for (const m of sc.materials) if (!m._x3dProj && (m instanceof BABYLON.StandardMaterial || m instanceof BABYLON.PBRMaterial) && (m.shaderLanguage === BABYLON.ShaderLanguage.WGSL || m.shaderLanguage === BABYLON.ShaderLanguage.GLSL)) { const pl = new P(m); pl.body = body; m._x3dProj = pl; }
      const list = []; for (const r of body._projectors) { if (list.length >= BR.proj.MAX) break; BR.proj.aspect(body, r.n); const fr = BR.proj.frame(body, r.n, r.parent); if (fr) list.push(fr); }
      const key = list.map((p) => p.n.id).join(','), was = body._projState.list.length;
      body._projState = { list, key }; for (const m of sc.materials) if (m._x3dProj) m._x3dProj.body = body;
      if (list.length !== was || key !== body._projKey) { body._projKey = key; sc.markAllMaterialsAsDirty(BABYLON.Constants.MATERIAL_MiscDirtyFlag | BABYLON.Constants.MATERIAL_TextureDirtyFlag); }
    });
  },
  add(body, n, parent) { BR.proj.start(body); (body._projectors ||= []).push({ n, parent }); BR.proj.aspect(body, n); },
  remove(body, n) { if (body._projectors) body._projectors = body._projectors.filter((r) => r.n !== n); },
};
BR.node('TextureProjector', {
  component: 'TextureProjection', level: 2,
  container: 'children',
  defs: {
    ambientIntensity: ['SFFloat', IO, 0],
    aspectRatio: ['SFFloat', OUT, 0],
    color: ['SFColor', IO, [1, 1, 1]],
    description: ['SFString', IO, ""],
    direction: ['SFVec3f', IO, [0, 0, 1]],
    farDistance: ['SFFloat', IO, -1],
    fieldOfView: ['SFFloat', IO, 0.7854],
    global: ['SFBool', IO, true],
    intensity: ['SFFloat', IO, 1],
    location: ['SFVec3f', IO, [0, 0, 0]],
    metadata: ['SFNode', IO, null],
    nearDistance: ['SFFloat', IO, -1],
    on: ['SFBool', IO, true],
    shadowIntensity: ['SFFloat', IO, 1],
    shadows: ['SFBool', IO, false],
    texture: ['SFNode', IO, null],
    upVector: ['SFVec3f', IO, [0, 1, 0]],
  },
  build(body, n, parent) { BR.proj.add(body, n, parent); return null; },
  changed(body, n, field) { if (field === 'texture') BR.proj.aspect(body, n); },
  dispose(body, n) { BR.proj.remove(body, n); },
});

/* TextureProjectorParallel (TextureProjection level 2): the orthographic projector. Same node as TextureProjector (see TextureProjector.js for how it is drawn and for the X_ITE 16.6.0 rules);
   fieldOfView is the box (minimumX minimumY maximumX maximumY) in the projector's own units, widened to the picture's aspect ratio as X_ITE does, so the picture is never squeezed;
   the default is -1 -1 1 1. */
BR.node('TextureProjectorParallel', {
  component: 'TextureProjection', level: 2,
  container: 'children',
  defs: {
    ambientIntensity: ['SFFloat', IO, 0],
    aspectRatio: ['SFFloat', OUT, 0],
    color: ['SFColor', IO, [1, 1, 1]],
    description: ['SFString', IO, ""],
    direction: ['SFVec3f', IO, [0, 0, 1]],
    farDistance: ['SFFloat', IO, -1],
    fieldOfView: ['SFVec4f', IO, [-1, -1, 1, 1]],
    global: ['SFBool', IO, true],
    intensity: ['SFFloat', IO, 1],
    location: ['SFVec3f', IO, [0, 0, 0]],
    metadata: ['SFNode', IO, null],
    nearDistance: ['SFFloat', IO, -1],
    on: ['SFBool', IO, true],
    shadowIntensity: ['SFFloat', IO, 1],
    shadows: ['SFBool', IO, false],
    texture: ['SFNode', IO, null],
    upVector: ['SFVec3f', IO, [0, 1, 0]],
  },
  build(body, n, parent) { BR.proj.add(body, n, parent); return null; },
  changed(body, n, field) { if (field === 'texture') BR.proj.aspect(body, n); },
  dispose(body, n) { BR.proj.remove(body, n); },
});

/* TextureTransform3D (Texturing3D level 1): TextureTransform3D applies a 3D transformation to texture coordinates.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('TextureTransform3D', {
  component: 'Texturing3D', level: 1,
  container: 'textureTransform',
  defs: {
    center: ['SFVec3f', IO, [0, 0, 0]],
    mapping: ['SFString', IO, ""],
    metadata: ['SFNode', IO, null],
    rotation: ['SFRotation', IO, [0, 0, 1, 0]],
    scale: ['SFVec3f', IO, [1, 1, 1]],
    translation: ['SFVec3f', IO, [0, 0, 0]],
  },
  // X3DSingleTextureTransformNode: tc' = T C R S -C applied to the 3D texture coordinate (the Transform arithmetic, scaleOrientation is not a field of this node). Read by the volume material
  // (BR.vol.matrix); a 2D texture is not moved by it.
  changed(body, n) { BR.vol.refreshTransform(body, n); },
});

/* TextureTransformMatrix3D (Texturing3D level 1): TextureTransformMatrix3D applies a 3D transformation to texture coordinates.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('TextureTransformMatrix3D', {
  component: 'Texturing3D', level: 1,
  container: 'textureTransform',
  defs: {
    mapping: ['SFString', IO, ""],
    matrix: ['SFMatrix4f', IO, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]],
    metadata: ['SFNode', IO, null],
  },
  // X3DSingleTextureTransformNode: the 4 x 4 matrix is applied to (s, t, r, 1) as it is given (row vectors, translation in the last row), the field order of the X3D matrix types.
  changed(body, n) { BR.vol.refreshTransform(body, n); },
});

/* TimeTrigger (EventUtilities level 1): TimeTrigger converts boolean true events to time events.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('TimeTrigger', {
  component: 'EventUtilities', level: 1,
  container: 'children',
  defs: {
    metadata: ['SFNode', IO, null],
    set_boolean: ['SFBool', IN, false],
    triggerTime: ['SFTime', OUT, 0],
  },
  // EventUtilities: a true set_boolean sends the time of the event (this timestamp) as triggerTime
  receive(n, field, v) {
    if (field !== 'set_boolean') return false;
    if (v) { n.f.triggerTime = events.ts; events.emit(n, 'triggerTime', events.ts); }
    return true;
  },
});

/* ToneMappedVolumeStyle (VolumeRendering level 2): ToneMappedVolumeStyle specifies that volumetric data is rendered with Gooch shading model of two-toned warm/cool coloring.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ToneMappedVolumeStyle', {
  component: 'VolumeRendering', level: 2,
  container: 'renderStyle',
  defs: {
    coolColor: ['SFColorRGBA', IO, [0, 0, 1, 0]],
    enabled: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    surfaceNormals: ['SFNode', IO, null],
    warmColor: ['SFColorRGBA', IO, [1, 1, 0, 0]],
  },
  changed(body, n) { BR.volr.touch(body, n); },
});

/* X_ITE 16.6.0: tone = sum over the lights of mix(warmColor, coolColor, N dot L * 0.5 + 0.5), the voxel alpha kept (the colours' own alpha is not used). A surface facing the light takes the COOL colour
   (the opposite of the classic Gooch reading); with no lights the colour is black. A sample with no gradient is dropped. */
(BR.volr ||= { styles: {} }).styles.ToneMappedVolumeStyle = (n, C) => {
  if (n.f.enabled === false) return null;
  const id = C.id, sn = n.f.surfaceNormals && BR.volr.is3D(n.f.surfaceNormals) ? C.tex('sn_' + id, n.f.surfaceNormals, 3) : null;
  return { name: 'st_' + id, lights: true, fn: `${C.normalFn(id, sn)}
fn st_${id}(c: vec4f, tc: vec3f, vp: vec3f) -> vec4f {
  let sn = nrm_${id}(tc);
  if (sn.w == 0.0) { return vec4f(0.0); }
  var tone = vec3f(0.0);
  for (var i = 0u; i < 4u; i++) {
    let Lt = lightAt(i);
    if (Lt.w < 0.5) { continue; }
    var L = Lt.xyz;
    if (Lt.w > 1.5) { L = normalize(Lt.xyz - vp); }
    tone = tone + mix(${C.v3(n.f.warmColor || [1, 1, 0])}, ${C.v3(n.f.coolColor || [0, 0, 1])}, dot(L, sn.xyz) * 0.5 + 0.5);
  }
  return vec4f(tone, c.a);
}` };
};

/* TransformSensor (EnvironmentalSensor level 3): TransformSensor generates output events when its targetObject enters, exits, and moves within a region in space (defined by a box).
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('TransformSensor', {
  component: 'EnvironmentalSensor', level: 3,
  container: 'children',
  defs: {
    center: ['SFVec3f', IO, [0, 0, 0]],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    enterTime: ['SFTime', OUT, 0],
    exitTime: ['SFTime', OUT, 0],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    orientation_changed: ['SFRotation', OUT, [0, 0, 0, 0]],
    position_changed: ['SFVec3f', OUT, [0, 0, 0]],
    size: ['SFVec3f', IO, [0, 0, 0]],
    targetObject: ['SFNode', IO, null],
  },
  // EnvironmentalSensor: active while the origin of targetObject lies inside the box (center, size) of the sensor's frame (its parent's). Outputs where the target is and how it
  // is turned in that frame. size -1 -1 -1: always active; size 0 0 0: off. Same rules as X_ITE 16.6.0 (origin test, not a bounding box test). Runs once per timestamp, so a
  // moved target is seen one frame late in the body.
  build(body, n, parent) { n._tn = parent; return null; },
  tick(n, now) {
    const body = R.bridge.body, f = n.f, t = f.targetObject; if (!body || !n._tn) return;
    const rec = t && body.rec.get(t.id), tn = rec && (rec.tn || (rec.meshes && rec.meshes[0] && rec.meshes[0].parent));
    const z = f.size[0] === 0 && f.size[1] === 0 && f.size[2] === 0, always = f.size[0] === -1 && f.size[1] === -1 && f.size[2] === -1;
    let inside = false, pos, rot;
    if (f.enabled && tn && !z) {
      const rel = tn.computeWorldMatrix(true).multiply(n._tn.computeWorldMatrix(true).clone().invert()), s = new BABYLON.Vector3(), q = new BABYLON.Quaternion(), p = new BABYLON.Vector3();
      rel.decompose(s, q, p); pos = [p.x, p.y, p.z]; rot = BR.q.toRot([q.x, q.y, q.z, q.w]);
      const c = f.center, h = f.size.map((x) => x / 2);
      inside = always || (pos[0] >= c[0] - h[0] && pos[0] <= c[0] + h[0] && pos[1] >= c[1] - h[1] && pos[1] <= c[1] + h[1] && pos[2] >= c[2] - h[2] && pos[2] <= c[2] + h[2]);
    }
    const near = (a, b) => a && b && a.every((x, i) => Math.abs(x - b[i]) < 1e-6);
    if (inside) {
      if (!f.isActive) { BR.fire(n, 'isActive', true); BR.fire(n, 'enterTime', now); BR.fire(n, 'position_changed', pos); BR.fire(n, 'orientation_changed', rot); }
      else { if (!near(f.position_changed, pos)) BR.fire(n, 'position_changed', pos); if (!near(f.orientation_changed, rot)) BR.fire(n, 'orientation_changed', rot); }
    } else if (f.isActive) { BR.fire(n, 'isActive', false); BR.fire(n, 'exitTime', now); }
  },
});

/* TransmitterPdu (DIS level 1): TransmitterPdu is a networked Protocol Data Unit (PDU) information node that provides detailed information about a radio transmitter modeled in a simulation.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('TransmitterPdu', {
  component: 'DIS', level: 1,
  container: 'children',
  defs: {
    address: ['SFString', IO, "localhost"],
    antennaLocation: ['SFVec3f', IO, [0, 0, 0]],
    antennaPatternLength: ['SFInt32', IO, 0],
    antennaPatternType: ['SFInt32', IO, 0],
    applicationID: ['SFInt32', IO, 0],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    cryptoKeyID: ['SFInt32', IO, 0],
    cryptoSystem: ['SFInt32', IO, 0],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    entityID: ['SFInt32', IO, 0],
    frequency: ['SFInt32', IO, 0],
    geoCoords: ['SFVec3d', IO, [0, 0, 0]],
    geoSystem: ['MFString', INIT, ['GD', 'WE']],
    inputSource: ['SFInt32', IO, 0],
    isActive: ['SFBool', OUT, false],
    isNetworkReader: ['SFBool', OUT, false],
    isNetworkWriter: ['SFBool', OUT, false],
    isRtpHeaderHeard: ['SFBool', OUT, false],
    isStandAlone: ['SFBool', OUT, false],
    lengthOfModulationParameters: ['SFInt32', IO, 0],
    metadata: ['SFNode', IO, null],
    modulationTypeDetail: ['SFInt32', IO, 0],
    modulationTypeMajor: ['SFInt32', IO, 0],
    modulationTypeSpreadSpectrum: ['SFInt32', IO, 0],
    modulationTypeSystem: ['SFInt32', IO, 0],
    multicastRelayHost: ['SFString', IO, ""],
    multicastRelayPort: ['SFInt32', IO, 0],
    networkMode: ['SFString', IO, "standAlone"],
    port: ['SFInt32', IO, 0],
    power: ['SFFloat', IO, 0.0],
    radioEntityTypeCategory: ['SFInt32', IO, 0],
    radioEntityTypeCountry: ['SFInt32', IO, 0],
    radioEntityTypeDomain: ['SFInt32', IO, 0],
    radioEntityTypeKind: ['SFInt32', IO, 0],
    radioEntityTypeNomenclature: ['SFInt32', IO, 0],
    radioEntityTypeNomenclatureVersion: ['SFInt32', IO, 0],
    radioID: ['SFInt32', IO, 0],
    readInterval: ['SFTime', IO, 0.1],
    relativeAntennaLocation: ['SFVec3f', IO, [0, 0, 0]],
    rtpHeaderExpected: ['SFBool', IO, false],
    siteID: ['SFInt32', IO, 0],
    timestamp: ['SFTime', OUT, -1],
    transmitFrequencyBandwidth: ['SFFloat', IO, 0],
    transmitState: ['SFInt32', IO, 0],
    visible: ['SFBool', IO, true],
    whichGeometry: ['SFInt32', IO, 1],
    writeInterval: ['SFTime', IO, 1.0],
  },
  // X_ITE 16.6.0 marks the DIS component as not supported: the node stores its fields and does nothing else. It draws nothing, accepts no children, opens no connection and never fires an output
  // (isActive, isStandAlone, isNetworkReader, isNetworkWriter, isRtpHeaderHeard, timestamp stay at their defaults). The bridge copies that; no build, no events.
});

/* TriangleFanSet (Rendering level 3): TriangleFanSet is a geometry node containing a Coordinate|CoordinateDouble node, and can also contain Color|ColorRGBA, Normal and TextureCoordinate nodes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('TriangleFanSet', {
  component: 'Rendering', level: 3,
  container: 'geometry',
  defs: {
    attrib: ['MFNode', IO, []],
    ccw: ['SFBool', INIT, true],
    color: ['SFNode', IO, null],
    colorPerVertex: ['SFBool', INIT, true],
    coord: ['SFNode', IO, null],
    fanCount: ['MFInt32', IO, []],
    fogCoord: ['SFNode', IO, null],
    metadata: ['SFNode', IO, null],
    normal: ['SFNode', IO, null],
    normalPerVertex: ['SFBool', INIT, true],
    solid: ['SFBool', INIT, true],
    texCoord: ['SFNode', IO, null],
  },
  // X3DComposedGeometryNode: coord vertices in order, fanCount[i] of them make fan i: triangles (first, k, k+1). Colour, normal, texCoord per vertex, or per fan.
  geometry(g) {
    const tri = [], faceOf = []; let s = 0;
    (g.f.fanCount || []).forEach((n, i) => { for (let k = 1; k + 1 < n; k++) { tri.push(s, s + k, s + k + 1); faceOf.push(i); } s += n; });
    return BR.compose(g, tri, faceOf);
  },
  changed(body, n, field) { if (field === 'fanCount' || field === 'ccw' || field === 'colorPerVertex' || field === 'normalPerVertex') body.regeo(n); },
});

/* TriangleSet2D (Geometry2D level 1): TriangleSet2D is a geometry node that defines a set of filled 2D triangles in X-Y plane.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('TriangleSet2D', {
  component: 'Geometry2D', level: 1,
  container: 'geometry',
  defs: {
    metadata: ['SFNode', IO, null],
    solid: ['SFBool', INIT, false],
    vertices: ['MFVec2f', IO, []],
  },
  // X3DGeometryNode: every 3 vertices (x y) are a triangle in the z=0 plane, normal +z whichever way it is wound (the triangle is turned to face +z).
  geometry(g) {
    const V = g.f.vertices || [], F = V.length && typeof V[0] === 'object' ? V.flat() : V, xy = [];
    for (let t = 0; t + 5 < F.length; t += 6) {
      const area = (F[t + 2] - F[t]) * (F[t + 5] - F[t + 1]) - (F[t + 3] - F[t + 1]) * (F[t + 4] - F[t]);
      if (area >= 0) xy.push(F[t], F[t + 1], F[t + 2], F[t + 3], F[t + 4], F[t + 5]); else xy.push(F[t], F[t + 1], F[t + 4], F[t + 5], F[t + 2], F[t + 3]);
    }
    return BR.fill2D(xy, (x, y) => [x, y]);
  },
  changed(body, n, field) { if (field === 'vertices') body.regeo(n); },
});

/* TwoSidedMaterial (Shape level 4): TwoSidedMaterial specifies surface rendering properties for associated geometry nodes, for outer (front) and inner (back) sides of polygons.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('TwoSidedMaterial', {
  component: 'Shape', level: 4,
  container: 'material',
  defs: {
    ambientIntensity: ['SFFloat', IO, 0.2],
    backAmbientIntensity: ['SFFloat', IO, 0.2],
    backDiffuseColor: ['SFColor', IO, [0.8, 0.8, 0.8]],
    backEmissiveColor: ['SFColor', IO, [0, 0, 0]],
    backShininess: ['SFFloat', IO, 0.2],
    backSpecularColor: ['SFColor', IO, [0, 0, 0]],
    backTransparency: ['SFFloat', IO, 0],
    diffuseColor: ['SFColor', IO, [0.8, 0.8, 0.8]],
    emissiveColor: ['SFColor', IO, [0, 0, 0]],
    metadata: ['SFNode', IO, null],
    separateBackColor: ['SFBool', IO, false],
    shininess: ['SFFloat', IO, 0.2],
    specularColor: ['SFColor', IO, [0, 0, 0]],
    transparency: ['SFFloat', IO, 0],
  },
  // X3DMaterialNode: a front Material and a back Material (back* fields, or the front values when separateBackColor is false). Drawn as two passes of the same geometry,
  // front faces with the front colours, back faces with the back ones (body-br materialsFor / makeMaterial). Specular and shininess are read and not shown, as for Material here.
  changed(body, n) { for (const r of body.rec.values()) if (r.node && r.node.type === 'Shape' && r.node.f.appearance && r.node.f.appearance.f.material === n && r.tn) body.rebuildShapeIn(r); },
});

/* UniversalJoint (RigidBodyPhysics level 2): UniversalJoint is like a BallJoint that constrains an extra degree of rotational freedom.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('UniversalJoint', {
  component: 'RigidBodyPhysics', level: 2,
  container: 'joints',
  defs: {
    anchorPoint: ['SFVec3f', IO, [0, 0, 0]],
    axis1: ['SFVec3f', IO, [1, 0, 0]],
    axis2: ['SFVec3f', IO, [0, 1, 0]],
    body1: ['SFNode', IO, null],
    body1AnchorPoint: ['SFVec3f', OUT, [0, 0, 0]],
    body1Axis: ['SFVec3f', OUT, [0, 0, 0]],
    body2: ['SFNode', IO, null],
    body2AnchorPoint: ['SFVec3f', OUT, [0, 0, 0]],
    body2Axis: ['SFVec3f', OUT, [0, 0, 0]],
    forceOutput: ['MFString', IO, ["NONE"]],
    metadata: ['SFNode', IO, null],
    stop1Bounce: ['SFFloat', IO, 0],
    stop1ErrorCorrection: ['SFFloat', IO, 0.8],
    stop2Bounce: ['SFFloat', IO, 0],
    stop2ErrorCorrection: ['SFFloat', IO, 0.8],
  },
  // receive(n, field, value): return true when the event is handled here
  // tick(n, now): once per timestamp, before the event queue drains
  // build(body, n, parent, chain): a drawn node
});

/* ViewpointGroup (Navigation level 3): ViewpointGroup can contain Viewpoint, OrthoViewpoint, GeoViewpoint and other ViewpointGroup nodes for better user-navigation support with a shared description o
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('ViewpointGroup', {
  component: 'Navigation', level: 3,
  container: 'children',
  defs: {
    center: ['SFVec3f', IO, [0, 0, 0]],
    children: ['MFNode', IO, []],
    description: ['SFString', IO, ""],
    displayed: ['SFBool', IO, true],
    metadata: ['SFNode', IO, null],
    retainUserOffsets: ['SFBool', IO, false],
    size: ['SFVec3f', IO, [0, 0, 0]],
  },
  // A ViewpointGroup shapes the page's list of viewpoints; nothing is drawn. BR.viewpoints(world, viewerPosition) is that list: every Viewpoint and OrthoViewpoint that has a description,
  // each with the descriptions of the groups around it ("Rooms » Hall"); a viewpoint is left out when any group around it is not displayed. A group is displayed when its displayed field is
  // true and, if its size is not 0 0 0, the viewer is inside the box of that size around center, in the frame of the group's parent (a Transform above it moves the box). The same rule as X_ITE's ViewpointGroup (traversal order, nesting). The body hands the list to
  // the page through Body.viewpointList(). retainUserOffsets is held for the page to apply when it binds a viewpoint of the group.
  build(body, n, parent) { n._ptn = parent; return null; },   // the parent's Babylon node: the proximity box is in the frame of what the group sits under (as X_ITE's ProximitySensor inside the group)
});
BR.viewpoints = (world, viewer) => {
  const out = [], inside = (g) => {
    const z = g.f.size.every((v) => v === 0); if (z) return true;
    let v = viewer; if (v && g._ptn && typeof BABYLON !== 'undefined' && g._ptn.computeWorldMatrix) v = BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(v[0], v[1], v[2]), g._ptn.computeWorldMatrix(true).clone().invert()).asArray();
    return v && [0, 1, 2].every((i) => Math.abs(v[i] - g.f.center[i]) <= g.f.size[i] / 2);
  }, seen = new Set();
  const walk = (list, path) => {
    for (const c of list || []) {
      if (!c || seen.has(c)) continue; seen.add(c);
      if (c.type === 'Viewpoint' || c.type === 'OrthoViewpoint') { if (c.f.description) out.push({ node: c, path: [...path, c.f.description], text: [...path, c.f.description].join(' \u00bb ') }); }
      else if (c.type === 'ViewpointGroup') { if (c.f.displayed !== false && inside(c)) walk(c.f.children, c.f.description ? [...path, c.f.description] : path); }
      else if (c.f && c.f.children) walk(c.f.children, path);
    }
  };
  walk(world.children, []);
  return out;
};

/* Viewport (Layering level 1): Viewport is a Grouping node that can contain most nodes.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('Viewport', {
  component: 'Layering', level: 1,
  container: 'viewport',
  defs: {
    addChildren: ['MFNode', IN, []],
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    children: ['MFNode', IO, []],
    clipBoundary: ['MFFloat', IO, [0, 1, 0, 1]],               // left right bottom top, as fractions of the viewport; default as in X_ITE 16.6.0
    metadata: ['SFNode', IO, null],
    removeChildren: ['MFNode', IN, []],
    visible: ['SFBool', IO, true],
  },
  /* As the viewport field of a Layer or LayoutLayer, clipBoundary is the rectangle of the canvas that layer is drawn into: the layer's Babylon camera gets that viewport (LayerSet.js), so
     its picture is squeezed into the rectangle and drawn only there. As a grouping node of the world (X_ITE 16.6.0 draws it the same way) its children get a camera of their own, posed like the
     world's, with the rectangle as its viewport; they are drawn over the world there (X_ITE keeps one depth buffer, here the depth is cleared between the two), and a pointer outside the rectangle
     does not reach them. */
  receive(n, field, v) { return BR.addRemove(n, field, v); },
  build(body, n, parent, chain) {
    const r = body.buildGroup(n, parent, chain);
    if (r && !chain.some((c) => c.type === 'Layer' || c.type === 'LayoutLayer')) BR.wvp.add(body, n, r.tn);
    return r;
  },
  changed(body, n, field) {
    if (field === 'clipBoundary') { BR.layers.refresh(body); BR.wvp.refresh(body); return; }
    const r = body.rec.get(n.id); if (!r) return;
    if (field === 'children') body.rebuildGroup(n); else if (field === 'visible') { r.tn.setEnabled(n.f.visible !== false); BR.wvp.refresh(body); }
  },
});
/* Viewports in the world (not the viewport of a layer): one camera each, over the world camera */
BR.wvp = {
  cams(body) { return body._wvp ? body._wvp.items.filter((it) => it.node.f.visible !== false).map((it) => it.cam) : []; },
  add(body, n, tn) {
    const sc = body.scene, st = (body._wvp ||= { items: [] }); if (st.items.some((it) => it.node === n)) { st.items = st.items.filter((it) => { if (it.node !== n) return true; it.cam.dispose(); return false; }); }
    const bit = 1 << (20 + st.items.length % 8), cam = new BABYLON.FreeCamera('viewport-cam-' + st.items.length, new BABYLON.Vector3(0, 0, 10), sc); cam.layerMask = bit;
    tn.metadata = Object.assign(tn.metadata || {}, { layerBit: bit }); st.items.push({ node: n, tn, cam, bit }); body.cam.layerMask = 1;
    if (!body._wvpHook) { body._wvpHook = true; sc.onBeforeRenderObservable.add(() => BR.wvp.frame(body)); }
    BR.wvp.refresh(body);
  },
  refresh(body) { const st = body._wvp; if (!st) return; if (!body._layers) body.scene.activeCameras = [body.cam, ...BR.wvp.cams(body)]; else BR.layers.refresh(body); for (const it of st.items) BR.wvp.pose(body, it); },
  pose(body, it) {
    const cb = it.node.f.clipBoundary || [], cl = (v, d) => Math.min(1, Math.max(0, v ?? d)), l = cl(cb[0], 0), r = cl(cb[1], 1), b = cl(cb[2], 0), t = cl(cb[3], 1), w = Math.max(r - l, 1e-6), h = Math.max(t - b, 1e-6);
    if (it.cam.viewport.x !== l || it.cam.viewport.y !== b || it.cam.viewport.width !== w || it.cam.viewport.height !== h) it.cam.viewport = new BABYLON.Viewport(l, b, w, h);
    if (!body.pose) return; const cam = body.cam; body.cam = it.cam; try { body.applyCamera(); BR.squeeze(body, it.cam); } finally { body.cam = cam; }
  },
  frame(body) {
    const st = body._wvp; if (!st) return;
    if (!body._layers) for (const m of body.scene.meshes) {              // with a LayerSet its own pass sets the bits
      let bit = 1; if (!(m.metadata && m.metadata.background)) for (let p = m.parent; p; p = p.parent) if (p.metadata && p.metadata.layerBit) { bit = p.metadata.layerBit; break; }
      if (m.layerMask !== bit) m.layerMask = bit;
    }
    for (const it of st.items) BR.wvp.pose(body, it);
  },
  drop(body) { const st = body._wvp; if (!st) return; for (const it of st.items) it.cam.dispose(); body._wvp = null; if (!body._layers) body.scene.activeCameras = []; },
};

/* VisibilitySensor (EnvironmentalSensor level 2): VisibilitySensor detects when user can see a specific object or region as they navigate the world.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('VisibilitySensor', {
  component: 'EnvironmentalSensor', level: 2,
  container: 'children',
  defs: {
    center: ['SFVec3f', IO, [0, 0, 0]],
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    enterTime: ['SFTime', OUT, 0],
    exitTime: ['SFTime', OUT, 0],
    isActive: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    size: ['SFVec3f', IO, [0, 0, 0]],
  },
  // EnvironmentalSensor: active while the box (center, size) is inside the view frustum of the active camera. size 0 0 0 never fires. Occlusion is not tested (gap).
  // Needs the Babylon body (the camera and the parent's world matrix); without one the sensor stays inactive.
  build(body, n, parent) { n._tn = parent; return null; },
  tick(n, now) {
    const body = R.bridge.body, f = n.f; if (!body || !n._tn || !body.scene.activeCamera) return;
    const sz = f.size, on = f.enabled && (sz[0] > 0 || sz[1] > 0 || sz[2] > 0);
    let vis = false;
    if (on) {
      const V = BABYLON.Vector3, c = f.center, mn = new V(c[0] - sz[0] / 2, c[1] - sz[1] / 2, c[2] - sz[2] / 2), mx = new V(c[0] + sz[0] / 2, c[1] + sz[1] / 2, c[2] + sz[2] / 2);
      const bb = new BABYLON.BoundingBox(mn, mx, n._tn.computeWorldMatrix(true));
      vis = bb.isInFrustum(BABYLON.Frustum.GetPlanes(body.scene.getTransformMatrix()));
    }
    if (vis && !f.isActive) { f.isActive = true; events.emit(n, 'isActive', true); f.enterTime = now; events.emit(n, 'enterTime', now); }
    else if (!vis && f.isActive) { f.isActive = false; events.emit(n, 'isActive', false); f.exitTime = now; events.emit(n, 'exitTime', now); }
  },
});

/* VolumeData (VolumeRendering level 1): VolumeData displays a simple non-segmented voxel dataset with a single RenderStyle node.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written.

   This file also holds the shared volume renderer BR.volr that IsoSurfaceVolumeData and SegmentedVolumeData (and every volume style) use. The way it matches X_ITE 16.6.0:
   X_ITE draws 400 view aligned slices (TextureQuality MEDIUM) spaced |dimensions| / 399 apart, back to front with plain source-alpha blending, no opacity correction, and runs a per-sample
   colour function in front of it (a default OpacityMap first, then the style). The bridge marches a ray through a box on exactly those planes (front to back, the same over operator), so a ray
   crosses the same number of samples and the same alpha adds up. The style text is generated WGSL with every field written in as a number, so a changed field makes a new shader (X_ITE does the
   same: any style field change clears its shader cache). */
const V = (BR.volr ||= { styles: {} });
const fl = (x) => { x = Number(x); if (!isFinite(x)) x = 0; const s = String(x); return /[.eE]/.test(s) ? s : s + '.0'; };
V.fl = fl;
V.v3 = (a) => `vec3f(${fl(a[0])}, ${fl(a[1])}, ${fl(a[2])})`;
V.v4 = (a) => `vec4f(${fl(a[0])}, ${fl(a[1])}, ${fl(a[2])}, ${fl(a.length > 3 ? a[3] : 1)})`;
V.idOf = (n) => String(n.id).replace(/\W/g, '_');
V.is3D = (t) => !!t && (t.type === 'PixelTexture3D' || t.type === 'ComposedTexture3D' || t.type === 'ImageTexture3D');
V.PLANES = 400;                                              // TextureQuality MEDIUM, the X_ITE default (LOW 200, HIGH 600)
V.frontIsOutside = true;                                     // frontFacing is true for the faces that look at a camera outside the box
V.honourVisible = true;

/* ---- shared WGSL ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- */
const LIGHTS = `
uniform l0: vec4f;
uniform l1: vec4f;
uniform l2: vec4f;
uniform l3: vec4f;
uniform c0: vec3f;
uniform c1: vec3f;
uniform c2: vec3f;
uniform c3: vec3f;
fn lightAt(i: u32) -> vec4f { if (i == 0u) { return uniforms.l0; } if (i == 1u) { return uniforms.l1; } if (i == 2u) { return uniforms.l2; } return uniforms.l3; }
fn lightCol(i: u32) -> vec3f { if (i == 0u) { return uniforms.c0; } if (i == 1u) { return uniforms.c1; } if (i == 2u) { return uniforms.c2; } return uniforms.c3; }
`;
V.normalFn = (id, sn, vx = 'vox', vl = 'vol') => `fn nrm_${id}(tc: vec3f) -> vec4f {
  var n: vec3f;
  ${sn ? `n = textureSampleLevel(${sn}, ${sn}Sampler, tc, 0.0).xyz * 2.0 - vec3f(1.0);` : `let o = vec3f(1.0) / vec3f(textureDimensions(${vl}, 0));
  n = vec3f(${vx}(tc - vec3f(o.x, 0.0, 0.0)).r - ${vx}(tc + vec3f(o.x, 0.0, 0.0)).r, ${vx}(tc - vec3f(0.0, o.y, 0.0)).r - ${vx}(tc + vec3f(0.0, o.y, 0.0)).r, ${vx}(tc - vec3f(0.0, 0.0, o.z)).r - ${vx}(tc + vec3f(0.0, 0.0, o.z)).r);`}
  let l = length(n);
  if (l == 0.0) { return vec4f(0.0); }
  return vec4f(normalize((uniforms.worldView * vec4f(n / uniforms.dims, 0.0)).xyz), l);
}`;
const VS = `
attribute position: vec3f;
uniform worldViewProjection: mat4x4f;
varying vL: vec3f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  vertexOutputs.position = uniforms.worldViewProjection * vec4f(vertexInputs.position, 1.0);
  vertexOutputs.vL = vertexInputs.position;
}`;

/* the styles of a volume node: VolumeData has one (SFNode), IsoSurfaceVolumeData and SegmentedVolumeData a list (MFNode); a node whose type has no generator is ignored (X3DCast failing) */
V.composable = new Set(['OpacityMapVolumeStyle', 'BoundaryEnhancementVolumeStyle', 'CartoonVolumeStyle', 'EdgeEnhancementVolumeStyle', 'ShadedVolumeStyle', 'SilhouetteEnhancementVolumeStyle', 'ToneMappedVolumeStyle', 'BlendedVolumeStyle', 'ComposedVolumeStyle']);   // X3DComposableVolumeRenderStyleNode: the only styles a list (Isosurface, Segmented), a Composed and a Blended take; ProjectionVolumeStyle is a plain X3DVolumeRenderStyleNode, so only VolumeData.renderStyle takes it
V.styleNodes = (n) => { const r = n.f.renderStyle, ok = n.type === 'VolumeData' ? (s) => V.styles[s.type] : (s) => V.styles[s.type] && V.composable.has(s.type); return (Array.isArray(r) ? r : r ? [r] : []).filter((s) => s && ok(s)); };

/* the shader: { fs, texs, lights } for a volume node. The node type picks the part that decides what a sample becomes. */
V.compile = (n) => {
  const texs = [], libs = new Set(), fns = [], seen = new Set();
  let lights = false;
  /* the context a style generator gets. vox / vol name the voxel sampler and its texture (a Blended style hands its nested style the second volume), sub(node) makes the descriptor of a child style
     (Composed, Blended) with the same collections, so its function, libraries and lights land in the one shader. */
  const C = (node, o = {}) => {
    const vx = o.vox || 'vox', vl = o.vol || 'vol';
    return {
      id: V.idOf(node), fl, v3: V.v3, v4: V.v4, vox: vx, vol: vl, normalFn: (id, sn) => V.normalFn(id, sn, vx, vl),
      tex(name, tn, dim) { if (!seen.has(name)) { seen.add(name); texs.push({ name, node: tn, dim }); } return name; },
      sub(child) {
        if (!child || !V.styles[child.type] || !V.composable.has(child.type)) return null;
        const d = V.styles[child.type](child, C(child, o)); if (!d) return null;
        (d.lib || []).forEach((l) => libs.add(l)); fns.push(d.fn); lights = lights || !!d.lights; return d;
      },
    };
  };
  const descs = V.styleNodes(n).map((s) => { const d = V.styles[s.type](s, C(s)); if (!d) return null; (d.lib || []).forEach((l) => libs.add(l)); fns.push(d.fn); lights = lights || !!d.lights; return d; });
  const call = (k, col) => (descs[k] ? `${col} = ${descs[k].name}(${col}, tc, vp);` : '');
  const f = n.f, type = n.type; let sample;
  if (type === 'IsoSurfaceVolumeData') {
    const sv = (f.surfaceValues || []).map(Number), tol = Number(f.surfaceTolerance) || 0, gr = f.gradients && V.is3D(f.gradients) ? C(n).tex('grads', f.gradients, 3) : null;
    const gradTest = tol > 0 ? (gr ? `if (length(textureSampleLevel(${gr}, ${gr}Sampler, tc, 0.0).xyz * 2.0 - vec3f(1.0)) < ${fl(tol)}) { continue; }` : `{ let o = vec3f(1.0) / vec3f(textureDimensions(vol, 0));
        let gn = vec3f(vox(tc - vec3f(o.x, 0.0, 0.0)).r - vox(tc + vec3f(o.x, 0.0, 0.0)).r, vox(tc - vec3f(0.0, o.y, 0.0)).r - vox(tc + vec3f(0.0, o.y, 0.0)).r, vox(tc - vec3f(0.0, 0.0, o.z)).r - vox(tc + vec3f(0.0, 0.0, o.z)).r);
        if (length(gn) < ${fl(tol)}) { continue; } }`) : '';
    let chain = ''; const nS = descs.length;
    for (let i = sv.length - 1; i >= 0; i--) chain += `${i === sv.length - 1 ? '' : ' else '}if (inten > ${fl(sv[i])}) { c = vec4f(${fl(sv[i])}, ${fl(sv[i])}, ${fl(sv[i])}, 1.0); ${nS ? call(Math.min(i, nS - 1), 'c') : ''} }`;
    sample = `${gradTest}\n    let inten = c.r;\n    ${sv.length ? chain + ' else { continue; }' : 'if (inten > 2.0) { c = vec4f(0.0); } else { continue; }'}`;
  } else if (type === 'SegmentedVolumeData') {
    const ids = f.segmentIdentifiers && V.is3D(f.segmentIdentifiers) ? C(n).tex('segids', f.segmentIdentifiers, 3) : null, en = f.segmentEnabled || [], nS = descs.length;
    let sw = '';
    if (nS) { sw = `switch (seg) {\n`; for (let i = 0; i < nS; i++) sw += `      case ${i}: { ${i < en.length && en[i] === false ? 'skip = true;' : call(i, 'c')} }\n`; sw += '      default: {}\n    }'; }
    sample = `var seg = 0; var skip = false;\n    ${ids ? `seg = i32(round(textureSampleLevel(${ids}, ${ids}Sampler, tc, 0.0).r * 255.0));` : ''}\n    ${sw}\n    if (skip) { continue; }`;
  } else sample = call(0, 'c');
  const decl = texs.map((t) => (t.dim === 3 ? `var ${t.name}Sampler: sampler;\nvar ${t.name}: texture_3d<f32>;` : `var ${t.name}Sampler: sampler;\nvar ${t.name}: texture_2d<f32>;`)).join('\n');
  const fo = V.frontIsOutside ? 'true' : 'false';
  const fs = `
var volSampler: sampler;
var vol: texture_3d<f32>;
${decl}
uniform camLocal: vec3f;
uniform fwdLocal: vec3f;
uniform viewTex: vec3f;
uniform dims: vec3f;
uniform worldView: mat4x4f;
uniform inside: f32;
${lights ? LIGHTS : ''}
varying vL: vec3f;
fn vox(tc: vec3f) -> vec4f { return textureSampleLevel(vol, volSampler, tc, 0.0); }
fn defMap(c: vec4f) -> vec4f { let g = clamp(c.r * 256.0 - 0.5, 0.0, 255.0) / 255.0; return vec4f(g, g, g, g); }
${[...libs].join('\n')}
${fns.join('\n')}
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let ro = uniforms.camLocal;
  let dims = uniforms.dims;
  let rd = normalize(fragmentInputs.vL - ro);
  if (uniforms.inside > 0.5) { if (fragmentInputs.frontFacing == ${fo}) { discard; } } else { if (fragmentInputs.frontFacing != ${fo}) { discard; } }
  let hf = dims * 0.5;
  let rdS = select(rd, vec3f(1e-9), abs(rd) < vec3f(1e-9));
  let iv = vec3f(1.0) / rdS;
  let ta = (-hf - ro) * iv;
  let tb = (hf - ro) * iv;
  let tmn = min(ta, tb);
  let tmx = max(ta, tb);
  let tn = max(max(tmn.x, tmn.y), max(tmn.z, 0.0));
  let tfar = min(min(tmx.x, tmx.y), tmx.z);
  if (tn >= tfar) { discard; }
  let L = length(dims);
  let dl = L / ${fl(V.PLANES - 1)};
  let fw = uniforms.fwdLocal;
  let c0 = dot(ro, fw);
  let cs = max(dot(rd, fw), 1e-4);
  var j = max(ceil((c0 + tn * cs + 0.5 * L) / dl - 1e-4), 0.0);
  var acc = vec4f(0.0);
  loop {
    if (j > ${fl(V.PLANES - 1)}) { break; }
    let t = (-0.5 * L + j * dl - c0) / cs;
    j = j + 1.0;
    if (t > tfar) { break; }
    if (t < tn) { continue; }
    let p = ro + t * rd;
    let tc = p / dims + vec3f(0.5);
    let vp = (uniforms.worldView * vec4f(p, 1.0)).xyz;
    var c = defMap(vox(tc));
    ${sample}
    if (c.a < 1.0 / 255.0) { continue; }
    acc = vec4f(acc.rgb + (1.0 - acc.a) * c.a * c.rgb, acc.a + (1.0 - acc.a) * c.a);
    if (acc.a > 0.998) { break; }
  }
  if (acc.a <= 0.0) { discard; }
  fragmentOutputs.color = acc;
}`;
  return { fs, texs, lights };
};

/* ---- textures: voxels (3D) and transfer functions (2D or 3D); X_ITE draws a white 1 x 1 x 1 volume when the voxels are missing or not loaded ------------------------------------------------- */
const white3 = (body) => new BABYLON.RawTexture3D(new Uint8Array([255, 255, 255, 255]), 1, 1, 1, BABYLON.Constants.TEXTUREFORMAT_RGBA, body.scene, false, false, BABYLON.Texture.NEAREST_SAMPLINGMODE);
const smoothFor = (node, w, h) => !!node.f.textureProperties || Math.max(w, h) >= 16;      // X_ITE: no TextureProperties and max(width, height) < 16 is NEAREST
const wrapOf = (node, k) => (node.f[k] ? BABYLON.Texture.WRAP_ADDRESSMODE : BABYLON.Texture.CLAMP_ADDRESSMODE);
const sigOf = (node) => (node ? [node.f.image, node.f.url, node.f.texture, node.f.load] : []);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const give = (body, r, src, tex) => { const old = src.tex; src.tex = tex; r.mat.setTexture(src.name, tex); if (old && old !== tex) setTimeout(() => { try { old.dispose(); } catch (e) { /* gone */ } }, 100); };
const load = (body, r, src) => {
  const node = src.node, tick = (src.gen = (src.gen || 0) + 1); src.sig = sigOf(node);
  if (!node) { give(body, r, src, src.dim === 3 ? white3(body) : new BABYLON.RawTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, BABYLON.Constants.TEXTUREFORMAT_RGBA, body.scene, false, false, BABYLON.Texture.NEAREST_SAMPLINGMODE)); return; }
  if (src.dim === 3) {
    give(body, r, src, white3(body));
    BR.vol.data(body, node, (v) => {
      if (src.gen !== tick || r.dead) return;
      if (!v) return;
      const t = new BABYLON.RawTexture3D(v.rgba, v.w, v.h, v.d, BABYLON.Constants.TEXTUREFORMAT_RGBA, body.scene, false, false, smoothFor(node, v.w, v.h) ? BABYLON.Texture.BILINEAR_SAMPLINGMODE : BABYLON.Texture.NEAREST_SAMPLINGMODE);
      t.wrapU = wrapOf(node, 'repeatS'); t.wrapV = wrapOf(node, 'repeatT'); t.wrapR = wrapOf(node, 'repeatR'); give(body, r, src, t);
    });
  } else {
    const px = node.type === 'PixelTexture' ? BR.tex3.decode(node) : null;       // other 2D pictures: gap (a white texel stands in)
    if (!px) { body.note && body.note('volume transfer function: only a PixelTexture is read as a 2D picture'); give(body, r, src, new BABYLON.RawTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, BABYLON.Constants.TEXTUREFORMAT_RGBA, body.scene, false, false, BABYLON.Texture.NEAREST_SAMPLINGMODE)); return; }
    const t = new BABYLON.RawTexture(new Uint8Array(px.data), px.w, px.h, BABYLON.Constants.TEXTUREFORMAT_RGBA, body.scene, false, false, smoothFor(node, px.w, px.h) ? BABYLON.Texture.BILINEAR_SAMPLINGMODE : BABYLON.Texture.NEAREST_SAMPLINGMODE);
    t.wrapU = node.f.repeatS === false ? BABYLON.Texture.CLAMP_ADDRESSMODE : BABYLON.Texture.WRAP_ADDRESSMODE; t.wrapV = node.f.repeatT === false ? BABYLON.Texture.CLAMP_ADDRESSMODE : BABYLON.Texture.WRAP_ADDRESSMODE;
    give(body, r, src, t);
  }
};

/* ---- the node -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- */
V.build = (body, n, parent, chain) => {
  const f = n.f, r = { node: n, chain: [n, ...chain], kids: [], vol: true }; body.rec.set(n.id, r);
  const tn = new BABYLON.TransformNode('vol-' + (n.def || n.id), body.scene); tn.parent = parent; r.tn = tn;
  const dims = (f.dimensions || [1, 1, 1]).map((x) => Math.max(Math.abs(x), 1e-6)), cp = V.compile(n); r.cp = cp;
  /* the program is named by its source (a hash and the length), not by a counter: a page that rebuilds its volumes for hours no longer grows Babylon's shader store one entry per rebuild,
     and a rebuilt volume reuses the compiled effect (x3d.babylonjs found the growth) */
  let h = 0x811c9dc5; for (let i = 0; i < cp.fs.length; i++) { h ^= cp.fs.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  const key = 'vol' + h.toString(36) + cp.fs.length.toString(36), SS = BABYLON.ShaderStore.ShadersStoreWGSL;
  SS[key + 'VertexShader'] = VS; SS[key + 'FragmentShader'] = cp.fs;
  const mat = new BABYLON.ShaderMaterial('vol-' + n.id, body.scene, { vertex: key, fragment: key },
    { attributes: ['position'], uniforms: ['worldViewProjection', 'worldView', 'camLocal', 'fwdLocal', 'viewTex', 'dims', 'inside', 'l0', 'l1', 'l2', 'l3', 'c0', 'c1', 'c2', 'c3'], samplers: ['vol', ...cp.texs.map((t) => t.name)], shaderLanguage: BABYLON.ShaderLanguage.WGSL, needAlphaBlending: true });
  mat.alphaMode = BABYLON.Constants.ALPHA_PREMULTIPLIED; mat.backFaceCulling = false; mat.disableDepthWrite = true; mat.needAlphaBlending = () => true; r.mat = mat;
  const mesh = BABYLON.MeshBuilder.CreateBox('volbox-' + n.id, { width: dims[0], height: dims[1], depth: dims[2] }, body.scene);
  mesh.parent = tn; mesh.material = mat; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; r.mesh = mesh;
  mat.setVector3('dims', new BABYLON.Vector3(dims[0], dims[1], dims[2]));
  if (V.honourVisible && f.visible === false) tn.setEnabled(false);
  const srcs = [{ name: 'vol', node: f.voxels, dim: 3 }, ...cp.texs.map((t) => ({ name: t.name, node: t.node, dim: t.dim }))]; r.srcs = srcs;
  srcs.forEach((s) => load(body, r, s));
  const sc = body.scene, lc = [0, 1, 2, 3].map(() => new BABYLON.Vector4(0, 0, 0, 0)), cc = [0, 1, 2, 3].map(() => new BABYLON.Vector3(0, 0, 0));
  const obs = sc.onBeforeRenderObservable.add(() => {
    const c = sc.activeCamera; if (!c || mesh.isDisposed()) return;
    for (const s of srcs) if (!same(s.sig, sigOf(s.node))) load(body, r, s);
    const iw = mesh.getWorldMatrix().clone().invert(), iv = c.getViewMatrix().clone().invert();
    const pw = c.globalPosition || c.position, cl = BABYLON.Vector3.TransformCoordinates(pw, iw), fwdW = BABYLON.Vector3.TransformNormal(new BABYLON.Vector3(0, 0, -1), iv), fl2 = BABYLON.Vector3.TransformNormal(fwdW, iw).normalize();
    mat.setVector3('camLocal', cl); mat.setVector3('fwdLocal', fl2); mat.setVector3('viewTex', fl2.scale(-1));   // viewTex: the slice normal (towards the viewer) in volume axes, what X_ITE's ProjectionVolumeStyle marches along
    mat.setFloat('inside', Math.abs(cl.x) < dims[0] / 2 && Math.abs(cl.y) < dims[1] / 2 && Math.abs(cl.z) < dims[2] / 2 ? 1 : 0);
    if (cp.lights) {
      const V4 = c.getViewMatrix(), ni = body.world && body.world.nodes.find((x) => x.type === 'NavigationInfo'), list = [];
      if (!ni || ni.f.headlight !== false) list.push({ v: [0, 0, 1, 1], col: [1, 1, 1] });      // the headlight: a directional light along the view direction (L points at the viewer)
      for (const l of (body._x3dLights || []).filter((x) => x.isEnabled())) {
        if (list.length >= 4) break; const k = l.intensity, col = [l.diffuse.r * k, l.diffuse.g * k, l.diffuse.b * k];
        if (l.getClassName() === 'DirectionalLight') { const d = BABYLON.Vector3.TransformNormal(l.getShadowDirection().scale(-1), V4).normalize(); list.push({ v: [d.x, d.y, d.z, 1], col }); }
        else { const p = BABYLON.Vector3.TransformCoordinates(l.getAbsolutePosition(), V4); list.push({ v: [p.x, p.y, p.z, 2], col }); }
      }
      for (let i = 0; i < 4; i++) { const it = list[i]; if (it) { lc[i].set(it.v[0], it.v[1], it.v[2], it.v[3]); cc[i].set(it.col[0], it.col[1], it.col[2]); } else { lc[i].set(0, 0, 0, 0); cc[i].set(0, 0, 0); } mat.setVector4('l' + i, lc[i]); mat.setVector3('c' + i, cc[i]); }
    }
  });
  mesh.onDisposeObservable.add(() => { r.dead = true; sc.onBeforeRenderObservable.remove(obs); });
  return r;
};
V.drop = (body, r) => { r.dead = true; try { r.mesh.dispose(false, false); r.mat.dispose(true, true); r.tn.dispose(); } catch (e) { /* gone with the scene */ } for (const s of r.srcs || []) { try { s.tex && s.tex.dispose(); } catch (e) { /* gone */ } } };
V.rebuild = (body, n) => {
  const r = body.rec.get(n.id); if (!r || !r.vol) return;
  const parent = r.tn.parent, chain = r.chain.slice(1); V.drop(body, r);
  const nr = V.build(body, n, parent, chain);
  for (const pr of body.rec.values()) if (pr.kids) { const i = pr.kids.indexOf(r); if (i >= 0) pr.kids[i] = nr; }
};
/* a style or a texture below a volume changed: every volume that has it in its chain draws again with a new shader */
V.touch = (body, node) => {
  for (const r of [...body.rec.values()]) {
    if (!r.vol) continue; const f = r.node.f;
    const used = [].concat(f.renderStyle || [], f.voxels || [], f.gradients || [], f.segmentIdentifiers || []);
    const deep = (x, d = 0) => x === node || (d < 8 && x && x.f && Object.values(x.f).some((v) => (Array.isArray(v) ? v : [v]).some((y) => y && typeof y === 'object' && y.f && deep(y, d + 1))));   // a texture under a Blended under a Composed is four levels down
    if (used.some(deep)) V.rebuild(body, r.node);
  }
};
V.changed = (body, n, field) => { if (field !== 'metadata' && field !== 'bboxCenter' && field !== 'bboxSize' && field !== 'bboxDisplay') V.rebuild(body, n); };

BR.node('VolumeData', {
  component: 'VolumeRendering', level: 1,
  container: 'children',
  defs: {
    bboxCenter: ['SFVec3f', INIT, [0, 0, 0]],
    bboxDisplay: ['SFBool', IO, false],
    bboxSize: ['SFVec3f', INIT, [-1, -1, -1]],
    dimensions: ['SFVec3f', IO, [1, 1, 1]],
    metadata: ['SFNode', IO, null],
    renderStyle: ['SFNode', IO, null],
    visible: ['SFBool', IO, true],
    voxels: ['SFNode', IO, null],
  },
  build(body, n, parent, chain) { return BR.volr.build(body, n, parent, chain); },
  changed(body, n, field) { BR.volr.changed(body, n, field); },
});

/* VolumePickSensor (Picking level 3): VolumePickSensor tests picking intersections using the pickingGeometry against the pickTarget geometry volume.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('VolumePickSensor', {
  component: 'Picking', level: 3,
  container: 'children',
  defs: {
    description: ['SFString', IO, ""],
    enabled: ['SFBool', IO, true],
    intersectionType: ['SFString', INIT, "BOUNDS"],
    isActive: ['SFBool', OUT, false],
    matchCriterion: ['SFString', IO, "MATCH_ANY"],
    metadata: ['SFNode', IO, null],
    objectType: ['MFString', IO, ['ALL']],
    pickedGeometry: ['MFNode', OUT, []],
    pickingGeometry: ['SFNode', IO, null],
    pickTarget: ['MFNode', IO, []],
    sortOrder: ['SFString', INIT, "CLOSEST"],
  },
  // X3DPickSensorNode: once per timestamp the sensor looks at the Shapes under its pickTarget that lie in a PickableGroup it may see (BR.pick, kit.js) and raises isActive and pickedGeometry
  // when the answer changes. The picking geometry is read in the frame of the sensor's parent. BOUNDS: oriented box against oriented box. GEOMETRY: the convex hull of the picking geometry (any geometry the body reads, primitives included) against the convex hull of the target (GJK).
  build(body, n, parent) { n._tn = parent; return null; },
  tick(n) { BR.pick.tick(n, 'volume'); },
});

/* WaveShaper (Sound level 2): WaveShaper node represents a nonlinear distorter that applies a wave-shaping distortion curve to the signal.
   Field table generated from X3DUOM 4.0 by driver.py scaffold; the behaviour below is hand written. */
BR.node('WaveShaper', {
  component: 'Sound', level: 2,
  container: 'children',
  defs: {
    channelCount: ['SFInt32', IO, 0],
    channelCountMode: ['SFString', IO, "MAX"],
    channelInterpretation: ['SFString', IO, "SPEAKERS"],
    children: ['MFNode', IO, []],
    curve: ['MFFloat', IO, []],
    description: ['SFString', IO, ""],
    elapsedTime: ['SFTime', OUT, 0],
    enabled: ['SFBool', IO, true],
    gain: ['SFFloat', IO, 1],
    isActive: ['SFBool', OUT, false],
    isPaused: ['SFBool', OUT, false],
    metadata: ['SFNode', IO, null],
    oversample: ['SFString', IO, "NONE"],
    pauseTime: ['SFTime', IO, 0],
    resumeTime: ['SFTime', IO, 0],
    startTime: ['SFTime', IO, 0],
    stopTime: ['SFTime', IO, 0],
    tailTime: ['SFTime', IO, 0],
  },
  /* A distortion: curve maps the input (-1..1) to the output through the list of values, oversample NONE, 2X or 4X sets how finely the shaping is done. A curve with fewer than two values
     is two zeros, as in X_ITE 16.6.0 (Web Audio takes at least two). */
  init: BR.snd.init,
  receive: BR.snd.receive,
  tick(n, now) { BR.td.tick(n, now); },
});

BR.snd.types.WaveShaper = {
  OVER: { NONE: 'none', '2X': '2x', '4X': '4x' },
  make: (c) => c.createWaveShaper(),
  apply(n) {
    const w = n._au.proc, f = n.f; if (!w) return;
    const cv = f.curve || []; w.curve = cv.length < 2 ? new Float32Array(2) : Float32Array.from(cv);
    w.oversample = BR.snd.types.WaveShaper.OVER[f.oversample] || 'none';
  },
};

/* Import preflight, not an X3D validator or a rendering-conformance verdict.
   Keep recognition separate from fidelity. The bundle supplies a snapshot of
   NODES.json; the active DEFS table, not that tracker, decides recognition. */
BR.capabilities = () => ({
  schemaVersion: 1,
  scope: 'reader-recognition-only',
  registeredTypes: Object.keys(DEFS).sort(),
});

BR.inspect = function (text, options = {}) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Fidelity preflight: invalid XML');
  const root = doc.documentElement;
  if (!root || root.nodeName !== 'X3D') throw new Error('Fidelity preflight: expected X3D root');
  const scene = Array.from(root.children).find((e) => e.nodeName === 'Scene');
  if (!scene) throw new Error('Fidelity preflight: expected Scene');
  const catalog = options.catalog || BR.fidelityCatalog || {};
  const report = { schemaVersion: 1, scope: 'import-preflight',
    conformance: 'not-assessed', rendering: 'not-assessed',
    counts: { occurrences: 0, recognized: 0, unrecognized: 0 },
    types: [], diagnostics: [], parserWarnings: [] };
  const types = new Map(), emitted = new Set(), defs = new Map();
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const structural = new Set(['ROUTE', 'ProtoDeclare', 'ProtoInterface', 'ProtoBody', 'ExternProtoDeclare', 'IS', 'connect', 'field', 'fieldValue']);
  const add = (code, nodeType, message, detail = {}) => {
    const key = code + ':' + nodeType + ':' + (detail.field || '');
    if (emitted.has(key)) return;
    emitted.add(key);
    report.diagnostics.push({ code, severity: 'warning', nodeType, message, ...detail });
  };
  const list = (e, name, d) => e.hasAttribute(name) ? numList(e.getAttribute(name)) : d;
  const visit = (e, dropped) => {
    const type = e.nodeName, language = structural.has(type), known = own(DEFS, type);
    const tracked = own(catalog, type) ? catalog[type] : null;
    if (!language) {
      report.counts.occurrences++;
      report.counts[known ? 'recognized' : 'unrecognized']++;
      if (!types.has(type)) types.set(type, { type, occurrences: 0, recognized: known,
        trackerStatus: tracked ? tracked.status : 'untracked',
        fidelity: tracked && tracked.status === 'gap' ? 'known-gap' : 'unverified',
        insideUnrecognizedSubtree: 0 });
      const row = types.get(type); row.occurrences++;
      if (dropped) row.insideUnrecognizedSubtree++;
      if (!known) add('unrecognized-node', type, 'Not registered in this bundle; the reader skips this node and its subtree.');
      if (known && tracked && tracked.status === 'gap')
        add('tracked-gap', type, tracked.note || 'The tracker records incomplete behavior or fidelity.');
      if (e.hasAttribute('DEF')) defs.set(e.getAttribute('DEF'), type);
      const useType = e.hasAttribute('USE') && defs.get(e.getAttribute('USE'));
      if (useType && ['Transform', 'Shape', 'Switch'].includes(useType))
        add('shared-render-occurrences', useType, 'The body retains one render record per shared node; updates can miss earlier USE occurrences.');
      if (known && !['Script', 'ComposedShader', 'ProtoInstance'].includes(type)) {
        for (const a of e.attributes) if (!SKIP_ATTR.has(a.name) && !a.name.includes(':') && !own(DEFS[type], a.name))
          add('unrecognized-field', type, 'The reader ignores this field.', { field: a.name });
      }
      if (type === 'Transform') {
        const s = list(e, 'scale', [1, 1, 1]), sr = list(e, 'scaleOrientation', [0, 0, 1, 0]);
        if (sr[3] && (s[0] !== s[1] || s[1] !== s[2])) add('transform-shear', type,
          'Rotated nonuniform scale may introduce shear; the Babylon body decomposes the matrix and drops shear.');
      }
      if (type === 'IndexedFaceSet') add('indexed-face-set-fidelity', type,
        'The body uses fan triangulation and incomplete normal, color-index and UV rules; field recognition does not establish mesh fidelity.');
      if (type === 'ColorRGBA') add('vertex-alpha', type,
        'Some geometry/material paths replace vertex alpha with one; transparency requires rendering validation.');
      if (type === 'TextureCoordinateGenerator') add('generated-uv', type,
        'Camera and reflection modes use an object-space approximation in the bridge body.');
      if (type === 'ComposedShader') add('shader-port-required', type,
        'On WebGPU only explicitly ported shader programs render. On the WebGL2 backend the file\'s own GLSL runs as written (bridge/src/composed-glsl.js): X3D binding attributes, matrices, x3d_Material and x3d_LightSource, fields; a program that does not compile falls back to its Material.');
      if (type === 'Script' && BR.allowScripts !== true) add('scripts-disabled', type,
        'Scene scripts are disabled unless the host explicitly enables them.');
      if (type === 'ProtoInstance') add('prototype-preflight', type,
        'This source census does not prove expanded prototype fidelity.');
    } else if (type === 'ProtoDeclare' || type === 'ExternProtoDeclare' || type === 'ProtoInstance') {
      add('prototype-preflight', type, 'This source census does not prove expanded prototype fidelity or external prototype loading.');
    }
    for (const c of e.children) visit(c, dropped || (!known && !language));
  };
  for (const e of scene.children) visit(e, false);
  for (const e of root.getElementsByTagName('unit')) {
    if (Number(e.getAttribute('conversionFactor')) !== 1) add('unit-conversion', 'unit',
      'The reader does not apply nondefault unit declarations.', { field: e.getAttribute('category'), conversionFactor: e.getAttribute('conversionFactor') });
  }
  report.types = Array.from(types.values()).sort((a, b) => a.type.localeCompare(b.type));
  report.summary = report.diagnostics.length ? 'limitations-reported' : 'no-known-limitations-detected';
  return report;
};

// Attach the report to every import made through this bundle, without changing
// permissive rendering. No Script, fetch, tick or Babylon operation runs during
// preflight. Hosts may disable the extra XML pass for measured large-file needs.
{
  const parse = parseX3D;
  parseX3D = function (text) {
    const report = BR.fidelityEnabled === false ? null : BR.inspect(text);
    const world = parse(text);
    if (report) {
      report.parserWarnings = world.warnings.slice();
      if (report.parserWarnings.length) report.summary = 'limitations-reported';
      world.fidelity = report;
    }
    return world;
  };
  R.parseX3D = parseX3D;
}

R.bridge.fidelityCatalog = {"AcousticProperties":{"status":"bridged","note":""},"Analyser":{"status":"bridged","note":"the data outputs are filled once per frame while the node is active (the test rig draws about 3 frames per second in our reader); the window is the last fftSize samples at that moment, so single samples are not compared between the engines, only rms, frequency and the peak bin; smoothingTimeConstant is read back from the audio node, not measured as a time response; the noise floor of the spectrum (bins away from the peak) is not compared"},"Anchor":{"status":"bridged","note":"only a #Viewpoint url is followed in the test; any other url goes to body.opts.onAnchor, a page without a handler gets a note and stays where it is (X_ITE 16.6.0 loads the url itself: the bridge never loads a world, that is the host's job); javascript: urls are refused on purpose; target= in parameter is passed to onAnchor, not acted on; autoRefresh and autoRefreshTimeLimit are held, since the bridge loads nothing there is nothing to refresh; the stock body does not report isBound for the first Viewpoint at load (X_ITE does), so the test binds V1 first"},"Appearance":{"status":"base","note":""},"Arc2D":{"status":"bridged","note":"lines are not pickable, so the check is the picture (silhouette overlap and the mean colour of the drawn pixels, SwiftShader CPU raster) plus the segment count between the engines (X_ITE vertex pairs through its internal getVertices, a private API) and one line mesh in our body; line width is one pixel in both, ours is an anti-aliased ribbon"},"ArcClose2D":{"status":"bridged","note":"compared by pointer-over probes, the triangle count and the picture; texture mapping and lighting of ArcClose2D are not compared with X_ITE"},"AudioClip":{"status":"base","note":""},"AudioDestination":{"status":"bridged","note":"the audio only plays once the page's audio context is allowed to run (a click or key on the page, or the browser's autoplay flag in the test); this is the browser's rule, not the bridge's; the signal is compared at the node's output stage, not at the loudspeaker (the test browser has no output device), so which physical device a real id reaches is not compared, only that the id is accepted or refused and the signal is unchanged"},"Background":{"status":"base","note":""},"BallJoint":{"status":"gap","note":"the bridge solves joints as velocity rows with a 0.2 per step error correction; a long chain of joints needs more iterations; anchor outputs are local to each body, as in X_ITE; changing anchorPoint after load does not move the joint (it is fixed from the initial poses); forceOutput ALL raises every output of the node"},"Billboard":{"status":"base","note":""},"BiquadFilter":{"status":"bridged","note":"the field gain is the input stage (as in X_ITE); the biquad's own gain (what makes PEAKING and the shelves boost or cut) is never set in either engine, so those three types are flat; a time dependent node here only keeps the clock (isActive, isPaused, elapsedTime); the signal passes whether or not it is active, as in X_ITE; the phase response is not compared, only the magnitude"},"BlendedVolumeStyle":{"status":"gap","note":"X_ITE 16.6.0 names the weight functions ALPHA0 / ALPHA1 (first and second volume) while the schema says ALPHA1 / ALPHA2: its ALPHA1 and ONE_MINUS_ALPHA1 write a stray space into the shader (blendColor_ 12 .a) so the whole volume vanishes, and ALPHA2 / ONE_MINUS_ALPHA2 fall back to CONSTANT; the bridge reads the schema names and keeps ALPHA0 as an alias of ALPHA1; two BlendedVolumeStyle nodes in one X_ITE volume (two in a Composed, one inside another) are a GLSL redefinition and draw nothing; the bridge draws any number; the second volume is read through the default ramp (red channel only) as in X_ITE, so its green, blue and alpha never matter; a nested style reads the second volume (its gradient and its alpha), X_ITE rewrite of x3d_Texture3D[0]; only an OpacityMapVolumeStyle is tested nested here; the weight transfer function is read from a PixelTexture only (nearest below 16 texels, first channel)"},"BooleanFilter":{"status":"base","note":""},"BooleanSequencer":{"status":"base","note":""},"BooleanToggle":{"status":"bridged","note":""},"BooleanTrigger":{"status":"bridged","note":""},"BoundaryEnhancementVolumeStyle":{"status":"gap","note":"the numbers depend on the 400 slice count and the 8 bit blend of X_ITE for faint samples; the bridge adds up the same alpha in float, the tolerance is 10 levels; pow(0, 0) is hardware defined and is not tested; the surfaceNormals field does not exist on this node"},"BoundedPhysicsModel":{"status":"gap","note":"colour is compared: a quad particle is lit like a surface (emissive + diffuse x headlight, white for this Material); ours is 255 white, X_ITE 16.6.0's mean over its drawn pixels is about 200 (its edges are blended), fg tolerance 70; no fade at the end of life without a colorRamp (as X_ITE); the bounds are tested in ours from the particle list (a box of 3 x 2 x 2 holds every particle, which reflect at the faces); X_ITE's particle positions are not read, its picture is compared by extent"},"Box":{"status":"base","note":""},"BufferAudioSource":{"status":"bridged","note":"a sound loaded from url is decoded by the browser at the audio context's own rate (44100 Hz in the test rig), so sampleRate and bufferLength read back the resampled values (a 1600 sample 8 kHz file reads 44100 and 8820), identical in both engines; the file formats and the network loading of other schemes than data: are not compared; the field is bufferLength in X_ITE 16.6.0 and bufferlength (lowercase l, output only) in the X3D 4.0 XSD and UOM; both names exist here and the test uses the X_ITE one at run time, because the XSD one cannot be written; a pause stops the source and resume starts it again at the paused position, since a Web Audio buffer source cannot pause; autoRefresh and autoRefreshTimeLimit are held, not acted on; loopStart and loopEnd are set on the source but the looped part is not measured; a url that is not a data: or same-origin file is not fetched in the test; X_ITE 16.6.0 reports bufferDuration -1 (not the UOM's 0) from the start while load is TRUE and nothing has loaded; the bridge does the same"},"CADAssembly":{"status":"bridged","note":""},"CADFace":{"status":"bridged","note":""},"CADLayer":{"status":"bridged","note":""},"CADPart":{"status":"bridged","note":""},"CartoonVolumeStyle":{"status":"gap","note":"X_ITE measures the angle against the direction eye to sample (not sample to eye), so the faces turned towards the eye are dropped and the far side of the cube shows; the bridge copies that (a convex cube looks the same either way); colorSteps 4 puts the 45 degree band exactly on a band edge, so it is not tested; the colours' alpha is not used"},"ChannelMerger":{"status":"bridged","note":"a child past the 32nd is not connected (as in X_ITE); adding or removing children at run time rebuilds the merger on the next tick; the merge of children that have more than one channel each (they are mixed down to one before the merger, a Web Audio rule) is not compared"},"ChannelSelector":{"status":"bridged","note":"only two channels are exercised; a selection past the channels of the input gives silence in Web Audio (not tested)"},"ChannelSplitter":{"status":"bridged","note":"a node past the 32nd in outputs is not connected (as in X_ITE); the splitter's own channel count (the number of nodes in outputs) is compared as a setting, the signal only for two outputs"},"Circle2D":{"status":"bridged","note":"lines are not pickable, so the check is the picture (silhouette overlap and the mean colour of the drawn pixels, SwiftShader CPU raster) plus the segment count between the engines (X_ITE vertex pairs through its internal getVertices, a private API) and one line mesh in our body; line width is one pixel in both, ours is an anti-aliased ribbon"},"ClipPlane":{"status":"base","note":""},"CollidableOffset":{"status":"gap","note":"X_ITE 16.6.0 reads the translation and rotation of a CollidableOffset or CollidableShape only when the node first receives an event: a file that sets them and never touches them leaves the shape at the body origin so there it rests at 0.5 where the bridge rests at 1.5 (each engine is checked against its own value); the bridge applies them from the start; only translation and rotation of the offset are applied; the offset of an offset adds up"},"CollidableShape":{"status":"gap","note":"box and sphere shapes are exact; cylinder and cone use their bounding sphere; indexed face sets and other geometry are not collided; a shape's own translation and rotation are used; enabled is read when the world is built"},"Collision":{"status":"gap","note":"the group does nothing about collision: navigation never collides in the bridge, so isActive and collideTime never fire (X_ITE 16.6.0 fires them only when the navigation collides with the group); the proxy is held and not drawn"},"CollisionCollection":{"status":"gap","note":"friction is one Coulomb coefficient for each contact (frictionCoefficients.x, or 0.5 when FRICTION_COEFFICIENT-2 is not applied); X_ITE 16.6.0 multiplies the two bodies' values, so it slides twice as far here (3.27 m against 1.63 m); X_ITE 16.6.0 sets a body's restitution only if the body's own speed is at least minBounceSpeed when the bounce is configured, and a fixed wall or ground has speed 0, so nothing bounces off it unless minBounceSpeed is 0 (the fixture sets 0); the bridge bounces when the speed of the contact reaches minBounceSpeed; X_ITE 16.6.0 only knows the appliedParameters spelling FRICTION_COEFFICIENT_2, the 4.0 XSD and spec say FRICTION_COEFFICIENT-2, so a valid scene never gets its friction in X_ITE; surfaceSpeed, slipFactors, softnessConstantForceMix, softnessErrorCorrection and the second friction value (rolling friction in Bullet) are kept and not used; collidables is kept and not used: bodies collide through their own geometry, as in X_ITE"},"CollisionSensor":{"status":"gap","note":"isActive, intersections and contacts of an impact are not asserted: X_ITE sees an impact for one sub-step, the bridge for one of its 1/240 s steps; both are noisy; the events of one frame come in the order isActive, intersections, contacts (X_ITE: the same timestamp); the fixture reads values, not order; enabled is read only at load and when collider is written, as X_ITE 16.6.0 does; the specification says enabled switches the node"},"CollisionSpace":{"status":"gap","note":"enabled and useGeometry are not read (X_ITE 16.6.0 does the same); the specification says they switch the space and select the geometry; the bounding box fields are kept and never used"},"Color":{"status":"base","note":""},"ColorChaser":{"status":"bridged","note":"the intermediate values are pinned against X_ITE 16.6.0 as a curve: ours runs on a virtual clock (0.05 s steps), X_ITE on the real one (frames of about 17 ms), both measured from the isActive true event; every X_ITE sample must match ours interpolated within +-0.05 s of the same elapsed time; the worst difference is relative to the largest value on the curve (at least 1) and is bounded at 0.05: ours is interpolated linearly across the kink where the red channel saturates, which is most of the difference (colour path blue to red through magenta, checked sample by sample)"},"ColorDamper":{"status":"bridged","note":"the intermediate values are pinned against X_ITE 16.6.0 as a curve: ours runs on a virtual clock (0.05 s steps), X_ITE on the real one (frames of about 17 ms), both measured from the isActive true event; every X_ITE sample must match ours interpolated within +-0.05 s of the same elapsed time (bound 0.03); X_ITE 16.6.0 never reports isActive false when the hue path crosses the 0/1 seam; the curve itself agrees (documented in xiteDisagrees)"},"ColorInterpolator":{"status":"base","note":""},"ColorRGBA":{"status":"base","note":""},"ComposedCubeMapTexture":{"status":"base","note":""},"ComposedShader":{"status":"base","note":"WebGL2 backend: the file's GLSL ShaderParts run as written (bridge/src/composed-glsl.js) with the X3D binding (x3d_Vertex / x3d_Normal / x3d_TexCoord0 / x3d_Color, x3d_ModelViewMatrix, x3d_ProjectionMatrix, x3d_ModelViewProjectionMatrix, x3d_NormalMatrix, x3d_ModelMatrix, x3d_ViewMatrix, x3d_CameraSpaceMatrix, x3d_Material, x3d_LightSource / x3d_NumLights, author fields by their GLSL type, sampler2D textures); fixture ComposedShader.x3d checks pixels on WebGL2. WebGPU: WGSL ports of known programs only, others drawn with their Material."},"ComposedTexture3D":{"status":"gap","note":"XSD finding: x3d-4.0.xsd writes the texture field of a ComposedTexture3D as an xs:sequence of ImageTexture, PixelTexture, MovieTexture, ProtoInstance repeated, not an xs:choice, so the slices must come in fours in that order and two ImageTextures do not validate; the fixture is checked against the XSD with that sequence made a choice (the receipt says so); the image field of a PixelTexture3D takes decimal numbers only in the XSD (no 0x hex); Babylon side: a WGSL ShaderMaterial over a RawTexture3D, shaded by the headlight (when NavigationInfo.headlight is TRUE) and by up to four lights that are on, as one-sided Lambert terms on the viewer-facing side; a spot light acts as a point light (no cone) and no light has attenuation, radius or global scope for a volume; the same shader as PixelTexture3D, compared there with X_ITE 16.6.0 on a lit box with a DirectionalLight and a PointLight (silhouette 0.95, mean abs diff 3.0 of 255, Chromium 153 SwiftShader); TextureProperties anisotropy and mipmaps are not applied to volumes"},"ComposedVolumeStyle":{"status":"gap","note":"X_ITE 16.6.0 and the bridge chain the styles (each replaces the colour it gets) where the specification text can be read as a sum; the bridge copies 16.6.0; only OpacityMapVolumeStyle, BlendedVolumeStyle, ProjectionVolumeStyle (dropped) and a nested Composed are tested here; the other styles use the same chain call; a Blended inside a Composed reads its second volume and the run-time changes of its texture rebuild the shader (BR.volr.touch walks the whole chain), not tested by picture"},"Cone":{"status":"base","note":""},"ConeEmitter":{"status":"base","note":""},"Contact":{"status":"gap","note":"body1, body2, geometry1, geometry2: the bridge fills them, X_ITE leaves them null (checked on each side); the sign of contactNormal depends on the order of the pair and flips with nested shapes: only its length and axis are asserted; a Contact routed to set_contacts is held and does nothing, as in X_ITE"},"Contour2D":{"status":"bridged","note":"a Contour2D draws nothing by itself; what is compared is the run of u-v points a NurbsTrimmedSurface would read (X_ITE addTrimmingContour with no offset and unit scale, ours spec.contour), the list order and the add / remove rules"},"ContourPolyline2D":{"status":"bridged","note":"the node is data: nothing is drawn where it sits; the point list it gives to a Contour2D, a swung surface or a swept surface is what is compared, in both engines"},"Convolver":{"status":"bridged","note":"three channels, or more than four, are refused by Web Audio; the bridge keeps the previous response (X_ITE throws); the response is built at the audio context's own sample rate, as in X_ITE; the sample rate dependent numbers (the 10 ms delay) are taken from the page's audio context at run time; stereo and four channel responses are not compared with the signal, only the single channel one; numberOfChannels is a Convolver field in X_ITE 16.6.0 but is not in the X3D 4.0 UOM or XSD; the bridge has it as in X_ITE (set at run time only, since the XSD cannot write it)"},"Coordinate":{"status":"base","note":""},"CoordinateChaser":{"status":"bridged","note":"the intermediate values are pinned against X_ITE 16.6.0 as a curve: ours runs on a virtual clock (0.05 s steps), X_ITE on the real one (frames of about 17 ms), both measured from the isActive true event; every X_ITE sample must match ours interpolated within +-0.05 s of the same elapsed time (bound 0.02, measured 0.003): list of 2 from the initial value, grown to 3 points, shrunk to 2; a list that changes length mid-chase restarts the chase at the new length with a new tail at 0; the end state (5 5 5, 6 6 6 after a change at 0.3 s) agrees with X_ITE, the frame of the change is not pinned"},"CoordinateDamper":{"status":"bridged","note":"the intermediate values are pinned against X_ITE 16.6.0 as a curve: ours runs on a virtual clock (0.05 s steps), X_ITE on the real one (frames of about 17 ms), both measured from the isActive true event; every X_ITE sample must match ours interpolated within +-0.05 s of the same elapsed time (bound 0.02, measured 0.007): list of 2 from the initial value, grown to 3 points, shrunk to 2; a list that changes length mid-damping restarts at the new length with a new tail at 0; the end state agrees with X_ITE, the frame of the change is not pinned"},"CoordinateDouble":{"status":"gap","note":"the points are kept as 32-bit floats (the geometry code reads Float32Array); doubles finer than about 7 digits or larger than 3e38 are not kept; only the triangle positions are compared with X_ITE (pointer hit and miss), not shading"},"CoordinateInterpolator":{"status":"bridged","note":""},"CoordinateInterpolator2D":{"status":"bridged","note":""},"Cylinder":{"status":"base","note":""},"CylinderSensor":{"status":"bridged","note":"compared with X_ITE 16.6.0 numerically: trackPoint_changed and rotation_changed in cylinder mode (off-axis press), in disk mode (axisRotation turns the axis to the view direction) and with minAngle/maxAngle; rotations compared as quaternions (X_ITE writes the same turn with the axis flipped and the angle negated); unlike X_ITE the angle accumulates past a half turn (X_ITE returns a rotation of at most 180 degrees, so a full drag around the axis jumps back); a deliberate difference, quality over match; isOver is picked once per animation frame and keeps its value while a drag is active"},"DISEntityManager":{"status":"gap","note":"no entity is ever added or removed: the manager does not listen for ESPDUs, and nothing here can be tested without a network; the mapping children are held and never drawn"},"DISEntityTypeMapping":{"status":"gap","note":"the url is held and never fetched (X_ITE measured 0 requests; the bridge issues none either); a mapping can never be resolved because no entity is ever received; autoRefresh never fires"},"Delay":{"status":"bridged","note":"Web Audio takes a maximum above 0 and below 180 s; X_ITE throws outside that, the bridge holds maxDelayTime to 0.001..179.999 (not tested, since X_ITE cannot be asked)"},"DirectionalLight":{"status":"bridged","note":"shadows and shadowIntensity are read and not used (no shadow generator is made); ambientIntensity feeds Babylon's one scene ambient colour (the sum over the lights that are on, times material ambientIntensity * diffuseColor, compared with X_ITE 16.6.0 in the picture, mad 1.6); a light with global FALSE adds its ambient to every shape, not only its group; global FALSE lights the meshes below the parent group; meshes added later are picked up when the mesh count changes (checked in our body)"},"Disk2D":{"status":"gap","note":"the circle is a 96 segment polygon (X_ITE 16.6.0 uses its own polygon): silhouettes agree to about a pixel in the picture, not vertex for vertex; the texture coordinates are planar (the disk mapped on the unit square); they are not compared with X_ITE"},"DoubleAxisHingeJoint":{"status":"gap","note":"the bridge builds the hinge-2 joint (anchors meet, the axes stay at 90 degrees, a motor and limit on each); X_ITE 16.6.0 builds a plain btHingeConstraint about axis1, so axis2 does nothing there; desiredAngularVelocity1 and 2 with maxTorque1 and 2 turn the hinges in the bridge; X_ITE ignores them; suspensionForce and suspensionErrorCorrection are kept and not used"},"DynamicsCompressor":{"status":"bridged","note":"the compressor's time response (attack and release as a function of time) is not compared, only the settled level; Web Audio's compressor adds a makeup gain and a look-ahead of about 6 ms that no X3D field controls; the reduction output is read once per frame (3 frames per second in our reader)"},"EaseInEaseOut":{"status":"bridged","note":""},"EdgeEnhancementVolumeStyle":{"status":"gap","note":"a flat region has no gradient and is dropped, so a constant volume draws nothing with this style (tested in the Silhouette fixture); edgeColor's alpha is not used; edgeColor mixing needs a normal that is not along the view axis; it is covered by the formula and the rotated-view test is left to the next batch"},"ElevationGrid":{"status":"base","note":""},"EspduTransform":{"status":"gap","note":"the bridge copies X_ITE: translation, rotation, scale, center, scaleOrientation of an EspduTransform are not applied (the specification says they place the entity like a Transform); no dead reckoning, no network (isStandAlone never fires), no articulation parameters; the DIS traffic cannot be tested from a scene file; bboxDisplay draws no wire cube in the bridge (no shared bbox helper yet); X_ITE draws one"},"ExplosionEmitter":{"status":"gap","note":"colour is compared: a quad particle is lit like a surface (emissive + diffuse x headlight, white for this Material); ours is 255 white, X_ITE 16.6.0's mean over its drawn pixels is about 200 (its edges are blended), fg tolerance 70; no fade at the end of life without a colorRamp (as X_ITE); particle age at the shot differs between the engines on this CPU raster (ours runs on elapsed time at about 3 frames per second under SwiftShader), so the extent is compared with a wide bound and the speed is checked from the particle list in our body"},"Extrusion":{"status":"gap","note":"compared in the picture by silhouette and mean colour (SwiftShader CPU raster); creaseAngle smoothing, texture coordinates of the caps and degenerate frames (a spine that doubles back, collinear spine points) are not compared with X_ITE"},"FillProperties":{"status":"bridged","note":"a shape with filled=false and hatched=false is not drawn but still answers the pointer, as in X_ITE 16.6.0 (the 4.0 text does not say); compared by pointer-over probes; the 19 hatch patterns are drawn in screen space, one texel per pixel, like X_ITE 16.6.0 (the masks are derived from its hatching images); compared in the picture with styles 3, 6, 12 and 17 (silhouette 0.96, mean abs diff 1.8 of 255 on SwiftShader); the pixel scale of a high-density screen is not read (scale 1)"},"FloatVertexAttribute":{"status":"base","note":""},"Fog":{"status":"base","note":""},"FogCoordinate":{"status":"gap","note":"compared with X_ITE 16.6.0 in the picture (silhouette 1.0, mean abs diff 1.1 of 255, Chromium 153 SwiftShader); only IndexedTriangleSet and the bridged geometry sets take a fogCoord; IndexedFaceSet and the others the stock reader draws do not have the field; the fog is a second copy of the mesh drawn over the first with vertex alpha = depth, so it blends after the surface is tone mapped (X_ITE blends inside the shader); vertices past the end of depth read as 0 (clear); the world Fog is new to the bridge (stock body never drew it): it fogs every mesh no LocalFog covers; all fogs share the fog law of the first active one"},"FontStyle":{"status":"base","note":""},"ForcePhysicsModel":{"status":"base","note":""},"Gain":{"status":"bridged","note":"a Gain has no Web Audio node of its own beyond the input stage (as in X_ITE); channelCount, channelCountMode and channelInterpretation are compared as settings, not as a channel mix with a multichannel signal (the ChannelMerger test does that)"},"GeneratedCubeMapTexture":{"status":"gap","note":"measured against X_ITE 16.6.0 on a mirrored ball with face colours (Chromium 153 SwiftShader): the three visible face patches sit at the same places, silhouette overlap 0.73, mean abs diff 2.2 of 255; ours draws the top (blue) patch taller; not closed; the faces of the cube are not turned like X_ITE's (flat colours cannot show it); the picture is taken from the origin of the ball in world space, not in the camera space of X_ITE's cube; the probe renders meshes as they are: it does not draw the Background spheres of other layers"},"GeoCoordinate":{"status":"gap","note":"the geometry reads the converted points; set1Point and the inverse of the conversion are not reachable from a scene file; UTM and GC are checked in the unit maths of the bridge (BR.geo, numbers from X_ITE) not by picture"},"GeoElevationGrid":{"status":"gap","note":"the grid is drawn per triangle with the unweighted normals of X_ITE (the average depends on the triangulation); only the facets and the smooth ridge pixels are tested; set_height is checked in the interpolation fixture style (an event) and not drawn here; tangent is not made (X_ITE builds it for normal maps; the bridge draws no normal maps from it)"},"GeoLOD":{"status":"gap","note":"children are fetched at first entry to level 1 and never unloaded: the \"fetched once\" rule is not counted in the fixture; level_changed before children is the order in X_ITE and in the bridge; the fixture does not assert event order (the runner reads values); the root is kept on screen until all four children are finished, so a slow child delays the picture, not level_changed (not tested: data: urls arrive at once); bboxDisplay and the bounding box of a GeoLOD are not implemented"},"GeoLocation":{"status":"gap","note":"the placement matrices of the geocentric (no origin) cases are checked in our node only: X_ITE has no way to read them back, the picture tests use the rotateYUp origin; the node drawn is a Babylon TransformNode, whose world matrix is 32 bit: without a GeoOrigin a point 6.4e6 m from the centre of the earth is only good to about half a metre in the picture"},"GeoMetadata":{"status":"gap","note":"the url is held, never fetched (X_ITE requests nothing either); summary keywords are not interpreted; nothing here can show that no request left the page: the bridge has no fetch in the node, checked by reading the code"},"GeoOrigin":{"status":"gap","note":"only GD and UTM and GC geoSystems with the WE and IN style ellipsoids are exercised in the unit checks of BR.geo; the picture tests use GD WE; a plain list handed to a double field of X_ITE 16.6.0 (a harness slip, now converted to SFVec3d) turns the picture to nothing and a second set kills the page; the origin is read at use: a change of geoSystem of an existing GeoOrigin at run time is not tested (the field is initializeOnly)"},"GeoPositionInterpolator":{"status":"gap","note":"when a key sits on the GeoOrigin its local vector is zero and both engines give the same odd point (lon 7.04, 88.5 km below the ellipsoid at the middle of 0 to 20 degrees): the case is kept because the two agree; the great-circle path pivoting on the GeoOrigin is X_ITE's own choice (a defect against any sane reading); the bridge copies it so the numbers agree; the interpolation is not linear in latitude, longitude and height, which a reader of the specification may expect; UTM keys are not tested here: the unit maths of the bridge covers UTM, the interpolator uses the same conversion"},"GeoProximitySensor":{"status":"gap","note":"a sensor inside a Transform reports geoCoord_changed of the local position (X_ITE's shortcut), not the viewer's geographic position; X_ITE sends isActive false and exitTime twice when the sensor is disabled while active: the bridge sends them once (the fixture asserts at least one); the viewer's own navigation (mouse, keys) is not simulated: the camera is moved by writing the Viewpoint position; events carry the pose of the camera in the same frame (no frame of lag as in X_ITE)"},"GeoTouchSensor":{"status":"gap","note":"hitGeoCoord under a Transform or GeoLocation is wrong on purpose (X_ITE converts the local point as if it were in the GeoOrigin frame); the specification wants the true position of the hit; the bridge reports a click as one press and release (isActive true then false, touchTime); the hit outputs are sent again after it, X_ITE sends them after press and release too; hitPoint repeats with every pointer move in X_ITE, once per move here; hover events repeat on every pointer move in both engines; the fixture checks values, not counts"},"GeoTransform":{"status":"gap","note":"a scale under a non-zero scaleOrientation that is not uniform is a shear, which the node cannot hold (dropped, noted by the body); the matrix is computed in double precision, drawn through a 32 bit Babylon world matrix"},"GeoViewpoint":{"status":"gap","note":"X_ITE 16.6.0 and the 4.0 schema have no set_position, set_orientation, position_changed, geoCoord, elevationScale or navType on GeoViewpoint: none is implemented; navigation does not write `position`; the speed is computed, not used by a navigation mode in this bridge; near 0.125 and far 1e9 as in X_ITE: with Babylon's depth buffer the far range costs precision at long distances (X_ITE draws the GeoViewpoint with a logarithmic depth buffer)"},"Group":{"status":"base","note":""},"HAnimDisplacer":{"status":"bridged","note":"a vertex weighted over several joints is displaced before skinning (Babylon MorphTarget, the glTF order); X_ITE 16.6.0 adds joint rotation * (displacement * weight) after skinning with the rotation of the displacer's joint alone: identical (<= 1e-7 on the rig) for a vertex that follows the displacer's joint alone and at the rest pose, 0.053 (weight 0.5) to 0.106 (weight 1) world units apart on the half J0 / half J1 ring of this fixture for a 0.3 unit displacement in the 45 degree pose; a displacer on a segment moves the segment's own vertices in the segment's frame; X_ITE 16.6.0 rotates the displacement by the segment's matrix in the humanoid's frame and the shape's own transform rotates it again, so a bent segment collapses to a sliver there (see the bent shot); the bridge draws the intended rectangle"},"HAnimHumanoid":{"status":"bridged","note":"skinNormal, skinBindingCoords and skinBindingNormals are stored; neither engine uses them (X_ITE 16.6.0 reads skinCoord only): the skin normals follow the bone matrices in the shader (X_ITE blends the inverse transpose per joint, the same for rotations, different under non-uniform joint scale); only IndexedFaceSet and IndexedTriangleSet skin shapes are skinned (a vertex's coordinate index is known); a vertex with more than 8 joint influences keeps the 8 largest, X_ITE has no limit; the viewpoints, joints, segments and sites lists are references (not drawn twice)"},"HAnimJoint":{"status":"bridged","note":"llimit, ulimit, limitOrientation and stiffness are stored and routed but limit nothing: neither engine solves joint limits (X_ITE 16.6.0 does not either)"},"HAnimMotion":{"status":"bridged","note":""},"HAnimSegment":{"status":"bridged","note":"mass, centerOfMass and momentsOfInertia are stored and routed, no engine uses them (physics belongs to the RigidBodyPhysics group)"},"HAnimSite":{"status":"bridged","note":"a Viewpoint inside a site of the humanoid's viewpoints list is not bound from the site in the bridge (the site is a Transform; HAnim viewpoints are not navigation viewpoints)"},"ImageCubeMapTexture":{"status":"gap","note":"measured against X_ITE 16.6.0 on a mirrored ball with six flat face colours (Chromium 153 SwiftShader): silhouette overlap 0.99 and mean abs diff 10.4 of 255 over the ball region (0.87 and 15.9 over the whole frame, which holds the X_ITE badge), the six face colours land at the same places (pixel probes) but our face borders are soft and curved differently from X_ITE's hard diagonal borders (Babylon samples the cube per pixel with a linear filter, X_ITE per vertex coordinate); not closed; the Material is added to the reflection, not multiplied with it; the reflection is of the world (it does not turn with the camera as CAMERASPACEREFLECTIONVECTOR does in X_ITE); flat face colours cannot show if the face images are turned like X_ITE's; a 2:1 panorama is converted but its orientation is not compared; KTX2 and DDS are not read"},"ImageTexture":{"status":"base","note":""},"ImageTexture3D":{"status":"gap","note":"the DDS volume (right) is drawn by ours and shown white by X_ITE 16.6.0 on this raster (Suspected: its DDS 3D reader does not take this uncompressed RGBA header); the picture comparison covers the NRRD volume (left); ImageTexture3D reads uncompressed DDS volumes and uchar NRRD (raw, gzip, ascii); DICOM and compressed DDS are not read; the volume shader is shared with PixelTexture3D and ComposedTexture3D: lit by the headlight and up to four lights (checked on PixelTexture3D against X_ITE 16.6.0, mean abs diff 3.0 of 255)"},"IndexedFaceSet":{"status":"base","note":""},"IndexedLineSet":{"status":"base","note":""},"IndexedQuadSet":{"status":"bridged","note":"attrib is read and kept; only a shader program would consume it, and no shader language runs in the bridge (see ShaderProgram, ProgramShader)"},"IndexedTriangleFanSet":{"status":"bridged","note":"attrib is read and kept; only a shader program would consume it, and no shader language runs in the bridge (see ShaderProgram, ProgramShader)"},"IndexedTriangleSet":{"status":"base","note":""},"IndexedTriangleStripSet":{"status":"bridged","note":"attrib is read and kept; only a shader program would consume it, and no shader language runs in the bridge (see ShaderProgram, ProgramShader)"},"Inline":{"status":"base","note":""},"IntegerSequencer":{"status":"base","note":""},"IntegerTrigger":{"status":"bridged","note":""},"IsoSurfaceVolumeData":{"status":"gap","note":"X_ITE 16.6.0 draws the 'surface' as every sample above the value (a first-hit march), flat grey and unlit unless a renderStyle is given; contourStepSize with a surface value is not applied: X_ITE 16.6.0 tests only the lowest contour of its generated list, which is not the specification's meaning, so the bridge leaves the field kept and unused; the voxels and gradients events after load are honoured by the bridge, ignored by X_ITE"},"KeySensor":{"status":"bridged","note":"compared with X_ITE 16.6.0 event for event: Shift, Control and Alt flags, character keys, Enter, F1 and F12, Home, End, PageUp, PageDown and the four arrows (action codes 13-20), two keys held at once (isActive until the first release, as X_ITE), key repeat (a second keyDown raises keyPress again), enabled false; key events come from the focused canvas only (keydown and keyup, as in X_ITE); a page that keeps focus elsewhere must focus the canvas"},"LOD":{"status":"base","note":""},"Layer":{"status":"bridged","note":"viewport of a Layer is a clip rectangle of the layer's camera, compared with X_ITE in the Viewport fixture, not here; a pick sensor sees only the shapes of its own layer (X_ITE gives every layer a pickable group of its own); the world counts as layer 0; a layer's pointer events: the top drawn layer that has a hit wins whatever its depth; compared on the LayerSet fixture"},"LayerSet":{"status":"gap","note":"activeLayer (which layer the user navigates) and the navigation of a layer's own Viewpoint are held, not acted on: the user always navigates the world's camera; a layer's Viewpoint is read once and per frame, not bound or animated; the layer has no NavigationInfo, Background or headlight of its own; lights of the world light the meshes of every layer; a layer has no lights of its own; order without any visible layer draws the world (Babylon needs a camera)"},"Layout":{"status":"bridged","note":"three pictures (settings of all six fields) agree with X_ITE 16.6.0: silhouette iou 1.0, mean difference 1.2 of 255 on Chromium 153.0.8010.12 SwiftShader / Babylon 9.32.0; a Layout inside a LayoutGroup that sits in the perspective world uses the near plane of the camera as the viewport size (as X_ITE does), so only the orthographic layer is probed; the offset and size units of PIXEL count CSS pixels of the canvas; no device pixel ratio is read (X_ITE divides by its ContentScale)"},"LayoutGroup":{"status":"gap","note":"viewport of a LayoutGroup is held: the world camera is shared with the rest of the scene; a LayoutGroup in the perspective world uses the near plane of the camera as the viewport size, so its layout is microscopic there, as in X_ITE; only the orthographic layer is probed; XSD finding: x3d-4.0.xsd (x3d_mcp) lists LayoutGroup only in the pick-target content model, in no child content model, so NO scene can hold a LayoutGroup and still validate; the fixture is checked against the XSD plus one line (receipt names it)"},"LayoutLayer":{"status":"bridged","note":"pickable and objectType gate a pick sensor in the layer, pointerEvents gates a TouchSensor in it, addChildren / removeChildren change what it draws (all compared with X_ITE 16.6.0); two pictures of the layer's viewport (left and right half) agree with X_ITE 16.6.0: silhouette iou 1.0, mean difference 1.5 of 255 on Chromium 153.0.8010.12 SwiftShader / Babylon 9.32.0; a LayoutLayer without a Layout shows its children as they are; a Layout is probed in the Layout fixture"},"LinePickSensor":{"status":"bridged","note":"compared with X_ITE 16.6.0 in scene mode: sensors in a Transform with a Shape sibling (X_ITE 16.6.0 does not traverse a group that holds only a pick sensor, so the fixtures add a 0.02 unit Box beside each sensor); two segments through a Box and a Sphere: pickedGeometry, pickedPoint and pickedNormal compared as sets, BOUNDS and GEOMETRY; pickedPoint, pickedNormal agree within 0.02: Babylon's Sphere is tessellated differently from X_ITE's (points on the sphere differ by up to 1 percent); pickedTextureCoordinate is filled from the mesh UVs and not compared (box UV layouts differ between the engines); pickedPoint is in the target's own coordinates (as X_ITE 16.6.0)"},"LineProperties":{"status":"base","note":""},"LineSet":{"status":"gap","note":"normal, fogCoord and attrib are read and ignored; line colour: the drawn pixels are about 20 percent brighter than X_ITE's one pixel lines in the picture (mean colour 60,120,61 against 48,99,51), the anti-aliased ribbon covers more pixels than a raw GL line"},"ListenerPointSource":{"status":"bridged","note":"the listener follows the node once per frame; X_ITE does it while it draws the node; enabled = false leaves the listener where it was; interauralDistance and dopplerEnabled are held, Web Audio has no use for them; the 4.0 UOM gives ListenerPointSource gain, mediaDeviceID and a start/stop clock; X_ITE 16.6.0 has none of them, so they are held here and not compared"},"LoadSensor":{"status":"bridged","note":"Inline, audio and movie children are fetched, not decoded: loaded means the url answered; only the first working url of a child is used; X_ITE 16.6.0 hands the world over only after every resource has loaded, so the in-flight timeOut state (aborted, not yet loaded) can only be checked in our reader; the end state is compared; a change of children or enabled true restarts the count as in X_ITE 16.6.0; a child that loaded before counts at once"},"LocalFog":{"status":"gap","note":"LINEAR fog compared with X_ITE 16.6.0 in the picture (silhouette 0.97, mean abs diff 1.9 of 255, Chromium 153 SwiftShader); the EXPONENTIAL laws below are checked in our body only; EXPONENTIAL and EXPONENTIAL2 use Babylon's EXP and EXP2 scaled to 1/e at half the range: close to X3D's exp(-d/(range-d)) in the first half, softer at the end (X3D reaches full fog at the range); all LocalFogs of a world share the fog law of the first active one (Babylon picks the law per scene, not per mesh); colour and range are per scope; the range is not scaled by the parent's transform scale, X3D measures it in the LocalFog's own coordinate system; two meshes sharing one Babylon material would share the fog parameters of whichever draws first; the body makes one material per shape, so it does not happen here"},"Material":{"status":"base","note":""},"Matrix3VertexAttribute":{"status":"gap","note":"the matrices are attributes for a shader program; the bridge has none (WGSL ports only), so nothing is drawn from them"},"Matrix4VertexAttribute":{"status":"gap","note":"the matrices are attributes for a shader program; the bridge has none (WGSL ports only), so nothing is drawn from them"},"MetadataBoolean":{"status":"bridged","note":""},"MetadataDouble":{"status":"base","note":""},"MetadataFloat":{"status":"bridged","note":""},"MetadataInteger":{"status":"base","note":""},"MetadataSet":{"status":"base","note":""},"MetadataString":{"status":"base","note":""},"MicrophoneSource":{"status":"bridged","note":"the test browser has a fake capture device, not a real microphone, so which physical device a real mediaDeviceID reaches and the permission prompt are not compared; the browser's own capture processing (echo cancellation, gain control) is whatever the browser applies to both engines; streamIdentifier is held (X_ITE lists it, the 4.0 UOM does not for this node)"},"MotorJoint":{"status":"gap","note":"the bridge applies axisNTorque about motorNAxis (fixed in body 1) on body 2 and the opposite on body 1 for the first enabledAxes axes; autoCalc and the stop bounce and error correction fields are kept and not used; motorNAngle is the signed twist of body 2 about each axis; X_ITE 16.6.0 has no motor at all"},"MovieTexture":{"status":"gap","note":"timing is compared through the fields only; the picture on the box is not compared with X_ITE; the clip is played muted (a page may not start sound by itself); gain and pitch are read and not used; a loop and a natural end are not exercised by the test"},"MultiTexture":{"status":"gap","note":"compared with X_ITE 16.6.0 in the picture (silhouette 0.97, mean abs diff 1.6 of 255 on SwiftShader) for MODULATE (red x green = black) and ADD (red + green = yellow); function, source, color and alpha are read and not used; modes other than REPLACE, MODULATE, MODULATE2X, MODULATE4X and ADD are drawn as MODULATE; the combine is made once on a 256 x 256 canvas: it does not follow the lighting or the vertex colour; a small image is magnified with hard texels like X_ITE"},"MultiTextureCoordinate":{"status":"gap","note":"the picture is made once, in the first channel's coordinates; channel i is carried as the affine map that takes channel 0 to channel i (least squares over the vertices): exact for a quad or any planar mapping, the nearest affine map otherwise (noted on the page); the X3D 4.0 use of a MultiTextureCoordinate, where a material names a channel by its `mapping`, is the Library hall port's (hall/body-hl.js) and is not part of the bridge body"},"MultiTextureTransform":{"status":"gap","note":"compared with X_ITE 16.6.0 in the picture (silhouette 0.97, mean abs diff 3.2 of 255 on SwiftShader): the shifted box swaps the halves in both; only MultiTexture stages are moved; a plain TextureTransform on a single texture is applied by the Material path (bridged), not by the unlit one; edits to the transform after the build are not followed"},"NavigationInfo":{"status":"base","note":""},"Normal":{"status":"base","note":""},"NormalInterpolator":{"status":"bridged","note":""},"NurbsCurve":{"status":"gap","note":"weights: X_ITE 16.6.0 draws a weighted curve with the weights applied wrongly (a quarter circle of radius up to 1.24); this node follows the standard (radius 1 to 1e-5), so a weighted curve is only checked in this engine and X_ITE only records its own measure; line width is one pixel in both engines (the body draws an anti-aliased ribbon of the same width); the control points are Coordinate or CoordinateDouble; GeoCoordinate is not read as a control point"},"NurbsCurve2D":{"status":"gap","note":"weights: X_ITE 16.6.0 gives a weighted curve the radius 1.24 where a rational B-spline has 1.00 (the weights are not applied as homogeneous coordinates); this node follows the standard, the quarter circle is exact to 1e-5; tessellate(type) is the node's own reading; a trimmed surface (NurbsTrimmedSurface, a later batch) is what draws a contour"},"NurbsOrientationInterpolator":{"status":"gap","note":"weights: the direction of a weighted curve is the derivative of the rational curve here; X_ITE 16.6.0 ignores the weights, so for a weighted curve only this engine is checked (against the exact circle tangent); a curve with zero derivative at the fraction (all control points equal, a stopped point) raises no event here; X_ITE normalises a zero vector (undefined)"},"NurbsPatchSurface":{"status":"gap","note":"normals: this node draws the analytic normal dS/du x dS/dv at every grid point; X_ITE 16.6.0 averages face normals inside an 85 degree crease, so at low tessellation its shading is faceted where ours is smooth (measured largest component difference 0.21 at 12 x 12 cells and 0.28 at 8 x 8, compared at 0.3); weights: X_ITE 16.6.0 does not apply them as a rational surface needs (the quarter cylinder reaches radius 1.24); this node follows the standard (radius 1 to 1e-5), checked in this engine only; solid FALSE seen from behind: X_ITE 16.6.0 lights the back face, the Babylon body draws a counter-clockwise face seen from behind black (the same for an IndexedFaceSet with solid FALSE, measured in a two-quad fixture: 9312 against 19012 drawn pixels); the patch P6 is therefore off screen and only its triangles are compared; a closed surface (uClosed): positions, texture coordinates and the triangles agree with X_ITE; the shading is smooth across the seam here, X_ITE leaves a seam in its normals (its own source says \"TODO: handle uClosed\"); NurbsTextureCoordinate as texCoord is a later batch (a TextureCoordinate with one point per control point is supported and compared)"},"NurbsPositionInterpolator":{"status":"gap","note":"weights: X_ITE 16.6.0 returns the unweighted B-spline point (0.75, 0.75, 0) where a rational B-spline has (0.7071, 0.7071, 0); this node follows the standard (the weighted quarter circle is exact to 1e-6); the curve is open (the node has no closed field): a closed loop needs its own start point repeated and ends on it; X_ITE 16.6.0 throws TypeError (reading domain of undefined) when set_fraction reaches an interpolator whose curve is invalid (order 4 with three control points) and the page stops answering; the bridge raises no event, so that case is only sent to this engine"},"NurbsSet":{"status":"gap","note":"a scale of 0 or below leaves X_ITE 16.6.0 with 0 segments (NaN vertices); here the surface keeps one cell; the set draws nothing itself in either engine: the surfaces are drawn by the Shapes that hold them; bboxSize / bboxCenter / bboxDisplay / visible are kept as field values and do not move anything (X_ITE 16.6.0 uses the bbox of the surfaces for culling only); NurbsTrimmedSurface (a later batch) joins the set the same way (the scale code names it already)"},"NurbsSurfaceInterpolator":{"status":"gap","note":"weights: X_ITE 16.6.0 leaves the weights out of position_changed (0.75, 0.75, 0.25 at the middle of the quarter cylinder; the exact value is 0.7071, 0.7071, 0.25); this node follows the standard; normal_changed is a unit vector here; X_ITE 16.6.0 sends the cross product dS/du x dS/dv (same direction, the length of the cross product); the directions agree to 1e-5 and are what is compared; the surface is open (no uClosed / vClosed on the node)"},"NurbsSweptSurface":{"status":"gap","note":"the frame at an interior spine point: this node (like the swung surface and the Library hall Extrusion) takes the Y axis along the chord spine[i+1] - spine[i-1]; X_ITE 16.6.0 takes the bisector of the two unit vectors; they agree for an evenly spaced spine and differ slightly (compared at 0.02) for a bent one; solid FALSE seen from behind: X_ITE 16.6.0 lights the back face, the Babylon body draws it black (the same gap as the patch and the swung surface); the two sided surface here is seen from the front; no scale, orientation or caps (an Extrusion's, not this node's); texture coordinates run 0..1 along the cross-section (s) and the trajectory (t)"},"NurbsSwungSurface":{"status":"gap","note":"the frame at an interior spine point: this node (like the Library hall Extrusion) takes the Y axis along the chord spine[i+1] - spine[i-1], which is how the standard words it (Likely: read from memory of 19775-1 13.3.5, the text itself is not in the repository); X_ITE 16.6.0 takes the bisector of the two unit vectors. The two are the same for an evenly spaced spine (octagon trajectory: 1.2e-7) and differ by up to 0.017 in the 2.2 unit vase whose spine points are unevenly spaced (compared at 0.02); solid FALSE seen from behind: X_ITE 16.6.0 lights the back face, the Babylon body draws it black (the same gap as the patch and IndexedFaceSet); the two sided swung surface here is seen from the front; no scale, orientation or caps (the NURBS nodes have none); texture coordinates run 0..1 along the profile (s) and the trajectory (t), the same numbers as X_ITE; the normals are smoothed over every shared vertex (crease angle pi, as X_ITE sets it): the shading agrees in the pictures (mean colour within 10 of 255, picture difference about 3 of 255), not per vertex"},"NurbsTextureCoordinate":{"status":"gap","note":"X_ITE 16.6.0 samples the texture surface with haveWeights false, so the weight field of a NurbsTextureCoordinate does nothing (the texture coordinates are the plain B-spline of the control points); the standard calls it rational; the bridge does what X_ITE does and the fixture asserts X_ITE's numbers; the tessellation of the texture surface is the surface's own (one grid): a texture surface is sampled at the same fractions of its own domain as the patch"},"NurbsTrimmedSurface":{"status":"gap","note":"the trimmed surface is compared by the area and the bounding box of the triangles that are kept (the two engines cut the grid into different triangles at the contour, so triangle corners are not compared); the picture is compared by silhouette and mean colour; a contour that crosses itself, or two contours that cross each other, is cut by parity in both engines but the bridge was only tested with contours that do not cross; the new corners take position, normal and texture coordinate from the grid triangle they fall in, as X_ITE does, so the cut edge is a polyline of the contour lying on the grid's flat triangles"},"OpacityMapVolumeStyle":{"status":"gap","note":"the 4.0 XSD lacks transferFunction in its containerField enumeration (the fixture is checked against a copy that has it); only a PixelTexture is read as a 2D transfer function (an ImageTexture is not: the white texel stands in); a 3D transfer function (PixelTexture3D, ComposedTexture3D, ImageTexture3D) is read as X_ITE does, at (r, r, r); X_ITE reads the table at (r, g) of the colour the default ramp already made, which is (r, r): the spec's intensity against gradient is not what 16.6.0 does and the bridge copies 16.6.0; a changed transfer function picture is taken up by the bridge and not by X_ITE 16.6.0 (measured: a PixelTexture image written after load changes nothing there, a toggle of enabled does not help); the 2D transfer function repeats in X_ITE unless repeatS and repeatT are false: voxel 255 then lands on texel 0 (the fixture sets repeatS and repeatT to false)"},"OrientationChaser":{"status":"bridged","note":"end state and bounds only (virtual time here, real time in X_ITE); curves not compared numerically"},"OrientationDamper":{"status":"bridged","note":"end state and bounds only (virtual time here, real time in X_ITE); curves not compared numerically"},"OrientationInterpolator":{"status":"base","note":""},"OrthoViewpoint":{"status":"bridged","note":"three pictures (default view, a wider fieldOfView, a shifted position) agree with X_ITE 16.6.0: silhouette iou 1.0 and mean difference 0.4 to 1.4 of 255 on Chromium 153.0.8010.12 SwiftShader / Babylon 9.32.0; the bound is iou 0.99, mad 3; a bind between an OrthoViewpoint and another viewpoint is a cut here (the fixture uses transitionType TELEPORT in both engines): no fly-through is drawn between a perspective and an orthographic view; the user's mouse wheel scales the area and the drag pans in view units; X_ITE's fieldOfViewOffset / fieldOfViewScale animations and viewAll are not modelled; near and far default to 0.1 and 10000 when nearDistance or farDistance is not positive (X_ITE takes the navigation avatar size for near)"},"OscillatorSource":{"status":"bridged","note":"pause stops the tone (30 ms fade) and resume starts a new one, as in X_ITE; the four extra OscillatorSources are only there to hold the waves for the test; the tone is measured by rms, frequency and harmonic amplitude (Hann window, exact frequency), not sample by sample, because the two engines run on separate real time audio clocks; the exact phase and the start instant (which follows the 3 frames per second of the rig in our reader) are not compared"},"PackagedShader":{"status":"gap","note":"no shader language runs: the node is only a holder (the WebGPU body runs WGSL ports of known GLSL parts); author-defined <field> declarations are not read for this node (the stock reader reads them for ComposedShader only)"},"ParticleSystem":{"status":"base","note":""},"PeriodicWave":{"status":"bridged","note":"the wave only sounds through an OscillatorSource; disableNormalization is not a field of this node in X3D 4.0 (Web Audio normalises, as in X_ITE)"},"PhysicalMaterial":{"status":"base","note":""},"PickableGroup":{"status":"bridged","note":"compared with X_ITE 16.6.0 in scene mode: sensors in a Transform with a Shape sibling (X_ITE 16.6.0 does not traverse a group that holds only a pick sensor, so the fixtures add a 0.02 unit Box beside each sensor); pickable, objectType (ALL, NONE, one type), MATCH_ANY, MATCH_EVERY and MATCH_ONLY_ONE with one matching type, visible false; a sensor of objectType ALL sees through any group; a group of type ALL is seen by every sensor (as X_ITE 16.6.0); MATCH_EVERY and MATCH_ONLY_ONE with two matching types follow 19775-1 (every type of the sensor must be in the group, exactly one must be); X_ITE 16.6.0 counts at most one match, so those two steps run in ours only"},"PixelTexture":{"status":"base","note":""},"PixelTexture3D":{"status":"gap","note":"Babylon side: a WGSL ShaderMaterial over a RawTexture3D, shaded by the headlight (when NavigationInfo.headlight is TRUE) and by up to four lights that are on, as one-sided Lambert terms on the viewer-facing side; a spot light acts as a point light (no cone) and no light has attenuation, radius or global scope for a volume; compared with X_ITE 16.6.0 on a lit PixelTexture3D box with a DirectionalLight and a PointLight (silhouette 0.95, mean abs diff 3.0 of 255, Chromium 153 SwiftShader); TextureProperties anisotropy and mipmaps are not applied to volumes"},"PlaneSensor":{"status":"bridged","note":"compared with X_ITE 16.6.0 numerically (translation_changed, trackPoint_changed, offset, the routed box): plane drag, axisRotation 0 0 1 0.5, line mode (minPosition.x = maxPosition.x), clamp, disabled; agree within 0.1 relative on a 2 unit drag (the engines pick the press half a pixel apart); isOver is picked once per animation frame and keeps its value while a drag is active (the press owns the pointer); X_ITE does the same; line mode with both minPosition components equal turns the line along the sensor's y axis (X_ITE's first branch); translation_changed is in the sensor's own frame, as X_ITE reports it"},"PointEmitter":{"status":"base","note":""},"PointLight":{"status":"gap","note":"attenuation is a Babylon range cut at 1/32 of the polynomial (a0 1 0 0 means no fall-off), not X_ITE's per pixel polynomial; global=FALSE scope uses includedOnlyMeshes of the parent group; compared in our body only; ambientIntensity is not used; radius is a hard edge in X3D: Babylon has only a smooth range, so the range stays open and a mesh wholly beyond the radius is left out of the light (per mesh); a mesh that straddles the edge, like a big wall, is lit whole where X_ITE cuts a disc; checked by the colour of the spheres beyond it in both engines"},"PointPickSensor":{"status":"bridged","note":"compared with X_ITE 16.6.0 in scene mode: sensors in a Transform with a Shape sibling (X_ITE 16.6.0 does not traverse a group that holds only a pick sensor, so the fixtures add a 0.02 unit Box beside each sensor); PointSet points inside a Box, a Sphere and a PickableGroup of another objectType; pickedPoint compared as a set (0.001), BOUNDS and GEOMETRY; pickedPoint holds the points of the PointSet in the sensor's frame, one entry per point inside a picked target (as X_ITE 16.6.0); with sortOrder CLOSEST or ANY only the reported target's points are listed"},"PointProperties":{"status":"gap","note":"WebGPU has no point size: a PointSet with PointProperties is drawn as camera-facing squares whose size is clamp(pointSizeScaleFactor / (a + b d + c d^2), min, max) pixels (d = distance from the eye); X_ITE draws its points through its own point shader and much dimmer on this CPU raster, so size is not compared in the picture"},"PointSet":{"status":"base","note":""},"Polyline2D":{"status":"bridged","note":"lines are not pickable, so the check is the picture (silhouette overlap and the mean colour of the drawn pixels, SwiftShader CPU raster) plus the segment count between the engines (X_ITE vertex pairs through its internal getVertices, a private API) and one line mesh in our body; line width is one pixel in both, ours is an anti-aliased ribbon"},"PolylineEmitter":{"status":"base","note":""},"Polypoint2D":{"status":"gap","note":"WebGPU has no point size: each point is a small camera-facing square drawn by a shader; X_ITE 16.6.0 draws its points much dimmer on this CPU raster (seen in the picture), colour and size are not compared; PointProperties sizing is not applied"},"PositionChaser":{"status":"bridged","note":"end state and bounds only (virtual time here, real time in X_ITE); curves not compared numerically"},"PositionChaser2D":{"status":"bridged","note":"end state only (virtual time here, real time in X_ITE); curves not compared numerically"},"PositionDamper":{"status":"bridged","note":"end state and bounds only (virtual time here, real time in X_ITE); curves not compared numerically"},"PositionDamper2D":{"status":"bridged","note":"end state only (virtual time here, real time in X_ITE); curves not compared numerically"},"PositionInterpolator":{"status":"base","note":""},"PositionInterpolator2D":{"status":"bridged","note":""},"PrimitivePickSensor":{"status":"bridged","note":"compared with X_ITE 16.6.0 in scene mode: sensors in a Transform with a Shape sibling (X_ITE 16.6.0 does not traverse a group that holds only a pick sensor, so the fixtures add a 0.02 unit Box beside each sensor); BOUNDS and GEOMETRY (Sphere against Box where the boxes overlap and the geometries do not), sortOrder CLOSEST / ANY / ALL / ALL_SORTED, objectType filter, pickable false, enabled false; a shape outside every PickableGroup is not pickable here (as 19775-1 asks); X_ITE 16.6.0 picks it, the fixture checks it in ours only; disabling a sensor that is active raises isActive false here; X_ITE 16.6.0 keeps it true, checked in ours only; a Sphere picking geometry is a 162 point hull (0.4 percent inside the true sphere); the target is the convex hull of its mesh, so a concave target counts as its hull, as in X_ITE 16.6.0; the hull of the pickingGeometry is made when first needed and cached by geometry node, so a pickingGeometry node that is replaced is picked up on the next timestamp; non-uniform scale on the sensor is applied to the hull"},"ProgramShader":{"status":"gap","note":"no shader language runs: the node is only a holder; ShaderProgram parts of programs are checked with the ShaderProgram node"},"ProjectionVolumeStyle":{"status":"gap","note":"X_ITE 16.6.0 projects per slice, not along the whole ray, and the bridge copies it: the numbers (AVERAGE of a uniform volume is 38, MIN with no hit is white) are X_ITE, not the projection the specification describes; the march direction is the view direction in volume axes, not divided by the dimensions (as in X_ITE), so a volume with unequal dimensions projects along a different line than its shape suggests; only cubes are tested; a projection value near a layer boundary (the sample at 0.37537 against the edge at 0.375) depends on the exact slice plane; the fixture keeps the layers thick and probes one centre pixel per volume; a ProjectionVolumeStyle inside a Composed, Blended or the style list of an isosurface or segmented volume is dropped (it is not composable)"},"ProtoInstance":{"status":"gap","note":"ExternProtoDeclare is not loaded (external files); an instance of one is dropped with a warning; an SFNode field connected through IS to two places is copied, so a DEF inside it exists twice; IS inside a nested ProtoInstance connects values only (as fieldValue), not events; getNodeTypeName on an instance returns the type of its first inner node, not the PROTO's name; a PROTO field that is an SFNode or MFNode is not reachable through the instance's SAI object (initializeOnly values are not exposed either way in X_ITE's SAI, so the tests do not read them)"},"ProximitySensor":{"status":"base","note":""},"QuadSet":{"status":"bridged","note":"attrib is read and kept; only a shader program would consume it, and no shader language runs in the bridge (see ShaderProgram, ProgramShader)"},"ReceiverPdu":{"status":"gap","note":"bboxDisplay draws a wire cube in X_ITE (even with visible false) and does not in the bridge; bboxSize of a PDU does not reach the parent bounding box in X_ITE; a PDU accepts no children (the reader warns and drops them), as in X_ITE"},"Rectangle2D":{"status":"gap","note":"the texture coordinates are the unit square; they are not compared with X_ITE"},"RigidBody":{"status":"gap","note":"the bridge engine is its own (see RigidBodyCollection); the inertia field is ignored, the inertia is worked out from the shapes, as X_ITE's Bullet does; centerOfMass, finiteRotationAxis, useFiniteRotation, autoDamp, autoDisable and massDensityModel are kept but have no effect"},"RigidBodyCollection":{"status":"gap","note":"the bridge engine is its own: sequential impulses at 240 Hz, spheres and boxes (cylinder and cone stand in as bounding spheres), one friction and bounce for the whole collection; autoDisable, disableTime and the disable speeds are kept but never put a body to sleep; centerOfMass is kept and not used; joints come in their own batch; contactSurfaceThickness, preferAccuracy and set_contacts are kept; CollisionSensor/Contact nodes come later"},"ScalarChaser":{"status":"bridged","note":"end state and bounds only (virtual time here, real time in X_ITE); curves not compared numerically"},"ScalarDamper":{"status":"bridged","note":"end state and bounds only (virtual time here, real time in X_ITE); curves not compared numerically"},"ScalarInterpolator":{"status":"base","note":""},"ScreenFontStyle":{"status":"gap","note":"the node is not drawn: the Text font path of the body reads FontStyle only, and a screen font size in pixels (pointSize) is not applied; a ScreenFontStyle changes the text size with the content scale of the screen in X_ITE; none of this is reproduced"},"ScreenGroup":{"status":"bridged","note":"three pictures agree with X_ITE 16.6.0 on place and size (bounding boxes within 1 px; silhouette iou 0.93, mean difference 1.7 of 255 on Chromium 153.0.8010.12 SwiftShader / Babylon 9.32.0); X_ITE's picture has an anti-aliased ring of about one pixel that the body's does not, which is what the iou below 1 measures (bound iou 0.9); the pixel size comes from the depth of the group's origin only, as in X_ITE: the nearer face of a deep child looks a little larger; no snapping to whole pixels (X_ITE does not snap for ScreenGroup either); the device content scale is taken as 1 (X_ITE multiplies by its ContentScale)"},"Script":{"status":"gap","note":"scripts are OFF unless the page sets R.bridge.allowScripts = true (they run code that comes with the scene); the test pages set it; shutdown(), node-valued fields, directOutput, external script files and the less common methods of the classic vector classes are not provided"},"SegmentedVolumeData":{"status":"gap","note":"X_ITE reads the segment as int(r * 255), which truncates; the bridge rounds (no difference for exact ids, and none for a 1 voxel texture of ids with nearest filtering); the segment ids are read through the texture's own filtering, so a segmentIdentifiers volume of 16 or more voxels across is blended at the segment borders in both engines"},"ShadedVolumeStyle":{"status":"gap","note":"the gradient is taken one voxel either side of the sample in the red channel, so a volume with no empty margin has no gradient at its border and draws nothing (as in X_ITE); only the headlight and up to three more lights act; their attenuation, radius and spot cone are not applied (X_ITE applies them); shadows and phaseFunction are kept and not used (X_ITE does not use them either); anisotropic dimensions tilt X_ITE's normals differently from the bridge's (the bridge divides the gradient by the dimensions); the test uses a cube"},"ShaderPart":{"status":"base","note":""},"ShaderProgram":{"status":"gap","note":"no shader language runs: the program is a holder; the 4.0 UOM lists a sourceCode field that X_ITE 16.6.0 does not have and the XSD cannot write; it is not offered"},"Shape":{"status":"base","note":""},"SignalPdu":{"status":"gap","note":"the sample data is held and never played; no AudioContext is created; bboxDisplay: see ReceiverPdu"},"SilhouetteEnhancementVolumeStyle":{"status":"gap","note":"a constant volume draws nothing with this style whatever the parameters (X_ITE 16.6.0 drops every sample with no gradient); the opacity is the alpha of a sample times the factor; nearly-saturating stacks hide small errors, so the faint case is the one that discriminates"},"SingleAxisHingeJoint":{"status":"gap","note":"minAngle, maxAngle, stopBounce and stopErrorCorrection are applied by the bridge (one-sided limit rows); X_ITE 16.6.0 makes a btHingeConstraint without limits, so it ignores them (see the limit fixture lines); angle is signed in the bridge and unsigned in X_ITE (the angle of the axis-angle rotation); angleRate comes from the angle change over the time since the last tick; X_ITE multiplies by the frame rate"},"SliderJoint":{"status":"gap","note":"separation is measured along the axis between the two body origins, as in X_ITE's slider; sliderForce is applied by the bridge as a force along the axis; X_ITE 16.6.0 reads the field and never applies it; stopBounce is kept and not used by the slider"},"Sound":{"status":"base","note":""},"SpatialSound":{"status":"bridged","note":"a SpatialSound plays only while it is drawn in X_ITE (its traversed flag, which a Switch or culling turns off); the bridge plays it whenever it is enabled; spatialize is an initializeOnly field: set at load, bypassing the panner; the routing is not read back; dopplerEnabled and priority are held; Web Audio has no doppler and there is one voice per node; a maxDistance of 0 or less is refused by Web Audio (RangeError): the old distance stays; X_ITE 16.6.0 raises the error inside its event handler, so the test does not try it; the HRTF response itself (inter-aural delay and spectrum) is compared only as the level of the two ears"},"Sphere":{"status":"base","note":""},"SphereSensor":{"status":"bridged","note":"compared with X_ITE 16.6.0 numerically: trackPoint_changed agrees within 0.01 inside the sphere, within 0.02 where the pointer leaves the sphere (tangent plane rule) and for a press on the far half (sensor origin in front of the shape); rotation_changed: the angle agrees within 0.015 rad; after two drags the axis differs by up to 0.2 in one component: X_ITE's press hit lies about half a pixel off the pointer ray ((0.016, 0.016, 1) at the box centre, seen in its first trackPoint_changed) where ours is the pick at the pointer ((0, 0, 1)), and the composition offset * rotation amplifies it; the test bounds it at 0.25; isOver is picked once per animation frame and keeps its value while a drag is active"},"SplinePositionInterpolator":{"status":"bridged","note":""},"SplinePositionInterpolator2D":{"status":"bridged","note":""},"SplineScalarInterpolator":{"status":"bridged","note":""},"SpotLight":{"status":"gap","note":"the cone is a projection texture over tan(angle) (a Babylon SpotLight with its own exponent 0), full inside beamWidth and a linear ramp in the angle down to cutOffAngle as 19775-1 gives it; X_ITE and ours agree on the picture; two lights of the same angles share no texture (each light makes its own 256 x 256 table); attenuation and radius as on PointLight; a spot with cutOffAngle above about 88 degrees is held at 88 (a projection texture needs a cone under 180 degrees); Babylon only marks the projection of a SpotLight for update when the light's own position or direction changes, not when a parent Transform moves it: the bridge sets the (internal) dirty flag every frame; this is Likely stable on 9.32.0 but not a public API"},"SquadOrientationInterpolator":{"status":"bridged","note":""},"StaticGroup":{"status":"bridged","note":"the static children are drawn as a Group and are not merged into one mesh as X_ITE does at load; the merge is an optimisation, it changes no field and no picture (compared below)"},"StreamAudioDestination":{"status":"bridged","note":"X_ITE 16.6.0 does nothing with this node (not supported), so the stream is checked against Web Audio only, in our reader; the stream is read back inside the same page (not sent over a network); mediaDeviceID has no meaning for a stream and is held; how a page uses the stream (a WebRTC connection, a recorder) is the page's business"},"StreamAudioSource":{"status":"bridged","note":"X_ITE 16.6.0 does nothing with this node (not supported): no sound is made there and the sound is checked against Web Audio only, in our reader; the stream comes from inside the same page (a StreamAudioDestination or a stream the page adds), a stream from the network (WebRTC) is the page's to connect and is not tested; a stream that is added to the table after the node started is found within one frame"},"StringSensor":{"status":"bridged","note":"compared with X_ITE 16.6.0 step for step: typing, Backspace (also on an empty string and with deletionAllowed false), Enter, Escape, Tab, a typed string with a space, shifted letters; IME and dead-key composition are not handled by either engine: both read keydown only (X_ITE 16.6.0 KeyDeviceSensorComponent registers keydown and keyup), so a composed character arrives only if the browser also reports it as a key"},"SurfaceEmitter":{"status":"gap","note":"colour is compared: a quad particle is lit like a surface (emissive + diffuse x headlight, white for this Material); ours is 255 white, X_ITE 16.6.0's mean over its drawn pixels is about 200 (its edges are blended), fg tolerance 70; no fade at the end of life without a colorRamp (as X_ITE); particle age at the shot differs between the engines on this CPU raster (ours runs on elapsed time at about 3 frames per second under SwiftShader), so the extent is compared with a wide bound; the emission point is a random point of the surface triangles, area weighted, along the face normal (a Sphere is cut into 16 x 12 facets for this)"},"Switch":{"status":"base","note":""},"TexCoordChaser2D":{"status":"bridged","note":"end state only (virtual time here, real time in X_ITE); curves not compared numerically"},"TexCoordDamper2D":{"status":"bridged","note":""},"Text":{"status":"base","note":""},"TextureBackground":{"status":"gap","note":"ImageTexture and PixelTexture faces are drawn and compared with X_ITE 16.6.0 by pixel probes (right and bottom faces are PixelTextures); MovieTexture faces are not drawn (a video element is not read for a background); transparency lowers the alpha of the sky and the six faces (checked in ours only); what shows through is the body's clear colour, which the stock Background node still sets from its first Background, where X_ITE shows the page behind; the sky sphere has 48 segments and a ring every 1/32 of PI plus one at every angle, so a gradient is stepped finer than the eye sees; colours are linear between rings; the sky is a sphere of radius 900 around the camera, the six faces a cube of half-size 500 inside it; scenes with a camera far clip below 900 would cut it (the body uses at least 2000)"},"TextureCoordinate":{"status":"base","note":""},"TextureCoordinate3D":{"status":"base","note":""},"TextureCoordinate4D":{"status":"bridged","note":""},"TextureCoordinateGenerator":{"status":"gap","note":"the seven modes of the fixture are compared in the picture with X_ITE 16.6.0 (silhouette overlap 0.98, mean abs diff 13 of 255 over the whole frame on Chromium 153 SwiftShader) and against the formula in our body; the CAMERASPACENORMAL and CAMERASPACEREFLECTIONVECTOR spheres differ visibly from X_ITE (X_ITE's own scaling of the camera-space range is not reproduced); NOISE and NOISE-EYE are made from X_ITE's Perlin2.glsl (the same 2D value noise and cosine smoothing, parameter = scale xyz and translation xyz); the hash is fract(sin(..) * 43758.5453), which a GPU's float32 sin and JavaScript's double sin evaluate differently, so the picture shows the same kind of pattern, not the same pixels (the centre sphere of the fixture); camera-space modes are recomputed on the CPU whenever the model-view matrix changes, not in a shader"},"TextureProjector":{"status":"gap","note":"WebGPU only: the projection is WGSL code added by a Babylon MaterialPluginBase to the Standard and PBR materials of the world; a WebGL engine draws the scene without it; a shape drawn by a ShaderMaterial (a textured UnlitMaterial, points, lines, volumes) is not tinted; X_ITE 16.6.0 tints those too; the PBR path (PhysicalMaterial: surfaceAlbedo is tinted before the lights) compiles but was not compared by picture: PhysicalMaterial draws black in the body on this rig with or without a projector, so no tint can show; upVector default: X3DUOM 4.0 says 0 1 0 (used here); X_ITE 16.6.0 reads 0 0 1 for a scene whose version is 4.0 or lower, so a tilted projector with no upVector written is rolled differently there; at most four projectors at a time (X_ITE's maxTextures), the first four that are on; the picture is read nearest-texel, mip levels and TextureProperties filters are not applied (X_ITE's default look is nearest as well); a face of an unlit shape that turns away from the projector: X_ITE 16.6.0 still tints a thin visible side strip of an unlit slab, the bridge does not (compare 'back', fg tolerance 20)"},"TextureProjectorParallel":{"status":"gap","note":"WebGPU only: the projection is WGSL code added by a Babylon MaterialPluginBase to the Standard and PBR materials of the world; a WebGL engine draws the scene without it; a shape drawn by a ShaderMaterial (a textured UnlitMaterial, points, lines, volumes) is not tinted; X_ITE 16.6.0 tints those too; the PBR path (PhysicalMaterial: surfaceAlbedo is tinted before the lights) compiles but was not compared by picture: PhysicalMaterial draws black in the body on this rig with or without a projector, so no tint can show; upVector default: X3DUOM 4.0 says 0 1 0 (used here); X_ITE 16.6.0 reads 0 0 1 for a scene whose version is 4.0 or lower, so a tilted projector with no upVector written is rolled differently there; at most four projectors at a time (X_ITE's maxTextures), the first four that are on; the picture is read nearest-texel, mip levels and TextureProperties filters are not applied (X_ITE's default look is nearest as well); shadows, shadowColor, shadowIntensity and shadowMapSize are stored and do nothing (X_ITE 16.6.0 does not shadow a projector either)"},"TextureProperties":{"status":"base","note":""},"TextureTransform":{"status":"base","note":""},"TextureTransform3D":{"status":"gap","note":"the moved strip (left) is compared by its matrix in our body only: X_ITE 16.6.0 draws it as a mostly flat colour, while its own TextureTransformMatrix3D with the same matrix (fixture TextureTransformMatrix3D) agrees with ours, so X_ITE's TextureTransform3D field handling differs from the 4.0 text (tc' = T C R S -C tc), Likely; the picture comparison covers the unmoved strip; the whole picture against X_ITE 16.6.0: silhouette 0.99, mean abs diff 1.6 of 255 (Chromium 153 SwiftShader), the moved strip is a flat colour in X_ITE and a gradient in ours"},"TextureTransformMatrix3D":{"status":"bridged","note":""},"TimeSensor":{"status":"base","note":""},"TimeTrigger":{"status":"bridged","note":""},"ToneMappedVolumeStyle":{"status":"gap","note":"the colours' alpha is not used (the voxel alpha stays); with no light the colour is black; only the headlight and up to three more lights act, with no attenuation or cone"},"TouchSensor":{"status":"base","note":""},"Transform":{"status":"base","note":""},"TransformSensor":{"status":"bridged","note":"the official x3d-4.0.xsd cannot express TransformSensor.targetObject (containerField is limited to children, proxy, rootNode, shape, skin), so the fixture leaves it out and the test sets it through the SAI; compared with X_ITE 16.6.0 numerically (position_changed and orientation_changed within 0.001): target at the root, sensor under a translated and rotated Transform that is then moved again, target a Shape (its group's matrix), size 0 0 0 (never active) and -1 -1 -1 (always active); the sensor runs once per timestamp, so a moved target is seen one frame late"},"TransmitterPdu":{"status":"gap","note":"bboxDisplay: see ReceiverPdu; radio transmission is not simulated"},"TriangleFanSet":{"status":"bridged","note":"attrib is read and kept; only a shader program would consume it, and no shader language runs in the bridge (see ShaderProgram, ProgramShader)"},"TriangleSet":{"status":"base","note":""},"TriangleSet2D":{"status":"bridged","note":"compared by pointer-over probes, the triangle count and the picture; X_ITE 16.6.0 culls the clockwise second triangle although solid is false, ours draws it facing +z (the 4.0 text: a 2D geometry has no back side), a deliberate difference"},"TriangleStripSet":{"status":"base","note":""},"TwoSidedMaterial":{"status":"gap","note":"with a light that adds ambient (ambientIntensity 0.6) and TwoSidedMaterial.ambientIntensity 1 on the sphere, our picture is brighter at the sphere's edge than X_ITE 16.6.0's (mean abs diff 4.9 of 255 against 2.5 with the default 0.2, Chromium 153 SwiftShader); ours follows 19775-1 (ambient = light ambientIntensity x material ambientIntensity x diffuseColor), X_ITE appears not to take the value (Suspected, not isolated); backAmbientIntensity is read and not compared; which side shows which colour is compared in the picture with X_ITE 16.6.0 (the lower row is turned round, so it shows the back colours; a solid=TRUE pair in the middle is culled in both engines; silhouette 0.98, mean abs diff 2.5 of 255 on SwiftShader), and in our body by pass: two meshes for solid=FALSE, one for solid=TRUE; the specular highlight of the sphere follows Phong shininess*128 and is compared in the picture"},"UniversalJoint":{"status":"gap","note":"X_ITE 16.6.0 does not support UniversalJoint or MotorJoint; the bridge solves them (anchors meet, axes at 90 degrees); stop1Bounce, stop1ErrorCorrection, stop2Bounce and stop2ErrorCorrection are kept and not used"},"UnlitMaterial":{"status":"base","note":""},"Viewpoint":{"status":"base","note":""},"ViewpointGroup":{"status":"bridged","note":"the proximity box is tested in the frame of the group's parent (a Transform above moves it); the test moves a group with a Transform and compares the list with X_ITE 16.6.0; retainUserOffsets is held; X_ITE 16.6.0 reads it only on the viewpoint nodes, never on a ViewpointGroup; the page decides how to show the list; the stock pages have none, so Body.viewpointList() is the only way to read it (X_ITE: getUserViewpoints)"},"Viewport":{"status":"bridged","note":"the layer's viewport (clip rectangle) and a Viewport node in the world are compared with X_ITE 16.6.0 as pictures (silhouette iou 1.0, mean difference 1.3 to 1.6 of 255 on Chromium 153.0.8010.12 SwiftShader / Babylon 9.32.0; bound iou 0.97, mad 4): in a layer the rectangle is the layer's own projection, in the world the projection of the whole canvas is squeezed into the rectangle (both as X_ITE does); a Viewport in the world is drawn by a camera of its own over the world, with the depth cleared between the two; X_ITE keeps one depth buffer, so a world object in front of the Viewport's content is not hidden behind it here (not compared); a pointer outside the rectangle does not reach the layer or the Viewport's children (compared with TouchSensors); XSD finding: x3d-4.0.xsd (x3d_mcp) takes a Viewport as the viewport of a layer, not as a child of Scene or a group; the world-level fixture is checked against the XSD plus one line (xsdAllow, the receipt names it)"},"VisibilitySensor":{"status":"bridged","note":"occlusion by other shapes is not tested, by either engine (X_ITE 16.6.0 tests the frustum only); compared with X_ITE: inside, behind the camera, beyond the side plane, a box straddling the side plane (active), just outside (inactive), centre moved out and back, enabled false and true; one decision per frame; enterTime and exitTime are the frame timestamps"},"VolumeData":{"status":"gap","note":"X_ITE 16.6.0 draws 400 view-aligned slices with no opacity correction; the bridge marches a ray on the same planes but accumulates in float where X_ITE blends 8 bit per slice, so a volume of faint alpha differs by tens of levels (the tests check saturated colours); bboxSize and bboxCenter are kept and change nothing (they only matter for culling, as in X_ITE); opaque shapes that cut through a volume are not cut per pixel (the box is depth tested as a whole); fog and clip planes are not applied to the volume"},"VolumeEmitter":{"status":"base","note":""},"VolumePickSensor":{"status":"bridged","note":"compared with X_ITE 16.6.0 in scene mode: sensors in a Transform with a Shape sibling (X_ITE 16.6.0 does not traverse a group that holds only a pick sensor, so the fixtures add a 0.02 unit Box beside each sensor); Cylinder and IndexedFaceSet tetrahedron as picking geometry, BOUNDS and GEOMETRY against a Box and a Sphere; picking geometries the body cannot read as vertices (anything beyond the primitives, IndexedFaceSet, IndexedTriangleSet, PointSet, line sets) never pick; the sensor stays inactive; GEOMETRY is a convex hull test (GJK); a concave picking geometry counts as its hull"},"WaveShaper":{"status":"bridged","note":"oversample is compared against X_ITE only (the aliasing energy above 8 kHz agrees within 0.01), not against an ideal band limited reference; the curve is held to Float32 as in Web Audio"},"WindPhysicsModel":{"status":"base","note":""},"WorldInfo":{"status":"base","note":""}};
/* WGSL ports of the six distinct GLSL parts in the brain and torso scenes (4 ComposedShaders in the brain hero, 16 in the torso).
   A port is chosen by the FNV-1a hash of the whitespace-collapsed GLSL, as in the Collider page, so edited GLSL falls back to the plain material.
   Babylon's WGSL ShaderMaterial wants `attribute`, `uniform name: type;` and `varying` declarations and the VertexInputs / FragmentInputs entry points.
   Each port is a term-for-term translation of the GLSL (same constants, same order of operations); the GLSL itself stays in the X3D file. */

const VERT_BRAIN = `
attribute position: vec3f;
attribute normal: vec3f;
attribute color: vec4f;
uniform worldView: mat4x4f;
uniform projection: mat4x4f;
varying vN: vec3f;
varying vP: vec3f;
varying vAO: f32;
varying vRel: f32;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let p = uniforms.worldView * vec4f(vertexInputs.position, 1.0);
  vertexOutputs.vP = p.xyz;
  vertexOutputs.vN = (uniforms.worldView * vec4f(vertexInputs.normal, 0.0)).xyz;
  vertexOutputs.vAO = clamp((vertexInputs.color.g - 0.17) / 0.83, 0.0, 1.0);
  vertexOutputs.vRel = p.z - (uniforms.worldView * vec4f(0.0, 0.0, 0.0, 1.0)).z;
  vertexOutputs.position = uniforms.projection * p;
}`;

const FRAG_CORTEX = `
uniform rimColor: vec3f; uniform rimColor2: vec3f; uniform bodyColor: vec3f;
uniform rimPower: f32; uniform baseAlpha: f32; uniform rimAlpha: f32; uniform aoGamma: f32; uniform specular: f32; uniform backDim: f32; uniform sulcAlpha: f32;
uniform sulcColor: vec3f; uniform sulcLo: f32; uniform sulcHi: f32;
uniform edgeColor: vec3f; uniform edgeAlpha: f32; uniform edgeLo: f32; uniform edgeW: f32; uniform farDim: f32; uniform farR: f32;
uniform passMode: f32;
varying vN: vec3f; varying vP: vec3f; varying vAO: f32; varying vRel: f32;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let N = normalize(fragmentInputs.vN);
  let V = normalize(-fragmentInputs.vP);
  let d = dot(N, V);
  let fr = step(0.0, d);
  let ndv = abs(d);
  let Nf = select(N, -N, d < 0.0);
  let ao = pow(clamp(fragmentInputs.vAO, 0.0, 1.0), uniforms.aoGamma);
  let cr = smoothstep(uniforms.sulcLo, uniforms.sulcHi, ao);
  let f = pow(1.0 - ndv, uniforms.rimPower);
  let hue = smoothstep(-0.15, 0.95, N.x * 0.85 - N.y * 0.55 + 0.25 * sin(fragmentInputs.vP.y * 0.045 + fragmentInputs.vP.x * 0.03));
  var rimc = mix(uniforms.rimColor, uniforms.rimColor2, hue);
  let film = 0.5 + 0.5 * cos(6.2831853 * (ndv * 1.7 + 0.35 * ao));
  rimc = mix(rimc, rimc.zxy * vec3f(0.9, 1.0, 1.0) + vec3f(0.1), 0.28 * film * f);
  let L1 = normalize(vec3f(-0.5, 0.7, 0.55));
  let H1 = normalize(L1 + V);
  let L2 = normalize(vec3f(0.85, -0.15, 0.45));
  let H2 = normalize(L2 + V);
  let s1 = pow(max(dot(Nf, H1), 0.0), 90.0) * (0.2 + 0.8 * cr);
  let s2 = pow(max(dot(Nf, H2), 0.0), 30.0) * 0.30 * cr;
  let dif = 0.6 + 0.4 * dot(Nf, L1);
  let body = mix(uniforms.sulcColor, uniforms.bodyColor * dif, cr);
  let aBody = mix(uniforms.sulcAlpha, uniforms.baseAlpha, cr);
  let aRim = uniforms.rimAlpha * f * (0.35 + 0.65 * cr);
  let k = mix(uniforms.backDim, 1.0, fr);
  let spec = (vec3f(1.0, 0.97, 0.92) * s1 + vec3f(0.45, 0.75, 1.0) * s2) * uniforms.specular * fr;
  var aSp = clamp((s1 + s2) * uniforms.specular, 0.0, 1.0) * fr;
  var aTot = clamp((aBody + aRim) * k, 0.0, 1.0);
  var col = (body * aBody + rimc * aRim) / max(aBody + aRim, 0.001);
  let ridge = smoothstep(uniforms.edgeLo, uniforms.edgeLo + uniforms.edgeW, ao) * (1.0 - smoothstep(uniforms.edgeLo + uniforms.edgeW, uniforms.edgeLo + 2.2 * uniforms.edgeW, ao));
  let aEdge = clamp(uniforms.edgeAlpha * ridge * (0.5 + 0.5 * pow(max(dot(Nf, H1), 0.0), 2.0)), 0.0, 1.0) * mix(0.35, 1.0, fr);
  col = mix(col, uniforms.edgeColor, aEdge / max(aTot + aEdge, 0.001));
  aTot = aTot + aEdge * (1.0 - aTot);
  let depthK = mix(uniforms.farDim, 1.0, smoothstep(-uniforms.farR, 0.35 * uniforms.farR, fragmentInputs.vRel));
  aTot = aTot * depthK;
  aSp = aSp * depthK;
  let a = clamp(aTot + aSp * (1.0 - aTot), 0.0, 1.0);
  col = mix(col, spec / max(aSp, 0.001) + col * 0.0, clamp(aSp / max(a, 0.001), 0.0, 1.0));
  fragmentOutputs.color = vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), a);
}`;

const FRAG_AURA = `
uniform auraColor: vec3f; uniform auraColor2: vec3f; uniform auraPower: f32; uniform auraAlpha: f32;
uniform passMode: f32;
varying vN: vec3f; varying vP: vec3f; varying vAO: f32; varying vRel: f32;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let N = normalize(fragmentInputs.vN);
  let V = normalize(-fragmentInputs.vP);
  let d = dot(N, V);
  let f = pow(1.0 - clamp(d, 0.0, 1.0), uniforms.auraPower) * step(0.0, d);
  let hue = smoothstep(-0.55, 0.65, N.x * 0.85 - N.y * 0.55);
  fragmentOutputs.color = vec4f(mix(uniforms.auraColor, uniforms.auraColor2, hue),
    clamp(f * uniforms.auraAlpha * (0.4 + 0.6 * smoothstep(0.0, 0.8, fragmentInputs.vAO)) * mix(0.35, 1.0, smoothstep(-70.0, 25.0, fragmentInputs.vRel)), 0.0, 1.0));
}`;

const VERT_TORSO = `
attribute position: vec3f;
attribute normal: vec3f;
attribute color: vec4f;
uniform worldView: mat4x4f;
uniform projection: mat4x4f;
uniform useColor: f32;
varying vN: vec3f;
varying vP: vec3f;
varying vO: vec3f;
varying vC: vec2f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let p = uniforms.worldView * vec4f(vertexInputs.position, 1.0);
  vertexOutputs.vP = p.xyz;
  vertexOutputs.vO = vertexInputs.position;
  vertexOutputs.vN = normalize((uniforms.worldView * vec4f(vertexInputs.normal, 0.0)).xyz);
  vertexOutputs.vC = select(vec2f(1.0), vertexInputs.color.rg, uniforms.useColor > 0.5);
  vertexOutputs.position = uniforms.projection * p;
}`;

const FRAG_TORSO_GLASS = `
uniform rimColor: vec3f; uniform bodyColor: vec3f; uniform rimPower: f32; uniform baseAlpha: f32; uniform rimAlpha: f32;
uniform smoke: f32; uniform time: f32;
varying vN: vec3f; varying vP: vec3f; varying vO: vec3f; varying vC: vec2f;
fn hash(p0: vec3f) -> f32 {
  var p = fract(p0 * 0.3183099 + vec3f(0.1));
  p = p * 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
fn vnoise(x: vec3f) -> f32 {
  let i = floor(x);
  var f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3f(1.0, 0.0, 0.0)), f.x), mix(hash(i + vec3f(0.0, 1.0, 0.0)), hash(i + vec3f(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(hash(i + vec3f(0.0, 0.0, 1.0)), hash(i + vec3f(1.0, 0.0, 1.0)), f.x), mix(hash(i + vec3f(0.0, 1.0, 1.0)), hash(i + vec3f(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let N = normalize(fragmentInputs.vN);
  let V = normalize(-fragmentInputs.vP);
  let ndv = abs(dot(N, V));
  let f = pow(1.0 - ndv, uniforms.rimPower);
  let ao = fragmentInputs.vC.x;
  let fade = fragmentInputs.vC.y;
  var col = mix(uniforms.bodyColor * ao, uniforms.rimColor, f);
  var a = mix(uniforms.baseAlpha, uniforms.rimAlpha, f) * mix(1.4, 0.8, ao);
  if (uniforms.smoke > 0.0) {
    let q = fragmentInputs.vO * 0.016 + vec3f(0.0, uniforms.time * 0.035, uniforms.time * 0.02);
    let n = 0.55 * vnoise(q) + 0.30 * vnoise(q * 2.3 + vec3f(7.1)) + 0.15 * vnoise(q * 5.1 + vec3f(3.3));
    let s = smoothstep(0.30, 0.70, n);
    a = a * mix(1.0, 0.2 + 1.25 * s, uniforms.smoke);
    col = mix(col, col * (0.6 + 0.8 * s), uniforms.smoke);
  }
  fragmentOutputs.color = vec4f(col, clamp(a * fade, 0.0, 1.0));
}`;

const FRAG_TORSO_HALO = `
uniform rimColor: vec3f; uniform rimPower: f32; uniform intensity: f32;
varying vN: vec3f; varying vP: vec3f; varying vO: vec3f; varying vC: vec2f;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let N = normalize(fragmentInputs.vN);
  let V = normalize(-fragmentInputs.vP);
  let f = pow(1.0 - abs(dot(N, V)), uniforms.rimPower);
  let a = clamp(f * uniforms.intensity * fragmentInputs.vC.y, 0.0, 1.0);
  fragmentOutputs.color = vec4f(uniforms.rimColor, a);
}`;

/* wide lines (LineProperties.linewidthScaleFactor): one quad per segment, expanded in the vertex shader to a pixel width.
   Attributes per corner: position (this end), other (the far end), side (-1 or +1, and 0 / 1 for which end in uv.x). */
const VERT_RIBBON = `
attribute position: vec3f;
attribute other: vec3f;
attribute color: vec4f;
attribute uv: vec2f;
uniform worldViewProjection: mat4x4f;
uniform viewport: vec2f;
uniform widthPx: f32;
uniform tint: vec3f;
varying vC: vec4f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let a = uniforms.worldViewProjection * vec4f(vertexInputs.position, 1.0);
  let b = uniforms.worldViewProjection * vec4f(vertexInputs.other, 1.0);
  let sa = a.xy / a.w * uniforms.viewport * 0.5;
  let sb = b.xy / max(b.w, 1e-5) * uniforms.viewport * 0.5;
  var dir = sb - sa;
  let l = length(dir);
  dir = select(vec2f(1.0, 0.0), dir / l, l > 1e-6);
  let nrm = vec2f(-dir.y, dir.x);
  let off = nrm * vertexInputs.uv.y * uniforms.widthPx * 0.5 * 2.0 / uniforms.viewport;
  vertexOutputs.position = vec4f(a.xy + off * a.w, a.z, a.w);
  vertexOutputs.vC = vec4f(vertexInputs.color.rgb * uniforms.tint, vertexInputs.color.a);
}`;
const FRAG_RIBBON = `
uniform alpha: f32;
varying vC: vec4f;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  fragmentOutputs.color = vec4f(fragmentInputs.vC.rgb, uniforms.alpha);
}`;

/* textured Shapes with no Material are unlit in X3D: colour = texel, alpha = texel alpha (straight, source-over). Texel values are written as stored, as X_ITE does. */
const VERT_UNLIT = `
attribute position: vec3f;
attribute uv: vec2f;
uniform worldViewProjection: mat4x4f;
varying vUV: vec2f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  vertexOutputs.position = uniforms.worldViewProjection * vec4f(vertexInputs.position, 1.0);
  vertexOutputs.vUV = vertexInputs.uv;
}`;
const FRAG_UNLIT = `
var tex0Sampler: sampler;
var tex0: texture_2d<f32>;
uniform opacity: f32;
varying vUV: vec2f;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let c = textureSample(tex0, tex0Sampler, fragmentInputs.vUV);
  fragmentOutputs.color = vec4f(c.rgb, c.a * uniforms.opacity);
}`;

const normSrc = (s) => s.replace(/\s+/g, ' ').trim();
function fnv1a(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }

/* key = fnv1a(vertex) + '-' + fnv1a(fragment) over the GLSL as the scene carries it; filled in by tools (build-brain.py prints and checks them) */
const WGSL_PORTS = {
  cortex: { vs: VERT_BRAIN, fs: FRAG_CORTEX, attrs: ['position', 'normal', 'color'], uniforms: ['rimColor', 'rimColor2', 'bodyColor', 'rimPower', 'baseAlpha', 'rimAlpha', 'aoGamma', 'specular', 'backDim', 'sulcAlpha', 'sulcColor', 'sulcLo', 'sulcHi', 'edgeColor', 'edgeAlpha', 'edgeLo', 'edgeW', 'farDim', 'farR', 'passMode'] },
  aura: { vs: VERT_BRAIN, fs: FRAG_AURA, attrs: ['position', 'normal', 'color'], uniforms: ['auraColor', 'auraColor2', 'auraPower', 'auraAlpha', 'passMode'] },
  torsoGlass: { vs: VERT_TORSO, fs: FRAG_TORSO_GLASS, attrs: ['position', 'normal', 'color'], uniforms: ['useColor', 'rimColor', 'bodyColor', 'rimPower', 'baseAlpha', 'rimAlpha', 'smoke', 'time'] },
  torsoHalo: { vs: VERT_TORSO, fs: FRAG_TORSO_HALO, attrs: ['position', 'normal', 'color'], uniforms: ['useColor', 'rimColor', 'rimPower', 'intensity'] },
};
/* vertex-hash + '-' + fragment-hash of the whitespace-collapsed GLSL (computed from the lite scenes; build-brain.py re-checks them against the page's own scene files) */
const WGSL_BY_HASH = {
  'c89ae27e-c9456c60': 'cortex', 'c89ae27e-0afe3b95': 'aura',
  '4e142744-2250c51b': 'torsoGlass', '4e142744-f37b0ce5': 'torsoHalo',
};

function shaderSource(part) {
  for (const u of part.f.url) {
    if (/^\s*data:/i.test(u)) {
      const c = u.indexOf(','), head = u.slice(0, c);
      let body = u.slice(c + 1);
      if (/;base64/i.test(head)) { try { body = atob(body); } catch { body = ''; } }
      else if (/%[0-9a-f]{2}/i.test(body)) { try { body = decodeURIComponent(body); } catch { /* keep the raw text */ } }
      return body;
    }
    if (/void\s+main/.test(u)) return u;
  }
  return '';
}

// x3d.webgpu bridge (from x3d.babylonjs): a WGSL to GLSL ES 3.0 translator for the shaders the x3d.loom Babylon body writes in Babylon's WGSL
// dialect (`uniform x: T;`, `varying v: T;`, `attribute a: T;`, `uniforms.x`, `fragmentInputs.v`, `fragmentOutputs.color`,
// `var tSampler: sampler; var t: texture_3d<f32>;`). It lets the WebGL2 backend draw what the core only wrote for WebGPU:
// above all the generated volume shaders (one program per VolumeData / IsoSurfaceVolumeData / SegmentedVolumeData node,
// built from its render styles), which had no GLSL twin.
//
// It is a real translator, not text substitution: the source is tokenised and parsed, every expression is typed (WGSL `let`
// has no type to copy, GLSL needs one; WGSL compares vectors with `<`, GLSL with lessThan(); WGSL's abstract integer
// literals become floats where GLSL would refuse an int), and the output is printed from the tree. Anything outside the
// subset it knows (structs, arrays, pointers, `continuing`, `#include`) throws, and the caller keeps its fallback.
//
// translate(src, stage) -> GLSL body for Babylon's GLSL ShaderMaterial path (Babylon adds `#version 300 es` and turns
// `attribute` / `varying` / `gl_FragColor` into in / out). stage is 'vertex' or 'fragment'.
(function (G) {
  'use strict';

  /* ---- tokens ------------------------------------------------------------------------------------------------------ */
  const PUNCT = ['->', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '<<', '>>',
    '+', '-', '*', '/', '%', '<', '>', '=', '!', '~', '&', '|', '^', '(', ')', '{', '}', '[', ']', ',', ';', ':', '.', '@'];
  function tokenize(src) {
    const out = [];
    let i = 0;
    const n = src.length;
    while (i < n) {
      const c = src[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '#') {                                                     // a preprocessor line: only harmless ones pass
        let e = src.indexOf('\n', i); if (e < 0) e = n;
        const line = src.slice(i, e).trim();
        if (/^#\s*(include|extension)/.test(line)) throw new Error('unsupported: ' + line);
        out.push({ t: 'pp', v: line }); i = e; continue;
      }
      if (/[A-Za-z_]/.test(c)) {
        let e = i + 1; while (e < n && /[A-Za-z0-9_]/.test(src[e])) e++;
        out.push({ t: 'id', v: src.slice(i, e) }); i = e; continue;
      }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1]))) {
        const m = /^(0[xX][0-9a-fA-F]+[iu]?|(?:[0-9]+\.[0-9]*|\.[0-9]+|[0-9]+)(?:[eE][+-]?[0-9]+)?[fhiu]?)/.exec(src.slice(i));
        if (!m) throw new Error('bad number at ' + i);
        out.push({ t: 'num', v: m[1] }); i += m[1].length; continue;
      }
      const p = PUNCT.find((q) => src.startsWith(q, i));
      if (!p) throw new Error(`unexpected "${c}"`);
      out.push({ t: 'p', v: p }); i += p.length;
    }
    out.push({ t: 'eof', v: '' });
    return out;
  }

  /* ---- types ------------------------------------------------------------------------------------------------------- */
  // a type is { k: 'f'|'i'|'u'|'b'|'af'|'ai', n: 1..4 } (scalar n = 1), { mat: c, rows: r }, { tex: '2d'|'3d'|'cube' },
  // { sampler: true } or { void: true }. 'af' / 'ai' are WGSL's abstract float / int literals.
  const S = (k, n = 1) => ({ k, n });
  const VOID = { void: true };
  const isNum = (t) => t && t.k !== undefined;
  const concrete = (t) => (t && t.k === 'af' ? S('f', t.n) : t && t.k === 'ai' ? S('i', t.n) : t);
  const isFloatish = (t) => t && (t.k === 'f' || t.k === 'af');
  function unify(a, b) {                                     // the scalar kind two operands meet at
    if (!isNum(a) || !isNum(b)) return null;
    const ka = a.k, kb = b.k;
    if (ka === kb) return ka;
    if (ka === 'ai') return kb === 'af' ? 'af' : kb;
    if (kb === 'ai') return ka === 'af' ? 'af' : ka;
    if (ka === 'af') return kb === 'f' ? 'f' : kb === 'i' || kb === 'u' ? kb : 'f';
    if (kb === 'af') return ka;
    return ka;
  }
  const VEC = { vec2f: S('f', 2), vec3f: S('f', 3), vec4f: S('f', 4), vec2i: S('i', 2), vec3i: S('i', 3), vec4i: S('i', 4),
    vec2u: S('u', 2), vec3u: S('u', 3), vec4u: S('u', 4), f32: S('f'), i32: S('i'), u32: S('u'), bool: S('b'), f16: S('f') };
  function parseTypeName(name, gen) {                        // gen: inner type for vec3<f32> and texture_3d<f32>
    if (VEC[name]) return VEC[name];
    let m = /^vec([234])$/.exec(name);
    if (m) { if (!gen || !isNum(gen)) throw new Error('vector without element type'); return S(gen.k, +m[1]); }
    m = /^vec([234])h$/.exec(name); if (m) return S('f', +m[1]);
    m = /^mat([234])x([234])([fh])?$/.exec(name);
    if (m) return { mat: +m[1], rows: +m[2] };
    if (name === 'texture_2d') return { tex: '2d' };
    if (name === 'texture_3d') return { tex: '3d' };
    if (name === 'texture_cube') return { tex: 'cube' };
    if (name === 'sampler') return { sampler: true };
    return null;
  }
  const TYPE_WORDS = /^(vec[234][fiuh]?|mat[234]x[234][fh]?|f32|i32|u32|f16|bool|texture_2d|texture_3d|texture_cube|sampler)$/;
  function glslType(t) {
    if (t.void) return 'void';
    if (t.mat) return t.mat === t.rows ? `mat${t.mat}` : `mat${t.mat}x${t.rows}`;
    if (t.tex) return t.tex === '3d' ? 'highp sampler3D' : t.tex === 'cube' ? 'samplerCube' : 'sampler2D';
    const c = concrete(t);
    if (c.n === 1) return { f: 'float', i: 'int', u: 'uint', b: 'bool' }[c.k];
    return ({ f: '', i: 'i', u: 'u', b: 'b' }[c.k]) + 'vec' + c.n;
  }

  /* ---- parser ------------------------------------------------------------------------------------------------------ */
  function parse(tokens) {
    let p = 0;
    const peek = (o = 0) => tokens[p + o];
    const next = () => tokens[p++];
    const is = (v, o = 0) => { const t = tokens[p + o]; return t && (t.t === 'p' || t.t === 'id') && t.v === v; };
    const eat = (v) => { if (is(v)) { p++; return true; } return false; };
    const want = (v) => { if (!eat(v)) throw new Error(`expected "${v}" near "${peek().v}"`); };
    const ident = () => { const t = next(); if (t.t !== 'id') throw new Error('expected a name near "' + t.v + '"'); return t.v; };

    function type() {
      const name = ident();
      let gen = null;
      if (eat('<')) { gen = type(); if (eat(',')) type(); want('>'); }  // texture_2d<f32>, vec3<f32>, array<...> refused below
      const t = parseTypeName(name, gen);
      if (!t) throw new Error('unsupported type ' + name);
      return t;
    }
    function attrs() { const a = []; while (eat('@')) { a.push(ident()); if (eat('(')) { let d = 1; while (d) { const t = next(); if (t.v === '(') d++; else if (t.v === ')') d--; else if (t.t === 'eof') throw new Error('eof'); } } } return a; }

    // expressions, by precedence
    const BIN = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
    function expr(level = 0) {
      if (level === BIN.length) return unary();
      let l = expr(level + 1);
      for (;;) {
        const t = peek();
        if (t.t === 'p' && BIN[level].includes(t.v)) { p++; const r = expr(level + 1); l = { e: 'bin', op: t.v, l, r }; } else break;
      }
      return l;
    }
    function unary() {
      const t = peek();
      if (t.t === 'p' && (t.v === '-' || t.v === '!' || t.v === '~')) { p++; return { e: 'un', op: t.v, x: unary() }; }
      if (t.t === 'p' && (t.v === '&' || t.v === '*')) throw new Error('pointers are not supported');
      return postfix(primary());
    }
    function postfix(x) {
      for (;;) {
        if (eat('.')) { x = { e: 'mem', x, name: ident() }; continue; }
        if (eat('[')) { const i = expr(); want(']'); x = { e: 'idx', x, i }; continue; }
        return x;
      }
    }
    function args() { const a = []; want('('); if (!eat(')')) { do { a.push(expr()); } while (eat(',')); want(')'); } return a; }
    function primary() {
      const t = next();
      if (t.t === 'num') return { e: 'num', v: t.v };
      if (t.t === 'p' && t.v === '(') { const x = expr(); want(')'); return { e: 'par', x }; }
      if (t.t === 'id') {
        if (t.v === 'true' || t.v === 'false') return { e: 'bool', v: t.v };
        if (TYPE_WORDS.test(t.v)) {                                      // a constructor or conversion
          let gen = null;
          if (is('<')) { p++; gen = type(); want('>'); }
          if (/^vec[234]$/.test(t.v) && !gen) return { e: 'ctor', ty: null, base: t.v, a: args() };  // vec3(x): type from args
          const ty = parseTypeName(t.v, gen);
          if (!ty || ty.tex || ty.sampler) throw new Error('unsupported constructor ' + t.v);
          return { e: 'ctor', ty, a: args() };
        }
        if (t.v === 'array' || t.v === 'bitcast' || t.v === 'ptr') throw new Error('unsupported: ' + t.v);
        if (is('(')) return { e: 'call', f: t.v, a: args() };
        return { e: 'id', v: t.v };
      }
      throw new Error(`unexpected "${t.v}"`);
    }

    // statements
    function block() { want('{'); const b = []; while (!eat('}')) b.push(stmt()); return { s: 'block', b }; }
    function declOrAssign(inFor) {
      if (is('let') || is('var') || is('const')) {
        const kind = next().v;
        if (kind === 'var' && is('<')) throw new Error('address spaces are not supported');
        const name = ident();
        let ty = null;
        if (eat(':')) ty = type();
        let init = null;
        if (eat('=')) init = expr();
        return { s: 'decl', kind, name, ty, init };
      }
      const lhs = postfix(primary());
      const t = peek();
      if (t.t === 'p' && ['=', '+=', '-=', '*=', '/=', '%='].includes(t.v)) { p++; return { s: 'assign', op: t.v, lhs, rhs: expr() }; }
      if (t.t === 'p' && (t.v === '++' || t.v === '--')) { p++; return { s: 'inc', op: t.v, lhs }; }
      if (lhs.e === 'call') return { s: 'expr', x: lhs };
      if (inFor) throw new Error('bad for clause');
      throw new Error('a statement that does nothing near "' + t.v + '"');
    }
    function stmt() {
      if (peek().t === 'pp') return { s: 'pp', v: next().v };
      if (is('{')) return block();
      if (eat(';')) return { s: 'empty' };
      if (eat('if')) {
        const c = expr(); const then = block();
        let els = null;
        if (eat('else')) els = is('if') ? { s: 'block', b: [stmt()] } : block();
        return { s: 'if', c, then, els };
      }
      if (eat('loop')) {
        want('{'); const b = [];
        while (!eat('}')) { if (is('continuing')) throw new Error('continuing is not supported'); b.push(stmt()); }
        return { s: 'loop', body: { s: 'block', b } };
      }
      if (eat('while')) { const c = expr(); return { s: 'while', c, body: block() }; }
      if (eat('for')) {
        want('(');
        const init = is(';') ? null : declOrAssign(true); want(';');
        const c = is(';') ? null : expr(); want(';');
        const upd = is(')') ? null : declOrAssign(true); want(')');
        return { s: 'for', init, c, upd, body: block() };
      }
      if (eat('switch')) {
        const x = expr(); want('{'); const cases = [];
        while (!eat('}')) {
          if (eat('default')) { eat(':'); cases.push({ def: true, sel: [], body: block() }); continue; }
          want('case'); const sel = []; let def = false;
          do { if (eat('default')) def = true; else sel.push(expr()); } while (eat(','));
          eat(':'); cases.push({ def, sel, body: block() });
        }
        return { s: 'switch', x, cases };
      }
      if (eat('break')) { if (is('if')) throw new Error('break if is not supported'); want(';'); return { s: 'break' }; }
      if (eat('continue')) { want(';'); return { s: 'continue' }; }
      if (eat('discard')) { want(';'); return { s: 'discard' }; }
      if (eat('return')) { const x = is(';') ? null : expr(); want(';'); return { s: 'return', x }; }
      const s = declOrAssign(false); want(';'); return s;
    }

    // top level
    const prog = { globals: [], fns: [], pp: [] };
    while (peek().t !== 'eof') {
      if (peek().t === 'pp') { prog.globals.push({ g: 'pp', v: next().v }); continue; }
      const a = attrs();
      if (is('struct') || is('alias') || is('enable') || is('requires') || is('override')) throw new Error('unsupported: ' + peek().v);
      if (eat('fn')) {
        const name = ident(); want('(');
        const params = [];
        if (!eat(')')) { do { attrs(); const pn = ident(); want(':'); const pt = /Inputs$/.test(peek().v) ? (next(), { io: true }) : type(); params.push({ name: pn, ty: pt }); } while (eat(',')); want(')'); }
        let ret = VOID;
        if (eat('->')) { attrs(); ret = /Outputs$|Inputs$/.test(peek().v) ? (next(), VOID) : type(); }
        prog.fns.push({ name, params, ret, body: block(), stage: a.includes('fragment') ? 'fragment' : a.includes('vertex') ? 'vertex' : null });
        continue;
      }
      const kw = next();
      if (kw.t !== 'id' || !['uniform', 'varying', 'attribute', 'var', 'const', 'let'].includes(kw.v)) throw new Error(`unexpected "${kw.v}" at top level`);
      if (kw.v === 'var' && is('<')) throw new Error('address spaces are not supported');
      const name = ident();
      let ty = null; if (eat(':')) ty = type();
      let init = null; if (eat('=')) init = expr();
      want(';');
      prog.globals.push({ g: kw.v, name, ty, init, flat: a.includes('interpolate') });
    }
    return prog;
  }

  /* ---- printer with types ------------------------------------------------------------------------------------------ */
  const RESERVED = new Set(('attribute const uniform varying layout centroid flat smooth noperspective patch sample subroutine in out inout ' +
    'invariant precise precision highp mediump lowp input output common partition active asm class union enum typedef template this ' +
    'resource goto inline noinline public static extern external interface long short double half fixed unsigned superp filter ' +
    'sizeof cast namespace using buffer shared coherent volatile restrict readonly writeonly texture lessThan greaterThan equal notEqual ' +
    'not mod mix float int uint void vec2 vec3 vec4 ivec2 ivec3 ivec4 uvec2 uvec3 uvec4 bvec2 bvec3 bvec4 mat2 mat3 mat4 ' +
    'sampler2D sampler3D samplerCube texelFetch textureLod textureSize dFdx dFdy inversesqrt trunc atan').split(/\s+/));
  const SWZ = /^[xyzw]{1,4}$|^[rgba]{1,4}$/;
  const SAME = new Set(['abs', 'min', 'max', 'clamp', 'floor', 'ceil', 'round', 'fract', 'sign', 'sqrt', 'inverseSqrt', 'exp', 'exp2', 'log', 'log2',
    'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'pow', 'normalize', 'reflect', 'trunc', 'radians', 'degrees', 'saturate',
    'mix', 'atan2', 'fma', 'dpdx', 'dpdy', 'fwidth', 'refract', 'faceForward']);
  const RENAME = { inverseSqrt: 'inversesqrt', atan2: 'atan', dpdx: 'dFdx', dpdy: 'dFdy' };

  function print(prog, stage) {
    const fnSig = new Map(prog.fns.map((f) => [f.name, f]));
    const globals = new Map();                     // name -> { ty, kind }
    const scopes = [];
    const lookup = (n) => { for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i].has(n)) return scopes[i].get(n); return globals.get(n); };
    const nm = (n) => (RESERVED.has(n) || n.startsWith('gl_') ? n + '_x' : n);
    const declName = (n) => { if (RESERVED.has(n) || n.startsWith('gl_')) throw new Error(`"${n}" is reserved in GLSL and is bound by name`); return n; };

    function lit(v, wantK) {                       // a number, printed for the scalar kind it is used as
      let s = v, k;
      if (/^0[xX]/.test(s)) { k = s.endsWith('u') ? 'u' : 'i'; s = s.replace(/[iu]$/, ''); s = String(parseInt(s, 16)); if (k === 'u') s += 'u'; return { s, t: S(k) }; }
      if (/[fh]$/.test(s)) { s = s.slice(0, -1); k = 'f'; }
      else if (s.endsWith('u')) { return { s, t: S('u') }; }
      else if (s.endsWith('i')) { return { s: s.slice(0, -1), t: S('i') }; }
      else k = /[.eE]/.test(s) ? 'af' : 'ai';
      if (k === 'ai') {
        if (wantK === 'f' || wantK === 'af') return { s: s + '.0', t: S('f') };
        if (wantK === 'u') return { s: s + 'u', t: S('u') };
        return { s, t: S('ai') };
      }
      if (!/[.eE]/.test(s)) s += '.0';
      if (/^\./.test(s)) s = '0' + s;
      if (/\.([eE]|$)/.test(s)) s = s.replace('.', '.0');
      return { s, t: S(k === 'f' ? 'f' : 'af') };
    }

    // ex(node, wantK) -> { s, t }; wantK is the scalar kind the context expects ('f', 'i', 'u') or undefined
    function ex(x, wantK) {
      switch (x.e) {
        case 'num': return lit(x.v, wantK);
        case 'bool': return { s: x.v, t: S('b') };
        case 'par': { const r = ex(x.x, wantK); return { s: `(${r.s})`, t: r.t }; }
        case 'un': {
          const r = ex(x.x, wantK);
          if (x.op === '!' && r.t.n > 1) return { s: `not(${r.s})`, t: r.t };
          return { s: `(${x.op}${r.s})`, t: r.t };
        }
        case 'id': {
          const v = lookup(x.v);
          if (!v) throw new Error('unknown name ' + x.v);
          return { s: v.glsl || nm(x.v), t: v.ty };
        }
        case 'mem': {
          if (x.x.e === 'id' && ['uniforms', 'fragmentInputs', 'fragmentOutputs', 'vertexInputs', 'vertexOutputs', 'input'].includes(x.x.v) && !lookup(x.x.v)) {
            const root = x.x.v, f = x.name;
            if (root === 'fragmentOutputs') { if (f === 'color') return { s: 'gl_FragColor', t: S('f', 4) }; if (f === 'fragDepth') return { s: 'gl_FragDepth', t: S('f') }; throw new Error('unsupported output ' + f); }
            if (root === 'vertexOutputs' && f === 'position') return { s: 'gl_Position', t: S('f', 4) };
            if ((root === 'fragmentInputs' || root === 'input') && stage === 'fragment') {
              if (f === 'frontFacing') return { s: 'gl_FrontFacing', t: S('b') };
              if (f === 'position') return { s: 'gl_FragCoord', t: S('f', 4) };
            }
            const g = globals.get(f);
            if (!g) throw new Error(`unknown ${root}.${f}`);
            return { s: f, t: g.ty };
          }
          const b = ex(x.x);
          if (b.t.mat) throw new Error('matrix members are not supported');
          if (!SWZ.test(x.name)) throw new Error('unknown member ' + x.name);
          return { s: `${b.s}.${x.name}`, t: S(concrete(b.t).k, x.name.length) };
        }
        case 'idx': {
          const b = ex(x.x), i = ex(x.i, 'i');
          const t = b.t.mat ? S('f', b.t.rows) : S(concrete(b.t).k);
          return { s: `${b.s}[${i.s}]`, t };
        }
        case 'ctor': {
          if (!x.ty) {                                                    // vec3(x, ...): element type from the arguments
            const a0 = x.a.map((a) => ex(a));
            const k = a0.reduce((k, r) => (k ? unify(S(k), r.t) : concrete(r.t).k), null) || 'f';
            x.ty = S(concrete(S(k)).k, +x.base[3]);
          }
          const ty = x.ty;
          const wk = ty.mat ? 'f' : ty.k;
          const a = x.a.map((y) => ex(y, wk === 'b' ? undefined : wk).s);
          return { s: `${glslType(ty)}(${a.join(', ')})`, t: ty };
        }
        case 'call': return call(x, wantK);
        case 'bin': return bin(x, wantK);
      }
      throw new Error('unknown expression');
    }
    function kindOf(xs) {                          // the scalar kind a set of arguments meets at (for generic builtins)
      let k = null;
      for (const r of xs) { if (!isNum(r.t)) continue; k = k ? unify(S(k), r.t) : r.t.k; }
      return k;
    }
    function call(x, wantK) {
      const f = x.f;
      const user = fnSig.get(f);
      if (user) {
        if (user.params.length !== x.a.length) throw new Error(`${f}: ${x.a.length} arguments for ${user.params.length}`);
        const a = x.a.map((y, i) => ex(y, user.params[i].ty.k).s);
        return { s: `${nm(f)}(${a.join(', ')})`, t: user.ret };
      }
      if (f === 'textureSampleLevel' || f === 'textureSample' || f === 'textureSampleBias') {
        const t = ex(x.a[0]), c = ex(x.a[2], 'f');
        if (f === 'textureSample') return { s: `texture(${t.s}, ${c.s})`, t: S('f', 4) };
        const l = ex(x.a[3], 'f');
        return { s: f === 'textureSampleLevel' ? `textureLod(${t.s}, ${c.s}, ${l.s})` : `texture(${t.s}, ${c.s}, ${l.s})`, t: S('f', 4) };
      }
      if (f === 'textureDimensions') {
        const t = ex(x.a[0]);
        const n = t.t.tex === '3d' ? 3 : 2;
        return { s: `textureSize(${t.s}, ${x.a[1] ? ex(x.a[1], 'i').s : '0'})`, t: S('i', n) };
      }
      if (f === 'textureLoad') {
        const t = ex(x.a[0]), c = ex(x.a[1], 'i'), l = x.a[2] ? ex(x.a[2], 'i').s : '0';
        const n = t.t.tex === '3d' ? 3 : 2;
        return { s: `texelFetch(${t.s}, ivec${n}(${c.s}), int(${l}))`, t: S('f', 4) };
      }
      const pre = x.a.map((y) => ex(y));                                // a first pass for types
      if (f === 'select') {
        const k = kindOf([pre[0], pre[1]]);
        const fa = ex(x.a[0], k), tr = ex(x.a[1], k), c = ex(x.a[2]);
        const t = fa.t.n >= tr.t.n ? fa.t : tr.t;
        if (c.t.n > 1) return { s: `mix(${fa.s}, ${tr.s}, ${c.s})`, t };
        return { s: `((${c.s}) ? (${tr.s}) : (${fa.s}))`, t };
      }
      if (f === 'any' || f === 'all') { const a = ex(x.a[0]); return { s: a.t.n > 1 ? `${f}(${a.s})` : a.s, t: S('b') }; }
      if (f === 'length' || f === 'distance' || f === 'dot' || f === 'determinant') {
        const a = x.a.map((y) => ex(y, 'f').s); return { s: `${f}(${a.join(', ')})`, t: S('f') };
      }
      if (f === 'cross') { const a = x.a.map((y) => ex(y, 'f').s); return { s: `cross(${a.join(', ')})`, t: S('f', 3) }; }
      if (f === 'step' || f === 'smoothstep') {
        const k = kindOf(pre) || 'f';
        const a = x.a.map((y) => ex(y, k === 'ai' || k === 'af' ? 'f' : k).s);
        const t = pre[pre.length - 1].t.n >= pre[0].t.n ? pre[pre.length - 1].t : pre[0].t;
        return { s: `${f}(${a.join(', ')})`, t: S('f', t.n) };
      }
      if (SAME.has(f)) {
        let k = kindOf(pre) || 'f';
        if (k === 'ai' && wantK) k = wantK;
        const floatOnly = !['abs', 'min', 'max', 'clamp', 'sign'].includes(f);
        if (floatOnly || k === 'af') k = 'f';
        const a = x.a.map((y) => ex(y, k).s);
        const n = Math.max(...pre.map((r) => (isNum(r.t) ? r.t.n : 1)));
        const t = S(k, f === 'mix' ? Math.max(pre[0].t.n, pre[1].t.n) : n);
        if (f === 'saturate') return { s: `clamp(${a[0]}, 0.0, 1.0)`, t };
        if (f === 'fma') return { s: `((${a[0]}) * (${a[1]}) + (${a[2]}))`, t };
        return { s: `${RENAME[f] || f}(${a.join(', ')})`, t };
      }
      throw new Error('unsupported builtin ' + f);
    }
    const REL = { '<': 'lessThan', '>': 'greaterThan', '<=': 'lessThanEqual', '>=': 'greaterThanEqual', '==': 'equal', '!=': 'notEqual' };
    function bin(x, wantK) {
      const op = x.op;
      if (op === '&&' || op === '||') { const l = ex(x.l), r = ex(x.r); return { s: `(${l.s} ${op} ${r.s})`, t: S('b') }; }
      const l0 = ex(x.l), r0 = ex(x.r);
      let k = unify(l0.t, r0.t);
      if ((k === 'ai' || k === 'af') && wantK && !REL[op]) k = k === 'af' && wantK !== 'f' ? 'f' : wantK;
      const l = ex(x.l, k), r = ex(x.r, k);
      if (REL[op]) {
        const n = Math.max(l.t.n || 1, r.t.n || 1);
        if (n > 1) return { s: `${REL[op]}(${l.s}, ${r.s})`, t: S('b', n) };
        return { s: `(${l.s} ${op} ${r.s})`, t: S('b') };
      }
      let t;
      if (l.t.mat && r.t.mat) t = r.t;
      else if (l.t.mat) t = S('f', l.t.rows);
      else if (r.t.mat) t = S('f', r.t.mat);
      else t = S(k || concrete(l.t).k, Math.max(l.t.n, r.t.n));
      if (op === '%' && isFloatish(t)) {
        // WGSL's float % truncates (like C's fmod); GLSL's mod() floors, which differs for negative operands
        return { s: `(${l.s} - ${r.s} * trunc(${l.s} / ${r.s}))`, t };
      }
      return { s: `(${l.s} ${op} ${r.s})`, t };
    }

    // statements
    const out = [];
    let ind = '';
    const line = (s) => out.push(ind + s);
    // WGSL reads uniforms and stage inputs through uniforms.x / fragmentInputs.x, so a local may share their names;
    // in GLSL it would shadow them. Such locals get a suffix.
    function declare(name, ty) { scopes[scopes.length - 1].set(name, { ty, glsl: globals.has(name) ? name + '_l' : nm(name) }); }
    const local = (name) => lookup(name).glsl;
    function decl(s) {
      let ty = s.ty, init = null;
      if (s.init) { const r = ex(s.init, ty ? ty.k : undefined); init = r.s; if (!ty) ty = concrete(r.t); }
      if (!ty) throw new Error(`${s.name} has no type`);
      if (ty.void) throw new Error(`${s.name} holds a void call`);
      declare(s.name, ty);
      return `${glslType(ty)} ${local(s.name)}${init != null ? ' = ' + init : ''}`;
    }
    function assign(s) {
      if (s.s === 'decl') return decl(s);
      if (s.s === 'inc') return `${ex(s.lhs).s}${s.op}`;
      if (s.s === 'expr') return ex(s.x).s;
      const l = ex(s.lhs);
      const r = ex(s.rhs, concrete(l.t).k);
      if (s.op === '%=' && isFloatish(l.t)) return `${l.s} = ${l.s} - ${r.s} * trunc(${l.s} / ${r.s})`;
      return `${l.s} ${s.op} ${r.s}`;
    }
    function body(b) { scopes.push(new Map()); for (const s of b.b) st(s); scopes.pop(); }
    function st(s) {
      switch (s.s) {
        case 'pp': out.push(s.v); return;
        case 'empty': return;
        case 'block': line('{'); ind += '  '; body(s); ind = ind.slice(2); line('}'); return;
        case 'decl': case 'assign': case 'inc': case 'expr': line(assign(s) + ';'); return;
        case 'if': {
          const c = ex(s.c);
          line(`if (${c.s}) {`); ind += '  '; body(s.then); ind = ind.slice(2);
          if (s.els) { line('} else {'); ind += '  '; body(s.els); ind = ind.slice(2); }
          line('}'); return;
        }
        case 'loop': line('for (;;) {'); ind += '  '; body(s.body); ind = ind.slice(2); line('}'); return;
        case 'while': line(`while (${ex(s.c).s}) {`); ind += '  '; body(s.body); ind = ind.slice(2); line('}'); return;
        case 'for': {
          scopes.push(new Map());
          const i = s.init ? assign(s.init) : '', c = s.c ? ex(s.c).s : '', u = s.upd ? assign(s.upd) : '';
          line(`for (${i}; ${c}; ${u}) {`); ind += '  '; body(s.body); ind = ind.slice(2); line('}');
          scopes.pop(); return;
        }
        case 'switch': {
          const x = ex(s.x);
          line(`switch (${x.s}) {`); ind += '  ';
          for (const c of s.cases) {
            const labels = c.sel.map((e) => `case ${ex(e, concrete(x.t).k).s}:`);
            if (c.def) labels.push('default:');
            line(labels.join(' ') + ' {'); ind += '  '; body(c.body); ind = ind.slice(2); line('}');
            line('  break;');                                           // WGSL cases never fall through
          }
          ind = ind.slice(2); line('}'); return;
        }
        case 'break': line('break;'); return;
        case 'continue': line('continue;'); return;
        case 'discard': line('discard;'); return;
        case 'return': line(s.x ? `return ${ex(s.x, fnRet && fnRet.k).s};` : 'return;'); return;
      }
      throw new Error('unknown statement ' + s.s);
    }

    // globals
    const head = ['precision highp float;', 'precision highp int;', 'precision highp sampler3D;'];
    for (const g of prog.globals) {
      if (g.g === 'pp') { head.push(g.v); continue; }
      if (g.ty && g.ty.sampler) { globals.set(g.name, { ty: g.ty, glsl: '/*sampler*/' }); continue; }   // GLSL samplers carry their own state
      if (g.g === 'var' && g.ty && g.ty.tex) { globals.set(g.name, { ty: g.ty }); head.push(`uniform ${glslType(g.ty)} ${declName(g.name)};`); continue; }
      if (g.g === 'uniform') { globals.set(g.name, { ty: g.ty }); head.push(`uniform ${glslType(g.ty)} ${declName(g.name)};`); continue; }
      if (g.g === 'varying') {
        globals.set(g.name, { ty: g.ty });
        head.push(`${g.flat || g.ty.k === 'i' || g.ty.k === 'u' ? 'flat ' : ''}varying ${glslType(g.ty)} ${declName(g.name)};`); continue;
      }
      if (g.g === 'attribute') { globals.set(g.name, { ty: g.ty }); head.push(`attribute ${glslType(g.ty)} ${declName(g.name)};`); continue; }
      if (g.g === 'const' || g.g === 'let') {
        const r = ex(g.init, g.ty ? g.ty.k : undefined); const ty = g.ty || concrete(r.t);
        globals.set(g.name, { ty }); head.push(`const ${glslType(ty)} ${nm(g.name)} = ${r.s};`); continue;
      }
      throw new Error(`a module-scope "var" (${g.name}) is not supported`);
    }
    // prototypes first: WGSL lets a function call one defined further down, GLSL does not
    const user = prog.fns.filter((f) => !f.stage);
    const pname = (n) => (globals.has(n) ? n + '_l' : nm(n));
    const sig = (f) => `${glslType(f.ret)} ${nm(f.name)}(${f.params.map((p) => `${glslType(p.ty)} ${pname(p.name)}`).join(', ')})`;
    for (const f of user) head.push(sig(f) + ';');
    let fnRet = null;
    for (const f of prog.fns) {
      if (f.stage && f.stage !== stage) continue;
      fnRet = f.ret;
      out.push(f.stage ? 'void main(void) {' : sig(f) + ' {');
      ind = '  ';
      scopes.push(new Map());
      for (const p of f.params) if (!p.ty.io) declare(p.name, p.ty);
      body(f.body);
      scopes.pop();
      ind = '';
      out.push('}');
    }
    if (!prog.fns.some((f) => f.stage === stage)) throw new Error('no @' + stage + ' entry point');
    return head.join('\n') + '\n' + out.join('\n') + '\n';
  }

  function translate(src, stage) {
    if (stage !== 'vertex' && stage !== 'fragment') throw new Error('stage must be vertex or fragment');
    return print(parse(tokenize(String(src))), stage);
  }

  const api = { translate, tokenize, parse };
  G.X3DWgslToGlsl = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

// ---- the WebGL2 backend of the Babylon body (Body.init with opts.backend 'webgl2' or 'auto' calls install()) ------------------------------
// Every ShaderMaterial the body makes in WGSL is translated once per distinct source pair and registered in Babylon's GLSL store; a source
// the translator refuses draws flat (a translucent grey proxy) with one warning, instead of Babylon fetching "<name>.vertex.fx" (a 404).
(function (G) {
  'use strict';
  let installed = false;
  function install() {
    if (installed) return; installed = true;
    const B = G.BABYLON, T = G.X3DWgslToGlsl;
    if (!B || !B.ShaderMaterial || !T) throw new Error('webgl2.js needs BABYLON and the translator');
    const GLS = B.ShaderStore.ShadersStore, W = B.ShaderStore.ShadersStoreWGSL;
    GLS.x3dFlatVertexShader = 'precision highp float;\nattribute vec3 position;\n#ifdef WVP\nuniform mat4 worldViewProjection;\n#else\nuniform mat4 worldView; uniform mat4 projection;\n#endif\nvoid main(void) {\n#ifdef WVP\n  gl_Position = worldViewProjection * vec4(position, 1.0);\n#else\n  gl_Position = projection * worldView * vec4(position, 1.0);\n#endif\n}';
    GLS.x3dFlatFragmentShader = 'precision highp float;\nvoid main(void) { gl_FragColor = vec4(0.62, 0.66, 0.74, 0.55); }';
    const Base = B.ShaderMaterial, cache = new Map(), warned = new Set(), stats = (G.__x3dWebGL2 = { translated: 0, flat: [] });
    let seq = 0;
    const key = (sp, k) => (typeof sp === 'string' ? sp : (sp && (sp[k] || sp[k + 'Element'])) || '');
    class WebGL2ShaderMaterial extends Base {
      constructor(name, scene, shaderPath, options, fastMode) {
        const eng = scene && scene.getEngine && scene.getEngine(), opts = options ? Object.assign({}, options) : {};
        let sp = shaderPath;
        if (eng && !eng.isWebGPU && opts.shaderLanguage === B.ShaderLanguage.WGSL && sp && typeof sp === 'object' && !sp.vertexSource && !sp.fragmentSource) {
          const vs = W[key(sp, 'vertex') + 'VertexShader'], fs = W[key(sp, 'fragment') + 'FragmentShader'];
          let tag = vs && fs ? cache.get(vs + '\u0000' + fs) : null;
          if (!tag && vs && fs) {
            try { const gv = T.translate(vs, 'vertex'), gf = T.translate(fs, 'fragment'); tag = 'x3dw2g_' + (++seq); GLS[tag + 'VertexShader'] = gv; GLS[tag + 'FragmentShader'] = gf; cache.set(vs + '\u0000' + fs, tag); }
            catch (e) { if (!warned.has(e.message)) { warned.add(e.message); console.warn('[x3d bridge webgl2] ' + name + ': WGSL to GLSL failed (' + e.message + ')'); } }
          }
          opts.shaderLanguage = B.ShaderLanguage.GLSL;
          if (tag) { sp = { vertex: tag, fragment: tag }; stats.translated++; }
          else {
            const wvp = (opts.uniforms || []).includes('worldViewProjection');
            sp = { vertex: 'x3dFlat', fragment: 'x3dFlat' }; opts.attributes = ['position']; opts.uniforms = wvp ? ['worldViewProjection'] : ['worldView', 'projection'];
            opts.samplers = []; opts.defines = wvp ? ['#define WVP'] : []; opts.needAlphaBlending = true; stats.flat.push(String(name));
          }
        }
        super(name, scene, sp, opts, fastMode);
      }
    }
    B.ShaderMaterial = WebGL2ShaderMaterial;
  }
  G.X3DWebGL2 = { install };
})(typeof window !== 'undefined' ? window : globalThis);

/* Babylon WebGPU body for the X3D reader: draws what the reader holds, runs the event loop, owns the camera and the pointer sensors.
   Pinned Babylon build is loaded by the page (see build-brain.py); this file only needs the global BABYLON. */

const B_UNIFORM_SCALE_NOTE = 'shaders read x3d_NormalMatrix as the upper 3x3 of the model-view matrix: exact for uniform scale (every Transform in these scenes is).';

class Body {
  constructor(canvas, opts) {
    this.canvas = canvas; this.opts = opts || {};
    this.rec = new Map();            // raw node id -> { tn, kids, meshes, ... }
    this.meshesOf = new Map();       // raw node id (material, shader, texture, geometry...) -> [mesh]
    this.texCache = new Map(); this.geoCache = new Map();
    this.sensors = new Map();        // raw TouchSensor id -> { node, group }
    this.notes = new Set(); this.frameTimes = [];
    this.pose = { pos: [0, 0, 10], q: [0, 0, 0, 1], center: [0, 0, 0], fov: 0.7854 };
    this.tr = null; this.bound = null; this.vpStack = [];
    this.look = { wired: false };
    this.stats = { frames: 0 };
  }

  /* opts.backend: 'webgpu' (the default, as before), 'webgl2', or 'auto' (WebGPU when the browser has an adapter, else WebGL2). WebGL2 needs
     bridge/src/webgl2.js on the page (it translates the body's WGSL ShaderMaterials to GLSL: volumes, wide lines, point quads, hatching, unlit). */
  async init() {
    const want = this.opts.backend || 'webgpu';
    /* in 'auto' a WebGPU start gets a deadline: a browser can hand out an adapter whose device never arrives (headless Chrome's SwiftShader
       adapter does this for a second page in the same browser), and the page would wait on a black canvas for ever */
    const deadline = (p, ms, what) => want !== 'auto' ? p : Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' took longer than ' + ms / 1000 + ' s')), ms))]);
    let gpu = want !== 'webgl2' && navigator.gpu && (await deadline(navigator.gpu.requestAdapter(), 10000, 'requestAdapter').catch(() => null));
    if (!gpu && want === 'webgpu') throw new Error('WebGPU is not available in this browser, or the adapter was refused.');
    let e;
    if (gpu) {
      e = new BABYLON.WebGPUEngine(this.canvas, { antialias: true, adaptToDeviceRatio: true, powerPreference: 'high-performance', stencil: false });
      try {
        await deadline(e.initAsync(), 20000, 'WebGPU device start');
        this.engine = e;
        this.backendKind = 'WebGPU';
      } catch (err) {
        if (want !== 'auto') throw err;
        this.webgpuFailure = String((err && err.message) || err);
        try { e.dispose(); } catch (_) { /* half started */ }
        e = null; gpu = null;
        /* a canvas that has handed out a 'webgpu' context never gives a 'webgl2' one: draw on a fresh canvas (hosts read body.canvas) */
        if (this.canvas.parentNode) { const fresh = this.canvas.cloneNode(false); this.canvas.replaceWith(fresh); this.canvas = fresh; }
      }
    }
    if (!e) {
      const W2 = typeof window !== 'undefined' && window.X3DWebGL2;
      if (!(W2 && W2.install)) throw new Error('WebGL2 backend asked for, but bridge/src/webgl2.js is not on the page.');
      W2.install();
      e = this.engine = new BABYLON.Engine(this.canvas, true, { antialias: true, adaptToDeviceRatio: true, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: true }, true);
      this.backendKind = 'WebGL2';
    }
    this.adapterInfo = gpu && gpu.info ? { vendor: gpu.info.vendor, architecture: gpu.info.architecture, description: gpu.info.description } : {};
    const s = this.scene = new BABYLON.Scene(e);
    s.useRightHandedSystem = true;
    s.clearColor = new BABYLON.Color4(0.003, 0.005, 0.012, 1);
    s.skipPointerMovePicking = true; s.autoClear = true;
    const ic = s.imageProcessingConfiguration;
    this.setTone(this.opts.tone === undefined ? 'neutral' : this.opts.tone);
    ic.exposure = this.opts.exposure || 1; ic.contrast = 1;
    const c = this.cam = new BABYLON.FreeCamera('cam', new BABYLON.Vector3(0, 0, 10), s);
    c.minZ = 0.5; c.maxZ = 4000; c.inputs.clear();
    this.lights = [];
    this.setupInput();
    new ResizeObserver(() => { e.resize(); this.applyCamera(); }).observe(this.canvas);
    e.runRenderLoop(() => this.frame());
    return this;
  }

  /* tone mapping reaches the PBR and Standard materials only (their shaders apply it); the ported ComposedShaders write their values as authored, as X_ITE's do */
  setTone(kind) {
    const ic = this.scene.imageProcessingConfiguration, C = BABYLON.ImageProcessingConfiguration;
    ic.toneMappingEnabled = kind && kind !== 'none';
    if (kind === 'neutral') ic.toneMappingType = C.TONEMAPPING_KHR_PBR_NEUTRAL; else if (kind === 'aces') ic.toneMappingType = C.TONEMAPPING_ACES; else if (kind === 'standard') ic.toneMappingType = C.TONEMAPPING_STANDARD;
    this.tone = kind;
  }

  /* ----------------------------------------------------------------- world */
  setWorld(world, baseUrl, resolve) {
    this.clearWorld();
    this.world = world; this.baseUrl = baseUrl; this.resolve = resolve || ((u) => u);
    this.root = new BABYLON.TransformNode('x3d-root', this.scene);
    for (const n of world.children) this.build(n, this.root, []);
    for (const n of world.nodes) if (n.type === 'Viewpoint' && !n._seen) { /* vp nodes are built through build() */ }
    this.buildLights();
    this.applyBackground();
    this.applyClip();
  }
  clearWorld() {
    if (!this.root) return;
    this.scene.meshes.slice().forEach((m) => m.dispose(false, false));
    this.scene.transformNodes.slice().forEach((t) => t.dispose());
    this.scene.materials.slice().forEach((m) => m.dispose(true, true));
    this.scene.lights.slice().forEach((l) => l.dispose());
    this.scene.geometries.slice().forEach((g) => g.dispose());
    this.rec.clear(); this.meshesOf.clear(); this.geoCache.clear(); this.sensors.clear(); this.lights = []; this.vpStack = []; this.bound = null;
    if (this.env) { this.env.dispose(); this.env = null; }
    this.root = null;
  }
  note(msg) { if (!this.notes.has(msg)) { this.notes.add(msg); if (this.opts.onNote) this.opts.onNote(msg); } }

  /* dispatcher: Group-like nodes make a TransformNode, Shapes make meshes, the rest set scene state */
  build(n, parent, chain) {
    if (!n) return null;
    switch (n.type) {
      case 'Group': case 'Switch': case 'Transform': case 'Billboard': return this.buildGroup(n, parent, chain);
      case 'Shape': return this.buildShape(n, parent, chain);
      case 'Viewpoint': { const r = { node: n, parent, tn: parent }; this.rec.set(n.id, r); (this.viewpoints ||= []).includes(n) || this.viewpoints.push(n); this.vpParent ||= new Map(); this.vpParent.set(n, parent); return r; }
      case 'TouchSensor': this.sensors.set(n.id, { node: n, group: chain[0] || null, parentTN: parent }); return null;
      case 'ClipPlane': this.clipNodes = (this.clipNodes || []).filter((x) => x !== n).concat(n); this.clipParent = parent; return null;
      case 'DirectionalLight': case 'EnvironmentLight': this.lightNodes = (this.lightNodes || []).filter((x) => x !== n).concat(n); return null;
      case 'Sound': this.soundNode = n; return null;
      case 'NavigationInfo': case 'Background': case 'Fog': case 'WorldInfo': case 'TimeSensor': case 'ScalarInterpolator': case 'PositionInterpolator': case 'OrientationInterpolator': case 'ColorInterpolator': return null; // scene state or event nodes: the reader runs them
      default: this.note('skipped <' + n.type + '>'); return null;
    }
  }
  buildGroup(n, parent, chain) {
    const tn = new BABYLON.TransformNode(n.def || n.type, this.scene);
    tn.parent = parent;
    const r = { node: n, tn, kids: [], chain: [n, ...chain] };
    this.rec.set(n.id, r);
    if (n.type === 'Transform') this.applyTransform(n, tn);
    if (n.type === 'Billboard') (this.billboards ||= []).push(r); // turned toward the eye every frame by updateBillboards (Babylon's own billboard mode points +Z the wrong way in a right-handed scene)
    const host = tn;
    for (const c of n.f.children) { const cr = this.build(c, host, r.chain); r.kids.push(cr); }
    if (n.type === 'Switch') this.applySwitch(n);
    if (n.f.visible === false) tn.setEnabled(false);
    return r;
  }
  applyTransform(n, tn) {
    const f = n.f, T = f.translation, S = f.scale, c = f.center, sr = f.scaleOrientation, rot = f.rotation;
    const simple = !c[0] && !c[1] && !c[2] && !sr[3];
    if (simple) {
      tn.position.set(T[0], T[1], T[2]);
      tn.rotationQuaternion = new BABYLON.Quaternion(...R.quat.fromAxisAngle(rot, rot[3]));
      tn.scaling.set(S[0], S[1], S[2]);
      return;
    }
    // general case: T * C * R * SR * S * -SR * -C as one matrix; a non-uniform scale under SR becomes a shear, which a TransformNode keeps as a matrix
    const M = BABYLON.Matrix;
    const tr = (v) => M.Translation(v[0], v[1], v[2]);
    const rq = (q) => { const m = new M(); new BABYLON.Quaternion(...R.quat.fromAxisAngle(q, q[3])).toRotationMatrix(m); return m; };
    // BABYLON multiplies row-vector style (v * M), so compose in the opposite order
    const parts = [tr([-c[0], -c[1], -c[2]]), rq([sr[0], sr[1], sr[2], -sr[3]]), M.Scaling(S[0], S[1], S[2]), rq(sr), rq(rot), tr(c), tr(T)];
    let out = M.Identity(); for (const p of parts) out = out.multiply(p);
    out.decompose(tn.scaling, tn.rotationQuaternion = new BABYLON.Quaternion(), tn.position);
    this.note('Transform with center or scaleOrientation decomposed to TRS (shear dropped)');
  }
  applySwitch(n) {
    const r = this.rec.get(n.id); if (!r) return;
    r.kids.forEach((k, i) => { const on = i === n.f.whichChoice; if (k && k.tn) k.tn.setEnabled(on); });
  }

  /* ---------------------------------------------------------------- shapes */
  buildShape(n, parent, chain) {
    const f = n.f, g = f.geometry, app = f.appearance;
    const r = { node: n, meshes: [], chain: [n, ...chain] };
    this.rec.set(n.id, r);
    if (!g) return r;
    const tn = new BABYLON.TransformNode('shape-' + (n.def || n.id), this.scene); tn.parent = parent; r.tn = tn;
    const mats = this.materialsFor(n, g, app);
    if (!mats) return r;
    for (const [i, spec] of mats.entries()) {
      const mesh = this.makeMesh(n, g, spec, i);
      if (!mesh) continue;
      mesh.parent = tn; mesh.metadata = { shape: n, chain: r.chain, pick: f.pointerEvents !== false && !spec.noPick };
      mesh.isPickable = mesh.metadata.pick;
      r.meshes.push(mesh);
      const cg = r.chain.find((gr) => gr.f.children && gr.f.children.some((c) => c.type === 'ClipPlane'));
      if (cg) (this.clipMeshes ||= []).push({ mesh, clip: cg.f.children.find((c) => c.type === 'ClipPlane'), group: cg });
      for (const dep of spec.deps || []) { const l = this.meshesOf.get(dep.id) || []; l.push(mesh); this.meshesOf.set(dep.id, l); }
    }
    if (f.visible === false) tn.setEnabled(false);
    return r;
  }

  /* what material (or two, for glass: back faces then front faces) a Shape gets */
  materialsFor(shape, g, app) {
    const mat = app && app.f.material;
    const cs = app && app.f.shaders.find((s) => s.type === 'ComposedShader');
    if (g.type === 'Text') return [{ kind: 'text', mat, deps: [g, mat].filter(Boolean) }];
    if (g.type === 'IndexedLineSet') {
      const lp = app && app.f.lineProperties;
      return [{ kind: 'ribbon', mat, lp, deps: [mat, lp, g].filter(Boolean) }];
    }
    if (cs) {
      const key = this.shaderKey(cs);
      const port = WGSL_BY_HASH[key];
      if (port) return [{ kind: 'glass', port, cs, back: true, deps: [cs] }, { kind: 'glass', port, cs, back: false, deps: [cs] }];
      this.note('ComposedShader ' + (cs.def || '') + ' has no WGSL port (hash ' + key + '): drawn with its Material');
    }
    if (mat && mat.type === 'PhysicalMaterial') return [{ kind: 'pbr', mat, tex: mat.f.baseTexture, deps: [mat, mat.f.baseTexture].filter(Boolean) }];
    if (mat && mat.type === 'Material') return [{ kind: 'phong', mat, deps: [mat] }];
    const tex = app && app.f.texture;
    return [{ kind: 'unlit', tex, deps: [tex].filter(Boolean) }];
  }
  shaderKey(cs) {
    if (cs._key) return cs._key;
    const src = { VERTEX: '', FRAGMENT: '' };
    for (const part of cs.f.parts) if (part.type === 'ShaderPart') src[String(part.f.type || 'VERTEX').toUpperCase()] = shaderSource(part);
    return (cs._key = fnv1a(normSrc(src.VERTEX)) + '-' + fnv1a(normSrc(src.FRAGMENT)));
  }

  /* ------------------------------------------------------------- geometry */
  geometryData(g) {
    const f = g.f, ver = [g, f.coord, f.normal, f.color, f.texCoord].map((x) => (x ? x.version || 0 : -1)).join('.');
    const hit = this.geoCache.get(g.id);
    if (hit && hit.ver === ver) return hit;
    const out = { ver, pos: null, nrm: null, col: null, uv: null, idx: null };
    const P = f.coord && f.coord.f.point;
    if (g.type === 'IndexedTriangleSet') {
      out.pos = P; out.idx = Uint32Array.from(f.index);
      out.nrm = f.normal && f.normal.f.vector.length === P.length ? f.normal.f.vector : null;
      out.col = f.color ? f.color.f.color : null; out.uv = f.texCoord ? f.texCoord.f.point : null;
      if (f.ccw === false) for (let i = 0; i < out.idx.length; i += 3) { const t = out.idx[i + 1]; out.idx[i + 1] = out.idx[i + 2]; out.idx[i + 2] = t; }
    } else if (g.type === 'IndexedFaceSet') {
      // expand per corner (texture coordinates and flat normals differ across a face); fan-triangulate
      const ci = f.coordIndex, pos = [], uv = [], nrm = [], col = [], idx = [];
      const TC = f.texCoord && f.texCoord.f.point, TI = f.texCoordIndex && f.texCoordIndex.length ? f.texCoordIndex : ci;
      const C = f.color && f.color.f.color, CI = f.colorIndex && f.colorIndex.length ? f.colorIndex : ci;
      let face = [];
      const flush = () => {
        if (face.length >= 3) {
          const a = face[0][0], b = face[1][0], c = face[2][0];
          const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], pc = [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]];
          const nn = R.v3.norm(R.v3.cross(R.v3.sub(pb, pa), R.v3.sub(pc, pa)));
          const base = pos.length / 3;
          for (const k of face.map((_, i) => i)) {
            const vi = face[k][0]; pos.push(P[vi * 3], P[vi * 3 + 1], P[vi * 3 + 2]); nrm.push(...(f.ccw === false ? nn.map((x) => -x) : nn));
            const ti = face[k][1]; if (TC) uv.push(TC[ti * 2], TC[ti * 2 + 1]);
            const cci = face[k][2]; if (C) col.push(C[cci * 3], C[cci * 3 + 1], C[cci * 3 + 2]);
          }
          for (let i = 1; i + 1 < face.length; i++) { if (f.ccw === false) idx.push(base, base + i + 1, base + i); else idx.push(base, base + i, base + i + 1); }
        }
        face = [];
      };
      for (let i = 0; i < ci.length; i++) { if (ci[i] < 0) flush(); else face.push([ci[i], TI[i], CI[i]]); }
      flush();
      out.pos = Float32Array.from(pos); out.nrm = Float32Array.from(nrm); out.idx = Uint32Array.from(idx);
      out.uv = TC ? Float32Array.from(uv) : null; out.col = C ? Float32Array.from(col) : null;
    }
    this.geoCache.set(g.id, out);
    return out;
  }
  /* geometry nodes of the same raw node share one Babylon.Geometry */
  babylonGeometry(g, wantColor) {
    const d = this.geometryData(g);
    const key = g.id + (wantColor ? 'c' : 'n');   // 'n', not the bare id: the bare id is where geometryData keeps its data, and a rebuild read the Babylon geometry back as data (0 vertices)
    const c = this.geoCache.get(key);
    if (c && c.ver === d.ver) return c.geo;
    if (c) c.geo.dispose();
    const vd = new BABYLON.VertexData();
    vd.positions = d.pos; vd.indices = d.idx;
    vd.normals = d.nrm || (() => { const n = new Float32Array(d.pos.length); BABYLON.VertexData.ComputeNormals(d.pos, d.idx, n); return n; })();
    if (d.uv) vd.uvs = d.uv;
    if (d.col || wantColor) {
      const nv = d.pos.length / 3, rgba = new Float32Array(nv * 4);
      for (let i = 0; i < nv; i++) { rgba[i * 4] = d.col ? d.col[i * 3] : 1; rgba[i * 4 + 1] = d.col ? d.col[i * 3 + 1] : 1; rgba[i * 4 + 2] = d.col ? d.col[i * 3 + 2] : 1; rgba[i * 4 + 3] = 1; }
      vd.colors = rgba;
    }
    const geo = new BABYLON.Geometry('geo-' + key, this.scene, undefined, true);
    vd.applyToGeometry(geo, false);
    this.geoCache.set(key, { ver: d.ver, geo });
    return geo;
  }

  makeMesh(shape, g, spec, passIndex) {
    const s = this.scene;
    const name = (shape.def || 'shape') + '-' + spec.kind + passIndex;
    let mesh;
    if (g.type === 'Box') { const z = g.f.size; mesh = BABYLON.MeshBuilder.CreateBox(name, { width: z[0], height: z[1], depth: z[2] }, s); }
    else if (g.type === 'Cylinder') { mesh = BABYLON.MeshBuilder.CreateCylinder(name, { diameter: g.f.radius * 2, height: g.f.height, tessellation: 48 }, s); }
    else if (g.type === 'Sphere') { mesh = BABYLON.MeshBuilder.CreateSphere(name, { diameter: g.f.radius * 2, segments: 32 }, s); }
    else if (g.type === 'Text') { return this.makeText(shape, g, spec, name); }
    else if (g.type === 'IndexedLineSet') { return this.makeRibbon(shape, g, spec, name); }
    else if (g.type === 'IndexedTriangleSet' || g.type === 'IndexedFaceSet') {
      mesh = new BABYLON.Mesh(name, s);
      this.babylonGeometry(g, spec.kind === 'glass').applyToMesh(mesh);
    } else { this.note('skipped geometry <' + g.type + '>'); return null; }
    mesh.material = this.makeMaterial(shape, g, spec, mesh);
    const m = mesh.material;
    // Babylon's alphaIndex defaults to the largest number, which would draw every sprite after the glass; X_ITE sorts blended shapes by distance, so sprites join the glass passes at 0
    if (spec.kind === 'glass') { mesh.alphaIndex = (spec.back ? 0 : 1) + (spec.port === 'aura' ? 2 : 0); mesh.renderingGroupId = 0; } else mesh.alphaIndex = 0;
    return mesh;
  }

  /* ------------------------------------------------------------- materials */
  tex(texNode) {
    if (!texNode || !texNode.f.url || !texNode.f.url.length) return null;
    const u = texNode.f.url[0];
    const hit = this.texCache.get(texNode.id); if (hit) return hit;
    const url = this.resolve(u, this.baseUrl);
    const t = new BABYLON.Texture(url, this.scene, false, true, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
    t.hasAlpha = true;
    if (texNode.f.repeatS === false) t.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
    if (texNode.f.repeatT === false) t.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
    this.texCache.set(texNode.id, t);
    return t;
  }
  makeMaterial(shape, g, spec, mesh) {
    const s = this.scene;
    if (spec.kind === 'glass') return this.glassMaterial(spec);
    if (spec.kind === 'pbr') {
      const m = new BABYLON.PBRMaterial('pbr-' + spec.mat.def, s);
      m.backFaceCulling = g.f.solid === true; m.twoSidedLighting = this.opts.twoSided !== false;
      if (this.opts.ccw !== false) m.sideOrientation = BABYLON.Material.CounterClockWiseSideOrientation; // X3D wraps counter-clockwise faces front; this scene is right-handed
      m.albedoTexture = this.tex(spec.tex);
      m.useAlphaFromAlbedoTexture = false;
      m.reflectionTexture = this.env || null;
      m.environmentIntensity = 1;
      this.refreshPBR(m, spec.mat);
      return m;
    }
    if (spec.kind === 'phong') {
      const m = new BABYLON.StandardMaterial('std-' + (spec.mat.def || shape.id), s);
      m.specularColor.set(0, 0, 0);
      // solid = TRUE culls the back faces, solid = FALSE draws them lit as a front face (two sided lighting: the normal is flipped on the back side, 19775-1 11.4.2 / X_ITE does the same).
      // Data geometry is wound counter-clockwise (X3D); Babylon's own Box, Sphere and Cylinder are wound the other way in this right-handed scene, so the side orientation (which side is "front") follows the source.
      let gd = null; try { gd = this.geometryData(g); } catch (e) { /* a primitive has no vertex data */ }
      m.backFaceCulling = g.f.solid === true; m.twoSidedLighting = this.opts.twoSided !== false;
      m.sideOrientation = gd && gd.pos ? BABYLON.Material.CounterClockWiseSideOrientation : BABYLON.Material.ClockWiseSideOrientation;
      this.refreshPhong(m, spec.mat);
      return m;
    }
    const t = this.tex(spec.tex);
    if (!t) { const m0 = new BABYLON.StandardMaterial('plain-' + shape.id, s); m0.disableLighting = true; m0.emissiveColor.set(1, 1, 1); m0.backFaceCulling = false; return m0; }
    BABYLON.ShaderStore.ShadersStoreWGSL['unlitVertexShader'] = VERT_UNLIT; BABYLON.ShaderStore.ShadersStoreWGSL['unlitFragmentShader'] = FRAG_UNLIT;
    const m = new BABYLON.ShaderMaterial('unlit-' + shape.id, s, { vertex: 'unlit', fragment: 'unlit' },
      { attributes: ['position', 'uv'], uniforms: ['worldViewProjection', 'opacity'], samplers: ['tex0'], shaderLanguage: BABYLON.ShaderLanguage.WGSL, needAlphaBlending: true });
    m.setTexture('tex0', t); m.setFloat('opacity', 1);
    m.alphaMode = BABYLON.Engine.ALPHA_COMBINE; m.backFaceCulling = false; m.disableDepthWrite = true;
    return m;
  }
  refreshPBR(m, mat) {
    const f = mat.f;
    m.albedoColor = new BABYLON.Color3(f.baseColor[0], f.baseColor[1], f.baseColor[2]); // PhysicalMaterial colours are linear (glTF model)
    m.metallic = f.metallic; m.roughness = f.roughness;
    m.emissiveColor = new BABYLON.Color3(f.emissiveColor[0], f.emissiveColor[1], f.emissiveColor[2]);
    m.alpha = 1 - f.transparency;
    if (m.alpha < 0.999) { m.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND; m.disableDepthWrite = true; }
    else { m.transparencyMode = BABYLON.Material.MATERIAL_OPAQUE; m.disableDepthWrite = false; }
  }
  refreshPhong(m, mat) {
    const f = mat.f;
    m.diffuseColor.set(f.diffuseColor[0], f.diffuseColor[1], f.diffuseColor[2]);
    m.emissiveColor.set(f.emissiveColor[0], f.emissiveColor[1], f.emissiveColor[2]);
    m.alpha = 1 - f.transparency;
    if (m.alpha < 0.999) { m.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND; m.disableDepthWrite = true; }
  }
  glassMaterial(spec) {
    const P = WGSL_PORTS[spec.port], tag = 'port-' + spec.port;
    const sv = tag + 'VertexShader', sf = tag + 'FragmentShader';
    BABYLON.ShaderStore.ShadersStoreWGSL[sv] = P.vs; BABYLON.ShaderStore.ShadersStoreWGSL[sf] = P.fs;
    const m = new BABYLON.ShaderMaterial('glass-' + spec.cs.def + (spec.back ? '-back' : '-front'), this.scene, { vertex: tag, fragment: tag },
      { attributes: P.attrs, uniforms: ['worldView', 'projection', ...P.uniforms], shaderLanguage: BABYLON.ShaderLanguage.WGSL, needAlphaBlending: true });
    m.alphaMode = BABYLON.Engine.ALPHA_COMBINE;
    m.backFaceCulling = true; m.cullBackFaces = !spec.back;     // pass one draws the back faces (front faces culled), pass two the front faces
    m.disableDepthWrite = true; m.needDepthPrePass = false;
    m.setFloat('passMode', spec.back ? 0 : 1);
    this.refreshShader(m, spec.cs);
    spec.mat = m;
    return m;
  }
  refreshShader(m, cs) {
    for (const [name, def] of Object.entries(cs.fdefs)) {
      if (['language', 'parts', 'activate', 'isSelected', 'isValid'].includes(name)) continue;
      const v = cs.f[name], t = def[0];
      try {
        if (t === 'SFFloat' || t === 'SFTime' || t === 'SFDouble') m.setFloat(name, +v);
        else if (t === 'SFInt32') m.setFloat(name, +v);
        else if (t === 'SFBool') m.setFloat(name, v ? 1 : 0);
        else if (t === 'SFColor' || t === 'SFVec3f') m.setVector3(name, new BABYLON.Vector3(v[0], v[1], v[2]));
      } catch (e) { /* uniform not in this port */ }
    }
  }

  /* ------------------------------------------------------------- wide lines */
  makeRibbon(shape, g, spec, name) {
    const f = g.f, P = f.coord && f.coord.f.point, C = f.color && f.color.f.color, ci = f.coordIndex;
    if (!P) return null;
    // one quad per segment: 4 corners (end 0 / end 1 x side -1 / +1), attribute "other" = the far end
    const pos = [], oth = [], col = [], uv = [], idx = [];
    let line = [];
    const flush = () => {
      for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i], b = line[i + 1], base = pos.length / 3;
        const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]];
        const ca = C ? [C[a * 3], C[a * 3 + 1], C[a * 3 + 2]] : [1, 1, 1], cb = C ? [C[b * 3], C[b * 3 + 1], C[b * 3 + 2]] : [1, 1, 1];
        for (const [p, o, c, side] of [[pa, pb, ca, -1], [pa, pb, ca, 1], [pb, pa, cb, -1], [pb, pa, cb, 1]]) { pos.push(...p); oth.push(...o); col.push(...c, 1); uv.push(0, side); }
        idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      }
      line = [];
    };
    for (let i = 0; i < ci.length; i++) { if (ci[i] < 0) flush(); else line.push(ci[i]); }
    flush();
    const mesh = new BABYLON.Mesh(name, this.scene);
    const vd = new BABYLON.VertexData(); vd.positions = pos; vd.indices = idx; vd.colors = col; vd.uvs = uv;
    vd.applyToMesh(mesh, false);
    mesh.setVerticesData('other', oth, false, 3);
    const tag = 'ribbon';
    BABYLON.ShaderStore.ShadersStoreWGSL[tag + 'VertexShader'] = VERT_RIBBON; BABYLON.ShaderStore.ShadersStoreWGSL[tag + 'FragmentShader'] = FRAG_RIBBON;
    const m = new BABYLON.ShaderMaterial('ribbon-' + shape.id, this.scene, { vertex: tag, fragment: tag },
      { attributes: ['position', 'other', 'color', 'uv'], uniforms: ['worldViewProjection', 'viewport', 'widthPx', 'tint', 'alpha'], shaderLanguage: BABYLON.ShaderLanguage.WGSL, needAlphaBlending: true });
    m.alphaMode = BABYLON.Engine.ALPHA_COMBINE; m.backFaceCulling = false; m.disableDepthWrite = true;
    mesh.material = m; spec.mat2 = m; mesh.metadata = { ribbon: true };
    mesh.alphaIndex = 5;
    m._hasColor = !!C;
    this.refreshRibbon(m, spec);
    (this.ribbons ||= []).push(m);
    return mesh;
  }
  refreshRibbon(m, spec) {
    const tp = spec.mat ? spec.mat.f.transparency : 0, lw = spec.lp && spec.lp.f.applied ? (spec.lp.f.linewidthScaleFactor || 1) : 1;
    m.setFloat('alpha', 1 - tp); m.setFloat('widthPx', lw); m._lw = lw;
    this.setRibbonTint(m, spec.mat);
  }
  // a line set with no Color node is drawn in the Material's emissiveColor (19775-1 lighting of lines); with a Color node the per-vertex colours are used as they are
  setRibbonTint(m, mat) { const e = !m._hasColor && mat ? mat.f.emissiveColor : [1, 1, 1]; m.setVector3('tint', new BABYLON.Vector3(e[0], e[1], e[2])); }

  /* ------------------------------------------------------------------ text */
  makeText(shape, g, spec, name) {
    const f = g.f, lines = f.string.length ? f.string : [''];
    const fs0 = f.fontStyle ? f.fontStyle.f : { size: 1, justify: ['BEGIN'], family: ['SERIF'], spacing: 1, style: 'PLAIN' };
    /* a ScreenFontStyle has pointSize, not size: without this every vertex was NaN, the world's bounds went NaN and a host's fit gave the camera a NaN pose
       (x3d.babylonjs found it in its Node Zoo sweep: every later scene then threw "non-finite AudioParam"); the text is drawn at pointSize / 12 units, not in screen pixels (gap) */
    const fs = Object.assign({ justify: ['BEGIN'], family: ['SERIF'], spacing: 1, style: 'PLAIN' }, fs0, { size: Number(fs0.size) > 0 ? Number(fs0.size) : Number(fs0.pointSize) > 0 ? Number(fs0.pointSize) / 12 : 1 });
    const em = 56, fam = /SANS/i.test(String(fs.family[0])) ? 'Inter, Helvetica, Arial, sans-serif' : /TYPEWRITER/i.test(String(fs.family[0])) ? 'monospace' : 'Georgia, serif';
    const style = /BOLD/.test(fs.style) ? 'bold ' : '';
    const cv = document.createElement('canvas'), cx = cv.getContext('2d');
    cx.font = style + em + 'px ' + fam;
    const widths = lines.map((l) => cx.measureText(l).width), W = Math.max(8, Math.ceil(Math.max(...widths)) + 16), lh = Math.ceil(em * 1.25 * fs.spacing), H = lh * lines.length + 8;
    cv.width = W; cv.height = H;
    const c2 = cv.getContext('2d'); c2.font = style + em + 'px ' + fam; c2.fillStyle = '#fff'; c2.strokeStyle = '#fff'; c2.lineWidth = em * 0.035; c2.lineJoin = 'round'; c2.textBaseline = 'middle'; // a light stroke keeps small labels from fading when the texture is minified
    lines.forEach((l, i) => { const x = (W - widths[i]) / 2, y = 4 + lh * i + lh / 2; c2.strokeText(l, x, y); c2.fillText(l, x, y); });
    const dt = new BABYLON.DynamicTexture('txt-' + name, cv, this.scene, true); dt.hasAlpha = true; dt.anisotropicFilteringLevel = 8; dt.update(true);
    const sc = fs.size / em, w = W * sc, h = H * sc;
    const jm = String(fs.justify[0] || 'BEGIN').toUpperCase(), jm2 = String((fs.justify[1] || 'FIRST')).toUpperCase();
    const x0 = jm === 'MIDDLE' ? -w / 2 : jm === 'END' ? -w : 0, y0 = jm2 === 'MIDDLE' ? -h / 2 : jm2 === 'END' ? 0 : -h;
    const mesh = new BABYLON.Mesh(name, this.scene);
    const vd = new BABYLON.VertexData();
    vd.positions = [x0, y0, 0, x0 + w, y0, 0, x0 + w, y0 + h, 0, x0, y0 + h, 0]; vd.indices = [0, 1, 2, 0, 2, 3]; vd.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
    vd.uvs = [0, 0, 1, 0, 1, 1, 0, 1];
    vd.applyToMesh(mesh, false);
    const m = new BABYLON.StandardMaterial('text-' + name, this.scene);
    m.disableLighting = true; m.backFaceCulling = false; m.diffuseTexture = dt; m.useAlphaFromDiffuseTexture = true; m.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
    m.diffuseColor.set(0, 0, 0); m.specularColor.set(0, 0, 0); m.disableDepthWrite = true; // unlit: the X3D emissiveColor is the colour, the glyph texture only shapes it
    const mat = spec.mat; if (mat) { const e = mat.f.emissiveColor; m.emissiveColor.set(e[0], e[1], e[2]); }
    mesh.material = m; mesh.alphaIndex = 6; mesh.metadata = { text: true };
    return mesh;
  }

  /* ------------------------------------------------------------ lights and look */
  buildLights() {
    this.lights.forEach((l) => l.dispose()); this.lights = [];
    for (const n of this.lightNodes || []) {
      if (n.type === 'DirectionalLight') {
        const l = new BABYLON.DirectionalLight(n.def || 'dir', new BABYLON.Vector3(0, -1, 0), this.scene);
        l.node = n; this.lights.push(l); this.refreshLight(l);
      } else if (n.type === 'EnvironmentLight') this.buildEnvironment(n);
    }
  }
  refreshLight(l) {
    const n = l.node, c = n.f.color;
    l.diffuse = new BABYLON.Color3(c[0], c[1], c[2]); l.specular = l.diffuse.clone();
    const d = n.f.direction, fl = this.opts.lightFlip || 'none';
    l.direction = fl === 'neg' ? new BABYLON.Vector3(-d[0], -d[1], -d[2]) : fl === 'z' ? new BABYLON.Vector3(d[0], d[1], -d[2]) : fl === 'x' ? new BABYLON.Vector3(-d[0], d[1], d[2]) : new BABYLON.Vector3(d[0], d[1], d[2]);
    l.intensity = n.f.intensity * (this.opts.lightScale ?? 1); l.setEnabled(n.f.on !== false);
  }
  buildEnvironment(n) {
    const t = n.f.specularTexture; if (!t) return;
    const faces = (this.opts.envOrder || 'right,top,front,left,bottom,back').split(',').map((s) => s + 'Texture'); // +x +y +z -x -y -z as Babylon orders them
    const urls = faces.map((k) => (t.f[k] ? this.resolve(t.f[k].f.url[0], this.baseUrl) : null));
    if (urls.some((u) => !u)) { this.note('EnvironmentLight needs all six faces'); return; }
    const cube = new BABYLON.CubeTexture('', this.scene, null, false, urls, null, (e) => this.note('cube map: ' + e), BABYLON.Constants.TEXTUREFORMAT_RGBA, false, '.png');
    cube.gammaSpace = true;
    const noDiffuse = () => { if (this.opts.envDiffuse === false) { try { cube.sphericalPolynomial = null; cube.irradianceTexture = null; } catch (e) { /* not set */ } } };
    cube.onLoadObservable.addOnce(() => { noDiffuse(); try { const hf = new BABYLON.HDRFiltering(this.engine); hf.prefilter(cube).then(noDiffuse).catch((e) => this.note('prefilter: ' + e)); } catch (e) { this.note('prefilter: ' + e); } });
    this.env = cube; this.envNode = n;
    this.scene.environmentTexture = cube; this.scene.environmentIntensity = n.f.intensity * (this.opts.envScale ?? 1);
  }
  applyBackground() {
    const bg = this.world.nodes.find((x) => x.type === 'Background'); if (!bg) return;
    const c = bg.f.skyColor[0] || [0, 0, 0];
    const last = bg.f.skyColor[bg.f.skyColor.length - 1] || c;
    // the sky is a three-stop vertical gradient the page keeps dark; its horizon colour fills the frame, which is the visible part at EXAMINE framing
    const g = bg.f.groundColor && bg.f.groundColor.length ? bg.f.groundColor[bg.f.groundColor.length - 1] : last;
    this.scene.clearColor = new BABYLON.Color4((last[0] + g[0]) / 2 * 0.6 + c[0] * 0.4, (last[1] + g[1]) / 2 * 0.6 + c[1] * 0.4, (last[2] + g[2]) / 2 * 0.6 + c[2] * 0.4, 1);
  }
  applyClip() {
    const n = (this.clipNodes || [])[0];
    this.clipActive = !!(n && n.f.enabled);
  }

  /* --------------------------------------------------------------- changes */
  changed(node, field) {
    const t = node.type;
    if (t === 'Switch' && field === 'whichChoice') this.applySwitch(node);
    else if (t === 'Transform') { const r = this.rec.get(node.id); if (r && r.tn) this.applyTransform(node, r.tn); }
    else if ((t === 'Group' || t === 'Switch' || t === 'Billboard' || t === 'Transform') && field === 'children') this.rebuildGroup(node);
    else if (t === 'Billboard' && field === 'axisOfRotation') { /* rare */ }
    else if (t === 'ComposedShader') { for (const m of this.meshesOf.get(node.id) || []) if (m.material && m.material.setFloat) this.refreshShader(m.material, node); }
    else if (t === 'PhysicalMaterial') { for (const m of this.meshesOf.get(node.id) || []) if (m.material instanceof BABYLON.PBRMaterial) this.refreshPBR(m.material, node); }
    else if (t === 'Material') { for (const m of this.meshesOf.get(node.id) || []) { if (m.material instanceof BABYLON.StandardMaterial) { if (m.metadata && m.metadata.text) { const e = node.f.emissiveColor; m.material.emissiveColor.set(e[0], e[1], e[2]); } else this.refreshPhong(m.material, node); } else if (m.metadata && m.metadata.ribbon) this.refreshRibbonFromMat(m, node); } }
    else if (t === 'LineProperties') { for (const m of this.meshesOf.get(node.id) || []) this.refreshRibbonFromLp(m, node); }
    else if (t === 'Color' || t === 'Coordinate' || t === 'Normal' || t === 'TextureCoordinate') this.geometryChanged(node);
    else if (t === 'DirectionalLight') { const l = this.lights.find((x) => x.node === node); if (l) this.refreshLight(l); }
    else if (t === 'EnvironmentLight') { if (field === 'intensity') this.scene.environmentIntensity = node.f.intensity * (this.opts.envScale ?? 1); }
    else if (t === 'Background') this.applyBackground();
    else if (t === 'ClipPlane') this.applyClip();
    else if (t === 'Viewpoint') this.viewpointChanged(node, field);
  }
  refreshRibbonFromMat(mesh, matNode) { mesh.material.setFloat('alpha', 1 - matNode.f.transparency); this.setRibbonTint(mesh.material, matNode); }
  refreshRibbonFromLp(mesh, lp) { const lw = lp.f.applied ? (lp.f.linewidthScaleFactor || 1) : 1; mesh.material.setFloat('widthPx', lw); mesh.material._lw = lw; }
  geometryChanged(n) {
    // Color or Coordinate inside a geometry: refresh every geometry that holds it
    for (const x of this.world.nodes) {
      if ((x.type === 'IndexedTriangleSet' || x.type === 'IndexedFaceSet' || x.type === 'IndexedLineSet') && (x.f.color === n || x.f.coord === n || x.f.normal === n || x.f.texCoord === n)) {
        this.geoCache.delete(x.id);
        for (const key of [x.id, x.id + 'c', x.id + 'n']) { const c = this.geoCache.get(key); if (c) { c.geo.dispose(); this.geoCache.delete(key); } }
        for (const r of this.rec.values()) if (r.node && r.node.type === 'Shape' && r.node.f.geometry === x) { if (r.tn) { this.rebuildShapeIn(r); } }
      }
    }
  }
  rebuildShapeIn(r) {
    const shape = r.node, parent = r.tn.parent, enabled = r.tn.isEnabled(false);
    r.meshes.forEach((m) => m.dispose(false, true)); r.tn.dispose();
    const nr = this.buildShape(shape, parent, r.chain.slice(1));
    // keep the parent's record pointing at the new shape record
    for (const pr of this.rec.values()) if (pr.kids) { const i = pr.kids.indexOf(r); if (i >= 0) pr.kids[i] = nr; }
    if (nr.tn) nr.tn.setEnabled(enabled);
  }
  rebuildGroup(node) {
    const r = this.rec.get(node.id); if (!r) return;
    for (const k of r.kids) this.disposeRec(k);
    r.kids = [];
    for (const c of node.f.children) r.kids.push(this.build(c, r.tn, r.chain));
    if (node.type === 'Switch') this.applySwitch(node);
  }
  disposeRec(k) {
    if (!k) return;
    if (k.kids) k.kids.forEach((x) => this.disposeRec(x));
    if (k.meshes) k.meshes.forEach((m) => m.dispose(false, true));
    if (k.tn && k.node && k.node.type !== 'Viewpoint') k.tn.dispose();
    if (k.node) this.rec.delete(k.node.id);
  }
  /* page-created nodes (cameras, sensors) enter through MFNode.push: sensors and viewpoints are scene state, groups are drawn */
  adopt(node, parentNode) {
    const pr = parentNode ? this.rec.get(parentNode.id) : null;
    const parentTN = pr ? pr.tn : this.root, chain = pr ? pr.chain : [];
    const cr = this.build(node, parentTN, chain);
    if (pr && pr.kids && cr) pr.kids.push(cr);
    return cr;
  }
}

/* camera (X3D Viewpoint, EXAMINE navigation), pointer sensors, frame loop: the second half of Body */
Object.assign(Body.prototype, {
  /* ----------------------------------------------------------- camera pose */
  vpPose(vp) {
    const f = vp.f, par = (this.vpParent && this.vpParent.get(vp)) || null;
    let pos = f.position.slice(), q = R.quat.fromAxisAngle(f.orientation, f.orientation[3]), center = f.centerOfRotation.slice();
    if (par && par.computeWorldMatrix) {
      const M = par.computeWorldMatrix(true);
      const P = BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(...pos), M), C = BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(...center), M);
      const sc = new BABYLON.Vector3(), rq = new BABYLON.Quaternion(), tr = new BABYLON.Vector3(); M.decompose(sc, rq, tr);
      pos = [P.x, P.y, P.z]; center = [C.x, C.y, C.z]; q = R.quat.mul([rq.x, rq.y, rq.z, rq.w], q);
    }
    return { pos, q: R.quat.norm(q), center, fov: f.fieldOfView };
  },
  applyCamera() {
    const c = this.cam, p = this.pose;
    const fwd = R.quat.rotate(p.q, [0, 0, -1]), up = R.quat.rotate(p.q, [0, 1, 0]);
    c.position.set(p.pos[0], p.pos[1], p.pos[2]);
    c.upVector = new BABYLON.Vector3(up[0], up[1], up[2]);
    c.setTarget(new BABYLON.Vector3(p.pos[0] + fwd[0], p.pos[1] + fwd[1], p.pos[2] + fwd[2]));
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1, aspect = w / h;
    // X3D fieldOfView is the angle across the SMALLER side of the view
    c.fov = aspect >= 1 ? p.fov : 2 * Math.atan(Math.tan(p.fov / 2) / aspect);
    c.fovMode = BABYLON.Camera.FOVMODE_VERTICAL_FIXED;
    const d = Math.hypot(p.pos[0] - p.center[0], p.pos[1] - p.center[1], p.pos[2] - p.center[2]);
    c.minZ = Math.max(0.3, Math.min(2, d * 0.004)); c.maxZ = Math.max(2000, d * 12);
  },
  bindViewpoint(vp, on) {
    if (!on) { vp.f.isBound = false; return; }
    const prev = this.bound; if (prev && prev !== vp) { prev.f.isBound = false; R.events.emit(prev, 'isBound', false); }
    this.bound = vp; vp.f.isBound = true; R.events.emit(vp, 'isBound', true);
    vp.f.bindTime = (performance.timeOrigin + performance.now()) / 1000;
    const nav = this.world && this.world.nodes.find((n) => n.type === 'NavigationInfo');
    const tt = nav ? String(nav.f.transitionType[0] || 'LINEAR').toUpperCase() : 'LINEAR', dur = nav ? Math.max(nav.f.transitionTime || 1, 0.05) : 1;
    const to = this.vpPose(vp);
    if (!prev || tt === 'TELEPORT' || !this.started) { this.pose = to; this.tr = null; this.started = true; this.applyCamera(); return; }
    this.tr = { from: { pos: this.pose.pos.slice(), q: this.pose.q.slice(), center: this.pose.center.slice(), fov: this.pose.fov }, to, t0: performance.now(), dur: dur * 1000 };
  },
  viewpointChanged(vp, field) {
    if (vp !== this.bound) return;
    const to = this.vpPose(vp);
    if (field === 'fieldOfView') { if (this.tr) this.tr.to.fov = to.fov; else { this.pose.fov = to.fov; this.applyCamera(); } }
    else if (['position', 'orientation', 'centerOfRotation'].includes(field)) { this.pose = to; this.tr = null; this.applyCamera(); }
  },
  stepTransition() {
    const t = this.tr; if (!t) return;
    let s = (performance.now() - t.t0) / t.dur;
    if (s >= 1) { this.pose = { pos: t.to.pos.slice(), q: t.to.q.slice(), center: t.to.center.slice(), fov: t.to.fov }; this.tr = null; this.applyCamera(); return; }
    const e = s * s * (3 - 2 * s), L = (a, b) => a + (b - a) * e;
    this.pose = {
      pos: [0, 1, 2].map((i) => L(t.from.pos[i], t.to.pos[i])), center: [0, 1, 2].map((i) => L(t.from.center[i], t.to.center[i])),
      q: R.quat.slerp(t.from.q, t.to.q, e), fov: L(t.from.fov, t.to.fov),
    };
    this.applyCamera();
  },
  userMoved() { if (this.tr) { this.pose.fov = this.tr.to.fov; this.tr = null; } },
  userPosition() { const p = this.pose.pos; return { x: p[0], y: p[1], z: p[2] }; },

  /* --------------------------------------------------------------- input */
  setupInput() {
    const cv = this.canvas, st = this.ptr = { down: false, x: 0, y: 0, sx: 0, sy: 0, t0: 0, moved: 0, button: 0, pts: new Map(), pinch: 0, shift: false, over: null };
    cv.style.touchAction = 'none';
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId); st.pts.set(e.pointerId, [e.clientX, e.clientY]);
      st.down = true; st.x = st.sx = e.clientX; st.y = st.sy = e.clientY; st.t0 = performance.now(); st.moved = 0; st.button = e.button; st.shift = e.shiftKey;
      if (st.pts.size === 2) { const [a, b] = [...st.pts.values()]; st.pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
      this.userMoved();
    });
    cv.addEventListener('pointermove', (e) => {
      st.cx = e.clientX; st.cy = e.clientY;
      if (st.pts.has(e.pointerId)) st.pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (st.down && st.pts.size === 2) {
        const [a, b] = [...st.pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (st.pinch > 0) this.zoom(st.pinch / d); st.pinch = d; st.moved += 10; return;
      }
      if (st.down) {
        const dx = e.clientX - st.x, dy = e.clientY - st.y; st.x = e.clientX; st.y = e.clientY; st.moved += Math.abs(dx) + Math.abs(dy);
        if (st.button === 2 || st.shift || st.button === 1) this.pan(dx, dy); else this.orbit(dx, dy);
        this.userMoved();
      }
      this.queuePick(e.clientX, e.clientY);
    });
    const up = (e) => {
      st.pts.delete(e.pointerId);
      if (!st.down) return;
      if (st.pts.size === 0) {
        st.down = false;
        if (st.moved < 6 && performance.now() - st.t0 < 600 && e.type === 'pointerup') this.click(e.clientX, e.clientY);
      }
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { this.setOver([], null); });
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.userMoved(); this.zoom(Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 240) * 0.0012)); }, { passive: false });
  },
  orbit(dx, dy) {
    const p = this.pose, k = 0.0065;
    const up = R.quat.rotate(p.q, [0, 1, 0]), right = R.quat.rotate(p.q, [1, 0, 0]);
    const dq = R.quat.norm(R.quat.mul(R.quat.fromAxisAngle(right, -dy * k), R.quat.fromAxisAngle(up, -dx * k)));
    const rel = R.v3.sub(p.pos, p.center), r2 = R.quat.rotate(dq, rel);
    p.pos = R.v3.add(p.center, r2); p.q = R.quat.norm(R.quat.mul(dq, p.q));
    this.applyCamera();
  },
  pan(dx, dy) {
    const p = this.pose, d = Math.max(R.v3.len(R.v3.sub(p.pos, p.center)), 1), s = d * 0.0016 * Math.tan(p.fov / 2) * 2 / 0.9;
    const up = R.quat.rotate(p.q, [0, 1, 0]), right = R.quat.rotate(p.q, [1, 0, 0]);
    const t = R.v3.add(R.v3.scale(right, -dx * s), R.v3.scale(up, dy * s));
    p.pos = R.v3.add(p.pos, t); p.center = R.v3.add(p.center, t); this.applyCamera();
  },
  zoom(f) {
    const p = this.pose, rel = R.v3.sub(p.pos, p.center), d = R.v3.len(rel);
    if (d < 1e-3) { p.fov = R.clamp(p.fov * f, 0.1, 2.4); this.applyCamera(); return; }
    const nd = R.clamp(d * f, 3, 2500); p.pos = R.v3.add(p.center, R.v3.scale(rel, nd / d)); this.applyCamera();
  },

  /* --------------------------------------------------------- pointer sensors */
  queuePick(x, y) {
    this.pickAt = [x, y];
    if (this.pickQueued) return; this.pickQueued = true;
    requestAnimationFrame(() => { this.pickQueued = false; if (this.pickAt) this.doPick(...this.pickAt); });
  },
  pickMesh(x, y) {
    const r = this.canvas.getBoundingClientRect(), sx = this.engine.getRenderWidth() / r.width, sy = this.engine.getRenderHeight() / r.height;
    return this.scene.pick((x - r.left) * sx, (y - r.top) * sy, (m) => m.isPickable && m.isEnabled() && m.isVisible && m.metadata && m.metadata.pick);
  },
  sensorsFor(mesh) {
    const chain = (mesh.metadata && mesh.metadata.chain) || [];
    for (const g of chain) {
      const ts = (g.f.children || []).filter((c) => c.type === 'TouchSensor' && c.f.enabled);
      if (ts.length) return ts.map((t) => ({ node: t, group: g }));
    }
    return [];
  },
  doPick(x, y) {
    if (this.ptr.down) return;
    const hit = this.pickMesh(x, y);
    if (!hit || !hit.hit) { this.setOver([], null); return; }
    const sens = this.sensorsFor(hit.pickedMesh);
    this.lastHit = hit;
    this.setOver(sens, hit);
  },
  localPoint(group, world) {
    const r = this.rec.get(group.id), M = r && r.tn ? r.tn.computeWorldMatrix(true) : BABYLON.Matrix.Identity();
    const inv = M.clone().invert();
    const p = BABYLON.Vector3.TransformCoordinates(world, inv);
    return [p.x, p.y, p.z];
  },
  setOver(sens, hit) {
    const old = this.ptr.over || [], now = sens.map((s) => s.node);
    for (const n of old) if (!now.includes(n)) { R.hooks.fire(n, 'isOver', false); }
    for (const s of sens) {
      if (!old.includes(s.node)) R.hooks.fire(s.node, 'isOver', true);
      if (hit) R.hooks.fire(s.node, 'hitPoint_changed', this.localPoint(s.group, hit.pickedPoint));
    }
    this.ptr.over = now;
    this.canvas.classList.toggle('is-over-sensor', now.length > 0);
  },
  click(x, y) {
    const hit = this.pickMesh(x, y); if (!hit || !hit.hit) return;
    const sens = this.sensorsFor(hit.pickedMesh), now = (performance.timeOrigin + performance.now()) / 1000, told = this.touchTold; this.touchTold = false;
    for (const s of sens) {
      if (told && s.node.type === 'TouchSensor') continue;                          // the press and the release were reported when they happened (pointerInit)
      R.hooks.fire(s.node, 'hitPoint_changed', this.localPoint(s.group, hit.pickedPoint));
      R.hooks.fire(s.node, 'isActive', true); R.hooks.fire(s.node, 'isActive', false); R.hooks.fire(s.node, 'touchTime', now);
    }
  },

  /* ---------------------------------------------------------------- frame */
  frame() {
    const now = (performance.timeOrigin + performance.now()) / 1000;
    if (this.world) {
      R.events.begin(now);
      for (const n of this.timeSensors || []) R.tickTimeSensor(n, now);
      R.events.drain();
      this.stepTransition();
      const w = this.engine.getRenderWidth(), h = this.engine.getRenderHeight();
      for (const m of this.ribbons || []) { if (m.isDisposed && m.isDisposed()) continue; try { m.setVector2('viewport', new BABYLON.Vector2(w, h)); m.setFloat('widthPx', (m._lw || 1) * (w / (this.canvas.clientWidth || w))); } catch (e) { /* not ready */ } }
      this.updateClip();
      this.updateBillboards();
    }
    this.scene.render();
    this.stats.frames++;
    this.frameTimes.push(performance.now()); if (this.frameTimes.length > 30) this.frameTimes.shift();
    if (this.frameWaiters && this.frameWaiters.length) { const w = this.frameWaiters; this.frameWaiters = []; w.forEach((f) => f()); }
    if (this.opts.onFrame) this.opts.onFrame(this);
  },
  fps() { const t = this.frameTimes; return t.length > 2 ? 1000 * (t.length - 1) / (t[t.length - 1] - t[0]) : 0; },
  updateBillboards() {
    // 19775-1 Billboard: with axisOfRotation 0 0 0 the node's +Z points at the eye and its +Y follows the viewer's up; with an axis it turns about that axis only
    const list = this.billboards; if (!list || !list.length) return;
    const cam = this.scene.activeCamera; if (!cam) return;
    const V = BABYLON.Vector3, T = this._bb || (this._bb = { inv: new BABYLON.Matrix(), m: new BABYLON.Matrix() });
    const eye = cam.globalPosition, up = cam.getDirection(V.Up());
    for (let i = list.length - 1; i >= 0; i--) {
      const tn = list[i].tn;
      if (tn.isDisposed()) { list.splice(i, 1); continue; }
      if (!tn.isEnabled(true)) continue;
      const pw = tn.parent ? tn.parent.computeWorldMatrix(true) : BABYLON.Matrix.IdentityReadOnly;
      pw.invertToRef(T.inv);
      const d = V.TransformCoordinates(eye, T.inv);
      if (d.lengthSquared() < 1e-12) continue;
      d.normalize();
      const ax = list[i].node.f.axisOfRotation;
      if (!ax[0] && !ax[1] && !ax[2]) {
        const u = V.TransformNormal(up, T.inv).normalize();
        let x = V.Cross(u, d);
        if (x.lengthSquared() < 1e-10) x = V.Cross(V.Right(), d);
        x.normalize();
        const y = V.Cross(d, x);
        BABYLON.Matrix.FromValuesToRef(x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, d.x, d.y, d.z, 0, 0, 0, 0, 1, T.m);
        tn.rotationQuaternion = BABYLON.Quaternion.FromRotationMatrix(T.m);
      } else {
        const a = new V(ax[0], ax[1], ax[2]).normalize();
        const p = d.subtract(a.scale(V.Dot(a, d)));
        if (p.lengthSquared() < 1e-10) { tn.rotationQuaternion = BABYLON.Quaternion.Identity(); continue; }
        p.normalize();
        const ang = Math.atan2(V.Dot(V.Cross(new V(0, 0, 1), p), a), p.z);
        tn.rotationQuaternion = new BABYLON.Quaternion(...R.quat.fromAxisAngle([a.x, a.y, a.z], ang));
      }
    }
  },
  updateClip() {
    // 19775-1 ClipPlane: it clips the shapes in its own Group. The half space where a x + b y + c z + d is below zero is clipped; Babylon clips where the plane value is above zero.
    const list = this.clipMeshes || [];
    for (const it of list) {
      const m = it.mesh, mat = m.material; if (!mat || m.isDisposed()) continue;
      const n = it.clip, on = !!n.f.enabled;
      if (!on) { if (mat.clipPlane) mat.clipPlane = null; continue; }
      const p = n.f.plane, gr = this.rec.get(it.group.id), pr = gr && gr.tn ? gr.tn.computeWorldMatrix(true) : BABYLON.Matrix.Identity();
      const pl = BABYLON.Plane.FromPositionAndNormal(BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(-p[3] * p[0], -p[3] * p[1], -p[3] * p[2]), pr),
        BABYLON.Vector3.TransformNormal(new BABYLON.Vector3(-p[0], -p[1], -p[2]), pr));
      mat.clipPlane = pl;
    }
  },
});

/* Bridge kit, Babylon side. Concatenated after brain/body.js and body-cam.js (Body is a class in the bundle scope). A node the kit owns is built by its own spec.build;
   a node with no build is an event or data node the reader runs, and the body stays silent about it instead of noting "skipped". Types the kit does not own go to the stock build. */
{
  const _build = Body.prototype.build;
  Body.prototype.build = function (n, parent, chain) {
    const s = R.bridge.specs.get(n && n.type);
    if (s) return s.build ? s.build(this, n, parent, chain) : null;
    return _build.call(this, n, parent, chain);
  };
  const _changed = Body.prototype.changed;
  Body.prototype.changed = function (node, field) {
    const s = R.bridge.specs.get(node.type);
    if (s && s.changed) s.changed(this, node, field);
    return _changed.call(this, node, field);
  };
}

/* a pointer ray with layers: the layers that are drawn are tried from the top one down (each through its own camera and its own mask bit); a layer with pointerEvents FALSE is passed over, a layer that is
   not drawn (not in order, or visible FALSE) is never hit; the first layer that has a hit wins whatever its depth, as in X_ITE 16.6.0 (the world is layer 0) */
{
  const _pick = Body.prototype.pickMesh;
  Body.prototype.pickMesh = function (x, y) {
    const st = this._layers, cams = this.scene.activeCameras; if (!cams || !cams.length || (!st && !this._wvp)) return _pick.call(this, x, y);
    const r = this.canvas.getBoundingClientRect(), sx = this.engine.getRenderWidth() / r.width, sy = this.engine.getRenderHeight() / r.height, fx = (x - r.left) / r.width, fy = 1 - (y - r.top) / r.height;
    for (let i = cams.length - 1; i >= 0; i--) {
      const cam = cams[i], it = st && st.items.find((q) => q && q.cam === cam), vp = cam.viewport;
      if (it && it.layer.f.pointerEvents === false) continue;
      if (fx < vp.x || fx > vp.x + vp.width || fy < vp.y || fy > vp.y + vp.height) continue;          // the pointer is outside the layer's (or viewport's) rectangle
      const hit = this.scene.pick((x - r.left) * sx, (y - r.top) * sy, (m) => m.isPickable && m.isEnabled() && m.isVisible && m.metadata && m.metadata.pick && (m.layerMask & cam.layerMask) !== 0, false, cam);
      if (hit && hit.hit) return hit;
    }
    return new BABYLON.PickingInfo();
  };
}

/* pointer drag sensors: a press on a Shape starts every drag sensor (a spec with dragStart) that is a child of the Shape's nearest group that has one; the ray is expressed in that group's
   frame as it was at the press. A press that starts a drag does not orbit the camera. */
{
  const _setWorld = Body.prototype.setWorld;
  const live = {}; R.bridge.live = (k) => (live[k] ||= new Set());     // nodes of one kind in the world on screen (key sensors), emptied when the world is replaced
  Body.prototype.setWorld = function (...a) { R.bridge.body = this; for (const s of Object.values(live)) s.clear(); this.texCache.clear(); /* node ids restart in every world: a texture cached under an old id would be handed to the new world */ return _setWorld.apply(this, a); };
  const _click = Body.prototype.click;
  Body.prototype.click = function (x, y) {          // a click under an Anchor follows it, the nearest Anchor wins
    _click.call(this, x, y);
    const hit = this.pickMesh(x, y); if (!hit || !hit.hit) return;
    for (const t of this.sensorsFor(hit.pickedMesh)) if (t.node.type === 'GeoTouchSensor') this.geoHit(t, hit);
    for (const g of (hit.pickedMesh.metadata && hit.pickedMesh.metadata.chain) || []) if (g.type === 'Anchor') { if (g.f.load !== false) R.bridge.specs.get('Anchor').activate(this, g); break; }
  };
  const _init = Body.prototype.init;
  Body.prototype.init = async function (...a) { const r = await _init.apply(this, a); R.bridge.pointerInit(this); R.bridge.keyInit(this); return r; };
  /* key sensors: the canvas takes focus (tabindex), key down and up go to every enabled KeySensor and StringSensor of the world, losing focus lets go of held modifiers */
  R.bridge.keyInit = (body) => {
    const cv = body.canvas; if (cv.tabIndex < 0) cv.tabIndex = 0; cv.style.outline = 'none';
    const each = (fn, e) => { let used = false; for (const n of live.key || []) if (R.bridge.specs.get(n.type)[fn](n, e)) used = true; return used; };
    cv.addEventListener('keydown', (e) => { if (each('keydown', e)) e.preventDefault(); });
    cv.addEventListener('keyup', (e) => { if (each('keyup', e)) e.preventDefault(); });
    cv.addEventListener('blur', () => { for (const n of live.key || []) R.bridge.specs.get(n.type).release(n); });
  };
  /* hover: a drag sensor is over (isOver) while the pointer is on its shape, like a TouchSensor; only the TouchSensor reports hitPoint_changed on hover (the drag sensors have no such field) */
  Body.prototype.sensorsFor = function (mesh) {
    const chain = (mesh.metadata && mesh.metadata.chain) || [];
    for (const g of chain) {
      const ts = (g.f.children || []).filter((c) => c.f.enabled && (c.type === 'TouchSensor' || c.type === 'GeoTouchSensor' || (R.bridge.specs.get(c.type) || {}).dragStart));
      if (ts.length) return ts.map((t) => ({ node: t, group: g }));
    }
    return [];
  };
  Body.prototype.setOver = function (sens, hit) {
    const old = this.ptr.over || [], now = sens.map((s) => s.node);
    for (const n of old) if (!now.includes(n)) R.hooks.fire(n, 'isOver', false);
    for (const s of sens) {
      if (!old.includes(s.node)) R.hooks.fire(s.node, 'isOver', true);
      if (hit && s.node.type === 'TouchSensor') R.hooks.fire(s.node, 'hitPoint_changed', this.localPoint(s.group, hit.pickedPoint));
      else if (hit && s.node.type === 'GeoTouchSensor') this.geoHit(s, hit);
    }
    this.ptr.over = now;
    this.canvas.classList.toggle('is-over-sensor', now.length > 0);
  };
  /* GeoTouchSensor hit outputs, in X_ITE's order: hitTexCoord_changed, hitNormal_changed, hitPoint_changed (all in the sensor's group frame), then hitGeoCoord_changed = the geographic reading of that
     LOCAL hitPoint through the sensor's own geoSystem and GeoOrigin. X_ITE 16.6.0 does exactly that, so under a Transform or a GeoLocation it is not the true position of the hit: followed on purpose. */
  Body.prototype.geoHit = function (s, hit) {
    const rec = this.rec.get(s.group.id), M = rec && rec.tn ? rec.tn.computeWorldMatrix(true) : BABYLON.Matrix.Identity(), inv = M.clone().invert(), V = BABYLON.Vector3;
    const uv = hit.getTextureCoordinates && hit.getTextureCoordinates(), nw = hit.getNormal && hit.getNormal(true, true), n = nw && V.TransformNormal(nw, inv).normalize();
    const p = this.localPoint(s.group, hit.pickedPoint), id = s.node;
    if (uv) R.hooks.fire(id, 'hitTexCoord_changed', [uv.x, 1 - uv.y]);     // the body's meshes carry v flipped (images are not turned over)
    if (n) R.hooks.fire(id, 'hitNormal_changed', [n.x, n.y, n.z]);
    R.hooks.fire(id, 'hitPoint_changed', p);
    R.hooks.fire(id, 'hitGeoCoord_changed', Array.from(BR.geo.geoOf(id, p)));
  };
  R.bridge.pointerInit = (body) => {
    const cv = body.canvas, V = BABYLON.Vector3; let drag = null;
    const px = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * body.engine.getRenderWidth() / r.width, (e.clientY - r.top) * body.engine.getRenderHeight() / r.height]; };
    // the ray through render pixel (x, y), and the helpers a sensor may need, all in the frame of the sensor's group as it was at the press (M = that frame's matrix, inv its inverse)
    const frame = (inv, M) => {
      const cam = body.scene.activeCamera, rl = (x, y) => {
        const pr = body.scene.createPickingRay(x, y, BABYLON.Matrix.IdentityReadOnly, cam), o = V.TransformCoordinates(pr.origin, inv), d = V.TransformNormal(pr.direction, inv);
        return { o: [o.x, o.y, o.z], d: [d.x, d.y, d.z] };
      };
      const vp = cam.viewport.toGlobal(body.engine.getRenderWidth(), body.engine.getRenderHeight()), tm = body.scene.getTransformMatrix();
      const scr = (p) => { const s = V.Project(V.TransformCoordinates(new V(p[0], p[1], p[2]), M), BABYLON.Matrix.IdentityReadOnly, tm, vp); return [s.x, s.y]; };
      // the camera as the sensor sees it: where it is, and the unit vector that points back out of the screen (towards the viewer), both in the sensor's frame
      const eye = V.TransformCoordinates(cam.globalPosition, inv), fw = V.TransformNormal(cam.getForwardRay(1).direction, inv).normalize();
      return { ray: rl, scr, cam: { pos: [eye.x, eye.y, eye.z], back: [-fw.x, -fw.y, -fw.z] } };
    };
    /* TouchSensor (19775-1 20.4.4): isActive is TRUE from the press to the release, and touchTime goes out at the release when the pointer is still on the sensor's geometry */
    let touch = null; const touching = (e) => { const h = body.pickMesh(e.clientX, e.clientY); return h && h.hit ? body.sensorsFor(h.pickedMesh).filter((s) => s.node.type === 'TouchSensor').map((s) => ({ ...s, hit: h })) : []; };
    cv.addEventListener('pointerdown', (e) => {
      body.touchTold = false; if (e.button !== 0) return;
      touch = touching(e); for (const s of touch) { R.hooks.fire(s.node, 'hitPoint_changed', body.localPoint(s.group, s.hit.pickedPoint)); R.hooks.fire(s.node, 'isActive', true); }
    }, true);
    const letGo = (e) => {
      if (!touch) return; const here = e.type === 'pointerup' ? touching(e).map((s) => s.node) : [], now = (performance.timeOrigin + performance.now()) / 1000;
      for (const s of touch) { if (here.includes(s.node)) R.hooks.fire(s.node, 'hitPoint_changed', body.localPoint(s.group, s.hit.pickedPoint)); R.hooks.fire(s.node, 'isActive', false); if (here.includes(s.node)) R.hooks.fire(s.node, 'touchTime', now); }
      body.touchTold = touch.length > 0; touch = null;
    };
    cv.addEventListener('pointerup', letGo, true); cv.addEventListener('pointercancel', letGo, true);
    cv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const hit = body.pickMesh(e.clientX, e.clientY); if (!hit || !hit.hit) return;
      for (const g of (hit.pickedMesh.metadata && hit.pickedMesh.metadata.chain) || []) {
        const sens = (g.f.children || []).filter((c) => { const s = R.bridge.specs.get(c.type); return s && s.dragStart && c.f.enabled !== false; });
        if (!sens.length) continue;
        const rec = body.rec.get(g.id), M = (rec && rec.tn ? rec.tn.computeWorldMatrix(true) : BABYLON.Matrix.Identity()).clone(), inv = M.clone().invert();
        const fr = frame(inv, M), pt = px(e), rl = fr.ray(pt[0], pt[1]), hp = V.TransformCoordinates(hit.pickedPoint, inv);
        drag = { sens, inv, M, fr, group: g };
        cv.setPointerCapture(e.pointerId); e.stopImmediatePropagation();
        for (const s of sens) R.bridge.drag.start(s, { o: rl.o, d: rl.d, hit: [hp.x, hp.y, hp.z], pointer: pt, ray: fr.ray, scr: fr.scr, cam: fr.cam });
        return;
      }
    }, true);
    cv.addEventListener('pointermove', (e) => { if (!drag) return; e.stopImmediatePropagation(); const pt = px(e), rl = drag.fr.ray(pt[0], pt[1]); for (const s of drag.sens) R.bridge.drag.move(s, { o: rl.o, d: rl.d, pointer: pt, ray: drag.fr.ray, scr: drag.fr.scr, cam: drag.fr.cam }); }, true);
    const up = (e) => { if (!drag) return; e.stopImmediatePropagation(); const d = drag; drag = null; for (const s of d.sens) R.bridge.drag.end(s); };
    cv.addEventListener('pointerup', up, true); cv.addEventListener('pointercancel', up, true);
  };
}

/* geometry sets: a bridge geometry node (spec.geometry) is drawn through the same path as IndexedTriangleSet. makeMesh hands the stock code a stand-in whose type is IndexedTriangleSet and
   which remembers the real node (__src); geometryData reads the vertex data from the spec instead. The data is cached by node id, keyed on the versions of the node and its coord/normal/color/texCoord. */
{
  const specOf = (g) => { const s = R.bridge.specs.get(g.__src ? g.__src.type : g.type); return s && s.geometry ? s : null; };
  const _data = Body.prototype.geometryData;
  Body.prototype.geometryData = function (g) {
    const s = specOf(g); if (!s) return _data.call(this, g);
    const f = g.f, ver = [g, f.coord, f.normal, f.color, f.texCoord, ...(s.refs || []).map((k) => f[k])].map((x) => (x ? x.version || 0 : -1)).join('.');   // spec.refs: more node fields the data is made from (NURBS controlPoint)
    const hit = this.geoCache.get(g.id); if (hit && hit.ver === ver) return hit;
    const out = Object.assign({ ver }, s.geometry(g.__src || g, this)); this.geoCache.set(g.id, out); return out;
  };
  const _make = Body.prototype.makeMesh;
  Body.prototype.makeMesh = function (shape, g, spec, pass) {
    if (!g.__src && specOf(g)) { const gp = Object.create(g, { type: { value: 'IndexedTriangleSet' }, __src: { value: g } }); return _make.call(this, shape, gp, spec, pass); }
    return _make.call(this, shape, g, spec, pass);
  };
  Body.prototype.regeo = function (x) {            // drop the cached data and Babylon geometry of one geometry node and rebuild the shapes that use it
    this.geoCache.delete(x.id);
    for (const key of [x.id + 'c', x.id + 'n']) { const c = this.geoCache.get(key); if (c) { c.geo.dispose(); this.geoCache.delete(key); } }
    for (const r of this.rec.values()) if (r.node && r.node.type === 'Shape' && r.node.f.geometry === x && r.tn) this.rebuildShapeIn(r);
  };
  const _gc = Body.prototype.geometryChanged;
  Body.prototype.geometryChanged = function (n) {
    _gc.call(this, n);
    for (const x of this.world.nodes) { const sp = specOf(x); if (sp && (x.f.color === n || x.f.coord === n || x.f.normal === n || x.f.texCoord === n || (sp.refs || []).some((k) => x.f[k] === n))) this.regeo(x); }
  };
}

/* line geometry: a bridge node with spec.lines(g) -> { coord (flat xyz, or null for the node's own coord), coordIndex } is drawn by the body's screen-width line path, the one IndexedLineSet uses.
   The stock code gets a stand-in whose type is IndexedLineSet. */
{
  const linesSpec = (g) => { const s = R.bridge.specs.get(g.type); return s && s.lines ? s : null; };
  const standIn = (g, s) => {
    const L = s.lines(g), coord = L.coord ? { id: g.id + 'p', type: 'Coordinate', version: g.version || 0, f: { point: L.coord } } : g.f.coord;
    return Object.create(g, { type: { value: 'IndexedLineSet' }, __src: { value: g }, f: { value: Object.assign({}, g.f, { coord, coordIndex: L.coordIndex }) } });
  };
  const _mats = Body.prototype.materialsFor;
  Body.prototype.materialsFor = function (shape, g, app) { const s = linesSpec(g); return _mats.call(this, shape, s ? standIn(g, s) : g, app); };
  const _make = Body.prototype.makeMesh;
  Body.prototype.makeMesh = function (shape, g, spec, pass) { const s = linesSpec(g); return _make.call(this, shape, s ? standIn(g, s) : g, spec, pass); };
  const _gc = Body.prototype.geometryChanged;
  Body.prototype.geometryChanged = function (n) {
    _gc.call(this, n);
    for (const x of this.world.nodes) { const sp = linesSpec(x); if (sp && (x.f.color === n || x.f.coord === n || (sp.refs || []).some((k) => x.f[k] === n))) this.regeo(x); }
  };
}

/* points: a bridge node with spec.points(g) -> flat xyz is drawn as screen-sized round points (camera-facing quads, R.bridge.pointSize px across, default 2) in the Material's emissive colour (unlit). WebGPU has no point size. */
{
  const pointsSpec = (g) => { const s = R.bridge.specs.get(g.type); return s && s.points ? s : null; };
  const _mats = Body.prototype.materialsFor;
  Body.prototype.materialsFor = function (shape, g, app) {
    const pp = g.type === 'PointSet' && app && app.f.pointProperties;       // a PointSet is drawn here, sized by its PointProperties when it has them (a plain PointSet was left to the base body, which skips it: nothing was drawn)
    if (!pointsSpec(g) && g.type !== 'PointSet') return _mats.call(this, shape, g, app);
    const mat = app && app.f.material; return [{ kind: 'points', mat, pp: pp || null, deps: [g, mat, pp].filter(Boolean) }];
  };
  // a PointSet drawn here bakes its points, colours and sizes into the mesh, so a change of its Coordinate, Color, PointProperties or Material builds it again
  const _gcp = Body.prototype.geometryChanged;
  Body.prototype.geometryChanged = function (n) { _gcp.call(this, n); for (const x of this.world.nodes) if (x.type === 'PointSet' && (x.f.coord === n || x.f.color === n)) this.regeo(x); };
  Body.prototype.regeoPointSets = function (n) {
    for (const x of this.world.nodes) if (x.type === 'Shape' && x.f.geometry && x.f.geometry.type === 'PointSet' && x.f.appearance && (x.f.appearance.f.pointProperties === n || x.f.appearance.f.material === n)) this.regeo(x.f.geometry);
  };
  const _chp = Body.prototype.changed;
  Body.prototype.changed = function (node, field) { _chp.call(this, node, field); if (node.type === 'Material' || node.type === 'PointProperties') this.regeoPointSets(node); };
  const _make = Body.prototype.makeMesh;
  Body.prototype.makeMesh = function (shape, g, spec, pass) {
    const s = pointsSpec(g) || (g.type === 'PointSet' && spec.kind === 'points' ? { points: (x) => { const c = x.f.coord && BR.geo.coordOf(x.f.coord); return c ? c.f.point : []; } } : null); if (!s) return _make.call(this, shape, g, spec, pass);
    const P = s.points(g), n = P.length / 3, mesh = new BABYLON.Mesh((shape.def || 'points') + '-pts', this.scene), vd = new BABYLON.VertexData();
    if (!n) return mesh;                                             // a PointSet with no coordinates draws nothing
    // a Color (or ColorRGBA) of the PointSet replaces the emissive colour, one colour per point (19775-1 12.4.2); with none the Material's emissive colour tints every point
    const cn = g.f.color, cv = cn && cn.f.color ? Array.from(cn.f.color) : null, cF = cv && cv.length && typeof cv[0] === 'object' ? cv.flat() : cv, cw = cn && cn.type === 'ColorRGBA' ? 4 : 3, hasCol = !!cF && cF.length >= n * cw, col = new Float32Array(n * 16).fill(1);
    if (hasCol) for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) col.set([cF[i * cw], cF[i * cw + 1], cF[i * cw + 2], cw === 4 ? cF[i * cw + 3] : 1], (i * 4 + k) * 4);
    // one camera-facing quad per point (WebGPU has no point size): 4 corners that share the point's position and differ in uv (+-1), sized in pixels in the vertex shader like the line ribbons
    const pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), idx = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
      const o = i * 4 + k; pos.set([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], o * 3); uv[o * 2] = k & 1 ? 1 : -1; uv[o * 2 + 1] = k & 2 ? 1 : -1;
    }
    for (let i = 0; i < n; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 3, i * 4, i * 4 + 3, i * 4 + 2], i * 6);
    vd.positions = pos; vd.indices = idx; vd.uvs = uv; vd.colors = col; vd.applyToMesh(mesh, false);
    BABYLON.ShaderStore.ShadersStoreWGSL['ptquadVertexShader'] = PT_VS; BABYLON.ShaderStore.ShadersStoreWGSL['ptquadFragmentShader'] = PT_FS;
    const m = new BABYLON.ShaderMaterial('pts-' + shape.id, this.scene, { vertex: 'ptquad', fragment: 'ptquad' },
      { attributes: ['position', 'uv', 'color'], uniforms: ['worldViewProjection', 'worldView', 'viewport', 'widthPx', 'tint', 'alpha', 'pp', 'att', 'lw'], shaderLanguage: BABYLON.ShaderLanguage.WGSL, needAlphaBlending: true });
    const c = hasCol ? [1, 1, 1] : spec.mat ? (spec.mat.f.emissiveColor || [1, 1, 1]) : [1, 1, 1];
    m.setVector3('tint', new BABYLON.Vector3(c[0], c[1], c[2])); m.setFloat('alpha', spec.mat ? 1 - spec.mat.f.transparency : 1); m.setVector2('viewport', new BABYLON.Vector2(320, 240));
    m.alphaMode = BABYLON.Engine.ALPHA_COMBINE; m.backFaceCulling = false; m.disableDepthWrite = true; m._lw = R.bridge.pointSize || 2; m.setFloat('widthPx', m._lw); m.setFloat('lw', m._lw);
    const pp = spec.pp, pf = pp ? pp.f : null, at = pf ? pf.attenuation || [1, 0, 0] : [1, 0, 0];
    m.setVector4('pp', pf ? new BABYLON.Vector4(pf.pointSizeScaleFactor, pf.pointSizeMinValue, pf.pointSizeMaxValue, 1) : new BABYLON.Vector4(1, 1, 1, 0)); m.setVector3('att', new BABYLON.Vector3(at[0], at[1], at[2]));
    mesh.material = m; mesh.alphaIndex = 5; (this.ribbons ||= []).push(m);           // the frame loop sets viewport and widthPx of every ribbon material (widthPx = _lw times the pixel ratio)
    return mesh;
  };
}
const PT_VS = `
attribute position: vec3f;
attribute uv: vec2f;
attribute color: vec4f;
uniform worldViewProjection: mat4x4f;
uniform viewport: vec2f;
uniform widthPx: f32;
uniform worldView: mat4x4f;
uniform pp: vec4f;
uniform att: vec3f;
uniform lw: f32;
varying vUV: vec2f;
varying vD: f32;
varying vC: vec4f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let c = uniforms.worldViewProjection * vec4f(vertexInputs.position, 1.0);
  // PointProperties (pp.w > 0.5): size = clamp(scale / (a + b d + c d^2), min, max) pixels, d the distance from the eye (19775-1 12.4.3); otherwise the plain point width
  let d = length((uniforms.worldView * vec4f(vertexInputs.position, 1.0)).xyz);
  let sz = clamp(uniforms.pp.x / max(1e-6, uniforms.att.x + uniforms.att.y * d + uniforms.att.z * d * d), uniforms.pp.y, uniforms.pp.z) * uniforms.widthPx / max(uniforms.lw, 1e-6);
  let w = select(uniforms.widthPx, sz, uniforms.pp.w > 0.5);
  let reach = w * 0.5 + 1.0;
  vertexOutputs.position = vec4f(c.xy + vertexInputs.uv * reach * 2.0 / uniforms.viewport * c.w, c.z, c.w);
  vertexOutputs.vUV = vertexInputs.uv * reach;
  vertexOutputs.vD = w * 0.5;
  vertexOutputs.vC = vertexInputs.color;
}`;
const PT_FS = `
uniform tint: vec3f;
uniform alpha: f32;
varying vUV: vec2f;
varying vD: f32;
varying vC: vec4f;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let cover = clamp(fragmentInputs.vD + 0.5 - length(fragmentInputs.vUV), 0.0, 1.0);
  fragmentOutputs.color = vec4f(uniforms.tint * fragmentInputs.vC.rgb, uniforms.alpha * fragmentInputs.vC.a * cover);
}`;

/* TextureCoordinateGenerator (19775-1 18.4.7): coordinates made from the geometry. The object-space modes (COORD, SPHERE-LOCAL, SPHERE-REFLECT-LOCAL) are computed once when the geometry is built. The
   camera-space modes (SPHERE, CAMERASPACENORMAL, CAMERASPACEPOSITION, CAMERASPACEREFLECTIONVECTOR, COORD-EYE, SPHERE-REFLECT) depend on the view: they are computed from the mesh's model-view matrix before each
   frame in which the camera or the mesh moved (BR.tcg.update), so a turning camera turns the mapping. s and t are used for a 2D texture. NOISE and NOISE-EYE are not made (uv stays 0).
   Formulas: SPHERE s,t = n.x * 0.5 + 0.5, n.y * 0.5 + 0.5 (n = unit normal in camera space); CAMERASPACENORMAL and CAMERASPACEPOSITION give n and the camera-space position as they are; the reflection
   vector r = reflect(unit position, n); SPHERE-REFLECT maps r by the sphere-map formula s,t = r.x / m + 0.5, r.y / m + 0.5 with m = 2 sqrt(r.x^2 + r.y^2 + (r.z + 1)^2). */
R.bridge.tcg = {
  CAM: /^(SPHERE|CAMERASPACENORMAL|CAMERASPACEPOSITION|CAMERASPACEREFLECTIONVECTOR|COORD-EYE|SPHERE-REFLECT|NOISE-EYE)$/,
  P: [],                                    // the parameter list of the generator being filled (NOISE: scale xyz, translation xyz)
  perlin(x, y) {                            // the 2D value noise of X_ITE 16.6.0's Perlin2.glsl (hash of fract(sin(dot) * 43758.5453), cosine-smoothed), -1..1; the GPU's float32 sin gives other hash values, so the pattern is of the same kind, not the same pixels
    const fr = (v) => v - Math.floor(v), rnd = (a, b) => fr(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453), r3 = (a, b, l, t) => rnd(rnd(rnd(a, b), l), t);
    const fx = Math.floor(x), fy = Math.floor(y), c = r3(fx, fy, 1, 0), cx = r3(fx + 1, fy, 1, 0), cy = r3(fx, fy + 1, 1, 0), cxy = r3(fx + 1, fy + 1, 1, 0);
    const dx = -0.5 * Math.cos(fr(x) * Math.PI) + 0.5, dy = -0.5 * Math.cos(fr(y) * Math.PI) + 0.5;
    return ((c + (cx - c) * dx) * (1 - dy) + (cy + (cxy - cy) * dx) * dy) * 2 - 1;
  },
  LOCAL: /^(COORD|SPHERE-LOCAL|SPHERE-REFLECT-LOCAL|NOISE)$/,
  fill(mode, uv, i, p, n) {                 // p, n: position and unit normal in the space of the mode
    const reflect = () => { const l = Math.hypot(p[0], p[1], p[2]) || 1, e = [p[0] / l, p[1] / l, p[2] / l], d = e[0] * n[0] + e[1] * n[1] + e[2] * n[2]; return [e[0] - 2 * d * n[0], e[1] - 2 * d * n[1], e[2] - 2 * d * n[2]]; };
    const sphereMap = (r) => { const m = 2 * Math.sqrt(r[0] * r[0] + r[1] * r[1] + (r[2] + 1) * (r[2] + 1)) || 1; uv[i * 2] = r[0] / m + 0.5; uv[i * 2 + 1] = r[1] / m + 0.5; };
    switch (mode) {
      case 'SPHERE': case 'SPHERE-LOCAL': uv[i * 2] = n[0] * 0.5 + 0.5; uv[i * 2 + 1] = n[1] * 0.5 + 0.5; break;
      case 'NOISE': case 'NOISE-EYE': { const q = R.bridge.tcg.P, g = (k) => q[k] || 0, a = p[0] * g(0) + g(3), b = p[1] * g(1) + g(4), c = p[2] * g(2) + g(5); uv[i * 2] = R.bridge.tcg.perlin(a, b); uv[i * 2 + 1] = R.bridge.tcg.perlin(b, c); break; }   // texture s, t = the first two of vec3(perlin(p.xy), perlin(p.yz), perlin(p.zx))
      case 'CAMERASPACENORMAL': uv[i * 2] = n[0]; uv[i * 2 + 1] = n[1]; break;
      case 'CAMERASPACEPOSITION': case 'COORD-EYE': case 'COORD': uv[i * 2] = p[0]; uv[i * 2 + 1] = p[1]; break;
      case 'CAMERASPACEREFLECTIONVECTOR': { const r = reflect(); uv[i * 2] = r[0]; uv[i * 2 + 1] = r[1]; break; }
      case 'SPHERE-REFLECT': case 'SPHERE-REFLECT-LOCAL': sphereMap(reflect()); break;
      default: uv[i * 2] = 0; uv[i * 2 + 1] = 0;
    }
  },
  update(body, mesh, g) {                  // camera-space modes: one pass over the vertices with the current model-view matrix
    const T = (g.__src || g).f.texCoord, d = body.geometryData(g); if (!T || !d || !d.pos) return;
    const mode = String(T.f.mode || 'SPHERE').toUpperCase(); if (!R.bridge.tcg.CAM.test(mode)) return; R.bridge.tcg.P = T.f.parameter || [];
    const wv = mesh.getWorldMatrix().multiply(body.scene.activeCamera.getViewMatrix()), key = wv.m.join(',') + mode; if (mesh._tcgKey === key) return; mesh._tcgKey = key;
    const n = d.pos.length / 3, uv = new Float32Array(n * 2), m = wv.m, nrm = d.nrm || (() => { const a = new Float32Array(d.pos.length); BABYLON.VertexData.ComputeNormals(d.pos, d.idx, a); return a; })();
    for (let i = 0; i < n; i++) {
      const x = d.pos[i * 3], y = d.pos[i * 3 + 1], z = d.pos[i * 3 + 2], a = nrm[i * 3], b = nrm[i * 3 + 1], c = nrm[i * 3 + 2];
      const p = [x * m[0] + y * m[4] + z * m[8] + m[12], x * m[1] + y * m[5] + z * m[9] + m[13], x * m[2] + y * m[6] + z * m[10] + m[14]];
      let nv = [a * m[0] + b * m[4] + c * m[8], a * m[1] + b * m[5] + c * m[9], a * m[2] + b * m[6] + c * m[10]]; const l = Math.hypot(nv[0], nv[1], nv[2]) || 1; nv = [nv[0] / l, nv[1] / l, nv[2] / l];
      R.bridge.tcg.fill(mode, uv, i, p, nv);
    }
    d.uv = uv; mesh.updateVerticesData(BABYLON.VertexBuffer.UVKind, uv);
  },
};
{
  const _data = Body.prototype.geometryData;
  Body.prototype.geometryData = function (g) {
    const d = _data.call(this, g), T = (g.f || {}).texCoord;
    if (!T || T.type !== 'TextureCoordinateGenerator' || !d || !d.pos) return d;
    const mode = String(T.f.mode || 'SPHERE').toUpperCase(), key = (T.version || 0) + '/' + mode + '/' + (T.f.parameter || []).join(','); if (d._gen === key) return d; R.bridge.tcg.P = T.f.parameter || [];
    let nrm = d.nrm;
    if (!nrm) { nrm = new Float32Array(d.pos.length); BABYLON.VertexData.ComputeNormals(d.pos, d.idx, nrm); }
    if (!R.bridge.tcg.CAM.test(mode) && !R.bridge.tcg.LOCAL.test(mode)) this.note('TextureCoordinateGenerator mode ' + mode + ' is not made (uv left at 0)');
    const n = d.pos.length / 3, uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) R.bridge.tcg.fill(mode, uv, i, [d.pos[i * 3], d.pos[i * 3 + 1], d.pos[i * 3 + 2]], [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]]);   // the first frame before the camera is read: object space
    d.uv = uv; d._gen = key; return d;
  };
  const _bg = Body.prototype.babylonGeometry;
  Body.prototype.babylonGeometry = function (g, wantColor) {          // the uv buffer of a camera-space generator is rewritten every frame the view changes: it must be updatable
    const geo = _bg.call(this, g, wantColor), T = ((g.__src || g).f || {}).texCoord;
    if (T && T.type === 'TextureCoordinateGenerator' && R.bridge.tcg.CAM.test(String(T.f.mode || 'SPHERE').toUpperCase()) && !geo._tcgUpd) { const d = this.geometryData(g); if (d.uv) geo.setVerticesData(BABYLON.VertexBuffer.UVKind, d.uv, true, 2); geo._tcgUpd = true; }
    return geo;
  };
  const _mk = Body.prototype.makeMesh;
  Body.prototype.makeMesh = function (shape, g, spec, pass) {
    const mesh = _mk.call(this, shape, g, spec, pass), T = ((g.__src || g).f || {}).texCoord;
    if (mesh && T && T.type === 'TextureCoordinateGenerator' && R.bridge.tcg.CAM.test(String(T.f.mode || 'SPHERE').toUpperCase())) {
      const obs = this.scene.onBeforeRenderObservable.add(() => { if (!mesh.isDisposed()) R.bridge.tcg.update(this, mesh, g); });
      mesh.onDisposeObservable.add(() => this.scene.onBeforeRenderObservable.remove(obs));
    }
    return mesh;
  };
}

/* MultiTexture: the textures are drawn over each other on a canvas texture; texture i meets the result so far by mode[i], moved by the TextureTransform of stage i (the Appearance's
   MultiTextureTransform, or one TextureTransform for all stages). MovieTexture: a Babylon VideoTexture on the node's <video> element. */
{
  // 3x3 affine as [a b c d e f] (x' = a x + c y + e, y' = b x + d y + f); tc' = T + C + R S (tc - C)
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const inv = (m) => { const d = m[0] * m[3] - m[1] * m[2]; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
  const ttMatrix = (t) => { const f = t.f, c = f.center || [0, 0], s = f.scale || [1, 1], r = f.rotation || 0, T = f.translation || [0, 0], co = Math.cos(r), si = Math.sin(r);
    return mul(mul(mul([1, 0, 0, 1, T[0] + c[0], T[1] + c[1]], [co, si, -si, co, 0, 0]), [s[0], 0, 0, s[1], 0, 0]), [1, 0, 0, 1, -c[0], -c[1]]); };
  R.bridge.ttMatrix = ttMatrix;
  const _tex = Body.prototype.tex;
  Body.prototype.tex = function (node) {
    if (node && node.type === 'MovieTexture') {
      const hit = this.texCache.get(node.id); if (hit) return hit;
      if (!node._video) return null;
      const t = new BABYLON.VideoTexture('mov-' + node.id, node._video, this.scene, false, true, BABYLON.Texture.TRILINEAR_SAMPLINGMODE, { autoPlay: false, loop: false, muted: true });
      this.texCache.set(node.id, t); return t;
    }
    if (!node || node.type !== 'MultiTexture') return _tex.call(this, node);
    const hit = this.texCache.get(node.id); if (hit) return hit;
    const body = this, SZ = 256, dt = new BABYLON.DynamicTexture('mt-' + node.id, { width: SZ, height: SZ }, this.scene, false);
    const imgs = [], ctx = dt.getContext();
    const app = this.world.nodes.find((x) => x.type === 'Appearance' && x.f.texture === node), tt = app && app.f.textureTransform;
    const stageTT = (i) => !tt ? null : tt.type === 'MultiTextureTransform' ? (tt.f.textureTransform || [])[i] || null : tt;
    // MultiTextureCoordinate: stage i reads texture channel i. The textures are combined once, in the first channel's coordinates, so channel i is carried as the affine map that takes channel 0 to
    // channel i (a least-squares fit over the vertices; exact for a quad or any planar mapping, the nearest affine map otherwise, with a note)
    const flat = (P) => { const a = Array.from(P || []); return a.length && typeof a[0] === 'object' ? a.flat() : a; };
    const solve3 = (N, r) => { const d = (a) => a[0] * (a[4] * a[8] - a[5] * a[7]) - a[1] * (a[3] * a[8] - a[5] * a[6]) + a[2] * (a[3] * a[7] - a[4] * a[6]), D = d(N); if (Math.abs(D) < 1e-9) return null;
      return [0, 1, 2].map((c) => { const M = N.slice(); for (let k = 0; k < 3; k++) M[k * 3 + c] = r[k]; return d(M) / D; }); };
    const channelMap = (i) => {
      const shp = body.world.nodes.find((x) => x.type === 'Shape' && x.f.appearance === app), tc = shp && shp.f.geometry && shp.f.geometry.f.texCoord;
      if (!tc || tc.type !== 'MultiTextureCoordinate') return null;
      const kids = tc.f.texCoord || [], k0 = kids[0], ki = kids[i]; if (!k0 || !ki || k0 === ki) return null;
      const P0 = flat(k0.f.point), PK = flat(ki.f.point), n = Math.min(P0.length, PK.length) >> 1; if (n < 3) return null;
      const N = [0, 0, 0, 0, 0, 0, 0, 0, 0], rx = [0, 0, 0], ry = [0, 0, 0];
      for (let j = 0; j < n; j++) { const x = P0[j * 2], y = P0[j * 2 + 1], w = [x, y, 1];
        for (let a = 0; a < 3; a++) { for (let b = 0; b < 3; b++) N[a * 3 + b] += w[a] * w[b]; rx[a] += w[a] * PK[j * 2]; ry[a] += w[a] * PK[j * 2 + 1]; } }
      const sx = solve3(N, rx), sy = solve3(N, ry); if (!sx || !sy) return null;
      const m = [sx[0], sy[0], sx[1], sy[1], sx[2], sy[2]]; let worst = 0;
      for (let j = 0; j < n; j++) { const x = P0[j * 2], y = P0[j * 2 + 1]; worst = Math.max(worst, Math.abs(m[0] * x + m[2] * y + m[4] - PK[j * 2]), Math.abs(m[1] * x + m[3] * y + m[5] - PK[j * 2 + 1])); }
      if (worst > 1e-3 && !body._mtcNote) { body._mtcNote = 1; body.note('MultiTextureCoordinate channel ' + i + ' is not an affine map of channel 0: drawn with the nearest affine map'); }
      return m;
    };
    // a PixelTexture stage becomes a small canvas (first row = bottom row), drawn with hard texels like any small picture
    const pixelImage = (t) => { const px = BR.tex3 && BR.tex3.decode(t); if (!px) return null; const cv = document.createElement('canvas'); cv.width = px.w; cv.height = px.h;
      const img = new ImageData(px.w, px.h); for (let y = 0; y < px.h; y++) img.data.set(px.data.subarray((px.h - 1 - y) * px.w * 4, (px.h - y) * px.w * 4), y * px.w * 4);
      cv.getContext('2d').putImageData(img, 0, 0); cv.complete = true; cv.naturalWidth = px.w; cv.naturalHeight = px.h; return cv; };
    const OPS = { REPLACE: 'source-over', MODULATE: 'multiply', MODULATE2X: 'multiply', MODULATE4X: 'multiply', ADD: 'lighter' };
    const P = [SZ, 0, 0, -SZ, 0, SZ];                                   // uv -> canvas pixels (v up)
    dt.redraw = () => {
      ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#fff'; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillRect(0, 0, SZ, SZ);
      imgs.forEach((im, i) => {
        if (!im || !im.complete || !im.naturalWidth) return;
        const mode = String((node.f.mode || [])[i] || 'MODULATE').toUpperCase(), op = OPS[mode];
        if (!op && i) body.note('MultiTexture mode ' + mode + ' drawn as MODULATE');
        ctx.globalCompositeOperation = i === 0 ? 'source-over' : op || 'multiply';
        ctx.imageSmoothingEnabled = im.naturalWidth >= SZ && im.naturalHeight >= SZ;   // a small image is magnified with hard texels, as X_ITE 16.6.0 does (a 2 x 1 image is two flat halves)
        const t = stageTT(i), ch = i ? channelMap(i) : null;
        if (t || ch) {                                                  // canvas(px) = image(Q px) with Q = P M P^-1; the image is placed by Q^-1 and tiled
          const M = mul(t ? ttMatrix(t) : [1, 0, 0, 1, 0, 0], ch || [1, 0, 0, 1, 0, 0]), Q = mul(mul(P, M), inv(P)), D = inv(Q);
          if (!D.every(Number.isFinite)) {                              // every vertex reads one texel (a collapsed channel): the whole stage is that texel, as X_ITE samples it
            const tx = M[4] - Math.floor(M[4]), ty = M[5] - Math.floor(M[5]), c1 = document.createElement('canvas'); c1.width = im.naturalWidth; c1.height = im.naturalHeight; const x1 = c1.getContext('2d'); x1.drawImage(im, 0, 0);
            const px = x1.getImageData(Math.min(c1.width - 1, Math.floor(tx * c1.width)), Math.min(c1.height - 1, Math.floor((1 - ty) * c1.height)), 1, 1).data; ctx.fillStyle = `rgba(${px[0]},${px[1]},${px[2]},${px[3] / 255})`; ctx.fillRect(0, 0, SZ, SZ); return;
          }
          const pat = ctx.createPattern(im, 'repeat');
          pat.setTransform(new DOMMatrix([D[0] * SZ / im.naturalWidth, D[1] * SZ / im.naturalWidth, D[2] * SZ / im.naturalHeight, D[3] * SZ / im.naturalHeight, D[4], D[5]]));
          ctx.fillStyle = pat; ctx.fillRect(0, 0, SZ, SZ);
        } else ctx.drawImage(im, 0, 0, SZ, SZ);
        const extra = mode === 'MODULATE2X' ? 1 : mode === 'MODULATE4X' ? 3 : 0;
        for (let k = 0; k < extra && i; k++) { ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(ctx.canvas, 0, 0); }
      });
      ctx.globalCompositeOperation = 'source-over'; dt.update();
    };
    for (const t of node.f.texture || []) {
      if (t.type === 'PixelTexture') { imgs.push(pixelImage(t)); continue; }                 // a stage that cannot be drawn keeps its place (null), so the modes, transforms and channels of the later stages still line up
      const u = t.f.url && t.f.url[0]; if (!u) { imgs.push(null); continue; }
      const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = dt.redraw; im.src = this.resolve(u, this.baseUrl); imgs.push(im);
    }
    dt.redraw(); this.texCache.set(node.id, dt); return dt;
  };
}

/* TwoSidedMaterial: two passes of the same geometry, front faces then back faces, each with its own colours */
{
  const _mats = Body.prototype.materialsFor;
  Body.prototype.materialsFor = function (shape, g, app) {
    const mat = app && app.f.material;
    if (!mat || mat.type !== 'TwoSidedMaterial') return _mats.call(this, shape, g, app);
    return (g.f.solid === true ? [false] : [false, true]).map((back) => ({ kind: 'twosided', mat, back, deps: [mat] }));   // solid = TRUE: the back faces are culled (X_ITE 16.6.0 does the same with a TwoSidedMaterial)
  };
  const _mm = Body.prototype.makeMaterial;
  Body.prototype.makeMaterial = function (shape, g, spec, mesh) {
    if (spec.kind !== 'twosided') return _mm.call(this, shape, g, spec, mesh);
    const f = spec.mat.f, sep = f.separateBackColor, B = spec.back && sep;
    const src = { f: { diffuseColor: B ? f.backDiffuseColor : f.diffuseColor, emissiveColor: B ? f.backEmissiveColor : f.emissiveColor, transparency: B ? f.backTransparency : f.transparency, specularColor: B ? f.backSpecularColor : f.specularColor, shininess: B ? f.backShininess : f.shininess, ambientIntensity: B ? f.backAmbientIntensity : f.ambientIntensity } };
    const m = new BABYLON.StandardMaterial('two-' + (spec.back ? 'back-' : 'front-') + shape.id, this.scene);
    m.specularColor.set(0, 0, 0); m.backFaceCulling = true;
    let gd = null; try { gd = this.geometryData(g); } catch (e) { /* a primitive has no vertex data */ }
    // data geometry is wound counter-clockwise (X3D); Babylon's own Box, Sphere and Cylinder are wound the other way in this right-handed scene. Both passes cull the back faces of their own mesh: the back
    // pass draws a copy whose winding and normals are reversed (Babylon applies two sided lighting only to a material that does not cull, which would draw both sides).
    m.sideOrientation = gd && gd.pos ? BABYLON.Material.CounterClockWiseSideOrientation : BABYLON.Material.ClockWiseSideOrientation;
    this.refreshPhong(m, src); m._two = spec.back ? 'back' : 'front';
    return m;
  };
  const _mk2 = Body.prototype.makeMesh;
  Body.prototype.makeMesh = function (shape, g, spec, pass) {
    const mesh = _mk2.call(this, shape, g, spec, pass);
    if (mesh && spec.kind === 'twosided' && spec.back && mesh.getTotalVertices() && mesh.getIndices()) {
      mesh.makeGeometryUnique();
      const ix = Array.from(mesh.getIndices()), nr = mesh.getVerticesData(BABYLON.VertexBuffer.NormalKind);
      for (let k = 0; k + 2 < ix.length; k += 3) { const t = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = t; }
      mesh.setIndices(ix, mesh.getTotalVertices(), true);
      if (nr) mesh.setVerticesData(BABYLON.VertexBuffer.NormalKind, Float32Array.from(nr, (v) => -v), false, 3);
    }
    return mesh;
  };
}

/* FillProperties: filled=false hides the fill; hatched=true lays a line pattern over the surface (the geometry's own texture coordinates) */
{
  const _bs = Body.prototype.buildShape;
  Body.prototype.buildShape = function (n, parent, chain) {
    const r = _bs.call(this, n, parent, chain), fp = n.f.appearance && n.f.appearance.f.fillProperties;
    if (fp && r.meshes && r.meshes.length) this.applyFill(r, fp);
    return r;
  };
  R.bridge.HATCH = (function () {
  /* The 19 hatch patterns of FillProperties, 32 x 32 one-bit masks. Derived from the hatching images shipped with X_ITE 16.6.0 (assets/hatching/1.png to 19.png, MIT licence, Holger Seelig), the reference this bridge is compared with. */
  return [
  '/////wAAAAAAAAAAAAAAAP////8AAAAAAAAAAAAAAAD/////AAAAAAAAAAAAAAAA/////wAAAAAAAAAAAAAAAP////8AAAAAAAAAAAAAAAD/////AAAAAAAAAAAAAAAA/////wAAAAAAAAAAAAAAAP////8AAAAAAAAAAAAAAAA=',
  'ERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERE=',
  'AwMDAwYGBgYMDAwMGBgYGDAwMDBgYGBgwMDAwIGBgYEDAwMDBgYGBgwMDAwYGBgYMDAwMGBgYGDAwMDAgYGBgQMDAwMGBgYGDAwMDBgYGBgwMDAwYGBgYMDAwMCBgYGBAwMDAwYGBgYMDAwMGBgYGDAwMDBgYGBgwMDAwIGBgYE=',
  'AwMDA4GBgYHAwMDAYGBgYDAwMDAYGBgYDAwMDAYGBgYDAwMDgYGBgcDAwMBgYGBgMDAwMBgYGBgMDAwMBgYGBgMDAwOBgYGBwMDAwGBgYGAwMDAwGBgYGAwMDAwGBgYGAwMDA4GBgYHAwMDAYGBgYDAwMDAYGBgYDAwMDAYGBgY=',
  '/////xEREREREREREREREf////8RERERERERERERERH/////ERERERERERERERER/////xEREREREREREREREf////8RERERERERERERERH/////ERERERERERERERER/////xEREREREREREREREf////8RERERERERERERERE=',
  'AwMDA4eHh4fMzMzMeHh4eDAwMDB4eHh4zMzMzIeHh4cDAwMDh4eHh8zMzMx4eHh4MDAwMHh4eHjMzMzMh4eHhwMDAwOHh4eHzMzMzHh4eHgwMDAweHh4eMzMzMyHh4eHAwMDA4eHh4fMzMzMeHh4eDAwMDB4eHh4zMzMzIeHh4c=',
  'AwADAAGAAYAAwADAAGAAYAAwADAAGAAYAAwADAAGAAYAAwADgAGAAcAAwABgAGAAMAAwABgAGAAMAAwABgAGAAMAAwABgAGAAMAAwABgAGAAMAAwABgAGAAMAAwABgAGAAMAA4ABgAHAAMAAYABgADAAMAAYABgADAAMAAYABgA=',
  'AwAAAwEAgIEAAMDAAABgYAAAMDAAABgYAAAMDAAABgYAAAMDAICBAQDAwAAAYGAAADAwAAAYGAAADAwAAAYGAAADAwCAgQEAwMAAAGBgAAAwMAAAGBgAAAwMAAAGBgAAAwMAAIEBAIDAAADAYAAAYDAAADAYAAAYDAAADAYAAAY=',
  'AwMDA4GBgYHAwMDAYGBgYDAwMDAYABgADAAMAAYABgADAAMAAYABgADAAMAAYABgADAAMBgYGBgMDAwMBgYGBgMDAwOBgYGBwMDAwGBgYGAwMDAwGAAYAAwADAAGAAYAAwADAAGAAYAAwADAAGAAYAAwADAYGBgYDAwMDAYGBgY=',
  'AwADAAeAB4AMwAzAGGAYYDAwMDBgGGAYwAzADIAHgAcAAwADgAeAB8AMwAxgGGAYMDAwMBhgGGAMwAzAB4AHgAMAAwAHgAeADMAMwBhgGGAwMDAwYBhgGMAMwAyAB4AHAAMAA4AHgAfADMAMYBhgGDAwMDAYYBhgDMAMwAeAB4A=',
  'AAADAACAAYAAwADAAGAAYCAwIDBgGGAYwAzADIAHgAcAAwADgAeAB8AMwAxgGGAYMBAwEBgAGAAMAAwABgAGAAMAAwABgAGAAMAAwABgAGAgMCAwYBhgGMAMwAyAB4AHAAMAA4AHgAfADMAMYBhgGDAQMBAYABgADAAMAAcABgA=',
  'AAMDA4CBgQHAwMAAYGBgADAwMAAYGBgADAwMAAYGBgADAwMAgYEBgMDAAMBgYABgMDAAMBgYABgMDAAMBgYABgMDAAOBAYCBwADAwGAAYGAwADAwGAAYGAwADAwGAAYGAwADAwGAgYEAwMDAAGBgYAAwMDAAGBgYAAwMDAAGBgY=',
  '/P8DAAAAAAAAAAAAAAAAAP//AAAAAAAAAAAAAAAAAAAA//8AAAAAAAAAAAAAAAAA//8AAAAAAAAAAAAAAAAAAAD8/wMAAAAAAAAAAAAAAAD/AAD/AAAAAAAAAAAAAAAA//8AAAAAAAAAAAAAAAAAAADA/z8AAAAAAAAAAAAAAAA=',
  'A4ADAAGAAYABwADAAeAAYAGwgP8AmIAYAIyADID/gAaAA4ADgAGAAcAAwADgAOAAsPD/AJgQGACMEAwA/xAG+AMQAwgBkAGIANAAyABwAGgAMAA4ABgAGAAcAAwAFgAOABMAC4ARgAnAEMAIYJD/D/+fMAAZgBgADYAMAAeABgA=',
  'AAMDA4CBgQHAwMAAYGBgADAwMAAYABgADAAMAAYABgADAAMAAYABgADAAMAAYABgADAAMBgYABgMDAAMBgYABgMDAAOBAYCBwADAwGAAYGAwADAwGAAYAAwADAAGAAYAAwADAAGAAYAAwADAAGAAYAAwMDAAGBgYAAwMDAAGBgY=',
  'gIEBAMDAAABgYAAAMDAAABgAABgMAAAMBgAABgMAAAMAgIEBAMDAAABgYAAAMDAAGBgAAAwMAAAGBgAAAwMAAAEAgIEAAMDAAABgYAAAMDAAGBgAAAwMAAAGBgAAAwMAgQEAgMAAAMBgAABgMAAAMAAAGBgAAAwMAAAGBgAAAwM=',
  'AAAAAAAAAAAAwA8AAHj4A4A/MAbgGBh8/wwMzIEHBoYDAwMDhoGBB8zAwAx4YGAYMDAwMBgYeGAMDMzABwaGgQMDAwOBgQeGwMAMzGBgGHgwMDAwGHhgGAzMwAyGh4EH8z8DAx3gh4EHAPzAAAB4eAAAwA8AAAAAAAAAAAAAAAA=',
  'EKQgBAAAAECAIAgICECAAAAQAAABgAQAQAAgAgAAAEBAAQAABEAKAAAFABAIACQBgAAAAAACAAiAICFACAIAAAAAAAQAEISAQAAIAAAIAAACICgIQAAAAAAkAAAAgIAAESBACAAAAQCEgABBCAgQAAAAAAAAIARKRASAAAAAAAA=',
  'VVVVVQAAAACqqqqqAAAAAFVVVVUAAAAAqqqqqgAAAABVVVVVAAAAAKqqqqoAAAAAVVVVVQAAAACqqqqqAAAAAFVVVVUAAAAAqqqqqgAAAABVVVVVAAAAAKqqqqoAAAAAVVVVVQAAAACqqqqqAAAAAFVVVVUAAAAAqqqqqgAAAAA='
]; })();
  Body.prototype.applyFill = function (r, fp) {
    const f = fp.f, extra = [];
    for (const m of r.meshes) {
      if (f.filled === false) m.visibility = 0;          // not drawn but still picked, as X_ITE 16.6.0 does
      if (f.hatched !== false) {
        const SZ = 32, dt = new BABYLON.DynamicTexture('hatch-' + fp.id, { width: SZ, height: SZ }, this.scene, true), c = dt.getContext(), col = f.hatchColor || [1, 1, 1];
        const style = Math.max(1, Math.min(19, f.hatchStyle | 0)), bits = Uint8Array.from(atob(R.bridge.HATCH[style - 1]), (ch) => ch.charCodeAt(0));   // the 19 patterns of 19775-1 FillProperties, 32 x 32, one bit per pixel
        const id = c.createImageData(SZ, SZ); for (let k = 0; k < SZ * SZ; k++) if (bits[k >> 3] >> (k & 7) & 1) { id.data[k * 4] = Math.round(col[0] * 255); id.data[k * 4 + 1] = Math.round(col[1] * 255); id.data[k * 4 + 2] = Math.round(col[2] * 255); id.data[k * 4 + 3] = 255; }
        c.putImageData(id, 0, 0); dt.hasAlpha = true; dt.update(); dt.updateSamplingMode(BABYLON.Texture.NEAREST_NEAREST); dt.wrapU = dt.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
        // screen space, one texel per pixel like X_ITE 16.6.0 (Hatch.glsl: texture(hatch, fragCoord / 32 with the row flipped)): a ShaderMaterial that reads the fragment position
        const ss = BABYLON.ShaderStore.ShadersStoreWGSL;
        ss['hatchVertexShader'] = 'attribute position: vec3f;\nuniform worldViewProjection: mat4x4f;\n@vertex\nfn main(input: VertexInputs) -> FragmentInputs { vertexOutputs.position = uniforms.worldViewProjection * vec4f(vertexInputs.position, 1.0); }';
        ss['hatchFragmentShader'] = 'var tex0Sampler: sampler;\nvar tex0: texture_2d<f32>;\n@fragment\nfn main(input: FragmentInputs) -> FragmentOutputs { let t = fragmentInputs.position.xy / 32.0; let c = textureSample(tex0, tex0Sampler, vec2f(t.x, t.y)); fragmentOutputs.color = vec4f(c.rgb, c.a); }';
        const o = m.clone(m.name + '-hatch'); o.parent = m.parent; o.isPickable = false;
        const hm = new BABYLON.ShaderMaterial('hatchmat-' + fp.id, this.scene, { vertex: 'hatch', fragment: 'hatch' }, { attributes: ['position'], uniforms: ['worldViewProjection'], samplers: ['tex0'], shaderLanguage: BABYLON.ShaderLanguage.WGSL, needAlphaBlending: true });
        hm.setTexture('tex0', dt); hm.alphaMode = BABYLON.Engine.ALPHA_COMBINE; hm.backFaceCulling = false; hm.zOffset = -2; hm.disableDepthWrite = true;
        o.material = hm; o.metadata = { hatch: true }; o.isVisible = true; o.visibility = 1; extra.push(o);
      }
    }
    r.hatch = extra;
  };
}

/* FogCoordinate: a shape whose geometry has a fogCoord gets its fog overlay (BR.fog.coord) */
{
  const _bs = Body.prototype.buildShape;
  Body.prototype.buildShape = function (n, parent, chain) { const r = _bs.call(this, n, parent, chain); BR.fog.coord(this, n, r); return r; };
}

{ // a rebuilt Shape also drops its hatch overlay meshes
  const _rb = Body.prototype.rebuildShapeIn;
  Body.prototype.rebuildShapeIn = function (r) { (r.hatch || []).forEach((m) => m.dispose(false, true)); r.hatch = []; return _rb.call(this, r); };
}

/* OrthoViewpoint: the camera goes orthographic while one is bound. The pose gets an `ortho` record ({ f: fieldOfView, near, far, scale }), applyCamera sets the Babylon camera's mode and its
   left/right/top/bottom from it, and the user's zoom changes the record's scale (moving along the view axis changes nothing in an orthographic view). */
{
  const B = Body.prototype, ORTHO = (v) => v && v.type === 'OrthoViewpoint';
  const _pose = B.vpPose;
  B.vpPose = function (vp) { const p = _pose.call(this, vp); if (ORTHO(vp)) { p.fov = 0.7854; p.ortho = { f: Array.from(vp.f.fieldOfView), near: vp.f.nearDistance, far: vp.f.farDistance, scale: 1 }; } return p; };
  const _bind = B.bindViewpoint;
  B.bindViewpoint = function (vp, on) {
    const prev = this.bound; _bind.call(this, vp, on);
    if (on && (ORTHO(vp) || ORTHO(prev))) { this.tr = null; this.pose = this.vpPose(vp); this.started = true; this.applyCamera(); }
  };
  const _apply = B.applyCamera;
  B.applyCamera = function () {
    _apply.call(this);
    const c = this.cam, o = this.pose && this.pose.ortho, C = BABYLON.Camera;
    if (!o) { if (c.mode !== C.PERSPECTIVE_CAMERA) c.mode = C.PERSPECTIVE_CAMERA; return; }
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1, ratio = (w * c.viewport.width) / (h * c.viewport.height), f = o.f, s = o.scale || 1;
    const x0 = (f[0] ?? -1) * s, y0 = (f[1] ?? -1) * s, x1 = (f[2] ?? 1) * s, y1 = (f[3] ?? 1) * s, sx = x1 - x0, sy = y1 - y0;
    c.mode = C.ORTHOGRAPHIC_CAMERA;
    if (ratio > sx / sy) { const cx = (x0 + x1) / 2, hw = sy * ratio / 2; c.orthoLeft = cx - hw; c.orthoRight = cx + hw; c.orthoBottom = y0; c.orthoTop = y1; }
    else { const cy = (y0 + y1) / 2, hh = sx / ratio / 2; c.orthoLeft = x0; c.orthoRight = x1; c.orthoBottom = cy - hh; c.orthoTop = cy + hh; }
    c.minZ = o.near > 0 ? o.near : 0.1; c.maxZ = o.far > 0 ? o.far : 1e4;
  };
  const _zoom = B.zoom;
  B.zoom = function (k) { const o = this.pose && this.pose.ortho; if (!o) return _zoom.call(this, k); o.scale = Math.min(50, Math.max(0.02, (o.scale || 1) * k)); this.applyCamera(); };
  const _pan = B.pan;
  B.pan = function (dx, dy) {
    const p = this.pose, c = this.cam, o = p && p.ortho; if (!o) return _pan.call(this, dx, dy);
    const u = (c.orthoTop - c.orthoBottom) / (this.canvas.clientHeight || 1), up = R.quat.rotate(p.q, [0, 1, 0]), right = R.quat.rotate(p.q, [1, 0, 0]);
    const t = R.v3.add(R.v3.scale(right, -dx * u), R.v3.scale(up, dy * u)); p.pos = R.v3.add(p.pos, t); p.center = R.v3.add(p.center, t); this.applyCamera();
  };
  const _sw = B.setWorld;
  B.setWorld = function (...a) {          // an OrthoViewpoint that comes first in the file is bound at load (the stock body binds nothing at load; a first Viewpoint stays as it was)
    const r = _sw.apply(this, a), w = this.world, first = w && w.nodes.find((n) => n.type === 'Viewpoint' || n.type === 'OrthoViewpoint');
    if (ORTHO(first)) this.bindViewpoint(first, true);
    return r;
  };
}

/* the page's viewpoint list: body.viewpointList() -> [{ node, path, text }] for the loaded world, with the viewer where the camera is (ViewpointGroup proximity) */
Body.prototype.viewpointList = function () { return this.world ? R.bridge.viewpoints(this.world, this.pose ? this.pose.pos : null) : []; };

/* Layers: a world that goes away takes its layer cameras with it */
{
  const _cw = Body.prototype.clearWorld;
  Body.prototype.clearWorld = function () { BR.wvp.drop(this); if (this._layers) { for (const it of this._layers.items) if (it) it.cam.dispose(); this._layers = null; this.scene.activeCameras = []; } return _cw.call(this); };
}

/* Textures that are not a plain picture. PixelTexture (2D) and PixelTexture3D / ComposedTexture3D (their first slice, since the geometry has 2D texture coordinates only) are drawn as pictures; an
   ImageCubeMapTexture or GeneratedCubeMapTexture on an Appearance makes the Shape an environment mirror: the cube sampled with the reflection of the view (Babylon reflectionTexture in cube mode). */
{
  const CUBE = { ImageCubeMapTexture: 1, GeneratedCubeMapTexture: 1 };
  const _t = Body.prototype.tex;
  Body.prototype.tex = function (node) {
    if (node) {
      if (CUBE[node.type]) return null;                 // never a flat picture
      if (node.type === 'PixelTexture' || node.type === 'PixelTexture3D') { let t = this.texCache.get(node.id); if (!t) { t = BR.tex3.make(this, node); this.texCache.set(node.id, t); } return t; }
      if (node.type === 'ComposedTexture3D') { const first = (node.f.texture || [])[0]; if (!first) return null; const t = this.tex(first); if (t && t.updateSamplingMode) t.updateSamplingMode(BABYLON.Texture.NEAREST_SAMPLINGMODE); return t; }   // a volume is read without smoothing, as X_ITE does

    }
    return _t.call(this, node);
  };
  const _mf = Body.prototype.materialsFor;
  Body.prototype.materialsFor = function (shape, g, app) {
    const t = app && app.f.texture;
    if (t && CUBE[t.type] && !(app.f.material && app.f.material.type === 'TwoSidedMaterial') && g.type !== 'Text') {
      const mat = app.f.material && app.f.material.type === 'Material' ? app.f.material : null;
      return [{ kind: 'cube', mat, tex: t, deps: [t, mat].filter(Boolean) }];
    }
    return _mf.call(this, shape, g, app);
  };
  const _mm = Body.prototype.makeMaterial;
  Body.prototype.makeMaterial = function (shape, g, spec, mesh) {
    if (spec.kind !== 'cube') return _mm.call(this, shape, g, spec, mesh);
    const m = new BABYLON.StandardMaterial('cube-' + shape.id, this.scene);
    m.specularColor.set(0, 0, 0); m.backFaceCulling = false;
    if (spec.mat) this.refreshPhong(m, spec.mat); else { m.disableLighting = true; m.diffuseColor.set(0, 0, 0); m.emissiveColor.set(0, 0, 0); }
    BR.cube.apply(this, m, spec.tex, mesh);
    if (!this._gcmHook) { this._gcmHook = true; this.scene.onBeforeRenderObservable.add(() => BR.cube.generatedFrame(this)); }
    return m;
  };
  const _cw2 = Body.prototype.clearWorld;
  Body.prototype.clearWorld = function () {
    if (this._gcm) { for (const e of this._gcm) { try { e.probe.dispose(); } catch (x) { /* already gone */ } } this._gcm.clear(); }
    for (const [k, e] of this.texCache) if (typeof k === 'string' && k.startsWith('cube:') && e.tex && !e.probe) { try { e.tex.dispose(); } catch (x) { /* already gone */ } }
    return _cw2.call(this);
  };
}

/* Headlight (Navigation, 19775-1 section 21.4.1): NavigationInfo.headlight (default TRUE, also when the world has no NavigationInfo) is a directional light that points where the camera
   looks, white, intensity 1, no ambient term. The stock body had none, so a Material shape in a world without a light was drawn black. The first NavigationInfo of the world decides
   (the bind stack of NavigationInfo is not kept by the body); a page that sets R.bridge.headlight = false keeps the older unlit look. */
R.bridge.headlight = (body) => {
  if (body._head) { body.scene.onBeforeRenderObservable.remove(body._headObs); try { body._head.dispose(); } catch (e) { /* already gone with the scene */ } body._head = null; }
  if (R.bridge.headlight.off || !body.world) return;
  const ni = body.world.nodes.find((x) => x.type === 'NavigationInfo'), l = new BABYLON.DirectionalLight('x3d-headlight', new BABYLON.Vector3(0, 0, -1), body.scene);
  l.diffuse = new BABYLON.Color3(1, 1, 1); l.specular = new BABYLON.Color3(1, 1, 1); l.intensity = 1; l.setEnabled(!ni || ni.f.headlight !== false);
  body._headObs = body.scene.onBeforeRenderObservable.add(() => { l.direction.copyFrom(body.cam.getForwardRay(1).direction); });
  body._head = l; body._headNode = ni;
};
{
  const _sw = Body.prototype.setWorld;
  Body.prototype.setWorld = function (...a) {
    for (const l of this._x3dLights || []) { try { l.dispose(); } catch (e) { /* gone with the scene */ } }
    this._x3dLights = [];
    const r = _sw.apply(this, a); R.bridge.headlight(this);
    this.scene.materials.forEach((m) => { if (m.maxSimultaneousLights !== undefined) m.maxSimultaneousLights = 8; });
    if (R.bridge.light) R.bridge.light.scope(this);
    return r;
  };
  const _ch = Body.prototype.changed;
  Body.prototype.changed = function (node, field) {
    if (node.type === 'NavigationInfo' && field === 'headlight' && this._head && node === this._headNode) this._head.setEnabled(node.f.headlight !== false);
    return _ch.call(this, node, field);
  };
  const _cw = Body.prototype.clearWorld;
  Body.prototype.clearWorld = function () { if (this._head) { this.scene.onBeforeRenderObservable.remove(this._headObs); try { this._head.dispose(); } catch (e) { /* gone with the scene */ } this._head = null; } return _cw.call(this); };
}

/* Material + texture (19775-1 17.2.2, 17.2.3). The stock body drew a picture only on shapes without a Material (unlit) or through a PhysicalMaterial; a plain Material shape ignored its texture.
   Now the Material's StandardMaterial takes the Appearance texture as its diffuse picture, multiplied with diffuseColor (X3D 4.0 and X_ITE 16.6.0: a white image leaves the colour, measured), the headlight and any other
   light shade it, emissiveColor is added. A TextureTransform (also each stage of a MultiTextureTransform on its own MultiTexture, done in the canvas) becomes the texture's matrix. The image's own alpha makes the shape see-through
   (PNG, WebP, GIF decoded once; a PixelTexture by its component count), as X_ITE does. */
{
  const _mm = Body.prototype.makeMaterial;
  const alphaOn = (m, t) => { t.hasAlpha = true; m.useAlphaFromDiffuseTexture = true; m.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND; m.disableDepthWrite = false; };
  const alphaOf = (body, node, m, t) => {     // an image file is probed once for a channel that is not all 255; a pixel texture is known by its component count
    if (node._alphaProbe === undefined) {
      if (node.type === 'PixelTexture') { const c = (node.f.image || [0, 0, 0])[2]; node._alphaProbe = c === 2 || c === 4; }
      else {
        const u = node.f.url && node.f.url[0]; node._alphaProbe = false;
        if (u && /\.(png|webp|gif|avif)(\?|$)/i.test(u)) {
          const im = new Image(); im.crossOrigin = 'anonymous';
          im.onload = () => { try { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] < 255) { node._alphaProbe = true; break; } if (node._alphaProbe) for (const mm of body.meshesOf.get(node.id) || []) if (mm.material && mm.material._x3dTex) alphaOn(mm.material, t); } catch (e) { /* tainted or unreadable: stays opaque */ } };
          im.src = body.resolve(u, body.baseUrl);
        }
      }
    }
    return node._alphaProbe;
  };
  const apply = (body, m, tn, shape) => {
    const t = body.tex(tn); if (!t) return;
    m.diffuseTexture = t; m._x3dTex = true;
    if (alphaOf(body, tn, m, t)) alphaOn(m, t); else { t.hasAlpha = false; m.useAlphaFromDiffuseTexture = false; }
    const app = shape.f.appearance, tt = app && app.f.textureTransform;
    if (tt && tt.type === 'TextureTransform' && tn.type !== 'MultiTexture') {
      const a = R.bridge.ttMatrix(tt); const M = BABYLON.Matrix.FromArray([a[0], a[1], 0, 0, a[2], a[3], 0, 0, 0, 0, 1, 0, a[4], a[5], 0, 1]);
      t.getTextureMatrix = () => M;
      (body._ttUsers ||= new Map()).set(tt.id, tt);
    }
  };
  Body.prototype.makeMaterial = function (shape, g, spec, mesh) {
    const m = _mm.call(this, shape, g, spec, mesh);
    if ((spec.kind === 'phong') && m instanceof BABYLON.StandardMaterial && g.type !== 'Text' && g.type !== 'IndexedLineSet') {   // a Color node replaces diffuseColor (19775-1 17.2.2.1), Babylon multiplies the two: the colours are the whole diffuse
      let d = null; try { d = this.geometryData(g); } catch (e) { /* geometry without vertex data */ }
      if (d && d.col) { m._vcol = true; m.diffuseColor.set(1, 1, 1); }
    }
    if ((spec.kind === 'phong') && m instanceof BABYLON.StandardMaterial) { const a = shape.f.appearance, tn = a && a.f.texture; if (tn && g.type !== 'Text') { apply(this, m, tn, shape); const l = this.meshesOf.get(tn.id) || []; if (mesh) { l.push(mesh); this.meshesOf.set(tn.id, l); } } }
    return m;
  };
  const _rp = Body.prototype.refreshPhong;
  Body.prototype.refreshPhong = function (m, mat) {
    const r = _rp.call(this, m, mat); if (m._vcol) m.diffuseColor.set(1, 1, 1);
    const f = mat.f;   // Phong specular (19775-1 17.2.2.4): specularColor * (N . H) ^ (shininess * 128); the stock body drew none
    const sc = f.specularColor, sh = f.shininess;
    if (sc) { m.specularColor.set(sc[0], sc[1], sc[2]); m.specularPower = Math.max(1, (sh === undefined ? 0.2 : sh) * 128); }
    const ai = f.ambientIntensity === undefined ? 0.2 : f.ambientIntensity, dc = m._vcol ? [1, 1, 1] : f.diffuseColor; m.ambientColor.set(ai * dc[0], ai * dc[1], ai * dc[2]);   // times the scene ambient colour (the lights' ambientIntensity)
    return r;
  };
  const _ch = Body.prototype.changed;
  Body.prototype.changed = function (node, field) {
    if (node.type === 'TextureTransform') { for (const r of Array.from(this.rec.values())) { const a = r.node && r.node.type === 'Shape' && r.node.f.appearance; if (a && a.f.textureTransform === node && r.tn) this.rebuildShapeIn(r); } return; }
    return _ch.call(this, node, field);
  };
}

/* PhysicalMaterial side orientation. The stock body gives every PBRMaterial CounterClockWise (right: data geometry is wound counter-clockwise), but Babylon's own Box, Sphere, Cylinder and Cone are wound
   the other way in this right-handed scene (the Phong path already knows: refreshed above by geometryData). On a primitive the PBR material then treated the outside of a closed shape as its back:
   solid shapes drew their inside, and the normal pointed away from the light, so a PhysicalMaterial under a DirectionalLight came out black (oracle probe: 0 of 255, X_ITE 110; with the orientation of the
   Phong path 124). A primitive takes ClockWise, data geometry stays CounterClockWise. */
{
  const _mm = Body.prototype.makeMaterial;
  Body.prototype.makeMaterial = function (shape, g, spec, mesh) {
    const m = _mm.call(this, shape, g, spec, mesh);
    if (spec.kind === 'pbr' && m instanceof BABYLON.PBRMaterial && this.opts.ccw !== false) {
      let gd = null; try { gd = this.geometryData(g); } catch (e) { /* a primitive has no vertex data */ }
      m.sideOrientation = gd && gd.pos ? BABYLON.Material.CounterClockWiseSideOrientation : BABYLON.Material.ClockWiseSideOrientation;
    }
    return m;
  };
}

/* PixelTexture (2D). The stock body reads a texture's url only, so a PixelTexture drew as nothing (white). Its image field is [width, height, components, pixel...] (one integer per pixel,
   components 1 grey, 2 grey + alpha, 3 RGB, 4 RGBA, the first row at the bottom of the picture): a RawTexture with the nearest texel, as X_ITE draws it (sharp blocks). Found by the render oracle (lit_texture_pixel). */
{
  const _tex = Body.prototype.tex;
  Body.prototype.tex = function (texNode) {
    if (!texNode || texNode.type !== 'PixelTexture') return _tex.call(this, texNode);
    const hit = this.texCache.get(texNode.id); if (hit) return hit;
    const im = texNode.f.image || [], w = im[0], h = im[1], c = im[2];
    if (!(w > 0 && h > 0 && c >= 1 && c <= 4) || im.length < 3 + w * h) return null;
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const p = im[3 + i] >>> 0; let r, g, b, a = 255;
      if (c === 1) r = g = b = p & 255; else if (c === 2) { r = g = b = (p >>> 8) & 255; a = p & 255; } else if (c === 3) { r = (p >>> 16) & 255; g = (p >>> 8) & 255; b = p & 255; } else { r = (p >>> 24) & 255; g = (p >>> 16) & 255; b = (p >>> 8) & 255; a = p & 255; }
      rgba.set([r, g, b, a], i * 4);
    }
    /* invertY false: the rows are already bottom first, which is what Babylon's v = 0 reads. With invertY true (as before) every PixelTexture was mirrored top to bottom; specs whose
       pictures are symmetric in t did not see it, GeoElevationGrid and TextureProjector did (found when the WebGL2 lane made the projector visible) */
    const t = BABYLON.RawTexture.CreateRGBATexture(rgba, w, h, this.scene, false, false, BABYLON.Texture.NEAREST_SAMPLINGMODE);
    t.hasAlpha = c === 2 || c === 4;
    if (texNode.f.repeatS === false) t.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE; else t.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
    if (texNode.f.repeatT === false) t.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE; else t.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
    this.texCache.set(texNode.id, t);
    return t;
  };
}

/* UnlitMaterial without a texture (19775-1 4.0 17.2.2): no lighting, the shape is drawn in emissiveColor (default 1 1 1) with 1 - transparency. The stock body looked at the Material type for Material and
   PhysicalMaterial only, so an UnlitMaterial became "no Material": white, whatever its colour (oracle: exp2_a_unlit_default, emissive 0.5 drew 255 where X_ITE draws 128). A texture on an UnlitMaterial
   keeps the stock textured-unlit look (the picture alone; the emissiveColor tint of the picture is not applied). */
{
  const _mf = Body.prototype.materialsFor;
  Body.prototype.materialsFor = function (shape, g, app) {
    const mat = app && app.f.material;
    if (mat && mat.type === 'UnlitMaterial' && !(app.f.texture || mat.f.emissiveTexture) && !['Text', 'IndexedLineSet'].includes(g.type)) return [{ kind: 'unlitm', mat, deps: [mat] }];
    return _mf.call(this, shape, g, app);
  };
  const _mm = Body.prototype.makeMaterial;
  Body.prototype.makeMaterial = function (shape, g, spec, mesh) {
    if (spec.kind !== 'unlitm') return _mm.call(this, shape, g, spec, mesh);
    const m = new BABYLON.StandardMaterial('unlitm-' + (spec.mat.def || shape.id), this.scene);
    let gd = null; try { gd = this.geometryData(g); } catch (e) { /* a primitive has no vertex data */ }
    m.disableLighting = true; m.diffuseColor.set(0, 0, 0); m.specularColor.set(0, 0, 0);
    m.backFaceCulling = g.f.solid === true; m.twoSidedLighting = this.opts.twoSided !== false;
    m.sideOrientation = gd && gd.pos ? BABYLON.Material.CounterClockWiseSideOrientation : BABYLON.Material.ClockWiseSideOrientation;
    BR.unlit(m, spec.mat); return m;
  };
  BR.unlit = (m, mat) => {
    const e = mat.f.emissiveColor || [1, 1, 1]; m.emissiveColor.set(e[0], e[1], e[2]); m.alpha = 1 - (mat.f.transparency || 0);
    if (m.alpha < 0.999) { m.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND; m.disableDepthWrite = true; }
  };
  const _ch = Body.prototype.changed;
  Body.prototype.changed = function (node, field) {
    if (node.type === 'UnlitMaterial') { for (const mesh of this.meshesOf.get(node.id) || []) if (mesh.material instanceof BABYLON.StandardMaterial && mesh.material.disableLighting) BR.unlit(mesh.material, node); return; }
    return _ch.call(this, node, field);
  };
}

/* The first Viewpoint of a world is bound at load (19775-1 23.4.1: the first Viewpoint node found in the file). The stock body kept its default pose (0 0 10) and bound nothing until a script or a
   ViewpointGroup asked, so a world whose Viewpoint is at z = 12 was drawn from z = 10. An OrthoViewpoint that comes first is bound by its own code above. R.bridge.bindFirstViewpoint = false keeps the
   older behaviour for a page built against it. */
{
  const _sw = Body.prototype.setWorld;
  Body.prototype.setWorld = function (...a) {
    const r = _sw.apply(this, a), w = this.world;
    if (w && w.nodes.some((n) => n.type === 'Fog')) BR.fog.reg(this);   // a world with a Fog and no LocalFog never started the per-frame fog code: the Fog was read and never drawn (oracle: lit_fog_linear)
    if (R.bridge.bindFirstViewpoint !== false && w) { const first = w.nodes.find((n) => n.type === 'Viewpoint' || n.type === 'OrthoViewpoint'); if (first && first.type === 'Viewpoint' && !first.f.isBound) { this.started = false; this.bindViewpoint(first, true); } }
    return r;
  };
}

/* ColorRGBA on the geometry sets: the alpha of the vertex colours becomes Babylon vertex alpha (the mesh is blended, sorted with the other transparent shapes), times 1 - the Material's transparency. */
{
  const _bg = Body.prototype.babylonGeometry;
  Body.prototype.babylonGeometry = function (g, wantColor) {
    const geo = _bg.call(this, g, wantColor), d = this.geometryData(g);
    if (d && d.alpha && d.col) { const rgba = geo.getVerticesData(BABYLON.VertexBuffer.ColorKind); if (rgba) { const c = Float32Array.from(rgba); for (let i = 0; i < d.alpha.length; i++) c[i * 4 + 3] = d.alpha[i]; geo.setVerticesData(BABYLON.VertexBuffer.ColorKind, c, true, 4); } }
    return geo;
  };
  const _mk = Body.prototype.makeMesh;
  Body.prototype.makeMesh = function (shape, g, spec, pass) {
    const mesh = _mk.call(this, shape, g, spec, pass);
    if (mesh && spec.kind === 'phong') { let d = null; try { d = this.geometryData(g); } catch (e) { /* no vertex data */ } if (d && d.alpha) { mesh.hasVertexAlpha = true; if (mesh.material) { mesh.material.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND; mesh.material.disableDepthWrite = true; } mesh.alphaIndex = 1; } }
    return mesh;
  };
}

/* Line quality. The stock ribbon (the screen-width line behind IndexedLineSet, LineSet, Arc2D, Circle2D, Polyline2D) is a quad exactly widthPx wide with no edge, so a 1 px line missed pixel
   centres and drew as dashes on the CPU rasteriser. This version widens the quad by one pixel each side and fades the coverage over the outer pixel (distance to the line centre against half
   the width, in pixels), which is what the MSAA lines of X_ITE show; width, colour, tint and alpha are the stock uniforms, so every existing caller keeps working. The shader sources are swapped
   in under the stock names (the stock makeRibbon writes them on every call, the accessor below ignores that write). */
{
  const VS = `
attribute position: vec3f;
attribute other: vec3f;
attribute color: vec4f;
attribute uv: vec2f;
uniform worldViewProjection: mat4x4f;
uniform viewport: vec2f;
uniform widthPx: f32;
uniform tint: vec3f;
varying vC: vec4f;
varying vEdge: f32;
varying vHalf: f32;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let a = uniforms.worldViewProjection * vec4f(vertexInputs.position, 1.0);
  let b = uniforms.worldViewProjection * vec4f(vertexInputs.other, 1.0);
  let sa = a.xy / a.w * uniforms.viewport * 0.5;
  let sb = b.xy / max(b.w, 1e-5) * uniforms.viewport * 0.5;
  var dir = sb - sa;
  let l = length(dir);
  dir = select(vec2f(1.0, 0.0), dir / l, l > 1e-6);
  let nrm = vec2f(-dir.y, dir.x);
  let half = max(uniforms.widthPx, 1.0) * 0.5;
  let reach = half + 1.0;
  let off = nrm * vertexInputs.uv.y * reach * 2.0 / uniforms.viewport;
  vertexOutputs.position = vec4f(a.xy + off * a.w, a.z, a.w);
  vertexOutputs.vC = vec4f(vertexInputs.color.rgb * uniforms.tint, vertexInputs.color.a);
  vertexOutputs.vEdge = vertexInputs.uv.y * reach;
  vertexOutputs.vHalf = half;
}`;
  const FS = `
uniform alpha: f32;
varying vC: vec4f;
varying vEdge: f32;
varying vHalf: f32;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let cover = clamp(fragmentInputs.vHalf + 0.5 - abs(fragmentInputs.vEdge), 0.0, 1.0);
  fragmentOutputs.color = vec4f(fragmentInputs.vC.rgb, uniforms.alpha * cover);
}`;
  const store = BABYLON.ShaderStore.ShadersStoreWGSL;
  for (const [k, src] of [['ribbonVertexShader', VS], ['ribbonFragmentShader', FS]]) Object.defineProperty(store, k, { get: () => src, set: () => {}, configurable: true, enumerable: true });
}

/* Particle systems are not meshes: a world that goes away takes its Babylon particle systems and dot observers with it. */
{
  const _cw = Body.prototype.clearWorld;
  Body.prototype.clearWorld = function () {
    for (const r of this.rec.values()) if (r.dotObs) this.scene.onBeforeRenderObservable.remove(r.dotObs);
    this.scene.particleSystems.slice().forEach((p) => p.dispose());
    return _cw.call(this);
  };
}

/* Volume textures (Texturing3D): a PixelTexture3D, ComposedTexture3D or ImageTexture3D on an Appearance is a Babylon RawTexture3D sampled by (s, t, r) from the geometry's 3D or 4D texture
   coordinates (TextureCoordinate3D, TextureCoordinate4D), moved by a TextureTransform3D / TextureTransformMatrix3D. Without texture coordinates the box of the geometry maps to the volume (the longest
   side is s, then t, then r, all divided by the longest side, 19775-1 18.2.2). 2D coordinates read the volume at r = 0, as before. The shader is a WGSL ShaderMaterial: texel times diffuseColor shaded by
   the headlight (N dot view axis, two sided), plus emissiveColor; alpha from the voxel and Material transparency. Other lights do not reach it (gap). */
{
  const VS = `
attribute position: vec3f;
attribute normal: vec3f;
attribute uv: vec2f;
attribute uv2: vec2f;
uniform worldViewProjection: mat4x4f;
uniform worldView: mat4x4f;
varying vN: vec3f;
varying vW: vec4f;
varying vP: vec3f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  vertexOutputs.position = uniforms.worldViewProjection * vec4f(vertexInputs.position, 1.0);
  vertexOutputs.vP = (uniforms.worldView * vec4f(vertexInputs.position, 1.0)).xyz;
  vertexOutputs.vN = (uniforms.worldView * vec4f(vertexInputs.normal, 0.0)).xyz;
  vertexOutputs.vW = vec4f(vertexInputs.uv, vertexInputs.uv2);
}`;
  const FS = `
var volSampler: sampler;
var vol: texture_3d<f32>;
uniform texMat: mat4x4f;
uniform diffuse: vec3f;
uniform emissive: vec3f;
uniform alpha: f32;
uniform headlight: f32;
uniform head: f32;
uniform l0: vec4f;
uniform l1: vec4f;
uniform l2: vec4f;
uniform l3: vec4f;
uniform c0: vec3f;
uniform c1: vec3f;
uniform c2: vec3f;
uniform c3: vec3f;
uniform flipT: f32;
varying vN: vec3f;
varying vW: vec4f;
varying vP: vec3f;
fn lightTerm(n: vec3f, p: vec3f, l: vec4f, c: vec3f) -> vec3f {
  if (l.w < 0.5) { return vec3f(0.0); }
  let L = select(normalize(l.xyz - p), normalize(l.xyz), l.w < 1.5);
  return c * max(dot(n, L), 0.0);
}
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let q = select(1.0, fragmentInputs.vW.w, abs(fragmentInputs.vW.w) > 1e-6);
  let tt = select(fragmentInputs.vW.y, 1.0 - fragmentInputs.vW.y, uniforms.flipT > 0.5);
  let p = (uniforms.texMat * vec4f(fragmentInputs.vW.x / q, tt / q, fragmentInputs.vW.z / q, 1.0)).xyz;
  let t = textureSample(vol, volSampler, p);
  let n = normalize(fragmentInputs.vN);
  let nf = select(-n, n, dot(n, -fragmentInputs.vP) >= 0.0);   // the side that faces the viewer lights (one-sided terms, two-sided surface)
  let sum = vec3f(abs(n.z) * uniforms.head) + lightTerm(nf, fragmentInputs.vP, uniforms.l0, uniforms.c0) + lightTerm(nf, fragmentInputs.vP, uniforms.l1, uniforms.c1) + lightTerm(nf, fragmentInputs.vP, uniforms.l2, uniforms.c2) + lightTerm(nf, fragmentInputs.vP, uniforms.l3, uniforms.c3);
  let lit = select(vec3f(1.0), sum, uniforms.headlight > 0.5);
  fragmentOutputs.color = vec4f(t.rgb * uniforms.diffuse * lit + uniforms.emissive, t.a * uniforms.alpha);
}`;
  BABYLON.ShaderStore.ShadersStoreWGSL['vol3dVertexShader'] = VS; BABYLON.ShaderStore.ShadersStoreWGSL['vol3dFragmentShader'] = FS;

  const upload = (body, node, entry, v) => {
    const old = entry.tex, tp = node.f.textureProperties, smooth = !!tp && /NICEST|AVG|LINEAR/i.test(String(tp.f.magnificationFilter || ''));   // 19775-1 18.4: the default filter is FASTEST (nearest), as X_ITE 16.6.0 draws a volume
    const t = new BABYLON.RawTexture3D(v ? v.rgba : new Uint8Array(4), v ? v.w : 1, v ? v.h : 1, v ? v.d : 1, BABYLON.Constants.TEXTUREFORMAT_RGBA, body.scene, false, false, smooth ? BABYLON.Texture.BILINEAR_SAMPLINGMODE : BABYLON.Texture.NEAREST_SAMPLINGMODE);
    t.wrapU = node.f.repeatS ? BABYLON.Texture.WRAP_ADDRESSMODE : BABYLON.Texture.CLAMP_ADDRESSMODE; t.wrapV = node.f.repeatT ? BABYLON.Texture.WRAP_ADDRESSMODE : BABYLON.Texture.CLAMP_ADDRESSMODE; t.wrapR = node.f.repeatR ? BABYLON.Texture.WRAP_ADDRESSMODE : BABYLON.Texture.CLAMP_ADDRESSMODE;
    entry.tex = t; entry.ready = !!v; entry.alpha = !!v && (() => { for (let i = 3; i < v.rgba.length; i += 4) if (v.rgba[i] < 255) return true; return false; })();
    for (const m of entry.mats) { m.setTexture('vol', t); m._blend = entry.alpha || m._tr; }
    if (old) setTimeout(() => { try { old.dispose(); } catch (e) { /* gone */ } }, 100);
  };
  Body.prototype.volTexture = function (node, mat) {
    const key = 'vol:' + node.id; let e = this.texCache.get(key);
    if (!e) {
      e = { tex: null, mats: new Set(), ready: false }; this.texCache.set(key, e); upload(this, node, e, null);
      BR.vol.data(this, node, (v) => { if (this.texCache.get(key) === e) upload(this, node, e, v); });
    }
    e.mats.add(mat); mat.setTexture('vol', e.tex); return e;
  };
  BR.vol.reload = (body, node) => { const e = body.texCache.get('vol:' + node.id); if (!e) return; BR.vol.data(body, node, (v) => upload(body, node, e, v)); };
  const _mf = Body.prototype.materialsFor;
  Body.prototype.materialsFor = function (shape, g, app) {
    const t = app && app.f.texture;
    if (t && BR.vol.is3D(t) && !['Text', 'IndexedLineSet'].includes(g.type) && !(R.bridge.specs.get(g.type) || {}).points && !(R.bridge.specs.get(g.type) || {}).lines) {
      const mat = app.f.material && /^(Material|PhysicalMaterial|UnlitMaterial)$/.test(app.f.material.type) ? app.f.material : null;
      return [{ kind: 'vol', mat, tex: t, tt: app.f.textureTransform, deps: [t, mat, app.f.textureTransform].filter(Boolean) }];
    }
    return _mf.call(this, shape, g, app);
  };
  const _mm = Body.prototype.makeMaterial;
  Body.prototype.makeMaterial = function (shape, g, spec, mesh) {
    if (spec.kind !== 'vol') return _mm.call(this, shape, g, spec, mesh);
    const m = new BABYLON.ShaderMaterial('vol-' + shape.id, this.scene, { vertex: 'vol3d', fragment: 'vol3d' },
      { attributes: ['position', 'normal', 'uv', 'uv2'], uniforms: ['worldViewProjection', 'worldView', 'texMat', 'diffuse', 'emissive', 'alpha', 'headlight', 'head', 'l0', 'l1', 'l2', 'l3', 'c0', 'c1', 'c2', 'c3', 'flipT'], samplers: ['vol'], shaderLanguage: BABYLON.ShaderLanguage.WGSL, needAlphaBlending: true });
    const f = spec.mat ? spec.mat.f : null, dc = f ? (f.diffuseColor || f.baseColor || f.unlitColor || [1, 1, 1]) : [1, 1, 1], ec = f && f.emissiveColor && spec.mat.type !== 'PhysicalMaterial' ? f.emissiveColor : [0, 0, 0];
    m.setVector3('diffuse', new BABYLON.Vector3(spec.mat ? dc[0] : 1, spec.mat ? dc[1] : 1, spec.mat ? dc[2] : 1)); m.setVector3('emissive', new BABYLON.Vector3(ec[0], ec[1], ec[2]));
    m.setFloat('alpha', f ? 1 - (f.transparency || 0) : 1); m.setFloat('headlight', spec.mat && spec.mat.type !== 'UnlitMaterial' ? 1 : 0);
    let gd = null; try { gd = this.geometryData(g); } catch (e) { /* a primitive has no vertex data */ }
    m.setFloat('flipT', gd && gd.pos ? 0 : 1);       // Box, Sphere and Cylinder keep Babylon's own uv, whose v runs the other way from the pixel rows of a volume
    m.setMatrix('texMat', BABYLON.Matrix.FromArray(BR.vol.matrix(spec.tt)));
    m.alphaMode = BABYLON.Engine.ALPHA_COMBINE; m.backFaceCulling = false; m._vol = true; m._tr = !!f && (f.transparency || 0) > 0; m._blend = m._tr;
    m.needAlphaBlending = () => !!m._blend;     // an opaque volume writes depth (Babylon draws a blended mesh without), so the far faces of a box do not paint over the near one
    this.volTexture(spec.tex, m);
    if (m._shaded = !!spec.mat && spec.mat.type !== 'UnlitMaterial') {   // the volume is shaded by the headlight and by up to four directional or point lights (spot lights act as point lights: no cone), in view space, refreshed every frame
      const body = this, sc = this.scene, C = [0, 0, 0, 0].map(() => new BABYLON.Vector3(0, 0, 0)), O = [0, 0, 0, 0].map(() => new BABYLON.Vector4(0, 0, 0, 0));
      m._lightObs = sc.onBeforeRenderObservable.add(() => {
        if (m.isDisposed && m.isDisposed()) return;
        const ni = body.world && body.world.nodes.find((x) => x.type === 'NavigationInfo'), V = sc.activeCamera.getViewMatrix(); m.setFloat('head', !ni || ni.f.headlight !== false ? 1 : 0);
        const ls = (body._x3dLights || []).filter((l) => l.isEnabled()).slice(0, 4);
        for (let i = 0; i < 4; i++) {
          const l = ls[i], v = O[i]; if (!l) { v.set(0, 0, 0, 0); m.setVector4('l' + i, v); m.setVector3('c' + i, C[i]); continue; }
          const col = l.diffuse, k = l.intensity;
          if (l.getClassName() === 'DirectionalLight') { const d = BABYLON.Vector3.TransformNormal(l.getShadowDirection().scale(-1), V); d.normalize(); v.set(d.x, d.y, d.z, 1); }
          else { const p = BABYLON.Vector3.TransformCoordinates(l.getAbsolutePosition(), V); v.set(p.x, p.y, p.z, 2); }
          m.setVector4('l' + i, v); m.setVector3('c' + i, C[i].set(col.r * k, col.g * k, col.b * k));
        }
      });
      m.onDisposeObservable.add(() => sc.onBeforeRenderObservable.remove(m._lightObs));
    }
    return m;
  };
  /* texture coordinates: 3D / 4D lists read with their own stride (the stock reader code reads two numbers per coordinate), default box mapping, and a second UV set for r and q */
  const _gd = Body.prototype.geometryData;
  Body.prototype.geometryData = function (g) {
    const d = _gd.call(this, g); if (!d || !d.pos) return d;
    const f = (g.__src || g).f || {}, T = f.texCoord, tcw = BR.tcWidth(T);
    if (d._uvw !== undefined || d.uvw) return d;
    const need = BR.vol && (this._volAny ||= this.world.nodes.some((x) => x.type === 'Appearance' && BR.vol.is3D(x.f.texture)));
    if (!need && tcw === 2) return d;
    const n = d.pos.length / 3, uvw = new Float32Array(n * 4), uv = new Float32Array(n * 2);
    if (tcw > 2) {
      const P = T.f.point, src = g.__src || g; let ix = null;
      if (src.type === 'IndexedFaceSet') { ix = []; const ci = f.coordIndex, TI = f.texCoordIndex && f.texCoordIndex.length ? f.texCoordIndex : ci; let face = []; const fl = () => { if (face.length >= 3) ix.push(...face); face = []; }; for (let i = 0; i < ci.length; i++) { if (ci[i] < 0) fl(); else face.push(TI[i]); } fl(); }
      for (let i = 0; i < n; i++) { const k = (ix ? ix[i] : i) * tcw; uv[i * 2] = P[k]; uv[i * 2 + 1] = P[k + 1]; uvw.set([P[k], P[k + 1], P[k + 2], tcw > 3 ? P[k + 3] : 1], i * 4); }
    } else if (!T && !(d.uv && ['Box', 'Sphere', 'Cylinder', 'Cone'].includes((g.__src || g).type)) && !(g.__src && g.__src.type !== 'IndexedFaceSet' && R.bridge.specs.get(g.__src.type))) {      // no texture coordinates: the box of the geometry
      const lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30]; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], d.pos[i * 3 + k]); hi[k] = Math.max(hi[k], d.pos[i * 3 + k]); }
      const size = [0, 1, 2].map((k) => hi[k] - lo[k]), ord = [0, 1, 2].sort((a, b) => size[b] - size[a]), L = size[ord[0]] || 1;
      for (let i = 0; i < n; i++) { const c = [0, 1, 2].map((k) => (d.pos[i * 3 + k] - lo[k]) / L); uv[i * 2] = c[ord[0]]; uv[i * 2 + 1] = c[ord[1]]; uvw.set([c[ord[0]], c[ord[1]], c[ord[2]], 1], i * 4); }
    } else if (d.uv) { for (let i = 0; i < n; i++) uvw.set([d.uv[i * 2], d.uv[i * 2 + 1], 0, 1], i * 4); }
    if (tcw > 2 || !T) d.uv = uv;
    d.uvw = uvw; d._uvw = true; return d;
  };
  const _bg = Body.prototype.babylonGeometry;
  Body.prototype.babylonGeometry = function (g, wantColor) {
    const geo = _bg.call(this, g, wantColor), d = this.geometryData(g);
    if (d && d.pos && d.idx && !d.nrm && !geo._rhn) {      // normals the stock code made with Babylon's left-handed rule point away from the front of a counter-clockwise face of this right-handed scene
      const nrm = new Float32Array(d.pos.length); BABYLON.VertexData.ComputeNormals(d.pos, d.idx, nrm, { useRightHandedSystem: true }); geo.setVerticesData(BABYLON.VertexBuffer.NormalKind, nrm, false, 3); geo._rhn = true;
    }
    if (d && d.uvw && !geo._uv2) { const uv2 = new Float32Array(d.uvw.length / 2); for (let i = 0; i < d.uvw.length / 4; i++) { uv2[i * 2] = d.uvw[i * 4 + 2]; uv2[i * 2 + 1] = d.uvw[i * 4 + 3]; } geo.setVerticesData(BABYLON.VertexBuffer.UV2Kind, uv2, false, 2); geo._uv2 = true; }
    return geo;
  };
}

/* Unlit textured shapes (a shape with a texture and no Material, 19775-1 17.2.2 table: the texture alone gives the colour). The stock body draws them with backFaceCulling off and depth write off for every
   geometry, so a closed box shows its far faces over its near ones in whatever order they come (blocks of the wrong face in the picture). Now a solid geometry (solid TRUE, the default of the solid
   shapes) culls its back faces, with the X3D winding, and writes depth; solid FALSE and every shape with a see-through image keep the stock look. */
R.bridge.winding = (mesh) => {   // +1 when the first triangles run counter-clockwise round their vertex normal (seen along it), -1 clockwise, 0 when unknown
  const P = mesh.getVerticesData('position'), N = mesh.getVerticesData('normal'), I = mesh.getIndices(); if (!P || !N || !I || I.length < 3) return 0;
  let s = 0; for (let t = 0; t < Math.min(I.length, 90); t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    s += (u[1] * v[2] - u[2] * v[1]) * N[a] + (u[2] * v[0] - u[0] * v[2]) * N[a + 1] + (u[0] * v[1] - u[1] * v[0]) * N[a + 2];
  }
  return s > 0 ? 1 : s < 0 ? -1 : 0;
};
{
  const _mm = Body.prototype.makeMaterial;
  Body.prototype.makeMaterial = function (shape, g, spec, mesh) {
    const m = _mm.call(this, shape, g, spec, mesh);
    if (m instanceof BABYLON.ShaderMaterial && /^unlit-/.test(m.name) && g.f && g.f.solid === true) {
      const tn = shape.f.appearance && shape.f.appearance.f.texture, alpha = !tn || (tn.type === 'PixelTexture' ? [2, 4].includes((tn.f.image || [0, 0, 0])[2]) : /\.(png|webp|gif|avif)(\?|$)|^data:image\/(png|webp|gif|avif)/i.test((tn.f.url && tn.f.url[0]) || ''));
      const w = mesh && R.bridge.winding(mesh);   // which way the triangles of this mesh turn round their own normal (Babylon's box, sphere and cylinder against the reader's face sets)
      if (w) { m.backFaceCulling = true; m.sideOrientation = w > 0 ? BABYLON.Material.CounterClockWiseSideOrientation : BABYLON.Material.ClockWiseSideOrientation; }   // a solid never shows its back, see-through image or not
      if (!alpha) m.disableDepthWrite = false;
    }
    return m;
  };
}

/* Background and TextureBackground skies (BR.bg.make) belong to the world that made them: a world that is replaced took its sky meshes with it only for the nodes that were rebuilt, the others stayed
   in the scene and drew the old sky behind the next world; the clear colour a Background had set stayed as well. Found by the batch runner: the sky of the last TextureBackground fixture showed in every fixture run after it in the same page. */
{
  const _cw = Body.prototype.clearWorld;
  Body.prototype.clearWorld = function () {
    if (this._bg) { for (const l of this._bg.values()) for (const m of l) { try { m.dispose(false, false); } catch (e) { /* gone with the scene */ } } this._bg.clear(); }
    this._clear0 ||= this.scene.clearColor.clone();
    const r = _cw.call(this); this.scene.clearColor.copyFrom(this._clear0);   // the stock Background sets the clear colour and a world without one never reset it
    return r;
  };
}

/* HAnim skin: a shape the body rebuilds (a Coordinate changed) loses its bone weights and morph targets, so the humanoids and segments bind again; a world that goes takes its skeletons with it
   (the node file HAnimHumanoid.js holds the skin; Body is not defined yet when node files load, so the two wrappers live here) */
{
  const H = R.bridge.hanim;
  const _re = Body.prototype.rebuildShapeIn;
  Body.prototype.rebuildShapeIn = function (r) {
    const out = _re.call(this, r);
    for (const rec of this.rec.values()) if (rec.hum && rec.node._hs && rec.node.f.skinCoord) H.bindSkin(this, rec.node);
    for (const x of this.world.nodes) if (x.type === 'HAnimSegment' && x._hs) H.bindSegment(this, x);
    return out;
  };
  const _cw = Body.prototype.clearWorld;
  Body.prototype.clearWorld = function () {
    if (this._hanimObs) { this.scene.onBeforeRenderObservable.remove(this._hanimObs); this._hanimObs = null; }
    if (this.world) for (const n of this.world.nodes) { if (n.type === 'HAnimHumanoid') H.unbind(this, n); if (n.type === 'HAnimSegment') H.unbindSegment(n); }
    return _cw.call(this);
  };
}

/* TextureProjector / TextureProjectorParallel (src/nodes/TextureProjector.js): the per frame pass and the list of projectors belong to the world; a world that goes leaves the plugins of its materials with no projector (their defines go off). */
{
  const _cw = Body.prototype.clearWorld;
  Body.prototype.clearWorld = function () {
    if (this._projObs) { this.scene.onBeforeRenderObservable.remove(this._projObs); this._projObs = null; }
    this._projectors = []; this._projState = { list: [], key: '' }; this._projKey = '';
    return _cw.call(this);
  };
}

/* Geospatial: GeoCoordinate points are geographic, so every reader of coord.f.point must see local metres (R.bridge.geo.coordOf: geocentric minus the GeoOrigin, or in its east / up / south frame
   with rotateYUp). The stock geometry code reads f.coord, so for a geometry that holds a GeoCoordinate it is handed a stand-in whose `f` has the converted coordinate in its place (same id, so the
   geometry cache keys on the node's own version plus the GeoOrigin context). A bridge geometry (spec.geometry, __src) reads the real node and calls BR.compose, which converts itself.
   GeoViewpoint: the pose comes from R.bridge.geo (position and centerOfRotation in local metres, orientation composed with the frame at `position`), near 0.125 and far 1e9 as in X_ITE. */
{
  const B = Body.prototype, GV = (v) => v && v.type === 'GeoViewpoint';
  const sub = (g) => {
    const c = g && g.f && g.f.coord;
    return c && c.type === 'GeoCoordinate' && !g.__src ? Object.create(g, { f: { value: Object.assign({}, g.f, { coord: R.bridge.geo.view(c) }) } }) : g;
  };
  const _data = B.geometryData;
  B.geometryData = function (g) { return _data.call(this, sub(g)); };
  const _rib = B.makeRibbon;
  if (_rib) B.makeRibbon = function (shape, g, spec, name) { return _rib.call(this, shape, sub(g), spec, name); };
  const _pose = B.vpPose;
  B.vpPose = function (vp) {
    if (!GV(vp)) return _pose.call(this, vp);
    const G = R.bridge.geo, f = vp.f, par = (this.vpParent && this.vpParent.get(vp)) || null;
    let pos = G.local(vp, f.position), center = G.local(vp, f.centerOfRotation);
    const m = G.locationMatrix(vp, f.position);
    const fq = BABYLON.Quaternion.FromRotationMatrix(BABYLON.Matrix.FromValues(m[0], m[1], m[2], 0, m[4], m[5], m[6], 0, m[8], m[9], m[10], 0, 0, 0, 0, 1));
    let q = R.quat.mul([fq.x, fq.y, fq.z, fq.w], R.quat.fromAxisAngle(f.orientation, f.orientation[3]));
    if (par && par.computeWorldMatrix) {
      const M = par.computeWorldMatrix(true);
      const P = BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(...pos), M), C = BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(...center), M);
      const sc = new BABYLON.Vector3(), rq = new BABYLON.Quaternion(), tr = new BABYLON.Vector3(); M.decompose(sc, rq, tr);
      pos = [P.x, P.y, P.z]; center = [C.x, C.y, C.z]; q = R.quat.mul([rq.x, rq.y, rq.z, rq.w], q);
    }
    const fov = f.fieldOfView > 0 && f.fieldOfView < Math.PI ? f.fieldOfView : Math.PI / 4;
    return { pos, q: R.quat.norm(q), center, fov, geo: { near: f.nearDistance > 0 ? f.nearDistance : 0.125, far: f.farDistance > 0 ? f.farDistance : 1e9 } };
  };
  const _apply = B.applyCamera;
  B.applyCamera = function () { _apply.call(this); const g = this.pose && this.pose.geo; if (g) { this.cam.minZ = g.near; this.cam.maxZ = g.far; } };
  const _bind = B.bindViewpoint;
  B.bindViewpoint = function (vp, on) {
    const prev = this.bound; _bind.call(this, vp, on);
    if (on && (GV(vp) || GV(prev))) { this.tr = null; this.pose = this.vpPose(vp); this.started = true; this.applyCamera(); }      // a GeoViewpoint is reached by a cut (X_ITE teleports between it and a plain Viewpoint)
  };
  const _sw = B.setWorld;
  B.setWorld = function (...a) {              // a GeoViewpoint that comes first in the file is bound at load, like the first Viewpoint
    const r = _sw.apply(this, a), w = this.world, first = w && w.nodes.find((n) => n.type === 'Viewpoint' || n.type === 'OrthoViewpoint' || n.type === 'GeoViewpoint');
    if (GV(first) && !first.f.isBound) { this.started = false; this.bindViewpoint(first, true); }
    return r;
  };
}

/* MultiTextureCoordinate: a geometry's coordinates for its texture channels. The picture is made in the first channel's coordinates (a MultiTexture is combined on one canvas, the other channels
   are carried as affine maps in its combine step), so the vertex data reads channel 0. Outermost geometryData wrapper: everything below sees a plain TextureCoordinate. */
{
  const _d = Body.prototype.geometryData;
  Body.prototype.geometryData = function (g) {
    const T = g.f && g.f.texCoord;
    if (T && T.type === 'MultiTextureCoordinate') return _d.call(this, Object.create(g, { f: { value: Object.assign({}, g.f, { texCoord: (T.f.texCoord || [])[0] || null }) } }));
    return _d.call(this, g);
  };
}

/* a Coordinate that is the control point list of a NurbsCurve: moving a point draws the curve again, and every surface that is swung or swept along (or cut by) that curve */
{
  const _gcn = Body.prototype.geometryChanged;
  Body.prototype.geometryChanged = function (n) { _gcn.call(this, n); if (n.type === 'Coordinate') for (const c of this.world.nodes) if (c.type === 'NurbsCurve' && c.f.controlPoint === n) { this.regeo(c); BR.nurbs.redrawUsers(this, c); } };
}

/* ImageTexture on the stock path (batch 5, found by the 260-scene render oracle and the new ImageTexture fixture; picture compared with X_ITE 16.6.0):
   1. X_ITE magnifies an image smaller than 16 x 16 with hard texels; the stock Texture is trilinear, so a 4 x 4 image came out as a smeared blur (MAE 91 of 255 against X_ITE on the oracle scene).
   NOT fixed, found in the same picture: on a Box the image is upside down against X_ITE (an IndexedFaceSet quad with texture coordinates is right way up). Turning the V of the mesh UVs and of geometryData's uv /
   uvw changed nothing (MAD identical to 0.01), so the flip is made somewhere else (Suspected: the right-handed scene or a later texture-matrix step); Cylinder, Cone and Sphere are not checked. Logged as a gap. */
{
  const _tex5 = Body.prototype.tex;
  Body.prototype.tex = function (texNode) {
    const had = texNode && this.texCache.get(texNode.id), t = _tex5.call(this, texNode);
    if (t && !had && texNode.type === 'ImageTexture' && t.onLoadObservable) t.onLoadObservable.addOnce(() => { const z = t.getSize(); if (z.width < 16 && z.height < 16) t.updateSamplingMode(BABYLON.Texture.NEAREST_SAMPLINGMODE); });
    return t;
  };
}

/* Inline for the Babylon body (the port of buildInline/loadInline in x3d.threejs/bridge/src/body-three.js). An .x3d file is parsed by the SAI shim and its roots are built under the Inline's
   TransformNode; a .glb or .gltf file is read by Babylon's glTF loader, one AssetContainer per url, instantiated under the node. The loader is not part of the core build: a page that has it
   loaded needs nothing, another sets window.X3DLoaders = () => Promise that loads babylonjs.loaders. load FALSE or a url change unloads; urls are tried in order.
   While glTF files are on the way the body draws a few frames a second only: the loader finishes textures and materials through the render loop, and a full-rate loop starves it.
   Gaps: a TouchSensor does not pick glTF meshes, glTF animations are not played, lights and textures of an inline .x3d behave as in the three.js body. */
{
  const GLTF = /\.(glb|gltf)(\?|#|$)/i;
  const P = Body.prototype;
  const _build = P.build;
  P.build = function (n, parent, chain) {
    if (!n || n.type !== 'Inline') return _build.call(this, n, parent, chain);
    const tn = new BABYLON.TransformNode(n.def || 'Inline', this.scene); tn.parent = parent;
    const r = { node: n, tn, kids: [], chain: [n, ...chain], loaded: false, gen: 0 }; (this.inlines ||= new Set()).add(r); this.rec.set(n.id, r);
    if (n.f.visible === false) tn.setEnabled(false);
    if (n.f.load !== false) this.loadInline(n, r);
    return r;
  };
  P.gltfContainer = function (url) {
    const cache = (this._gltf ||= new Map()); let p = cache.get(url);
    if (p) return p;
    p = (async () => {
      const ready = () => BABYLON.SceneLoader.IsPluginForExtensionAvailable('.glb');
      if (!ready() && window.X3DLoaders) await window.X3DLoaders();
      if (!ready()) throw new Error('the glTF loader is not on the page (babylonjs.loaders, or window.X3DLoaders)');
      const i = url.lastIndexOf('/'), plain = !/^(blob|data):/.test(url);
      const ext = /\.gltf(\?|#|$)/i.test(url) ? '.gltf' : '.glb';
      return BABYLON.SceneLoader.LoadAssetContainerAsync(plain ? url.slice(0, i + 1) : '', plain ? url.slice(i + 1) : url, this.scene, undefined, ext);
    })();
    cache.set(url, p); p.catch(() => cache.delete(url));
    return p;
  };
  P.loadInline = async function (n, r) {
    if (r.dead || r.loaded || r.loading) return; const urls = n.f.url || []; if (!urls.length) return;
    if (r.chain.filter((x) => x.type === 'Inline').length > 8) { this.note('Inline ' + (n.def || '') + ': nested more than 8 deep, not loaded'); return; }
    if ((this.inlineLoads = (this.inlineLoads || 0) + 1) > 512) { this.note('Inline: more than 512 loads in one world, ' + (n.def || '') + ' not loaded'); return; }
    const world0 = this.world; r.loading = true; const my = ++r.gen, stale = () => r.dead || r.gen !== my || n.f.load === false || this.world !== world0, errs = [];
    try {
      for (const u of urls) {
        try {
          const url = this.resolve(u, n.base || this.baseUrl);
          if (r.chain.some((x) => x !== n && x.type === 'Inline' && x._inlineUrl === url)) throw new Error('the file includes itself');
          n._inlineUrl = url;
          if (GLTF.test(url) || GLTF.test(u)) {
            this._gltfPending = (this._gltfPending || 0) + 1;
            try {
              const c = await this.gltfContainer(url); if (stale()) return;
              r.gltf = c.instantiateModelsToScene((name) => name, false);
              for (const root of r.gltf.rootNodes) { root.parent = r.tn; for (const m of [root, ...root.getChildMeshes()]) { m.isPickable = false; if (m.getTotalVertices && m.getTotalVertices() > 0 && !m.isAnInstance) m.receiveShadows = true; } }
            } finally { this._gltfPending--; }
          } else {
            const res = await fetch(url); if (!res.ok) throw new Error(res.status + ' for ' + url);
            let bytes = new Uint8Array(await res.arrayBuffer()); if (bytes.length > 32e6) throw new Error('the file is larger than 32000000 bytes');
            if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
              const rd = new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).body.getReader(), parts = []; let total = 0;
              for (;;) { const { done, value } = await rd.read(); if (done) break; total += value.length; if (total > 128e6) { rd.cancel(); throw new Error('the unzipped file is larger than 128000000 bytes'); } parts.push(value); }
              bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
            }
            const text = new TextDecoder().decode(bytes); if (stale()) return;
            const sc = await X3DSAI.B.createX3DFromString(text, url); if (stale()) { this.releaseWorld(sc._world); return; }
            r.world = sc._world;
            const lights = (this.lightNodes || []).length;
            try { for (const root of r.world.children) r.kids.push(this.build(root, r.tn, r.chain)); } catch (e) { this.unloadInline(r, true); throw e; }
            if ((this.lightNodes || []).length !== lights) this.buildLights();
          }
          r.loaded = true; this.applyClip(); return;
        } catch (e) { errs.push(String((e && e.message) || e)); }
      }
      this.note('Inline ' + (n.def || '') + ' did not load: ' + errs.join(' | '));
    } finally { if (r.gen === my) r.loading = false; }
  };
  /* what the parse of an inline file added to the page is taken off again: its TimeSensors and its DEFs */
  P.releaseWorld = function (world) {
    if (!world) return; const set = new Set(world.nodes); this.timeSensors = (this.timeSensors || []).filter((t) => !set.has(t));
    const cur = X3DSAI.B.currentScene; if (cur && cur._world && cur._world !== world) for (const [k, v] of world.defs) if (cur._world.defs.get(k) === v) cur._world.defs.delete(k);
  };
  const dropContent = (body, r) => {
    for (const k of r.kids) body.disposeRec(k); r.kids = [];
    if (r.gltf) { for (const g of r.gltf.animationGroups) g.dispose(); for (const s of r.gltf.skeletons) s.dispose(); for (const root of r.gltf.rootNodes) root.dispose(false, false); r.gltf = null; }
    if (r.world) { body.releaseWorld(r.world); r.world = null; }
  };
  P.unloadInline = function (r, keepGen) { if (!keepGen) r.gen++; dropContent(this, r); r.loaded = false; r.loading = false; };
  const _disposeRec = P.disposeRec;
  P.disposeRec = function (k) {
    if (k && k.node && k.node.type === 'Inline') { k.dead = true; dropContent(this, k); if (this.inlines) this.inlines.delete(k); }
    return _disposeRec.call(this, k);
  };
  const _changed = P.changed;
  P.changed = function (node, field) {
    if (node.type !== 'Inline') return _changed.call(this, node, field);
    for (const r of this.inlines || []) {   // every use of the node (DEF and USE) answers
      if (r.node !== node || r.dead) continue;
      if (field === 'load') { if (node.f.load !== false) this.loadInline(node, r); else this.unloadInline(r); }
      else if (field === 'url') { this.unloadInline(r); if (node.f.load !== false) this.loadInline(node, r); }
      else if (field === 'visible') r.tn.setEnabled(node.f.visible !== false);
    }
    return undefined;
  };
  const _clearWorld = P.clearWorld;
  P.clearWorld = function () {
    for (const r of this.inlines || []) { r.dead = true; r.gen++; r.world = null; r.gltf = null; } this.inlines = new Set(); this.inlineLoads = 0;
    const out = _clearWorld.call(this);
    for (const p of (this._gltf || new Map()).values()) p.then((c) => c.dispose(), () => {}); this._gltf = new Map();
    return out;
  };
  const _frame = P.frame;
  P.frame = function () {
    if (this._gltfPending > 0 && !this.frameWaiters?.length) { const now = performance.now(); if (now - (this._gltfDrawn || 0) < 150) return undefined; this._gltfDrawn = now; }
    return _frame.call(this);
  };
}

/* Sound (Sound level 1) for the Babylon body: the port of x3d.threejs/bridge/src/nodes/Sound.js, which reads X_ITE 16.6.0. Same graph (in -> splitter -> four gains -> merger -> out, or one
   stereo gain with spatialize FALSE), same two ellipsoids for the loudness and the same pan law; only the matrices differ (Babylon multiplies row vectors, so products read left to right).
   The clip itself is src/nodes/AudioClip.js. */
{
  const BR = R.bridge, k = BR.snd.clamp, B3 = () => BABYLON.Vector3, V3 = (a) => new (B3())(a[0], a[1], a[2]);
  BR.node('Sound', {
    extend: { Sound: { enabled: ['SFBool', IO, true], description: ['SFString', IO, ''], children: ['MFNode', IO, []] } },
    init: BR.snd.init, receive: BR.snd.receive,
    build(body, n, parent) { BR.snd.space.anchor(body, n, parent); return null; },
  });
  /* the rotation that takes +Z to direction d */
  const aim = (d) => { const q = new BABYLON.Quaternion(); if (d.lengthSquared() > 0) BABYLON.Quaternion.FromUnitVectorsToRef(new (B3())(0, 0, 1), d.normalize(), q); return q; };
  const S0 = (BR.snd.types.Sound = {
    own: true,
    make(c, n) {
      const g = (v) => { const x = c.createGain(); x.gain.value = v; return x; };
      const S = (n._snd = { stereo: g(0), split: c.createChannelSplitter(2), fl: g(0), fr: g(0), bl: g(0), br: g(0), merge: c.createChannelMerger(2), gain: 0, pan: 0.5, rot: 0 });
      S.split.connect(S.fl, 0); S.split.connect(S.fr, 1); S.split.connect(S.br, 0); S.split.connect(S.bl, 1);
      S.fl.connect(S.merge, 0, 0); S.fr.connect(S.merge, 0, 1); S.bl.connect(S.merge, 0, 0); S.br.connect(S.merge, 0, 1);
      return S.merge;
    },
    apply(n) {
      const au = n._au, f = n.f, S = n._snd, off = (a, b) => { try { a.disconnect(b); } catch (e) { /* it was not connected */ } }; if (!au || !S) return;
      if (!au._set) { au._set = true; au.in.channelCount = 2; au.in.channelCountMode = 'explicit'; au.in.channelInterpretation = 'speakers'; S.stereo.connect(au.out); S.merge.connect(au.out); }
      au.in.gain.value = k(f.intensity, 0, 1);
      off(au.in, S.split); off(au.in, S.stereo); au.in.connect(f.spatialize === false ? S.stereo : S.split);
      const on = f.enabled !== false; au.out.gain.value = on ? 1 : 0; off(au.out, au.c.destination); if (on) au.out.connect(au.c.destination);
      S0.source(n);
    },
    source(n) {
      const au = n._au, s = n.f.source && n.f.source._au ? n.f.source : null; if (!au || au._srcN === s) return;
      if (au._srcN && au._srcN._au) { try { au._srcN._au.out.disconnect(au.in); } catch (e) { /* it was not connected */ } }
      au._srcN = s; if (s) s._au.out.connect(au.in);
    },
    ellipsoid(M, f, back, front) {
      const loc = V3(f.location), at = (v, m) => B3().TransformCoordinates(v, m);
      if (back === 0 || front === 0) return { distance: 1, p: at(loc, M) };
      const a = (back + front) / 2, e = a - back, b = Math.sqrt(a * a - e * e), Mx = BABYLON.Matrix;
      const R4 = new Mx(); aim(V3(f.direction)).toRotationMatrix(R4);
      const sm = Mx.Scaling(b, b, a).multiply(Mx.Translation(0, 0, e)).multiply(R4).multiply(Mx.Translation(loc.x, loc.y, loc.z)).multiply(M);
      const inv = sm.clone().invert(), viewer = at(B3().Zero(), inv), nrm = new (B3())(0, 0, -e / a).subtract(viewer).normalize();
      const bq = 2 * B3().Dot(viewer, nrm), core = bq * bq - 4 * (viewer.lengthSquared() - 1), t = core >= 0 ? Math.min((-bq + Math.sqrt(core)) / 2, (-bq - Math.sqrt(core)) / 2) : 0;
      return { distance: viewer.length(), p: at(viewer.add(nrm.scale(t)), sm) };
    },
    pan(M, f) {
      if (f.spatialize === false) return { pan: 0.5, rotation: 0 };
      const d = V3(f.direction), ok = d.lengthSquared() > 0; if (ok) d.normalize();
      let x;
      if (ok && Math.abs(d.y) < 1) x = B3().Cross(B3().Up(), d).normalize();
      else { const R4 = new BABYLON.Matrix(); aim(d.clone()).toRotationMatrix(R4); x = B3().TransformNormal(new (B3())(1, 0, 0), R4); }
      const L = B3().TransformCoordinates(V3(f.location), M).normalize(); x = B3().TransformNormal(x, M).normalize();
      return { pan: 1 - Math.acos(k(L.x, -1, 1)) / Math.PI, rotation: Math.acos(k(x.x, -1, 1)) / Math.PI };
    },
    place(n) {
      const S = n._snd, f = n.f, a = n._anchor, cam = R.bridge.body && R.bridge.body.scene.activeCamera; if (!S || !a || !cam) return; S0.source(n);
      const M = a.computeWorldMatrix(true).multiply(cam.getViewMatrix());
      const max = S0.ellipsoid(M, f, Math.max(f.maxBack, 0), Math.max(f.maxFront, 0)); let g = 0, pan = 0.5, rot = 0;
      if (max.distance < 1) {
        const min = S0.ellipsoid(M, f, Math.max(f.minBack, 0), Math.max(f.minFront, 0)), pr = S0.pan(M, f); pan = pr.pan; rot = pr.rotation;
        g = min.distance < 1 ? 1 : Math.min(max.p.length() / B3().Distance(max.p, min.p), 1);
      }
      const pl = 1 - pan * pan, pr = 1 - (1 - pan) * (1 - pan);
      S.stereo.gain.value = g; S.fl.gain.value = g * (1 - rot) * pl; S.fr.gain.value = g * (1 - rot) * pr; S.bl.gain.value = g * rot * pl; S.br.gain.value = g * rot * pr;
      S.gain = g; S.pan = pan; S.rot = rot;
    },
  });
}

/* ComposedShader in GLSL, run as written on a WebGL2 engine (Shaders component, X3D 19775-1 Annex: OpenGL shading language binding).
   The body draws a ComposedShader only through a hand-written WGSL port, found by the hash of its sources (WGSL_BY_HASH): any other ComposedShader was drawn with its Material and a note.
   X3D shaders are written in GLSL, so on Babylon's WebGL2 engine the file's own ShaderParts can run unchanged. Nothing in the user's source is rewritten; the bridge feeds what the
   X3D binding names:
     attributes  x3d_Vertex, x3d_Normal, x3d_TexCoord0 (and x3d_TexCoord), x3d_Color: extra vertex buffers that copy position, normal, uv and color (a vec4 attribute fed 3 floats gets w = 1,
                 as OpenGL does it, so vec3 and vec4 declarations both work)
     matrices    x3d_ModelViewMatrix, x3d_ProjectionMatrix, x3d_ModelViewProjectionMatrix, x3d_NormalMatrix (mat3, the inverse transpose of the model-view), x3d_ModelMatrix,
                 x3d_ViewMatrix, x3d_CameraSpaceMatrix (the inverse of the view), set for each mesh when it binds
     material    x3d_Material.{ambientIntensity, diffuseColor, specularColor, emissiveColor, shininess, transparency} from the Appearance's Material
     lights      x3d_NumLights and x3d_LightSource[i].{type, color, intensity, ambientIntensity, location, direction, attenuation, radius, beamWidth, cutOffAngle}, in eye space,
                 from the scene's Babylon lights (type 1 directional, 2 point, 3 spot, the X_ITE numbering)
     fields      every field the ComposedShader declares, by the GLSL type the source declares it with: float, int, bool, vec2/3/4, mat3/4, arrays of them, and sampler2D for an SFNode texture
   The program is compiled by Babylon (which turns GLSL ES 1.0 into 3.0 on WebGL2). A program that does not compile or link draws the shape with its Material, with the compiler's message in a note.
   WebGPU keeps the old behaviour (ports only): Babylon's WebGPU engine takes WGSL. */
{
  const ATTR = { x3d_Vertex: ['position', 3], x3d_Normal: ['normal', 3], x3d_TexCoord0: ['uv', 2], x3d_TexCoord: ['uv', 2], x3d_Color: ['color', 4] };
  const MAT = ['ambientIntensity', 'diffuseColor', 'specularColor', 'emissiveColor', 'shininess', 'transparency'];
  const LIGHT = ['type', 'color', 'intensity', 'ambientIntensity', 'location', 'direction', 'attenuation', 'radius', 'beamWidth', 'cutOffAngle'];
  const MAXL = 8;
  const isGL = (body) => !!(body.engine && !body.engine.isWebGPU && !(BABYLON.WebGPUEngine && body.engine instanceof BABYLON.WebGPUEngine));
  const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
  /* the uniforms a source declares: name -> { type, array } (struct members are listed by the caller) */
  const uniforms = (src) => {
    const out = new Map(), re = /\buniform\s+(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+(\w+)\s*(?:\[\s*(\w+)\s*\])?\s*;/g;
    for (let m; (m = re.exec(strip(src)));) out.set(m[2], { type: m[1], array: m[3] ? (parseInt(m[3], 10) || MAXL) : 0 });
    return out;
  };
  const attributes = (src) => { const out = new Set(), re = /\b(?:attribute|in)\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+(x3d_\w+)\s*;/g; for (let m; (m = re.exec(strip(src)));) if (ATTR[m[1]]) out.add(m[1]); return out; };
  const withPrecision = (fs) => {
    if (/\bprecision\s+(lowp|mediump|highp)\s+float\s*;/.test(strip(fs))) return fs;
    const v = /^\s*#version[^\n]*\n/.exec(fs);
    return v ? v[0] + 'precision highp float;\n' + fs.slice(v[0].length) : 'precision highp float;\n' + fs;
  };
  /* the binding's struct types and constants, for a source that uses them without declaring them (X_ITE declares them for the author) */
  const HEAD = {
    x3d_MaterialParameters: 'struct x3d_MaterialParameters { float ambientIntensity; vec3 diffuseColor; vec3 specularColor; vec3 emissiveColor; float shininess; float transparency; };',
    x3d_LightSourceParameters: 'struct x3d_LightSourceParameters { mediump int type; vec3 color; float intensity; float ambientIntensity; vec3 location; vec3 direction; vec3 attenuation; float radius; float beamWidth; float cutOffAngle; };',
  };
  const DEFS = { x3d_MaxLights: MAXL, x3d_DirectionalLight: 1, x3d_PointLight: 2, x3d_SpotLight: 3 };
  const withHead = (src) => {
    const code = strip(src), add = [];
    for (const [k, v] of Object.entries(DEFS)) if (new RegExp('\\b' + k + '\\b').test(code) && !new RegExp('#define\\s+' + k + '\\b').test(code)) add.push(`#define ${k} ${v}`);
    for (const [k, v] of Object.entries(HEAD)) if (new RegExp('\\b' + k + '\\b').test(code) && !new RegExp('struct\\s+' + k + '\\b').test(code)) add.push(v);
    if (!add.length) return src;
    const v = /^\s*#version[^\n]*\n/.exec(src);
    // after the version line and the precision statements, so the struct gets the default precision
    const head = v ? v[0] : '', rest = v ? src.slice(v[0].length) : src, pm = /^(\s*precision[^;]*;\s*)*/.exec(rest)[0];
    return head + pm + add.join('\n') + '\n' + rest.slice(pm.length);
  };
  const sources = (cs) => {
    const src = { VERTEX: '', FRAGMENT: '' };
    for (const part of cs.f.parts || []) if (part.type === 'ShaderPart') src[String(part.f.type || 'VERTEX').toUpperCase()] = shaderSource(part);
    return src;
  };

  const _mf = Body.prototype.materialsFor;
  Body.prototype.materialsFor = function (shape, g, app) {
    const cs = app && (app.f.shaders || []).find((s) => s.type === 'ComposedShader');
    if (cs && isGL(this) && g.type !== 'Text' && !(typeof WGSL_BY_HASH !== 'undefined' && WGSL_BY_HASH[this.shaderKey(cs)]) && /^(GLSL)?$/i.test(String(cs.f.language || 'GLSL'))) {
      const src = sources(cs);
      if (src.VERTEX && src.FRAGMENT) return [{ kind: 'glsl', cs, mat: app.f.material, src, deps: [cs, app.f.material].filter(Boolean) }];
    }
    return _mf.call(this, shape, g, app);
  };

  const _mm = Body.prototype.makeMaterial;
  Body.prototype.makeMaterial = function (shape, g, spec, mesh) {
    if (spec.kind !== 'glsl') return _mm.call(this, shape, g, spec, mesh);
    return BR.glsl.material(this, shape, g, spec, mesh);
  };

  const _rs = Body.prototype.refreshShader;
  Body.prototype.refreshShader = function (m, cs) { if (m && m._x3dGlsl) return BR.glsl.fields(this, m, cs); return _rs.call(this, m, cs); };

  BR.glsl = {
    material(body, shape, g, spec, mesh) {
      const { cs, src } = spec, vs = withHead(src.VERTEX), fs = withHead(withPrecision(src.FRAGMENT));
      const U = new Map([...uniforms(vs), ...uniforms(fs)]), A = new Set([...attributes(vs)]);
      // the extra vertex buffers (the geometry is shared by the shapes that use it; the copies are harmless to the others)
      if (mesh && mesh.getVerticesData) for (const a of A) {
        const [kind, size] = ATTR[a];
        if (mesh.isVerticesDataPresent(a)) continue;
        if (mesh.isVerticesDataPresent(kind)) mesh.setVerticesData(a, mesh.getVerticesData(kind), false, size);
        else if (kind === 'color') mesh.setVerticesData(a, new Float32Array(mesh.getTotalVertices() * 4).fill(1), false, 4);   // no Color node: white, as X_ITE feeds it
      }
      const names = [];
      for (const [n, u] of U) {
        if (u.type === 'x3d_MaterialParameters') for (const k of MAT) names.push(n + '.' + k);
        else if (u.type === 'x3d_LightSourceParameters') for (let i = 0; i < (u.array || MAXL); i++) for (const k of LIGHT) names.push(`${n}[${i}].${k}`);
        else names.push(n);
      }
      if (U.has('x3d_NumLights') && !names.includes('x3d_NumLights')) names.push('x3d_NumLights');
      const samplers = [...U].filter(([, u]) => /^sampler/.test(u.type)).map(([n]) => n);
      const m = new BABYLON.ShaderMaterial('glsl-' + (cs.def || cs.id), body.scene, { vertexSource: vs, fragmentSource: fs },
        { attributes: [...A], uniforms: names.filter((n) => !samplers.includes(n)), samplers, shaderLanguage: BABYLON.ShaderLanguage.GLSL, needAlphaBlending: false });
      m._x3dGlsl = { U, cs, mat: spec.mat };
      // the body's rule (makeMaterial, phong): data geometry is wound counter-clockwise, Babylon's own Box, Sphere and Cylinder the other way in this right-handed scene
      let gd = null; try { gd = body.geometryData(g); } catch (e) { /* a primitive has no vertex data */ }
      m.backFaceCulling = g.f.solid === true;
      m.sideOrientation = gd && gd.pos ? BABYLON.Material.CounterClockWiseSideOrientation : BABYLON.Material.ClockWiseSideOrientation;
      const tr = spec.mat && spec.mat.f && spec.mat.f.transparency > 0;
      if (tr) { m.needAlphaBlending = () => true; m.alphaMode = BABYLON.Engine.ALPHA_COMBINE; }
      m.onError = (effect, errors) => {
        body.note('ComposedShader ' + (cs.def || '') + ' did not compile on WebGL2, drawn with its Material: ' + String(errors || '').split('\n').filter(Boolean).slice(0, 3).join(' | ').slice(0, 300));
        if (mesh && !mesh.isDisposed()) {
          const fb = _mm.call(body, shape, g, spec.mat && spec.mat.type === 'Material' ? { kind: 'phong', mat: spec.mat, deps: [spec.mat] } : { kind: 'unlit', tex: null, deps: [] }, mesh);
          mesh.material = fb;
        }
      };
      m.onBindObservable.add((mm) => BR.glsl.bind(body, m, mm));
      BR.glsl.fields(body, m, cs);
      return m;
    },
    /* the field values, by the type the GLSL source declares (a field the source does not use is skipped) */
    fields(body, m, cs) {
      const { U } = m._x3dGlsl;
      for (const [name, def] of Object.entries(cs.fdefs || {})) {
        if (['language', 'parts', 'activate', 'isSelected', 'isValid', 'metadata'].includes(name)) continue;
        const u = U.get(name); if (!u) continue;
        const v = cs.f[name], t = u.type;
        try {
          if (/^sampler/.test(t)) { const tx = v && body.tex(v); if (tx) m.setTexture(name, tx); continue; }
          const flat = Array.isArray(v) ? v.flat(Infinity).map(Number) : [typeof v === 'boolean' ? (v ? 1 : 0) : Number(v)];
          if (u.array) { if (t === 'int' || t === 'bool') m.setInts ? m.setInts(name, flat.map((x) => x | 0)) : m.setFloats(name, flat); else m.setFloats(name, flat); continue; }
          if (t === 'float') m.setFloat(name, flat[0]);
          else if (t === 'int' || t === 'bool') m.setInt(name, flat[0] | 0);
          else if (t === 'vec2') m.setVector2(name, new BABYLON.Vector2(flat[0], flat[1]));
          else if (t === 'vec3') m.setVector3(name, new BABYLON.Vector3(flat[0], flat[1], flat[2]));
          else if (t === 'vec4') m.setVector4(name, new BABYLON.Vector4(flat[0], flat[1], flat[2], flat[3] ?? 1));
          else if (t === 'mat3') m.setMatrix3x3(name, Float32Array.from(flat.slice(0, 9)));
          else if (t === 'mat4') m.setMatrix(name, BABYLON.Matrix.FromArray(flat.slice(0, 16)));
        } catch (e) { /* a value the program cannot take */ }
        void def;
      }
    },
    /* the X3D binding's built-in values for one mesh as it is drawn */
    bind(body, m, mesh) {
      const e = m.getEffect(); if (!e || !mesh) return;
      const { U, mat } = m._x3dGlsl, sc = body.scene, cam = sc.activeCamera; if (!cam) return;
      const W = mesh.getWorldMatrix(), V = sc.getViewMatrix(), P = sc.getProjectionMatrix(), MV = W.multiply(V);
      const has = (n) => U.has(n);
      if (has('x3d_ModelViewMatrix')) e.setMatrix('x3d_ModelViewMatrix', MV);
      if (has('x3d_ProjectionMatrix')) e.setMatrix('x3d_ProjectionMatrix', P);
      if (has('x3d_ModelViewProjectionMatrix')) e.setMatrix('x3d_ModelViewProjectionMatrix', MV.multiply(P));
      if (has('x3d_ModelMatrix')) e.setMatrix('x3d_ModelMatrix', W);
      if (has('x3d_ViewMatrix')) e.setMatrix('x3d_ViewMatrix', V);
      if (has('x3d_CameraSpaceMatrix')) e.setMatrix('x3d_CameraSpaceMatrix', BABYLON.Matrix.Invert(V));
      if (has('x3d_NormalMatrix')) {
        const N = BABYLON.Matrix.Invert(MV).transpose(), a = N.m;
        // GLSL reads a mat3 column by column; Babylon's array is the row-vector form, which is that order already
        e.setMatrix3x3('x3d_NormalMatrix', new Float32Array([a[0], a[1], a[2], a[4], a[5], a[6], a[8], a[9], a[10]]));
      }
      for (const [n, u] of U) {
        if (u.type === 'x3d_MaterialParameters') {
          const f = mat && mat.f ? mat.f : { ambientIntensity: 0.2, diffuseColor: [0.8, 0.8, 0.8], specularColor: [0, 0, 0], emissiveColor: [0, 0, 0], shininess: 0.2, transparency: 0 };
          e.setFloat(n + '.ambientIntensity', f.ambientIntensity ?? 0.2);
          for (const k of ['diffuseColor', 'specularColor', 'emissiveColor']) { const c = f[k] || [0, 0, 0]; e.setFloat3(n + '.' + k, c[0], c[1], c[2]); }
          e.setFloat(n + '.shininess', f.shininess ?? 0.2); e.setFloat(n + '.transparency', f.transparency ?? 0);
        } else if (u.type === 'x3d_LightSourceParameters') {
          const lights = sc.lights.filter((l) => l.isEnabled() && l.intensity > 0 && (l instanceof BABYLON.DirectionalLight || l instanceof BABYLON.PointLight || l instanceof BABYLON.SpotLight || l instanceof BABYLON.HemisphericLight)).slice(0, u.array || MAXL);
          lights.forEach((l, i) => {
            const k = `${n}[${i}].`, d = l.diffuse || new BABYLON.Color3(1, 1, 1);
            const type = l instanceof BABYLON.SpotLight ? 3 : l instanceof BABYLON.PointLight ? 2 : 1;
            e.setInt(k + 'type', type); e.setFloat3(k + 'color', d.r, d.g, d.b); e.setFloat(k + 'intensity', l.intensity); e.setFloat(k + 'ambientIntensity', 0);
            const dir = l instanceof BABYLON.HemisphericLight ? l.direction.scale(-1) : l.direction || new BABYLON.Vector3(0, 0, -1);
            const dv = BABYLON.Vector3.TransformNormal(dir, V).normalize(), pv = BABYLON.Vector3.TransformCoordinates(l.getAbsolutePosition ? l.getAbsolutePosition() : l.position || BABYLON.Vector3.Zero(), V);
            e.setFloat3(k + 'direction', dv.x, dv.y, dv.z); e.setFloat3(k + 'location', pv.x, pv.y, pv.z);
            e.setFloat3(k + 'attenuation', 1, 0, 0); e.setFloat(k + 'radius', l.range > 0 && isFinite(l.range) ? l.range : 1e9);
            e.setFloat(k + 'beamWidth', l.angle ? l.angle / 2 : Math.PI / 4); e.setFloat(k + 'cutOffAngle', l.angle ? l.angle / 2 : Math.PI / 2);
          });
          if (U.has('x3d_NumLights')) e.setInt('x3d_NumLights', lights.length);
        }
      }
      if (U.has('x3d_NumLights') && ![...U.values()].some((u) => u.type === 'x3d_LightSourceParameters')) e.setInt('x3d_NumLights', 0);
    },
  };
}

/* A small Scene Access Interface over the reader's nodes and the Babylon body.
   It speaks the subset of X_ITE's browser API that the Neural Canvas page uses (getNamedNode, rootNodes, createNode, addRoute, createX3DFromString,
   field get/set with SFColor / SFVec3f / SFRotation / MFString values, addFieldCallback, set_bind, whichChoice, children), so the page's own code runs unchanged.
   Nothing here draws; every change goes to the body through R.hooks.changed. */

(function () {
  class SFColor { constructor(r = 0, g = 0, b = 0) { this.r = r; this.g = g; this.b = b; } getTypeName() { return 'SFColor'; } toString() { return `${this.r} ${this.g} ${this.b}`; } }
  class SFColorRGBA { constructor(r = 0, g = 0, b = 0, a = 1) { this.r = r; this.g = g; this.b = b; this.a = a; } getTypeName() { return 'SFColorRGBA'; } }
  class SFVec2f { constructor(x = 0, y = 0) { this.x = x; this.y = y; } getTypeName() { return 'SFVec2f'; } toString() { return `${this.x} ${this.y}`; } }
  class SFVec3f { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } getTypeName() { return 'SFVec3f'; } toString() { return `${this.x} ${this.y} ${this.z}`; } }
  class SFVec4f { constructor(x = 0, y = 0, z = 0, w = 0) { this.x = x; this.y = y; this.z = z; this.w = w; } getTypeName() { return 'SFVec4f'; } }
  class SFRotation { constructor(x = 0, y = 0, z = 1, angle = 0) { this.x = x; this.y = y; this.z = z; this.angle = angle; } getTypeName() { return 'SFRotation'; } toString() { return `${this.x} ${this.y} ${this.z} ${this.angle}`; } }
  class MFList extends Array { getTypeName() { return this._t; } }
  const mf = (t, a) => { const l = new MFList(); l._t = t; for (const x of a) l.push(x); return l; };
  function MFColor(...a) { return mf('MFColor', a.length === 1 && Array.isArray(a[0]) ? a[0] : a); }
  function MFColorRGBA(...a) { return mf('MFColorRGBA', a.length === 1 && Array.isArray(a[0]) ? a[0] : a); }
  function MFVec3f(...a) { return mf('MFVec3f', a.length === 1 && Array.isArray(a[0]) ? a[0] : a); }
  function MFVec2f(...a) { return mf('MFVec2f', a.length === 1 && Array.isArray(a[0]) ? a[0] : a); }
  function MFFloat(...a) { return mf('MFFloat', a.length === 1 && Array.isArray(a[0]) ? a[0] : a); }
  function MFInt32(...a) { return mf('MFInt32', a.length === 1 && Array.isArray(a[0]) ? a[0] : a); }
  function MFString(...a) { return mf('MFString', a.length === 1 && Array.isArray(a[0]) ? a[0] : a); }
  function MFNode(...a) { return mf('MFNode', a.length === 1 && Array.isArray(a[0]) ? a[0] : a); }

  const wrappers = new WeakMap(), rawOf = new WeakMap();
  let BODY = null, WORLD = null, MAINSCENE = null;

  const isTyped = (v) => ArrayBuffer.isView(v);
  function toSAI(type, v) {
    switch (type) {
      case 'SFColor': return new SFColor(v[0], v[1], v[2]);
      case 'SFVec2f': return new SFVec2f(v[0], v[1]);
      case 'MFVec2f': { const o = []; if (isTyped(v)) for (let i = 0; i + 1 < v.length; i += 2) o.push(new SFVec2f(v[i], v[i + 1])); else for (const c of v) o.push(new SFVec2f(c[0], c[1])); return mf('MFVec2f', o); }   // a flat typed list is read two numbers at a time, as MFVec3f is
      case 'SFVec3f': return new SFVec3f(v[0], v[1], v[2]);
      case 'SFVec4f': return new SFVec4f(v[0], v[1], v[2], v[3]);
      case 'SFRotation': return new SFRotation(v[0], v[1], v[2], v[3]);
      case 'MFColor': { const o = []; if (isTyped(v)) for (let i = 0; i + 2 < v.length; i += 3) o.push(new SFColor(v[i], v[i + 1], v[i + 2])); else for (const c of v) o.push(new SFColor(c[0], c[1], c[2])); return mf('MFColor', o); }
      case 'MFVec3f': { const o = []; if (isTyped(v)) for (let i = 0; i + 2 < v.length; i += 3) o.push(new SFVec3f(v[i], v[i + 1], v[i + 2])); else for (const c of v) o.push(new SFVec3f(c[0], c[1], c[2])); return mf('MFVec3f', o); }
      case 'SFColorRGBA': return new SFColorRGBA(v[0], v[1], v[2], v[3]);
      case 'MFColorRGBA': { const o = []; for (const c of v) o.push(new SFColorRGBA(c[0], c[1], c[2], c[3])); return mf('MFColorRGBA', o); }
      case 'MFString': return mf('MFString', v);
      case 'MFFloat': case 'MFInt32': case 'MFTime': return Array.from(v);
      case 'SFNode': return v ? wrap(v) : null;
      case 'MFNode': return mfNode(v);
      default: return v;
    }
  }
  const flat3 = (a) => { const o = []; for (const c of a) o.push(c.r ?? c.x ?? c[0], c.g ?? c.y ?? c[1], c.b ?? c.z ?? c[2]); return o; };
  function fromSAI(type, v, cur) {
    switch (type) {
      case 'SFColor': return Array.isArray(v) ? v : [v.r, v.g, v.b];
      case 'SFVec2f': return [v.x, v.y];
      case 'SFVec3f': return Array.isArray(v) ? v : [v.x, v.y, v.z];
      case 'SFVec4f': return [v.x, v.y, v.z, v.w];
      case 'SFColorRGBA': return Array.isArray(v) ? v : [v.r, v.g, v.b, v.a];
      case 'MFColorRGBA': return Array.from(v, (c) => [c.r, c.g, c.b, c.a]);
      case 'MFVec2f': if (isTyped(v)) { const o = []; for (let i = 0; i + 1 < v.length; i += 2) o.push([v[i], v[i + 1]]); return o; } return Array.from(v, (c) => [c.x, c.y]);
      case 'SFRotation': return Array.isArray(v) ? v : [v.x, v.y, v.z, v.angle];
      case 'MFColor': case 'MFVec3f': { const f = isTyped(v) ? v : flat3(v); if (isTyped(cur)) return Float32Array.from(f); const o = []; for (let i = 0; i + 2 < f.length; i += 3) o.push([f[i], f[i + 1], f[i + 2]]); return o; }
      case 'MFString': return Array.from(v, String);
      case 'MFFloat': case 'MFInt32': case 'MFTime': return isTyped(cur) ? (cur instanceof Int32Array ? Int32Array.from(v) : Float32Array.from(v)) : Array.from(v);
      case 'SFNode': return v ? unwrap(v) : null;
      case 'MFNode': return Array.from(v, unwrap);
      case 'SFBool': return !!v;
      case 'SFFloat': case 'SFTime': case 'SFDouble': case 'SFInt32': return Number(v);
      case 'SFString': return String(v);
      default: return v;
    }
  }
  /* an MF field read from a node answers like X_ITE's field object: the list itself plus setValue / getValue (a flat typed array is accepted, as X_ITE does) */
  function mfField(raw, prop, type, list) {
    return new Proxy(list, {
      get(l, k) {
        if (k === 'setValue') return (v) => { R.receive(raw, prop, coerceFlat(raw, prop, fromSAI(type, v, raw.f[prop]))); };
        if (k === 'getValue') return () => toSAI(type, raw.f[prop]);
        const x = l[k]; return typeof x === 'function' ? x.bind(l) : x;
      },
    });
  }
  /* a field the body reads as a flat typed array (R.FLAT) is kept flat whichever way the page set it: an empty Coordinate parsed from the file starts as a plain list */
  function coerceFlat(raw, prop, r) {
    const T = R.FLAT && R.FLAT[raw.type + '.' + prop];
    if (!T || r instanceof T) return r;
    return T.from(Array.isArray(r) && Array.isArray(r[0]) ? r.flat() : r);
  }
  function unwrap(p) { return (p && rawOf.get(p)) || p; }

  /* a field whose value can be large (vertex attributes, index lists, uniform arrays): reading does not copy, setValue takes a typed array as is */
  function fieldView(raw, prop, type) {
    return {
      getTypeName() { return type; },
      get length() { return raw.f[prop].length; },
      getValue() { return raw.f[prop]; },
      setValue(v) {
        const out = isTyped(v) ? (type === 'MFInt32' ? Int32Array.from(v) : Float32Array.from(v)) : (type === 'MFInt32' ? Int32Array.from(Array.from(v, Number)) : Float32Array.from(Array.from(v, Number)));
        R.receive(raw, prop, out);
      },
    };
  }

  const METHODS = new Set(['getNodeName', 'getNodeTypeName', 'addFieldCallback', 'removeFieldCallback', 'getTypeName', 'getType', 'getName', 'dispose', 'valueOf', 'toString']);
  function wrap(raw) {
    let p = wrappers.get(raw); if (p) return p;
    const target = {};
    p = new Proxy(target, {
      get(_t, prop) {
        if (typeof prop === 'symbol') return undefined;
        switch (prop) {
          case 'getNodeName': return () => raw.def || '';
          case 'getNodeTypeName': return () => raw.type;
          case 'getTypeName': return () => 'SFNode';
          case 'getFieldDefinitions': return () => Object.entries(R.fdefsOf(raw)).map(([name, d]) => ({ name, dataType: d[0], accessType: d[1], getName() { return name; } }));
          case 'addFieldCallback': return (key, field, fn) => { ((raw.cbs ||= {})[field] ||= new Map()).set(key, fn); };
          case 'removeFieldCallback': return (field, key) => { raw.cbs && raw.cbs[field] && raw.cbs[field].delete(key); };
          case 'valueOf': case 'toString': return () => `[${raw.type}${raw.def ? ' ' + raw.def : ''}]`;
        }
        const fd = R.fdefsOf(raw)[prop];
        if (!fd) return undefined;
        if (fd[0] === 'MFVec4f' || (R.saiLazy && R.saiLazy.has(raw.type + '.' + prop))) return fieldView(raw, prop, fd[0]);
        const v = raw.f[prop];
        if (fd[0] === 'MFNode') return mfNode(v, raw);
        if (/^MF/.test(fd[0])) return mfField(raw, prop, fd[0], toSAI(fd[0], v));
        return toSAI(fd[0], v);
      },
      set(_t, prop, value) {
        if (raw._disposed) throw new Error('This X3D node has been disposed.');
        const fd = R.fdefsOf(raw)[prop];
        if (!fd) throw new Error(`${raw.type} has no field ${prop}`);
        if (prop === 'children' && fd[0] === 'MFNode') { raw.f.children = Array.from(value, unwrap); raw.version = (raw.version || 0) + 1; R.hooks.changed(raw, 'children'); return true; }
        const v = coerceFlat(raw, prop, fromSAI(fd[0], value, raw.f[prop]));
        R.receive(raw, prop, v);
        return true;
      },
      has(_t, prop) { return !!R.fdefsOf(raw)[prop] || METHODS.has(prop); },
    });
    wrappers.set(raw, p); rawOf.set(p, raw);
    return p;
  }
  /* live MFNode over a raw array (a node's children, or the scene's roots): push enters the body */
  function mfNode(arr, owner, world) {
    return new Proxy(arr, {
      get(t, prop) {
        if (prop === 'getTypeName') return () => 'MFNode';
        if (prop === 'length') return t.length;
        if (typeof prop === 'string' && /^\d+$/.test(prop)) return t[+prop] ? wrap(t[+prop]) : undefined;
        if (prop === 'push') return (...ns) => { if ((owner && owner._disposed) || (world && world.disposed)) throw new Error('This X3D execution context has been disposed.'); for (const n of ns) { const r = unwrap(n); if (r._disposed) throw new Error('Cannot adopt a disposed X3D node.'); t.push(r); if (BODY) BODY.adopt(r, owner || null); } return t.length; };
        if (prop === Symbol.iterator) return function* () { for (const x of t) yield wrap(x); };
        if (typeof prop === 'string' && typeof Array.prototype[prop] === 'function') return (...a) => Array.prototype[prop].apply(t.map(wrap), a);
        return t[prop];
      },
    });
  }
  const mfNodeFor = (raw, field) => mfNode(raw.f[field], raw);
  // node.children must hand out a live list owned by the node
  const origToSAI = toSAI;

  /* an output event that the page listens to: set the field, call the callbacks, send it down the ROUTEs */
  function fire(node, field, value) {
    if (node._disposed) return;
    node.f[field] = value;
    const cb = node.cbs && node.cbs[field];
    if (cb) { const fd = R.fdefsOf(node)[field], sv = toSAI(fd ? fd[0] : '', value); for (const fn of cb.values()) { try { fn(sv); } catch (e) { console.error(e); } } }
    const rs = node.out && node.out[field];
    if (rs) for (const r of rs) { R.events.queue.push(r, value); }
    R.events.drain();
  }
  /* callbacks only (an output event raised inside the reader, such as a TimeSensor's elapsedTime): no route work, the reader's own emit does that */
  R.hooks.cb = (node, field, value) => {
    const cb = node.cbs && node.cbs[field];
    if (cb) { const fd = R.fdefsOf(node)[field], sv = toSAI(fd ? fd[0] : '', value); for (const fn of cb.values()) { try { fn(sv); } catch (e) { console.error(e); } } }
  };
  R.hooks.fire = fire;
  /* an output the body itself produces (a TimeSensor's fraction_changed, time, isActive) also reaches the page's addFieldCallback listeners, once per timestamp */
  const emitBase = R.events.emit;
  R.events.emit = function (node, field, value) {
    if (node._disposed) return;
    const cb = node.cbs && node.cbs[field];
    if (cb && cb.size && !this.firedOut.has(node.id + '.' + field)) { const fd = R.fdefsOf(node)[field], sv = toSAI(fd ? fd[0] : '', value); for (const fn of cb.values()) { try { fn(sv); } catch (e) { console.error(e); } } }
    return emitBase.call(this, node, field, value);
  };
  R.hooks.changed = (node, field) => { if (BODY) BODY.changed(node, field); const cb = node.cbs && node.cbs[field]; if (cb && !R.rx) { const fd = R.fdefsOf(node)[field], sv = toSAI(fd ? fd[0] : '', node.f[field]); for (const fn of cb.values()) { try { fn(sv); } catch (e) { console.error(e); } } } };
  R.hooks.bind = (node, on) => { if (BODY) BODY.bindViewpoint(node, on); };

  /* ------------------------------------------------------------------ scenes */
  function makeScene(world, isMain) {
    const assertLive = () => { if (world.disposed) throw new Error('This X3D scene has been disposed.'); };
    const sc = {
      _world: world,
      getFidelityReport() { return world.fidelity || null; },
      get rootNodes() { assertLive(); return mfNode(world.children, null, world); },
      addRootNode(n) { assertLive(); const r = unwrap(n); if (r._disposed) throw new Error('Cannot adopt a disposed X3D node.'); world.children.push(r); if (BODY && sc === MAINSCENE) BODY.adopt(r, null); },
      addComponent() {},
      getNamedNode(name) { assertLive(); const n = world.defs.get(name) || (MAINSCENE && MAINSCENE._world.defs.get(name)); if (!n) throw new Error(`Node named '${name}' not found.`); return wrap(n); },
      createNode(type) {
        assertLive();
        const def = Object.hasOwn(R.DEFS, type) ? R.DEFS[type] : null; if (!def) throw new Error(`Unknown node type ${type}`);
        const n = { type, def: null, f: {}, id: R.allocNodeId(), out: null };
        for (const [name, [t, , d]] of Object.entries(def)) { const T = R.FLAT && R.FLAT[type + '.' + name]; n.f[name] = T ? new T(0) : t === 'MFNode' ? [] : R.clone(d); }
        world.nodes.push(n);
        return wrap(n);
      },
      addRoute(a, fa, b, fb) {
        assertLive();
        const A = unwrap(a), Bn = unwrap(b), from = R.resolveField(A, fa, 'out'), to = R.resolveField(Bn, fb, 'in');
        if (A._disposed || Bn._disposed) throw new Error('Cannot route to or from a disposed X3D node.');
        if (!from || !to) throw new Error(`Bad route ${A.type}.${fa} to ${Bn.type}.${fb}`);
        const have = (A.out && A.out[from]) || [];
        if (have.some((r) => r.to === Bn && r.toField === to)) return;
        const r = { from: A, fromField: from, to: Bn, toField: to, label: `${A.def || A.type}.${from} → ${Bn.def || Bn.type}.${to}`, discrete: /^(SFBool|SFTime|SFInt32|SFString)$/.test(R.fieldType(A, from)) };
        ((A.out ||= {})[from] ||= []).push(r); (world.routes ||= []).push(r);
      },
      dispose() {
        if (world.disposed) return false;
        if (world === WORLD || (R.bridge && R.bridge.referencesWorld(world, WORLD))) throw new Error('Cannot dispose a world used by the active scene; detach its nodes or replace the scene first.');
        try {
          if (R.bridge && R.bridge.disposeWorld) return R.bridge.disposeWorld(world);
          world.disposed = true;
          for (const n of world.nodes) { n._disposed = true; n.out = null; if (n.cbs) for (const c of Object.values(n.cbs)) c.clear(); }
          return true;
        } finally {
          if (world.disposed) {
            const nodes = new Set(world.nodes);
            if (BODY) BODY.timeSensors = (BODY.timeSensors || []).filter((n) => !nodes.has(n));
            if (MAINSCENE) for (const [key, n] of MAINSCENE._world.defs) if (nodes.has(n)) MAINSCENE._world.defs.delete(key);
          }
        }
      },
    };
    return sc;
  }

  const gz = async (buf) => { const ds = new DecompressionStream('gzip'); const st = new Blob([buf]).stream().pipeThrough(ds); return new Response(st).text(); };
  /* the single-file build carries its scenes, data and textures as base64 in window.__VFS (keys are paths relative to the page); no request is made for them */
  const b64 = (s) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const relOf = (url) => String(url).replace(location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, ''), '');
  const vfsBytes = (url) => { const v = window.__VFS; const k = v && relOf(url); return k && v[k] ? b64(v[k]) : null; };
  async function fetchWorldText(url) {
    let u = vfsBytes(url);
    if (!u) { const res = await fetch(url); if (!res.ok) throw new Error(`${res.status} for ${url}`); u = new Uint8Array(await res.arrayBuffer()); }
    if (u[0] === 0x1f && u[1] === 0x8b) return gz(u);
    return new TextDecoder().decode(u);
  }
  /* An ImageTexture may list fallbacks (KANSEI lists "../textures/x.png" then "textures/x.png", so one page works from two folder depths). Babylon would request the first one for
     every node, get a 404 each time and only then try the next: thousands of failed requests on a page served from a sub-folder. Probe each distinct candidate once (HEAD, remembered)
     and put the first one that exists at the front. A candidate whose probe fails for a reason other than "not found" keeps its place. Nothing is probed for embedded (single-file) pages. */
  const probed = new Map();
  const probe = (href) => { if (!probed.has(href)) probed.set(href, fetch(href, { method: 'HEAD' }).then((r) => (r.ok ? 1 : r.status === 404 ? 0 : 1), () => 1)); return probed.get(href); };
  async function preferLiveTextureUrls(world, base) {
    if (window.__VFS) return;
    const todo = world.nodes.filter((n) => n.type === 'ImageTexture' && n.f.url && n.f.url.length > 1);
    if (!todo.length) return;
    const abs = (n, u) => { try { return new URL(u, n.base || base).href; } catch { return null; } };
    const lists = new Map();
    for (const n of todo) { const key = n.f.url.map((u) => abs(n, u)).join('|'); if (!lists.has(key)) lists.set(key, []); lists.get(key).push(n); }
    await Promise.all([...lists].map(async ([key, nodes]) => {
      const hrefs = key.split('|'); let pick = 0;
      for (let i = 0; i < hrefs.length; i++) { if (hrefs[i] && (await probe(hrefs[i]))) { pick = i; break; } }
      if (pick > 0) for (const n of nodes) n.f.url = [n.f.url[pick], ...n.f.url.filter((_, i) => i !== pick)];
    }));
  }
  const B = {
    version: 'Babylon ' + (typeof BABYLON !== 'undefined' ? BABYLON.Engine.Version : '?') + ' WebGPU',
    currentScene: null,
    setBrowserOption(k, v) { if (k === 'ContentScale' && BODY) { BODY.engine.setHardwareScalingLevel(1 / Math.max(0.25, v)); } if (BODY && BODY.browserOption) BODY.browserOption(k, v); B._opts = B._opts || {}; B._opts[k] = v; },
    getBrowserOption(k) { return (B._opts || {})[k]; },
    getContext() { return { canvas: BODY.canvas }; },
    addBrowserCallback() {},
    baseURL: '',
    getComponent() { return {}; },
    async loadComponents() {},
    async createX3DFromURL(mfs) {
      const url = new URL(String(mfs[0]), location.href).href;
      const text = await fetchWorldText(url);
      return B.createX3DFromString(text, url);
    },
    async replaceWorld(sc) {
      const world = sc._world;
      if (world.disposed) throw new Error('Cannot replace the world with a disposed X3D scene.');
      MAINSCENE = sc; B.currentScene = sc; WORLD = world;
      BODY.timeSensors = world.nodes.filter((n) => n.type === 'TimeSensor');
      BODY.setWorld(world, sc._base || location.href, (u, base) => vfsResolve(new URL(u, base).href));
    },
    getCurrentTime() { return (performance.timeOrigin + performance.now()) / 1000; },   // the clock the body's TimeSensors run on
    getCurrentFrameRate() { return BODY ? BODY.fps() : 0; },
    nextFrame() { return new Promise((res) => { (BODY.frameWaiters ||= []).push(res); }); },
    getActiveLayer() { return { getViewpoint: () => ({ get description() { return BODY.bound ? BODY.bound.f.description : ''; }, getUserPosition: () => BODY.userPosition() }) }; },
    async loadURL(mfs) {
      const url = new URL(String(mfs[0]), location.href).href;
      const text = await fetchWorldText(url);
      const world = R.parseX3D(text);
      const sc = makeScene(world, true); sc._base = url; for (const n of world.nodes) n.base = url;
      MAINSCENE = sc; B.currentScene = sc; WORLD = world;
      BODY.timeSensors = world.nodes.filter((n) => n.type === 'TimeSensor');
      BODY.setWorld(world, url, (u, base) => vfsResolve(new URL(u, base).href));
      if (world.warnings.length) console.info('[x3d reader]', world.warnings.slice(0, 8).join(' | '));
      return sc;
    },
    async createX3DFromString(xml, baseUrl) {
      const world = R.parseX3D(xml);
      const sc = makeScene(world, false);
      sc._base = baseUrl || B.baseURL || location.href;
      for (const n of world.nodes) n.base = sc._base;
      await preferLiveTextureUrls(world, sc._base);
      // nodes the imported scene owns: its timers run with the body's, and its roots join the main scene when pushed
      if (BODY) { BODY.timeSensors = (BODY.timeSensors || []).concat(world.nodes.filter((n) => n.type === 'TimeSensor')); }
      if (MAINSCENE) for (const [k, v] of world.defs) if (!MAINSCENE._world.defs.has(k)) MAINSCENE._world.defs.set(k, v);
      return sc;
    },
  };
  // nodes with MFNode children: wrap must return a live list owned by the node
  const baseToSAI = toSAI;
  function vfsResolve(url) { const v = window.__VFS, k = v && relOf(url); return k && v[k] && /\.png$/i.test(k) ? 'data:image/png;base64,' + v[k] : url; }

  const X3D = {
    SFColor, SFVec2f, SFVec3f, SFVec4f, SFRotation, SFColorRGBA, MFColor, MFColorRGBA, MFVec3f, MFVec2f, MFFloat, MFInt32, MFString, MFNode, X3DConstants: {},
    getBrowser(sel) { const c = typeof sel === 'string' ? document.querySelector(sel) : sel; return c && c.__browser ? c.__browser : null; },
  };
  window.X3DSAI = { X3D, B, wrap, unwrap, setBody(b) { BODY = b; const c = b.canvas; c.__browser = B; c.browser = B; }, vfsResolve, vfsBytes };
  window.X3D = X3D;
})();

window.__R = R; window.__events = events; window.__bridge = R.bridge; window.__worlds = R.bridge.worlds; window.Body = Body;
})();
