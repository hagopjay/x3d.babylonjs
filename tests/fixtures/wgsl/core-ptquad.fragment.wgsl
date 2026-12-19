
uniform tint: vec3f;
uniform alpha: f32;
varying vUV: vec2f;
varying vD: f32;
varying vC: vec4f;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let cover = clamp(fragmentInputs.vD + 0.5 - length(fragmentInputs.vUV), 0.0, 1.0);
  fragmentOutputs.color = vec4f(uniforms.tint * fragmentInputs.vC.rgb, uniforms.alpha * fragmentInputs.vC.a * cover);
}