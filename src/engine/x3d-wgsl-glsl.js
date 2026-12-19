// x3d.babylonjs: a WGSL to GLSL ES 3.0 translator for the shaders the x3d.loom Babylon body writes in Babylon's WGSL
// dialect (`uniform x: T;`, `varying v: T;`, `attribute a: T;`, `uniforms.x`, `fragmentInputs.v`, `fragmentOutputs.color`,
// `var tSampler: sampler; var t: texture_3d<f32>;`). It lets the WebGL2 backend draw what the core only wrote for WebGPU:
// above all the generated volume shaders (one program per VolumeData / IsoSurfaceVolumeData / SegmentedVolumeData node,
// built from its render styles), which had no GLSL twin.
//
// It is a real translator, not text substitution: the source is tokenised and parsed, every expression is typed (WGSL `let`
// has no type to copy, GLSL needs one; WGSL compares vectors with `<`, GLSL with lessThan(); WGSL's abstract integer
// literals become floats where GLSL would refuse an int), and the output is printed from the tree. Anything outside the
// subset it knows (structs, arrays, pointers, `continuing`, `#include`) throws, and the caller keeps its fallback.
//
// translate(src, stage) -> GLSL body for Babylon's GLSL ShaderMaterial path (Babylon adds `#version 300 es` and turns
// `attribute` / `varying` / `gl_FragColor` into in / out). stage is 'vertex' or 'fragment'.
(function (G) {
  'use strict';

  /* ---- tokens ------------------------------------------------------------------------------------------------------ */
  const PUNCT = ['->', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '<<', '>>',
    '+', '-', '*', '/', '%', '<', '>', '=', '!', '~', '&', '|', '^', '(', ')', '{', '}', '[', ']', ',', ';', ':', '.', '@'];
  function tokenize(src) {
    const out = [];
    let i = 0;
    const n = src.length;
    while (i < n) {
      const c = src[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '#') {                                                     // a preprocessor line: only harmless ones pass
        let e = src.indexOf('\n', i); if (e < 0) e = n;
        const line = src.slice(i, e).trim();
        if (/^#\s*(include|extension)/.test(line)) throw new Error('unsupported: ' + line);
        out.push({ t: 'pp', v: line }); i = e; continue;
      }
      if (/[A-Za-z_]/.test(c)) {
        let e = i + 1; while (e < n && /[A-Za-z0-9_]/.test(src[e])) e++;
        out.push({ t: 'id', v: src.slice(i, e) }); i = e; continue;
      }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1]))) {
        const m = /^(0[xX][0-9a-fA-F]+[iu]?|(?:[0-9]+\.[0-9]*|\.[0-9]+|[0-9]+)(?:[eE][+-]?[0-9]+)?[fhiu]?)/.exec(src.slice(i));
        if (!m) throw new Error('bad number at ' + i);
        out.push({ t: 'num', v: m[1] }); i += m[1].length; continue;
      }
      const p = PUNCT.find((q) => src.startsWith(q, i));
      if (!p) throw new Error(`unexpected "${c}"`);
      out.push({ t: 'p', v: p }); i += p.length;
    }
    out.push({ t: 'eof', v: '' });
    return out;
  }

  /* ---- types ------------------------------------------------------------------------------------------------------- */
  // a type is { k: 'f'|'i'|'u'|'b'|'af'|'ai', n: 1..4 } (scalar n = 1), { mat: c, rows: r }, { tex: '2d'|'3d'|'cube' },
  // { sampler: true } or { void: true }. 'af' / 'ai' are WGSL's abstract float / int literals.
  const S = (k, n = 1) => ({ k, n });
  const VOID = { void: true };
  const isNum = (t) => t && t.k !== undefined;
  const concrete = (t) => (t && t.k === 'af' ? S('f', t.n) : t && t.k === 'ai' ? S('i', t.n) : t);
  const isFloatish = (t) => t && (t.k === 'f' || t.k === 'af');
  function unify(a, b) {                                     // the scalar kind two operands meet at
    if (!isNum(a) || !isNum(b)) return null;
    const ka = a.k, kb = b.k;
    if (ka === kb) return ka;
    if (ka === 'ai') return kb === 'af' ? 'af' : kb;
    if (kb === 'ai') return ka === 'af' ? 'af' : ka;
    if (ka === 'af') return kb === 'f' ? 'f' : kb === 'i' || kb === 'u' ? kb : 'f';
    if (kb === 'af') return ka;
    return ka;
  }
  const VEC = { vec2f: S('f', 2), vec3f: S('f', 3), vec4f: S('f', 4), vec2i: S('i', 2), vec3i: S('i', 3), vec4i: S('i', 4),
    vec2u: S('u', 2), vec3u: S('u', 3), vec4u: S('u', 4), f32: S('f'), i32: S('i'), u32: S('u'), bool: S('b'), f16: S('f') };
  function parseTypeName(name, gen) {                        // gen: inner type for vec3<f32> and texture_3d<f32>
    if (VEC[name]) return VEC[name];
    let m = /^vec([234])$/.exec(name);
    if (m) { if (!gen || !isNum(gen)) throw new Error('vector without element type'); return S(gen.k, +m[1]); }
    m = /^vec([234])h$/.exec(name); if (m) return S('f', +m[1]);
    m = /^mat([234])x([234])([fh])?$/.exec(name);
    if (m) return { mat: +m[1], rows: +m[2] };
    if (name === 'texture_2d') return { tex: '2d' };
    if (name === 'texture_3d') return { tex: '3d' };
    if (name === 'texture_cube') return { tex: 'cube' };
    if (name === 'sampler') return { sampler: true };
    return null;
  }
  const TYPE_WORDS = /^(vec[234][fiuh]?|mat[234]x[234][fh]?|f32|i32|u32|f16|bool|texture_2d|texture_3d|texture_cube|sampler)$/;
  function glslType(t) {
    if (t.void) return 'void';
    if (t.mat) return t.mat === t.rows ? `mat${t.mat}` : `mat${t.mat}x${t.rows}`;
    if (t.tex) return t.tex === '3d' ? 'highp sampler3D' : t.tex === 'cube' ? 'samplerCube' : 'sampler2D';
    const c = concrete(t);
    if (c.n === 1) return { f: 'float', i: 'int', u: 'uint', b: 'bool' }[c.k];
    return ({ f: '', i: 'i', u: 'u', b: 'b' }[c.k]) + 'vec' + c.n;
  }

  /* ---- parser ------------------------------------------------------------------------------------------------------ */
  function parse(tokens) {
    let p = 0;
    const peek = (o = 0) => tokens[p + o];
    const next = () => tokens[p++];
    const is = (v, o = 0) => { const t = tokens[p + o]; return t && (t.t === 'p' || t.t === 'id') && t.v === v; };
    const eat = (v) => { if (is(v)) { p++; return true; } return false; };
    const want = (v) => { if (!eat(v)) throw new Error(`expected "${v}" near "${peek().v}"`); };
    const ident = () => { const t = next(); if (t.t !== 'id') throw new Error('expected a name near "' + t.v + '"'); return t.v; };

    function type() {
      const name = ident();
      let gen = null;
      if (eat('<')) { gen = type(); if (eat(',')) type(); want('>'); }  // texture_2d<f32>, vec3<f32>, array<...> refused below
      const t = parseTypeName(name, gen);
      if (!t) throw new Error('unsupported type ' + name);
      return t;
    }
    function attrs() { const a = []; while (eat('@')) { a.push(ident()); if (eat('(')) { let d = 1; while (d) { const t = next(); if (t.v === '(') d++; else if (t.v === ')') d--; else if (t.t === 'eof') throw new Error('eof'); } } } return a; }

    // expressions, by precedence
    const BIN = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
    function expr(level = 0) {
      if (level === BIN.length) return unary();
      let l = expr(level + 1);
      for (;;) {
        const t = peek();
        if (t.t === 'p' && BIN[level].includes(t.v)) { p++; const r = expr(level + 1); l = { e: 'bin', op: t.v, l, r }; } else break;
      }
      return l;
    }
    function unary() {
      const t = peek();
      if (t.t === 'p' && (t.v === '-' || t.v === '!' || t.v === '~')) { p++; return { e: 'un', op: t.v, x: unary() }; }
      if (t.t === 'p' && (t.v === '&' || t.v === '*')) throw new Error('pointers are not supported');
      return postfix(primary());
    }
    function postfix(x) {
      for (;;) {
        if (eat('.')) { x = { e: 'mem', x, name: ident() }; continue; }
        if (eat('[')) { const i = expr(); want(']'); x = { e: 'idx', x, i }; continue; }
        return x;
      }
    }
    function args() { const a = []; want('('); if (!eat(')')) { do { a.push(expr()); } while (eat(',')); want(')'); } return a; }
    function primary() {
      const t = next();
      if (t.t === 'num') return { e: 'num', v: t.v };
      if (t.t === 'p' && t.v === '(') { const x = expr(); want(')'); return { e: 'par', x }; }
      if (t.t === 'id') {
        if (t.v === 'true' || t.v === 'false') return { e: 'bool', v: t.v };
        if (TYPE_WORDS.test(t.v)) {                                      // a constructor or conversion
          let gen = null;
          if (is('<')) { p++; gen = type(); want('>'); }
          if (/^vec[234]$/.test(t.v) && !gen) return { e: 'ctor', ty: null, base: t.v, a: args() };  // vec3(x): type from args
          const ty = parseTypeName(t.v, gen);
          if (!ty || ty.tex || ty.sampler) throw new Error('unsupported constructor ' + t.v);
          return { e: 'ctor', ty, a: args() };
        }
        if (t.v === 'array' || t.v === 'bitcast' || t.v === 'ptr') throw new Error('unsupported: ' + t.v);
        if (is('(')) return { e: 'call', f: t.v, a: args() };
        return { e: 'id', v: t.v };
      }
      throw new Error(`unexpected "${t.v}"`);
    }

    // statements
    function block() { want('{'); const b = []; while (!eat('}')) b.push(stmt()); return { s: 'block', b }; }
    function declOrAssign(inFor) {
      if (is('let') || is('var') || is('const')) {
        const kind = next().v;
        if (kind === 'var' && is('<')) throw new Error('address spaces are not supported');
        const name = ident();
        let ty = null;
        if (eat(':')) ty = type();
        let init = null;
        if (eat('=')) init = expr();
        return { s: 'decl', kind, name, ty, init };
      }
      const lhs = postfix(primary());
      const t = peek();
      if (t.t === 'p' && ['=', '+=', '-=', '*=', '/=', '%='].includes(t.v)) { p++; return { s: 'assign', op: t.v, lhs, rhs: expr() }; }
      if (t.t === 'p' && (t.v === '++' || t.v === '--')) { p++; return { s: 'inc', op: t.v, lhs }; }
      if (lhs.e === 'call') return { s: 'expr', x: lhs };
      if (inFor) throw new Error('bad for clause');
      throw new Error('a statement that does nothing near "' + t.v + '"');
    }
    function stmt() {
      if (peek().t === 'pp') return { s: 'pp', v: next().v };
      if (is('{')) return block();
      if (eat(';')) return { s: 'empty' };
      if (eat('if')) {
        const c = expr(); const then = block();
        let els = null;
        if (eat('else')) els = is('if') ? { s: 'block', b: [stmt()] } : block();
        return { s: 'if', c, then, els };
      }
      if (eat('loop')) {
        want('{'); const b = [];
        while (!eat('}')) { if (is('continuing')) throw new Error('continuing is not supported'); b.push(stmt()); }
        return { s: 'loop', body: { s: 'block', b } };
      }
      if (eat('while')) { const c = expr(); return { s: 'while', c, body: block() }; }
      if (eat('for')) {
        want('(');
        const init = is(';') ? null : declOrAssign(true); want(';');
        const c = is(';') ? null : expr(); want(';');
        const upd = is(')') ? null : declOrAssign(true); want(')');
        return { s: 'for', init, c, upd, body: block() };
      }
      if (eat('switch')) {
        const x = expr(); want('{'); const cases = [];
        while (!eat('}')) {
          if (eat('default')) { eat(':'); cases.push({ def: true, sel: [], body: block() }); continue; }
          want('case'); const sel = []; let def = false;
          do { if (eat('default')) def = true; else sel.push(expr()); } while (eat(','));
          eat(':'); cases.push({ def, sel, body: block() });
        }
        return { s: 'switch', x, cases };
      }
      if (eat('break')) { if (is('if')) throw new Error('break if is not supported'); want(';'); return { s: 'break' }; }
      if (eat('continue')) { want(';'); return { s: 'continue' }; }
      if (eat('discard')) { want(';'); return { s: 'discard' }; }
      if (eat('return')) { const x = is(';') ? null : expr(); want(';'); return { s: 'return', x }; }
      const s = declOrAssign(false); want(';'); return s;
    }

    // top level
    const prog = { globals: [], fns: [], pp: [] };
    while (peek().t !== 'eof') {
      if (peek().t === 'pp') { prog.globals.push({ g: 'pp', v: next().v }); continue; }
      const a = attrs();
      if (is('struct') || is('alias') || is('enable') || is('requires') || is('override')) throw new Error('unsupported: ' + peek().v);
      if (eat('fn')) {
        const name = ident(); want('(');
        const params = [];
        if (!eat(')')) { do { attrs(); const pn = ident(); want(':'); const pt = /Inputs$/.test(peek().v) ? (next(), { io: true }) : type(); params.push({ name: pn, ty: pt }); } while (eat(',')); want(')'); }
        let ret = VOID;
        if (eat('->')) { attrs(); ret = /Outputs$|Inputs$/.test(peek().v) ? (next(), VOID) : type(); }
        prog.fns.push({ name, params, ret, body: block(), stage: a.includes('fragment') ? 'fragment' : a.includes('vertex') ? 'vertex' : null });
        continue;
      }
      const kw = next();
      if (kw.t !== 'id' || !['uniform', 'varying', 'attribute', 'var', 'const', 'let'].includes(kw.v)) throw new Error(`unexpected "${kw.v}" at top level`);
      if (kw.v === 'var' && is('<')) throw new Error('address spaces are not supported');
      const name = ident();
      let ty = null; if (eat(':')) ty = type();
      let init = null; if (eat('=')) init = expr();
      want(';');
      prog.globals.push({ g: kw.v, name, ty, init, flat: a.includes('interpolate') });
    }
    return prog;
  }

  /* ---- printer with types ------------------------------------------------------------------------------------------ */
  const RESERVED = new Set(('attribute const uniform varying layout centroid flat smooth noperspective patch sample subroutine in out inout ' +
    'invariant precise precision highp mediump lowp input output common partition active asm class union enum typedef template this ' +
    'resource goto inline noinline public static extern external interface long short double half fixed unsigned superp filter ' +
    'sizeof cast namespace using buffer shared coherent volatile restrict readonly writeonly texture lessThan greaterThan equal notEqual ' +
    'not mod mix float int uint void vec2 vec3 vec4 ivec2 ivec3 ivec4 uvec2 uvec3 uvec4 bvec2 bvec3 bvec4 mat2 mat3 mat4 ' +
    'sampler2D sampler3D samplerCube texelFetch textureLod textureSize dFdx dFdy inversesqrt trunc atan').split(/\s+/));
  const SWZ = /^[xyzw]{1,4}$|^[rgba]{1,4}$/;
  const SAME = new Set(['abs', 'min', 'max', 'clamp', 'floor', 'ceil', 'round', 'fract', 'sign', 'sqrt', 'inverseSqrt', 'exp', 'exp2', 'log', 'log2',
    'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'pow', 'normalize', 'reflect', 'trunc', 'radians', 'degrees', 'saturate',
    'mix', 'atan2', 'fma', 'dpdx', 'dpdy', 'fwidth', 'refract', 'faceForward']);
  const RENAME = { inverseSqrt: 'inversesqrt', atan2: 'atan', dpdx: 'dFdx', dpdy: 'dFdy' };

  function print(prog, stage) {
    const fnSig = new Map(prog.fns.map((f) => [f.name, f]));
    const globals = new Map();                     // name -> { ty, kind }
    const scopes = [];
    const lookup = (n) => { for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i].has(n)) return scopes[i].get(n); return globals.get(n); };
    const nm = (n) => (RESERVED.has(n) || n.startsWith('gl_') ? n + '_x' : n);
    const declName = (n) => { if (RESERVED.has(n) || n.startsWith('gl_')) throw new Error(`"${n}" is reserved in GLSL and is bound by name`); return n; };

    function lit(v, wantK) {                       // a number, printed for the scalar kind it is used as
      let s = v, k;
      if (/^0[xX]/.test(s)) { k = s.endsWith('u') ? 'u' : 'i'; s = s.replace(/[iu]$/, ''); s = String(parseInt(s, 16)); if (k === 'u') s += 'u'; return { s, t: S(k) }; }
      if (/[fh]$/.test(s)) { s = s.slice(0, -1); k = 'f'; }
      else if (s.endsWith('u')) { return { s, t: S('u') }; }
      else if (s.endsWith('i')) { return { s: s.slice(0, -1), t: S('i') }; }
      else k = /[.eE]/.test(s) ? 'af' : 'ai';
      if (k === 'ai') {
        if (wantK === 'f' || wantK === 'af') return { s: s + '.0', t: S('f') };
        if (wantK === 'u') return { s: s + 'u', t: S('u') };
        return { s, t: S('ai') };
      }
      if (!/[.eE]/.test(s)) s += '.0';
      if (/^\./.test(s)) s = '0' + s;
      if (/\.([eE]|$)/.test(s)) s = s.replace('.', '.0');
      return { s, t: S(k === 'f' ? 'f' : 'af') };
    }

    // ex(node, wantK) -> { s, t }; wantK is the scalar kind the context expects ('f', 'i', 'u') or undefined
    function ex(x, wantK) {
      switch (x.e) {
        case 'num': return lit(x.v, wantK);
        case 'bool': return { s: x.v, t: S('b') };
        case 'par': { const r = ex(x.x, wantK); return { s: `(${r.s})`, t: r.t }; }
        case 'un': {
          const r = ex(x.x, wantK);
          if (x.op === '!' && r.t.n > 1) return { s: `not(${r.s})`, t: r.t };
          return { s: `(${x.op}${r.s})`, t: r.t };
        }
        case 'id': {
          const v = lookup(x.v);
          if (!v) throw new Error('unknown name ' + x.v);
          return { s: v.glsl || nm(x.v), t: v.ty };
        }
        case 'mem': {
          if (x.x.e === 'id' && ['uniforms', 'fragmentInputs', 'fragmentOutputs', 'vertexInputs', 'vertexOutputs', 'input'].includes(x.x.v) && !lookup(x.x.v)) {
            const root = x.x.v, f = x.name;
            if (root === 'fragmentOutputs') { if (f === 'color') return { s: 'gl_FragColor', t: S('f', 4) }; if (f === 'fragDepth') return { s: 'gl_FragDepth', t: S('f') }; throw new Error('unsupported output ' + f); }
            if (root === 'vertexOutputs' && f === 'position') return { s: 'gl_Position', t: S('f', 4) };
            if ((root === 'fragmentInputs' || root === 'input') && stage === 'fragment') {
              if (f === 'frontFacing') return { s: 'gl_FrontFacing', t: S('b') };
              if (f === 'position') return { s: 'gl_FragCoord', t: S('f', 4) };
            }
            const g = globals.get(f);
            if (!g) throw new Error(`unknown ${root}.${f}`);
            return { s: f, t: g.ty };
          }
          const b = ex(x.x);
          if (b.t.mat) throw new Error('matrix members are not supported');
          if (!SWZ.test(x.name)) throw new Error('unknown member ' + x.name);
          return { s: `${b.s}.${x.name}`, t: S(concrete(b.t).k, x.name.length) };
        }
        case 'idx': {
          const b = ex(x.x), i = ex(x.i, 'i');
          const t = b.t.mat ? S('f', b.t.rows) : S(concrete(b.t).k);
          return { s: `${b.s}[${i.s}]`, t };
        }
        case 'ctor': {
          if (!x.ty) {                                                    // vec3(x, ...): element type from the arguments
            const a0 = x.a.map((a) => ex(a));
            const k = a0.reduce((k, r) => (k ? unify(S(k), r.t) : concrete(r.t).k), null) || 'f';
            x.ty = S(concrete(S(k)).k, +x.base[3]);
          }
          const ty = x.ty;
          const wk = ty.mat ? 'f' : ty.k;
          const a = x.a.map((y) => ex(y, wk === 'b' ? undefined : wk).s);
          return { s: `${glslType(ty)}(${a.join(', ')})`, t: ty };
        }
        case 'call': return call(x, wantK);
        case 'bin': return bin(x, wantK);
      }
      throw new Error('unknown expression');
    }
    function kindOf(xs) {                          // the scalar kind a set of arguments meets at (for generic builtins)
      let k = null;
      for (const r of xs) { if (!isNum(r.t)) continue; k = k ? unify(S(k), r.t) : r.t.k; }
      return k;
    }
    function call(x, wantK) {
      const f = x.f;
      const user = fnSig.get(f);
      if (user) {
        if (user.params.length !== x.a.length) throw new Error(`${f}: ${x.a.length} arguments for ${user.params.length}`);
        const a = x.a.map((y, i) => ex(y, user.params[i].ty.k).s);
        return { s: `${nm(f)}(${a.join(', ')})`, t: user.ret };
      }
      if (f === 'textureSampleLevel' || f === 'textureSample' || f === 'textureSampleBias') {
        const t = ex(x.a[0]), c = ex(x.a[2], 'f');
        if (f === 'textureSample') return { s: `texture(${t.s}, ${c.s})`, t: S('f', 4) };
        const l = ex(x.a[3], 'f');
        return { s: f === 'textureSampleLevel' ? `textureLod(${t.s}, ${c.s}, ${l.s})` : `texture(${t.s}, ${c.s}, ${l.s})`, t: S('f', 4) };
      }
      if (f === 'textureDimensions') {
        const t = ex(x.a[0]);
        const n = t.t.tex === '3d' ? 3 : 2;
        return { s: `textureSize(${t.s}, ${x.a[1] ? ex(x.a[1], 'i').s : '0'})`, t: S('i', n) };
      }
      if (f === 'textureLoad') {
        const t = ex(x.a[0]), c = ex(x.a[1], 'i'), l = x.a[2] ? ex(x.a[2], 'i').s : '0';
        const n = t.t.tex === '3d' ? 3 : 2;
        return { s: `texelFetch(${t.s}, ivec${n}(${c.s}), int(${l}))`, t: S('f', 4) };
      }
      const pre = x.a.map((y) => ex(y));                                // a first pass for types
      if (f === 'select') {
        const k = kindOf([pre[0], pre[1]]);
        const fa = ex(x.a[0], k), tr = ex(x.a[1], k), c = ex(x.a[2]);
        const t = fa.t.n >= tr.t.n ? fa.t : tr.t;
        if (c.t.n > 1) return { s: `mix(${fa.s}, ${tr.s}, ${c.s})`, t };
        return { s: `((${c.s}) ? (${tr.s}) : (${fa.s}))`, t };
      }
      if (f === 'any' || f === 'all') { const a = ex(x.a[0]); return { s: a.t.n > 1 ? `${f}(${a.s})` : a.s, t: S('b') }; }
      if (f === 'length' || f === 'distance' || f === 'dot' || f === 'determinant') {
        const a = x.a.map((y) => ex(y, 'f').s); return { s: `${f}(${a.join(', ')})`, t: S('f') };
      }
      if (f === 'cross') { const a = x.a.map((y) => ex(y, 'f').s); return { s: `cross(${a.join(', ')})`, t: S('f', 3) }; }
      if (f === 'step' || f === 'smoothstep') {
        const k = kindOf(pre) || 'f';
        const a = x.a.map((y) => ex(y, k === 'ai' || k === 'af' ? 'f' : k).s);
        const t = pre[pre.length - 1].t.n >= pre[0].t.n ? pre[pre.length - 1].t : pre[0].t;
        return { s: `${f}(${a.join(', ')})`, t: S('f', t.n) };
      }
      if (SAME.has(f)) {
        let k = kindOf(pre) || 'f';
        if (k === 'ai' && wantK) k = wantK;
        const floatOnly = !['abs', 'min', 'max', 'clamp', 'sign'].includes(f);
        if (floatOnly || k === 'af') k = 'f';
        const a = x.a.map((y) => ex(y, k).s);
        const n = Math.max(...pre.map((r) => (isNum(r.t) ? r.t.n : 1)));
        const t = S(k, f === 'mix' ? Math.max(pre[0].t.n, pre[1].t.n) : n);
        if (f === 'saturate') return { s: `clamp(${a[0]}, 0.0, 1.0)`, t };
        if (f === 'fma') return { s: `((${a[0]}) * (${a[1]}) + (${a[2]}))`, t };
        return { s: `${RENAME[f] || f}(${a.join(', ')})`, t };
      }
      throw new Error('unsupported builtin ' + f);
    }
    const REL = { '<': 'lessThan', '>': 'greaterThan', '<=': 'lessThanEqual', '>=': 'greaterThanEqual', '==': 'equal', '!=': 'notEqual' };
    function bin(x, wantK) {
      const op = x.op;
      if (op === '&&' || op === '||') { const l = ex(x.l), r = ex(x.r); return { s: `(${l.s} ${op} ${r.s})`, t: S('b') }; }
      const l0 = ex(x.l), r0 = ex(x.r);
      let k = unify(l0.t, r0.t);
      if ((k === 'ai' || k === 'af') && wantK && !REL[op]) k = k === 'af' && wantK !== 'f' ? 'f' : wantK;
      const l = ex(x.l, k), r = ex(x.r, k);
      if (REL[op]) {
        const n = Math.max(l.t.n || 1, r.t.n || 1);
        if (n > 1) return { s: `${REL[op]}(${l.s}, ${r.s})`, t: S('b', n) };
        return { s: `(${l.s} ${op} ${r.s})`, t: S('b') };
      }
      let t;
      if (l.t.mat && r.t.mat) t = r.t;
      else if (l.t.mat) t = S('f', l.t.rows);
      else if (r.t.mat) t = S('f', r.t.mat);
      else t = S(k || concrete(l.t).k, Math.max(l.t.n, r.t.n));
      if (op === '%' && isFloatish(t)) {
        // WGSL's float % truncates (like C's fmod); GLSL's mod() floors, which differs for negative operands
        return { s: `(${l.s} - ${r.s} * trunc(${l.s} / ${r.s}))`, t };
      }
      return { s: `(${l.s} ${op} ${r.s})`, t };
    }

    // statements
    const out = [];
    let ind = '';
    const line = (s) => out.push(ind + s);
    // WGSL reads uniforms and stage inputs through uniforms.x / fragmentInputs.x, so a local may share their names;
    // in GLSL it would shadow them. Such locals get a suffix.
    function declare(name, ty) { scopes[scopes.length - 1].set(name, { ty, glsl: globals.has(name) ? name + '_l' : nm(name) }); }
    const local = (name) => lookup(name).glsl;
    function decl(s) {
      let ty = s.ty, init = null;
      if (s.init) { const r = ex(s.init, ty ? ty.k : undefined); init = r.s; if (!ty) ty = concrete(r.t); }
      if (!ty) throw new Error(`${s.name} has no type`);
      if (ty.void) throw new Error(`${s.name} holds a void call`);
      declare(s.name, ty);
      return `${glslType(ty)} ${local(s.name)}${init != null ? ' = ' + init : ''}`;
    }
    function assign(s) {
      if (s.s === 'decl') return decl(s);
      if (s.s === 'inc') return `${ex(s.lhs).s}${s.op}`;
      if (s.s === 'expr') return ex(s.x).s;
      const l = ex(s.lhs);
      const r = ex(s.rhs, concrete(l.t).k);
      if (s.op === '%=' && isFloatish(l.t)) return `${l.s} = ${l.s} - ${r.s} * trunc(${l.s} / ${r.s})`;
      return `${l.s} ${s.op} ${r.s}`;
    }
    function body(b) { scopes.push(new Map()); for (const s of b.b) st(s); scopes.pop(); }
    function st(s) {
      switch (s.s) {
        case 'pp': out.push(s.v); return;
        case 'empty': return;
        case 'block': line('{'); ind += '  '; body(s); ind = ind.slice(2); line('}'); return;
        case 'decl': case 'assign': case 'inc': case 'expr': line(assign(s) + ';'); return;
        case 'if': {
          const c = ex(s.c);
          line(`if (${c.s}) {`); ind += '  '; body(s.then); ind = ind.slice(2);
          if (s.els) { line('} else {'); ind += '  '; body(s.els); ind = ind.slice(2); }
          line('}'); return;
        }
        case 'loop': line('for (;;) {'); ind += '  '; body(s.body); ind = ind.slice(2); line('}'); return;
        case 'while': line(`while (${ex(s.c).s}) {`); ind += '  '; body(s.body); ind = ind.slice(2); line('}'); return;
        case 'for': {
          scopes.push(new Map());
          const i = s.init ? assign(s.init) : '', c = s.c ? ex(s.c).s : '', u = s.upd ? assign(s.upd) : '';
          line(`for (${i}; ${c}; ${u}) {`); ind += '  '; body(s.body); ind = ind.slice(2); line('}');
          scopes.pop(); return;
        }
        case 'switch': {
          const x = ex(s.x);
          line(`switch (${x.s}) {`); ind += '  ';
          for (const c of s.cases) {
            const labels = c.sel.map((e) => `case ${ex(e, concrete(x.t).k).s}:`);
            if (c.def) labels.push('default:');
            line(labels.join(' ') + ' {'); ind += '  '; body(c.body); ind = ind.slice(2); line('}');
            line('  break;');                                           // WGSL cases never fall through
          }
          ind = ind.slice(2); line('}'); return;
        }
        case 'break': line('break;'); return;
        case 'continue': line('continue;'); return;
        case 'discard': line('discard;'); return;
        case 'return': line(s.x ? `return ${ex(s.x, fnRet && fnRet.k).s};` : 'return;'); return;
      }
      throw new Error('unknown statement ' + s.s);
    }

    // globals
    const head = ['precision highp float;', 'precision highp int;', 'precision highp sampler3D;'];
    for (const g of prog.globals) {
      if (g.g === 'pp') { head.push(g.v); continue; }
      if (g.ty && g.ty.sampler) { globals.set(g.name, { ty: g.ty, glsl: '/*sampler*/' }); continue; }   // GLSL samplers carry their own state
      if (g.g === 'var' && g.ty && g.ty.tex) { globals.set(g.name, { ty: g.ty }); head.push(`uniform ${glslType(g.ty)} ${declName(g.name)};`); continue; }
      if (g.g === 'uniform') { globals.set(g.name, { ty: g.ty }); head.push(`uniform ${glslType(g.ty)} ${declName(g.name)};`); continue; }
      if (g.g === 'varying') {
        globals.set(g.name, { ty: g.ty });
        head.push(`${g.flat || g.ty.k === 'i' || g.ty.k === 'u' ? 'flat ' : ''}varying ${glslType(g.ty)} ${declName(g.name)};`); continue;
      }
      if (g.g === 'attribute') { globals.set(g.name, { ty: g.ty }); head.push(`attribute ${glslType(g.ty)} ${declName(g.name)};`); continue; }
      if (g.g === 'const' || g.g === 'let') {
        const r = ex(g.init, g.ty ? g.ty.k : undefined); const ty = g.ty || concrete(r.t);
        globals.set(g.name, { ty }); head.push(`const ${glslType(ty)} ${nm(g.name)} = ${r.s};`); continue;
      }
      throw new Error(`a module-scope "var" (${g.name}) is not supported`);
    }
    // prototypes first: WGSL lets a function call one defined further down, GLSL does not
    const user = prog.fns.filter((f) => !f.stage);
    const pname = (n) => (globals.has(n) ? n + '_l' : nm(n));
    const sig = (f) => `${glslType(f.ret)} ${nm(f.name)}(${f.params.map((p) => `${glslType(p.ty)} ${pname(p.name)}`).join(', ')})`;
    for (const f of user) head.push(sig(f) + ';');
    let fnRet = null;
    for (const f of prog.fns) {
      if (f.stage && f.stage !== stage) continue;
      fnRet = f.ret;
      out.push(f.stage ? 'void main(void) {' : sig(f) + ' {');
      ind = '  ';
      scopes.push(new Map());
      for (const p of f.params) if (!p.ty.io) declare(p.name, p.ty);
      body(f.body);
      scopes.pop();
      ind = '';
      out.push('}');
    }
    if (!prog.fns.some((f) => f.stage === stage)) throw new Error('no @' + stage + ' entry point');
    return head.join('\n') + '\n' + out.join('\n') + '\n';
  }

  function translate(src, stage) {
    if (stage !== 'vertex' && stage !== 'fragment') throw new Error('stage must be vertex or fragment');
    return print(parse(tokenize(String(src))), stage);
  }

  const api = { translate, tokenize, parse };
  G.X3DWgslToGlsl = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
