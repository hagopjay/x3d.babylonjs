# Changelog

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
