// Fusion physics, no rendering: an exact Solov'ev tokamak, a Biot-Savart heliotron and a near-axis quasi-helical stellarator.
(function (root) {
'use strict';
const TAU = 2*Math.PI, MU0 = 4e-7*Math.PI;
function solve(A, b) { const n = b.length, a = A.map((r, i) => [...r, b[i]]); for (let i = 0; i < n; i++) { let p = i; for (let k = i+1; k < n; k++) if (Math.abs(a[k][i]) > Math.abs(a[p][i])) p = k; [a[i], a[p]] = [a[p], a[i]]; for (let k = i+1; k < n; k++) { const f = a[k][i]/a[i][i]; if (f) for (let j = i; j <= n; j++) a[k][j] -= f*a[i][j]; } } const x = new Array(n); for (let i = n-1; i >= 0; i--) { let s = a[i][n]; for (let j = i+1; j < n; j++) s -= a[i][j]*x[j]; x[i] = s/a[i][i]; } return x; }

/* ---- Tokamak: the up-down symmetric Solov'ev solution of Cerfon and Freidberg (Physics of Plasmas 17, 032502, 2010) ---- */
function tokamak(o = {}) {
  const p = Object.assign({ R0: 6.2, B0: 5.3, eps: .32, kap: 1.7, del: .33, A: -.155, q95: 3 }, o), { eps, kap, del, A } = p, alf = Math.asin(del), L = Math.log;
  const part = (x, y) => x**4/8 + A*(x*x*L(x)/2 - x**4/8);
  const hom = [() => 1, (x) => x*x, (x, y) => y*y-x*x*L(x), (x, y) => x**4-4*x*x*y*y, (x, y) => 2*y**4-9*y*y*x*x+3*x**4*L(x)-12*x*x*y*y*L(x), (x, y) => x**6-12*x**4*y*y+8*x*x*y**4, (x, y) => 8*y**6-140*y**4*x*x+75*y*y*x**4-15*x**6*L(x)+180*x**4*y*y*L(x)-120*x*x*y**4*L(x)];
  const h = 2e-3, d1 = (f, x, y, k) => { const g = (t) => k ? f(x, y+t) : f(x+t, y); return (8*(g(h)-g(-h))-(g(2*h)-g(-2*h)))/(12*h); }, d2 = (f, x, y, k) => { const g = (t) => k ? f(x, y+t) : f(x+t, y); return (-g(2*h)+16*g(h)-30*g(0)+16*g(-h)-g(-2*h))/(12*h*h); };
  const N1 = -((1+alf)**2)/(eps*kap*kap), N2 = (1-alf)**2/(eps*kap*kap), N3 = -kap/(eps*Math.cos(alf)**2), xo = 1+eps, xi = 1-eps, xt = 1-del*eps, yt = kap*eps;
  const row = (f) => [f(xo, 0), f(xi, 0), f(xt, yt), d1(f, xt, yt, 0), d2(f, xo, 0, 1)+N1*d1(f, xo, 0, 0), d2(f, xi, 0, 1)+N2*d1(f, xi, 0, 0), d2(f, xt, yt, 0)+N3*d1(f, xt, yt, 1)];
  const rows = hom.map(row), c = solve([0,1,2,3,4,5,6].map((i) => rows.map((r) => r[i])), row(part).map((v) => -v));
  const psi = (x, y) => { let s = part(x, y); for (let i = 0; i < 7; i++) s += c[i]*hom[i](x, y); return s; };
  // magnetic axis
  let xa = 1.02; for (let i = 0; i < 60; i++) xa -= d1(psi, xa, 0, 0)/d2(psi, xa, 0, 0); const psia = psi(xa, 0);
  const T = { ...p, psi, xa, psia, c, dx: (x, y) => d1(psi, x, y, 0), dy: (x, y) => d1(psi, x, y, 1) };
  T.gs = (x, y) => d2(psi, x, y, 0) - d1(psi, x, y, 0)/x + d2(psi, x, y, 1) - ((1-A)*x*x + A);   // zero for an exact equilibrium
  // physical scale: Psi0 (Wb/rad) is set so that q at 95 % flux equals p.q95
  T.F = (ps) => p.R0*Math.sqrt(p.B0**2 - 2*A*(T.Psi0/p.R0**2)**2*ps);
  T.contour = (s, n = 256) => { const ps = psia*(1-s), out = []; for (let i = 0; i < n; i++) { const a = i/n*TAU, ca = Math.cos(a), sa = Math.sin(a); let lo = 0, hi = 1.5*eps*kap; for (let k = 0; ; k += .01) { if (psi(xa+ca*k, sa*k) > ps || k > 1) { hi = k; lo = Math.max(0, k-.01); break; } } for (let k = 0; k < 40; k++) { const m = (lo+hi)/2; psi(xa+ca*m, sa*m) > ps ? hi = m : lo = m; } const r = (lo+hi)/2; out.push([xa+ca*r, sa*r]); } return out; };
  T.qSurf = (s) => { const C = T.contour(s, 512), n = C.length; let I = 0; for (let i = 0; i < n; i++) { const a = C[(i-1+n)%n], b = C[(i+1)%n], dl = Math.hypot(b[0]-a[0], b[1]-a[1])/2, [x, y] = C[i], g = Math.hypot(T.dx(x, y), T.dy(x, y)); I += dl/(x*g); } return T.F(psia*(1-s))*I*p.R0/(TAU*Math.abs(T.Psi0)); };
  T.Psi0 = 1; for (let i = 0; i < 30; i++) { const q = T.qSurf(.95); T.Psi0 *= q/p.q95; }
  // B = grad(Psi) x grad(phi) + F grad(phi), metres and tesla
  T.B = (P) => { const R = Math.hypot(P[0], P[1]), x = R/p.R0, y = P[2]/p.R0, k = T.Psi0/(p.R0*R), BR = -T.dy(x, y)*k, BZ = T.dx(x, y)*k, Bf = T.F(psi(x, y))/R, co = P[0]/R, si = P[1]/R; return [BR*co-Bf*si, BR*si+Bf*co, BZ]; };
  return T;
}

/* ---- Heliotron: Biot-Savart over helical and ring filaments ---- */
function seg(list) { const n = list.length, o = new Float64Array(n*7); list.forEach((s, i) => o.set(s, i*7)); return o; }
function heliotron(o = {}) {
  const p = Object.assign({ R0: 3.9, a: .975, M: 10, l: 2, alpha: .1, I: 5.85e6, nseg: 720, rings: [[5.55, 1.55, -4.5e6], [2.82, 2.0, -4.5e6], [1.8, .8, 5.0e6]] }, o), coils = [], segs = [];
  const add = (pts, I) => { for (let i = 0; i < pts.length-1; i++) segs.push([...pts[i], ...pts[i+1], I]); };
  for (let k = 0; k < p.l; k++) { const pts = []; for (let i = 0; i <= p.nseg; i++) { const f = i/p.nseg*TAU, u = p.M/p.l*f, th = u + k*TAU/p.l - 0, t2 = th + p.alpha*Math.sin(th); const R = p.R0+p.a*Math.cos(-t2), Z = p.a*Math.sin(-t2); pts.push([R*Math.cos(f), R*Math.sin(f), Z]); } coils.push({ kind: 'helical', pts, I: p.I }); add(pts, p.I); }
  for (const [R, Z, I] of p.rings) for (const s of [1, -1]) { const pts = []; for (let i = 0; i <= 120; i++) { const f = i/120*TAU; pts.push([R*Math.cos(f), R*Math.sin(f), s*Z]); } coils.push({ kind: 'ring', pts, I }); add(pts, I); }
  const S = seg(segs), n = segs.length;
  const B = (P) => { let bx = 0, by = 0, bz = 0; const X = P[0], Y = P[1], Z = P[2]; for (let i = 0, j = 0; i < n; i++, j += 7) { const ax = X-S[j], ay = Y-S[j+1], az = Z-S[j+2], cx = X-S[j+3], cy = Y-S[j+4], cz = Z-S[j+5], a = Math.sqrt(ax*ax+ay*ay+az*az), c = Math.sqrt(cx*cx+cy*cy+cz*cz), k = S[j+6]*(a+c)/(a*c*(a*c+ax*cx+ay*cy+az*cz)); bx += k*(ay*cz-az*cy); by += k*(az*cx-ax*cz); bz += k*(ax*cy-ay*cx); } const m = 1e-7; return [bx*m, by*m, bz*m]; };   // exact field of each straight segment, so div B = 0 for closed loops
  return { ...p, coils, B, nseg: n };
}
// field line in cylindrical angle: dR/dphi, dZ/dphi; calls cb(step, R, Z, phi)
function trace(B, R, Z, phi, dphi, steps, cb) { const f = (R, Z, a) => { const c = Math.cos(a), s = Math.sin(a), b = B([R*c, R*s, Z]), bR = b[0]*c+b[1]*s, bF = -b[0]*s+b[1]*c; return [R*bR/bF, R*b[2]/bF]; };
  for (let i = 0; i < steps; i++) { const k1 = f(R, Z, phi), k2 = f(R+dphi/2*k1[0], Z+dphi/2*k1[1], phi+dphi/2), k3 = f(R+dphi/2*k2[0], Z+dphi/2*k2[1], phi+dphi/2), k4 = f(R+dphi*k3[0], Z+dphi*k3[1], phi+dphi); R += dphi/6*(k1[0]+2*k2[0]+2*k3[0]+k4[0]); Z += dphi/6*(k1[1]+2*k2[1]+2*k3[1]+k4[1]); phi += dphi; if (!(Math.abs(R) < 1e3) || cb(i, R, Z, phi) === false) return false; } return true; }
const div = (B, P, h) => { let s = 0; for (let k = 0; k < 3; k++) { const g = (t) => { const q = P.slice(); q[k] += t*h; return B(q)[k]; }; s += (8*(g(1)-g(-1))-(g(2)-g(-2)))/(12*h); } return s; };

/* ---- Near-axis quasi-helical stellarator (Landreman, Sengupta and Plunk, J. Plasma Phys. 85, 2019, section 5.2 parameters) ---- */
function nearAxis(o = {}) {
  const p = Object.assign({ nfp: 4, rc: [1, .265], zs: [0, -.21], eta: -2.25, n: 121 }, o), n = p.n, per = TAU/p.nfp, dF = per/n;
  const ax = (f) => { let R=0,R1=0,R2=0,R3=0,Z=0,Z1=0,Z2=0,Z3=0; p.rc.forEach((a, k) => { const m = k*p.nfp, c = Math.cos(m*f), s = Math.sin(m*f); R += a*c; R1 -= a*m*s; R2 -= a*m*m*c; R3 += a*m*m*m*s; }); p.zs.forEach((a, k) => { const m = k*p.nfp, c = Math.cos(m*f), s = Math.sin(m*f); Z += a*s; Z1 += a*m*c; Z2 -= a*m*m*s; Z3 -= a*m*m*m*c; }); return { R, Z, d1: [R1, R, Z1], d2: [R2-R, 2*R1, Z2], d3: [R3-3*R1, 3*R2-R, Z3] }; };   // components on (e_R, e_phi, e_Z)
  const cr = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]], dt = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2], ln = (a) => Math.sqrt(dt(a, a));
  const G = []; for (let i = 0; i < n; i++) { const f = i*dF, a = ax(f), dl = ln(a.d1), c = cr(a.d1, a.d2), t = a.d1.map((v) => v/dl), b = c.map((v) => v/ln(c)), nn = cr(b, t); G.push({ f, R: a.R, Z: a.Z, dl, kap: ln(c)/dl**3, tau: dt(c, a.d3)/dt(c, c), t, b, n: nn }); }
  const len = G.reduce((s, g) => s+g.dl, 0)*dF*p.nfp, absG = len/TAU;
  // rotations of the normal vector about the axis over one turn
  let rot = 0; const quad = (g) => Math.atan2(g.n[2], g.n[0]); for (let i = 0; i < n; i++) { let d = quad(G[(i+1)%n])-quad(G[i]); while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; rot += d; } const hel = Math.round(rot/TAU);
  // spectral derivative on one period, then Newton for sigma and iotaN
  const D = []; for (let i = 0; i < n; i++) { D.push([]); for (let j = 0; j < n; j++) D[i].push(i === j ? 0 : .5*((i-j)%2 ? -1 : 1)/Math.sin((i-j)*Math.PI/n)*p.nfp/(G[i].dl/absG)); }
  const K = G.map((g) => p.eta**2/g.kap**2), x = new Array(n).fill(0); let it = 0, res = 1;   // x[0] = iotaN, sigma[0] = 0
  for (; it < 30 && res > 1e-12; it++) { const sg = x.slice(); sg[0] = 0; const io = x[0], F = G.map((g, i) => { let s = 0; for (let j = 0; j < n; j++) s += D[i][j]*sg[j]; return s + io*(K[i]**2+1+sg[i]**2) + 2*K[i]*g.tau*absG; }); res = Math.max(...F.map(Math.abs)); const J = G.map((g, i) => { const r = D[i].slice(); r[i] += 2*io*sg[i]; r[0] = K[i]**2+1+sg[i]**2; return r; }), d = solve(J, F.map((v) => -v)); for (let i = 0; i < n; i++) x[i] += d[i]; }
  const iotaN = x[0], sig = x.slice(); sig[0] = 0; const iota = iotaN - hel*p.nfp;
  let vf = 0; G.forEach((g, i) => { g.sig = sig[i]; g.vphi = vf; vf += (g.dl+G[(i+1)%n].dl)/2*dF/absG; });
  // trigonometric interpolation on one field period
  const four = (arr) => { const c = [], m = (n-1)/2; for (let k = 0; k <= m; k++) { let a = 0, b = 0; for (let i = 0; i < n; i++) { a += arr[i]*Math.cos(k*i/n*TAU); b += arr[i]*Math.sin(k*i/n*TAU); } c.push([a*2/n, b*2/n]); } c[0][0] /= 2; return (f) => { let s = 0; const u = f*p.nfp; for (let k = 0; k < c.length; k++) s += c[k][0]*Math.cos(k*u)+c[k][1]*Math.sin(k*u); return s; }; };
  const fk = four(G.map((g) => g.kap)), fs = four(sig), fv = four(G.map((g) => g.vphi-g.f));
  const pos = (r, th, f, st = 1) => { const a = ax(f), dl = ln(a.d1), c = cr(a.d1, a.d2), t = a.d1.map((v) => v/dl), b = c.map((v) => v/ln(c)), nn = cr(b, t), k = fk(f), X = r*p.eta/k*Math.cos(th), Y = st*r*k/p.eta*(Math.sin(th)+fs(f)*Math.cos(th)), v = [a.R+X*nn[0]+Y*b[0], X*nn[1]+Y*b[1], a.Z+X*nn[2]+Y*b[2]], C = Math.cos(f), S = Math.sin(f); return [v[0]*C-v[1]*S, v[0]*S+v[1]*C, v[2]]; };   // th is the helical angle
  // |B| from the flux representation B = (dpsi/dr)/Jac (x_vphi + iotaN x_th), with dpsi/dr = r B0 and B0 = 1
  const modB = (r, th, f, st = 1) => { const h = 1e-4, d = (g) => [0,1,2].map((k) => (8*(g(h)[k]-g(-h)[k])-(g(2*h)[k]-g(-2*h)[k]))/(12*h)), xr = d((e) => pos(r+e*r, th, f, st)).map((v) => v/r), xt = d((e) => pos(r, th+e, f, st)), dv = 1+(fv(f+1e-5)-fv(f-1e-5))/2e-5, xf = d((e) => pos(r, th, f+e, st)).map((v) => v/dv), J = Math.abs(dt(xr, cr(xt, xf))), w = xf.map((v, k) => v+iotaN*xt[k]); return r/J*ln(w); };
  return { ...p, G, len, iota, iotaN, hel, pos, modB, vphi: (f) => f+fv(f), res, it };
}
root.Fusion = { tokamak, heliotron, nearAxis, trace, div, TAU, MU0 };
})(typeof window !== 'undefined' ? window : globalThis);
