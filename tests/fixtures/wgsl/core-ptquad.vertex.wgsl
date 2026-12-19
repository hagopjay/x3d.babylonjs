
attribute position: vec3f;
attribute uv: vec2f;
attribute color: vec4f;
uniform worldViewProjection: mat4x4f;
uniform viewport: vec2f;
uniform widthPx: f32;
uniform worldView: mat4x4f;
uniform pp: vec4f;
uniform att: vec3f;
uniform lw: f32;
varying vUV: vec2f;
varying vD: f32;
varying vC: vec4f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let c = uniforms.worldViewProjection * vec4f(vertexInputs.position, 1.0);
  // PointProperties (pp.w > 0.5): size = clamp(scale / (a + b d + c d^2), min, max) pixels, d the distance from the eye (19775-1 12.4.3); otherwise the plain point width
  let d = length((uniforms.worldView * vec4f(vertexInputs.position, 1.0)).xyz);
  let sz = clamp(uniforms.pp.x / max(1e-6, uniforms.att.x + uniforms.att.y * d + uniforms.att.z * d * d), uniforms.pp.y, uniforms.pp.z) * uniforms.widthPx / max(uniforms.lw, 1e-6);
  let w = select(uniforms.widthPx, sz, uniforms.pp.w > 0.5);
  let reach = w * 0.5 + 1.0;
  vertexOutputs.position = vec4f(c.xy + vertexInputs.uv * reach * 2.0 / uniforms.viewport * c.w, c.z, c.w);
  vertexOutputs.vUV = vertexInputs.uv * reach;
  vertexOutputs.vD = w * 0.5;
  vertexOutputs.vC = vertexInputs.color;
}