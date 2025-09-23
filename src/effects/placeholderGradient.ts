import { createProgram } from '../webgl/gl-utils'
import type { EffectDefinition, EffectInstance } from '../webgl/effect'

const vertexShader = `#version 300 es
layout(location = 0) in vec2 position;
out vec2 vUv;

void main() {
  vUv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}
`

const fragmentShader = `#version 300 es
precision highp float;

in vec2 vUv;
uniform float uTime;
out vec4 outColor;

vec3 palette(float t) {
  vec3 a = vec3(0.5, 0.5, 0.5);
  vec3 b = vec3(0.5, 0.5, 0.5);
  vec3 c = vec3(1.0, 0.6, 0.2);
  vec3 d = vec3(0.15, 0.2, 0.4);
  return a + b * cos(6.28318 * (c * t + d));
}

void main() {
  float wave = sin((vUv.x + vUv.y * 1.2) * 5.0 + uTime * 0.35);
  float swirl = sin((vUv.x - vUv.y) * 3.0 + uTime * 0.45);
  float t = smoothstep(0.0, 1.0, 0.5 + 0.5 * wave) * 0.6 + 0.4 * swirl;
  vec3 color = palette(t);
  outColor = vec4(color, 1.0);
}
`

export const placeholderGradientEffect: EffectDefinition = {
  id: 'placeholder-gradient',
  name: 'Placeholder Gradient',
  description: 'Animated cosine palette gradient as a harness sanity check.',
  create: ({ gl, resources }): EffectInstance => {
    const program = createProgram(gl, vertexShader, fragmentShader)
    const timeUniform = gl.getUniformLocation(program, 'uTime')

    return {
      resize: () => {},
      update: (_deltaTime: number, elapsedTime: number) => {
        gl.useProgram(program)
        gl.bindVertexArray(resources.quad.vao)
        if (timeUniform) {
          gl.uniform1f(timeUniform, elapsedTime)
        }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, resources.quad.vertexCount)
        gl.bindVertexArray(null)
      },
      dispose: () => {
        gl.deleteProgram(program)
      },
    }
  },
}
