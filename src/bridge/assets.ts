// A set of files the user handed over together (a multi-file drop, a folder, a .zip): the scene file plus the textures,
// Inlines, fonts, sounds and .bin buffers it names by relative URL. URLs are resolved to blob: URLs, exact path first,
// then case-insensitive, then by file name alone.
import { extOf, fmtBytes, InputError, LIMITS, sniffKind, type InputKind } from './formats';

export interface AssetEntry {
  path: string;     // normalised, '/'-separated, no leading './'
  bytes?: Uint8Array;
  file?: Blob;
  size: number;
}

const norm = (p: string) => decodeURIComponentSafe(p).replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/\.\//g, '/');
function decodeURIComponentSafe(s: string) { try { return decodeURIComponent(s); } catch { return s; } }

function collapse(path: string): string {
  const out: string[] = [];
  for (const seg of path.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') out.pop(); else out.push(seg);
  }
  return out.join('/');
}

const SCENE_PRIORITY: InputKind[] = ['x3d', 'x3dz', 'x3dj', 'gltf', 'glb', 'fbx', 'obj', 'usdz', '3mf', 'stl', 'ply', 'vrml'];

export class AssetBundle {
  private entries = new Map<string, AssetEntry>();
  private lower = new Map<string, string>();
  private byName = new Map<string, string[]>();
  private urls = new Map<string, string>();
  public readonly origin = 'x3d-bundle://local/';

  get size() { return this.entries.size; }
  list(): AssetEntry[] { return [...this.entries.values()]; }

  add(path: string, data: Blob | Uint8Array): void {
    const p = collapse(norm(path));
    if (!p) return;
    const e: AssetEntry = data instanceof Uint8Array ? { path: p, bytes: data, size: data.length } : { path: p, file: data, size: data.size };
    this.entries.set(p, e);
    this.lower.set(p.toLowerCase(), p);
    const base = p.split('/').pop()!.toLowerCase();
    const l = this.byName.get(base) || [];
    if (!l.includes(p)) l.push(p);
    this.byName.set(base, l);
  }

  async bytesOf(path: string): Promise<Uint8Array> {
    const e = this.entries.get(path);
    if (!e) throw new InputError('Missing file in the bundle: ' + path);
    if (e.bytes) return e.bytes;
    return new Uint8Array(await e.file!.arrayBuffer());
  }

  find(ref: string, fromDir = ''): string | null {
    if (!ref) return null;
    if (/^(data|blob|https?|file):/i.test(ref)) return null;
    let r = ref.split(/[?#]/)[0];
    if (r.startsWith(this.origin)) r = r.slice(this.origin.length);
    r = norm(r);
    const cands = [collapse((fromDir ? fromDir + '/' : '') + r), collapse(r)];
    for (const c of cands) { if (this.entries.has(c)) return c; const l = this.lower.get(c.toLowerCase()); if (l) return l; }
    const named = this.byName.get(r.split('/').pop()!.toLowerCase());
    return named && named.length ? named[0] : null;
  }

  urlOf(path: string): string {
    let u = this.urls.get(path);
    if (u) return u;
    const e = this.entries.get(path)!;
    const blob = e.file || new Blob([e.bytes as BlobPart], { type: mimeOf(path) });
    u = URL.createObjectURL(blob);
    this.urls.set(path, u);
    return u;
  }

  /** A resolver for the engine: (url, base) -> fetchable URL. Paths under the bundle's pseudo origin map to blob URLs. */
  resolver(mainPath: string): (u: string, base?: string) => string {
    const mainDir = mainPath.includes('/') ? mainPath.slice(0, mainPath.lastIndexOf('/')) : '';
    return (u: string, base?: string) => {
      if (!u) return u;
      if (/^(data|blob):/i.test(u)) return u;
      let dir = mainDir;
      if (base && base.startsWith(this.origin)) {
        const b = base.slice(this.origin.length);
        dir = b.includes('/') ? b.slice(0, b.lastIndexOf('/')) : '';
      } else if (base && /^blob:/.test(base)) {
        for (const [p, url] of this.urls) if (url === base) { dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''; break; }
      }
      const hit = this.find(u, dir);
      if (hit) return this.urlOf(hit);
      if (/^https?:/i.test(u)) return u;
      try { return new URL(u, base && !base.startsWith(this.origin) ? base : location.href).href; } catch { return u; }
    };
  }

  /** The file to open: a scene file at the shallowest depth, X3D before models. */
  pickMain(): AssetEntry | null {
    const scored = this.list()
      .map((e) => ({ e, kind: sniffKind(e.path, e.bytes ? e.bytes.subarray(0, 64) : new Uint8Array()) }))
      .filter((x) => SCENE_PRIORITY.includes(x.kind) && !/(^|\/)(__MACOSX|\.)/.test(x.e.path) && !(x.kind === 'x3dj' && extOf(x.e.path) === '.json' && !/x3d/i.test(x.e.path) && this.size > 1 && this.list().some((o) => /\.x3d$/i.test(o.path))));
    scored.sort((a, b) => a.e.path.split('/').length - b.e.path.split('/').length || SCENE_PRIORITY.indexOf(a.kind) - SCENE_PRIORITY.indexOf(b.kind) || a.e.path.localeCompare(b.e.path));
    return scored.length ? scored[0].e : null;
  }

  dispose(): void {
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
  }

  static async fromZip(bytes: Uint8Array): Promise<AssetBundle> {
    const { unzip } = await import('fflate');
    const b = new AssetBundle();
    let total = 0, count = 0;
    const files = await new Promise<Record<string, Uint8Array>>((res, rej) =>
      unzip(bytes, {
        filter: (f) => {
          if (f.name.endsWith('/')) return false;
          if (++count > LIMITS.maxZipEntries) return false;
          total += f.originalSize || 0;
          return total <= LIMITS.maxUnzippedBytes;
        },
      }, (err, data) => (err ? rej(new InputError('The .zip could not be read: ' + err.message)) : res(data))),
    );
    if (count > LIMITS.maxZipEntries) throw new InputError(`The .zip holds more than ${LIMITS.maxZipEntries} files; not opened.`);
    if (total > LIMITS.maxUnzippedBytes) throw new InputError(`The .zip unpacks to more than ${fmtBytes(LIMITS.maxUnzippedBytes)}; not opened.`);
    for (const [name, data] of Object.entries(files)) {
      if (name.includes('..') && collapse(norm(name)) !== norm(name)) continue;
      b.add(name, data);
    }
    return b;
  }

  static async fromFiles(files: Array<{ file: File; path?: string }>): Promise<AssetBundle> {
    const b = new AssetBundle();
    // a common leading folder (a dropped directory) is kept: relative URLs inside it still line up
    for (const { file, path } of files) b.add(path || (file as any).webkitRelativePath || file.name, file);
    return b;
  }
}

/** Walk a DataTransfer, folders included (webkitGetAsEntry), into {file, path} pairs. */
export async function filesFromDataTransfer(dt: DataTransfer): Promise<Array<{ file: File; path: string }>> {
  const out: Array<{ file: File; path: string }> = [];
  const items = dt.items ? [...dt.items] : [];
  const entries = items.map((i) => (i.kind === 'file' && (i as any).webkitGetAsEntry ? (i as any).webkitGetAsEntry() : null));
  if (!entries.some(Boolean)) {
    for (const f of [...(dt.files || [])]) out.push({ file: f, path: f.name });
    return out;
  }
  const walk = async (entry: any, prefix: string): Promise<void> => {
    if (!entry) return;
    if (out.length > LIMITS.maxZipEntries) throw new InputError('More than ' + LIMITS.maxZipEntries + ' files dropped.');
    if (entry.isFile) {
      const f: File = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ file: f, path: prefix + f.name });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch: any[] = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e, prefix + entry.name + '/');
      }
    }
  };
  for (const e of entries) await walk(e, '');
  return out;
}

export function mimeOf(path: string): string {
  const e = extOf(path);
  return ({
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ktx2': 'image/ktx2',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm',
    '.x3d': 'model/x3d+xml', '.x3dz': 'model/x3d+xml', '.json': 'application/json', '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream',
    '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.js': 'text/javascript', '.glsl': 'text/plain',
  } as Record<string, string>)[e] || 'application/octet-stream';
}
