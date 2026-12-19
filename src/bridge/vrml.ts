// ClassicVRML reader: X3D Classic VRML encoding (ISO/IEC 19776-2, .x3dv) and VRML97 (.wrl) -> X3D XML.
//
// The engine reads XML, so a ClassicVRML file is rewritten as the equivalent XML document and parsed from there.
// Everything the classic grammar has is carried over: DEF / USE, ROUTE (also inside node bodies), PROTO with its
// interface and IS connections, EXTERNPROTO, Script / shader interface fields, IMPORT / EXPORT, PROFILE, COMPONENT,
// UNIT and META. Field types come from the X3D 4.1 catalogue (X3DUOM), from PROTO interfaces and from Script field
// declarations; a field the catalogue does not know is read by the shape of its value.
//
// VRML97 names that X3D renamed are mapped: LOD.level -> children, Switch.choice -> children, Collision.collide ->
// enabled, eventIn / eventOut / field / exposedField -> inputOnly / outputOnly / initializeOnly / inputOutput.

type Tok = { t: 'p' | 's' | 'w'; v: string; line: number };
type FieldDecl = { type: string; access: string };
type Catalogue = { nodes: Record<string, { cf?: string; fields: Record<string, [string, string, unknown]> }> };

const ACCESS: Record<string, string> = {
  eventIn: 'inputOnly', eventOut: 'outputOnly', field: 'initializeOnly', exposedField: 'inputOutput',
  inputOnly: 'inputOnly', outputOnly: 'outputOnly', initializeOnly: 'initializeOnly', inputOutput: 'inputOutput',
};
const ARITY: Record<string, number> = {
  SFBool: 1, SFInt32: 1, SFFloat: 1, SFDouble: 1, SFTime: 1, SFString: 1,
  SFVec2f: 2, SFVec2d: 2, SFVec3f: 3, SFVec3d: 3, SFColor: 3, SFColorRGBA: 4, SFRotation: 4, SFVec4f: 4, SFVec4d: 4,
  SFMatrix3f: 9, SFMatrix3d: 9, SFMatrix4f: 16, SFMatrix4d: 16,
};
const RENAME: Record<string, Record<string, string>> = {
  LOD: { level: 'children' },
  Switch: { choice: 'children' },
  Collision: { collide: 'enabled' },
};
const STATEMENT = new Set(['PROTO', 'EXTERNPROTO', 'ROUTE', 'IMPORT', 'EXPORT']);

/** True when the text is ClassicVRML (by its first line). */
export function isClassicVrml(text: string): boolean {
  return /^\uFEFF?\s*#(VRML V2\.0|X3D V\d)/.test(text);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
const isNum = (v: string) => /^[+-]?(\d|\.\d)/.test(v) || /^0x[0-9a-f]+$/i.test(v) || /^[+-]?(inf|nan)$/i.test(v);

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0, line = 1;
  const n = src.length;
  while (i < n) {
    const c = src.charCodeAt(i);
    if (c === 10) { line++; i++; continue; }
    if (c <= 32 || c === 44 || c === 0xfeff) { i++; continue; }      // whitespace, and commas are whitespace too
    if (c === 35) { while (i < n && src.charCodeAt(i) !== 10) i++; continue; }   // # comment (and the header line)
    if (c === 123 || c === 125 || c === 91 || c === 93) { out.push({ t: 'p', v: src[i], line }); i++; continue; }
    if (c === 34) {
      let s = '', j = i + 1;
      const l0 = line;
      while (j < n && src.charCodeAt(j) !== 34) {
        if (src.charCodeAt(j) === 92 && j + 1 < n) { s += src[j + 1]; j += 2; continue; }
        if (src.charCodeAt(j) === 10) line++;
        s += src[j++];
      }
      if (j >= n) throw new Error(`ClassicVRML: unterminated string from line ${l0}`);
      out.push({ t: 's', v: s, line: l0 });
      i = j + 1;
      continue;
    }
    let j = i;
    while (j < n) {
      const d = src.charCodeAt(j);
      if (d <= 32 || d === 44 || d === 123 || d === 125 || d === 91 || d === 93 || d === 34 || d === 35) break;
      j++;
    }
    out.push({ t: 'w', v: src.slice(i, j), line });
    i = j;
  }
  return out;
}

interface Scope { routes: string[] }

class Reader {
  private k = 0;
  private protos = new Map<string, Map<string, FieldDecl>>();
  private defs = new Map<string, { tag: string; proto?: string }>();
  constructor(private toks: Tok[], private cat: Catalogue) {}

  private peek(o = 0): Tok | undefined { return this.toks[this.k + o]; }
  private next(): Tok {
    const t = this.toks[this.k++];
    if (!t) throw new Error('ClassicVRML: the file ends too early');
    return t;
  }
  private fail(msg: string, t?: Tok): never { throw new Error(`ClassicVRML line ${(t || this.peek() || this.toks[this.toks.length - 1] || { line: 0 }).line}: ${msg}`); }
  private expect(v: string) { const t = this.next(); if (t.v !== v || t.t === 's') this.fail(`expected "${v}", found "${t.v}"`, t); }
  private word(): string { const t = this.next(); if (t.t !== 'w') this.fail(`expected a name, found "${t.v}"`, t); return t.v; }

  read(): string {
    const head: string[] = [];
    let profile = 'Full';
    while (this.peek() && this.peek()!.t === 'w' && ['PROFILE', 'COMPONENT', 'UNIT', 'META'].includes(this.peek()!.v)) {
      const w = this.word();
      if (w === 'PROFILE') profile = this.word();
      else if (w === 'COMPONENT') { const [name, level] = this.word().split(':'); head.push(`<component name="${esc(name)}" level="${esc(level || '1')}"/>`); }
      else if (w === 'UNIT') { const cat = this.word(), name = this.word(), f = this.word(); head.push(`<unit category="${esc(cat)}" name="${esc(name)}" conversionFactor="${esc(f)}"/>`); }
      else { const a = this.next().v, b = this.next().v; head.push(`<meta name="${esc(a)}" content="${esc(b)}"/>`); }
    }
    const scope: Scope = { routes: [] };
    const body: string[] = [];
    while (this.peek()) body.push(this.statement(scope, 'children'));
    return `<?xml version="1.0" encoding="UTF-8"?>\n<X3D profile="${esc(profile)}" version="4.0"><head>${head.join('')}<meta name="generator" content="x3d.threejs ClassicVRML reader"/></head>\n<Scene>${body.join('')}${scope.routes.join('')}</Scene></X3D>\n`;
  }

  // a statement where nodes may stand: PROTO, EXTERNPROTO, ROUTE, IMPORT, EXPORT or a node
  private statement(scope: Scope, cf: string): string {
    const t = this.peek()!;
    if (t.t === 'w' && STATEMENT.has(t.v)) {
      this.k++;
      switch (t.v) {
        case 'PROTO': return this.proto();
        case 'EXTERNPROTO': return this.externProto();
        case 'ROUTE': scope.routes.push(this.route()); return '';
        case 'IMPORT': {
          const [inl, exp] = this.dotted(this.word());
          let as = exp;
          if (this.peek()?.v === 'AS') { this.k++; as = this.word(); }
          return `<IMPORT inlineDEF="${esc(inl)}" importedDEF="${esc(exp)}" AS="${esc(as)}"/>`;
        }
        default: {
          const local = this.word();
          let as = local;
          if (this.peek()?.v === 'AS') { this.k++; as = this.word(); }
          return `<EXPORT localDEF="${esc(local)}" AS="${esc(as)}"/>`;
        }
      }
    }
    return this.node(cf, scope);
  }

  private dotted(w: string): [string, string] {
    const i = w.indexOf('.');
    if (i <= 0) this.fail(`expected Node.field, found "${w}"`);
    return [w.slice(0, i), w.slice(i + 1)];
  }

  private route(): string {
    const [a, af] = this.dotted(this.word());
    this.expect('TO');
    const [b, bf] = this.dotted(this.word());
    return `<ROUTE fromNode="${esc(a)}" fromField="${esc(af)}" toNode="${esc(b)}" toField="${esc(bf)}"/>`;
  }

  private interfaceDecls(withValues: boolean): { xml: string; decls: Map<string, FieldDecl> } {
    const decls = new Map<string, FieldDecl>();
    let xml = '';
    this.expect('[');
    while (this.peek() && this.peek()!.v !== ']') {
      const a = this.word(), access = ACCESS[a];
      if (!access) this.fail(`expected an access type (field, exposedField, eventIn, eventOut...), found "${a}"`);
      const type = this.word(), name = this.word();
      decls.set(name, { type, access });
      xml += this.fieldXml(name, type, access, withValues && (access === 'initializeOnly' || access === 'inputOutput'), { routes: [] }).xml;
    }
    this.expect(']');
    return { xml, decls };
  }

  // <field> of a PROTO interface, a Script or a shader; with an initial value when the access type has one
  private fieldXml(name: string, type: string, access: string, withValue: boolean, scope: Scope): { xml: string; is?: string } {
    if (this.peek()?.v === 'IS') { this.k++; const pf = this.word(); return { xml: `<field name="${esc(name)}" type="${esc(type)}" accessType="${access}"/>`, is: `<connect nodeField="${esc(name)}" protoField="${esc(pf)}"/>` }; }
    if (!withValue) return { xml: `<field name="${esc(name)}" type="${esc(type)}" accessType="${access}"/>` };
    if (type === 'SFNode' || type === 'MFNode') {
      const nodes = this.nodeValue(type, null, scope);
      return { xml: `<field name="${esc(name)}" type="${esc(type)}" accessType="${access}">${nodes}</field>` };
    }
    const v = this.scalar(type);
    return { xml: `<field name="${esc(name)}" type="${esc(type)}" accessType="${access}" value="${esc(v)}"/>` };
  }

  private proto(): string {
    const name = this.word();
    const { xml, decls } = this.interfaceDecls(true);
    this.protos.set(name, decls);
    this.expect('{');
    const scope: Scope = { routes: [] };
    const body: string[] = [];
    while (this.peek() && this.peek()!.v !== '}') body.push(this.statement(scope, 'children'));
    this.expect('}');
    return `<ProtoDeclare name="${esc(name)}"><ProtoInterface>${xml}</ProtoInterface><ProtoBody>${body.join('')}${scope.routes.join('')}</ProtoBody></ProtoDeclare>`;
  }

  private externProto(): string {
    const name = this.word();
    const { xml, decls } = this.interfaceDecls(false);
    this.protos.set(name, decls);
    const urls = this.mfStrings();
    return `<ExternProtoDeclare name="${esc(name)}" url="${esc(urls)}">${xml}</ExternProtoDeclare>`;
  }

  private mfStrings(): string {
    const list: string[] = [];
    if (this.peek()?.v === '[') {
      this.k++;
      while (this.peek() && this.peek()!.v !== ']') list.push(this.next().v);
      this.expect(']');
    } else list.push(this.next().v);
    return list.map((s) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(' ');
  }

  private fieldType(nodeType: string, field: string, local?: Map<string, FieldDecl>): string | undefined {
    if (local?.has(field)) return local.get(field)!.type;
    const p = this.protos.get(nodeType);
    if (p) { const d = p.get(field) || p.get(field.replace(/^set_/, '')) || p.get(field.replace(/_changed$/, '')); return d?.type; }
    const fs = this.cat.nodes[nodeType]?.fields;
    if (!fs) return undefined;
    const d = fs[field] || fs[field.replace(/^set_/, '')] || fs[field.replace(/_changed$/, '')];
    return d?.[0];
  }

  private isNodeStart(o = 0): boolean {
    const t = this.peek(o);
    if (!t || t.t !== 'w') return false;
    if (t.v === 'DEF' || t.v === 'USE' || t.v === 'NULL') return true;
    return this.peek(o + 1)?.v === '{' && /^[A-Za-z_]/.test(t.v);
  }

  // SFNode / MFNode value: one node, NULL, or a [ list ]
  private nodeValue(type: string, field: string | null, scope: Scope): string {
    const cf = field || 'children';
    if (this.peek()?.v === '[') {
      this.k++;
      let s = '';
      while (this.peek() && this.peek()!.v !== ']') s += this.statement(scope, cf);
      this.expect(']');
      return s;
    }
    if (type === 'SFNode' || this.isNodeStart()) return this.node(cf, scope);
    return '';
  }

  // the text of a non-node value, as the XML encoding writes it
  private scalar(type: string | undefined): string {
    const toks: Tok[] = [];
    if (this.peek()?.v === '[') {
      this.k++;
      while (this.peek() && this.peek()!.v !== ']') toks.push(this.next());
      this.expect(']');
    } else {
      const sf = type ? type.replace(/^MF/, 'SF') : undefined;
      let need = sf ? ARITY[sf] : undefined;
      if (sf === 'SFImage') {   // width height components, then width * height pixels
        const w = this.next(), h = this.next(), c = this.next();
        toks.push(w, h, c);
        need = (parseInt(w.v, 10) || 0) * (parseInt(h.v, 10) || 0);
      }
      if (need !== undefined) for (let i = 0; i < need && this.peek(); i++) toks.push(this.next());
      else {   // unknown type: every value-looking token up to the next field name or brace
        while (this.peek()) {
          const t = this.peek()!;
          if (t.t === 'p') break;
          if (t.t === 'w' && !isNum(t.v) && t.v !== 'TRUE' && t.v !== 'FALSE') break;
          toks.push(this.next());
        }
      }
    }
    const strings = toks.some((t) => t.t === 's');
    if (type === 'SFString' || (!type && strings && toks.length === 1)) return toks.map((t) => t.v).join(' ');
    if (type === 'MFString' || strings) return toks.map((t) => '"' + t.v.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(' ');
    return toks.map((t) => (t.v === 'TRUE' ? 'true' : t.v === 'FALSE' ? 'false' : t.v)).join(' ');
  }

  private node(cf: string, scope: Scope): string {
    let t = this.next();
    let def: string | null = null;
    if (t.v === 'NULL') return '';
    if (t.v === 'USE') {
      const name = this.word(), d = this.defs.get(name);
      if (!d) this.fail(`USE ${name} before its DEF`, t);
      const cfa = this.cfAttr(d.tag === 'ProtoInstance' ? d.proto! : d.tag, cf, d.tag === 'ProtoInstance');
      return d.tag === 'ProtoInstance' ? `<ProtoInstance name="${esc(d.proto!)}" USE="${esc(name)}"${cfa}/>` : `<${d.tag} USE="${esc(name)}"${cfa}/>`;
    }
    if (t.v === 'DEF') { def = this.word(); t = this.next(); }
    if (t.t !== 'w') this.fail(`expected a node type, found "${t.v}"`, t);
    const type = t.v;
    const isProto = this.protos.has(type);
    if (!isProto && !this.cat.nodes[type]) this.fail(`unknown node type "${type}" (no PROTO of that name)`, t);
    if (def) this.defs.set(def, isProto ? { tag: 'ProtoInstance', proto: type } : { tag: type });
    this.expect('{');
    const attrs: string[] = [], kids: string[] = [], iface: string[] = [], connects: string[] = [], local = new Map<string, FieldDecl>();
    const renames = RENAME[type] || {};
    while (this.peek() && this.peek()!.v !== '}') {
      const p = this.peek()!;
      if (p.t === 'w' && STATEMENT.has(p.v)) { const s = this.statement(scope, 'children'); if (s) kids.push(s); continue; }
      const w = this.word();
      if (ACCESS[w] && !isProto && this.peek()!.t === 'w' && /^[SM]F[A-Z]/.test(this.peek()!.v) && this.peek(1)?.t === 'w') {   // Script / shader interface field
        const ftype = this.word(), name = this.word(), access = ACCESS[w];
        local.set(name, { type: ftype, access });
        const r = this.fieldXml(name, ftype, access, access === 'initializeOnly' || access === 'inputOutput', scope);
        iface.push(r.xml);
        if (r.is) connects.push(r.is);
        continue;
      }
      const field = renames[w] || w;
      if (this.peek()?.v === 'IS') { this.k++; connects.push(`<connect nodeField="${esc(field)}" protoField="${esc(this.word())}"/>`); continue; }
      const ftype = this.fieldType(type, field, local) || ((this.isNodeStart() || (this.peek()?.v === '[' && this.isNodeStart(1))) ? 'MFNode' : undefined);
      if (ftype === 'SFNode' || ftype === 'MFNode') {
        const v = this.nodeValue(ftype, field, scope);
        if (isProto) kids.push(`<fieldValue name="${esc(field)}">${v}</fieldValue>`);
        else kids.push(v);
        continue;
      }
      const v = this.scalar(ftype);
      if (isProto) kids.push(`<fieldValue name="${esc(field)}" value="${esc(v)}"/>`);
      else attrs.push(`${field}="${esc(v)}"`);
    }
    this.expect('}');
    const d = def ? ` DEF="${esc(def)}"` : '';
    const cfa = this.cfAttr(type, cf, isProto);
    const is = connects.length ? `<IS>${connects.join('')}</IS>` : '';
    if (isProto) return `<ProtoInstance name="${esc(type)}"${d}${cfa}>${is}${kids.join('')}</ProtoInstance>`;
    const a = attrs.length ? ' ' + attrs.join(' ') : '';
    return `<${type}${d}${a}${cfa}>${is}${iface.join('')}${kids.join('')}</${type}>`;
  }

  private cfAttr(type: string, cf: string, proto: boolean): string {
    const dflt = proto ? 'children' : (this.cat.nodes[type]?.cf || 'children');
    return cf === dflt ? '' : ` containerField="${esc(cf)}"`;
  }
}

/** Convert a ClassicVRML (.x3dv / .wrl) document to X3D XML. Throws an Error naming the line on a syntax error. */
export function classicVrmlToXml(text: string, cat: Catalogue): string {
  return new Reader(tokenize(text), cat).read();
}
