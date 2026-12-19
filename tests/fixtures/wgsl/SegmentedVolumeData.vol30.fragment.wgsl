
var volSampler: sampler;
var vol: texture_3d<f32>;
var tf_300Sampler: sampler;
var tf_300: texture_2d<f32>;
var tf_302Sampler: sampler;
var tf_302: texture_2d<f32>;
var segidsSampler: sampler;
var segids: texture_3d<f32>;
uniform camLocal: vec3f;
uniform fwdLocal: vec3f;
uniform viewTex: vec3f;
uniform dims: vec3f;
uniform worldView: mat4x4f;
uniform inside: f32;

varying vL: vec3f;
fn vox(tc: vec3f) -> vec4f { return textureSampleLevel(vol, volSampler, tc, 0.0); }
fn defMap(c: vec4f) -> vec4f { let g = clamp(c.r * 256.0 - 0.5, 0.0, 255.0) / 255.0; return vec4f(g, g, g, g); }

fn st_300(c: vec4f, tc: vec3f, vp: vec3f) -> vec4f { return textureSampleLevel(tf_300, tf_300Sampler, c.rg, 0.0); }
fn st_302(c: vec4f, tc: vec3f, vp: vec3f) -> vec4f { return textureSampleLevel(tf_302, tf_302Sampler, c.rg, 0.0); }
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
    var seg = 0; var skip = false;
    seg = i32(round(textureSampleLevel(segids, segidsSampler, tc, 0.0).r * 255.0));
    switch (seg) {
      case 0: { c = st_300(c, tc, vp); }
      case 1: { c = st_302(c, tc, vp); }
      default: {}
    }
    if (skip) { continue; }
    if (c.a < 1.0 / 255.0) { continue; }
    acc = vec4f(acc.rgb + (1.0 - acc.a) * c.a * c.rgb, acc.a + (1.0 - acc.a) * c.a);
    if (acc.a > 0.998) { break; }
  }
  if (acc.a <= 0.0) { discard; }
  fragmentOutputs.color = acc;
}