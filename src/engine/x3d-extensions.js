/* x3d-extensions.js
 * Clean X3D 4.1 + Dual WebGPU/WebGL2 + Enhanced Camera + Babylon Accoutrements layer
 * Layered cleanly over x3d-babylon-core.js + x3d-catalogue.js without mutating upstream files.
 */
(function () {
  'use strict';
  const G = typeof window !== 'undefined' ? window : globalThis;
  const B = G.BABYLON;
  const R = G.__R;
  const BR = G.__bridge;
  const CAT = G.X3DCAT;
  if (!B || !R || !BR) {
    console.error('[x3d-extensions] Missing BABYLON or __R/__bridge globals');
    return;
  }

  /* ============================================================================
   * 1. X3D 4.1 FULL SCHEMA HYDRATION (267/267 concrete nodes from X3DUOM 4.1)
   * ========================================================================== */
  const SKIP_CAT_FIELDS = new Set(['DEF', 'USE', 'IS', 'class', 'id', 'style', 'containerField']);
  const ACCESS_MAP = { initializeOnly: 'init', inputOnly: 'in', outputOnly: 'out', inputOutput: 'io' };
  const _nums = (s) => {
    const t = String(s || '').replace(/,/g, ' ').trim();
    return t ? t.split(/\s+/).map((x) => { const v = parseFloat(x); return Number.isFinite(v) ? v : 0; }) : [];
  };
  const _chunk = (a, n) => { const o = []; for (let i = 0; i + n <= a.length; i += n) o.push(a.slice(i, i + n)); return o; };
  const _fixed = (n, d) => (s) => { const a = _nums(s); while (a.length < n) a.push(d[a.length] ?? 0); return a.slice(0, n); };

  // Ensure every X3D 4.1 field type has a parser
  Object.assign(R.PARSE, {
    SFVec2d: R.PARSE.SFVec2d || _fixed(2, [0, 0]),
    SFVec3d: R.PARSE.SFVec3d || _fixed(3, [0, 0, 0]),
    SFVec4d: R.PARSE.SFVec4d || _fixed(4, [0, 0, 0, 0]),
    SFMatrix3f: R.PARSE.SFMatrix3f || _fixed(9, [1,0,0,0,1,0,0,0,1]),
    SFMatrix3d: R.PARSE.SFMatrix3d || _fixed(9, [1,0,0,0,1,0,0,0,1]),
    SFMatrix4f: R.PARSE.SFMatrix4f || _fixed(16, [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]),
    SFMatrix4d: R.PARSE.SFMatrix4d || _fixed(16, [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]),
    MFVec2d: R.PARSE.MFVec2d || ((s) => _chunk(_nums(s), 2)),
    MFVec3d: R.PARSE.MFVec3d || ((s) => _chunk(_nums(s), 3)),
    MFVec4d: R.PARSE.MFVec4d || ((s) => _chunk(_nums(s), 4)),
    MFVec4f: R.PARSE.MFVec4f || ((s) => _chunk(_nums(s), 4)),
    MFDouble: R.PARSE.MFDouble || _nums,
    MFBool: R.PARSE.MFBool || ((s) => String(s || '').replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean).map((t) => /^true$/i.test(t))),
    MFMatrix3f: R.PARSE.MFMatrix3f || ((s) => _chunk(_nums(s), 9)),
    MFMatrix3d: R.PARSE.MFMatrix3d || ((s) => _chunk(_nums(s), 9)),
    MFMatrix4f: R.PARSE.MFMatrix4f || ((s) => _chunk(_nums(s), 16)),
    MFMatrix4d: R.PARSE.MFMatrix4d || ((s) => _chunk(_nums(s), 16)),
    MFRotation: R.PARSE.MFRotation || ((s) => _chunk(_nums(s), 4)),
    MFPixel: R.PARSE.MFPixel || ((s) => String(s || '').replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean).map((t) => (/^0x/i.test(t) ? parseInt(t, 16) : parseInt(t, 10) || 0))),
    SFImage: R.PARSE.SFImage || ((s) => _nums(String(s || '').replace(/0x[0-9a-f]+/gi, (h) => parseInt(h, 16)))),
  });

  function defaultForCatField(type, raw) {
    if (type === 'SFNode') return null;
    if (type === 'MFNode') return [];
    if (raw == null || raw === '') {
      if (type === 'SFBool') return false;
      if (type === 'SFFloat' || type === 'SFInt32' || type === 'SFTime' || type === 'SFDouble') return 0;
      if (type === 'SFString') return '';
      if (type === 'SFVec2f' || type === 'SFVec2d') return [0, 0];
      if (type === 'SFVec3f' || type === 'SFVec3d' || type === 'SFColor') return [0, 0, 0];
      if (type === 'SFVec4f' || type === 'SFVec4d' || type === 'SFColorRGBA') return [0, 0, 0, 1];
      if (type === 'SFRotation') return [0, 0, 1, 0];
      if (type.startsWith('MF')) return [];
      return null;
    }
    if (type === 'SFString') return String(raw).replace(/^"(.*)"$/, '$1');
    if (R.PARSE[type]) {
      try { return R.PARSE[type](String(raw)); } catch { /* fall through */ }
    }
    return raw;
  }

  if (CAT && CAT.nodes) {
    for (const [nodeName, meta] of Object.entries(CAT.nodes)) {
      if (!Object.hasOwn(R.DEFS, nodeName)) {
        R.DEFS[nodeName] = {};
        if (!R.CONTAINER[nodeName]) R.CONTAINER[nodeName] = meta.cf || 'children';
      }
      const dst = R.DEFS[nodeName];
      for (const [fname, fmeta] of Object.entries(meta.fields || {})) {
        if (SKIP_CAT_FIELDS.has(fname)) continue;
        if (nodeName === 'FontStyle' && fname === 'style') {
          if (!Object.hasOwn(dst, 'style')) dst.style = ['SFString', 'io', 'PLAIN'];
          continue;
        }
        if (!Object.hasOwn(dst, fname)) {
          const [ftype, faccess, fraw] = fmeta;
          dst[fname] = [ftype, ACCESS_MAP[faccess] || 'io', defaultForCatField(ftype, fraw)];
        }
      }
      if (!Object.hasOwn(dst, 'metadata')) dst.metadata = ['SFNode', 'io', null];
    }
    // Special PixelTexture convenience flat parser if needed
    R.DEFS.PixelTexture.image = ['MFPixel', 'init', [0, 0, 0]];
    Object.assign(R.FLAT, {
      'Tangent.vector': Float32Array,
      'IndexedFaceSet.texCoordIndex': Int32Array,
      'IndexedFaceSet.colorIndex': Int32Array,
      'ElevationGrid.height': Float32Array,
      'GaussianSplats.sphericalHarmonicsDegree1Coef0': Float32Array,
      'GaussianSplats.sphericalHarmonicsDegree1Coef1': Float32Array,
      'GaussianSplats.sphericalHarmonicsDegree1Coef2': Float32Array,
    });
    if (BR.fidelityCatalog) {
      for (const n of ['ElevationGrid', 'TriangleSet', 'MetadataSet', 'MetadataDouble', 'MetadataInteger', 'PolylineEmitter', 'TextureProperties', 'Tangent', 'GaussianSplats', 'EnvironmentLight', 'FontLibrary', 'InlineGeometry', 'HAnimPose', 'RenderedTexture']) {
        BR.fidelityCatalog[n] = { status: 'bridged', note: 'X3D 4.1 Babylon bridge runtime support' };
      }
    }
  }

  /* ============================================================================
   * 2. DUAL WEBGPU + WEBGL2 SHADER PARITY & ENGINE INITIALIZATION
   * ========================================================================== */
  const GL = B.ShaderStore.ShadersStore;

  GL['unlitVertexShader'] = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    uniform mat4 worldViewProjection;
    varying vec2 vUV;
    void main(void) {
      gl_Position = worldViewProjection * vec4(position, 1.0);
      vUV = uv;
    }`;
  GL['unlitFragmentShader'] = `
    precision highp float;
    uniform sampler2D tex0;
    uniform float opacity;
    varying vec2 vUV;
    void main(void) {
      vec4 c = texture2D(tex0, vUV);
      gl_FragColor = vec4(c.rgb, c.a * opacity);
    }`;

  GL['ribbonVertexShader'] = `
    precision highp float;
    attribute vec3 position;
    attribute vec3 other;
    attribute vec4 color;
    attribute vec2 uv;
    uniform mat4 worldViewProjection;
    uniform vec2 viewport;
    uniform float widthPx;
    uniform vec3 tint;
    varying vec4 vC;
    varying float vEdge;
    varying float vHalf;
    void main(void) {
      vec4 a = worldViewProjection * vec4(position, 1.0);
      vec4 b = worldViewProjection * vec4(other, 1.0);
      vec2 sa = a.xy / a.w * viewport * 0.5;
      vec2 sb = b.xy / max(b.w, 1e-5) * viewport * 0.5;
      vec2 dir = sb - sa;
      float l = length(dir);
      dir = (l > 1e-6) ? (dir / l) : vec2(1.0, 0.0);
      vec2 nrm = vec2(-dir.y, dir.x);
      float halfW = max(widthPx, 1.0) * 0.5;
      float reach = halfW + 1.0;
      vec2 off = nrm * uv.y * reach * 2.0 / viewport;
      gl_Position = vec4(a.xy + off * a.w, a.z, a.w);
      vC = vec4(color.rgb * tint, color.a);
      vEdge = uv.y * reach;
      vHalf = halfW;
    }`;
  GL['ribbonFragmentShader'] = `
    precision highp float;
    uniform float alpha;
    varying vec4 vC;
    varying float vEdge;
    varying float vHalf;
    void main(void) {
      float cover = clamp(vHalf + 0.5 - abs(vEdge), 0.0, 1.0);
      gl_FragColor = vec4(vC.rgb, alpha * cover);
    }`;

  GL['ptquadVertexShader'] = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    attribute vec4 color;
    uniform mat4 worldViewProjection;
    uniform mat4 worldView;
    uniform vec2 viewport;
    uniform float widthPx;
    uniform vec4 pp;
    uniform vec3 att;
    uniform float lw;
    varying vec2 vUV;
    varying float vD;
    varying vec4 vC;
    void main(void) {
      vec4 c = worldViewProjection * vec4(position, 1.0);
      float d = length((worldView * vec4(position, 1.0)).xyz);
      float sz = clamp(pp.x / max(1e-6, att.x + att.y * d + att.z * d * d), pp.y, pp.z) * widthPx / max(lw, 1e-6);
      float w = (pp.w > 0.5) ? sz : widthPx;
      float reach = w * 0.5 + 1.0;
      gl_Position = vec4(c.xy + uv * reach * 2.0 / viewport * c.w, c.z, c.w);
      vUV = uv * reach;
      vD = w * 0.5;
      vC = color;
    }`;
  GL['ptquadFragmentShader'] = `
    precision highp float;
    uniform vec3 tint;
    uniform float alpha;
    varying vec2 vUV;
    varying float vD;
    varying vec4 vC;
    void main(void) {
      float cover = clamp(vD + 0.5 - length(vUV), 0.0, 1.0);
      gl_FragColor = vec4(tint * vC.rgb, alpha * vC.a * cover);
    }`;

  GL['hatchVertexShader'] = `
    precision highp float;
    attribute vec3 position;
    uniform mat4 worldViewProjection;
    void main(void) {
      gl_Position = worldViewProjection * vec4(position, 1.0);
    }`;
  GL['hatchFragmentShader'] = `
    precision highp float;
    uniform sampler2D tex0;
    void main(void) {
      vec2 t = gl_FragCoord.xy / 32.0;
      vec4 c = texture2D(tex0, vec2(t.x, t.y));
      gl_FragColor = vec4(c.rgb, c.a);
    }`;

  GL['vol3dVertexShader'] = `
    precision highp float;
    attribute vec3 position;
    attribute vec3 normal;
    attribute vec2 uv;
    attribute vec2 uv2;
    uniform mat4 worldViewProjection;
    uniform mat4 worldView;
    varying vec3 vN;
    varying vec4 vW;
    varying vec3 vP;
    void main(void) {
      gl_Position = worldViewProjection * vec4(position, 1.0);
      vP = (worldView * vec4(position, 1.0)).xyz;
      vN = (worldView * vec4(normal, 0.0)).xyz;
      vW = vec4(uv, uv2);
    }`;
  GL['vol3dFragmentShader'] = `
    precision highp float;
    uniform sampler2D vol;
    uniform mat4 texMat;
    uniform vec3 diffuse;
    uniform vec3 emissive;
    uniform float alpha;
    uniform float headlight;
    uniform float head;
    uniform vec4 l0; uniform vec4 l1; uniform vec4 l2; uniform vec4 l3;
    uniform vec3 c0; uniform vec3 c1; uniform vec3 c2; uniform vec3 c3;
    uniform float flipT;
    varying vec3 vN;
    varying vec4 vW;
    varying vec3 vP;
    vec3 lightTerm(vec3 n, vec3 p, vec4 l, vec3 c) {
      if (l.w < 0.5) return vec3(0.0);
      vec3 L = (l.w < 1.5) ? normalize(l.xyz) : normalize(l.xyz - p);
      return c * max(dot(n, L), 0.0);
    }
    void main(void) {
      float q = abs(vW.w) > 1e-6 ? vW.w : 1.0;
      float tt = flipT > 0.5 ? (1.0 - vW.y) : vW.y;
      vec3 p = (texMat * vec4(vW.x / q, tt / q, vW.z / q, 1.0)).xyz;
      vec4 t = texture2D(vol, p.xy);
      vec3 n = normalize(vN);
      vec3 nf = dot(n, -vP) >= 0.0 ? n : -n;
      vec3 sum = vec3(abs(n.z) * head) + lightTerm(nf, vP, l0, c0) + lightTerm(nf, vP, l1, c1) + lightTerm(nf, vP, l2, c2) + lightTerm(nf, vP, l3, c3);
      vec3 lit = headlight > 0.5 ? sum : vec3(1.0);
      gl_FragColor = vec4(t.rgb * diffuse * lit + emissive, t.a * alpha);
    }`;

  // Brain & Torso ComposedShader GLSL ports
  GL['port-cortexVertexShader'] = GL['port-auraVertexShader'] = `
    precision highp float;
    attribute vec3 position; attribute vec3 normal; attribute vec4 color;
    uniform mat4 worldView; uniform mat4 projection;
    varying vec3 vN; varying vec3 vP; varying float vAO; varying float vRel;
    void main(void) {
      vec4 p = worldView * vec4(position, 1.0);
      vP = p.xyz; vN = (worldView * vec4(normal, 0.0)).xyz;
      vAO = clamp((color.g - 0.17) / 0.83, 0.0, 1.0);
      vRel = p.z - (worldView * vec4(0.0, 0.0, 0.0, 1.0)).z;
      gl_Position = projection * p;
    }`;
  GL['port-cortexFragmentShader'] = `
    precision highp float;
    uniform vec3 rimColor; uniform vec3 rimColor2; uniform vec3 bodyColor;
    uniform float rimPower; uniform float baseAlpha; uniform float rimAlpha; uniform float aoGamma; uniform float specular; uniform float backDim; uniform float sulcAlpha;
    uniform vec3 sulcColor; uniform float sulcLo; uniform float sulcHi;
    uniform vec3 edgeColor; uniform float edgeAlpha; uniform float edgeLo; uniform float edgeW; uniform float farDim; uniform float farR;
    uniform float passMode;
    varying vec3 vN; varying vec3 vP; varying float vAO; varying float vRel;
    void main(void) {
      vec3 N = normalize(vN); vec3 V = normalize(-vP);
      float d = dot(N, V); float fr = step(0.0, d); float ndv = abs(d);
      vec3 Nf = d < 0.0 ? -N : N;
      float ao = pow(clamp(vAO, 0.0, 1.0), aoGamma);
      float cr = smoothstep(sulcLo, sulcHi, ao);
      float f = pow(1.0 - ndv, rimPower);
      float hue = smoothstep(-0.15, 0.95, N.x * 0.85 - N.y * 0.55 + 0.25 * sin(vP.y * 0.045 + vP.x * 0.03));
      vec3 rimc = mix(rimColor, rimColor2, hue);
      float film = 0.5 + 0.5 * cos(6.2831853 * (ndv * 1.7 + 0.35 * ao));
      rimc = mix(rimc, rimc.zxy * vec3(0.9, 1.0, 1.0) + vec3(0.1), 0.28 * film * f);
      vec3 L1 = normalize(vec3(-0.5, 0.7, 0.55)); vec3 H1 = normalize(L1 + V);
      vec3 L2 = normalize(vec3(0.85, -0.15, 0.45)); vec3 H2 = normalize(L2 + V);
      float s1 = pow(max(dot(Nf, H1), 0.0), 90.0) * (0.2 + 0.8 * cr);
      float s2 = pow(max(dot(Nf, H2), 0.0), 30.0) * 0.30 * cr;
      float dif = 0.6 + 0.4 * dot(Nf, L1);
      vec3 body = mix(sulcColor, bodyColor * dif, cr);
      float aBody = mix(sulcAlpha, baseAlpha, cr);
      float aRim = rimAlpha * f * (0.35 + 0.65 * cr);
      float k = mix(backDim, 1.0, fr);
      vec3 spec = (vec3(1.0, 0.97, 0.92) * s1 + vec3(0.45, 0.75, 1.0) * s2) * specular * fr;
      float aSp = clamp((s1 + s2) * specular, 0.0, 1.0) * fr;
      float aTot = clamp((aBody + aRim) * k, 0.0, 1.0);
      vec3 col = (body * aBody + rimc * aRim) / max(aBody + aRim, 0.001);
      float ridge = smoothstep(edgeLo, edgeLo + edgeW, ao) * (1.0 - smoothstep(edgeLo + edgeW, edgeLo + 2.2 * edgeW, ao));
      float aEdge = clamp(edgeAlpha * ridge * (0.5 + 0.5 * pow(max(dot(Nf, H1), 0.0), 2.0)), 0.0, 1.0) * mix(0.35, 1.0, fr);
      col = mix(col, edgeColor, aEdge / max(aTot + aEdge, 0.001));
      aTot = aTot + aEdge * (1.0 - aTot);
      float depthK = mix(farDim, 1.0, smoothstep(-farR, 0.35 * farR, vRel));
      aTot *= depthK; aSp *= depthK;
      float a = clamp(aTot + aSp * (1.0 - aTot), 0.0, 1.0);
      col = mix(col, spec / max(aSp, 0.001), clamp(aSp / max(a, 0.001), 0.0, 1.0));
      gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(1.0)), a);
    }`;
  GL['port-auraFragmentShader'] = `
    precision highp float;
    uniform vec3 auraColor; uniform vec3 auraColor2; uniform float auraPower; uniform float auraAlpha;
    varying vec3 vN; varying vec3 vP; varying float vAO; varying float vRel;
    void main(void) {
      vec3 N = normalize(vN); vec3 V = normalize(-vP);
      float d = dot(N, V);
      float f = pow(1.0 - clamp(d, 0.0, 1.0), auraPower) * step(0.0, d);
      float hue = smoothstep(-0.55, 0.65, N.x * 0.85 - N.y * 0.55);
      gl_FragColor = vec4(mix(auraColor, auraColor2, hue),
        clamp(f * auraAlpha * (0.4 + 0.6 * smoothstep(0.0, 0.8, vAO)) * mix(0.35, 1.0, smoothstep(-70.0, 25.0, vRel)), 0.0, 1.0));
    }`;
  GL['port-torsoGlassVertexShader'] = GL['port-torsoHaloVertexShader'] = `
    precision highp float;
    attribute vec3 position; attribute vec3 normal; attribute vec4 color;
    uniform mat4 worldView; uniform mat4 projection; uniform float useColor;
    varying vec3 vN; varying vec3 vP; varying vec3 vO; varying vec2 vC;
    void main(void) {
      vec4 p = worldView * vec4(position, 1.0);
      vP = p.xyz; vO = position;
      vN = normalize((worldView * vec4(normal, 0.0)).xyz);
      vC = useColor > 0.5 ? color.rg : vec2(1.0);
      gl_Position = projection * p;
    }`;
  GL['port-torsoGlassFragmentShader'] = `
    precision highp float;
    uniform vec3 rimColor; uniform vec3 bodyColor; uniform float rimPower; uniform float baseAlpha; uniform float rimAlpha;
    uniform float smoke; uniform float time;
    varying vec3 vN; varying vec3 vP; varying vec3 vO; varying vec2 vC;
    float hash3(vec3 p0) {
      vec3 p = fract(p0 * 0.3183099 + vec3(0.1)) * 17.0;
      return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
    }
    float vnoise(vec3 x) {
      vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hash3(i), hash3(i + vec3(1.0,0.0,0.0)), f.x), mix(hash3(i + vec3(0.0,1.0,0.0)), hash3(i + vec3(1.0,1.0,0.0)), f.x), f.y),
                 mix(mix(hash3(i + vec3(0.0,0.0,1.0)), hash3(i + vec3(1.0,0.0,1.0)), f.x), mix(hash3(i + vec3(0.0,1.0,1.0)), hash3(i + vec3(1.0,1.0,1.0)), f.x), f.y), f.z);
    }
    void main(void) {
      vec3 N = normalize(vN); vec3 V = normalize(-vP);
      float ndv = abs(dot(N, V)); float f = pow(1.0 - ndv, rimPower);
      float ao = vC.x; float fade = vC.y;
      vec3 col = mix(bodyColor * ao, rimColor, f);
      float a = mix(baseAlpha, rimAlpha, f) * mix(1.4, 0.8, ao);
      if (smoke > 0.0) {
        vec3 q = vO * 0.016 + vec3(0.0, time * 0.035, time * 0.02);
        float n = 0.55 * vnoise(q) + 0.30 * vnoise(q * 2.3 + vec3(7.1)) + 0.15 * vnoise(q * 5.1 + vec3(3.3));
        float s = smoothstep(0.30, 0.70, n);
        a *= mix(1.0, 0.2 + 1.25 * s, smoke);
        col = mix(col, col * (0.6 + 0.8 * s), smoke);
      }
      gl_FragColor = vec4(col, clamp(a * fade, 0.0, 1.0));
    }`;
  GL['port-torsoHaloFragmentShader'] = `
    precision highp float;
    uniform vec3 rimColor; uniform float rimPower; uniform float intensity;
    varying vec3 vN; varying vec3 vP; varying vec3 vO; varying vec2 vC;
    void main(void) {
      vec3 N = normalize(vN); vec3 V = normalize(-vP);
      float f = pow(1.0 - abs(dot(N, V)), rimPower);
      gl_FragColor = vec4(rimColor, clamp(f * intensity * vC.y, 0.0, 1.0));
    }`;

  // Intercept ShaderMaterial so bridge WGSL calls seamlessly use GLSL when on WebGL2 Engine
  const OrigShaderMaterial = B.ShaderMaterial;
  class CompatShaderMaterial extends OrigShaderMaterial {
    constructor(name, scene, shaderPath, options, fastMode) {
      const eng = scene && scene.getEngine && scene.getEngine();
      const isWG = eng && (eng.isWebGPU || (B.WebGPUEngine && eng instanceof B.WebGPUEngine));
      const opts = options ? Object.assign({}, options) : {};
      if (!isWG && opts.shaderLanguage === B.ShaderLanguage.WGSL) {
        opts.shaderLanguage = B.ShaderLanguage.GLSL;
      }
      super(name, scene, shaderPath, opts, fastMode);
    }
  }
  B.ShaderMaterial = CompatShaderMaterial;

  const Body = G.Body;
  if (!Body) return;
  const B_ = Body.prototype;

  // Dual WebGPU / WebGL2 Body.init()
  B_.init = async function () {
    const mode = (this.opts && this.opts.engineMode) || 'auto';
    let e = null;
    let isWebGPU = false;
    let gpuAdapter = null;

    if (mode !== 'webgl2' && navigator.gpu && B.WebGPUEngine) {
      // A browser can hand out an adapter whose device never arrives (a GPU process that is restarting, a blocklisted
      // driver): in Auto mode give WebGPU a deadline, then fall back instead of waiting on a black canvas forever.
      const deadline = (p, ms, what) => mode === 'webgpu' ? p : Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' took longer than ' + ms / 1000 + ' s')), ms))]);
      let we = null;
      try {
        gpuAdapter = await deadline(navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }), 10000, 'requestAdapter');
        if (gpuAdapter) {
          we = new B.WebGPUEngine(this.canvas, {
            antialias: true,
            adaptToDeviceRatio: true,
            powerPreference: 'high-performance',
            stencil: true,
          });
          await deadline(we.initAsync(), 20000, 'WebGPU device start');
          e = we;
          isWebGPU = true;
        }
      } catch (err) {
        if (mode === 'webgpu') throw err;
        console.warn('[x3d.babylonjs] WebGPU did not start, using WebGL2:', err);
        this._webgpuFailure = String((err && err.message) || err);
        try { we && we.dispose(); } catch { /* half started */ }
        e = null;
        gpuAdapter = null;
        // a canvas that has handed out a 'webgpu' context can never give a 'webgl2' one: draw on a fresh canvas
        if (we && this.canvas && this.canvas.parentNode) {
          const fresh = this.canvas.cloneNode(false);
          this.canvas.replaceWith(fresh);
          this.canvas = fresh;
        }
      }
    }
    if (mode === 'webgpu' && !e) {
      throw new Error('WebGPU was explicitly requested, but no WebGPU adapter is available in this browser.');
    }
    if (!e) {
      e = new B.Engine(this.canvas, true, {
        preserveDrawingBuffer: true,
        stencil: true,
        antialias: true,
        powerPreference: 'high-performance',
      }, true);
    }
    this.engine = e;
    this.isWebGPU = isWebGPU;
    this.backendKind = isWebGPU ? 'WebGPU' : 'WebGL2';

    if (isWebGPU && gpuAdapter && gpuAdapter.info) {
      this.adapterInfo = {
        vendor: gpuAdapter.info.vendor || '',
        architecture: gpuAdapter.info.architecture || '',
        description: gpuAdapter.info.description || 'WebGPU Adapter',
        backend: 'WebGPU',
      };
    } else {
      let glRenderer = 'WebGL2 Renderer', glVendor = '';
      try {
        const gl = e._gl;
        if (gl) {
          const dbg = gl.getExtension('WEBGL_debug_renderer_info');
          if (dbg) {
            glRenderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || glRenderer;
            glVendor = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '';
          } else {
            glRenderer = gl.getParameter(gl.RENDERER) || glRenderer;
            glVendor = gl.getParameter(gl.VENDOR) || '';
          }
        }
      } catch { /* ignore */ }
      this.adapterInfo = { vendor: glVendor, architecture: 'WebGL2', description: glRenderer, backend: 'WebGL2' };
    }

    const s = this.scene = new B.Scene(e);
    s.useRightHandedSystem = true;
    s.clearColor = new B.Color4(0.015, 0.02, 0.032, 1);
    s.skipPointerMovePicking = true;
    s.autoClear = true;

    const ic = s.imageProcessingConfiguration;
    this.setTone(this.opts.tone === undefined ? 'neutral' : this.opts.tone);
    ic.exposure = this.opts.exposure || 1;
    ic.contrast = this.opts.contrast || 1;

    const c = this.cam = new B.FreeCamera('cam', new B.Vector3(0, 0, 10), s);
    c.minZ = 0.1;
    c.maxZ = 4000;
    c.inputs.clear();

    this.lights = [];
    this.recs = new Map();
    this.setupInput();
    this._ro = new ResizeObserver(() => {
      if (this.engine && !this.engine.isDisposed) {
        this.engine.resize();
        this.applyCamera();
      }
    });
    this._ro.observe(this.canvas);
    e.runRenderLoop(() => this.frame());
    if (BR.pointerInit) BR.pointerInit(this);
    if (BR.keyInit) BR.keyInit(this);
    return this;
  };

  /* ============================================================================
   * 3. MULTI-OCCURRENCE DEF/USE BOOKKEEPING & ENHANCED GEOMETRY / MATERIALS
   * ========================================================================== */
  const _clearWorld = B_.clearWorld;
  B_.clearWorld = function () {
    if (this._gizmoMgr) { try { this._gizmoMgr.dispose(); } catch {} this._gizmoMgr = null; }
    if (this._gridMesh) { try { this._gridMesh.dispose(); } catch {} this._gridMesh = null; }
    if (this._studioEnv) { try { this._studioEnv.dispose(); } catch {} this._studioEnv = null; }
    if (this._pipe) { try { this._pipe.dispose(); } catch {} this._pipe = null; }
    if (this._shadowGens) { for (const sg of this._shadowGens) { try { sg.dispose(); } catch {} } this._shadowGens = []; }
    if (this._bboxMeshes) this._bboxMeshes = [];
    if (this._splatRecords) this._splatRecords = [];
    this.recs = new Map();
    this.viewpoints = [];
    return _clearWorld.call(this);
  };

  // Track ALL rendered occurrences per logical node id (fixes DEF/USE single-record limit)
  const _buildOrig = B_.build;
  B_.build = function (n, parent, chain) {
    const rec = _buildOrig.call(this, n, parent, chain);
    if (n && rec) {
      let arr = this.recs && this.recs.get(n.id);
      if (!arr) { arr = []; if (this.recs) this.recs.set(n.id, arr); }
      if (!arr.includes(rec)) arr.push(rec);
    }
    return rec;
  };

  const _changedOrig = B_.changed;
  B_.changed = function (node, field) {
    if (node.type === 'Transform' && this.recs && this.recs.has(node.id)) {
      for (const r of this.recs.get(node.id)) {
        if (r && r.tn && !r.tn.isDisposed()) this.applyTransform(node, r.tn);
      }
      return;
    }
    if (node.type === 'Switch' && field === 'whichChoice' && this.recs && this.recs.has(node.id)) {
      for (const r of this.recs.get(node.id)) {
        if (r && r.kids) r.kids.forEach((k, i) => { const on = i === node.f.whichChoice; if (k && k.tn) k.tn.setEnabled(on); });
      }
      return;
    }
    return _changedOrig.call(this, node, field);
  };

  // ElevationGrid & TriangleSet geometry + Tangent & creaseAngle & concave ear-clipping
  function earcutSimple(pts2d0) {
    // Clean 2D polygon triangulation (ear clipping) for concave X3D IndexedFaceSet polygons
    const n = pts2d0.length;
    if (n < 3) return [];
    if (n === 3) return [0, 1, 2];
    // x3d.babylonjs: the face is moved to its bounding box and scaled to unit size first, so the tolerances below are
    // relative (they were absolute: a face of 10 um CAD geometry in metres has cross products near 1e-10 and was cut wrong)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts2d0) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    const ext = Math.max(x1 - x0, y1 - y0);
    if (!(ext > 0) || !Number.isFinite(ext)) return [];
    const pts2d = pts2d0.map((p) => [(p[0] - x0) / ext, (p[1] - y0) / ext]);
    // with mapbox earcut on the page (x3d.babylonjs sets it), use it: O(n log n) with z-order hashing instead of O(n^3),
    // and it copes with self-touching outlines; each triangle is turned to the face's own winding, as below
    if (G.earcut && n > 3) {
      try {
        const flat = new Float64Array(n * 2);
        for (let i = 0; i < n; i++) { flat[2 * i] = pts2d[i][0]; flat[2 * i + 1] = pts2d[i][1]; }
        const t = G.earcut(flat);
        if (t && t.length) {
          let A = 0;
          for (let i = 0; i < n; i++) { const p = pts2d[i], q = pts2d[(i + 1) % n]; A += p[0] * q[1] - q[0] * p[1]; }
          const out = Array.from(t);
          for (let i = 0; i + 2 < out.length; i += 3) {
            const a = pts2d[out[i]], b = pts2d[out[i + 1]], c = pts2d[out[i + 2]];
            const ta = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            if ((ta < 0) !== (A < 0)) { const k = out[i + 1]; out[i + 1] = out[i + 2]; out[i + 2] = k; }
          }
          return out;
        }
      } catch (e) { /* fall through to the ear clipper below */ }
    }
    const idx = [];
    for (let i = 0; i < n; i++) idx.push(i);
    let area = 0;
    for (let i = 0; i < n; i++) {
      const p = pts2d[i], q = pts2d[(i + 1) % n];
      area += p[0] * q[1] - q[0] * p[1];
    }
    if (area < 0) idx.reverse();
    const tris = [];
    let guard = 0;
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const inTri = (p, a, b, c) => {
      const c1 = cross(a, b, p), c2 = cross(b, c, p), c3 = cross(c, a, p);
      return c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9;
    };
    while (idx.length > 3 && guard++ < n * n + 10) {
      let cut = false;
      for (let i = 0; i < idx.length; i++) {
        const i0 = idx[(i - 1 + idx.length) % idx.length];
        const i1 = idx[i];
        const i2 = idx[(i + 1) % idx.length];
        const a = pts2d[i0], b = pts2d[i1], c = pts2d[i2];
        if (cross(a, b, c) <= 1e-10) continue;
        let hasInside = false;
        for (let j = 0; j < idx.length; j++) {
          const ij = idx[j];
          if (ij === i0 || ij === i1 || ij === i2) continue;
          if (inTri(pts2d[ij], a, b, c)) { hasInside = true; break; }
        }
        if (!hasInside) {
          tris.push(i0, i1, i2);
          idx.splice(i, 1);
          cut = true;
          break;
        }
      }
      if (!cut) break;
    }
    if (idx.length === 3) tris.push(idx[0], idx[1], idx[2]);
    else if (idx.length > 3) {
      for (let i = 1; i + 1 < idx.length; i++) tris.push(idx[0], idx[i], idx[i + 1]);
    }
    if (area < 0) {
      for (let i = 0; i + 2 < tris.length; i += 3) {
        const t = tris[i + 1]; tris[i + 1] = tris[i + 2]; tris[i + 2] = t;
      }
    }
    return tris;
  }

  // Upgrade geometryData for IndexedFaceSet (creaseAngle, earcut concave, supplied normals, colorPerVertex, Tangent) + TriangleSet + ElevationGrid
  const _geoDataBase = B_.geometryData;
  B_.geometryData = function (g) {
    if (!g) return { ver: '0', pos: null, nrm: null, col: null, uv: null, idx: null };
    const src = g.__src || g;
    const f = src.f || {};
    if (src.type === 'TriangleSet') {
      const ver = [src, f.coord, f.normal, f.color, f.texCoord, f.tangent].map((x) => (x ? x.version || 0 : -1)).join('.');
      const hit = this.geoCache.get(src.id); if (hit && hit.ver === ver) return hit;
      const P = f.coord && f.coord.f.point ? Float32Array.from(f.coord.f.point) : new Float32Array(0);
      const nv = (P.length / 3) | 0;
      const idx = new Uint32Array(nv);
      for (let i = 0; i < nv; i++) idx[i] = i;
      if (f.ccw === false) for (let i = 0; i + 2 < nv; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
      const out = {
        ver, pos: P, idx,
        nrm: f.normal && f.normal.f.vector && f.normal.f.vector.length === P.length ? Float32Array.from(f.normal.f.vector) : null,
        col: f.color ? f.color.f.color : null,
        uv: f.texCoord ? f.texCoord.f.point : null,
        tan: f.tangent && f.tangent.f.vector ? Float32Array.from(f.tangent.f.vector) : null,
      };
      this.geoCache.set(src.id, out);
      return out;
    }

    if (src.type === 'ElevationGrid') {
      const ver = [src, f.color, f.normal, f.texCoord, f.tangent].map((x) => (x ? x.version || 0 : -1)).join('.');
      const hit = this.geoCache.get(src.id); if (hit && hit.ver === ver) return hit;
      const xd = Math.max(0, f.xDimension | 0), zd = Math.max(0, f.zDimension | 0);
      const xs = f.xSpacing || 1, zs = f.zSpacing || 1, H = f.height || [];
      const P = new Float32Array(xd * zd * 3), UV = new Float32Array(xd * zd * 2);
      for (let j = 0; j < zd; j++) {
        for (let i = 0; i < xd; i++) {
          const k = j * xd + i;
          P[k * 3] = i * xs; P[k * 3 + 1] = H[k] || 0; P[k * 3 + 2] = j * zs;
          UV[k * 2] = i / Math.max(1, xd - 1); UV[k * 2 + 1] = j / Math.max(1, zd - 1);
        }
      }
      const idx = xd > 1 && zd > 1 ? new Uint32Array((xd - 1) * (zd - 1) * 6) : new Uint32Array(0);
      let o = 0;
      for (let j = 0; j < zd - 1; j++) {
        for (let i = 0; i < xd - 1; i++) {
          const a = j * xd + i, b = a + 1, c = a + xd, d = c + 1;
          if (f.ccw === false) {
            idx[o++] = a; idx[o++] = b; idx[o++] = c;
            idx[o++] = b; idx[o++] = d; idx[o++] = c;
          } else {
            idx[o++] = a; idx[o++] = c; idx[o++] = b;
            idx[o++] = b; idx[o++] = c; idx[o++] = d;
          }
        }
      }
      const out = {
        ver, pos: P, idx,
        nrm: f.normal && f.normal.f.vector && f.normal.f.vector.length === P.length ? Float32Array.from(f.normal.f.vector) : null,
        col: f.color && f.color.f.color ? Float32Array.from(f.color.f.color) : null,
        uv: f.texCoord && f.texCoord.f.point ? Float32Array.from(f.texCoord.f.point) : UV,
        tan: f.tangent && f.tangent.f.vector ? Float32Array.from(f.tangent.f.vector) : null,
      };
      this.geoCache.set(src.id, out);
      return out;
    }

    if (g.type === 'IndexedFaceSet' && f.coord && f.coord.f.point && f.coord.f.point.length) {
      const ver = [g, f.coord, f.normal, f.color, f.texCoord, f.tangent].map((x) => (x ? x.version || 0 : -1)).join('.');
      const hit = this.geoCache.get(g.id); if (hit && hit.ver === ver) return hit;
      const P = f.coord.f.point, ci = f.coordIndex || [];
      const TC = f.texCoord && f.texCoord.f.point;
      const TI = f.texCoordIndex && f.texCoordIndex.length ? f.texCoordIndex : ci;
      const Nvec = f.normal && f.normal.f.vector && f.normal.f.vector.length ? f.normal.f.vector : null;
      const NI = f.normalIndex && f.normalIndex.length ? f.normalIndex : ci;
      const colNode = f.color;
      const isRGBA = colNode && colNode.type === 'ColorRGBA';
      const C = colNode && colNode.f.color && colNode.f.color.length ? colNode.f.color : null;
      const CI = f.colorIndex && f.colorIndex.length ? f.colorIndex : ci;
      const faces = [];
      let cur = [];
      for (let i = 0; i < ci.length; i++) {
        if (ci[i] < 0) { if (cur.length >= 3) faces.push(cur); cur = []; }
        else cur.push([ci[i], TI[i] ?? ci[i], CI[i] ?? ci[i], NI[i] ?? ci[i]]);
      }
      if (cur.length >= 3) faces.push(cur);

      const ccw = f.ccw !== false;
      const fn = [];
      for (const face of faces) {
        let nx = 0, ny = 0, nz = 0;
        for (let k = 0; k < face.length; k++) {
          const a = face[k][0] * 3, b = face[(k + 1) % face.length][0] * 3;
          nx += (P[a + 1] - P[b + 1]) * (P[a + 2] + P[b + 2]);
          ny += (P[a + 2] - P[b + 2]) * (P[a] + P[b]);
          nz += (P[a] - P[b]) * (P[a + 1] + P[b + 1]);
        }
        const l = Math.hypot(nx, ny, nz) || 1, s = ccw ? 1 : -1;
        fn.push([(nx / l) * s, (ny / l) * s, (nz / l) * s]);
      }

      const byV = new Map();
      if (!Nvec && (f.creaseAngle || 0) > 0) {
        faces.forEach((face, fi) => { for (const c of face) { let l = byV.get(c[0]); if (!l) byV.set(c[0], l = []); l.push(fi); } });
      }
      const cosCrease = Math.cos(f.creaseAngle || 0);
      const pos = [], nrm = [], uv = [], col = [], colA = [], idx = [];
      faces.forEach((face, fi) => {
        const base = pos.length / 3, n0 = fn[fi];
        for (let k = 0; k < face.length; k++) {
          const c = face[k];
          pos.push(P[c[0] * 3], P[c[0] * 3 + 1], P[c[0] * 3 + 2]);
          if (Nvec) {
            const ni = f.normalPerVertex !== false ? c[3] : (f.normalIndex && f.normalIndex.length ? f.normalIndex[fi] : fi);
            nrm.push(Nvec[ni * 3] || 0, Nvec[ni * 3 + 1] || 0, Nvec[ni * 3 + 2] || 1);
          } else if ((f.creaseAngle || 0) > 0) {
            let sx = 0, sy = 0, sz = 0;
            for (const fj of byV.get(c[0]) || []) {
              const n1 = fn[fj];
              if (fj === fi || n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] >= cosCrease - 1e-9) { sx += n1[0]; sy += n1[1]; sz += n1[2]; }
            }
            const l = Math.hypot(sx, sy, sz) || 1;
            nrm.push(sx / l, sy / l, sz / l);
          } else {
            nrm.push(n0[0], n0[1], n0[2]);
          }
          if (TC) { const ti = c[1]; uv.push(TC[ti * 2] || 0, TC[ti * 2 + 1] || 0); }
          if (C) {
            const cci = f.colorPerVertex !== false ? c[2] : (f.colorIndex && f.colorIndex.length ? f.colorIndex[fi] : fi);   // one index per face (19775-1 13.3.6)
            if (isRGBA) {
              const e = Array.isArray(C[cci]) ? C[cci] : [C[cci * 4], C[cci * 4 + 1], C[cci * 4 + 2], C[cci * 4 + 3]];
              col.push(e[0] ?? 1, e[1] ?? 1, e[2] ?? 1); colA.push(e[3] ?? 1);
            } else {
              col.push(C[cci * 3] ?? 1, C[cci * 3 + 1] ?? 1, C[cci * 3 + 2] ?? 1);
            }
          }
        }
        if (face.length > 3 && f.convex === false) {
          // Project onto dominant normal plane for concave ear-clipping
          const ax = Math.abs(n0[0]), ay = Math.abs(n0[1]), az = Math.abs(n0[2]);
          const pts2 = face.map((c) => {
            const x = P[c[0] * 3], y = P[c[0] * 3 + 1], z = P[c[0] * 3 + 2];
            if (ax >= ay && ax >= az) return [n0[0] >= 0 ? y : -y, z];
            if (ay >= ax && ay >= az) return [n0[1] >= 0 ? z : -z, x];
            return [n0[2] >= 0 ? x : -x, y];
          });
          const tris = earcutSimple(pts2);
          for (let i = 0; i + 2 < tris.length; i += 3) {
            if (ccw) idx.push(base + tris[i], base + tris[i + 1], base + tris[i + 2]);
            else idx.push(base + tris[i], base + tris[i + 2], base + tris[i + 1]);
          }
        } else {
          for (let i = 1; i + 1 < face.length; i++) {
            if (ccw) idx.push(base, base + i, base + i + 1);
            else idx.push(base, base + i + 1, base + i);
          }
        }
      });
      const out = {
        ver, pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), idx: Uint32Array.from(idx),
        uv: TC ? Float32Array.from(uv) : null,
        col: C ? Float32Array.from(col) : null,
        alpha: isRGBA && C ? Float32Array.from(colA) : null,
        tan: f.tangent && f.tangent.f.vector ? Float32Array.from(f.tangent.f.vector) : null,
      };
      this.geoCache.set(g.id, out);
      return out;
    }

    const d = _geoDataBase.call(this, g);
    if (d && f.tangent && f.tangent.f.vector && !d.tan) d.tan = Float32Array.from(f.tangent.f.vector);
    return d;
  };

  // Upload Tangent attribute (X3D 4.1 Tangent node) onto Babylon Geometry when present
  const _babGeoBase = B_.babylonGeometry;
  B_.babylonGeometry = function (g, wantColor) {
    const geo = _babGeoBase.call(this, g, wantColor);
    const d = this.geometryData(g);
    if (geo && d && d.tan && d.pos && d.tan.length === (d.pos.length / 3) * 4 && !geo._hasX3DTan) {
      geo.setVerticesData(B.VertexBuffer.TangentKind, d.tan, false, 4);
      geo._hasX3DTan = true;
    }
    return geo;
  };

  // Fix PointSet + UnlitMaterial interaction in body-br.js (UnlitMaterial wrapper intercepted PointSet)
  const _matsPt = B_.materialsFor;
  B_.materialsFor = function (shape, g, app) {
    if (g && g.type === 'PointSet') {
      const pp = app && app.f.pointProperties;
      const mat = app && app.f.material;
      return [{ kind: 'points', mat, pp: pp || null, deps: [g, mat, pp].filter(Boolean) }];
    }
    return _matsPt.call(this, shape, g, app);
  };

  // Also ensure HAnimHumanoid walks children when an imported file omits containerField="skeleton"
  const _hanimSpec = BR.specs.get('HAnimHumanoid');
  if (_hanimSpec && _hanimSpec.build) {
    const _hBuild = _hanimSpec.build;
    _hanimSpec.build = function (body, n, parent, chain) {
      if (n.f.children && n.f.children.length && (!n.f.skeleton || !n.f.skeleton.length)) {
        n.f.skeleton = n.f.children.slice();
      }
      return _hBuild.call(this, body, n, parent, chain);
    };
  }

  // Support TriangleSet & ElevationGrid in makeMesh + PhysicalMaterial PBR maps (normal, metallicRoughness, occlusion, emissive, TextureTransform, alphaMode)
  const _makeMeshBase = B_.makeMesh;
  B_.makeMesh = function (shape, g, spec, pass) {
    if (g.type === 'TriangleSet' || g.type === 'ElevationGrid') {
      const gp = Object.create(g, { type: { value: 'IndexedTriangleSet' }, __src: { value: g } });
      return _makeMeshBase.call(this, shape, gp, spec, pass);
    }
    const mesh = _makeMeshBase.call(this, shape, g, spec, pass);
    if (mesh && g.f && g.f.color && g.type === 'IndexedFaceSet' && mesh.material instanceof B.StandardMaterial && spec.kind === 'unlitm') {
      mesh.useVertexColors = true;
    }
    return mesh;
  };

  const _texBase = B_.tex;
  B_.tex = function (texNode) {
    if (!texNode) return null;
    const t = _texBase.call(this, texNode);
    const tp = texNode.f && texNode.f.textureProperties && texNode.f.textureProperties.f;
    if (t && tp) {
      if (tp.boundaryModeS) t.wrapU = /CLAMP/i.test(tp.boundaryModeS) ? B.Texture.CLAMP_ADDRESSMODE : B.Texture.WRAP_ADDRESSMODE;
      if (tp.boundaryModeT) t.wrapV = /CLAMP/i.test(tp.boundaryModeT) ? B.Texture.CLAMP_ADDRESSMODE : B.Texture.WRAP_ADDRESSMODE;
      if (tp.anisotropicDegree > 1) t.anisotropicFilteringLevel = Math.min(16, tp.anisotropicDegree);
    }
    return t;
  };

  const _makeMatBase = B_.makeMaterial;
  B_.makeMaterial = function (shape, g, spec, mesh) {
    const m = _makeMatBase.call(this, shape, g, spec, mesh);
    const app = shape.f.appearance;
    const tt = app && app.f.textureTransform;
    if (spec.kind === 'pbr' && m instanceof B.PBRMaterial) {
      const f = spec.mat.f;
      m.maxSimultaneousLights = 8;
      if (f.normalTexture) {
        const nt = this.tex(f.normalTexture);
        if (nt) { nt.hasAlpha = false; m.bumpTexture = nt; nt.level = f.normalScale ?? 1; }
      }
      if (f.metallicRoughnessTexture) {
        const mr = this.tex(f.metallicRoughnessTexture);
        if (mr) {
          mr.gammaSpace = false;
          m.metallicTexture = mr;
          m.useRoughnessFromMetallicTextureGreen = true;
          m.useMetallnessFromMetallicTextureBlue = true;
          m.useRoughnessFromMetallicTextureAlpha = false;
        }
      }
      if (f.occlusionTexture) {
        const oc = this.tex(f.occlusionTexture);
        if (oc) { m.ambientTexture = oc; m.ambientTextureStrength = f.occlusionStrength ?? 1; }
      }
      if (f.emissiveTexture) {
        const em = this.tex(f.emissiveTexture);
        if (em) {
          m.emissiveTexture = em;
          if (!f.emissiveColor[0] && !f.emissiveColor[1] && !f.emissiveColor[2]) m.emissiveColor = new B.Color3(1, 1, 1);
        }
      }
      if (tt && tt.type === 'TextureTransform' && BR.ttMatrix) {
        const a = BR.ttMatrix(tt);
        const M = B.Matrix.FromArray([a[0], a[1], 0, 0, a[2], a[3], 0, 0, 0, 0, 1, 0, a[4], a[5], 0, 1]);
        for (const t of [m.albedoTexture, m.bumpTexture, m.metallicTexture, m.emissiveTexture, m.ambientTexture]) {
          if (t) t.getTextureMatrix = () => M;
        }
      }
      if (app && (app.f.alphaMode === 'MASK' || app.f.alphaMode === 'BLEND')) {
        m.useAlphaFromAlbedoTexture = true;
        if (app.f.alphaMode === 'MASK') {
          m.transparencyMode = B.Material.MATERIAL_ALPHATEST;
          m.alphaCutOff = app.f.alphaCutoff ?? 0.5;
          m.disableDepthWrite = false;
        } else {
          m.transparencyMode = B.Material.MATERIAL_ALPHABLEND;
          m.disableDepthWrite = true;
        }
      }
    }
    return m;
  };

  /* ============================================================================
   * 4. X3D 4.1 CONCRETE NODES RUNTIME SPECS
   * ========================================================================== */
  // 4a. GaussianSplats (X3D 4.1 GaussianSplats level 1) via BABYLON.GaussianSplattingMesh
  const SH_C0 = 0.28209479177387814;
  function packSplatBuffer(f) {
    const P = f.positions || [], S = f.scales || [], Q = f.orientations || [], O = f.opacities || [], C = f.sphericalHarmonicsDegree0Coef0 || [];
    const n = (P.length / 3) | 0;
    const buf = new ArrayBuffer(n * 32);
    const f32 = new Float32Array(buf);
    const u8 = new Uint8Array(buf);
    const flatArr = (a) => (a && a.length && typeof a[0] === 'object' ? Array.from(a).flat() : a);
    const pf = flatArr(P), sf = flatArr(S), qf = flatArr(Q), of = flatArr(O), cf = flatArr(C);
    for (let i = 0; i < n; i++) {
      f32[8 * i + 0] = pf[3 * i + 0] || 0;
      f32[8 * i + 1] = pf[3 * i + 1] || 0;
      f32[8 * i + 2] = pf[3 * i + 2] || 0;
      f32[8 * i + 3] = sf.length >= (i + 1) * 3 ? Math.max(1e-4, Math.abs(sf[3 * i + 0])) : 0.03;
      f32[8 * i + 4] = sf.length >= (i + 1) * 3 ? Math.max(1e-4, Math.abs(sf[3 * i + 1])) : 0.03;
      f32[8 * i + 5] = sf.length >= (i + 1) * 3 ? Math.max(1e-4, Math.abs(sf[3 * i + 2])) : 0.03;
      const r = cf.length >= (i + 1) * 3 ? Math.min(1, Math.max(0, 0.5 + SH_C0 * cf[3 * i + 0])) : 0.65;
      const g = cf.length >= (i + 1) * 3 ? Math.min(1, Math.max(0, 0.5 + SH_C0 * cf[3 * i + 1])) : 0.72;
      const b = cf.length >= (i + 1) * 3 ? Math.min(1, Math.max(0, 0.5 + SH_C0 * cf[3 * i + 2])) : 0.85;
      const a = of.length > i ? Math.min(1, Math.max(0, of[i])) : 1;
      u8[32 * i + 24] = Math.round(r * 255);
      u8[32 * i + 25] = Math.round(g * 255);
      u8[32 * i + 26] = Math.round(b * 255);
      u8[32 * i + 27] = Math.round(a * 255);
      let qx = 0, qy = 0, qz = 0, qw = 1;
      if (qf.length >= (i + 1) * 4) {
        const l = Math.hypot(qf[4 * i], qf[4 * i + 1], qf[4 * i + 2], qf[4 * i + 3]) || 1;
        qx = qf[4 * i] / l; qy = qf[4 * i + 1] / l; qz = qf[4 * i + 2] / l; qw = qf[4 * i + 3] / l;
      }
      // Babylon _makeSplat reads: q.set((u[29]-127.5)/127.5, (u[30]-127.5)/127.5, (u[31]-127.5)/127.5, -(u[28]-127.5)/127.5)
      u8[32 * i + 28] = Math.min(255, Math.max(0, Math.round(-qw * 127.5 + 127.5)));
      u8[32 * i + 29] = Math.min(255, Math.max(0, Math.round(qx * 127.5 + 127.5)));
      u8[32 * i + 30] = Math.min(255, Math.max(0, Math.round(qy * 127.5 + 127.5)));
      u8[32 * i + 31] = Math.min(255, Math.max(0, Math.round(qz * 127.5 + 127.5)));
    }
    return { buf, count: n };
  }

  BR.specs.set('GaussianSplats', {
    component: 'GaussianSplats', level: 1, container: 'children',
    build(body, n, parent, chain) {
      const f = n.f;
      const tn = new B.TransformNode('splats-' + (n.def || n.id), body.scene);
      tn.parent = parent;
      if (f.visible === false) tn.setEnabled(false);
      const r = { node: n, tn, meshes: [], chain: [n, ...chain], count: 0 };
      body.rec.set(n.id, r);
      const { buf, count } = packSplatBuffer(f);
      r.count = count;
      (body._splatRecords ||= []).push(r);
      if (!count) return r;
      try {
        const gs = new B.GaussianSplattingMesh(n.def || ('gs-' + n.id), null, body.scene);
        gs.parent = tn;
        gs.isPickable = false;
        gs.updateData(buf, undefined, { flipY: false });
        r.meshes.push(gs);
        r.gs = gs;
      } catch (e) {
        body.note('GaussianSplattingMesh fallback to soft points: ' + (e && e.message));
      }
      return r;
    },
    changed(body, n, field) {
      const r = body.rec.get(n.id);
      if (!r || !r.tn) return;
      if (field === 'visible') { r.tn.setEnabled(n.f.visible !== false); return; }
      if (r.gs && ['positions', 'scales', 'orientations', 'opacities', 'sphericalHarmonicsDegree0Coef0'].includes(field)) {
        const { buf, count } = packSplatBuffer(n.f);
        r.count = count;
        if (count) r.gs.updateData(buf, undefined, { flipY: false });
      }
    },
  });

  // 4b. FontLibrary (X3D 4.1 Text level 2)
  BR.specs.set('FontLibrary', {
    component: 'Text', level: 2, container: 'children',
    init(n) {
      const f = n.f, fam = f.family || 'sans-serif', urls = f.url || [];
      if (!urls.length || typeof FontFace === 'undefined' || !document.fonts) return;
      const src = urls.map((u) => `url("${u}")`).join(', ');
      try {
        const face = new FontFace(fam, src);
        face.load().then((loaded) => {
          document.fonts.add(loaded);
          if (BR.body && BR.body.world) {
            for (const x of BR.body.world.nodes) {
              if (x.type === 'Shape' && x.f.geometry && x.f.geometry.type === 'Text') {
                const rec = BR.body.rec.get(x.id);
                if (rec && rec.tn) BR.body.rebuildShapeIn(rec);
              }
            }
          }
        }).catch(() => {});
      } catch { /* ignore invalid font url */ }
    },
  });

  // 4c. InlineGeometry (X3D 4.1 Networking level 4)
  BR.specs.set('InlineGeometry', {
    component: 'Networking', level: 4, container: 'geometry',
    geometry(g) { return { pos: g._inlinePos || new Float32Array(0), idx: g._inlineIdx || new Uint32Array(0), nrm: g._inlineNrm || null, uv: g._inlineUv || null }; },
    init(n) {
      if (n.f.load === false || !n.f.url || !n.f.url.length) return;
      const url = n.f.url[0];
      if (/^\s*</.test(url) || url.startsWith('data:')) {
        try {
          const xml = url.startsWith('data:') ? decodeURIComponent(url.slice(url.indexOf(',') + 1)) : url;
          const w = R.parseX3D(xml);
          const geo = w.nodes.find((x) => x.f && (x.f.coord || x.type === 'Box' || x.type === 'Sphere'));
          if (geo && BR.body) {
            const d = BR.body.geometryData(geo);
            n._inlinePos = d.pos; n._inlineIdx = d.idx; n._inlineNrm = d.nrm; n._inlineUv = d.uv;
            n.version = (n.version || 0) + 1;
          }
        } catch { /* fallback empty */ }
      }
    },
  });

  // 4d. Tangent (X3D 4.1 Rendering level 5) & HAnimPose (X3D 4.1 HAnim level 2) & RenderedTexture (X3D 4.1 Texturing level 4)
  BR.specs.set('Tangent', { component: 'Rendering', level: 5, container: 'tangent', changed(body, n) { body.geometryChanged(n); } });
  BR.specs.set('HAnimPose', {
    component: 'HAnim', level: 2, container: 'children',
    receive(n, field, v) {
      if (field === 'commencePose' && v) {
        n.f.isActive = true; R.events.emit(n, 'isActive', true);
        const hum = BR.body && BR.body.world && BR.body.world.nodes.find((x) => x.type === 'HAnimHumanoid' && (x.f.motions || []).concat(x.f.children || []).includes(n));
        if (hum) {
          const map = new Map((hum.f.joints || []).map((j) => [j.f.name, j]));
          for (const pj of n.f.children || []) {
            const tj = pj.type === 'HAnimJoint' && map.get(pj.f.name);
            if (tj) {
              if (pj.f.rotation) R.receive(tj, 'rotation', pj.f.rotation);
              if (pj.f.translation) R.receive(tj, 'translation', pj.f.translation);
            }
          }
        }
        n.f.isActive = false; R.events.emit(n, 'isActive', false);
        return true;
      }
      if (field === 'resetAllJoints' && v) {
        const hum = BR.body && BR.body.world && BR.body.world.nodes.find((x) => x.type === 'HAnimHumanoid');
        if (hum) for (const j of hum.f.joints || []) R.receive(j, 'rotation', [0, 0, 1, 0]);
        return true;
      }
      return false;
    },
  });
  BR.specs.set('RenderedTexture', { component: 'Texturing', level: 4, container: 'texture' });

  // 4e. EnvironmentLight specular/diffuse enhancement
  if (!BR.specs.has('EnvironmentLight')) {
    BR.specs.set('EnvironmentLight', {
      component: 'Lighting', level: 1, container: 'children',
      build(body, n) {
        (body.lightNodes ||= []).push(n);
        return null;
      },
      changed(body, n, field) {
        if (field === 'intensity' || field === 'on') {
          body.scene.environmentIntensity = n.f.on === false ? 0 : (n.f.intensity ?? 1) * (body.opts.envScale ?? 1);
        }
      },
    });
  }

  // 4f. Fix PointLight / SpotLight attenuation when a0 === 0 (e.g., X3D "0 0 1" inverse-square) or PBRMaterial
  if (BR.light && BR.light.refresh) {
    const _lightRefresh = BR.light.refresh;
    BR.light.refresh = function (l, n) {
      const f = n.f, a = f.attenuation || [1, 0, 0];
      const useGltf = (n.type === 'PointLight' || n.type === 'SpotLight') && (a[0] < 1e-3 || (this._body && this._body.scene?.materials?.some((m) => m instanceof B.PBRMaterial)));
      if (useGltf) {
        const c = f.color;
        l.diffuse = new B.Color3(c[0], c[1], c[2]);
        l.specular = l.diffuse.clone();
        l.intensity = f.intensity * ((l._body && l._body.opts && l._body.opts.lightScale) ?? 1);
        l.setEnabled(f.on !== false);
        if (l._body) BR.light.ambient(l._body);
        l.position.set(f.location[0], f.location[1], f.location[2]);
        l.falloffType = B.Light.FALLOFF_GLTF;
        l.range = f.radius > 0 ? f.radius : 1e4;
        if (n.type === 'SpotLight') {
          l.direction.set(f.direction[0], f.direction[1], f.direction[2]);
          l.angle = Math.min(Math.PI * 0.98, 2 * f.cutOffAngle);
          l.innerAngle = Math.min(l.angle, 2 * f.beamWidth);
          l.exponent = 0;
          BR.light.cone(l, f.beamWidth, Math.min(Math.PI * 0.49, f.cutOffAngle));
        }
        return;
      }
      return _lightRefresh.call(this, l, n);
    };
  }

  /* ============================================================================
   * 5. ENHANCED CAMERA VIEWPOINTING, SPHERICAL-ARC INTERPOLATION & FLY / TURNTABLE
   * ========================================================================== */
  function easeCurve(curve, s) {
    s = Math.min(1, Math.max(0, s));
    switch (curve) {
      case 'teleport': return 1;
      case 'linear': return s;
      case 'cubic': return s < 0.5 ? 4 * s * s * s : 1 - Math.pow(-2 * s + 2, 3) / 2;
      case 'quintic': return s < 0.5 ? 16 * s * s * s * s * s : 1 - Math.pow(-2 * s + 2, 5) / 2;
      case 'exponential': return s === 1 ? 1 : 1 - Math.pow(2, -10 * s);
      case 'smoothstep': default: return s * s * (3 - 2 * s);
    }
  }

  // Override bindViewpoint + stepTransition to support user interpolation curves & spherical-arc orbit
  B_.bindViewpoint = function (vp, on) {
    if (!on) { vp.f.isBound = false; return; }
    const prev = this.bound;
    if (prev && prev !== vp) { prev.f.isBound = false; R.events.emit(prev, 'isBound', false); }
    this.bound = vp; vp.f.isBound = true; R.events.emit(vp, 'isBound', true);
    vp.f.bindTime = (performance.timeOrigin + performance.now()) / 1000;

    const nav = this.world && this.world.nodes.find((n) => n.type === 'NavigationInfo');
    const prefCurve = this.camPrefs && this.camPrefs.curve ? this.camPrefs.curve : 'auto';
    const prefDur = this.camPrefs && this.camPrefs.duration != null ? this.camPrefs.duration : null;
    const navType = nav ? String(nav.f.transitionType[0] || 'LINEAR').toUpperCase() : 'LINEAR';
    const curve = prefCurve !== 'auto' ? prefCurve : (navType === 'TELEPORT' || vp.f.jump === false ? 'teleport' : 'smoothstep');
    const dur = prefDur != null ? prefDur : (nav ? Math.max(nav.f.transitionTime || 0.9, 0.05) : 0.9);
    const to = this.vpPose(vp);

    if (!prev || curve === 'teleport' || !this.started || (to.ortho && !this.pose.ortho) || (!to.ortho && this.pose.ortho) || vp.type === 'GeoViewpoint' || prev.type === 'GeoViewpoint') {
      this.pose = to;
      this.tr = null;
      this.started = true;
      this.applyCamera();
      if (this.opts.onViewpointBind) this.opts.onViewpointBind(vp);
      return;
    }
    this.tr = {
      from: { pos: this.pose.pos.slice(), q: this.pose.q.slice(), center: this.pose.center.slice(), fov: this.pose.fov },
      to,
      t0: performance.now(),
      dur: Math.max(50, dur * 1000),
      curve,
      pathMode: (this.camPrefs && this.camPrefs.pathMode) || 'spherical',
    };
    if (this.opts.onViewpointBind) this.opts.onViewpointBind(vp);
  };

  B_.flyToPose = function (to, opts = {}) {
    const curve = opts.curve || (this.camPrefs && this.camPrefs.curve !== 'auto' ? this.camPrefs.curve : 'cubic');
    const dur = (opts.duration ?? (this.camPrefs && this.camPrefs.duration) ?? 0.75) * 1000;
    if (curve === 'teleport' || dur <= 10 || (to.ortho && !this.pose.ortho) || (!to.ortho && this.pose.ortho)) {
      this.pose = Object.assign({}, to);
      this.tr = null;
      this.started = true;
      this.applyCamera();
      return;
    }
    this.tr = {
      from: { pos: this.pose.pos.slice(), q: this.pose.q.slice(), center: this.pose.center.slice(), fov: this.pose.fov },
      to: Object.assign({}, to),
      t0: performance.now(),
      dur,
      curve,
      pathMode: opts.pathMode || (this.camPrefs && this.camPrefs.pathMode) || 'spherical',
    };
  };

  B_.stepTransition = function () {
    const t = this.tr;
    if (!t) return;
    const raw = (performance.now() - t.t0) / t.dur;
    if (raw >= 1) {
      this.pose = { pos: t.to.pos.slice(), q: t.to.q.slice(), center: t.to.center.slice(), fov: t.to.fov, ortho: t.to.ortho, geo: t.to.geo };
      this.tr = null;
      this.applyCamera();
      return;
    }
    const e = easeCurve(t.curve, raw);
    const L = (a, b) => a + (b - a) * e;
    const c = [0, 1, 2].map((i) => L(t.from.center[i], t.to.center[i]));
    const q = R.quat.slerp(t.from.q, t.to.q, e);
    let pos;
    if (t.pathMode === 'spherical') {
      // Smooth spherical radius + quaternion slerp avoids flying through the center on 180° flips
      const r0 = R.v3.sub(t.from.pos, t.from.center);
      const r1 = R.v3.sub(t.to.pos, t.to.center);
      const d0 = R.v3.len(r0), d1 = R.v3.len(r1);
      if (d0 > 1e-4 && d1 > 1e-4) {
        const u0 = R.v3.scale(r0, 1 / d0), u1 = R.v3.scale(r1, 1 / d1);
        const dot = Math.min(1, Math.max(-1, R.v3.dot(u0, u1)));
        let dir;
        if (dot < -0.999) {
          // Antipodal: pick an orthogonal up axis so spherical arc rotates smoothly around target
          const perp = R.v3.norm(R.v3.cross(u0, Math.abs(u0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
          const ang = Math.PI * e;
          dir = R.v3.add(R.v3.scale(u0, Math.cos(ang)), R.v3.scale(perp, Math.sin(ang)));
        } else {
          const th = Math.acos(dot);
          if (th < 1e-4) dir = u0;
          else {
            const s = Math.sin(th);
            dir = R.v3.add(R.v3.scale(u0, Math.sin((1 - e) * th) / s), R.v3.scale(u1, Math.sin(e * th) / s));
          }
        }
        const d = L(d0, d1);
        pos = R.v3.add(c, R.v3.scale(R.v3.norm(dir), d));
      } else {
        pos = [0, 1, 2].map((i) => L(t.from.pos[i], t.to.pos[i]));
      }
    } else {
      pos = [0, 1, 2].map((i) => L(t.from.pos[i], t.to.pos[i]));
    }
    this.pose = { pos, center: c, q, fov: L(t.from.fov, t.to.fov) };
    this.applyCamera();
  };

  const _zoomBr = B_.zoom;
  B_.zoom = function (f) {
    const p = this.pose;
    if (!p) return;
    if (p.ortho) return _zoomBr.call(this, f);
    const rel = R.v3.sub(p.pos, p.center), d = R.v3.len(rel);
    if (d < 1e-3) { p.fov = R.clamp(p.fov * f, 0.08, 2.4); this.applyCamera(); return; }
    const nd = R.clamp(d * f, 0.15, 5000);
    p.pos = R.v3.add(p.center, R.v3.scale(rel, nd / d));
    this.applyCamera();
  };

  B_.setOrthoMode = function (on) {
    if (!this.pose) return;
    if (on) {
      if (!this.pose.ortho) {
        const d = Math.max(1, R.v3.len(R.v3.sub(this.pose.pos, this.pose.center)));
        const h = d * Math.tan((this.pose.fov || 0.7854) / 2);
        this.pose.ortho = { f: [-h, -h, h, h], near: 0.1, far: 1e4, scale: 1 };
      }
    } else {
      delete this.pose.ortho;
    }
    this.applyCamera();
  };

  const _setupInputBase = B_.setupInput;
  B_.setupInput = function () {
    _setupInputBase.call(this);
    const cv = this.canvas;
    cv.addEventListener('dblclick', (e) => {
      const hit = this.pickMesh(e.clientX, e.clientY);
      if (hit && hit.hit && hit.pickedPoint && this.pose) {
        const hp = [hit.pickedPoint.x, hit.pickedPoint.y, hit.pickedPoint.z];
        const dist = Math.max(0.8, R.v3.len(R.v3.sub(this.pose.pos, hp)));
        const fwd = R.quat.rotate(this.pose.q, [0, 0, -1]);
        const pos = R.v3.sub(hp, R.v3.scale(fwd, dist));
        this.flyToPose({ pos, q: this.pose.q.slice(), center: hp, fov: this.pose.fov, ortho: this.pose.ortho });
      }
    });
  };

  const _clickPick = B_.click;
  B_.click = function (x, y) {
    _clickPick.call(this, x, y);
    if (this.opts && this.opts.onCanvasPickNode) {
      const hit = this.pickMesh(x, y);
      if (hit && hit.hit && hit.pickedMesh && hit.pickedMesh.metadata && hit.pickedMesh.metadata.shape) {
        this.opts.onCanvasPickNode(hit.pickedMesh.metadata.shape);
      }
    }
  };

  // Enhanced Orbit / Turntable / Fly navigation + Fit Scene + Capture Viewpoint
  const _orbitBase = B_.orbit;
  B_.orbit = function (dx, dy) {
    const sens = (this.camPrefs && this.camPrefs.orbitSensitivity) || 1;
    const invY = this.camPrefs && this.camPrefs.invertY ? -1 : 1;
    const navMode = this.navMode || 'examine';
    if (navMode === 'fly') {
      // First-person look in place
      const p = this.pose, k = 0.004 * sens;
      const right = R.quat.rotate(p.q, [1, 0, 0]);
      const yaw = R.quat.fromAxisAngle([0, 1, 0], -dx * k);
      const pitch = R.quat.fromAxisAngle(right, -dy * k * invY);
      p.q = R.quat.norm(R.quat.mul(pitch, R.quat.mul(yaw, p.q)));
      const fwd = R.quat.rotate(p.q, [0, 0, -1]);
      const d = Math.max(1, R.v3.len(R.v3.sub(p.pos, p.center)));
      p.center = R.v3.add(p.pos, R.v3.scale(fwd, d));
      this.applyCamera();
      return;
    }
    if (navMode === 'turntable') {
      const p = this.pose, k = 0.0065 * sens;
      const right = R.quat.rotate(p.q, [1, 0, 0]);
      const dq = R.quat.norm(R.quat.mul(R.quat.fromAxisAngle(right, -dy * k * invY), R.quat.fromAxisAngle([0, 1, 0], -dx * k)));
      const rel = R.v3.sub(p.pos, p.center);
      p.pos = R.v3.add(p.center, R.quat.rotate(dq, rel));
      p.q = R.quat.norm(R.quat.mul(dq, p.q));
      this.applyCamera();
      return;
    }
    return _orbitBase.call(this, dx * sens, dy * sens * invY);
  };

  B_.getSceneBounds = function () {
    const mn = new B.Vector3(Infinity, Infinity, Infinity);
    const mx = new B.Vector3(-Infinity, -Infinity, -Infinity);
    let any = false;
    for (const m of this.scene.meshes) {
      if (!m.isEnabled() || !m.isVisible) continue;
      if (m.metadata && (m.metadata.sky || m.metadata.aid)) continue;
      if (!m.getTotalVertices || (m.getTotalVertices() === 0 && !(B.GaussianSplattingMesh && m instanceof B.GaussianSplattingMesh))) continue;
      m.computeWorldMatrix(true);
      const bi = m.getBoundingInfo();
      if (!bi) continue;
      const b = bi.boundingBox;
      if (!Number.isFinite(b.minimumWorld.x) || !Number.isFinite(b.maximumWorld.x)) continue;
      mn.minimizeInPlace(b.minimumWorld);
      mx.maximizeInPlace(b.maximumWorld);
      any = true;
    }
    if (!any) return { center: [0, 0, 0], radius: 5, min: [-2, -2, -2], max: [2, 2, 2] };
    const center = [(mn.x + mx.x) / 2, (mn.y + mx.y) / 2, (mn.z + mx.z) / 2];
    const radius = Math.max(0.5, Math.hypot(mx.x - mn.x, mx.y - mn.y, mx.z - mn.z) / 2);
    return { center, radius, min: [mn.x, mn.y, mn.z], max: [mx.x, mx.y, mx.z] };
  };

  B_.fitScene = function (dirVec) {
    const { center, radius } = this.getSceneBounds();
    const fov = (this.pose && this.pose.fov) || 0.7854;
    const dist = Math.max(1.5, (radius / Math.tan(fov / 2)) * 1.15);
    const fwd = dirVec ? R.v3.norm(dirVec) : R.quat.rotate(this.pose.q, [0, 0, -1]);
    const pos = R.v3.sub(center, R.v3.scale(fwd, dist));
    let q = this.pose.q.slice();
    if (dirVec) {
      // Compute orientation looking along fwd with Y-up (or Z-up when looking top-down)
      const upRef = Math.abs(fwd[1]) > 0.96 ? [0, 0, -1] : [0, 1, 0];
      const right = R.v3.norm(R.v3.cross(fwd, upRef));
      const up = R.v3.norm(R.v3.cross(right, fwd));
      const back = R.v3.scale(fwd, -1);
      const m = B.Matrix.FromValues(right[0], right[1], right[2], 0, up[0], up[1], up[2], 0, back[0], back[1], back[2], 0, 0, 0, 0, 1);
      const bq = B.Quaternion.FromRotationMatrix(m);
      q = [bq.x, bq.y, bq.z, bq.w];
    }
    this.flyToPose({ pos, q, center, fov });
  };

  // Smooth WASD fly loop + auto-orbit + frame timing inside Body.frame
  const _frameOrig = B_.frame;
  B_.frame = function () {
    const tNow = performance.now();
    const dt = this._lastFlyT ? Math.min(0.1, (tNow - this._lastFlyT) / 1000) : 0.016;
    this._lastFlyT = tNow;

    if (this.navMode === 'fly' && this._flyKeys && this._flyKeys.size) {
      const p = this.pose;
      const fwd = R.quat.rotate(p.q, [0, 0, -1]);
      const right = R.quat.rotate(p.q, [1, 0, 0]);
      const up = [0, 1, 0];
      let mv = [0, 0, 0];
      if (this._flyKeys.has('KeyW') || this._flyKeys.has('ArrowUp')) mv = R.v3.add(mv, fwd);
      if (this._flyKeys.has('KeyS') || this._flyKeys.has('ArrowDown')) mv = R.v3.sub(mv, fwd);
      if (this._flyKeys.has('KeyD') || this._flyKeys.has('ArrowRight')) mv = R.v3.add(mv, right);
      if (this._flyKeys.has('KeyA') || this._flyKeys.has('ArrowLeft')) mv = R.v3.sub(mv, right);
      if (this._flyKeys.has('KeyE') || this._flyKeys.has('Space')) mv = R.v3.add(mv, up);
      if (this._flyKeys.has('KeyQ') || this._flyKeys.has('KeyC')) mv = R.v3.sub(mv, up);
      if (R.v3.len(mv) > 1e-5) {
        const bounds = this._sceneBoundsCache || (this._sceneBoundsCache = this.getSceneBounds());
        const baseSpd = Math.max(1.5, bounds.radius * 0.7) * ((this.camPrefs && this.camPrefs.flySpeed) || 1);
        const mult = this._flyKeys.has('ShiftLeft') || this._flyKeys.has('ShiftRight') ? 2.6 : 1;
        const step = R.v3.scale(R.v3.norm(mv), baseSpd * mult * dt);
        p.pos = R.v3.add(p.pos, step);
        p.center = R.v3.add(p.center, step);
        this.userMoved();
        this.applyCamera();
      }
    } else if (this.autoOrbit && !(this.ptr && this.ptr.down) && !this.tr) {
      const p = this.pose;
      const spd = ((this.camPrefs && this.camPrefs.autoOrbitSpeed) || 0.32) * dt;
      const dq = R.quat.fromAxisAngle([0, 1, 0], spd);
      p.pos = R.v3.add(p.center, R.quat.rotate(dq, R.v3.sub(p.pos, p.center)));
      p.q = R.quat.norm(R.quat.mul(dq, p.q));
      this.applyCamera();
    }
    return _frameOrig.call(this);
  };

  /* ============================================================================
   * 6. BABYLON ACCOUTREMENTS CONTROLLER (POST-FX, IBL, SHADOWS, GRID, GIZMOS)
   * ========================================================================== */
  function makeProceduralCube(scene, engine, preset) {
    const S = 64, order = ['right', 'top', 'back', 'left', 'bottom', 'front'];
    const dirOf = (face, u, v) => {
      const x = 2 * u - 1, y = 1 - 2 * v;
      switch (face) {
        case 'front': return [x, y, -1]; case 'back': return [-x, y, 1];
        case 'left': return [-1, y, -x]; case 'right': return [1, y, x];
        case 'top': return [x, 1, y]; default: return [x, -1, -y];
      }
    };
    const enc = (v) => { const c = Math.min(1, Math.max(0, v)); return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; };
    const colorFn = (d) => {
      const l = Math.hypot(d[0], d[1], d[2]) || 1, x = d[0] / l, y = d[1] / l, z = d[2] / l;
      if (preset === 'warm-hall') {
        let r = y >= 0 ? 0.25 * (1 - y) + 0.04 : 0.16;
        let g = y >= 0 ? 0.18 * (1 - y) + 0.03 : 0.11;
        let b = y >= 0 ? 0.11 * (1 - y) + 0.04 : 0.07;
        if (y > 0.6 && Math.abs(x) < 0.35 && Math.abs(z) < 0.7) { r += 1.6; g += 1.45; b += 1.15; }
        if (x > 0.65 && y > 0 && y < 0.5) { r += 1.1; g += 0.78; b += 0.42; }
        return [r / 3, g / 3, b / 3];
      }
      if (preset === 'observatory') {
        let r = 0.05 + 0.12 * Math.max(0, y), g = 0.08 + 0.20 * Math.max(0, y), b = 0.14 + 0.34 * Math.max(0, y);
        if (y > 0.55 && Math.abs(x - 0.2) < 0.3) { r += 0.7; g += 0.9; b += 1.15; }
        if (x < -0.6 && y > 0.1) { r += 0.35; g += 0.6; b += 0.85; }
        return [r / 2, g / 2, b / 2];
      }
      if (preset === 'neutral-grey') {
        const k = 0.35 + 0.25 * (y * 0.5 + 0.5);
        return [k, k, k];
      }
      // 'studio': crisp architectural studio softboxes
      let r = 0.16 + 0.24 * Math.max(0, y), g = 0.18 + 0.26 * Math.max(0, y), b = 0.22 + 0.30 * Math.max(0, y);
      if (y > 0.6 && Math.abs(x + 0.35) < 0.25) { r += 1.4; g += 1.45; b += 1.5; }
      if (y > 0.45 && Math.abs(x - 0.45) < 0.2) { r += 1.0; g += 0.95; b += 0.88; }
      return [r / 2.2, g / 2.2, b / 2.2];
    };
    const urls = order.map((face) => {
      const c = document.createElement('canvas'); c.width = c.height = S;
      const g = c.getContext('2d'), im = g.createImageData(S, S);
      for (let j = 0; j < S; j++) {
        for (let i = 0; i < S; i++) {
          const v = colorFn(dirOf(face, (i + 0.5) / S, (j + 0.5) / S));
          const o = (j * S + i) * 4;
          im.data[o] = enc(v[0]) * 255;
          im.data[o + 1] = enc(v[1]) * 255;
          im.data[o + 2] = enc(v[2]) * 255;
          im.data[o + 3] = 255;
        }
      }
      g.putImageData(im, 0, 0);
      return c.toDataURL('image/png');
    });
    const cube = new B.CubeTexture('', scene, null, false, urls, null, null, B.Constants.TEXTUREFORMAT_RGBA, false, '.png');
    cube.gammaSpace = true;
    cube.onLoadObservable.addOnce(() => {
      try { new B.HDRFiltering(engine).prefilter(cube).catch(() => {}); } catch {}
    });
    return cube;
  }

  B_.applyAccoutrements = function (cfg) {
    if (!this.scene || !this.cam) return;
    this.accCfg = Object.assign({}, cfg);
    const sc = this.scene;

    // 1. Hardware Scaling
    if (this.engine && cfg.hardwareScale) {
      this.engine.setHardwareScalingLevel(1 / Math.max(0.5, Math.min(2, cfg.hardwareScale)));
    }

    // 2. Default Rendering Pipeline (Post-Processing)
    if (!this._pipe) {
      try {
        this._pipe = new B.DefaultRenderingPipeline('studioPipeline', true, sc, [this.cam]);
      } catch { this._pipe = null; }
    }
    if (this._pipe) {
      const p = this._pipe;
      p.samples = cfg.msaaSamples ?? 4;
      p.fxaaEnabled = !!cfg.fxaa;
      p.bloomEnabled = !!cfg.bloom;
      p.bloomThreshold = cfg.bloomThreshold ?? 0.85;
      p.bloomWeight = cfg.bloomWeight ?? 0.35;
      p.bloomKernel = cfg.bloomKernel ?? 64;
      p.bloomScale = 0.5;
      p.grainEnabled = !!cfg.grain;
      if (p.grain) { p.grain.intensity = cfg.grainIntensity ?? 6; p.grain.animated = true; }
      p.chromaticAberrationEnabled = !!cfg.chromaticAberration;
      if (p.chromaticAberration) p.chromaticAberration.aberrationAmount = 12;
      p.sharpenEnabled = !!cfg.sharpen;
      if (p.sharpen) p.sharpen.edgeAmount = 0.25;

      const ip = p.imageProcessing;
      p.imageProcessingEnabled = true;
      const tone = cfg.tone || 'neutral';
      ip.toneMappingEnabled = tone !== 'none';
      const C = B.ImageProcessingConfiguration;
      if (tone === 'neutral') ip.toneMappingType = C.TONEMAPPING_KHR_PBR_NEUTRAL;
      else if (tone === 'aces') ip.toneMappingType = C.TONEMAPPING_ACES;
      else if (tone === 'standard') ip.toneMappingType = C.TONEMAPPING_STANDARD;
      ip.exposure = cfg.exposure ?? 1.0;
      ip.contrast = cfg.contrast ?? 1.0;
      ip.vignetteEnabled = !!cfg.vignette;
      ip.vignetteWeight = cfg.vignetteWeight ?? 1.4;
      ip.vignetteStretch = 0.25;
    } else {
      this.setTone(cfg.tone || 'neutral');
      sc.imageProcessingConfiguration.exposure = cfg.exposure ?? 1.0;
      sc.imageProcessingConfiguration.contrast = cfg.contrast ?? 1.0;
    }

    // 3. Environment IBL
    const envPreset = cfg.envPreset || 'studio';
    if (envPreset === 'authored') {
      sc.environmentTexture = this.env || null;
      sc.environmentIntensity = (this.envNode ? this.envNode.f.intensity : 1) * (cfg.envIntensity ?? 1);
    } else if (envPreset === 'none') {
      sc.environmentTexture = null;
      sc.environmentIntensity = 0;
    } else {
      if (this._studioEnvPreset !== envPreset || !this._studioEnv) {
        if (this._studioEnv) { try { this._studioEnv.dispose(); } catch {} }
        this._studioEnv = makeProceduralCube(sc, this.engine, envPreset);
        this._studioEnvPreset = envPreset;
      }
      sc.environmentTexture = this._studioEnv;
      sc.environmentIntensity = cfg.envIntensity ?? 1.1;
    }

    // 4. Headlight override ('auto' | 'on' | 'off')
    if (this._head) {
      const ni = this.world && this.world.nodes.find((x) => x.type === 'NavigationInfo');
      const autoOn = !ni || ni.f.headlight !== false;
      this._head.setEnabled(cfg.headlight === 'on' ? true : cfg.headlight === 'off' ? false : autoOn);
      this._head.intensity = cfg.headlightIntensity ?? 1.0;
    }

    // 5. Shadows on directional & spot lights
    for (const sg of this._shadowGens || []) { try { sg.dispose(); } catch {} }
    this._shadowGens = [];
    if (cfg.shadows) {
      const res = cfg.shadowResolution || 1024;
      const sceneMeshes = sc.meshes.filter((m) => m.metadata && m.metadata.shape && !m.metadata.text && !m.metadata.aid);
      const castLights = sc.lights.filter((l) => l.isEnabled() && (l instanceof B.DirectionalLight || l instanceof B.SpotLight)).slice(0, 2);
      for (const l of castLights) {
        try {
          const sg = new B.ShadowGenerator(res, l);
          if (cfg.shadowFilter === 'poisson') sg.usePoissonSampling = true;
          else { sg.usePercentageCloserFiltering = true; sg.filteringQuality = B.ShadowGenerator.QUALITY_MEDIUM; }
          sg.bias = 0.0006; sg.normalBias = 0.02;
          for (const m of sceneMeshes) {
            m.receiveShadows = true;
            if (m.metadata.shape.f.castShadow !== false) sg.addShadowCaster(m);
          }
          this._shadowGens.push(sg);
        } catch { /* ignore */ }
      }
    } else {
      for (const m of sc.meshes) if (m.metadata && m.metadata.shape) m.receiveShadows = false;
    }

    // 6. Viewport Aids: Wireframe, Bounding Boxes, Clay Override, Grid
    const wire = !!cfg.wireframe;
    const bbox = !!cfg.boundingBoxes;
    const clay = !!cfg.clayMode;
    if (clay && !this._clayMat) {
      const cm = new B.StandardMaterial('clay-override', sc);
      cm.diffuseColor.set(0.68, 0.7, 0.74);
      cm.specularColor.set(0.15, 0.15, 0.15);
      cm.backFaceCulling = false;
      this._clayMat = cm;
    }
    for (const m of sc.meshes) {
      if (m.metadata && (m.metadata.sky || m.metadata.aid || m.metadata.text)) continue;
      m.showBoundingBox = bbox;
      if (clay) {
        if (!m._origMat) m._origMat = m.material;
        m.material = this._clayMat;
      } else if (m._origMat) {
        m.material = m._origMat;
        m._origMat = null;
      }
      if (m.material && typeof m.material.wireframe === 'boolean') m.material.wireframe = wire;
    }

    // 7. Ground Reference Grid
    if (cfg.showGrid) {
      if (!this._gridMesh || this._gridMesh.isDisposed()) {
        const b = this.getSceneBounds();
        const span = Math.max(20, Math.ceil(b.radius * 4 / 10) * 10);
        const divs = 24;
        const lines = [];
        const cols = [];
        const half = span / 2, step = span / divs;
        const y = Math.min(0, b.min[1] - 0.005);
        for (let i = 0; i <= divs; i++) {
          const p = -half + i * step;
          const isAxis = Math.abs(p) < 1e-4;
          const cMain = isAxis ? new B.Color4(0.25, 0.65, 0.85, 0.65) : (i % 4 === 0 ? new B.Color4(0.35, 0.45, 0.58, 0.35) : new B.Color4(0.22, 0.28, 0.36, 0.18));
          lines.push([new B.Vector3(-half, y, p), new B.Vector3(half, y, p)]);
          cols.push([isAxis ? new B.Color4(0.9, 0.35, 0.35, 0.75) : cMain, isAxis ? new B.Color4(0.9, 0.35, 0.35, 0.75) : cMain]);
          lines.push([new B.Vector3(p, y, -half), new B.Vector3(p, y, half)]);
          cols.push([cMain, cMain]);
        }
        const gm = B.MeshBuilder.CreateLineSystem('studio-grid', { lines, colors: cols }, sc);
        gm.isPickable = false;
        gm.metadata = { aid: true };
        this._gridMesh = gm;
      }
      this._gridMesh.setEnabled(true);
    } else if (this._gridMesh && !this._gridMesh.isDisposed()) {
      this._gridMesh.setEnabled(false);
    }

    // 8. Transform Gizmo Manager
    if (cfg.gizmoMode && cfg.gizmoMode !== 'none') {
      if (!this._gizmoMgr) {
        this._gizmoMgr = new B.GizmoManager(sc);
        this._gizmoMgr.usePointerToAttachGizmos = false;
      }
      this._gizmoMgr.positionGizmoEnabled = cfg.gizmoMode === 'position';
      this._gizmoMgr.rotationGizmoEnabled = cfg.gizmoMode === 'rotation';
      this._gizmoMgr.scaleGizmoEnabled = cfg.gizmoMode === 'scale';
      if (this._selectedTN && !this._selectedTN.isDisposed()) {
        this._gizmoMgr.attachToNode(this._selectedTN);
      }
    } else if (this._gizmoMgr) {
      this._gizmoMgr.positionGizmoEnabled = false;
      this._gizmoMgr.rotationGizmoEnabled = false;
      this._gizmoMgr.scaleGizmoEnabled = false;
      this._gizmoMgr.attachToNode(null);
    }
  };

  B_.attachGizmoToX3DNode = function (x3dNode, onSync) {
    if (!x3dNode) {
      this._selectedTN = null;
      if (this._gizmoMgr) this._gizmoMgr.attachToNode(null);
      return null;
    }
    const r = this.rec.get(x3dNode.id);
    if (!r || !r.tn) return null;
    this._selectedTN = r.tn;
    if (this._gizmoMgr) {
      this._gizmoMgr.attachToNode(r.tn);
      const syncBack = () => {
        if (!r.tn || r.tn.isDisposed()) return;
        if (x3dNode.type === 'Transform') {
          const p = r.tn.position, s = r.tn.scaling, q = r.tn.rotationQuaternion;
          x3dNode.f.translation = [+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4)];
          x3dNode.f.scale = [+s.x.toFixed(4), +s.y.toFixed(4), +s.z.toFixed(4)];
          if (q) {
            const aa = R.quat.toAxisAngle([q.x, q.y, q.z, q.w]);
            x3dNode.f.rotation = aa.map((v) => +v.toFixed(4));
          }
          x3dNode.version = (x3dNode.version || 0) + 1;
          if (onSync) onSync(x3dNode);
        }
      };
      for (const g of [this._gizmoMgr.gizmos.positionGizmo, this._gizmoMgr.gizmos.rotationGizmo, this._gizmoMgr.gizmos.scaleGizmo]) {
        if (g && !g._x3dHooked) {
          g._x3dHooked = true;
          g.onDragEndObservable.add(syncBack);
        }
      }
    }
    return r.tn;
  };
})();
