
var volSampler: sampler;
var vol: texture_3d<f32>;
uniform texMat: mat4x4f;
uniform diffuse: vec3f;
uniform emissive: vec3f;
uniform alpha: f32;
uniform headlight: f32;
uniform head: f32;
uniform l0: vec4f;
uniform l1: vec4f;
uniform l2: vec4f;
uniform l3: vec4f;
uniform c0: vec3f;
uniform c1: vec3f;
uniform c2: vec3f;
uniform c3: vec3f;
uniform flipT: f32;
varying vN: vec3f;
varying vW: vec4f;
varying vP: vec3f;
fn lightTerm(n: vec3f, p: vec3f, l: vec4f, c: vec3f) -> vec3f {
  if (l.w < 0.5) { return vec3f(0.0); }
  let L = select(normalize(l.xyz - p), normalize(l.xyz), l.w < 1.5);
  return c * max(dot(n, L), 0.0);
}
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let q = select(1.0, fragmentInputs.vW.w, abs(fragmentInputs.vW.w) > 1e-6);
  let tt = select(fragmentInputs.vW.y, 1.0 - fragmentInputs.vW.y, uniforms.flipT > 0.5);
  let p = (uniforms.texMat * vec4f(fragmentInputs.vW.x / q, tt / q, fragmentInputs.vW.z / q, 1.0)).xyz;
  let t = textureSample(vol, volSampler, p);
  let n = normalize(fragmentInputs.vN);
  let nf = select(-n, n, dot(n, -fragmentInputs.vP) >= 0.0);   // the side that faces the viewer lights (one-sided terms, two-sided surface)
  let sum = vec3f(abs(n.z) * uniforms.head) + lightTerm(nf, fragmentInputs.vP, uniforms.l0, uniforms.c0) + lightTerm(nf, fragmentInputs.vP, uniforms.l1, uniforms.c1) + lightTerm(nf, fragmentInputs.vP, uniforms.l2, uniforms.c2) + lightTerm(nf, fragmentInputs.vP, uniforms.l3, uniforms.c3);
  let lit = select(vec3f(1.0), sum, uniforms.headlight > 0.5);
  fragmentOutputs.color = vec4f(t.rgb * uniforms.diffuse * lit + uniforms.emissive, t.a * uniforms.alpha);
}