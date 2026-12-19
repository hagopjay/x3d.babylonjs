# Changelog

## 1.2.0 (19 Dec 2026)

### Added
- ComposedShader runs the file's own GLSL on WebGL2: the X3D binding's attributes and matrices, `x3d_Material` and `x3d_LightSource` (declared for the author when missing), fields by their GLSL type, textures, and a fallback to the Material when a program does not compile. New Node Zoo scene `ComposedShader.x3d`.
- TextureProjector and TextureProjectorParallel on WebGL2 (the projector's material plugin now has a GLSL version).

### Fixed
- Rebuilding a volume reuses its shader program instead of adding one to Babylon's store each time.
- Every PixelTexture was drawn upside down (seen on GeoElevationGrid and the projector specs).
- Engine re-extracted from x3d.loom: all of x3d.loom's scene specs pass on WebGL2 (see the x3d.loom PR for the WebGPU lane).

## 1.1.0 (19 Dec 2026)

### Added
- WebGL2 draws what the engine writes only in WGSL: `src/engine/x3d-wgsl-glsl.js` is a typed WGSL to GLSL ES 3.0 translator. All 16 volume zoo scenes now draw their render styles on WebGL2 (they were invisible, then a flat stand-in). 44 distinct engine shaders translate, compile and link (`tests/e2e/webgl2-shaders.spec.ts`, `tests/unit/wgsl-glsl.test.ts`).
- WebGPU e2e tests in headless Chrome (`tests/e2e/webgpu.spec.ts`), with x3d.loom's canvas stub.
- Auto mode gives WebGPU a start deadline and falls back to WebGL2 on a fresh canvas (`tests/e2e/fallback.spec.ts`).
- Concave faces through mapbox earcut, on a face scaled to unit size.
- Shapes that appear after load (Inline, edited children) join the shadows on the next frame.

### Fixed
- The root of the NaN camera: a Text with a ScreenFontStyle had no `size`, so every vertex was NaN (now pointSize / 12).
- A frame that threw still drew but was not counted, so frame-based checks saw a frozen viewer.
- The Node Zoo sweep now also fails on 404s and Babylon's logged errors.
- The single-file build's favicon (inlined).
- Switching backend no longer throws from Babylon's spherical-polynomial getter on a disposed environment texture.
- SSAO no longer attaches twice (blank `<x3d-babylon ao>`).

## 1.0.0 (19 Dec 2026)

First release: X3D-Babylon Studio hardened into a standalone viewer, with everything learned on x3d.threejs.

### Added
- Rendering backend switch (Auto / WebGPU / WebGL2), live, with the backend and GPU in the status bar.
- Babylon Inspector v2 on demand; profiler from EngineInstrumentation / SceneInstrumentation (GPU frame time, draw calls, phases).
- SSAO2, depth of field with auto focus, GlowLayer, HighlightLayer selection outline.
- Export of the drawn scene as GLB, glTF, USDZ, 3MF, OBJ, STL; X3D from the live Babylon scene; PNG up to 8192 px; WebM.
- glTF / GLB / OBJ / STL import through Babylon loaders (`walkBabylon` to X3D); FBX, PLY, 3MF, USDZ refused with a hint.
- ClassicVRML (`.x3dv`, `.wrl`, gzipped too) and EXTERNPROTO; X3D JSON.
- WebXR (WebGL2 backend), viewpoint tour, Viewpoint and NavigationInfo bind stacks, NavigationInfo headlight.
- `<x3d-babylon>` web component, Electron desktop app, single-file build, Node Zoo (203 scenes).
- Unit tests (24) and Playwright e2e (18), including a sweep of every zoo scene that fails on page errors, 404s and Babylon errors.

### Fixed (against the uploaded studio)
- Render loop died for good after one throw.
- No `dispose()`: engines leaked on reload.
- Concave IndexedFaceSet faces drew a fan unless the file said `convex="false"`.
- Every look change rebuilt all shadow generators.
- Fit, grid and fly speed counted the Background sky sphere.
- A non-finite fit pose poisoned the camera for every later scene.
- SSAO attached twice ("reuse a post process"), blanking an embedded viewer.
- Volume shaders on WebGL2 were fetched from the server as `.fx` files (404) and drew nothing; now a flat proxy.
- The hardened loading layer from x3d.threejs: scripts off for opened files until allowed, size and bomb caps, entity-expansion refusal, chunked fetches.

See `docs/known-problems.md` for what is still open.
