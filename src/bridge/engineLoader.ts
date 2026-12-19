import type * as B_TYPES from 'babylonjs';

const G = globalThis as any;
let _readyPromise: Promise<void> | null = null;

export function ensureEngineLoaded(): Promise<void> {
  if (_readyPromise) return _readyPromise;
  _readyPromise = (async () => {
    if (!G.BABYLON) {
      throw new Error('window.BABYLON is not loaded. Verify /vendor/babylon.js.');
    }
    await import('../engine/x3d-catalogue.js');
    await import('../engine/x3d-writer.js');
    await import('../engine/x3d-walk-babylon.js');
    await import('../engine/x3d-babylon-core.js');
    await import('../engine/x3d-extensions.js');
    if (!G.Body || !G.__R || !G.X3DWriter || !G.X3DCAT) {
      throw new Error('Failed to register X3D-Babylon engine globals');
    }
  })();
  return _readyPromise;
}

export function getEngineGlobals() {
  return {
    BABYLON: G.BABYLON as typeof B_TYPES,
    R: G.__R as any,
    BR: G.__bridge as any,
    Body: G.Body as any,
    CAT: G.X3DCAT as any,
    X3DWriter: G.X3DWriter as any,
    X3DWalkBabylon: G.X3DWalkBabylon as any,
    X3DSAI: G.X3DSAI as any,
  };
}
