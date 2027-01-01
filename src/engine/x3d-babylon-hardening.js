// x3d.babylonjs hardening + extras layer. Loaded after x3d-extensions.js.
// Nothing in the extracted x3d.loom files (x3d-babylon-core.js, x3d-catalogue.js, x3d-writer.js, x3d-walk-babylon.js) or in
// the studio layer (x3d-extensions.js) is edited: every change here wraps a Body method, so a re-extraction keeps working.
// The same fixes as x3d.threejs's x3d-three-hardening.js, written for Babylon, plus what Babylon does better:
//
// 1. Frame-loop guard: engine.runRenderLoop stops for good when its callback throws; errors are now counted and reported once.
// 2. Disposal: Body had no dispose(); the render loop, ResizeObserver, scene, engine, XR and recorder are released in order.
//    Context loss: Babylon keeps what it needs to rebuild a lost WebGL context by itself; the runtime only hears about it.
// 3. Bind stacks (19775-1 7.2.2) for Viewpoint-like nodes and NavigationInfo (the stock and studio binds kept no stack).
// 4. IndexedFaceSet: a concave face is ear-clipped even when the file leaves convex TRUE (the studio layer only did so for
//    convex FALSE, and drew a fan across the notch otherwise).
// 5. Pause: stops the render loop (no CPU or GPU work) for embedded viewers off screen.
// 6. Capture: PNG at up to 8192 px through a render target; WebM recording of the canvas.
// 7. Export of the drawn scene with Babylon's serializers: GLB, glTF, OBJ, STL, USDZ, 3MF.
// 8. WebXR through Babylon's WebXR experience helper, the bound Viewpoint as origin (WebGL2 only; Babylon's XR needs WebGL).
// 9. Tour across every Viewpoint.
// 10. Selection highlight (HighlightLayer) and objectsOfNode.
// 11. Profiler: Babylon's EngineInstrumentation / SceneInstrumentation (GPU frame time, draw calls, frame phases).
// 12. Inspector: the Babylon Inspector v2, loaded on demand.
// 13. Look: shadow generators kept across look changes; SSAO2, depth of field, GlowLayer.
// 14. Scene bounds that leave the Background sky out (Fit, grid, fly speed).
// 15. Camera sanity: a non-finite pose is refused and a NaN camera is reset (one bad scene poisoned every later one).
// 16. WGSL-only shaders on WebGL2: a ShaderMaterial whose WGSL program has no GLSL twin is translated to GLSL
//     (x3d-wgsl-glsl.js), also where x3d-extensions.js has a hand-written twin (the twin is the fallback); only if both
//     are missing does it draw as a flat proxy. Before, Babylon fetched "<name>.vertex.fx"
//     from the server (a 404) and the shape was invisible.
// 17. The root of §15's NaN: a Text whose fontStyle is a ScreenFontStyle. The body's text path reads FontStyle.size, which a
//     ScreenFontStyle does not have (it has pointSize), so every vertex was NaN, the scene bounds went NaN and Fit computed a
//     NaN pose. The text now gets a size (pointSize / 12, so the default 12 pt is 1 unit, as a FontStyle's default), and a
//     note says it is not drawn in screen pixels. Also: a ScreenGroup whose origin sits at the camera's depth gets scale 0
//     (and a NaN rotation from the decomposition); its last good placement is kept for that frame.
// 18. Babylon's lazy sphericalPolynomial getter wrote through a texture disposed while its conversion ran (engine switch);
//     the write now goes to the InternalTexture it started with.
// 19. Background and TextureBackground spheres hid the far world: the core draws them 900 m across (the cube faces at
//     500 m) around the camera, with depth writes, so anything past 900 m (a plateau of pyramids, a city, a terrain
//     tile) vanished behind the sky. They are now scaled each frame to just inside the camera's far plane.
// 20. Found by "proved equal, drawn differently" (two files that mean the same scene, drawn by this engine, compared):
//     a. Transform: a scale along tilted axes (scaleOrientation) or under a center lost its shear. It is kept as a matrix now.
//     b. LOD was skipped, with everything in it. Its level is now chosen each frame from the distance to its center.
//     c. TriangleStripSet drew nothing.
//     d. TextureTransform: translation and center did nothing (they sat in the row of the matrix that Babylon multiplies by
//        zero for a 2D coordinate), and the factors stood in another order than 18.4.8 gives.
//     e. Cylinder ignored top, bottom and side.
//     f. A lamp with global FALSE in a group without shapes lit the whole world: an empty includedOnlyMeshes means "all".
// 21. UNIT statements for angles, which the reader reported and did not apply.

(function (G) {
  const B = G.BABYLON;
  const Body = G.Body;
  const R = G.__R;
  if (!B || !Body || !R) throw new Error('x3d-babylon-hardening: load after x3d-babylon-core.js and x3d-extensions.js');
  const BR = R.bridge;
  const P = Body.prototype;
  const isAid = (m) => { for (let p = m; p; p = p.parent) { if (p.metadata && (p.metadata.aid || p.metadata.sky)) return true; } return false; };

  // ---------------------------------------------------------------------------
  // 1. Frame-loop guard and frame hooks
  // ---------------------------------------------------------------------------
  P.addFrameHook = function (fn) {
    if (!this._hooks) this._hooks = new Set();
    this._hooks.add(fn);
    return () => { this._hooks && this._hooks.delete(fn); };
  };
  P.clearFrameHooks = function () { if (this._hooks) this._hooks.clear(); };
  P._runFrameHooks = function () {
    const now = performance.now() / 1000, dt = this._hookT ? Math.min(0.1, now - this._hookT) : 0.016;
    this._hookT = now;
    for (const fn of [...this._hooks]) {
      try { fn(now, dt); } catch (e) { this._hooks.delete(fn); console.warn('[x3d.babylonjs] a frame hook failed and was removed:', e); }
    }
  };
  const frame0 = P.frame;
  P.frame = function () {
    if (this._disposed || !this.scene || this.scene.isDisposed) return;
    try {
      frame0.call(this);
      this._frameErrStreak = 0;
      if (this._hooks && this._hooks.size) this._runFrameHooks();
    } catch (e) {
      this._frameErrors = (this._frameErrors || 0) + 1;
      this._frameErrStreak = (this._frameErrStreak || 0) + 1;
      const msg = 'frame error: ' + String((e && e.message) || e).slice(0, 240);
      if (!this._frameErrSeen) this._frameErrSeen = new Set();
      if (!this._frameErrSeen.has(msg)) {
        this._frameErrSeen.add(msg);
        console.error('[x3d.babylonjs]', e);
        this.note(msg);
        this.opts.onFrameError && this.opts.onFrameError(e, this._frameErrors);
      }
      if (this._frameErrStreak === 120) {
        this.note('the scene threw in 120 frames in a row; its TimeSensors were paused so the view stays usable');
        for (const ts of this.timeSensors || []) ts.f.enabled = false;
      }
      try { R.events.drain(); } catch { /* the queue is left as is */ }
      // the event phase failed before scene.render(): still draw, so the view does not freeze on the last good frame
      try { if (this.scene && this.scene.activeCamera) { this.scene.render(); if (this.stats) this.stats.frames++; } } catch { /* the draw itself is broken */ }
    }
  };

  // ---------------------------------------------------------------------------
  // 2. Disposal and context loss
  // ---------------------------------------------------------------------------
  const init0 = P.init;
  P.init = async function () {
    const r = await init0.call(this);
    const e = this.engine;
    if (e && e.onContextLostObservable) {
      e.onContextLostObservable.add(() => { this._contextLost = true; this.opts.onContextLost && this.opts.onContextLost(); });
      e.onContextRestoredObservable.add(() => { this._contextLost = false; this.opts.onContextRestored && this.opts.onContextRestored(); });
    }
    // Babylon re-uploads buffers, textures and shaders after a WebGL context loss when it keeps their data; keep it.
    if (e && 'doNotHandleContextLost' in e) e.doNotHandleContextLost = false;
    return r;
  };
  P.dispose = function () {
    if (this._disposed) return;
    this._disposed = true;
    try { this.stopTour(); } catch { /* ignore */ }
    try { this.stopRecording(); } catch { /* ignore */ }
    try { this.hideInspector(); } catch { /* ignore */ }
    try { this._xr && this._xr.dispose(); } catch { /* ignore */ }
    try { this._ro && this._ro.disconnect(); } catch { /* ignore */ }
    try { this.engine && this.engine.stopRenderLoop(); } catch { /* ignore */ }
    try { this._prof && this._prof.dispose(); } catch { /* ignore */ }
    try { this._hl && this._hl.dispose(); } catch { /* ignore */ }
    try { this.clearWorld(); } catch { /* ignore */ }
    try { this.scene && this.scene.dispose(); } catch { /* ignore */ }
    try { this.engine && this.engine.dispose(); } catch { /* ignore */ }
    this._xr = null; this._prof = null; this._hl = null;
  };
  // The studio's ResizeObserver resizes a disposed engine on the next layout change: guard applyCamera too.
  const applyCamera0 = P.applyCamera;
  P.applyCamera = function () { if (this._disposed || !this.cam) return; return applyCamera0.call(this); };

  // ---------------------------------------------------------------------------
  // 3. Bind stacks
  //    The stock and studio bindViewpoint kept no stack: set_bind FALSE only cleared isBound (the camera stayed,
  //    nothing under it was bound again, no isBound FALSE event), and bindTime was never sent. Here, per world:
  //      set_bind TRUE  moves the node to the top; the old top sends isBound FALSE; the node sends bindTime and isBound TRUE.
  //      set_bind FALSE takes the node out; if it was on top it sends isBound FALSE and the next one down is bound again.
  //    X_ITE 16.6.0 pops only the top node (its BindableStack.update): x3d.loom fixture ViewpointBindStack documents it.
  //    NavigationInfo gets the same stack; a bound X3D 4 Viewpoint with a navigationInfo field binds that node too.
  //    Background, TextureBackground and Fog already have stacks in the core (BR.bg).
  // ---------------------------------------------------------------------------
  const bindNow = () => (R.events.ts > 1e9 ? R.events.ts : Date.now() / 1000);
  const sendBound = (n, on) => {
    n.f.isBound = on;
    R.events.emit(n, 'isBound', on);
    if (on) { n.f.bindTime = bindNow(); R.events.emit(n, 'bindTime', n.f.bindTime); }
  };
  // Every reader in the core and the studio finds "the" NavigationInfo with world.nodes.find(...), so the bound one is
  // kept the first NavigationInfo in world.nodes (two entries change places; nothing else in the list moves).
  const navStack = (w) => {
    if (!w.navStack) {
      w.navStack = [];
      const first = w.nodes.find((n) => n.type === 'NavigationInfo');
      if (first) { w.navStack.push(first); first.f.isBound = true; first.f.bindTime = bindNow(); }
    }
    return w.navStack;
  };
  const navToFront = (w, n) => {
    const a = w.nodes.findIndex((x) => x.type === 'NavigationInfo'), b = w.nodes.indexOf(n);
    if (a >= 0 && b > a) { w.nodes[b] = w.nodes[a]; w.nodes[a] = n; }
  };
  R.bindNavigationInfo = function (n, on) {
    const w = n._w || (BR.body && BR.body.world);
    if (!w) return;
    const st = navStack(w), top = st[st.length - 1], i = st.indexOf(n);
    if (on) {
      if (top === n) return;
      if (i >= 0) st.splice(i, 1);
      st.push(n);
      if (top) sendBound(top, false);
      sendBound(n, true);
      navToFront(w, n);
    } else {
      if (i < 0) return;
      st.splice(i, 1);
      if (top !== n) return;
      sendBound(n, false);
      const next = st[st.length - 1];
      if (next) { sendBound(next, true); navToFront(w, next); }
    }
    const body = BR.body;
    if (body && body.world === w) { try { body.applyNavigation(); } catch (e) { /* the body may be between worlds */ } }
  };
  const navSpec = BR.specs.get('NavigationInfo');
  BR.specs.set('NavigationInfo', Object.assign({}, navSpec || {}, {
    init(n, w) { n._w = w; navStack(w); if (navSpec && navSpec.init) navSpec.init(n, w); },
    receive(n, field, v) {
      if (field === 'set_bind') { R.bindNavigationInfo(n, !!v); return true; }
      return navSpec && navSpec.receive ? navSpec.receive(n, field, v) : false;
    },
  }));
  // The headlight follows the bound NavigationInfo (the core reads the first one once, at world build).
  P.applyNavigation = function () {
    if (!this._head) return;
    const ni = this.world && this.world.nodes.find((x) => x.type === 'NavigationInfo');
    this._headNode = ni;
    const mode = (this.accCfg && this.accCfg.headlight) || 'auto';
    this._head.setEnabled(mode === 'on' ? true : mode === 'off' ? false : !ni || ni.f.headlight !== false);
  };
  const changed0 = P.changed;
  P.changed = function (node, field) {
    const r = changed0.call(this, node, field);
    if (node && node.type === 'NavigationInfo' && field === 'headlight') this.applyNavigation();
    return r;
  };

  const bindVp0 = P.bindViewpoint;
  P.bindViewpoint = function (vp, on) {
    if (!vp) return;
    if (this._vpWorld !== this.world) { this._vpWorld = this.world; this._vpStack = []; }
    const st = this._vpStack, top = st[st.length - 1], i = st.indexOf(vp);
    const move = (n) => {   // the camera move of the studio bind, with its own (incomplete) events muted
      const emit = R.events.emit;
      R.events.emit = () => {};
      try { bindVp0.call(this, n, true); } finally { R.events.emit = emit; }
    };
    const withNav = (n) => { const ni = n.f && n.f.navigationInfo; if (ni && ni.type === 'NavigationInfo') R.bindNavigationInfo(ni, true); };
    if (on) {
      if (top === vp) { move(vp); return; }
      if (i >= 0) st.splice(i, 1);
      st.push(vp);
      if (top) sendBound(top, false);
      move(vp);
      sendBound(vp, true);
      withNav(vp);
      return;
    }
    if (i < 0) { vp.f.isBound = false; return; }
    st.splice(i, 1);
    if (top !== vp) return;
    sendBound(vp, false);
    const next = st[st.length - 1];
    if (next) { move(next); sendBound(next, true); withNav(next); } else this.bound = null;
  };
  P.viewpointStack = function () { return (this._vpWorld === this.world && this._vpStack) ? this._vpStack.slice() : []; };
  // OrthoViewpoint and GeoViewpoint reach the body through R.hooks.bind; the stock receive only forwarded Viewpoint's.

  // ---------------------------------------------------------------------------
  // 4. IndexedFaceSet: concave faces whatever `convex` says
  // ---------------------------------------------------------------------------
  // A face is concave when one corner turns the other way round its Newell normal. The studio's geometryData ear-clips
  // only when convex is FALSE; a file that leaves the default TRUE on a concave face (common in exports) got a fan that
  // spills outside the polygon. Such a geometry is read again with convex FALSE (on a copy of the field set), once per version.
  const concaveIn = (g) => {
    const f = g.f, P3 = f.coord && f.coord.f.point, ci = f.coordIndex;
    if (!P3 || !ci) return false;
    let face = [];
    const test = () => {
      const k = face.length;
      if (k < 4) return false;
      let nx = 0, ny = 0, nz = 0;
      for (let c = 0; c < k; c++) {
        const a = face[c] * 3, b = face[(c + 1) % k] * 3;
        nx += (P3[a + 1] - P3[b + 1]) * (P3[a + 2] + P3[b + 2]);
        ny += (P3[a + 2] - P3[b + 2]) * (P3[a] + P3[b]);
        nz += (P3[a] - P3[b]) * (P3[a + 1] + P3[b + 1]);
      }
      if (Math.hypot(nx, ny, nz) < 1e-30) return false;
      for (let c = 0; c < k; c++) {
        const a = face[(c + k - 1) % k] * 3, m = face[c] * 3, b = face[(c + 1) % k] * 3;
        const ux = P3[m] - P3[a], uy = P3[m + 1] - P3[a + 1], uz = P3[m + 2] - P3[a + 2];
        const vx = P3[b] - P3[m], vy = P3[b + 1] - P3[m + 1], vz = P3[b + 2] - P3[m + 2];
        const t = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
        if (t < -1e-12 * (Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz) * Math.hypot(nx, ny, nz) + 1e-30)) return true;
      }
      return false;
    };
    for (let i = 0; i <= ci.length; i++) {
      if (i === ci.length || ci[i] < 0) { if (test()) return true; face = []; } else face.push(ci[i]);
    }
    return false;
  };
  const gd0 = P.geometryData;
  P.geometryData = function (g) {
    const src = g && (g.__src || g);
    if (src && src.type === 'IndexedFaceSet' && src.f && src.f.convex !== false) {
      const ver = [src, src.f.coord].map((x) => (x ? x.version || 0 : -1)).join('.');
      if (src._concaveVer !== ver) { src._concaveVer = ver; src._concave = (() => { try { return concaveIn(src); } catch { return false; } })(); }
      if (src._concave) {
        // a copy that inherits everything but `f` (some callers pass frozen records, so define rather than assign)
        const gx = Object.create(src, {
          f: { value: Object.assign({}, src.f, { convex: false }), writable: true, enumerable: true, configurable: true },
          __src: { value: undefined, writable: true, configurable: true },
        });
        const d = gd0.call(this, gx);
        if (d) d.concaveFaces = true;
        return d;
      }
    }
    return gd0.call(this, g);
  };

  // ---------------------------------------------------------------------------
  // 5. Pause: no render loop at all while paused (an embedded viewer scrolled out of view, a hidden tab)
  // ---------------------------------------------------------------------------
  P.setPaused = function (on) {
    on = !!on;
    if (on === !!this._paused || !this.engine) return this._paused = on;
    this._paused = on;
    if (on) this.engine.stopRenderLoop();
    else if (!this._disposed) { this._lastFlyT = 0; this.engine.runRenderLoop(() => this.frame()); }
    return on;
  };
  P.isPaused = function () { return !!this._paused; };

  // ---------------------------------------------------------------------------
  // 6. Capture
  // ---------------------------------------------------------------------------
  // One frame at `scale` x the canvas size (largest side capped at 8192 px and the GPU's texture limit) through a render target,
  // with the camera's post-processes; returns a PNG Blob. Works on WebGPU, where the canvas cannot be read back.
  P.screenshot = async function (scale = 1) {
    const e = this.engine, cam = this.scene && this.scene.activeCamera;
    if (!e || !cam) throw new Error('nothing is drawn yet');
    const w = e.getRenderWidth(), h = e.getRenderHeight();
    const cap = Math.min(8192, (e.getCaps && e.getCaps().maxTextureSize) || 8192);
    const k = Math.max(0.1, Math.min(scale, cap / Math.max(w, h)));
    const data = await B.Tools.CreateScreenshotUsingRenderTargetAsync(e, cam, { width: Math.round(w * k), height: Math.round(h * k) }, 'image/png', e.isWebGPU ? 1 : 4, true);
    const res = await fetch(data);
    return res.blob();
  };
  P.startRecording = function (opts = {}) {
    if (this._rec) throw new Error('already recording');
    if (typeof MediaRecorder === 'undefined' || !this.canvas.captureStream) throw new Error('this browser cannot record a canvas');
    const fps = opts.fps || 60, stream = this.canvas.captureStream(fps);
    const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
    const mimeType = types.find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
    const rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: opts.bitrate || 12e6 } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const done = new Promise((res) => { rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); res(new Blob(chunks, { type: mimeType || 'video/webm' })); }; });
    rec.start(250);
    this._rec = { rec, done };
    if (opts.seconds) this._recTimer = setTimeout(() => this.stopRecording(), opts.seconds * 1000);
    if (opts.turntable) { this._recOrbitWas = this.autoOrbit; this.autoOrbit = true; }
    return done;
  };
  P.stopRecording = function () {
    if (!this._rec) return null;
    clearTimeout(this._recTimer);
    const { rec, done } = this._rec;
    this._rec = null;
    if (this._recOrbitWas !== undefined) { this.autoOrbit = this._recOrbitWas; this._recOrbitWas = undefined; }
    if (rec.state !== 'inactive') rec.stop();
    return done;
  };
  P.isRecording = function () { return !!this._rec; };

  // ---------------------------------------------------------------------------
  // 7. Export (Babylon serializers, loaded on demand by the app: BABYLON.GLTF2Export etc.)
  // ---------------------------------------------------------------------------
  // What goes out: the X3D meshes that are visible; studio aids (grid, gizmos, sky, bounding boxes), screen-space line
  // ribbons and hatch overlays stay home. Clay mode is undone for the export.
  P.exportMeshes = function () {
    if (!this.scene || !this.root) throw new Error('no scene is loaded');
    const out = [];
    for (const m of this.scene.meshes) {
      if (!m.isEnabled() || !m.isVisible || isAid(m) || !m.getTotalVertices || m.getTotalVertices() === 0) continue;
      const md = m.metadata || {};
      if (md.text || md.hatch || md.ribbon || md.aid || md.sky || md.fogOverlay || md.background) continue;
      if (m.material && m.material.getClassName && m.material.getClassName() === 'ShaderMaterial') continue;
      let p = m; while (p && p !== this.root) p = p.parent;
      if (!p) continue;
      out.push(m);
    }
    return out;
  };
  const withOriginalMaterials = async (body, fn) => {
    const swapped = [];
    for (const m of body.scene.meshes) if (m._origMat) { swapped.push([m, m.material]); m.material = m._origMat; }
    try { return await fn(); } finally { for (const [m, mat] of swapped) m.material = mat; }
  };
  P.exportAs = async function (format) {
    const f = String(format).toLowerCase();
    const name = ((this.world && this.world.title) || 'x3d-scene').replace(/[^\w.-]+/g, '_');
    return withOriginalMaterials(this, async () => {
      const meshes = this.exportMeshes();
      if (!meshes.length) throw new Error('nothing to export: the scene has no visible meshes');
      const set = new Set(meshes);
      if (f === 'glb' || f === 'gltf') {
        if (!B.GLTF2Export) throw new Error('the glTF serializer is not loaded');
        const keep = (n) => { if (set.has(n)) return true; for (const m of set) { for (let p = m.parent; p; p = p.parent) if (p === n) return true; } return false; };
        const data = await (f === 'glb' ? B.GLTF2Export.GLBAsync : B.GLTF2Export.GLTFAsync)(this.scene, name, { shouldExportNode: keep, exportWithoutWaitingForScene: true });
        const files = data.glTFFiles;
        if (f === 'glb') { const k = Object.keys(files).find((x) => x.endsWith('.glb')); return files[k] instanceof Blob ? files[k] : new Blob([files[k]], { type: 'model/gltf-binary' }); }
        // .gltf with its .bin and textures: embed the buffers as data: URIs so it is one file
        const k = Object.keys(files).find((x) => x.endsWith('.gltf'));
        const json = JSON.parse(typeof files[k] === 'string' ? files[k] : await files[k].text());
        const toData = async (v, type) => { const b = v instanceof Blob ? v : new Blob([v], { type }); const buf = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return 'data:' + (type || b.type || 'application/octet-stream') + ';base64,' + btoa(s); };
        for (const arr of [json.buffers || [], json.images || []]) for (const it of arr) if (it.uri && files[it.uri] !== undefined) it.uri = await toData(files[it.uri], it.uri.endsWith('.bin') ? 'application/octet-stream' : it.uri.endsWith('.png') ? 'image/png' : 'image/jpeg');
        return new Blob([JSON.stringify(json)], { type: 'model/gltf+json' });
      }
      if (f === 'obj') { if (!B.OBJExport) throw new Error('the OBJ serializer is not loaded'); return new Blob([B.OBJExport.OBJ(meshes, false, '', true)], { type: 'text/plain' }); }
      if (f === 'stl') {
        if (!B.STLExport) throw new Error('the STL serializer is not loaded');
        const dv = B.STLExport.CreateSTL(meshes.filter((m) => m.getIndices && m.getIndices()), false, name, true, true, false, true);
        return new Blob([dv], { type: 'model/stl' });
      }
      if (f === 'usdz') {
        if (!B.USDZExportAsync) throw new Error('the USDZ serializer is not loaded');
        const bytes = await B.USDZExportAsync(this.scene, {}, (m) => set.has(m));
        return new Blob([bytes], { type: 'model/vnd.usdz+zip' });
      }
      if (f === '3mf') {
        if (!B.ThreeMfSerializer || !B.ThreeMf) throw new Error('the 3MF serializer is not loaded');
        const bytes = await B.ThreeMf.SerializeToMemoryAsync(new B.ThreeMfSerializer(), ...meshes.filter((m) => m.getIndices && m.getIndices()));
        if (!bytes) throw new Error('the 3MF serializer returned nothing');
        return new Blob([bytes], { type: 'model/3mf' });
      }
      throw new Error('unknown export format ' + format);
    });
  };

  // ---------------------------------------------------------------------------
  // 8. WebXR (Babylon WebXR experience helper; needs the WebGL2 engine)
  // ---------------------------------------------------------------------------
  P.xrSupport = async function () {
    const xr = typeof navigator !== 'undefined' && navigator.xr;
    if (!xr || !xr.isSessionSupported || (this.engine && this.engine.isWebGPU)) return { vr: false, ar: false };
    const [vr, ar] = await Promise.all([xr.isSessionSupported('immersive-vr').catch(() => false), xr.isSessionSupported('immersive-ar').catch(() => false)]);
    return { vr, ar };
  };
  P.enterXR = async function (mode = 'immersive-vr') {
    if (!navigator.xr) throw new Error('WebXR is not available in this browser');
    if (this.engine.isWebGPU) throw new Error('Babylon.js runs WebXR on WebGL only: switch the backend to WebGL2 (Babylon menu) and try again');
    if (!this._xr) this._xr = await B.WebXRExperienceHelper.CreateAsync(this.scene);
    const xr = this._xr, p = this.pose;
    // the bound viewpoint is the XR origin, heading only (the floor stays level)
    const fwd = R.quat.rotate(p.q, [0, 0, -1]);
    xr.onInitialXRPoseSetObservable.addOnce((cam) => {
      cam.position.set(p.pos[0], p.pos[1], p.pos[2]);
      cam.rotationQuaternion = B.Quaternion.RotationYawPitchRoll(Math.atan2(-fwd[0], -fwd[2]) + Math.PI, 0, 0);
    });
    this._xrActive = true;
    xr.onStateChangedObservable.add((s) => { if (s === B.WebXRState.NOT_IN_XR) { this._xrActive = false; this.scene.activeCamera = this.cam; this.applyCamera(); } });
    await xr.enterXRAsync(mode, mode === 'immersive-ar' ? 'local-floor' : 'local-floor');
    return xr.sessionManager.session;
  };
  P.endXR = function () { if (this._xr && this._xrActive) return this._xr.exitXRAsync(); return null; };
  // While in XR the studio's camera code must not drive the scene camera.
  const applyCamera1 = P.applyCamera;
  P.applyCamera = function () { const r = applyCamera1.call(this); if (this._xrActive && this._xr && this._xr.camera) this.scene.activeCamera = this._xr.camera; return r; };

  // ---------------------------------------------------------------------------
  // 9. Tour
  // ---------------------------------------------------------------------------
  P.startTour = function (viewpoints, dwell = 3.5) {
    this.stopTour();
    const list = (viewpoints || []).filter(Boolean);
    if (list.length < 2) return false;
    let i = Math.max(0, list.indexOf(this.bound));
    const step = () => { i = (i + 1) % list.length; this.bindViewpoint(list[i], true); this._tourTimer = setTimeout(step, dwell * 1000); };
    this._tourTimer = setTimeout(step, 400);
    return true;
  };
  P.stopTour = function () { if (this._tourTimer) { clearTimeout(this._tourTimer); this._tourTimer = 0; return true; } return false; };
  P.touring = function () { return !!this._tourTimer; };

  // ---------------------------------------------------------------------------
  // 10. Selection
  // ---------------------------------------------------------------------------
  P.objectsOfNode = function (node) {
    if (!node) return [];
    const recs = (this.recs && this.recs.get(node.id)) || (this.rec.get(node.id) ? [this.rec.get(node.id)] : []);
    const out = new Set();
    for (const r of recs) {
      if (!r) continue;
      for (const m of r.meshes || []) out.add(m);
      if (r.tn && r.tn.getChildMeshes) for (const m of r.tn.getChildMeshes(false)) out.add(m);
    }
    const shared = this.meshesOf && this.meshesOf.get(node.id);
    for (const m of shared || []) out.add(m);
    return [...out].filter((m) => m && !m.isDisposed() && !isAid(m));
  };
  // A glow outline on the selected node's meshes (HighlightLayer works on both backends); off when `on` is false.
  P.setOutlineTargets = function (meshes, on = true) {
    if (!this.scene) return;
    if (this._hl) this._hl.removeAllMeshes();
    const list = (meshes || []).filter((m) => m && m.getClassName && /Mesh/.test(m.getClassName()));
    if (!on || !list.length) return;
    if (!this._hl) { this._hl = new B.HighlightLayer('x3d-selection', this.scene, { isStroke: true, blurHorizontalSize: 0.8, blurVerticalSize: 0.8 }); this._hl.innerGlow = false; }
    const c = new B.Color3(0.22, 0.74, 0.97);
    for (const m of list.slice(0, 512)) { try { this._hl.addMesh(m, c); } catch { /* lines and instances cannot glow */ } }
  };
  const clearWorld0 = P.clearWorld;
  P.clearWorld = function () { if (this._hl) this._hl.removeAllMeshes(); return clearWorld0.call(this); };

  // ---------------------------------------------------------------------------
  // 11. Profiler
  // ---------------------------------------------------------------------------
  P.setProfiling = function (on) {
    if (!on) { if (this._prof) { this._prof.dispose(); this._prof = null; } return false; }
    if (this._prof || !this.scene) return true;
    const ei = new B.EngineInstrumentation(this.engine), si = new B.SceneInstrumentation(this.scene);
    ei.captureGPUFrameTime = true;
    si.captureFrameTime = true; si.captureRenderTime = true; si.captureActiveMeshesEvaluationTime = true; si.captureInterFrameTime = true;
    this._prof = { ei, si, dispose() { ei.dispose(); si.dispose(); } };
    return true;
  };
  P.profile = function () {
    const e = this.engine, s = this.scene, pr = this._prof;
    const avg = (c) => (c && c.count ? c.average : 0);
    return {
      on: !!pr,
      drawCalls: pr ? pr.si.drawCallsCounter.current : 0,
      activeMeshes: s ? s.getActiveMeshes().length : 0,
      totalVertices: s ? s.getTotalVertices() : 0,
      frameMs: pr ? avg(pr.si.frameTimeCounter) : 0,
      renderMs: pr ? avg(pr.si.renderTimeCounter) : 0,
      evalMs: pr ? avg(pr.si.activeMeshesEvaluationTimeCounter) : 0,
      interFrameMs: pr ? avg(pr.si.interFrameTimeCounter) : 0,
      gpuMs: pr && pr.ei.gpuFrameTimeCounter ? pr.ei.gpuFrameTimeCounter.average * 1e-6 : 0,
      textures: s ? s.textures.length : 0,
      materials: s ? s.materials.length : 0,
      fps: e ? e.getFps() : 0,
    };
  };

  // ---------------------------------------------------------------------------
  // 12. Inspector (Babylon Inspector v2; the app loads INSPECTOR on demand)
  // ---------------------------------------------------------------------------
  P.showInspector = function () {
    const I = G.INSPECTOR;
    if (!I || !I.ShowInspector) throw new Error('the Babylon Inspector is not loaded');
    if (this._inspector && !this._inspector.isDisposed) return this._inspector;
    this._inspector = I.ShowInspector(this.scene, { layoutMode: 'overlay', autoResizeEngine: true });
    return this._inspector;
  };
  P.hideInspector = function () { const t = this._inspector; this._inspector = null; if (t && !t.isDisposed) return t.dispose(); return null; };
  P.inspectorOpen = function () { return !!(this._inspector && !this._inspector.isDisposed); };

  // ---------------------------------------------------------------------------
  // 13. Look: shadows are kept while their inputs stay the same; SSAO2, depth of field and GlowLayer.
  //     The studio's applyAccoutrements disposed and rebuilt every ShadowGenerator on each call, and the inspector calls it
  //     on every slider step: each rebuild changed the light defines of every material, so Babylon recompiled every
  //     effect while an exposure slider was dragged. Now the generators are rebuilt only when the shadow settings, the
  //     lights or the mesh list change.
  // ---------------------------------------------------------------------------
  const shadowKey = (b, cfg) => {
    const sc = b.scene;
    const lights = sc.lights.filter((l) => l.isEnabled() && (l instanceof B.DirectionalLight || l instanceof B.SpotLight)).map((l) => l.uniqueId).join(',');
    return [cfg.shadows, cfg.shadowResolution, cfg.shadowFilter, sc.meshes.length, lights, b.world ? b.world.nodes.length : 0].join('|');
  };
  const acc0 = P.applyAccoutrements;
  P.applyAccoutrements = function (cfg) {
    if (!this.scene || !this.cam || this._disposed) return;
    const key = shadowKey(this, cfg);
    const keep = cfg.shadows && this._shadowKey === key && this._shadowGens && this._shadowGens.length ? this._shadowGens : null;
    if (keep) {
      const receivers = this.scene.meshes.filter((m) => m.receiveShadows);
      this._shadowGens = [];
      acc0.call(this, Object.assign({}, cfg, { shadows: false }));
      this._shadowGens = keep;
      for (const m of receivers) m.receiveShadows = true;
      this.accCfg = Object.assign({}, cfg);
    } else {
      acc0.call(this, cfg);
      this._shadowKey = key;
    }
    this.applyNavigation();
    try { this._applyExtraLook(cfg); } catch (e) { console.warn('[x3d.babylonjs] look', e); }
    // meshes that arrive later (an Inline that loads, a Switch or LOD that builds a child, addChildren) join the shadows
    // without a rebuild: the studio only listed casters when the look was applied
    if (this.scene && this._lateObsScene !== this.scene) {
      this._lateObsScene = this.scene;
      this._lateMeshes = [];
      this.scene.onNewMeshAddedObservable.add((m) => { if (this._lateMeshes) this._lateMeshes.push({ m, tries: 0 }); });
    }
  };
  P._adoptLateMeshes = function () {
    const q = this._lateMeshes;
    if (!q || !q.length) return;
    const gens = (this.accCfg && this.accCfg.shadows && this._shadowGens) || [];
    if (!gens.length) { q.length = 0; return; }
    const rest = [];
    let added = 0;
    for (const e of q) {
      const m = e.m;
      if (!m || m.isDisposed()) continue;
      const md = m.metadata;
      if (!md || !md.shape) { if (++e.tries < 30) rest.push(e); continue; }          // metadata comes right after the mesh
      if (md.text || md.aid) continue;
      m.receiveShadows = true;
      if (md.shape.f && md.shape.f.castShadow !== false) for (const g of gens) { try { g.addShadowCaster(m); } catch { /* gone */ } }
      added++;
    }
    this._lateMeshes = rest;
    if (added) this._shadowKey = shadowKey(this, this.accCfg);                         // the next look change keeps them
  };
  const frameLate = P.frame;
  P.frame = function () { if (this._lateMeshes && this._lateMeshes.length) { try { this._adoptLateMeshes(); } catch (e) { /* never in the way of a frame */ } } return frameLate.call(this); };
  P._applyExtraLook = function (cfg) {
    const sc = this.scene, cam = this.cam;
    // ambient occlusion
    if (cfg.ao) {
      if (!this._ssao && B.SSAO2RenderingPipeline && B.SSAO2RenderingPipeline.IsSupported) {
        // no cameras here: attaching is done below, once per camera (a second attach logs
        // "reuse a post process not defined as reusable" and leaves the canvas blank)
        this._ssao = new B.SSAO2RenderingPipeline('x3d-ssao', sc, { ssaoRatio: 0.5, blurRatio: 1 }, [], false);
        this._ssao.samples = 16; this._ssao.expensiveBlur = true; this._ssaoCam = null;
      }
      if (this._ssao) {
        const r = (this.getSceneBounds ? this.getSceneBounds().radius : 5);
        this._ssao.radius = Math.max(0.05, r * 0.04);
        this._ssao.totalStrength = cfg.aoIntensity ?? 1;
        this._ssao.maxZ = Math.max(100, r * 12);
        if (this._ssaoCam !== cam) {
          if (this._ssaoCam) sc.postProcessRenderPipelineManager.detachCamerasFromRenderPipeline('x3d-ssao', this._ssaoCam);
          sc.postProcessRenderPipelineManager.attachCamerasToRenderPipeline('x3d-ssao', cam);
          this._ssaoCam = cam;
        }
      }
    } else if (this._ssao && this._ssaoCam) {
      sc.postProcessRenderPipelineManager.detachCamerasFromRenderPipeline('x3d-ssao', this._ssaoCam);
      this._ssaoCam = null;
    }
    // depth of field on the studio pipeline
    const p = this._pipe;
    if (p) {
      p.depthOfFieldEnabled = !!cfg.dof;
      if (cfg.dof && p.depthOfField) {
        p.depthOfField.fStop = Math.max(0.5, 8 / Math.max(0.25, cfg.dofAperture || 2));
        p.depthOfField.focalLength = 50;
        this._dofAuto = !(cfg.dofFocus > 0);
        if (!this._dofAuto) p.depthOfField.focusDistance = cfg.dofFocus * 1000;
      }
    }
    // emissive glow
    if (cfg.glow) {
      if (!this._glow) {
        const g = this._glow = new B.GlowLayer('x3d-glow', sc, { mainTextureSamples: 2, blurKernelSize: 48 });
        // An author ShaderMaterial (demo sprites, splats, skies, ComposedShader) is not something the glow layer can draw with
        // its own effect: it binds no custom attributes, so an instanced quad cloud lands as N black occluders at the origin.
        // Such meshes are left out, unless they ask (metadata.glowOwn) to glow with their own material.
        const seen = new WeakSet();
        const sort = () => {
          for (const m of sc.meshes) {
            if (seen.has(m) || !m.material) continue;
            const author = m.material instanceof B.ShaderMaterial;
            if (!author) { seen.add(m); continue; }
            seen.add(m);
            try { if (m.metadata && m.metadata.glowOwn) g.referenceMeshToUseItsOwnMaterial(m); else g.addExcludedMesh(m); } catch { /* gone */ }
          }
        };
        sort();
        let n = 0;
        this._glowSort = sc.onBeforeRenderObservable.add(() => { if ((++n & 31) === 0 && g.isEnabled) sort(); });
        g.onDisposeObservable.add(() => { sc.onBeforeRenderObservable.remove(this._glowSort); this._glowSort = null; });
      }
      this._glow.intensity = cfg.glowIntensity ?? 0.6;
      this._glow.isEnabled = true;
    } else if (this._glow) this._glow.isEnabled = false;
    // selection outline follows the toggle
    if (this._hl) this._hl.isEnabled = cfg.outline !== false;
  };
  // DOF follows the orbit centre while focus is 0 ("auto")
  const frameDof = P.frame;
  P.frame = function () {
    if (this._dofAuto && this._pipe && this._pipe.depthOfFieldEnabled && this.pose && this._pipe.depthOfField) {
      const a = this.pose.pos, c = this.pose.center;
      this._pipe.depthOfField.focusDistance = Math.max(10, Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) * 1000);
    }
    return frameDof.call(this);
  };
  const setWorld0 = P.setWorld;
  P.setWorld = function (...a) {
    this._sceneBoundsCache = null;   // fly speed came from the first scene's size for every later one
    this._shadowKey = null;
    return setWorld0.apply(this, a);
  };
  const clearWorldLook = P.clearWorld;
  P.clearWorld = function () {
    const r = clearWorldLook.call(this);
    // clearWorld disposes every material and mesh of the scene, the post-process layers included: forget them
    for (const k of ['_ssao', '_glow', '_hl']) { if (this[k]) { try { this[k].dispose(); } catch { /* gone */ } this[k] = null; } }
    this._shadowKey = null;
    return r;
  };

  // ---------------------------------------------------------------------------
  // 14. Scene bounds without the sky: the studio's getSceneBounds skipped `sky` and `aid` meshes but not the core's
  //     Background / TextureBackground spheres (metadata.background, about 900 m across) or fog overlay copies, so Fit,
  //     the grid, fly speed and the shadow frustum of any scene with a Background were sized to the sky.
  // ---------------------------------------------------------------------------
  P.getSceneBounds = function () {
    const mn = new B.Vector3(Infinity, Infinity, Infinity), mx = new B.Vector3(-Infinity, -Infinity, -Infinity);
    let any = false;
    for (const m of (this.scene ? this.scene.meshes : [])) {
      if (!m.isEnabled() || !m.isVisible || m.infiniteDistance) continue;
      const md = m.metadata;
      if (md && (md.sky || md.aid || md.background || md.fogOverlay)) continue;
      const splat = B.GaussianSplattingMesh && m instanceof B.GaussianSplattingMesh;
      if (!m.getTotalVertices || (m.getTotalVertices() === 0 && !splat)) continue;
      m.computeWorldMatrix(true);
      const bi = m.getBoundingInfo && m.getBoundingInfo();
      if (!bi) continue;
      const b = bi.boundingBox, lo = b.minimumWorld, hi = b.maximumWorld;
      // a mesh with no real extent yet (screen-space Layout, empty NURBS) can report infinities or NaN: leave it out
      if (![lo.x, lo.y, lo.z, hi.x, hi.y, hi.z].every((v) => Number.isFinite(v) && Math.abs(v) < 1e7)) continue;
      mn.minimizeInPlace(lo); mx.maximizeInPlace(hi); any = true;
    }
    if (!any) return { center: [0, 0, 0], radius: 5, min: [-2, -2, -2], max: [2, 2, 2] };
    const center = [(mn.x + mx.x) / 2, (mn.y + mx.y) / 2, (mn.z + mx.z) / 2];
    const radius = Math.max(0.5, Math.hypot(mx.x - mn.x, mx.y - mn.y, mx.z - mn.z) / 2);
    return { center, radius, min: [mn.x, mn.y, mn.z], max: [mx.x, mx.y, mx.z] };
  };

  // ---------------------------------------------------------------------------
  // 15. Camera sanity. One scene in the Node Zoo (ScreenFontStyle) gave fitScene a non-finite bound; the pose became NaN
  //     and Babylon's FreeCamera kept NaN in its inertia (cameraDirection, cameraRotation) for good, so every scene opened
  //     after it drew nothing and its spatial sounds threw on each frame. A pose with a non-finite number is now refused
  //     (the last good one stays), and a camera whose view matrix is not finite is reset before it is used.
  // ---------------------------------------------------------------------------
  const finitePose = (p) => !!p && [p.pos, p.q, p.center].every((a) => Array.isArray(a) && a.every(Number.isFinite)) && Number.isFinite(p.fov) && p.fov > 0;
  const resetCam = (c) => {
    if (!c) return;
    if (c.cameraDirection) c.cameraDirection.setAll(0);
    if (c.cameraRotation) c.cameraRotation.setAll(0);
    if (c.rotationQuaternion) c.rotationQuaternion = null;
    if (c.rotation) c.rotation.setAll(0);
    if (c.upVector) c.upVector = new B.Vector3(0, 1, 0);
  };
  const applyCamera2 = P.applyCamera;
  P.applyCamera = function () {
    if (!finitePose(this.pose)) {
      this.pose = finitePose(this._goodPose) ? JSON.parse(JSON.stringify(this._goodPose)) : { pos: [0, 2, 10], q: [0, 0, 0, 1], center: [0, 0, 0], fov: 0.7854 };
      this.tr = null;
      resetCam(this.cam);
      if (!this._nanNoted) { this._nanNoted = true; this.note('the camera was given a non-finite position; it was put back where it last was'); }
    } else this._goodPose = { pos: this.pose.pos.slice(), q: this.pose.q.slice(), center: this.pose.center.slice(), fov: this.pose.fov };
    const r = applyCamera2.call(this);
    const c = this.cam;
    if (c && c.getViewMatrix && ![...c.getViewMatrix(true).m].every(Number.isFinite)) { resetCam(c); applyCamera2.call(this); }
    return r;
  };
  const flyToPose0 = P.flyToPose;
  P.flyToPose = function (to, opts) { if (!finitePose(Object.assign({ fov: (this.pose && this.pose.fov) || 0.7854 }, to))) return; return flyToPose0.call(this, to, opts); };

  // ---------------------------------------------------------------------------
  // 16. WGSL-only shaders on WebGL2. x3d-extensions.js ports unlit, ribbon, point, hatch, vol3d and a few named glass
  // shaders to GLSL and flips the language on WebGL. Generated programs (volume styles "vol-<id>", other ComposedShader
  // WGSL ports) have no GLSL twin; Babylon then looks for "<name>.vertex.fx" on the server. Draw those flat and say so.
  // ---------------------------------------------------------------------------
  if (B.ShaderMaterial && B.ShaderStore) {
    const GLS = B.ShaderStore.ShadersStore;
    GLS['x3dFallbackVertexShader'] = `precision highp float;
attribute vec3 position;
#ifdef WVP
uniform mat4 worldViewProjection;
#else
uniform mat4 worldView; uniform mat4 projection;
#endif
void main(void) {
#ifdef WVP
  gl_Position = worldViewProjection * vec4(position, 1.0);
#else
  gl_Position = projection * worldView * vec4(position, 1.0);
#endif
}`;
    GLS['x3dFallbackFragmentShader'] = `precision highp float;
void main(void) { gl_FragColor = vec4(0.62, 0.66, 0.74, 0.55); }`;
    const Base = B.ShaderMaterial, warned = new Set(), cache = new Map();
    let seq = 0;
    const key = (sp, kind) => (typeof sp === 'string' ? sp : sp && (sp[kind] || sp[kind + 'Element'])) || '';
    G.__x3dShaderFallbacks = G.__x3dShaderFallbacks || [];
    class FallbackShaderMaterial extends Base {
      constructor(name, scene, shaderPath, options, fastMode) {
        const eng = scene && scene.getEngine && scene.getEngine();
        const isWG = !!(eng && (eng.isWebGPU || (B.WebGPUEngine && eng instanceof B.WebGPUEngine)));
        const opts = options ? Object.assign({}, options) : {};
        let sp = shaderPath;
        if (!isWG && opts.shaderLanguage === B.ShaderLanguage.WGSL && sp && typeof sp === 'object' && !sp.vertexSource && !sp.fragmentSource) {
          const v = key(sp, 'vertex'), f = key(sp, 'fragment');
          let translated = false;
          // translator first, even where x3d-extensions.js has a hand-written GLSL twin: the translation follows the core's
          // WGSL as it is today (x3d.loom's 153 scene specs pass on WebGL2 this way); the twins remain the fallback
          if (G.X3DWgslToGlsl) {
            const W = B.ShaderStore.ShadersStoreWGSL, vs = W[v + 'VertexShader'], fs = W[f + 'FragmentShader'];
            if (vs && fs) {
              try {
                // one GLSL pair per distinct source pair: a volume rebuilt with the same styles reuses its program
                let tag = cache.get(vs + '\u0000' + fs);
                if (!tag) {
                  const gv = G.X3DWgslToGlsl.translate(vs, 'vertex'), gf = G.X3DWgslToGlsl.translate(fs, 'fragment');
                  tag = 'x3dw2g_' + (++seq);
                  GLS[tag + 'VertexShader'] = gv; GLS[tag + 'FragmentShader'] = gf;
                  cache.set(vs + '\u0000' + fs, tag);
                }
                sp = { vertex: tag, fragment: tag };
                opts.shaderLanguage = B.ShaderLanguage.GLSL;
                translated = true;
                G.__x3dShaderTranslations = (G.__x3dShaderTranslations || 0) + 1;
              } catch (e) {
                if (!warned.has('tx:' + e.message)) { warned.add('tx:' + e.message); console.warn(`[x3d.babylonjs] ${name}: WGSL to GLSL failed (${e.message})`); }
              }
            }
          }
          if (!translated && (!GLS[key(sp, 'vertex') + 'VertexShader'] || !GLS[key(sp, 'fragment') + 'FragmentShader'])) {
            const wvp = (opts.uniforms || []).includes('worldViewProjection');
            sp = { vertex: 'x3dFallback', fragment: 'x3dFallback' };
            opts.shaderLanguage = B.ShaderLanguage.GLSL;
            opts.attributes = ['position'];
            opts.uniforms = wvp ? ['worldViewProjection'] : ['worldView', 'projection'];
            opts.samplers = [];
            opts.defines = wvp ? ['#define WVP'] : [];
            opts.needAlphaBlending = true;
            const tag = String(name).replace(/-\d+$/, '');
            G.__x3dShaderFallbacks.push(String(name));
            if (!warned.has(tag)) { warned.add(tag); console.warn(`[x3d.babylonjs] ${name}: this WGSL shader has no WebGL2 port; drawn flat. Switch to the WebGPU backend to see it.`); }
          }
        }
        super(name, scene, sp, opts, fastMode);
      }
    }
    B.ShaderMaterial = FallbackShaderMaterial;
  }

  // ---------------------------------------------------------------------------
  // 17. ScreenFontStyle text and ScreenGroup at the camera's depth (see the header)
  // ---------------------------------------------------------------------------
  if (P.makeText) {
    const makeText0 = P.makeText;
    P.makeText = function (shape, g, spec, name) {
      const fsn = g && g.f && g.f.fontStyle;
      if (fsn && fsn.f && !Number.isFinite(Number(fsn.f.size))) {
        const pt = Number(fsn.f.pointSize);
        const size = Number.isFinite(pt) && pt > 0 ? pt / 12 : 1;
        const fs2 = Object.create(fsn, { f: { value: Object.assign({ justify: ['BEGIN'], family: ['SERIF'], spacing: 1, style: 'PLAIN' }, fsn.f, { size }), writable: true, configurable: true } });
        const g2 = Object.create(g, { f: { value: Object.assign({}, g.f, { fontStyle: fs2 }), writable: true, configurable: true } });
        if (!this._screenFontNoted && this.note) { this._screenFontNoted = true; this.note(`ScreenFontStyle: text drawn at ${size.toFixed(2)} units (pointSize / 12), not in screen pixels`); }
        return makeText0.call(this, shape, g2, spec, name);
      }
      return makeText0.call(this, shape, g, spec, name);
    };
  }
  if (BR.layout && BR.layout.placeScreen) {
    const place0 = BR.layout.placeScreen;
    const finiteTN = (tn) => [tn.scaling.x, tn.scaling.y, tn.scaling.z, tn.position.x, tn.position.y, tn.position.z].every(Number.isFinite) &&
      Math.abs(tn.scaling.x) > 1e-12 && (!tn.rotationQuaternion || [tn.rotationQuaternion.x, tn.rotationQuaternion.y, tn.rotationQuaternion.z, tn.rotationQuaternion.w].every(Number.isFinite));
    BR.layout.placeScreen = function (body, r) {
      const tn = r && r.tn;
      if (!tn) return place0.call(this, body, r);
      const keep = { s: tn.scaling.clone(), p: tn.position.clone(), q: tn.rotationQuaternion ? tn.rotationQuaternion.clone() : null };
      const out = place0.call(this, body, r);
      if (!finiteTN(tn)) {
        // the origin sits at the camera's depth this frame: keep the last good placement (or a neutral one) until it moves
        tn.scaling.copyFrom(finiteTN({ scaling: keep.s, position: keep.p, rotationQuaternion: keep.q }) ? keep.s : new B.Vector3(1e-3, 1e-3, 1e-3));
        tn.position.copyFrom([keep.p.x, keep.p.y, keep.p.z].every(Number.isFinite) ? keep.p : B.Vector3.Zero());
        tn.rotationQuaternion = keep.q && [keep.q.x, keep.q.y, keep.q.z, keep.q.w].every(Number.isFinite) ? keep.q : B.Quaternion.Identity();
        if (body && !body._screenNaNNoted && body.note) { body._screenNaNNoted = true; body.note('a ScreenGroup sat at the camera\'s depth for a frame; its last placement was kept'); }
      }
      return out;
    };
  }

  // ---------------------------------------------------------------------------
  // 18. Babylon's lazy sphericalPolynomial getter starts an async conversion and, when it resolves, writes through
  //     `this._texture`. A texture disposed in between (an engine switch, a scene closed while its environment was
  //     still being filtered) has `_texture === null`, and the write throws an unhandled "Cannot set properties of
  //     null (setting '_sphericalPolynomial')". The same getter, holding the InternalTexture it started with.
  // ---------------------------------------------------------------------------
  const BT = B.BaseTexture && B.BaseTexture.prototype;
  const spd = BT && Object.getOwnPropertyDescriptor(BT, 'sphericalPolynomial');
  const Tools = B.CubeMapToSphericalPolynomialTools;
  if (spd && spd.get && spd.set && Tools && Tools.ConvertCubeMapTextureToSphericalPolynomial && !spd.get.__x3d) {
    const get = function () {
      const t = this._texture;
      if (!t) return null;
      if (t._sphericalPolynomial || t._sphericalPolynomialComputed) return t._sphericalPolynomial;
      if (t.isReady && !t._sphericalPolynomialPromise) {
        const pr = Tools.ConvertCubeMapTextureToSphericalPolynomial(this);
        t._sphericalPolynomialPromise = pr;
        if (pr === null) t._sphericalPolynomialComputed = true;
        else pr.then((sp) => { t._sphericalPolynomial = sp; t._sphericalPolynomialComputed = true; }, () => { t._sphericalPolynomialComputed = true; });
      }
      return null;
    };
    get.__x3d = true;
    Object.defineProperty(BT, 'sphericalPolynomial', { get, set: spd.set, enumerable: spd.enumerable, configurable: true });
  }

  // ---------------------------------------------------------------------------
  // 19. The sky at the far plane (see the header). BR.bg keeps the meshes per bound node in body._bg.
  // ---------------------------------------------------------------------------
  const SKY_R = 900, hooked = new WeakSet();
  const fitSky = (body) => {
    const sc = body.scene, st = body._bg;
    if (!sc || !st || hooked.has(sc)) return;
    hooked.add(sc);
    let last = 0;
    sc.onBeforeRenderObservable.add(() => {
      const cam = sc.activeCamera, map = body._bg;
      if (!cam || !map || !map.size) return;
      const k = Math.max(1, (cam.maxZ > 0 ? cam.maxZ : 1e4) * 0.92 / SKY_R);
      if (k === last && !map.__dirty) return;
      last = k; map.__dirty = false;
      for (const list of map.values()) for (const m of list) if (!m.isDisposed()) m.scaling.setAll(k);
    });
  };
  if (BR.bg && BR.bg.make && !BR.bg.make.__x3d) {
    const make = BR.bg.make;
    BR.bg.make = function (body, n) {
      const r = make.apply(this, arguments);
      try { if (body && body._bg) { body._bg.__dirty = true; fitSky(body); } } catch { /* the sky stays as the core drew it */ }
      return r;
    };
    BR.bg.make.__x3d = true;
  }
  // ---------------------------------------------------------------------------
  // 20. Laws of the standard that this engine broke (see the header)
  // ---------------------------------------------------------------------------
  {
    const P = Body.prototype, M = B.Matrix;

    // a. A TransformNode holds position, rotation and scale. Everything else (shear) goes into its pivot matrix, which
    //    Babylon applies first and as it is.
    const applyTransform = P.applyTransform;
    P.applyTransform = function (n, tn) {
      const f = n.f, S = f.scale, c = f.center, sr = f.scaleOrientation, even = S[0] === S[1] && S[1] === S[2];
      if (even || !sr[3]) { if (tn._x3dShear) { tn.setPivotMatrix(M.Identity(), false); tn._x3dShear = false; } }
      if (!sr[3] && !c[0] && !c[1] && !c[2]) return applyTransform.call(this, n, tn);
      const move = (v, k) => M.Translation(k * v[0], k * v[1], k * v[2]);
      const turn = (r, k) => { const m = new M(); new B.Quaternion(...R.quat.fromAxisAngle(r, k * r[3])).toRotationMatrix(m); return m; };
      if (even || !sr[3]) {   // no shear: T C R S -C is a position, a rotation and a scale
        const q = new B.Quaternion(...R.quat.fromAxisAngle(f.rotation, f.rotation[3])), rm = new M(); q.toRotationMatrix(rm);
        const o = B.Vector3.TransformCoordinates(new B.Vector3(-c[0] * S[0], -c[1] * S[1], -c[2] * S[2]), rm);
        tn.position.set(f.translation[0] + c[0] + o.x, f.translation[1] + c[1] + o.y, f.translation[2] + c[2] + o.z);
        tn.rotationQuaternion = q; tn.scaling.set(S[0], S[1], S[2]);
        return;
      }
      let m = M.Identity();   // row vectors: the factor next to the point comes first
      for (const x of [move(c, -1), turn(sr, -1), M.Scaling(S[0], S[1], S[2]), turn(sr, 1), turn(f.rotation, 1), move(c, 1), move(f.translation, 1)]) m = m.multiply(x);
      tn.position.set(0, 0, 0); tn.rotationQuaternion = B.Quaternion.Identity(); tn.scaling.set(1, 1, 1);
      tn.setPivotMatrix(m, false); tn._x3dShear = true;
    };

    // b. LOD (23.4.3): the level is the number of ranges that the eye is beyond, the last child for every level past the end.
    const chooseLevels = (body) => {
      const cam = body.scene && body.scene.activeCamera; if (!cam) return;
      for (const r of body._lods) {
        if (r.tn.isDisposed()) { body._lods.delete(r); continue; }
        const f = r.node.f, eye = B.Vector3.TransformCoordinates(cam.globalPosition, M.Invert(r.tn.computeWorldMatrix(true)));
        const d = Math.hypot(eye.x - f.center[0], eye.y - f.center[1], eye.z - f.center[2]);
        let level = 0; while (level < f.range.length && d >= f.range[level]) level++;
        level = Math.min(level, r.kids.length - 1);
        if (level === r.level && r.kids.length === r.shown) continue;
        r.level = level; r.shown = r.kids.length;
        r.kids.forEach((k, i) => { if (k && k.tn) k.tn.setEnabled(i === level && !(k.node && k.node.f.visible === false)); });
      }
    };
    const build = P.build;
    P.build = function (n, parent, chain) {
      if (!n || n.type !== 'LOD') return build.call(this, n, parent, chain);
      const r = this.buildGroup(n, parent, chain); r.level = -1;
      if (!this._lods) { this._lods = new Set(); this.scene.onBeforeRenderObservable.add(() => chooseLevels(this)); }
      this._lods.add(r);
      if (this.recs) { const l = this.recs.get(n.id) || []; if (!l.includes(r)) l.push(r); this.recs.set(n.id, l); }
      return r;
    };

    // c. TriangleStripSet: triangle k of a strip is (k, k+1, k+2), every odd one with its first two swapped.
    const strips = (g) => {
      const tri = [], faceOf = []; let s0 = 0;
      for (const n of g.f.stripCount || []) { for (let k = 0; k + 2 < n; k++) { const a = s0 + k; if (k % 2) tri.push(a + 1, a, a + 2); else tri.push(a, a + 1, a + 2); faceOf.push(faceOf.length); } s0 += n; }
      return BR.compose(g, tri, faceOf);
    };
    // e. A Cylinder with a part left out: the same 48 sides as the full one.
    const openCylinder = (g) => {
      const f = g.f, r = f.radius, h = f.height / 2, pos = [], nrm = [], uv = [], idx = [], N = 48, at = (i) => { const a = (2 * Math.PI * i) / N; return [-Math.sin(a), -Math.cos(a)]; };
      if (f.side !== false) for (let i = 0; i <= N; i++) { const [x, z] = at(i); pos.push(x * r, -h, z * r, x * r, h, z * r); nrm.push(x, 0, z, x, 0, z); uv.push(i / N, 0, i / N, 1); if (i < N) { const a = 2 * i; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
      for (const [on, y] of [[f.top, 1], [f.bottom, -1]]) {
        if (on === false) continue;
        const b = pos.length / 3;
        for (let i = 0; i < N; i++) { const [x, z] = at(i); pos.push(x * r, y * h, z * r); nrm.push(0, y, 0); uv.push(0.5 + x / 2, 0.5 - (y * z) / 2); if (i > 1) idx.push(...(y > 0 ? [b, b + i - 1, b + i] : [b, b + i, b + i - 1])); }
      }
      return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), idx: Uint32Array.from(idx), col: null };
    };
    const isOpen = (g) => g.type === 'Cylinder' && (g.f.top === false || g.f.bottom === false || g.f.side === false);
    const own = (g) => (g.type === 'TriangleStripSet' ? strips : isOpen(g) ? openCylinder : null);
    const geometryData = P.geometryData;
    P.geometryData = function (g) {
      const src = g.__law; if (!src) return geometryData.call(this, g);
      const f = src.f, ver = [src, f.coord, f.normal, f.color, f.texCoord].map((x) => (x ? x.version || 0 : -1)).join('.');
      const hit = this.geoCache.get(src.id); if (hit && hit.ver === ver) return hit;
      const out = Object.assign({ ver }, own(src)(src)); this.geoCache.set(src.id, out); return out;
    };
    const makeMesh = P.makeMesh;
    P.makeMesh = function (shape, g, spec, pass) {
      if (g.__law || !own(g)) return makeMesh.call(this, shape, g, spec, pass);
      if (isOpen(g) && g.f.top === false && g.f.bottom === false && g.f.side === false) return null;
      return makeMesh.call(this, shape, Object.create(g, { type: { value: 'IndexedTriangleSet' }, __law: { value: g } }), spec, pass);
    };

    // d. Tc' = -C S R C T Tc (18.4.8). Babylon reads a 2D coordinate as (s, t, 1, 0), so the shift belongs in the third row.
    const makeMaterial = P.makeMaterial;
    P.makeMaterial = function (shape, g, spec, mesh) {
      const m = makeMaterial.call(this, shape, g, spec, mesh), a = shape.f.appearance, tt = a && a.f.textureTransform, tn = a && a.f.texture;
      if (tt && tt.type === 'TextureTransform' && tn && tn.type !== 'MultiTexture' && m && m.diffuseTexture) {
        const f = tt.f, c = f.center || [0, 0], s = f.scale || [1, 1], t = f.translation || [0, 0], co = Math.cos(f.rotation || 0), si = Math.sin(f.rotation || 0), x = t[0] + c[0], y = t[1] + c[1];
        const w = M.FromArray([s[0] * co, s[1] * si, 0, 0, -s[0] * si, s[1] * co, 0, 0, s[0] * (co * x - si * y) - c[0], s[1] * (si * x + co * y) - c[1], 1, 0, 0, 0, 0, 1]);
        m.diffuseTexture.getTextureMatrix = () => w;
      }
      return m;
    };

    // f. An empty list lights everything, so a lamp with nothing in its group gets a list with one mesh that nobody draws.
    if (BR.light && BR.light.scope && !BR.light.scope.__x3d) {
      const scope = BR.light.scope;
      BR.light.scope = function (body) {
        scope.apply(this, arguments);
        for (const l of body._x3dLights || []) {
          if (l.node.f.global !== false || l.includedOnlyMeshes.length) continue;
          if (!body._nobody || body._nobody.isDisposed()) { body._nobody = new B.Mesh('nobody', body.scene); body._nobody.setEnabled(false); body._nobody.isPickable = false; }
          l.includedOnlyMeshes = [body._nobody];
        }
      };
      BR.light.scope.__x3d = true;
    }
  }

  // ---------------------------------------------------------------------------
  // 21. UNIT category='angle' (19775-1 4.3.6): the file is read with its angles in radians
  // ---------------------------------------------------------------------------
  {
    const ANGLES = new Set(['creaseAngle', 'beamWidth', 'cutOffAngle', 'startAngle', 'endAngle', 'minAngle', 'maxAngle', 'axis1Angle', 'axis2Angle', 'axis3Angle', 'diskAngle', 'skyAngle', 'groundAngle', 'coneInnerAngle', 'coneOuterAngle']);
    const kind = (node, field) => {   // 'all' numbers are angles, every 'fourth' one is, or none
      const d = R.DEFS[node] && R.DEFS[node][field], t = d && d[0];
      if (t === 'SFRotation' || t === 'MFRotation') return 'fourth';
      if (ANGLES.has(field) || (field === 'fieldOfView' && !/^Ortho|^TextureProjectorParallel$/.test(node)) || (field === 'rotation' && node === 'TextureTransform')
        || (field === 'offset' && node === 'CylinderSensor') || (field === 'angle' && node === 'ConeEmitter')) return 'all';
      return null;
    };
    const toRadians = (text) => {
      if (typeof text !== 'string' || !/<unit\b/.test(text)) return text;
      const doc = new DOMParser().parseFromString(text, 'application/xml'); if (doc.getElementsByTagName('parsererror').length) return text;
      const unit = [...doc.getElementsByTagName('unit')].find((u) => u.getAttribute('category') === 'angle'), k = unit ? Number(unit.getAttribute('conversionFactor')) : 1;
      if (!(k > 0) || k === 1) return text;
      const scale = (e, name, how) => {
        const v = e.getAttribute(name); if (!how || !v || !v.trim()) return;
        e.setAttribute(name, v.trim().split(/[\s,]+/).map((x, i) => (how === 'all' || i % 4 === 3 ? String(Number(x) * k) : x)).join(' '));
      };
      const rotations = new Set();   // "prototype field" pairs that hold rotations
      for (const p of doc.querySelectorAll('ProtoDeclare > ProtoInterface > field, ExternProtoDeclare > field')) {
        if (!/^[SM]FRotation$/.test(p.getAttribute('type'))) continue;
        const proto = p.closest('ProtoDeclare, ExternProtoDeclare'); rotations.add(proto.getAttribute('name') + ' ' + p.getAttribute('name')); scale(p, 'value', 'fourth');
      }
      for (const v of doc.getElementsByTagName('fieldValue')) if (v.parentElement && rotations.has(v.parentElement.getAttribute('name') + ' ' + v.getAttribute('name'))) scale(v, 'value', 'fourth');
      for (const e of doc.getElementsByTagName('*')) if (R.DEFS[e.nodeName]) for (const a of [...e.attributes]) scale(e, a.name, kind(e.nodeName, a.name));
      unit.setAttribute('conversionFactor', '1');
      return new XMLSerializer().serializeToString(doc);
    };
    const parse = R.parseX3D;
    R.parseX3D = Object.assign(function (text) { return parse.call(this, toRadians(text)); }, parse);
  }
})(typeof window !== 'undefined' ? window : globalThis);
