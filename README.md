# x3d.babylonjs

**A standalone X3D 4.0 / 4.1 viewer and studio on Babylon.js 9.** Drop in an `.x3d` (or ClassicVRML, X3D JSON, glTF, OBJ, a folder or a `.zip`), look at it on **WebGPU or WebGL2**, open the **Babylon Inspector** on the live scene, profile it with Babylon's **GPU instrumentation**, step into it in **WebXR**, and take it back out as X3D, glTF, USDZ, 3MF, OBJ, STL, a poster-size PNG or a WebM recording.

![First Light sample](docs/first-light.jpg)

The engine is the **x3d.loom Babylon bridge**: the shared X3D reader the three.js bridge also uses, the Babylon body from `x3d.webgpu/bridge`, the X3DUOM 4.1 catalogue, the x3d.export writer and the `walkBabylon` walker. This repo wraps it in a studio and a hardened layer; it does not fork it (`npm run sync-loom` re-extracts it, byte for byte).

Its sibling is [x3d.threejs](https://github.com/hagopjay/x3d.threejs). The two share the studio, the loading and safety layer, the tests and the Node Zoo. Where they differ, each leans on what its engine does best: three.js has the path tracer and more import formats; Babylon has a native WebGPU backend, the Inspector, built-in instrumentation, WebXR and the glTF/USDZ/3MF serializers.

## Run it

```bash
npm ci
npm run dev            # http://127.0.0.1:5174
npm run build          # dist/: a static site (GitHub Pages, any host); Babylon add-ons in dist/vendor/, loaded on demand
npm run build:single   # dist-single/x3d-babylonjs.html: one 13.7 MB file that opens from disk, add-ons and Node Zoo included
npm run build:embed    # dist-embed/x3d-babylon.js: the <x3d-babylon> web component, plus a demo page
npm run desktop        # the same studio as an Electron app (dist:linux / dist:win / dist:mac to package it)
```

Link to a scene: `?url=https://…/scene.x3d`, `?sample=first-light`, `?zoo=Extrusion.x3d`. The server must allow CORS.

Or a demo, with any control preset: `?demo=fusion`, `?demo=giza&sunEl=-10&torch=1`, `?demo=holiday&tilt=1&snow=0.9`.

## Demos

| | |
|---|---|
| ![Fusion Field Lab](docs/demo-fusion.jpg) | **Fusion Field Lab**: exact magnetic cages (tokamak, heliotron, stellarator) traced as field lines, with ion comets, plasma dust and a glow floor. |
| ![Khufu, stone by stone](docs/demo-giza.jpg) | **Khufu, stone by stone**: the Great Pyramid as up to 970,654 oriented, GPU-lit stone surfels on a relightable X3D Giza plateau. Move the sun, build it course by course, re-tint the stone, or turn the lights out and explore by torchlight. |
| ![Winter Village](docs/demo-village.jpg) | **Winter Village**: a procedural holiday market square with GPU snowfall, an aurora, glowing string lights, smoke and shooting stars. Try the *Snow globe* preset (depth of field). |

Each demo is a real X3D 4.1 scene (Save exports it) plus Babylon layers written once in WGSL, so they draw the same on WebGPU and WebGL2. Code: `src/demos/`.

## Why Babylon

| | what you get here |
|---|---|
| **WebGPU first** | `Babylon → Rendering backend`: Auto (WebGPU when the browser has an adapter, else WebGL2), WebGPU, or WebGL2. Switching rebuilds the engine and reopens the scene in place; the status bar names the backend and GPU. On WebGL2 the engine's WGSL-only shaders (volume rendering styles, wide lines, point sprites, hatching) are translated to GLSL on the fly, so both backends draw the same scene. The other way round, an X3D ComposedShader's own GLSL runs as written on WebGL2, with the X3D binding's matrices, material, lights and fields. |
| **Inspector** | `F12`-style Babylon Inspector v2 over the live scene: every mesh, material, texture, light, pipeline and effect layer, editable. Loaded only when opened. |
| **Profiler** | `Babylon → Profiler`: GPU frame time, draw calls, active meshes, vertices, frame / render / evaluate phases (EngineInstrumentation + SceneInstrumentation). Shown in the telemetry panel. |
| **Post-FX** | Babylon's DefaultRenderingPipeline (tone mapping, bloom, FXAA, MSAA, vignette, grain, sharpen, chromatic aberration, **depth of field** with auto focus on the orbit centre), **SSAO2**, **GlowLayer** for emissive materials, HighlightLayer selection outline. |
| **Export** | Babylon serializers: GLB, glTF (embedded), USDZ (AR Quick Look), 3MF (printing), OBJ, STL; plus X3D from the live Babylon scene (`walkBabylon`). |
| **WebXR** | Immersive VR / AR through Babylon's WebXR helper, starting at the bound Viewpoint (WebGL2 backend). |
| **Context loss** | Babylon rebuilds a lost WebGL context itself; the studio just reports it. |

## What it opens

| input | how |
|---|---|
| `.x3d`, `.xml` | X3D XML encoding, 4.0 and 4.1 |
| `.x3dz`, `.gz` | gzip, streamed with a 1 GB cap |
| `.x3dj`, `.json` | X3D JSON encoding, converted to XML |
| `.x3dv`, `.wrl`, `.x3dvz`, `.wrz` | ClassicVRML (X3D classic encoding and VRML97) rewritten to XML: DEF/USE, ROUTE, PROTO/IS, EXTERNPROTO, Script fields, IMPORT/EXPORT |
| `.gltf`, `.glb`, `.obj`, `.stl` | Babylon loaders → `walkBabylon` → X3D, with a loss list |
| `.zip`, a folder, several files | the scene is picked; relative textures, Inlines, `.bin` and `.mtl` are served from the bundle |

FBX, PLY, 3MF and USDZ **import** are refused with a clear message: Babylon has no loader for them (x3d.threejs opens them).

## What it does

- **Look**: tone mapping (KHR PBR Neutral, ACES, standard), exposure, contrast, IBL studios, shadows fitted to the scene and kept across look changes, bloom, SSAO2, depth of field, glow, outline, FXAA/MSAA, vignette, grain, sharpen; clay, wireframe, bounding boxes, grid, headlight (auto from NavigationInfo / on / off).
- **Move**: examine, fly, turntable, ortho toggle, fit, double-click to orbit a point, viewpoint dock with eased transitions, viewpoint tour, captured viewpoints, Viewpoint and NavigationInfo bind stacks.
- **Edit**: scene tree with DEF search, field inspector for every node, transform gizmo, DEF rename, XML source editor with re-apply, play/pause of time.
- **Export**: Save writes the original file byte for byte until you edit; then the edited graph. Also the formats above, PNG at 1x/2x/4x (up to 8192 px), WebM recordings.
- **Node Zoo** (`Z`): 203 one-node worlds from the x3d.loom WebGPU fixtures, each with its bridge status.
- **Notes**: what the reader skipped, what the body did not draw, and the bridge's fidelity preflight for the node types in the file.

![Babylon Inspector over a scene](docs/inspector.jpg)

## Embed it

```html
<script type="module" src="x3d-babylon.js"></script>
<x3d-babylon src="scene.x3d" controls bloom glow tone="aces" env="studio" backend="auto"></x3d-babylon>
```

Attributes, methods and events are listed in `examples/embed.html`. An element scrolled out of view stops its render loop (`keep-running` opts out). Scripts run only with `trusted`.

## Safety

Scene scripts are off for files you open until you press **Run scripts**; entity-expanding XML, oversized and bomb-shaped inputs are refused. Details in [SECURITY.md](SECURITY.md).

## Tests

```bash
npm test                                   # vitest: formats, limits, ClassicVRML, X3D JSON, bundles, WGSL to GLSL, demo shaders (34)
CHROME_PATH=/usr/bin/google-chrome npm run test:e2e   # Playwright on SwiftShader: WebGL2, plus WebGPU through a canvas stub
```

The e2e suite covers every sample, every input format, broken files, script trust, every export and a GLB round trip, context loss, a scene that throws every frame, Inspector / profiler / backend switch, shadow caching, AO/glow/DOF toggling, the three demos on both backends (controls, leaving a demo, its look), X3D conformance (bind stacks, headlight, concave faces, DEF/USE, memory across reloads) and **all 203 Node Zoo scenes** (no page errors, no failed loads, no frame errors, at least one frame each).

## Layout

| path | what |
|---|---|
| `src/engine/x3d-babylon-core.js`, `x3d-catalogue.js`, `x3d-writer.js`, `x3d-walk-babylon.js` | extracted from x3d.loom by `tools/extract-x3d-engine.mjs`; do not edit here |
| `src/engine/x3d-extensions.js` | studio layer: engine init (WebGPU/WebGL2), viewpoint dock, look, fit, IFS triangulation, WGSL→GLSL shim |
| `src/engine/x3d-babylon-hardening.js` | every fix and Babylon extra, as wrappers (see the numbered list at its top) |
| `src/engine/x3d-wgsl-glsl.js` | WGSL to GLSL ES 3.0 translator for the WebGL2 backend (also on the x3d.loom branch as `bridge/src/webgl2.js`) |
| `src/bridge/runtime.ts` | the React-free runtime: load any input, trust, lifecycle, backend switch, export, telemetry |
| `src/bridge/vendor.ts` | lazy Babylon add-ons (loaders, serializers, Inspector); blob URLs in the single file |
| `src/bridge/formats.ts`, `assets.ts`, `zoo.ts` | sniffing, limits, X3D JSON, ClassicVRML, model import, bundles, the zoo |
| `src/demos/` | the demos: X3D builders, live Babylon layers, shared helpers (`fx.ts`: instanced sprites, far-plane sky, WGSL materials) |
| `src/components/` | the studio UI |
| `src/embed/` | the `<x3d-babylon>` element |
| `public/zoo/` | built by `tools/build-zoo.mjs` from x3d.loom |
| `docs/known-problems.md` | **read this first if you are changing the engine** |
| `docs/porting-from-threejs.md` | what came over from x3d.threejs, and how each fix maps to Babylon |

## Licence

MIT. Babylon.js is Apache-2.0.
