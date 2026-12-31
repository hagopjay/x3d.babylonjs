# Changelog

## Unreleased

### Fixed
- What a scene does over time, found by playing two scenes that must play the same (`tests/unit/behaviour.test.ts`, `tests/e2e/behaviour.spec.ts`). The repairs are made in x3d.loom and extracted here:
  - `TimeSensor`: an input is answered in the same timestamp; `cycleTime` is the moment the cycle began; a new `cycleInterval` keeps the place in the cycle; `loop` FALSE ends with the current cycle (8.2.4, 8.4.1).
  - The same `ROUTE` written twice is one (4.4.8.2).
  - `IntegerSequencer` has `next` and `previous`; a damper with `tau` 0 passes the value on at once; a list of vectors can enter any field of its type.
  - `ProximitySensor` works.
  - `TouchSensor`: `isActive` is TRUE from the press to the release, and `touchTime` goes out at the release (20.4.4).
- Tone mapping (`neutral`, `aces`, `standard`) was silently switched off whenever the post-process pipeline was on. It now applies, so scenes look darker and less washed out than before.
- A `Background` sky keeps its authored colour under the post-process pipeline instead of being gamma encoded twice.
- Seven departures from ISO/IEC 19775-1, found by drawing two files that mean the same scene and comparing the pictures (hardening section 20, `tests/e2e/laws.spec.ts`):
  - `Transform`: a scale along tilted axes (`scaleOrientation`) lost its shear and came out as a plain, wrong scale (10.4.4).
  - `LOD` was skipped, with everything in it. Its level now follows the distance to its center (23.4.3).
  - `TriangleStripSet` drew nothing (11.4.13).
  - `TextureTransform`: `translation` and `center` did nothing, and the factors acted in another order than the standard gives (18.4.8).
  - `IndexedFaceSet`: `colorIndex` and `normalIndex` were ignored with one colour or normal per face (13.3.6).
  - `Cylinder` ignored `top`, `bottom` and `side` (13.3.3).
  - A lamp with `global` FALSE in a group without shapes lit the whole world (17.2.1).
- A `UNIT` statement for angles is applied: rotations, fields of view and other angles are read in the declared unit (4.3.6). Other units are still only reported.

### Added
- `Inline` (`.x3d` and `.glb` / `.gltf`), `Sound` and `AudioClip` (x3d.loom Babylon bridge).
- A looping `AudioClip` with no `startTime` starts at load, and audio resumes on the first click, tap or key.
- The embed loads the glTF loader from `vendor/` next to `x3d-babylon.js`.

## 1.3.0 (19 Dec 2026)

### Added
- **Demos menu** with three interactive demos ported from x3d.threejs, each an X3D scene plus live Babylon layers, with a control panel, presets and `?demo=<id>&<control>=<value>` links:
  - **Fusion Field Lab**: exact magnetic cages (tokamak, heliotron, stellarator) with ion comets and a glow floor; comets get a GlowLayer halo.
  - **Khufu, stone by stone**: the Great Pyramid as up to 970,654 stone splats, now **oriented, GPU-lit surfels** (elliptical quads in the plane of each face, stretched along the course, drawn opaque with a discard: no sorting, no holes at grazing angles, the same on WebGPU and WebGL2), on a relightable Giza plateau with a far-plane sky, a torch that lights both the splats and the X3D buildings, and a build-it-course-by-course mode.
  - **Winter Village** (the winter market): GPU snowfall (26,000 instanced flakes, CPU only sets uniforms), an aurora curtain on the far plane, metallic ornaments as thin instances, string lights with GlowLayer halos, chimney smoke, shooting stars; fog and lights driven through X3D Fog and light fields. New **Miniature** (depth of field) toggle and **Snow globe** preset.
- Every demo shader is written once in WGSL; WebGL2 draws the translation (`tests/unit/wgsl-glsl.test.ts` translates all of them).
- `window.__x3dStudio.openDemo(id, params)`, `.leaveDemo()` and `.demo` for automation.

### Fixed
- **A Background or TextureBackground hid everything past 900 m.** The core draws the sky sphere 900 m across with depth writes; it is now scaled each frame to just inside the far plane (hardening §19). Seen on Giza: Khafre, Menkaure and the dunes were missing.
- The GlowLayer drew author ShaderMaterials (instanced sprites, skies, ComposedShader) with its own effect, so an instanced cloud landed as black occluders at the origin; such meshes are now left out unless they ask to glow with their own material (`metadata.glowOwn`).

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
