// Babylon.js add-ons (glTF/OBJ/STL loaders, serializers, the Inspector) load on first use, so the viewer starts with the core
// only. In the multi-file build they are plain scripts under vendor/; in the single-file build their text is in the bundle and
// runs from a blob: URL (works from file:// too). Each one extends the global BABYLON, as Babylon's UMD files do.
const G = globalThis as any;
const BASE = (import.meta as any).env?.BASE_URL || './';

export type VendorPack = 'loaders' | 'serializers' | 'inspector';
const FILES: Record<VendorPack, string[]> = {
  loaders: ['babylonjs.loaders.min.js'],
  serializers: ['babylonjs.serializers.min.js'],
  inspector: ['babylonjs.loaders.min.js', 'babylonjs.serializers.min.js', 'babylonjs.materials.min.js', 'babylonjs.addons.min.js', 'babylon.inspector-v2.bundle.js'],
};
const READY: Record<VendorPack, () => boolean> = {
  loaders: () => !!G.BABYLON?.GLTFFileLoader || !!G.BABYLON?.SceneLoader?.IsPluginForExtensionAvailable?.('.glb'),
  serializers: () => !!G.BABYLON?.GLTF2Export,
  inspector: () => !!(G.INSPECTOR || G.BABYLON?.Inspector || G.BABYLON?.ShowInspector),
};

const done = new Map<string, Promise<void>>();
let embedded: Promise<Record<string, string> | null> | null = null;

function addScript(src: string): Promise<void> {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = false;
    s.onload = () => res();
    s.onerror = () => rej(new Error('Could not load ' + src.split('/').pop()));
    document.head.appendChild(s);
  });
}

async function loadFile(file: string): Promise<void> {
  let p = done.get(file);
  if (p) return p;
  p = (async () => {
    embedded ||= import('virtual:babylon-vendor').then((m: any) => m.default).catch(() => null);
    const files = await embedded;
    if (files && files[file]) {
      const url = URL.createObjectURL(new Blob([files[file]], { type: 'text/javascript' }));
      try { await addScript(url); } finally { URL.revokeObjectURL(url); }
    } else {
      // <x3d-babylon> sets X3D_VENDOR_BASE to its own folder, so vendor/ is found next to the script and not next to the page
      await addScript((G.X3D_VENDOR_BASE || BASE) + 'vendor/' + file);
    }
  })();
  done.set(file, p);
  p.catch(() => done.delete(file));
  return p;
}

/** Loads a pack once; later calls return the same promise. */
export async function loadVendor(pack: VendorPack): Promise<void> {
  if (!G.BABYLON) throw new Error('Babylon.js is not loaded');
  if (READY[pack]()) return;
  for (const f of FILES[pack]) await loadFile(f);
}
