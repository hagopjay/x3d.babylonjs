# Known problems, traps and open work

For the next person (or agent) changing this repo. Each entry says what happens, where, and what was done. Read it before you touch `src/engine/`.

## Rules of the house

- **Do not edit the extracted files** (`x3d-babylon-core.js`, `x3d-catalogue.js`, `x3d-writer.js`, `x3d-walk-babylon.js`). They are `x3d.webgpu/bridge` from x3d.loom, re-extracted by `npm run sync-loom` (`LOOM=/path/to/x3d.loom`). Fix things in `x3d-babylon-hardening.js` by wrapping a `Body.prototype` method, or upstream in x3d.loom.
- `x3d-extensions.js` is the studio layer that came with the upload. It is not extracted, so it can be edited, but most fixes still live in the hardening file so the two layers stay easy to diff.
- Babylon is pinned to **9.32.0** (all four packages) because that is the version x3d.loom's fixtures were checked on. 9.40.0 exists; bump all four together and run the whole e2e suite, the Node Zoo sweep included.
- After any change, run `npm run build` before `npm run test:e2e`: Playwright reuses a running preview, which serves `dist/` as it was last built.

## Found and fixed while building this repo

| problem | cause | fix (hardening section) |
|---|---|---|
| One zoo scene (ScreenFontStyle) left the camera at NaN, and **every later scene** threw "non-finite AudioParam" from spatial audio | non-finite scene bounds gave a NaN fit pose; the FreeCamera's inertia (`cameraDirection`, `cameraRotation`) kept the NaN after the next scene set a good pose | §14 bounds need six finite components under 1e7; §15 refuses a non-finite pose, resets camera inertia, and re-applies when the view matrix is not finite |
| Fit, grid and fly speed sized to ~900 m in a scene with a Background | `getSceneBounds` counted the sky sphere | §14 skips `infiniteDistance` meshes and sky / aid / background / fog overlay metadata |
| GLB re-imported as a flat picture | same as above | same |
| Every look change (each slider step) rebuilt all shadow generators | `applyAccoutrements` always disposed and recreated them | §13 keeps them while the shadow key (on, resolution, filter, mesh count, lights, node count) is unchanged |
| SSAO attached twice: "reuse a post process not defined as reusable", blank `<x3d-babylon>` with `ao` | the pipeline was built with the camera and then attached again on every look change | §13 builds it with no camera and attaches once per camera |
| A concave IndexedFaceSet face drew a fan across its notch | the studio only ear-clipped when the file said `convex="false"`; most files leave the default TRUE | §4 tests faces with a Newell normal and ear-clips when any is concave |
| "Cannot assign to read only property 'f'" (Extrusion and others) | the concave-face proxy wrote into a frozen record | §4 uses `Object.create` with property descriptors |
| The render loop stopped for good after one throw | `engine.runRenderLoop` drops a callback that throws | §1 counts errors, reports once, still renders; 120 in a row pauses TimeSensors |
| No Viewpoint / NavigationInfo bind stack | neither the core nor the studio kept one | §3 |
| `Body` had no `dispose()`; reloads leaked engines | | §2, checked by the memory test (worlds ≤ 2, geometries / textures / materials / meshes stable) |
| Volume scenes on WebGL2 fetched `vol<N>.vertex.fx` (404) and drew nothing | no GLSL twin for the generated volume shaders | `x3d-wgsl-glsl.js` translates WGSL to GLSL (§16); every one of the 44 distinct programs the engine writes for the zoo compiles and links (`tests/e2e/webgl2-shaders.spec.ts`); flat proxy only if a translation fails; the zoo sweep fails on any 404 or Babylon error |
| One zoo scene's NaN camera (see the first row): the root | a Text with a ScreenFontStyle: the text path reads `size`, which ScreenFontStyle lacks (`pointSize`), so every vertex was NaN | §17 gives it pointSize / 12; fixed upstream on the x3d.loom branch |
| A concave face of 10 um geometry was cut wrong; a 400-corner face took O(n^3) | absolute tolerances in the studio's ear clipper | mapbox `earcut` (set as a global by `engineLoader.ts`) on a face scaled to unit size; tested at 1e-5 scale and on a 400-corner star |
| A shape that appears after load (Inline, an edited children list) cast no shadow | the caster list was made when the look was applied | §13 adopts new meshes on the next frame, without a rebuild |
| Auto mode waited on a black canvas for ever when a WebGPU adapter gave no device (seen headless; also a GPU process restarting) | no deadline on `requestAdapter` / `initAsync`; and the WebGL2 fallback reused the canvas, which can never give a `'webgl2'` context once it gave a `'webgpu'` one | `x3d-extensions.js` init: 10 s / 20 s deadlines in Auto, then WebGL2 on a fresh clone of the canvas; the runtime follows `body.canvas` and notes why (`tests/e2e/fallback.spec.ts`); refolded into x3d.loom |
| Every PixelTexture drew upside down (GeoElevationGrid's corners, both TextureProjector specs) | the core uploaded its rows with `invertY` true, but X3D lists the bottom row first, which is what Babylon's v = 0 reads; pictures symmetric in t hid it | fixed in x3d.loom (`body-br.js`), re-extracted; `tests/e2e/conformance.spec.ts` checks a 2 x 2 picture on a quad and through a projector |
| Each rebuild of a volume added a shader to Babylon's store (`vol<N>`, never removed) and compiled it again | the program was named by a counter | named by a hash of its source in x3d.loom `VolumeData.js`: a rebuilt volume reuses its program (`tests/e2e/conformance.spec.ts`) |
| TextureProjector did nothing on WebGL2 | its Babylon material plugin carried WGSL only | the plugin now carries the same lines in GLSL ES 3.0 (x3d.loom `TextureProjector.js`); both projector specs pass on both backends |
| A ComposedShader without a hand-written port drew with its Material | the core runs WGSL ports found by the hash of the sources, nothing else | on WebGL2 the file's own GLSL runs as written (x3d.loom `composed-glsl.js`): X3D binding attributes and matrices, `x3d_Material`, `x3d_LightSource`, fields by their GLSL type, textures; a program that does not compile falls back to its Material with the compiler's message in a note |
| Khafre, Menkaure and the dunes were missing from the Giza demo; any scene with a Background lost what lies past 900 m | the core's Background / TextureBackground sphere is 900 m across and writes depth | §19 scales it each frame to just inside the camera's far plane (`tests/e2e/demos.spec.ts`); belongs upstream in x3d.loom (`BR.bg`) |
| An instanced demo layer showed as black squares at the origin with glow on | the GlowLayer draws every mesh with its own effect, which binds none of an author ShaderMaterial's attributes | §13 leaves author ShaderMaterials out of the glow layer, or lets them glow with their own material (`metadata.glowOwn`) |
| Switching backend logged "Cannot set properties of null (setting '_sphericalPolynomial')" | Babylon 9.32's lazy `sphericalPolynomial` getter writes through `this._texture` when its async conversion resolves, after the texture was disposed | §18 re-defines the getter to hold the InternalTexture it started with (worth an upstream Babylon issue) |

## Open: Babylon or backend limits

- **Demos.** Their layers write linear colour and the studio's image processing tone-maps them like everything else, so the look was retuned from x3d.threejs (which showed raw shader output). On SwiftShader WebGPU under the test canvas stub, a render-target screenshot taken after a demo ran never completes, so `webgpu.spec.ts` checks the demos in their own test without pictures; WebGL2 checks their pictures. A demo's live layers follow the studio's own open paths (`leaveDemo`); code that calls `runtime.open` directly must call `__x3dStudio.leaveDemo()` first. The Giza splat count at 1.0 (970k instanced quads) is meant for a real GPU; the default is 0.55.

- **Author GLSL shaders and the studio's look.** On WebGL2 a ComposedShader writes its colours as authored, but the studio's image processing (tone mapping, exposure, contrast) still runs over the whole frame, so a shader that writes 0.5 shows brighter than in X_ITE. The x3d.loom runner, which has no look, reads the exact values. On WebGPU a ComposedShader still needs a WGSL port; others draw with their Material. Not covered yet: `x3d_TextureMatrix`, `x3d_FogParameters`, `x3d_ClipPlane`, multi-texture coordinates beyond the first, geometry and tessellation parts.
- **WGSL to GLSL translation covers the subset the engine writes.** `x3d-wgsl-glsl.js` parses and types Babylon's WGSL dialect (functions, let/var, loops, switch, vector maths, 2D/3D textures). It refuses structs, arrays, pointers, `continuing` and `#include`; a shader that uses them draws as a flat proxy with a warning. If x3d.loom starts writing such WGSL, extend the translator (`tests/unit/wgsl-glsl.test.ts` and the corpus in `tests/fixtures/wgsl/` show the shape) or add a GLSL twin. The studio's hand-written GLSL twins (unlit, ribbon, point quad, hatch, vol3d, four glass ports in `x3d-extensions.js`) still take precedence where they exist; the translator produces working versions of all of them too, so the twins can go once the loom branch lands. ComposedShader nodes could also run the file's own GLSL `ShaderPart` on WebGL2 instead of the WGSL port.
- **WebXR needs the WebGL2 backend.** Babylon's WebXR layer does not run on its WebGPU engine. `xrSupport()` says so and the menu explains it; switch backend first.
- **WebGPU in headless Chrome** crashes the page when the WebGPU canvas presents, so `tests/e2e/webgpu.spec.ts` stubs `getContext('webgpu')` as x3d.loom's runner does (WebGPU draws into an offscreen texture; pictures are read through render-target screenshots). It checks the backend, First Light, WGSL-only nodes with no translation and a live switch to WebGL2 and back. Real-GPU runs are still open. Two limits of SwiftShader's WebGPU under the stub: a ray-marched volume frame takes minutes, so volumes are not in this file (x3d.loom's WebGPU lane covers them); and work queued after a render-target screenshot (a second screenshot, an engine dispose for a backend switch) never completes under the stub, so the test reads pixels once, at the end. Check on a real GPU that a second `CreateScreenshotUsingRenderTargetAsync` and a backend switch after a screenshot both work. Also, its adapter request can hang for a second page in one browser, which is why the WebGPU checks share one boot. Expect "No available adapters" warnings in the WebGL2 runs: the core's adapter retry, harmless.
- **Import formats.** Babylon has no FBX, PLY (mesh), 3MF or USDZ loader. They are refused with a message that names x3d.threejs. (Babylon *exports* USDZ and 3MF.)
- **Bundle size.** The UMD `babylon.js` is about 8 MB; the single file is 13.7 MB and the embed script 12.2 MB (2.4 MB gzip). A tree-shaken `@babylonjs/core` ES build would be far smaller but the extracted core reads the global `BABYLON`, so it needs the UMD build. Moving the core to ES imports is an upstream (x3d.loom) change.
- **SwiftShader** logs "GPU stall due to ReadPixels" during screenshots and picking. Harmless; not seen on hardware.

## Open: engine (upstream in x3d.loom)

- The studio grid is sized once per world.
- ScreenFontStyle text is drawn at pointSize / 12 world units, not in screen pixels (a gap in the x3d.loom body; the three.js side has the same gap).

## Where to look first when something breaks

1. The telemetry panel and **Babylon → Profiler**: backend, GPU, draw calls, GPU frame ms.
2. **Babylon → Inspector**: is the mesh there, enabled, with the material you expect?
3. `window.__x3dStudio.runtime.body._frameErrors` and the notes panel.
4. `tests/e2e/zoo-all.spec.ts` opens all 203 zoo scenes in one page, in order; a scene that breaks the next one shows up there and nowhere else.
