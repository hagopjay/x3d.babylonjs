
attribute position: vec3f;
uniform worldViewProjection: mat4x4f;
varying vL: vec3f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  vertexOutputs.position = uniforms.worldViewProjection * vec4f(vertexInputs.position, 1.0);
  vertexOutputs.vL = vertexInputs.position;
}