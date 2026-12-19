
var volSampler: sampler;
var vol: texture_3d<f32>;

uniform camLocal: vec3f;
uniform fwdLocal: vec3f;
uniform viewTex: vec3f;
uniform dims: vec3f;
uniform worldView: mat4x4f;
uniform inside: f32;

varying vL: vec3f;
fn vox(tc: vec3f) -> vec4f { return textureSampleLevel(vol, volSampler, tc, 0.0); }
fn defMap(c: vec4f) -> vec4f { let g = clamp(c.r * 256.0 - 0.5, 0.0, 255.0) / 255.0; return vec4f(g, g, g, g); }

fn rgb2hsv(c: vec3f) -> vec3f {
  let mx = max(c.r, max(c.g, c.b));
  let mn = min(c.r, min(c.g, c.b));
  let d = mx - mn;
  var h = 0.0;
  if (d != 0.0) {
    if (mx == c.r) { h = (c.g - c.b) / d; } else if (mx == c.g) { h = 2.0 + (c.b - c.r) / d; } else { h = 4.0 + (c.r - c.g) / d; }
    h = h * 1.0471975511965976;
    if (h < 0.0) { h = h + 6.283185307179586; }
  }
  var s = 0.0;
  if (mx != 0.0) { s = d / mx; }
  return vec3f(h, s, mx);
}
fn hsv2rgb(c: vec3f) -> vec3f {
  let s = clamp(c.y, 0.0, 1.0);
  let v = clamp(c.z, 0.0, 1.0);
  if (s == 0.0) { return vec3f(v); }
  let h6 = c.x * 3.0 / 3.141592653589793;
  let i = floor(h6);
  let f = h6 - i;
  let p = v * (1.0 - s);
  let q = v * (1.0 - s * f);
  let t = v * (1.0 - s * (1.0 - f));
  let k = i32(i) % 6;
  switch (k) {
    case 0: { return vec3f(v, t, p); }
    case 1: { return vec3f(q, v, p); }
    case 2: { return vec3f(p, v, t); }
    case 3: { return vec3f(p, q, v); }
    case 4: { return vec3f(t, p, v); }
    default: { return vec3f(v, p, q); }
  }
}
fn mixHsv(a: vec3f, b: vec3f, t: f32) -> vec3f {
  var ha = a.x;
  var hb = b.x;
  if (a.y == 0.0) { ha = hb; }
  if (b.y == 0.0) { hb = ha; }
  let range = abs(hb - ha);
  var h = 0.0;
  if (range <= 3.141592653589793) { h = mix(ha, hb, t); }
  else {
    let st = (6.283185307179586 - range) * t;
    if (ha < hb) { h = ha - st; } else { h = ha + st; }
    if (h < 0.0) { h = h + 6.283185307179586; }
    if (h > 6.283185307179586) { h = h - 6.283185307179586; }
  }
  return vec3f(h, mix(a.y, b.y, t), mix(a.z, b.z, t));
}
fn nrm_131(tc: vec3f) -> vec4f {
  var n: vec3f;
  let o = vec3f(1.0) / vec3f(textureDimensions(vol, 0));
  n = vec3f(vox(tc - vec3f(o.x, 0.0, 0.0)).r - vox(tc + vec3f(o.x, 0.0, 0.0)).r, vox(tc - vec3f(0.0, o.y, 0.0)).r - vox(tc + vec3f(0.0, o.y, 0.0)).r, vox(tc - vec3f(0.0, 0.0, o.z)).r - vox(tc + vec3f(0.0, 0.0, o.z)).r);
  let l = length(n);
  if (l == 0.0) { return vec4f(0.0); }
  return vec4f(normalize((uniforms.worldView * vec4f(n / uniforms.dims, 0.0)).xyz), l);
}
fn st_131(c: vec4f, tc: vec3f, vp: vec3f) -> vec4f {
  let sn = nrm_131(tc);
  if (sn.w == 0.0) { return vec4f(0.0); }
  let steps = 3.0;
  let stp = 1.5707963267948966 / steps;
  let cosT = min(dot(sn.xyz, normalize(vp)), 1.0);
  if (cosT < 0.0) { return vec4f(0.0); }
  var mk = 1.0;
  if (steps > 1.0) { mk = steps / (steps - 1.0); }
  let k = min(floor(acos(cosT) / stp) * mk, steps);
  return vec4f(hsv2rgb(mixHsv(rgb2hsv(vec3f(1.0, 1.0, 1.0)), rgb2hsv(vec3f(0.0, 0.0, 0.0)), cos(k * stp))), c.a);
}
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let ro = uniforms.camLocal;
  let dims = uniforms.dims;
  let rd = normalize(fragmentInputs.vL - ro);
  if (uniforms.inside > 0.5) { if (fragmentInputs.frontFacing == true) { discard; } } else { if (fragmentInputs.frontFacing != true) { discard; } }
  let hf = dims * 0.5;
  let rdS = select(rd, vec3f(1e-9), abs(rd) < vec3f(1e-9));
  let iv = vec3f(1.0) / rdS;
  let ta = (-hf - ro) * iv;
  let tb = (hf - ro) * iv;
  let tmn = min(ta, tb);
  let tmx = max(ta, tb);
  let tn = max(max(tmn.x, tmn.y), max(tmn.z, 0.0));
  let tfar = min(min(tmx.x, tmx.y), tmx.z);
  if (tn >= tfar) { discard; }
  let L = length(dims);
  let dl = L / 399.0;
  let fw = uniforms.fwdLocal;
  let c0 = dot(ro, fw);
  let cs = max(dot(rd, fw), 1e-4);
  var j = max(ceil((c0 + tn * cs + 0.5 * L) / dl - 1e-4), 0.0);
  var acc = vec4f(0.0);
  loop {
    if (j > 399.0) { break; }
    let t = (-0.5 * L + j * dl - c0) / cs;
    j = j + 1.0;
    if (t > tfar) { break; }
    if (t < tn) { continue; }
    let p = ro + t * rd;
    let tc = p / dims + vec3f(0.5);
    let vp = (uniforms.worldView * vec4f(p, 1.0)).xyz;
    var c = defMap(vox(tc));
    c = st_131(c, tc, vp);
    if (c.a < 1.0 / 255.0) { continue; }
    acc = vec4f(acc.rgb + (1.0 - acc.a) * c.a * c.rgb, acc.a + (1.0 - acc.a) * c.a);
    if (acc.a > 0.998) { break; }
  }
  if (acc.a <= 0.0) { discard; }
  fragmentOutputs.color = acc;
}