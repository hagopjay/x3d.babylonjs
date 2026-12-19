// Extracted from x3d.loom/x3d.export/src/walk-babylon.js
/* x3d.export walker for Babylon.js: a BABYLON.Scene -> writer IR, engine state only (never mesh.metadata, light.node or
   any reader object; tools/roundtrip-babylon.js strips them first). Same IR and writer as walk-three.js.
   Conventions (opts.convention):
     'bridge'   the x3d.loom Babylon bridge (x3d.webgpu/demo/src/brain/body.js + bridge/src/body-br.js + nodes/*):
                right-handed scene; MeshBuilder primitives wound clockwise (material.sideOrientation says so); PointLight /
                SpotLight `range` packs the attenuation as 1 + a1q + 4096 a2q (nodes/PointLight.js refresh); SpotLight angle =
                2 cutOffAngle, innerAngle = 2 beamWidth; scene.ambientColor = sum of light colour x ambientIntensity
                (BR.light.ambient); StandardMaterial specularPower = shininess x 128 (refreshPhong); LINEAR fog fogEnd =
                visibilityRange, EXPONENTIAL fogDensity = 2 / visibilityRange (nodes/LocalFog.js); the headlight is the light
                named 'x3d-headlight'; light names DEF + '-light'; shape nodes 'shape-' + (DEF or id); group nodes DEF or type
     'physical' any other Babylon scene: light falloff as Babylon defines it, fogDensity as given */
(function (G) {
  function walkBabylon(o) {
    const B = o.BABYLON || G.BABYLON, CAT = G.X3DCAT || (typeof require !== 'undefined' && require('./catalogue.js'));
    const sc = o.scene, BR = (o.convention || 'physical') === 'bridge', losses = [], L = (m) => { if (!losses.includes(m)) losses.push(m); };
    const isType = (s) => !!(CAT && CAT.nodes[s]);
    const c3 = (c) => [c.r, c.g, c.b];
    function defOf(x, kind) {
      let n = x.name || ''; if (!n) return null;
      if (BR && kind === 'light') n = n.replace(/-light$/, '');
      if (BR && kind === 'shape') { if (!n.startsWith('shape-')) return null; n = n.slice(6); if (/^\d+$/.test(n)) return null; }
      if (BR && kind === 'mesh') return null;   // bridge mesh names are DEF + '-' + kind + pass: decorations, not names
      if (n === 'x3d-root' || isType(n)) return null;
      return n;
    }
    function axisAngle(q) {
      q = q.clone().normalize(); if (q.w < 0) q = new B.Quaternion(-q.x, -q.y, -q.z, -q.w);
      const s = Math.sqrt(Math.max(0, 1 - q.w * q.w)), a = 2 * Math.acos(Math.min(1, q.w));
      return s < 1e-9 || a < 1e-9 ? [0, 0, 1, 0] : [q.x / s, q.y / s, q.z / s, a];
    }
    function local(x) {   // row-vector matrices: world = local * parentWorld
      x.computeWorldMatrix(true); const w = x.getWorldMatrix().clone();
      if (!x.parent) return w; const pi = new B.Matrix(); x.parent.computeWorldMatrix(true); x.parent.getWorldMatrix().invertToRef(pi); return w.multiply(pi);
    }
    /* float32 residue (x3d-blender-io batch 12): a translation component more than a million times smaller than the largest of
       its vector, or under 1e-6 when all are, is the remainder of a parent's inverse, not a placement; a rotation under 1e-6 rad and a
       scale within 1e-6 of 1 likewise. Without this each round trip wraps the shape in one more Transform (FM 613). */
    const clean = (f) => { const t = f.translation, big = Math.max(...t.map(Math.abs)); f.translation = t.map((v) => (Math.abs(v) < Math.max(1e-6, big * 1e-6) ? 0 : v));
      if (Math.abs(f.rotation[3]) < 1e-6) f.rotation = [0, 0, 1, 0]; f.scale = f.scale.map((v) => (Math.abs(v - 1) < 1e-6 ? 1 : v));
      return f.translation.every((v) => v === 0) && f.rotation[3] === 0 && f.scale.every((v) => v === 1); };
    function trs(m, what) {
      const s = new B.Vector3(), q = new B.Quaternion(), t = new B.Vector3(); m.decompose(s, q, t);
      const back = B.Matrix.Compose(s, q, t), e = m.m, b = back.m; let d = 0; for (let i = 0; i < 16; i++) d = Math.max(d, Math.abs(e[i] - b[i]));
      if (d > 1e-5) L('Transform: shear in ' + what + ' dropped');
      const f = { translation: [t.x, t.y, t.z], rotation: axisAngle(q), scale: [s.x, s.y, s.z] };
      return { id: clean(f), f };
    }
    const VK = B.VertexBuffer;
    const texMemo = new Map();
    function texture(t) {
      if (!t) return null; if (texMemo.has(t)) return texMemo.get(t);
      let n = null; const url = t.url || t.name || '';
      if (t.isCube) L('CubeTexture on a material: not written (L2)');
      else if (url && !/^blob:/.test(url) && !/^data:/.test(url) && /\.\w{3,4}(\?|$)/.test(url)) n = { type: 'ImageTexture', f: { url: [o.relativeUrl ? o.relativeUrl(url) : url] } };
      else if (url && /^data:/.test(url)) n = { type: 'ImageTexture', f: { url: [url] } };
      else if (t._texture && t._texture._bufferView && t.getSize) {   // a RawTexture keeps the bytes it was made from (the bridge's PixelTexture): written back as a PixelTexture, rows as given
        const { width: w, height: h } = t.getSize(), d = t._texture._bufferView, bpp = d.length / (w * h), comps = t.hasAlpha ? 4 : 3, px = [w, h, comps];
        for (let i = 0; i < w * h; i++) { let v = 0; for (let k = 0; k < comps; k++) v = v * 256 + d[i * bpp + k]; px.push(v); }
        n = { type: 'PixelTexture', f: { image: px } };
      } else L('texture without a url or pixel data (dynamic, video): not written (L2: read back the pixels)');
      if (n) { n.f.repeatS = t.wrapU !== B.Texture.CLAMP_ADDRESSMODE; n.f.repeatT = t.wrapV !== B.Texture.CLAMP_ADDRESSMODE; }
      texMemo.set(t, n); return n;
    }
    /* the uv matrix as the engine applies it (Texture.getTextureMatrix: the bridge overrides it per texture, three's offset/repeat
       otherwise), decomposed like walk-three.js's textureTransform: M = S R T with center 0; a shear has no X3D form */
    function uvTransform(t) {
      if (!t || !t.getTextureMatrix) return null; let M; try { M = t.getTextureMatrix(); } catch (e) { return null; } if (!M) return null;
      const e = M.m, a = e[0], c = e[1], b = e[4], d = e[5], tx = e[8] !== 0 && e[12] === 0 ? e[8] : e[12], ty = e[9] !== 0 && e[13] === 0 ? e[9] : e[13];
      if (Math.abs(a - 1) + Math.abs(b) + Math.abs(c) + Math.abs(d - 1) + Math.abs(tx) + Math.abs(ty) < 1e-9) return null;
      const det = a * d - b * c;
      if (BR) {   // the bridge's ttMatrix (body-br.js) is T C R S -C, the reverse of 19775-1's -C S R C T (FM 614): scale from the column lengths, translation as is
        const sx = Math.hypot(a, c), sy = Math.sign(det || 1) * Math.hypot(b, d);
        if (Math.abs((a * b + c * d) / (sx * sy || 1)) > 1e-5) L('texture transform: shear dropped');
        return { type: 'TextureTransform', f: { scale: [sx, sy], rotation: Math.atan2(c / sx, a / sx), translation: [tx, ty] } };
      }
      const sx = Math.hypot(a, b), sy = Math.sign(det || 1) * Math.hypot(c, d);
      if (Math.abs((a * c + b * d) / (sx * sy || 1)) > 1e-5) L('texture transform: shear dropped');
      return { type: 'TextureTransform', f: { scale: [sx, sy], rotation: Math.atan2(c / sy, a / sx), translation: [(d * tx - b * ty) / det, (-c * tx + a * ty) / det] } };
    }
    const matMemo = new Map();
    function appearance(m) {
      if (!m) return null; if (matMemo.has(m)) return matMemo.get(m);
      const a = { type: 'Appearance', f: {} }, tr = m.alpha < 1 ? 1 - m.alpha : 0;
      if (m instanceof B.PBRMaterial || m instanceof B.PBRMetallicRoughnessMaterial) {
        a.f.material = { type: 'PhysicalMaterial', f: { baseColor: c3(m.albedoColor || m.baseColor), metallic: m.metallic ?? 1, roughness: m.roughness ?? 1, emissiveColor: c3(m.emissiveColor), transparency: tr, baseTexture: texture(m.albedoTexture || m.baseTexture) } };
      } else if (m instanceof B.StandardMaterial) {
        if (m.disableLighting) a.f.material = { type: 'UnlitMaterial', f: { emissiveColor: c3(m.emissiveColor), transparency: tr, emissiveTexture: texture(m.emissiveTexture || m.diffuseTexture) } };
        else { a.f.material = { type: 'Material', f: { diffuseColor: c3(m.diffuseColor), emissiveColor: c3(m.emissiveColor), specularColor: c3(m.specularColor), shininess: Math.min(1, Math.max(0, m.specularPower / 128)), transparency: tr } }; if (m.diffuseTexture) { a.f.texture = texture(m.diffuseTexture); const tt = uvTransform(m.diffuseTexture); if (tt) a.f.textureTransform = tt; }
          if (BR && m.ambientColor) { const d = m.diffuseColor, k = [0, 1, 2].filter((i) => c3(d)[i] > 1e-6).map((i) => c3(m.ambientColor)[i] / c3(d)[i]); if (k.length) a.f.material.f.ambientIntensity = k.reduce((x, y) => x + y) / k.length; } }   // inverse of body-br refreshPhong: ambientColor = ambientIntensity x diffuseColor
      } else { L((m.getClassName ? m.getClassName() : 'material') + ': no X3D material for it (shader code is not data); written without a material'); }
      matMemo.set(m, a); return a;
    }
    function geometry(mesh) {
      const pos = mesh.getVerticesData && mesh.getVerticesData(VK.PositionKind); if (!pos || !pos.length) return null;
      const f = { coord: { type: 'Coordinate', f: { point: Array.from(pos) } } }, nrm = mesh.getVerticesData(VK.NormalKind), uv = mesh.getVerticesData(VK.UVKind), col = mesh.getVerticesData(VK.ColorKind);
      if (nrm) f.normal = { type: 'Normal', f: { vector: Array.from(nrm) } };
      if (uv) f.texCoord = { type: 'TextureCoordinate', f: { point: Array.from(uv) } };
      if (col && mesh.useVertexColors !== false) { const rgba = col.length === pos.length / 3 * 4; f.color = rgba && Array.from(col).some((v, i) => i % 4 === 3 && v < 0.999) ? { type: 'ColorRGBA', f: { color: Array.from(col) } } : { type: 'Color', f: { color: rgba ? Array.from(col).filter((_, i) => i % 4 !== 3) : Array.from(col) } }; }
      const m = mesh.material, cw = m && (m.sideOrientation === B.Material.ClockWiseSideOrientation) === !!sc.useRightHandedSystem;
      f.solid = !!(m && m.backFaceCulling);
      const idx = mesh.getIndices();   // clockwise faces (the bridge's MeshBuilder primitives) are rewound to counter-clockwise, so the file is the same after a second trip
      if (idx && idx.length) { const ix = Array.from(idx); if (cw) for (let i = 0; i + 2 < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } return { type: 'IndexedTriangleSet', f: Object.assign(f, { index: ix }) }; }
      if (cw) f.ccw = false;
      return { type: 'TriangleSet', f };
    }
    function light(l) {
      if (BR && l.name === 'x3d-headlight') return null;
      const f = { color: c3(l.diffuse), on: l.isEnabled(), global: true, intensity: l.intensity };
      if (l instanceof B.HemisphericLight) { L('HemisphericLight: no X3D light for it'); return null; }
      if (l instanceof B.DirectionalLight) return { type: 'DirectionalLight', def: defOf(l, 'light'), f: Object.assign(f, { direction: [l.direction.x, l.direction.y, l.direction.z] }) };
      f.location = [l.position.x, l.position.y, l.position.z];
      if (BR) { const v = Math.round(l.range - 1), a2 = Math.floor(v / 4096), a1 = v - a2 * 4096; f.attenuation = [1, a1 / 1000, a2 / 1000]; f.radius = 1e4; L(l.getClassName() + ': radius is a per-mesh cull in the bridge, not light data; written as 10000'); }
      else { f.radius = l.range > 0 && l.range < 1e30 ? l.range : 1e6; f.attenuation = [1, 0, 0]; L(l.getClassName() + ': Babylon falloff (linear to range) written as no attenuation'); }
      if (l instanceof B.SpotLight) { f.direction = [l.direction.x, l.direction.y, l.direction.z]; f.cutOffAngle = l.angle / 2; f.beamWidth = (l.innerAngle || 0) / 2; if (!BR && l.exponent) L('SpotLight exponent has no X3D form'); return { type: 'SpotLight', def: defOf(l, 'light'), f }; }
      return { type: 'PointLight', def: defOf(l, 'light'), f };
    }
    const shapeMemo = new Map();
    function node(x) {
      if (o.skip && o.skip.includes(x)) return [];
      const kids = x.getChildren ? x.getChildren(null, true) : [];
      let inner = [];
      if (x instanceof B.Light) { const l = light(x); return l ? [l] : []; }
      if (x instanceof B.Camera) return [];
      if (x instanceof B.AbstractMesh) {
        if (x instanceof B.InstancedMesh) L('InstancedMesh: written as its own Shape');
        if (x.isVisible !== false && x.isEnabled(false) !== false && x.getTotalVertices && x.getTotalVertices() > 0) {
          if (x.material && (x.material instanceof B.ShaderMaterial)) L('ShaderMaterial: shader code is not data (points, lines, glass, volumes, unlit textures in the bridge); written without a material');
          const g = geometry(x); if (g) { const key = (x.geometry ? x.geometry.uniqueId : x.uniqueId) + '|' + (x.material ? x.material.uniqueId : 0); let s = shapeMemo.get(key); if (!s) { s = { type: 'Shape', f: { appearance: appearance(x.material), geometry: g } }; shapeMemo.set(key, s); } inner.push(s); }
        }
      }
      for (const c of kids) inner.push(...node(c));
      const t = trs(local(x), x.name || 'node'), en = x.isEnabled(false) !== false;
      const kind = x instanceof B.AbstractMesh ? 'mesh' : x.name && x.name.startsWith('shape-') ? 'shape' : 'group', def = defOf(x, kind);
      if (kind === 'shape' && inner.length === 1 && inner[0].type === 'Shape' && t.id) { if (def) inner[0].def = def; if (!en) inner[0].f.visible = false; return inner; }
      if (t.id && !def && en) return inner;
      return [{ type: t.id ? 'Group' : 'Transform', def, f: Object.assign(t.id ? {} : t.f, { children: inner, visible: en }) }];
    }
    const out = [];
    const cam = o.camera || sc.activeCamera;
    if (cam) {
      cam.computeWorldMatrix(true); const s = new B.Vector3(), q = new B.Quaternion(), p = new B.Vector3(); cam.getWorldMatrix().decompose(s, q, p);
      if (!sc.useRightHandedSystem) L('left-handed scene: the camera and every transform need a Z flip (not applied)');
      const aspect = o.aspect || 1, v = cam.fov, vert = cam.fovMode !== B.Camera.FOVMODE_HORIZONTAL_FIXED;
      if (cam.mode === B.Camera.ORTHOGRAPHIC_CAMERA) out.push({ type: 'OrthoViewpoint', f: { position: [p.x, p.y, p.z], orientation: axisAngle(q), fieldOfView: [cam.orthoLeft, cam.orthoBottom, cam.orthoRight, cam.orthoTop] } });
      else { const vv = vert ? v : 2 * Math.atan(Math.tan(v / 2) / aspect); out.push({ type: 'Viewpoint', f: { position: [p.x, p.y, p.z], orientation: axisAngle(q), fieldOfView: aspect >= 1 ? vv : 2 * Math.atan(Math.tan(vv / 2) * aspect) } }); }
    }
    const head = sc.lights.find((l) => l.name === 'x3d-headlight');
    out.push({ type: 'NavigationInfo', f: { headlight: !!(head && head.isEnabled()) } });
    const cc = sc.clearColor, dflt = BR && Math.abs(cc.r - 0.003) + Math.abs(cc.g - 0.005) + Math.abs(cc.b - 0.012) < 1e-4;   // the bridge page's own dark clear colour (body.js init) stands for no Background
    if (cc && (cc.r || cc.g || cc.b) && !dflt) { out.push({ type: 'Background', f: { skyColor: [[cc.r, cc.g, cc.b]] } }); if (BR) L('Background: the bridge keeps one clear colour (a mix of sky and ground); gradients are not engine state'); }
    if (sc.fogMode === B.Scene.FOGMODE_LINEAR) out.push({ type: 'Fog', f: { color: c3(sc.fogColor), fogType: 'LINEAR', visibilityRange: sc.fogEnd } });
    else if (sc.fogMode === B.Scene.FOGMODE_EXP || sc.fogMode === B.Scene.FOGMODE_EXP2) out.push({ type: 'Fog', f: { color: c3(sc.fogColor), fogType: 'EXPONENTIAL', visibilityRange: 2 / Math.max(sc.fogDensity, 1e-9) } });
    const tree = []; for (const c of (o.root ? [o.root] : sc.rootNodes)) tree.push(...(o.root ? [].concat(...c.getChildren(null, true).map(node)) : node(c)));
    const amb = sc.ambientColor; if (amb && (amb.r || amb.g || amb.b)) {
      const ls = []; const find = (a) => { for (const n of a) { if (/Light$/.test(n.type)) ls.push(n); if (n.f && n.f.children) find(n.f.children); } }; find(tree);
      if (ls.length === 1 && ls[0].f.color.every((c) => c > 1e-6)) ls[0].f.ambientIntensity = [amb.r / ls[0].f.color[0], amb.g / ls[0].f.color[1], amb.b / ls[0].f.color[2]].reduce((a, b) => a + b) / 3;
      else if (ls.length) { ls[0].f.ambientIntensity = Math.max(amb.r, amb.g, amb.b); L('scene ambient colour of ' + ls.length + ' lights given to the first'); }
    }
    out.push(...tree);
    return { ir: { type: 'Scene', f: { children: out }, routes: [] }, losses };
  }
  const API = { walkBabylon };
  G.X3DWalkBabylon = API;
})(typeof window !== 'undefined' ? window : globalThis);
