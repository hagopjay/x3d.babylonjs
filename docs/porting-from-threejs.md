# What came over from x3d.threejs, and how

The upload (X3D-Babylon Studio, 19 Dec 2026) was a near twin of the original X3D-Three Studio: same React shell, same file layer, a Babylon engine in place of three.js. x3d.threejs had since been hardened (commits 9b9fd9f to a8c3f2c). This repo was made by a three-way merge, base = the original three studio (x3d.threejs 36aa3c6), ours = hardened x3d.threejs, theirs = the Babylon upload, followed by a Babylon port of every engine-side fix.

The engine itself (`x3d-babylon-core.js`) is byte-identical to x3d.loom main `x3d.webgpu/bridge` and was not touched.

## Shared layer, taken as is (engine-neutral)

| from x3d.threejs | here |
|---|---|
| `formats.ts`: sniffing, size limits, gzip streaming with a cap, zip bombs, entity-expansion refusal, X3D JSON both ways | same file; model import rewritten for Babylon (below) |
| ClassicVRML reader (`vrml.ts`), EXTERNPROTO resolution | same, hooked into this engine's `R.parseX3D` and `createX3DFromString` in `engineLoader.ts` |
| `assets.ts`: bundles, folders, URL resolution, path-traversal guard | same |
| `runtime.ts`: untrusted-by-default fetch, chunked `readLimited`, script trust, world disposal after the new world is set, error with hints | ported as `X3DBabylonStudioRuntime` |
| Studio UI: menu, inspector panel, source editor, dialogs, shortcuts, toasts, notes | copied and re-labelled; demos left out |
| `<x3d-three>` element, Electron app, CI, Pages | `<x3d-babylon>`, same desktop app, same workflows |
| Unit and e2e tests | adapted to Babylon objects; new Babylon tests added |

## Engine fixes, one by one

| x3d.threejs hardening | Babylon counterpart (`x3d-babylon-hardening.js`) |
|---|---|
| §1 frame guard: one throw froze rAF | §1: `runRenderLoop` drops a throwing callback the same way; same counting, same TimeSensor pause after 120 |
| §2 disposal, context release | §2: `dispose()` for loop, observer, XR, recorder, inspector, profiler, scene, engine. Context loss is *better* here: Babylon restores the context itself |
| §3 path-tracer event drain | n/a (no path tracer) |
| §4 shadow cameras and grid follow bounds | Babylon fits shadow frusta itself; §13 keeps generators across look changes, §14 makes bounds ignore the sky (a bug the three side did not have, because its sky is not a mesh) |
| §5 GTAO, outline, Bokeh DOF, SMAA | §13 SSAO2, HighlightLayer, DefaultRenderingPipeline DOF with auto focus, GlowLayer (Babylon has no SMAA; FXAA + MSAA instead) |
| §6 PNG and WebM capture | §6, through a render target, up to 8192 px |
| §7 GLB/glTF/OBJ/STL/PLY/USDZ export | §7 with Babylon serializers: GLB, glTF, OBJ, STL, USDZ, **3MF** (no PLY) |
| §8 WebXR | §8 Babylon WebXR helper (WebGL2 only) |
| §9 tour | §9 |
| §10 bind stacks | §3, plus the NavigationInfo headlight (`_head`) follows the bound node |
| §11 concave IFS faces | §4 (the studio layer ear-clipped only for `convex FALSE`) |
| §12 pause | §5, stops the render loop |

## New here, found by the 203-scene sweep

- §15 camera NaN guard (one scene poisoned every later one through camera inertia).
- §16 WebGL2 fallback for volume shaders with no GLSL twin.
- The SSAO double attach that blanked an embedded viewer.

## Model import

x3d.threejs used three loaders for glTF, OBJ, STL, PLY, FBX, 3MF and USDZ. Here `importModelAsX3D` loads Babylon's loaders on demand into a `NullEngine` scene (right-handed, so X3D axes come out unchanged), drops cameras and lights, and walks it with `walkBabylon`. glTF/GLB, OBJ and STL work; FBX, PLY, 3MF and USDZ are refused with a hint.

## Where the two viewers differ on purpose

| x3d.threejs | x3d.babylonjs |
|---|---|
| Progressive GPU path tracer | WebGPU backend (Auto / WebGPU / WebGL2), switchable live |
| three's post stack (GTAO, SMAA, Bokeh) | DefaultRenderingPipeline, SSAO2, GlowLayer |
| Import FBX, PLY, 3MF, USDZ | Export 3MF; Inspector v2; Engine/Scene instrumentation profiler |
| Demos (Fusion, Village, Giza) | none yet; the demos are three.js code |
| 3.5 MB single file | 13.7 MB single file (the UMD Babylon build; see known problems) |
