import { createProgram } from '../webgl/gl-utils'
import type {
  EffectDefinition,
  EffectInstance,
  EffectPointerEvent,
  ParameterRecord,
} from '../webgl/effect'
import type { PingPongTarget, RenderTarget } from '../webgl/render-target'

const baseVertexShader = `#version 300 es
layout(location = 0) in vec2 position;
out vec2 vUv;
void main() {
  vUv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}
`

interface PassUniforms {
  [key: string]: WebGLUniformLocation | null
}

interface Pass {
  program: WebGLProgram
  uniforms: PassUniforms
}

function createPass(
  gl: WebGL2RenderingContext,
  fragmentSource: string,
  uniformNames: string[],
): Pass {
  const program = createProgram(gl, baseVertexShader, fragmentSource)
  const uniforms: PassUniforms = {}
  for (const name of uniformNames) {
    uniforms[name] = gl.getUniformLocation(program, name)
  }
  return { program, uniforms }
}

function bindTexture(gl: WebGL2RenderingContext, unit: number, texture: WebGLTexture | null) {
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, texture)
}

function unbindTexture(gl: WebGL2RenderingContext, unit: number) {
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, null)
}

const advectFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform float uDt;
uniform float uDissipation;
uniform vec2 uTexelSize;

void main() {
  vec2 velocity = texture(uVelocity, vUv).xy;
  vec2 coord = vUv - uDt * velocity;
  coord = clamp(coord, uTexelSize * 0.5, vec2(1.0) - uTexelSize * 0.5);
  vec4 sampleColor = texture(uSource, coord);
  outColor = sampleColor * (1.0 - uDissipation * uDt);
}
`

const divergenceFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uVelocity;
uniform vec2 uTexelSize;

void main() {
  vec2 offsetX = vec2(uTexelSize.x, 0.0);
  vec2 offsetY = vec2(0.0, uTexelSize.y);

  float left = texture(uVelocity, clamp(vUv - offsetX, vec2(0.0), vec2(1.0))).x;
  float right = texture(uVelocity, clamp(vUv + offsetX, vec2(0.0), vec2(1.0))).x;
  float bottom = texture(uVelocity, clamp(vUv - offsetY, vec2(0.0), vec2(1.0))).y;
  float top = texture(uVelocity, clamp(vUv + offsetY, vec2(0.0), vec2(1.0))).y;

  float divergence = 0.5 * ((right - left) + (top - bottom));
  outColor = vec4(divergence, 0.0, 0.0, 1.0);
}
`

const pressureFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uPressure;
uniform sampler2D uDivergence;
uniform vec2 uTexelSize;

void main() {
  vec2 offsetX = vec2(uTexelSize.x, 0.0);
  vec2 offsetY = vec2(0.0, uTexelSize.y);

  float left = texture(uPressure, clamp(vUv - offsetX, vec2(0.0), vec2(1.0))).x;
  float right = texture(uPressure, clamp(vUv + offsetX, vec2(0.0), vec2(1.0))).x;
  float bottom = texture(uPressure, clamp(vUv - offsetY, vec2(0.0), vec2(1.0))).x;
  float top = texture(uPressure, clamp(vUv + offsetY, vec2(0.0), vec2(1.0))).x;
  float divergence = texture(uDivergence, vUv).x;

  float pressure = (left + right + bottom + top - divergence) * 0.25;
  outColor = vec4(pressure, 0.0, 0.0, 1.0);
}
`

const gradientSubtractFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uVelocity;
uniform sampler2D uPressure;
uniform vec2 uTexelSize;

void main() {
  vec2 offsetX = vec2(uTexelSize.x, 0.0);
  vec2 offsetY = vec2(0.0, uTexelSize.y);

  float left = texture(uPressure, clamp(vUv - offsetX, vec2(0.0), vec2(1.0))).x;
  float right = texture(uPressure, clamp(vUv + offsetX, vec2(0.0), vec2(1.0))).x;
  float bottom = texture(uPressure, clamp(vUv - offsetY, vec2(0.0), vec2(1.0))).x;
  float top = texture(uPressure, clamp(vUv + offsetY, vec2(0.0), vec2(1.0))).x;

  vec2 velocity = texture(uVelocity, vUv).xy;
  vec2 gradient = vec2(right - left, top - bottom) * 0.5;
  vec2 corrected = velocity - gradient;
  outColor = vec4(corrected, 0.0, 1.0);
}
`

const renderFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uDye;
uniform float uTime;
uniform float uExposure;

vec3 palette(float t) {
  vec3 a = vec3(0.5, 0.5, 0.5);
  vec3 b = vec3(0.5, 0.4, 0.6);
  vec3 c = vec3(0.8, 1.0, 0.7);
  vec3 d = vec3(0.15, 0.25, 0.75);
  return a + b * cos(6.28318 * (c * t + d));
}

void main() {
  vec4 dye = texture(uDye, vUv);
  float intensity = clamp(length(dye.rgb), 0.0, 1.5);
  vec3 color = palette(intensity + sin(uTime * 0.05) * 0.05);
  color *= intensity * uExposure;
  outColor = vec4(color, 1.0);
}
`

const applyImpulseFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uSource;
uniform vec2 uPoint;
uniform vec2 uForce;
uniform float uRadius;
uniform float uDissipation;

void main() {
  vec4 value = texture(uSource, vUv);
  float distance = length(vUv - uPoint);
  float influence = exp(-pow(distance / uRadius, 2.0));
  vec2 injected = value.xy + uForce * influence;
  vec2 damped = injected * (1.0 - uDissipation);
  outColor = vec4(damped, value.zw);
}
`

const applyDyeFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uSource;
uniform vec2 uPoint;
uniform vec3 uColor;
uniform float uRadius;
uniform float uStrength;

void main() {
  vec4 value = texture(uSource, vUv);
  float distance = length(vUv - uPoint);
  float influence = exp(-pow(distance / uRadius, 2.0));
  vec3 injected = value.rgb + uColor * influence * uStrength;
  outColor = vec4(injected, 1.0);
}
`

function setUniformVec2(gl: WebGL2RenderingContext, location: WebGLUniformLocation | null, x: number, y: number) {
  if (location) {
    gl.uniform2f(location, x, y)
  }
}

function setUniformVec3(gl: WebGL2RenderingContext, location: WebGLUniformLocation | null, x: number, y: number, z: number) {
  if (location) {
    gl.uniform3f(location, x, y, z)
  }
}

function setUniform1f(gl: WebGL2RenderingContext, location: WebGLUniformLocation | null, value: number) {
  if (location) {
    gl.uniform1f(location, value)
  }
}

function setUniform1i(gl: WebGL2RenderingContext, location: WebGLUniformLocation | null, value: number) {
  if (location) {
    gl.uniform1i(location, value)
  }
}

interface FluidState {
  velocity: PingPongTarget
  dye: PingPongTarget
  pressure: PingPongTarget
  divergence: RenderTarget
}

interface PointerForce {
  active: boolean
  point: [number, number]
  force: [number, number]
  color: [number, number, number]
}

const initialParameters: ParameterRecord = {
  viscosity: 0.00015,
  velocityDissipation: 0.2,
  dyeDissipation: 0.08,
  pressureIterations: 30,
  impulseRadius: 0.12,
  impulseStrength: 1.6,
  exposure: 1.4,
  autoForceStrength: 0.4,
}

export const navierStokesEffect: EffectDefinition = {
  id: 'navier-stokes-fluid',
  name: 'Navier–Stokes Fluid',
  description: '2D fluid simulation with dye advection and pointer impulses.',
  parameters: [
    { key: 'viscosity', label: 'Viscosity', kind: 'range', min: 0.0, max: 0.001, step: 0.00005, defaultValue: initialParameters.viscosity as number },
    {
      key: 'velocityDissipation',
      label: 'Velocity Dissipation',
      kind: 'range',
      min: 0.0,
      max: 1.0,
      step: 0.01,
      defaultValue: initialParameters.velocityDissipation as number,
    },
    {
      key: 'dyeDissipation',
      label: 'Dye Dissipation',
      kind: 'range',
      min: 0.0,
      max: 1.0,
      step: 0.01,
      defaultValue: initialParameters.dyeDissipation as number,
    },
    {
      key: 'impulseRadius',
      label: 'Impulse Radius',
      kind: 'range',
      min: 0.02,
      max: 0.35,
      step: 0.01,
      defaultValue: initialParameters.impulseRadius as number,
    },
    {
      key: 'impulseStrength',
      label: 'Impulse Strength',
      kind: 'range',
      min: 0.2,
      max: 4.0,
      step: 0.1,
      defaultValue: initialParameters.impulseStrength as number,
    },
    {
      key: 'pressureIterations',
      label: 'Pressure Iterations',
      kind: 'range',
      min: 10,
      max: 80,
      step: 1,
      defaultValue: initialParameters.pressureIterations as number,
    },
    {
      key: 'exposure',
      label: 'Exposure',
      kind: 'range',
      min: 0.2,
      max: 3.0,
      step: 0.05,
      defaultValue: initialParameters.exposure as number,
    },
    {
      key: 'autoForceStrength',
      label: 'Auto Force Strength',
      kind: 'range',
      min: 0.0,
      max: 1.5,
      step: 0.05,
      defaultValue: initialParameters.autoForceStrength as number,
    },
  ],
  create: ({ gl, canvas, resources, initialParameters: paramOverrides }): EffectInstance => {
    // Ensure we have predictable WebGL state.
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.disable(gl.BLEND)

    let width = Math.max(1, canvas.width)
    let height = Math.max(1, canvas.height)

    let parameters: ParameterRecord = { ...initialParameters, ...paramOverrides }

    const advectPass = createPass(gl, advectFragment, [
      'uVelocity',
      'uSource',
      'uDt',
      'uDissipation',
      'uTexelSize',
    ])
    const divergencePass = createPass(gl, divergenceFragment, ['uVelocity', 'uTexelSize'])
    const pressurePass = createPass(gl, pressureFragment, ['uPressure', 'uDivergence', 'uTexelSize'])
    const gradientPass = createPass(gl, gradientSubtractFragment, ['uVelocity', 'uPressure', 'uTexelSize'])
    const renderPass = createPass(gl, renderFragment, ['uDye', 'uTime', 'uExposure'])
    const impulsePass = createPass(gl, applyImpulseFragment, [
      'uSource',
      'uPoint',
      'uForce',
      'uRadius',
      'uDissipation',
    ])
    const dyePass = createPass(gl, applyDyeFragment, ['uSource', 'uPoint', 'uColor', 'uRadius', 'uStrength'])

    let fluid = createFluidTargets(width, height)

    let pointer: PointerForce = {
      active: false,
      point: [0.5, 0.5],
      force: [0.0, 0.0],
      color: [0.8, 0.35, 1.0],
    }

    let time = 0

    function createFluidTargets(w: number, h: number): FluidState {
      return {
        velocity: resources.createPingPongTarget({ width: w, height: h }) as PingPongTarget,
        dye: resources.createPingPongTarget({ width: w, height: h }) as PingPongTarget,
        pressure: resources.createPingPongTarget({ width: w, height: h }) as PingPongTarget,
        divergence: resources.createRenderTarget({ width: w, height: h }),
      }
    }

    function disposeFluidTargets(state: FluidState) {
      state.velocity.dispose()
      state.dye.dispose()
      state.pressure.dispose()
      state.divergence.dispose()
    }

    function resizeTargets(w: number, h: number) {
      disposeFluidTargets(fluid)
      fluid = createFluidTargets(w, h)
    }

    function drawPass(
      pass: Pass,
      target: RenderTarget | null,
      setup: (uniforms: PassUniforms) => void,
    ) {
      gl.useProgram(pass.program)
      gl.bindVertexArray(resources.quad.vao)

      if (target) {
        target.bind()
        gl.viewport(0, 0, target.width, target.height)
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.viewport(0, 0, width, height)
      }

      setup(pass.uniforms)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, resources.quad.vertexCount)
      gl.bindVertexArray(null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }

    function advectField(
      velocity: PingPongTarget,
      source: PingPongTarget,
      dissipation: number,
      dt: number,
    ) {
      const uniforms = advectPass.uniforms
      bindTexture(gl, 0, velocity.read.texture)
      bindTexture(gl, 1, source.read.texture)
      drawPass(advectPass, source.write, () => {
        setUniform1i(gl, uniforms.uVelocity, 0)
        setUniform1i(gl, uniforms.uSource, 1)
        setUniform1f(gl, uniforms.uDt, dt)
        setUniform1f(gl, uniforms.uDissipation, dissipation)
        setUniformVec2(gl, uniforms.uTexelSize, 1 / width, 1 / height)
      })
      source.swap()
      unbindTexture(gl, 0)
      unbindTexture(gl, 1)
    }

    function computeDivergence(velocity: PingPongTarget) {
      const uniforms = divergencePass.uniforms
      bindTexture(gl, 0, velocity.read.texture)
      drawPass(divergencePass, fluid.divergence, () => {
        setUniform1i(gl, uniforms.uVelocity, 0)
        setUniformVec2(gl, uniforms.uTexelSize, 1 / width, 1 / height)
      })
      unbindTexture(gl, 0)
    }

    function solvePressure(iterations: number) {
      const uniforms = pressurePass.uniforms
      for (let i = 0; i < iterations; i++) {
        bindTexture(gl, 0, fluid.pressure.read.texture)
        bindTexture(gl, 1, fluid.divergence.texture)
        drawPass(pressurePass, fluid.pressure.write, () => {
          setUniform1i(gl, uniforms.uPressure, 0)
          setUniform1i(gl, uniforms.uDivergence, 1)
          setUniformVec2(gl, uniforms.uTexelSize, 1 / width, 1 / height)
        })
        fluid.pressure.swap()
      }
      unbindTexture(gl, 0)
      unbindTexture(gl, 1)
    }

    function subtractPressureGradient() {
      const uniforms = gradientPass.uniforms
      bindTexture(gl, 0, fluid.velocity.read.texture)
      bindTexture(gl, 1, fluid.pressure.read.texture)
      drawPass(gradientPass, fluid.velocity.write, () => {
        setUniform1i(gl, uniforms.uVelocity, 0)
        setUniform1i(gl, uniforms.uPressure, 1)
        setUniformVec2(gl, uniforms.uTexelSize, 1 / width, 1 / height)
      })
      fluid.velocity.swap()
      unbindTexture(gl, 0)
      unbindTexture(gl, 1)
    }

    function renderDye(elapsed: number) {
      const uniforms = renderPass.uniforms
      bindTexture(gl, 0, fluid.dye.read.texture)
      drawPass(renderPass, null, () => {
        setUniform1i(gl, uniforms.uDye, 0)
        setUniform1f(gl, uniforms.uTime, elapsed)
        setUniform1f(gl, uniforms.uExposure, parameters.exposure as number)
      })
      unbindTexture(gl, 0)
    }

    function applyVelocityImpulse(force: PointerForce, dt: number) {
      if (!force.active) return
      const uniforms = impulsePass.uniforms
      bindTexture(gl, 0, fluid.velocity.read.texture)
      drawPass(impulsePass, fluid.velocity.write, () => {
        setUniform1i(gl, uniforms.uSource, 0)
        setUniformVec2(gl, uniforms.uPoint, force.point[0], force.point[1])
        setUniformVec2(gl, uniforms.uForce, force.force[0], force.force[1])
        setUniform1f(gl, uniforms.uRadius, parameters.impulseRadius as number)
        setUniform1f(gl, uniforms.uDissipation, (parameters.viscosity as number) * dt)
      })
      fluid.velocity.swap()
      unbindTexture(gl, 0)
    }

    function applyDyeImpulse(force: PointerForce) {
      if (!force.active) return
      const uniforms = dyePass.uniforms
      bindTexture(gl, 0, fluid.dye.read.texture)
      drawPass(dyePass, fluid.dye.write, () => {
        setUniform1i(gl, uniforms.uSource, 0)
        setUniformVec2(gl, uniforms.uPoint, force.point[0], force.point[1])
        setUniformVec3(gl, uniforms.uColor, force.color[0], force.color[1], force.color[2])
        setUniform1f(gl, uniforms.uRadius, parameters.impulseRadius as number)
        setUniform1f(gl, uniforms.uStrength, parameters.impulseStrength as number)
      })
      fluid.dye.swap()
      unbindTexture(gl, 0)
    }

    function autoImpulse(elapsed: number, dt: number) {
      const orbitAngle = elapsed * 0.18
      const orbitRadius = 0.28 + 0.12 * Math.sin(elapsed * 0.37)
      const x = 0.5 + orbitRadius * Math.cos(orbitAngle)
      const y = 0.5 + orbitRadius * Math.sin(orbitAngle)

      const tangent = [-Math.sin(orbitAngle), Math.cos(orbitAngle)]
      const radial = [Math.cos(orbitAngle), Math.sin(orbitAngle)]
      const baseStrength = parameters.autoForceStrength as number
      if (baseStrength <= 0.0001) {
        return
      }

      const velocityForce: PointerForce = {
        active: true,
        point: [x, y],
        force: [
          tangent[0] * baseStrength + radial[0] * baseStrength * 0.25,
          tangent[1] * baseStrength + radial[1] * baseStrength * 0.25,
        ],
        color: [
          0.55 + 0.35 * Math.sin(elapsed * 0.7 + x * 4.0),
          0.45 + 0.4 * Math.sin(elapsed * 1.3 + y * 3.2 + 1.0),
          0.7 + 0.25 * Math.cos(elapsed * 1.1 - x * 5.5),
        ],
      }

      const secondaryAngle = orbitAngle + 2.0943951
      const secondaryRadius = 0.18 + 0.08 * Math.sin(elapsed * 0.57 + 1.3)
      const sx = 0.5 + secondaryRadius * Math.cos(secondaryAngle)
      const sy = 0.5 + secondaryRadius * Math.sin(secondaryAngle)
      const secondaryForce: PointerForce = {
        active: true,
        point: [sx, sy],
        force: [
          -tangent[1] * baseStrength * 0.6,
          tangent[0] * baseStrength * 0.6,
        ],
        color: [
          0.4 + 0.5 * Math.sin(elapsed * 0.9 + sx * 6.0),
          0.6 + 0.35 * Math.cos(elapsed * 1.6 + sy * 5.0),
          0.5 + 0.45 * Math.sin(elapsed * 1.2 + sx * 2.5),
        ],
      }

      applyVelocityImpulse(velocityForce, dt)
      applyDyeImpulse(velocityForce)

      applyVelocityImpulse(secondaryForce, dt)
      applyDyeImpulse(secondaryForce)
    }

    return {
      resize(newWidth: number, newHeight: number) {
        width = Math.max(1, newWidth)
        height = Math.max(1, newHeight)
        resizeTargets(width, height)
      },
      update(deltaTime: number, elapsedTime: number) {
        time = elapsedTime

        const dt = Math.min(deltaTime, 0.016)

        applyVelocityImpulse(pointer, dt)
        applyDyeImpulse(pointer)
        autoImpulse(elapsedTime, dt)

        advectField(fluid.velocity, fluid.velocity, parameters.velocityDissipation as number, dt)
        advectField(fluid.velocity, fluid.dye, parameters.dyeDissipation as number, dt)

        computeDivergence(fluid.velocity)
        solvePressure(parameters.pressureIterations as number)
        subtractPressureGradient()

        renderDye(elapsedTime)

        // Decay pointer force over time
        pointer.force[0] *= 0.6
        pointer.force[1] *= 0.6
        pointer.active = false
      },
      dispose() {
        disposeFluidTargets(fluid)
        gl.deleteProgram(advectPass.program)
        gl.deleteProgram(divergencePass.program)
        gl.deleteProgram(pressurePass.program)
        gl.deleteProgram(gradientPass.program)
        gl.deleteProgram(renderPass.program)
        gl.deleteProgram(impulsePass.program)
        gl.deleteProgram(dyePass.program)
      },
      setParameters(next: ParameterRecord) {
        parameters = { ...parameters, ...next }
      },
      handlePointerEvent(event: EffectPointerEvent) {
        const { state } = event
        pointer.point = [state.ndcX, state.ndcY]

        if (event.type === 'down') {
          pointer.active = true
          pointer.force = [0, 0]
        } else if (event.type === 'move' && state.isDown) {
          const fx = (state.deltaX / state.viewportWidth) * 12.0
          const fy = -(state.deltaY / state.viewportHeight) * 12.0
          pointer.force = [fx, fy]
          pointer.active = true
          pointer.color = [
            0.5 + 0.5 * Math.sin(time * 0.9 + fx * 2.0),
            0.4 + 0.6 * Math.sin(time * 1.1 + fy * 2.0),
            0.6 + 0.4 * Math.cos(time * 0.8 - fx * fy * 4.0),
          ]
        } else if (event.type === 'up' || event.type === 'leave' || event.type === 'cancel') {
          pointer.active = false
        }
      },
    }
  },
}
