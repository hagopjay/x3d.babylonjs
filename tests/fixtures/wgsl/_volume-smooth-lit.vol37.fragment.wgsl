
var volSampler: sampler;
var vol: texture_3d<f32>;

uniform camLocal: vec3f;
uniform fwdLocal: vec3f;
uniform viewTex: vec3f;
uniform dims: vec3f;
uniform worldView: mat4x4f;
uniform inside: f32;

uniform l0: vec4f;
uniform l1: vec4f;
uniform l2: vec4f;
uniform l3: vec4f;
uniform c0: vec3f;
uniform c1: vec3f;
uniform c2: vec3f;
uniform c3: vec3f;
fn lightAt(i: u32) -> vec4f { if (i == 0u) { return uniforms.l0; } if (i == 1u) { return uniforms.l1; } if (i == 2u) { return uniforms.l2; } return uniforms.l3; }
fn lightCol(i: u32) -> vec3f { if (i == 0u) { return uniforms.c0; } if (i == 1u) { return uniforms.c1; } if (i == 2u) { return uniforms.c2; } return uniforms.c3; }

varying vL: vec3f;
fn vox(tc: vec3f) -> vec4f { return textureSampleLevel(vol, volSampler, tc, 0.0); }
fn defMap(c: vec4f) -> vec4f { let g = clamp(c.r * 256.0 - 0.5, 0.0, 255.0) / 255.0; return vec4f(g, g, g, g); }

fn nrm_390(tc: vec3f) -> vec4f {
  var n: vec3f;
  let o = vec3f(1.0) / vec3f(textureDimensions(vol, 0));
  n = vec3f(vox(tc - vec3f(o.x, 0.0, 0.0)).r - vox(tc + vec3f(o.x, 0.0, 0.0)).r, vox(tc - vec3f(0.0, o.y, 0.0)).r - vox(tc + vec3f(0.0, o.y, 0.0)).r, vox(tc - vec3f(0.0, 0.0, o.z)).r - vox(tc + vec3f(0.0, 0.0, o.z)).r);
  let l = length(n);
  if (l == 0.0) { return vec4f(0.0); }
  return vec4f(normalize((uniforms.worldView * vec4f(n / uniforms.dims, 0.0)).xyz), l);
}
fn st_390(c0: vec4f, tc: vec3f, vp: vec3f) -> vec4f {
  let sn = nrm_390(tc);
  if (sn.w == 0.0) { return vec4f(0.0); }
  var col = vec4f(0.0);
  var df = vec3f(0.8, 0.8, 0.8);
  col.a = c0.a * 1.0;
  let N = sn.xyz;
  let V = normalize(-vp);
  for (var i = 0u; i < 4u; i++) {
    let Lt = lightAt(i);
    if (Lt.w < 0.5) { continue; }
    var L = Lt.xyz;
    if (Lt.w > 1.5) { L = normalize(Lt.xyz - vp); }
    let H = normalize(L + V);
    let dif = df * max(dot(N, L), 0.0);
    var sf = 1.0;
    sf = pow(max(dot(N, H), 0.0), 25.6);
    col = vec4f(col.rgb + lightCol(i) * (dif + vec3f(0.0, 0.0, 0.0) * sf) + vec3f(0.0, 0.0, 0.0), col.a);
  }
  return col;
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
    c = st_390(c, tc, vp);
    if (c.a < 1.0 / 255.0) { continue; }
    acc = vec4f(acc.rgb + (1.0 - acc.a) * c.a * c.rgb, acc.a + (1.0 - acc.a) * c.a);
    if (acc.a > 0.998) { break; }
  }
  if (acc.a <= 0.0) { discard; }
  fragmentOutputs.color = acc;
}