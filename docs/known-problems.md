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
| Volume scenes on WebGL2 fetched `vol<N>.vertex.fx` (404) and drew nothing | no GLSL twin for generated volume shaders | §16 flat fallback; the zoo sweep now fails on any 404 or Babylon error |

## Open: Babylon or backend limits

- **WebGL2 has no port for some WGSL-only shaders.** The core writes its custom shaders in WGSL. `x3d-extensions.js` has GLSL twins for unlit, ribbon (wide lines), point quads, hatching, `vol3d` and the four named glass ports, and flips the shader language on WebGL2. **VolumeData / IsoSurfaceVolumeData / SegmentedVolumeData** generate one WGSL program per node (`vol<N>`) from their render styles, and those have no twin: Babylon used to fetch `vol<N>.vertex.fx` from the server (404) and the volume was invisible. Hardening §16 now draws them as a flat translucent proxy and warns once; WebGPU draws them properly. *Open work:* a GLSL generator for the volume styles (mirror `V.compile` in the core), or upstream in x3d.loom. On WebGL2, ComposedShader nodes could also run the file's own GLSL `ShaderPart` instead of a WGSL port.
- **WebXR needs the WebGL2 backend.** Babylon's WebXR layer does not run on its WebGPU engine. `xrSupport()` says so and the menu explains it; switch backend first.
- **WebGPU in headless Chrome** crashes the page with SwiftShader WebGPU flags, so the e2e suite runs on WebGL2 only. x3d.loom's harness stubs `getContext('webgpu')`; a real-GPU WebGPU run in CI is open work. Expect four "No available adapters" warnings in headless runs: the core's adapter retry, harmless.
- **Import formats.** Babylon has no FBX, PLY (mesh), 3MF or USDZ loader. They are refused with a message that names x3d.threejs. (Babylon *exports* USDZ and 3MF.)
- **Bundle size.** The UMD `babylon.js` is about 8 MB; the single file is 13.7 MB and the embed script 12.2 MB (2.4 MB gzip). A tree-shaken `@babylonjs/core` ES build would be far smaller but the extracted core reads the global `BABYLON`, so it needs the UMD build. Moving the core to ES imports is an upstream (x3d.loom) change.
- **SwiftShader** logs "GPU stall due to ReadPixels" during screenshots and picking. Harmless; not seen on hardware.

## Open: engine (upstream in x3d.loom)

- `earcutSimple` uses an absolute epsilon (1e-10), so faces of very small-scale geometry (millimetre CAD in metres) can be dropped or mis-split. A relative epsilon (scaled by the face's extent) would fix it.
- Shadow casters are fixed when the look is applied: a mesh that appears later (an Inline, a Switch change) casts no shadow until the next shadow-key change. The node-count term in the key catches most cases.
- The studio grid is sized once per world.
- The ScreenFontStyle NaN probably affects the three.js side too (same reader); not checked there.
- Seven fixtures fail x3d.loom's own fixture runner on loom main (before and after the bind-stack PR): CoordinateChaser, CoordinateDamper, MovieTexture, MultiTextureCoordinate, MultiTextureTransform, PointProperties, StaticGroup (they draw, but their events or texture modes differ from the reference). They open here without errors.

## Where to look first when something breaks

1. The telemetry panel and **Babylon → Profiler**: backend, GPU, draw calls, GPU frame ms.
2. **Babylon → Inspector**: is the mesh there, enabled, with the material you expect?
3. `window.__x3dStudio.runtime.body._frameErrors` and the notes panel.
4. `tests/e2e/zoo-all.spec.ts` opens all 203 zoo scenes in one page, in order; a scene that breaks the next one shows up there and nowhere else.
