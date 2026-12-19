// Geometry helpers (vector/matrix maths, surface nets, tube sweep, normals) taken from x3d.scivis lux.js. MIT.
/* eslint-disable */
(function (root) {
'use strict';
const V = { sub: (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]], add: (a, b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]], mul: (a, s) => [a[0]*s, a[1]*s, a[2]*s],
  dot: (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2], cross: (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]), norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; }, mix: (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t] };
const M = {
  mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k*4+r]*b[c*4+k]; o[c*4+r] = s; } return o; },
  look(e, t, u) { const z = V.norm(V.sub(e, t)), x = V.norm(V.cross(u, z)), y = V.cross(z, x); return new Float32Array([x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -V.dot(x,e),-V.dot(y,e),-V.dot(z,e),1]); },
  ortho(r, n, f) { return new Float32Array([1/r,0,0,0, 0,1/r,0,0, 0,0,-2/(f-n),0, 0,0,-(f+n)/(f-n),1]); },
  persp(fy, asp, n, f) { const t = 1/Math.tan(fy/2); return new Float32Array([t/asp,0,0,0, 0,t,0,0, 0,0,-(f+n)/(f-n),-1, 0,0,-2*f*n/(f-n),0]); },
  inv(m) { const [a,b,c,d,e,f,g,h,i,j,k,l,n,o,p,q] = m, A=a*f-b*e,B=a*g-c*e,C=a*h-d*e,D=b*g-c*f,E=b*h-d*f,F=c*h-d*g,G=i*o-j*n,H=i*p-k*n,I=i*q-l*n,J=j*p-k*o,K=j*q-l*o,L=k*q-l*p; let t=A*L-B*K+C*J+D*I-E*H+F*G; t=1/t;
    return new Float32Array([(f*L-g*K+h*J)*t,(c*K-b*L-d*J)*t,(o*F-p*E+q*D)*t,(k*E-j*F-l*D)*t,(g*I-e*L-h*H)*t,(a*L-c*I+d*H)*t,(p*C-n*F-q*B)*t,(i*F-k*C+l*B)*t,(e*K-f*I+h*G)*t,(b*I-a*K-d*G)*t,(n*E-o*C+q*A)*t,(j*C-i*E-l*A)*t,(f*H-e*J-g*G)*t,(a*J-b*H+c*G)*t,(o*B-n*D-p*A)*t,(i*D-j*B+k*A)*t]); }
};

/* ---------- geometry helpers ---------- */
// naive surface nets over a scalar grid: smooth, watertight where the grid is; normals from the field gradient
function surfaceNets(g, n, level, toWorld, colorAt) {
  const [nx, ny, nz] = n, id = new Int32Array(nx*ny*nz).fill(-1), pos = [], nor = [], col = [], idx = [], at = (x, y, z) => g[(z*ny+y)*nx+x];
  const samp = (x, y, z) => { x=Math.max(0,Math.min(nx-1.001,x)); y=Math.max(0,Math.min(ny-1.001,y)); z=Math.max(0,Math.min(nz-1.001,z)); const i=x|0,j=y|0,k=z|0,a=x-i,b=y-j,c=z-k;
    return (1-c)*((1-b)*((1-a)*at(i,j,k)+a*at(i+1,j,k))+b*((1-a)*at(i,j+1,k)+a*at(i+1,j+1,k)))+c*((1-b)*((1-a)*at(i,j,k+1)+a*at(i+1,j,k+1))+b*((1-a)*at(i,j+1,k+1)+a*at(i+1,j+1,k+1))); };
  const E = [[0,1],[0,2],[0,4],[1,3],[1,5],[2,3],[2,6],[3,7],[4,5],[4,6],[5,7],[6,7]], v = new Float64Array(8);
  for (let z = 0; z < nz-1; z++) for (let y = 0; y < ny-1; y++) for (let x = 0; x < nx-1; x++) {
    let mask = 0; for (let c = 0; c < 8; c++) { v[c] = at(x+(c&1), y+(c>>1&1), z+(c>>2)) - level; if (v[c] > 0) mask |= 1<<c; }
    if (mask === 0 || mask === 255) continue;
    let px=0, py=0, pz=0, m=0;
    for (const [a, b] of E) { if (((mask>>a)&1) === ((mask>>b)&1)) continue; const t = v[a]/(v[a]-v[b]); px += (a&1)+t*((b&1)-(a&1)); py += (a>>1&1)+t*((b>>1&1)-(a>>1&1)); pz += (a>>2)+t*((b>>2)-(a>>2)); m++; }
    px = x+px/m; py = y+py/m; pz = z+pz/m;
    const h = .75, gx = samp(px-h,py,pz)-samp(px+h,py,pz), gy = samp(px,py-h,pz)-samp(px,py+h,pz), gz = samp(px,py,pz-h)-samp(px,py,pz+h);
    id[(z*ny+y)*nx+x] = pos.length/3; const w = toWorld(px, py, pz), e = toWorld.normal ? toWorld.normal(gx, gy, gz) : [gx, gy, gz], l = V.norm(e);
    pos.push(w[0], w[1], w[2]); nor.push(l[0], l[1], l[2]); if (colorAt) { const c = colorAt(px, py, pz); col.push(c[0], c[1], c[2]); }
  }
  const I = (x, y, z) => id[(z*ny+y)*nx+x], quad = (a, b, c, d, f) => { if (a<0||b<0||c<0||d<0) return; f ? idx.push(a,b,c,a,c,d) : idx.push(a,c,b,a,d,c); };
  for (let z = 1; z < nz-1; z++) for (let y = 1; y < ny-1; y++) for (let x = 1; x < nx-1; x++) {
    const s = at(x,y,z) > level;
    if (s !== (at(x+1,y,z) > level)) quad(I(x,y-1,z-1), I(x,y,z-1), I(x,y,z), I(x,y-1,z), s);
    if (s !== (at(x,y+1,z) > level)) quad(I(x-1,y,z-1), I(x-1,y,z), I(x,y,z), I(x,y,z-1), s);
    if (s !== (at(x,y,z+1) > level)) quad(I(x-1,y-1,z), I(x,y-1,z), I(x,y,z), I(x-1,y,z), s);
  }
  return { pos, nor, col: colorAt ? col : null, idx };
}
// sweep a circle along a spine (parallel transport, closed if the ends meet)
function tube(sp, r, sides, cols) {
  const n = sp.length, closed = V.len(V.sub(sp[0], sp[n-1])) < 1e-6 * (1 + V.len(sp[0])), pos = [], nor = [], col = [], idx = []; let N = null, arc = 0; const rings = [], T = [];
  for (let i = 0; i < n; i++) { const a = i ? sp[i-1] : closed ? sp[n-2] : sp[0], b = i < n-1 ? sp[i+1] : closed ? sp[1] : sp[n-1]; T.push(V.norm(V.sub(b, a))); }
  for (let i = 0; i < n; i++) { const t = T[i]; if (!N) N = V.norm(V.cross(t, Math.abs(t[1]) < .9 ? [0,1,0] : [1,0,0])); N = V.norm(V.sub(N, V.mul(t, V.dot(N, t)))); rings.push(N); }
  let tw = 0; if (closed) { const t = T[0], B = V.cross(t, rings[0]); tw = Math.atan2(V.dot(rings[n-1], B), V.dot(rings[n-1], rings[0])); }
  for (let i = 0; i < n; i++) { if (i) arc += V.len(V.sub(sp[i], sp[i-1])); const B = V.cross(T[i], rings[i]), k = -tw*i/(n-1);
    for (let s = 0; s < sides; s++) { const a = s/sides*2*Math.PI+k, d = V.add(V.mul(rings[i], Math.cos(a)), V.mul(B, Math.sin(a))), c = cols ? cols[Math.min(i, cols.length-1)] : [1,1,1]; pos.push(sp[i][0]+d[0]*r, sp[i][1]+d[1]*r, sp[i][2]+d[2]*r); nor.push(...d); col.push(c[0], c[1], c[2], arc); } }
  for (let i = 0; i < n-1; i++) for (let s = 0; s < sides; s++) { const a = i*sides+s, b = i*sides+(s+1)%sides, c = a+sides, d = b+sides; idx.push(a,b,d,a,d,c); }
  if (!closed) for (const e of [0, n-1]) { const c0 = pos.length/3, c = cols ? cols[Math.min(e, cols.length-1)] : [1,1,1], t = V.mul(T[e], e ? 1 : -1); pos.push(...V.add(sp[e], V.mul(t, r*.6))); nor.push(...t); col.push(c[0],c[1],c[2],e?arc:0); for (let s = 0; s < sides; s++) idx.push(c0, e*sides+s, e*sides+(s+1)%sides); }
  return { pos, nor, col, idx, arc };
}

/* ---------- the X3D reader ---------- */
const nums = (s) => { if (!s) return []; const o = [], re = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g; let m; while ((m = re.exec(s))) o.push(+m[0]); return o; };
const lin = (c) => c.map((x) => Math.pow(Math.max(0, x), 2.2));
function readX3D(xml) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml'), bad = doc.querySelector('parsererror'); if (bad) throw new Error('X3D does not parse: ' + bad.textContent.slice(0, 200));
  const scene = { items: [], views: [], clip: null, fog: 0 }, kid = (e, t) => [...e.children].find((c) => c.tagName === t);
  const defs = {}; doc.querySelectorAll('[DEF]').forEach((e) => defs[e.getAttribute('DEF')] = e);
  const matOf = (shape) => { let ap = kid(shape, 'Appearance'); if (ap && ap.getAttribute('USE')) ap = defs[ap.getAttribute('USE')]; const m = ap && (kid(ap, 'PhysicalMaterial') || kid(ap, 'Material') || kid(ap, 'UnlitMaterial')), a = (k, d) => m && m.hasAttribute(k) ? nums(m.getAttribute(k)) : d;
    return { base: lin(a('baseColor', a('diffuseColor', [1,1,1]))), metal: a('metallic', [0])[0], rough: a('roughness', [.5])[0], emis: a('emissiveColor', [0,0,0]).map((x) => Math.pow(x, 2.2)), alpha: 1 - a('transparency', [0])[0] }; };
  const metaF = (e, n) => { const m = [...e.querySelectorAll(':scope > MetadataFloat, :scope > MetadataString')].find((q) => q.getAttribute('name') === n); return m ? m.getAttribute('value').replace(/"/g, '') : null; };
  const rot = (q) => { const [x, y, z] = V.norm(q), c = Math.cos(q[3]), s = Math.sin(q[3]), t = 1-c; return [[t*x*x+c, t*x*y-s*z, t*x*z+s*y], [t*x*y+s*z, t*y*y+c, t*y*z-s*x], [t*x*z-s*y, t*y*z+s*x, t*z*z+c]]; };
  const geo = (co) => { const p = nums(co.getAttribute('point')); if (co.tagName !== 'GeoCoordinate') return p; const o = new Array(p.length), a = 6378137, e2 = .0066943799901413165; for (let i = 0; i < p.length; i += 3) { const la = p[i]*Math.PI/180, lo = p[i+1]*Math.PI/180, N = a/Math.sqrt(1-e2*Math.sin(la)**2); o[i] = (N+p[i+2])*Math.cos(la)*Math.cos(lo); o[i+1] = (N+p[i+2])*Math.cos(la)*Math.sin(lo); o[i+2] = (N*(1-e2)+p[i+2])*Math.sin(la); } return o; };
  const coord = (g) => kid(g, 'Coordinate') || kid(g, 'GeoCoordinate');
  // after a Shape is read in its own space, move it by the rotation and uniform scale above it
  const place = (it, A) => { if (!A) return; const R = A.r, k = A.s, f = (p, j, q, tr) => { const x = p[j], y = p[j+1], z = p[j+2]; for (let c = 0; c < 3; c++) p[j+c] = (R[c][0]*x+R[c][1]*y+R[c][2]*z)*q+(tr ? A.t[c] : 0); }; if (it.kind === 'mesh') for (let i = 0; i < it.pos.length; i += 3) { f(it.pos, i, k, true); f(it.nor, i, 1, false); } else { const st = it.kind === 'splats' ? 11 : 7; for (let i = 0; i < it.data.length; i += st) { f(it.data, i, k, true); it.data[i+3] *= k; } } };
  const compose = (P, e) => { const t = nums(e.getAttribute('translation') || '0 0 0'), r = rot(nums(e.getAttribute('rotation') || '0 0 1 0')), s = nums(e.getAttribute('scale') || '1 1 1')[0]; if (!P) P = { r: [[1,0,0],[0,1,0],[0,0,1]], s: 1, t: [0,0,0] }; const m = (a, v) => a.map((q) => q[0]*v[0]+q[1]*v[1]+q[2]*v[2]); return { r: P.r.map((q) => [0,1,2].map((c) => q[0]*r[0][c]+q[1]*r[1][c]+q[2]*r[2][c])), s: P.s*s, t: V.add(P.t, V.mul(m(P.r, t), P.s)) }; };
  const walk = (e, off, A) => { for (const c of e.children) { switch (c.tagName) {
    case 'Viewpoint': scene.views.push({ name: c.getAttribute('description') || '', eye: nums(c.getAttribute('position')), at: nums(c.getAttribute('centerOfRotation') || '0 0 0'), fov: +(c.getAttribute('fieldOfView') || .6) }); break;
    case 'ClipPlane': scene.clip = nums(c.getAttribute('plane')); scene.clipOn = c.getAttribute('enabled') !== 'false'; break;
    case 'Group': case 'Scene': walk(c, off, A); break;
    case 'Transform': if (A || c.hasAttribute('rotation') || c.hasAttribute('scale')) walk(c, [0,0,0], compose(A || { r: [[1,0,0],[0,1,0],[0,0,1]], s: 1, t: off }, c)); else walk(c, V.add(off, nums(c.getAttribute('translation') || '0 0 0')), null); break;
    case 'GaussianSplats': { const g = (k) => nums(c.getAttribute(k)), p = g('positions'), q = g('orientations'), sc = g('scales'), op = g('opacities'), sh = g('sphericalHarmonicsDegree0Coef0'), n = p.length/3, it = { kind: 'splats', name: c.getAttribute('DEF') || '', mat: { base: [1,1,1], metal: 0, rough: 1, emis: [1,1,1], alpha: 1 }, glow: +(metaF(c, 'glow') || 1), pulse: 0, dim: 1, n, data: new Float32Array(n*11) }; for (let i = 0; i < n; i++) { const R = rot(q.length ? q.slice(4*i, 4*i+4) : [0,0,1,0]), s = sc.slice(3*i, 3*i+3), m = s[0] >= s[1] && s[0] >= s[2] ? 0 : s[1] >= s[2] ? 1 : 2, w = (s[0]+s[1]+s[2]-s[m])/2, d = [R[0][m], R[1][m], R[2][m]]; it.data.set([p[3*i]+off[0], p[3*i+1]+off[1], p[3*i+2]+off[2], w, ...lin([0,1,2].map((k) => .5+.28209479*sh[3*i+k])), op[i], ...V.mul(d, s[m]/w)], 11*i); } if (A) place(it, A); scene.items.push(it); break; }
    case 'Shape': { if (c.getAttribute('USE')) { const src = scene.items.find((q) => q.name === c.getAttribute('USE')); if (src && src.kind === 'mesh') { const o = V.sub(off, src.off), cp = { ...src, pos: Float32Array.from(src.pos, (v, i) => v+o[i%3]), off: off.slice() }; scene.items.push(cp); } break; } const it = { name: c.getAttribute('DEF') || '', mat: matOf(c), glow: +(metaF(c, 'glow') || 1), pulse: +(metaF(c, 'pulse') || 0), noclip: metaF(c, 'noclip') === 'true', dim: +(metaF(c, 'specular') || 1) };
      const ts = kid(c, 'IndexedTriangleSet'), ex = kid(c, 'Extrusion'), ps = kid(c, 'PointSet');
      if (ts) { const co = coord(ts), no = kid(ts, 'Normal'), cl = kid(ts, 'Color'); it.off = off.slice(); it.kind = 'mesh'; it.pos = Float32Array.from(geo(co)); it.idx = Uint32Array.from(nums(ts.getAttribute('index'))); it.nor = no ? Float32Array.from(nums(no.getAttribute('vector'))) : normals(it.pos, it.idx); if (cl) it.col = nums(cl.getAttribute('color')); if (off[0]||off[1]||off[2]) for (let i = 0; i < it.pos.length; i++) it.pos[i] += off[i%3]; }
      else if (ex) { const s = nums(ex.getAttribute('spine')), cs = nums(ex.getAttribute('crossSection')), sp = []; for (let i = 0; i < s.length; i += 3) sp.push([s[i]+off[0], s[i+1]+off[1], s[i+2]+off[2]]); const r = Math.hypot(cs[0], cs[1]), t = tube(sp, r, +(metaF(c, 'sides') || 10)); Object.assign(it, { kind: 'mesh', pos: Float32Array.from(t.pos), nor: Float32Array.from(t.nor), idx: Uint32Array.from(t.idx), col4: t.col, arc: t.arc }); }
      else if (ps) { const co = coord(ps), cl = kid(ps, 'Color'), ra = [...ps.children].find((q) => q.tagName === 'FloatVertexAttribute' && q.getAttribute('name') === 'radius'), p = geo(co), k = cl ? nums(cl.getAttribute('color')) : null, r = ra ? nums(ra.getAttribute('value')) : null; it.kind = 'spheres'; it.n = p.length/3; it.data = new Float32Array(it.n*7); for (let i = 0; i < it.n; i++) { const q = k ? lin(k.slice(3*i, 3*i+3)) : [1,1,1]; it.data.set([p[3*i]+off[0], p[3*i+1]+off[1], p[3*i+2]+off[2], r ? r[i] : 1, ...q], 7*i); } }
      else break; if (A) { if (it.kind === 'mesh' && !(it.nor instanceof Float32Array)) it.nor = Float32Array.from(it.nor); place(it, A); } scene.items.push(it); break; }
    case 'IsoSurfaceVolumeData': { const d = nums(c.getAttribute('dimensions')), lv = nums(c.getAttribute('surfaceValues')), t = nums(kid(c, 'PixelTexture3D').getAttribute('image')), n = t.slice(1, 4), st = [...c.children].filter((q) => /VolumeStyle$/.test(q.tagName)), g = Float32Array.from({ length: n[0]*n[1]*n[2] }, (_, i) => t[4+i]/255);
      lv.forEach((l, q) => { const w = (x, y, z) => [(x+.5)/n[0]*d[0]-d[0]/2+off[0], (y+.5)/n[1]*d[1]-d[1]/2+off[1], (z+.5)/n[2]*d[2]-d[2]/2+off[2]], s = surfaceNets(g, n, l, w), m = st[q] && kid(st[q], 'Material'); scene.items.push({ kind: 'mesh', name: 'iso' + q, mat: { base: lin(m ? nums(m.getAttribute('diffuseColor')) : [.6,.7,1]), metal: 0, rough: .35, emis: [0,0,0], alpha: 1-(m ? +(m.getAttribute('transparency')||0) : 0) }, glow: 1, pulse: 0, dim: 1, pos: Float32Array.from(s.pos), nor: Float32Array.from(s.nor), idx: Uint32Array.from(s.idx) }); }); break; }
  } } };
  walk(doc.querySelector('Scene'), [0,0,0]); return scene;
}
function normals(p, ix) { const n = new Float32Array(p.length); for (let i = 0; i < ix.length; i += 3) { const a = ix[i]*3, b = ix[i+1]*3, c = ix[i+2]*3, u = [p[b]-p[a],p[b+1]-p[a+1],p[b+2]-p[a+2]], v = [p[c]-p[a],p[c+1]-p[a+1],p[c+2]-p[a+2]], k = V.cross(u, v); for (const q of [a,b,c]) { n[q]+=k[0]; n[q+1]+=k[1]; n[q+2]+=k[2]; } } for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i],n[i+1],n[i+2])||1; n[i]/=l; n[i+1]/=l; n[i+2]/=l; } return n; }
root.LuxKit = { V, M, surfaceNets, tube, normals };
})(typeof window !== 'undefined' ? window : globalThis);
