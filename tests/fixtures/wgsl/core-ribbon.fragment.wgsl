
uniform alpha: f32;
varying vC: vec4f;
varying vEdge: f32;
varying vHalf: f32;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let cover = clamp(fragmentInputs.vHalf + 0.5 - abs(fragmentInputs.vEdge), 0.0, 1.0);
  fragmentOutputs.color = vec4f(fragmentInputs.vC.rgb, uniforms.alpha * cover);
}