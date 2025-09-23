import { createProgram } from '../webgl/gl-utils'
import type {
  EffectDefinition,
  EffectInstance,
  EffectPointerEvent,
  ParameterRecord,
} from '../webgl/effect'
import type { PingPongTarget } from '../webgl/render-target'

const vertexShader = `#version 300 es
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
  const program = createProgram(gl, vertexShader, fragmentSource)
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

function setUniform1f(gl: WebGL2RenderingContext, location: WebGLUniformLocation | null, value: number) {
  if (location) gl.uniform1f(location, value)
}

function setUniform1i(gl: WebGL2RenderingContext, location: WebGLUniformLocation | null, value: number) {
  if (location) gl.uniform1i(location, value)
}

function setUniform2f(
  gl: WebGL2RenderingContext,
  location: WebGLUniformLocation | null,
  x: number,
  y: number,
) {
  if (location) gl.uniform2f(location, x, y)
}

const simulationFragment = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uCurrent;
uniform vec2 uTexelSize;
uniform float uDiffusionA;
uniform float uDiffusionB;
uniform float uFeed;
uniform float uKill;
uniform float uDt;
uniform float uNoiseStrength;
uniform float uTime;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

vec2 laplace(sampler2D tex, vec2 coord) {
  vec2 offsetX = vec2(uTexelSize.x, 0.0);
  vec2 offsetY = vec2(0.0, uTexelSize.y);

  vec2 center = texture(tex, coord).xy;
  vec2 left = texture(tex, coord - offsetX).xy;
  vec2 right = texture(tex, coord + offsetX).xy;
  vec2 up = texture(tex, coord + offsetY).xy;
  vec2 down = texture(tex, coord - offsetY).xy;
  vec2 upLeft = texture(tex, coord + offsetY - offsetX).xy;
  vec2 upRight = texture(tex, coord + offsetY + offsetX).xy;
  vec2 downLeft = texture(tex, coord - offsetY - offsetX).xy;
  vec2 downRight = texture(tex, coord - offsetY + offsetX).xy;

  vec2 sum = left + right + up + down;
  vec2 corners = upLeft + upRight + downLeft + downRight;
  return (sum * 0.2 + corners * 0.05) - center;
}

void main() {
  vec2 current = texture(uCurrent, vUv).xy;
  vec2 lap = laplace(uCurrent, vUv);

  float A = current.x;
  float B = current.y;

  float feed = uFeed;
  float kill = uKill;

  float reaction = A * B * B;
  float dA = uDiffusionA * lap.x - reaction + feed * (1.0 - A);
  float dB = uDiffusionB * lap.y + reaction - (kill + feed) * B;

  float jitter = (hash(vUv + uTime * 0.0001) - 0.5) * uNoiseStrength;

  A += dA * uDt + jitter * 0.0005;
  B += dB * uDt + jitter * 0.0005;

  outColor = vec4(clamp(A, 0.0, 1.0), clamp(B, 0.0, 1.0), 0.0, 1.0);
}
`

const renderFragment = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uState;
uniform float uExposure;
uniform float uContrast;
uniform int uPalette;
uniform float uTime;

vec3 palettePastel(float t) {
  vec3 a = vec3(0.55, 0.5, 0.6);
  vec3 b = vec3(0.35, 0.2, 0.4);
  vec3 c = vec3(1.5, 1.2, 1.8);
  vec3 d = vec3(0.15, 0.35, 0.65);
  return a + b * cos(6.28318 * (c * t + d));
}

vec3 paletteNeon(float t) {
  vec3 a = vec3(0.2, 0.1, 0.3);
  vec3 b = vec3(0.9, 0.6, 0.8);
  vec3 c = vec3(2.2, 1.7, 1.3);
  vec3 d = vec3(0.15, 0.25, 0.35);
  return a + b * sin(6.28318 * (c * t + d));
}

vec3 paletteThermal(float t) {
  return clamp(vec3(6.0 * t, 4.0 * (t - 0.12), 3.0 * (t - 0.45)), 0.0, 1.0);
}

float luminance(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  vec2 state = texture(uState, vUv).xy;
  float indicator = state.y - state.x * 0.35;
  float t = clamp(indicator * uContrast + 0.5, 0.0, 1.0);
  vec3 baseColor;
  if (uPalette == 0) {
    baseColor = palettePastel(t);
  } else if (uPalette == 1) {
    baseColor = paletteNeon(t);
  } else {
    baseColor = paletteThermal(t);
  }
  float lum = luminance(baseColor);
  vec3 color = mix(baseColor, vec3(lum), 0.08);
  color *= uExposure;
  outColor = vec4(color, 1.0);
}
`

const initFragment = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform float uSeed;
uniform float uScatter;

float random(vec2 n) {
  return fract(sin(dot(n, vec2(12.9898, 4.1414))) * 43758.5453123);
}

void main() {
  float A = 1.0;
  float B = 0.0;
  vec2 center = vec2(0.5);
  float dist = distance(vUv, center);
  if (dist < 0.05) {
    B = 0.8;
    A = 0.2;
  }
  float noise = (random(vUv * uSeed) - 0.5) * uScatter;
  A = clamp(A + noise * 0.05, 0.0, 1.0);
  B = clamp(B + noise * 0.05, 0.0, 1.0);
  outColor = vec4(A, B, 0.0, 1.0);
}
`

const injectFragment = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uSource;
uniform vec2 uPoint;
uniform float uRadius;
uniform vec2 uAmounts;

void main() {
  vec2 state = texture(uSource, vUv).xy;
  float dist = distance(vUv, uPoint);
  float influence = exp(-pow(dist / uRadius, 2.0));
  state.x = clamp(state.x + uAmounts.x * influence, 0.0, 1.0);
  state.y = clamp(state.y + uAmounts.y * influence, 0.0, 1.0);
  outColor = vec4(state, 0.0, 1.0);
}
`

const parametersDefault: ParameterRecord = {
  feedRate: 0.037,
  killRate: 0.06,
  diffusionA: 1.0,
  diffusionB: 0.5,
  timeStep: 1.0,
  iterations: 18,
  noiseStrength: 0.4,
  contrast: 1.1,
  exposure: 1.6,
  palette: 'pastel',
  drawRadius: 0.05,
  drawBAmount: 0.25,
  autoSeedInterval: 1.6,
  autoSeedAmount: 0.35,
}

const paletteOptions: Record<string, number> = {
  pastel: 0,
  neon: 1,
  thermal: 2,
}

export const grayScottEffect: EffectDefinition = {
  id: 'reaction-diffusion-gray-scott',
  name: 'Gray–Scott Reaction Diffusion',
  description: 'Reaction-diffusion patterns evolving via Gray–Scott dynamics.',
  parameters: [
    {
      key: 'feedRate',
      label: 'Feed Rate',
      kind: 'range',
      min: 0.0,
      max: 0.1,
      step: 0.001,
      defaultValue: parametersDefault.feedRate as number,
    },
    {
      key: 'killRate',
      label: 'Kill Rate',
      kind: 'range',
      min: 0.0,
      max: 0.1,
      step: 0.001,
      defaultValue: parametersDefault.killRate as number,
    },
    {
      key: 'diffusionA',
      label: 'Diffusion A',
      kind: 'range',
      min: 0.1,
      max: 1.6,
      step: 0.05,
      defaultValue: parametersDefault.diffusionA as number,
    },
    {
      key: 'diffusionB',
      label: 'Diffusion B',
      kind: 'range',
      min: 0.05,
      max: 1.0,
      step: 0.05,
      defaultValue: parametersDefault.diffusionB as number,
    },
    {
      key: 'timeStep',
      label: 'Time Step',
      kind: 'range',
      min: 0.1,
      max: 2.0,
      step: 0.05,
      defaultValue: parametersDefault.timeStep as number,
    },
    {
      key: 'iterations',
      label: 'Iterations/frame',
      kind: 'range',
      min: 1,
      max: 50,
      step: 1,
      defaultValue: parametersDefault.iterations as number,
    },
    {
      key: 'noiseStrength',
      label: 'Noise Strength',
      kind: 'range',
      min: 0.0,
      max: 1.0,
      step: 0.05,
      defaultValue: parametersDefault.noiseStrength as number,
    },
    {
      key: 'contrast',
      label: 'Contrast',
      kind: 'range',
      min: 0.2,
      max: 2.5,
      step: 0.05,
      defaultValue: parametersDefault.contrast as number,
    },
    {
      key: 'exposure',
      label: 'Exposure',
      kind: 'range',
      min: 0.4,
      max: 3.0,
      step: 0.05,
      defaultValue: parametersDefault.exposure as number,
    },
    {
      key: 'palette',
      label: 'Palette',
      kind: 'select',
      options: [
        { label: 'Pastel Gas', value: 'pastel' },
        { label: 'Neon Plasma', value: 'neon' },
        { label: 'Thermal Map', value: 'thermal' },
      ],
      defaultValue: parametersDefault.palette as string,
    },
    {
      key: 'drawRadius',
      label: 'Draw Radius',
      kind: 'range',
      min: 0.01,
      max: 0.2,
      step: 0.01,
      defaultValue: parametersDefault.drawRadius as number,
    },
    {
      key: 'drawBAmount',
      label: 'Draw B Amount',
      kind: 'range',
      min: 0.05,
      max: 1.0,
      step: 0.05,
      defaultValue: parametersDefault.drawBAmount as number,
    },
    {
      key: 'autoSeedInterval',
      label: 'Auto Seed Interval',
      kind: 'range',
      min: 0.4,
      max: 4.0,
      step: 0.1,
      defaultValue: parametersDefault.autoSeedInterval as number,
    },
    {
      key: 'autoSeedAmount',
      label: 'Auto Seed Amount',
      kind: 'range',
      min: 0.05,
      max: 0.8,
      step: 0.05,
      defaultValue: parametersDefault.autoSeedAmount as number,
    },
  ],
  create: ({ gl, canvas, resources, initialParameters }): EffectInstance => {
    let width = Math.max(1, canvas.width)
    let height = Math.max(1, canvas.height)

    let params: ParameterRecord = { ...parametersDefault, ...initialParameters }

    const simulationPass = createPass(gl, simulationFragment, [
      'uCurrent',
      'uTexelSize',
      'uDiffusionA',
      'uDiffusionB',
      'uFeed',
      'uKill',
      'uDt',
      'uNoiseStrength',
      'uTime',
    ])
    const renderPass = createPass(gl, renderFragment, [
      'uState',
      'uExposure',
      'uContrast',
      'uPalette',
      'uTime',
    ])
    const initPass = createPass(gl, initFragment, ['uSeed', 'uScatter'])
    const injectPass = createPass(gl, injectFragment, [
      'uSource',
      'uPoint',
      'uRadius',
      'uAmounts',
    ])

    let field = createField(width, height)
    let autoSeedTimer = 0
    let autoSeedCounter = 0

    function createField(w: number, h: number): PingPongTarget {
      return resources.createPingPongTarget({ width: w, height: h }) as PingPongTarget
    }

    function disposeField(target: PingPongTarget) {
      target.dispose()
    }

    function drawPass(
      pass: Pass,
      setup: (uniforms: PassUniforms) => void,
      target?: WebGLFramebuffer,
      targetSize?: { width: number; height: number },
    ) {
      gl.useProgram(pass.program)
      gl.bindVertexArray(resources.quad.vao)

      if (target && targetSize) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target)
        gl.viewport(0, 0, targetSize.width, targetSize.height)
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.viewport(0, 0, width, height)
      }

      setup(pass.uniforms)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, resources.quad.vertexCount)
      gl.bindVertexArray(null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }

    function initializeField(seed: number) {
      autoSeedTimer = 0
      autoSeedCounter = 0
      drawPass(
        initPass,
        (uniforms) => {
          setUniform1f(gl, uniforms.uSeed, seed)
          setUniform1f(gl, uniforms.uScatter, params.noiseStrength as number)
        },
        field.write.framebuffer,
        field.write,
      )
      field.swap()
      drawPass(
        initPass,
        (uniforms) => {
          setUniform1f(gl, uniforms.uSeed, seed * 1.618)
          setUniform1f(gl, uniforms.uScatter, (params.noiseStrength as number) * 0.7)
        },
        field.write.framebuffer,
        field.write,
      )
      field.swap()
    }

    function autoSeed(deltaTime: number, time: number) {
      autoSeedTimer += deltaTime
      const interval = Math.max(0.2, params.autoSeedInterval as number)
      while (autoSeedTimer >= interval) {
        autoSeedTimer -= interval
        autoSeedCounter += 1
        const seedPhase = time * 0.42 + autoSeedCounter * 1.618
        const radius = 0.18 + 0.22 * Math.sin(time * 0.9 + autoSeedCounter * 0.73)
        const px = 0.5 + radius * Math.cos(seedPhase)
        const py = 0.5 + radius * Math.sin(seedPhase)
        const amountB = params.autoSeedAmount as number
        const amountA = -amountB * (0.45 + 0.25 * Math.sin(time * 1.2 + autoSeedCounter))
        const radiusScale = (params.drawRadius as number) * (0.55 + 0.25 * Math.sin(seedPhase * 1.5))
        inject([px, py], [amountA, amountB], Math.max(0.01, radiusScale))

        // Spawn a mirrored seed for symmetric structures
        const mirrorPhase = seedPhase + 3.1415926 * 0.6
        const mirrorRadius = radius * (0.85 + 0.2 * Math.sin(time * 0.5 + autoSeedCounter * 0.33))
        const mx = 0.5 + mirrorRadius * Math.cos(mirrorPhase)
        const my = 0.5 + mirrorRadius * Math.sin(mirrorPhase)
        const mirrorAmountB = amountB * 0.6
        const mirrorAmountA = -mirrorAmountB * 0.5
        inject([mx, my], [mirrorAmountA, mirrorAmountB], Math.max(0.01, radiusScale * 0.8))
      }
    }

    function iterate(dt: number, time: number) {
      const iterations = Math.max(1, Math.floor(params.iterations as number))
      const texelSize = { width: 1 / width, height: 1 / height }
      for (let i = 0; i < iterations; i++) {
        bindTexture(gl, 0, field.read.texture)
        drawPass(
          simulationPass,
          (uniforms) => {
            setUniform1i(gl, uniforms.uCurrent, 0)
            setUniform2f(gl, uniforms.uTexelSize, texelSize.width, texelSize.height)
            setUniform1f(gl, uniforms.uDiffusionA, params.diffusionA as number)
            setUniform1f(gl, uniforms.uDiffusionB, params.diffusionB as number)
            setUniform1f(gl, uniforms.uFeed, params.feedRate as number)
            setUniform1f(gl, uniforms.uKill, params.killRate as number)
            setUniform1f(gl, uniforms.uDt, dt * (params.timeStep as number))
            setUniform1f(gl, uniforms.uNoiseStrength, params.noiseStrength as number)
            setUniform1f(gl, uniforms.uTime, time)
          },
          field.write.framebuffer,
          field.write,
        )
        field.swap()
        unbindTexture(gl, 0)
      }
    }

    function render(time: number) {
      bindTexture(gl, 0, field.read.texture)
      drawPass(renderPass, (uniforms) => {
        setUniform1i(gl, uniforms.uState, 0)
        setUniform1f(gl, uniforms.uExposure, params.exposure as number)
        setUniform1f(gl, uniforms.uContrast, params.contrast as number)
        const palette = paletteOptions[String(params.palette)] ?? 0
        setUniform1i(gl, uniforms.uPalette, palette)
        setUniform1f(gl, uniforms.uTime, time)
      })
      unbindTexture(gl, 0)
    }

    function inject(point: [number, number], amounts: [number, number], radius?: number) {
      bindTexture(gl, 0, field.read.texture)
      drawPass(
        injectPass,
        (uniforms) => {
          setUniform1i(gl, uniforms.uSource, 0)
          setUniform2f(gl, uniforms.uPoint, point[0], point[1])
          setUniform1f(gl, uniforms.uRadius, radius ?? (params.drawRadius as number))
          if (uniforms.uAmounts) {
            gl.uniform2f(uniforms.uAmounts, amounts[0], amounts[1])
          }
        },
        field.write.framebuffer,
        field.write,
      )
      field.swap()
      unbindTexture(gl, 0)
    }

    initializeField(Math.random() * 1000)

    return {
      resize(newWidth: number, newHeight: number) {
        width = Math.max(1, newWidth)
        height = Math.max(1, newHeight)
        disposeField(field)
        field = createField(width, height)
        initializeField(Math.random() * 1000)
      },
      update(deltaTime: number, elapsedTime: number) {
        autoSeed(deltaTime, elapsedTime)
        iterate(deltaTime, elapsedTime)
        render(elapsedTime)
      },
      dispose() {
        disposeField(field)
        gl.deleteProgram(simulationPass.program)
        gl.deleteProgram(renderPass.program)
        gl.deleteProgram(initPass.program)
        gl.deleteProgram(injectPass.program)
      },
      setParameters(next: ParameterRecord) {
        params = { ...params, ...next }
      },
      handlePointerEvent(event: EffectPointerEvent) {
        if (event.type === 'down' || (event.type === 'move' && event.state.isDown)) {
          const point: [number, number] = [event.state.ndcX, event.state.ndcY]
          const amountA = -0.3 * (params.drawBAmount as number) * 0.5
          const amountB = params.drawBAmount as number
          inject(point, [amountA, amountB])
        }
      },
    }
  },
}
