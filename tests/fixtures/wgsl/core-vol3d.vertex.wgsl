
attribute position: vec3f;
attribute normal: vec3f;
attribute uv: vec2f;
attribute uv2: vec2f;
uniform worldViewProjection: mat4x4f;
uniform worldView: mat4x4f;
varying vN: vec3f;
varying vW: vec4f;
varying vP: vec3f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  vertexOutputs.position = uniforms.worldViewProjection * vec4f(vertexInputs.position, 1.0);
  vertexOutputs.vP = (uniforms.worldView * vec4f(vertexInputs.position, 1.0)).xyz;
  vertexOutputs.vN = (uniforms.worldView * vec4f(vertexInputs.normal, 0.0)).xyz;
  vertexOutputs.vW = vec4f(vertexInputs.uv, vertexInputs.uv2);
}