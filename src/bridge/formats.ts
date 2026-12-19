// Input formats: sniffing, size limits, gzip, X3D JSON encoding -> XML, and the Babylon-loadable model formats
// (glTF/GLB, OBJ+MTL, STL) turned into X3D through x3d.export's walkBabylon + X3DWriter.

export type InputKind =
  | 'x3d'      // X3D XML encoding (.x3d, .xml)
  | 'x3dz'     // gzip-compressed X3D XML
  | 'x3dj'     // X3D JSON encoding (.x3dj, .json)
  | 'vrml'     // ClassicVRML (.x3dv, .wrl, gzipped .x3dvz / .wrz): converted to XML by vrml.ts
  | 'gltf' | 'glb' | 'obj' | 'stl' | 'ply' | 'fbx' | '3mf' | 'usdz'
  | 'zip'
  | 'unknown';

export const MODEL_KINDS: InputKind[] = ['gltf', 'glb', 'obj', 'stl', 'ply', 'fbx', '3mf', 'usdz'];
export const SCENE_EXTENSIONS = ['.x3d', '.x3dz', '.x3dj', '.json', '.xml', '.gz', '.gltf', '.glb', '.obj', '.stl', '.ply', '.fbx', '.3mf', '.usdz', '.zip', '.x3dv', '.wrl', '.x3dvz', '.wrz'];

/** Hard limits for files a user hands the viewer (the engine applies its own to Inline: 32 MB, 128 MB unzipped). */
export const LIMITS = {
  maxInputBytes: 512 * 1024 * 1024,
  maxUnzippedBytes: 1024 * 1024 * 1024,
  maxZipEntries: 20000,
};

export class InputError extends Error {
  constructor(message: string, public readonly hint?: string) {
    super(message);
    this.name = 'InputError';
  }
}

export function extOf(name: string): string {
  const clean = name.split(/[?#]/)[0].toLowerCase();
  const i = clean.lastIndexOf('.');
  return i >= 0 ? clean.slice(i) : '';
}

export function sniffKind(name: string, head: Uint8Array): InputKind {
  const ext = extOf(name);
  const b = head;
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    return ext === '.3mf' ? '3mf' : ext === '.usdz' ? 'usdz' : 'zip';
  }
  if (b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b) return ext === '.x3dvz' || ext === '.wrz' ? 'vrml' : 'x3dz';
  if (b.length >= 4 && b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46) return 'glb'; // "glTF"
  const text = new TextDecoder().decode(b.subarray(0, Math.min(b.length, 2048))).replace(/^\uFEFF/, '').trimStart();
  if (text.startsWith('#X3D') || text.startsWith('#VRML')) return 'vrml';
  if (text.startsWith('<')) return 'x3d';
  if (text.startsWith('{')) {
    if (/"X3D"\s*:/.test(text)) return 'x3dj';
    if (/"asset"\s*:/.test(text) || ext === '.gltf') return 'gltf';
    return ext === '.json' || ext === '.x3dj' ? 'x3dj' : 'unknown';
  }
  if (text.startsWith('solid') && ext === '.stl') return 'stl';
  if (text.startsWith('ply')) return 'ply';
  if (text.startsWith('Kaydara FBX Binary') || ext === '.fbx') return 'fbx';
  switch (ext) {
    case '.x3d': case '.xml': return 'x3d';
    case '.x3dz': return 'x3dz';
    case '.x3dj': case '.json': return 'x3dj';
    case '.x3dv': case '.wrl': return 'vrml';
    case '.gltf': return 'gltf';
    case '.glb': return 'glb';
    case '.obj': return 'obj';
    case '.stl': return 'stl';
    case '.ply': return 'ply';
    case '.3mf': return '3mf';
    case '.usdz': return 'usdz';
    case '.zip': return 'zip';
  }
  if (/^(v|vn|vt|f|o|g|mtllib|usemtl)\s/m.test(text)) return 'obj';
  return 'unknown';
}

/** gunzip with an output cap, so a small hostile .x3dz cannot fill memory. */
export async function gunzipLimited(bytes: Uint8Array, max = LIMITS.maxUnzippedBytes): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined' || typeof Blob === 'undefined' || typeof (Blob.prototype as any).stream !== 'function') {
    // no DecompressionStream: fflate's streaming Gunzip, stopped as soon as the output passes the limit
    // (gunzipSync would allocate the whole output first)
    const { Gunzip } = await import('fflate');
    const parts: Uint8Array[] = [];
    let total = 0, over = false;
    const g = new Gunzip((chunk) => { if (over) return; total += chunk.length; if (total > max) over = true; else parts.push(chunk); });
    const STEP = 1 << 16;
    for (let i = 0; i < bytes.length && !over; i += STEP) g.push(bytes.subarray(i, Math.min(bytes.length, i + STEP)), i + STEP >= bytes.length);
    if (over) throw new InputError(`The unzipped file is larger than ${fmtBytes(max)}; not opened.`);
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new InputError(`The unzipped file is larger than ${fmtBytes(max)}; not opened.`);
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function decodeText(bytes: Uint8Array): string {
  // UTF-16 with a BOM is rare but legal XML
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  return new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
}

export function fmtBytes(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

/** Reject a document type declaration with entity declarations: the reader needs none, and they are the billion-laughs vector. */
export function guardXml(xml: string): string {
  const head = xml.slice(0, 64 * 1024);
  if (/<!DOCTYPE[^>]*\[[\s\S]*?<!ENTITY/i.test(head)) {
    throw new InputError('This file declares XML entities in its DOCTYPE, which X3D does not need; it was not opened.', 'Remove the internal DTD subset ( [ <!ENTITY ...> ] ) from the DOCTYPE.');
  }
  return xml;
}

// ---------------------------------------------------------------------------------------------
// X3D JSON encoding (ISO/IEC 19776-5) -> X3D XML encoding
// ---------------------------------------------------------------------------------------------
const xmlAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
const mfString = (a: unknown[]) => a.map((s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(' ');

function attrValue(key: string, v: unknown): string {
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x === 'string')) return mfString(v);
    return v.map((x) => (Array.isArray(x) ? x.join(' ') : typeof x === 'boolean' ? String(x) : String(x))).join(' ');
  }
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') throw new InputError(`X3D JSON: attribute ${key} holds an object.`);
  return String(v);
}

function jsonElement(name: string, body: any, containerField: string | null, out: string[], depth: number): void {
  if (depth > 1000) throw new InputError('X3D JSON: nested more than 1000 deep.');
  if (name === '#comment' || name.startsWith('#comment')) {
    const c = Array.isArray(body) ? body.join(' ') : String(body);
    out.push('<!--' + c.replace(/--/g, '- -') + '-->');
    return;
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new InputError(`X3D JSON: <${name}> is not an object.`);
  }
  const attrs: string[] = [];
  const kids: string[] = [];
  let text: string | null = null;
  if (containerField && containerField !== 'children') attrs.push(`containerField="${xmlAttr(containerField)}"`);
  for (const [k, v] of Object.entries(body)) {
    if (k.startsWith('@')) {
      attrs.push(`${k.slice(1)}="${xmlAttr(attrValue(k, v))}"`);
    } else if (k.startsWith('-')) {
      const cf = k.slice(1);
      const list = Array.isArray(v) ? v : [v];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        for (const [childName, childBody] of Object.entries(item)) jsonElement(childName, childBody, cf, kids, depth + 1);
      }
    } else if (k === '#sourceCode' || k === '#sourceText') {
      text = Array.isArray(v) ? v.join('\n') : String(v);
    } else if (k.startsWith('#comment')) {
      jsonElement('#comment', v, null, kids, depth + 1);
    } else if (Array.isArray(v)) {
      // statements: meta, component, unit, field, fieldValue, connect, ROUTE, IMPORT, EXPORT, ProtoDeclare ...
      for (const item of v) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const keys = Object.keys(item);
          if (keys.length === 1 && /^[A-Z#]/.test(keys[0]) && typeof item[keys[0]] === 'object' && !keys[0].startsWith('@')) jsonElement(keys[0], item[keys[0]], null, kids, depth + 1);
          else jsonElement(k, item, null, kids, depth + 1);
        }
      }
    } else if (v && typeof v === 'object') {
      jsonElement(k, v, null, kids, depth + 1);
    }
  }
  const open = '<' + name + (attrs.length ? ' ' + attrs.join(' ') : '');
  if (!kids.length && text === null) { out.push(open + '/>'); return; }
  out.push(open + '>');
  if (text !== null) out.push('<![CDATA[' + text.replace(/]]>/g, ']]]]><![CDATA[>') + ']]>');
  out.push(...kids);
  out.push('</' + name + '>');
}

export function x3dJsonToXml(jsonText: string): string {
  let doc: any;
  try { doc = JSON.parse(jsonText); } catch (e: any) { throw new InputError('X3D JSON does not parse: ' + (e?.message || e)); }
  const root = doc && doc.X3D;
  if (!root || typeof root !== 'object') throw new InputError('X3D JSON: there is no top-level "X3D" object.');
  const body: any = {};
  for (const [k, v] of Object.entries(root)) if (k !== 'encoding' && k !== 'JSON schema' && k !== '$schema') body[k] = v;
  if (!body['@version']) body['@version'] = '4.0';
  if (!body['@profile']) body['@profile'] = 'Full';
  const out: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  jsonElement('X3D', body, null, out, 0);
  return out.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Babylon.js model formats -> X3D
// ---------------------------------------------------------------------------------------------
export interface ModelImportResult {
  xml: string;
  losses: string[];
  stats: { meshes: number; triangles: number; materials: number; animations: number };
}

/** What Babylon's own loaders read. FBX, 3MF, USDZ and mesh PLY have no Babylon loader (x3d.threejs reads them). */
export const UNSUPPORTED_MODELS: Partial<Record<InputKind, string>> = {
  fbx: 'Babylon.js has no FBX loader. Convert the file to glTF (Blender, FBX2glTF), or open it in x3d.threejs.',
  '3mf': 'Babylon.js reads no 3MF (it writes it: Export > 3MF). Convert to glTF or STL, or open it in x3d.threejs.',
  usdz: 'Babylon.js reads no USDZ (it writes it: Export > USDZ). Convert to glTF, or open it in x3d.threejs.',
  ply: "Babylon's PLY loader reads Gaussian splats only, not meshes. Convert the mesh to glTF or STL, or open it in x3d.threejs.",
};

export async function importModelAsX3D(
  kind: InputKind,
  bytes: Uint8Array,
  name: string,
  resolve: (u: string) => string,
): Promise<ModelImportResult> {
  const G = globalThis as any;
  if (UNSUPPORTED_MODELS[kind]) throw new InputError(`${kind.toUpperCase()} files are not read by x3d.babylonjs.`, UNSUPPORTED_MODELS[kind]);
  const { loadVendor } = await import('./vendor');
  await loadVendor('loaders');
  const B = G.BABYLON;
  const ext = kind === 'glb' ? '.glb' : kind === 'gltf' ? '.gltf' : kind === 'obj' ? '.obj' : kind === 'stl' ? '.stl' : '';
  if (!ext) throw new InputError(`Not a model format: ${kind}`);
  // A headless engine: the loaders build meshes and materials, nothing is drawn.
  const engine = new B.NullEngine();
  const scene = new B.Scene(engine);
  // right-handed like X3D: the glTF loader then adds no handedness flip and the coordinates arrive as written
  scene.useRightHandedSystem = true;
  const losses: string[] = [];
  const pre0 = B.Tools.PreprocessUrl;
  // the files next to the model (glTF buffers and textures, OBJ .mtl and textures) come from the bundle or the web
  B.Tools.PreprocessUrl = (u: string) => (/^(data|blob):/.test(u) ? u : resolve(u.replace(/^\.\//, '')));
  let animations = 0;
  try {
    const data: any = kind === 'obj' || kind === 'gltf' ? decodeText(bytes) : bytes;
    if (B.OBJFileLoader) { B.OBJFileLoader.SKIP_MATERIALS = false; B.OBJFileLoader.MATERIAL_LOADING_FAILS_SILENTLY = true; }
    let container: any;
    try {
      container = await B.LoadAssetContainerAsync(kind === 'obj' || kind === 'gltf' ? 'data:' + data : data, scene, { pluginExtension: ext, rootUrl: '', name });
    } catch {
      // older signature / plugins that want a string scene file
      const src = typeof data === 'string' ? 'data:' + data : new File([bytes as BlobPart], name);
      container = await B.SceneLoader.LoadAssetContainerAsync('', src, scene, undefined, ext);
    }
    container.addAllToScene();
    animations = (container.animationGroups || []).length;
    for (const ag of container.animationGroups || []) { try { ag.stop(); ag.reset(); } catch { /* ignore */ } }
    if (animations) losses.push(`${animations} animation group(s) not converted (x3d.anim can bake them into TimeSensor + interpolators)`);
    const skinned = scene.meshes.filter((m: any) => m.skeleton).length;
    if (skinned) losses.push(`${skinned} skinned mesh(es) written in their bind pose (no HAnim skin conversion)`);
    let meshes = 0, triangles = 0;
    const mats = new Set<any>();
    for (const m of scene.meshes) {
      if (!m.getTotalVertices || !m.getTotalVertices()) continue;
      meshes++;
      triangles += (m.getTotalIndices ? m.getTotalIndices() : 0) / 3;
      if (m.material) mats.add(m.material);
    }
    scene.cameras.slice().forEach((c: any) => c.dispose());
    scene.lights.slice().forEach((l: any) => l.dispose());
    const walked = G.X3DWalkBabylon.walkBabylon({ BABYLON: B, scene, convention: 'physical' });
    const out = G.X3DWriter.write(walked.ir, { generator: 'x3d.babylonjs import (' + kind + ')' });
    const meta = `<WorldInfo title="${xmlAttr(name)}" info='"Imported from ${xmlAttr(name)} (${kind.toUpperCase()}) by x3d.babylonjs"'/>`;
    const xml = String(out.xml).replace(/<Scene>/, '<Scene>\n    ' + meta);
    return { xml, losses: [...losses, ...(walked.losses || []), ...(out.losses || [])], stats: { meshes, triangles: Math.round(triangles), materials: mats.size, animations } };
  } catch (e: any) {
    if (e instanceof InputError) throw e;
    throw new InputError(`Babylon could not read ${name}: ${String(e?.message || e).slice(0, 300)}`, 'The file may be damaged, or use an extension (Draco, KTX2, meshopt) that needs a decoder from the web.');
  } finally {
    B.Tools.PreprocessUrl = pre0;
    try { scene.dispose(); engine.dispose(); } catch { /* ignore */ }
  }
}

// ---------------------------------------------------------------------------------------------
// X3D XML encoding -> X3D JSON encoding (typed by the X3DUOM 4.1 catalogue)
// ---------------------------------------------------------------------------------------------
const STATEMENTS = new Set(['meta', 'component', 'unit', 'field', 'fieldValue', 'connect', 'IS', 'ProtoInterface', 'ProtoBody', 'ROUTE', 'IMPORT', 'EXPORT']);

function splitMFString(s: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push(m[1].replace(/\\(.)/g, '$1'));
  return out.length || !s.trim() ? out : [s];
}

function typedValue(type: string | undefined, raw: string): unknown {
  if (!type) return raw;
  if (type === 'MFString') return splitMFString(raw);
  if (type === 'SFString') return raw;
  if (type === 'SFBool') return raw.trim() === 'true' || raw.trim() === 'TRUE';
  if (type === 'MFBool') return raw.trim().split(/[\s,]+/).filter(Boolean).map((x) => x === 'true' || x === 'TRUE');
  if (/^(SF|MF)(Int32|Float|Double|Time|Vec|Color|Rotation|Matrix|Image|Quaternion)/.test(type)) {
    const nums = raw.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (/^SF(Int32|Float|Double|Time)$/.test(type)) return nums[0] ?? 0;
    return nums;
  }
  return raw;
}

export function x3dXmlToJson(xml: string, catalogue: any): string {
  const doc = new DOMParser().parseFromString(guardXml(xml), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new InputError('The XML does not parse.');
  const root = doc.documentElement;
  if (root.nodeName !== 'X3D') throw new InputError('The root element is not <X3D>.');
  const nodes = (catalogue && catalogue.nodes) || {};
  const convert = (el: Element, fieldDefs?: Record<string, string>): any => {
    const C = nodes[el.nodeName];
    const out: any = {};
    for (const a of Array.from(el.attributes)) {
      if (a.name === 'containerField' || a.name.startsWith('xmlns') || a.name.includes(':')) continue;
      const t = C && C.fields[a.name] ? C.fields[a.name][0] : fieldDefs ? fieldDefs[a.name] : undefined;
      out['@' + a.name] = a.name === 'DEF' || a.name === 'USE' ? a.value : typedValue(t, a.value);
    }
    if (el.nodeName === 'fieldValue' && fieldDefs && out['@name'] && out['@value'] !== undefined) {
      out['@value'] = typedValue(fieldDefs[out['@name']], String(el.getAttribute('value')));
    }
    if (el.nodeName === 'field' && out['@value'] !== undefined && out['@type']) out['@value'] = typedValue(String(out['@type']), String(el.getAttribute('value')));
    const localFields: Record<string, string> = {};
    for (const c of Array.from(el.children)) if (c.nodeName === 'field') localFields[c.getAttribute('name') || ''] = c.getAttribute('type') || '';
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === 8) { (out['#comment'] ||= []).push((child as Comment).data.trim()); continue; }
      if (child.nodeType === 4 || (child.nodeType === 3 && /\S/.test(child.nodeValue || '') && /^(Script|ShaderPart|ShaderProgram)$/.test(el.nodeName))) {
        (out['#sourceCode'] ||= []).push(...String(child.nodeValue).split('\n'));
        continue;
      }
      if (child.nodeType !== 1) continue;
      const ce = child as Element;
      const name = ce.nodeName;
      if (el.nodeName === 'head' || STATEMENTS.has(name) && name !== 'ROUTE' || name === 'ProtoDeclare' && el.nodeName !== 'Scene') {
        if (name === 'ProtoInterface' || name === 'ProtoBody' || name === 'IS') { out[name] = convert(ce, localFields); continue; }
        (out[name] ||= []).push(convert(ce, name === 'fieldValue' ? protoFieldTypes(ce) : localFields));
        continue;
      }
      const cf = ce.getAttribute('containerField') || (nodes[name] ? nodes[name].cf : 'children') || 'children';
      const key = '-' + (name === 'ROUTE' || name === 'ProtoDeclare' || name === 'ExternProtoDeclare' || name === 'ProtoInstance' && !ce.getAttribute('containerField') ? (el.nodeName === 'Scene' || el.nodeName === 'ProtoBody' ? 'children' : cf) : cf);
      (out[key] ||= []).push({ [name]: convert(ce, name === 'ProtoInstance' ? undefined : localFields) });
    }
    return out;
  };
  const protoFieldTypes = (_fv: Element): Record<string, string> => ({});
  const body = convert(root);
  const json = { X3D: { encoding: 'UTF-8', $schema: 'https://www.web3d.org/specifications/x3d-4.0-JSONSchema.autogenerated.json', ...body } };
  return JSON.stringify(json, null, 1);
}
