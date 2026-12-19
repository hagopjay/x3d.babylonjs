var tex0Sampler: sampler;
var tex0: texture_2d<f32>;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs { let t = fragmentInputs.position.xy / 32.0; let c = textureSample(tex0, tex0Sampler, vec2f(t.x, t.y)); fragmentOutputs.color = vec4f(c.rgb, c.a); }