// Entry of dist-embed/x3d-babylon.js: one ES module that brings Babylon.js with it and defines <x3d-babylon>.
// The x3d engine files are classic scripts that read the global BABYLON, so it is set before they are evaluated.
import * as BABYLON_NS from 'babylonjs';

const G = globalThis as any;
if (!G.BABYLON) G.BABYLON = (BABYLON_NS as any).default ?? BABYLON_NS;
G.X3D_VENDOR_BASE ??= import.meta.url.replace(/[^/]*$/, ''); // vendor/ (the glTF loader) sits next to this file
const ready = import('./x3d-babylon');
export default ready;
