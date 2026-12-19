// Extracted from x3d.loom/x3d.export/src/writer.js
/* x3d.export writer: one X3D 4.0/4.1 XML writer for every walker (three.js, Babylon, the reader's own world).
   Input is an IR node { type, def?, f: { field: value } } where SFNode / MFNode values are IR nodes; the same object
   reached twice is written once with DEF and then USE. Field types, access and defaults come from the generated
   catalogue (X3DUOM 4.1, src/catalogue.js), never from a hand list. Rules (each one a case in cases/writer-cases.json):
   W1 a field equal to its default is not written (compared after formatting, so 0.30000001 and 0.3 are equal)
   W2 SF/MF float fields are written as the shortest decimal that reads back to the same float32; double fields
      (SFDouble, SFTime, SFVec3d, MFVec3d ...) as the shortest decimal that reads back to the same float64
   W3 -0 is written 0
   W4 names that carry meaning are reserved before any generated name (LEARNINGS-behaviour-graph finding 6): every
      DEF an IR node asks for is taken first, in tree order, made a legal xs:ID and made unique with _2, _3;
      generated names (only for nodes that need one for a USE or a ROUTE) come after and never collide
   W5 containerField is written only when it differs from the child type's default
   W6 inputOnly and outputOnly fields are never written
   W7 version="4.1" only when a node of the 4.1 additions is present; else 4.0 (Web3D guidance, Jan 2026) */
(function (G) {
  const CAT = G.X3DCAT;
  const NEW41 = new Set(['EnvironmentLight', 'FontLibrary', 'GaussianSplats', 'HAnimPose', 'InlineGeometry', 'RenderedTexture', 'Tangent']);
  const DOUBLE = /^(SF|MF)(Double|Time|Vec2d|Vec3d|Vec4d|Matrix3d|Matrix4d)$/;
  const FLOAT = /^(SF|MF)(Float|Vec2f|Vec3f|Vec4f|Color|ColorRGBA|Rotation|Quaternion|Matrix3f|Matrix4f)$/;
  const INT = /^(SF|MF)(Int32|Image)$/;

  function f32(x) {   // W2, W3
    if (!Number.isFinite(x)) return String(x);
    if (x === 0) return '0';
    const t = Math.fround(x);
    for (let p = 1; p <= 9; p++) { const s = Number(t.toPrecision(p)); if (Math.fround(s) === t) return trim(s); }
    return trim(t);
  }
  function f64(x) { if (!Number.isFinite(x)) return String(x); return x === 0 ? '0' : trim(x); }
  function trim(n) { let s = String(n); if (/e/i.test(s)) { const v = Number(s); if (Math.abs(v) >= 1e-6 && Math.abs(v) < 1e21) s = v.toFixed(20).replace(/\.?0+$/, ''); } return s; }
  function flat(v, out = []) { if (v == null) return out; if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') { out.push(v); return out; } if (ArrayBuffer.isView(v)) { for (const x of v) out.push(x); return out; } if (Array.isArray(v)) { for (const x of v) flat(x, out); return out; } if (typeof v === 'object' && 'x' in v) { out.push(v.x, v.y, v.z); if ('w' in v) out.push(v.w); return out; } return out; }
  const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const mfStr = (a) => flat(a).map((s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(' ');

  /* text of a field value, or null when the value cannot be written in this type */
  function text(type, v) {
    if (v === undefined) return null;
    if (type === 'SFBool') return v ? 'true' : 'false';
    if (type === 'MFBool') return flat(v).map((b) => (b ? 'true' : 'false')).join(' ');
    if (type === 'SFString') return String(v == null ? '' : v);
    if (type === 'MFString') return mfStr(v);
    if (INT.test(type)) return flat(v).map((x) => String(Math.round(x))).join(' ');
    if (DOUBLE.test(type)) return flat(v).map(f64).join(' ');
    if (FLOAT.test(type)) return flat(v).map(f32).join(' ');
    return null;
  }
  /* the catalogue default in the same formatting, so W1 compares like with like */
  const dflCache = new Map();
  function dflText(nodeType, name, type, raw) {
    const k = nodeType + '.' + name; if (dflCache.has(k)) return dflCache.get(k);
    let t = null;
    if (raw == null || raw === '') t = type.startsWith('MF') ? '' : type === 'SFString' ? '' : null;
    else if (type === 'SFString') t = raw.replace(/^"(.*)"$/, '$1');
    else if (type === 'MFString') { const m = raw.match(/"((?:[^"\\]|\\.)*)"/g); t = m ? mfStr(m.map((x) => x.slice(1, -1))) : ''; }
    else if (type === 'SFBool' || type === 'MFBool') t = raw.trim().split(/[\s,]+/).map((b) => (/^true$/i.test(b) ? 'true' : 'false')).join(' ');
    else { const nums = raw.trim().split(/[\s,]+/).filter(Boolean).map(Number); t = nums.some(Number.isNaN) ? raw : text(type, nums); }
    dflCache.set(k, t); return t;
  }
  const legalId = (s) => { let d = String(s).replace(/[^A-Za-z0-9_.\-]/g, '_'); if (!/^[A-Za-z_]/.test(d)) d = '_' + d; return d; };

  function write(root, opts = {}) {
    // root: { type: 'Scene', f: { children: [...] }, routes?: [{ from, fromField, to, toField }] } or an array of children
    const kids = Array.isArray(root) ? root : root.f.children, routes = (Array.isArray(root) ? opts.routes : root.routes) || [];
    const seen = new Map(), names = new Map(), taken = new Set(), order = [], needName = new Set();
    // pass 1: count references (DEF/USE), reserve asked-for names in tree order (W4)
    const visit = (n) => {
      if (!n || typeof n !== 'object' || !n.type) return;
      if (seen.has(n)) { seen.set(n, seen.get(n) + 1); needName.add(n); return; }
      seen.set(n, 1); order.push(n);
      const fd = (CAT.nodes[n.type] || {}).fields || {};
      for (const [name, [type]] of Object.entries(fd)) { const v = n.f && n.f[name]; if (type === 'SFNode') visit(v); else if (type === 'MFNode' && v) for (const c of v) visit(c); }
    };
    kids.forEach(visit);
    for (const r of routes) { needName.add(r.from); needName.add(r.to); }
    for (const n of order) if (n.def) { let d = legalId(n.def), b = d, i = 2; while (taken.has(d)) d = b + '_' + i++; taken.add(d); names.set(n, d); }
    const counter = {};
    for (const n of order) if (needName.has(n) && !names.has(n)) { let d; do { counter[n.type] = (counter[n.type] || 0) + 1; d = n.type + '_' + counter[n.type]; } while (taken.has(d)); taken.add(d); names.set(n, d); }
    const written = new Set(), used = new Set(), losses = [...(opts.losses || [])];
    const el = (n, cf, ind) => {
      const C = CAT.nodes[n.type];
      if (!C) { losses.push('writer: <' + n.type + '> is not an X3D 4.1 node; left out'); return ''; }
      used.add(n.type);
      const cfAttr = cf && cf !== C.cf ? ' containerField="' + cf + '"' : '';   // W5
      if (written.has(n)) return ind + '<' + n.type + ' USE="' + xmlEsc(names.get(n)) + '"' + cfAttr + '/>';
      written.add(n);
      let attrs = names.has(n) ? ' DEF="' + xmlEsc(names.get(n)) + '"' : '';
      const childs = [];
      for (const [name, [type, access, raw]] of Object.entries(C.fields)) {
        if (access === 'inputOnly' || access === 'outputOnly') continue;   // W6
        const v = n.f ? n.f[name] : undefined; if (v === undefined || v === null) continue;
        if (type === 'SFNode') { if (v && v.type) childs.push([name, v]); continue; }
        if (type === 'MFNode') { for (const c of v || []) if (c && c.type) childs.push([name, c]); continue; }
        if (name === 'metadata') continue;
        const t = text(type, v); if (t === null) { losses.push('writer: ' + n.type + '.' + name + ' (' + type + ') has no text form here; left out'); continue; }
        if (t === dflText(n.type, name, type, raw)) continue;   // W1
        attrs += ' ' + name + '="' + xmlEsc(t) + '"';
      }
      if (n.type === 'ShaderPart' || n.type === 'ShaderProgram' || n.type === 'Script') { /* url already holds the source text as an MFString entry */ }
      if (!childs.length) return ind + '<' + n.type + attrs + cfAttr + '/>';
      return ind + '<' + n.type + attrs + cfAttr + '>\n' + childs.map(([nm, c]) => el(c, nm, ind + ' ')).filter(Boolean).join('\n') + '\n' + ind + '</' + n.type + '>';
    };
    const body = kids.map((n) => el(n, 'children', '')).filter(Boolean).join('\n');
    const rts = routes.filter((r) => names.has(r.from) && names.has(r.to)).map((r) => '<ROUTE fromNode="' + xmlEsc(names.get(r.from)) + '" fromField="' + r.fromField + '" toNode="' + xmlEsc(names.get(r.to)) + '" toField="' + r.toField + '"/>').join('\n');
    const version = [...used].some((t) => NEW41.has(t)) ? '4.1' : '4.0';   // W7
    const meta = [['generator', opts.generator || 'x3d.export'], ...(opts.meta || []), ...losses.map((l) => ['loss', l])];
    const head = '<head>' + meta.map(([k, v]) => '<meta name="' + xmlEsc(k) + '" content="' + xmlEsc(v) + '"/>').join('') + '</head>';
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<X3D profile="Full" version="' + version + '" xmlns:xsd="http://www.w3.org/2001/XMLSchema-instance" xsd:noNamespaceSchemaLocation="https://www.web3d.org/specifications/x3d-' + version + '.xsd">\n' + head + '\n<Scene>\n' + body + (rts ? '\n' + rts : '') + '\n</Scene>\n</X3D>\n';
    return { xml, version, nodeTypes: [...used].sort(), losses };
  }
  const API = { write, text, f32, f64, legalId, catalogue: CAT };
  G.X3DWriter = API;
})(typeof window !== 'undefined' ? window : globalThis);
