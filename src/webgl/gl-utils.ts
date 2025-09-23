export class WebGLError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WebGLError'
  }
}

export interface FullscreenQuad {
  vao: WebGLVertexArrayObject
  vertexCount: number
  dispose: () => void
}

export function getGLContext(canvas: HTMLCanvasElement): WebGL2RenderingContext {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  })

  if (!gl) {
    throw new WebGLError('WebGL2 context is unavailable on this device/browser.')
  }

  // Enable floating point framebuffer support if available. Many of the planned
  // effects rely on half/float precision buffers. We fail fast if the capability
  // is missing to avoid mysterious rendering bugs later.
  if (!gl.getExtension('EXT_color_buffer_float')) {
    throw new WebGLError('EXT_color_buffer_float is required but not supported by this context.')
  }

  return gl
}

export function createShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) {
    throw new WebGLError('Failed to create shader.')
  }
  gl.shaderSource(shader, source)
  gl.compileShader(shader)

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'Unknown shader compile error.'
    gl.deleteShader(shader)
    throw new WebGLError(log.trim())
  }

  return shader
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
): WebGLProgram {
  const vertexShader = createShader(gl, gl.VERTEX_SHADER, vertexSource)
  const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, fragmentSource)

  const program = gl.createProgram()
  if (!program) {
    gl.deleteShader(vertexShader)
    gl.deleteShader(fragmentShader)
    throw new WebGLError('Failed to create WebGL program.')
  }

  gl.attachShader(program, vertexShader)
  gl.attachShader(program, fragmentShader)
  gl.linkProgram(program)

  gl.deleteShader(vertexShader)
  gl.deleteShader(fragmentShader)

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'Unknown program link error.'
    gl.deleteProgram(program)
    throw new WebGLError(log.trim())
  }

  return program
}

export function createFullscreenQuad(gl: WebGL2RenderingContext): FullscreenQuad {
  const vao = gl.createVertexArray()
  const vbo = gl.createBuffer()

  if (!vao || !vbo) {
    if (vao) gl.deleteVertexArray(vao)
    if (vbo) gl.deleteBuffer(vbo)
    throw new WebGLError('Failed to create fullscreen quad resources.')
  }

  // A simple fullscreen triangle strip (two triangles) with UVs = position remapped in shader.
  const vertices = new Float32Array([
    -1, -1,
    1, -1,
    -1, 1,
    1, 1,
  ])

  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.bindVertexArray(null)
  gl.bindBuffer(gl.ARRAY_BUFFER, null)

  return {
    vao,
    vertexCount: 4,
    dispose: () => {
      gl.deleteVertexArray(vao)
      gl.deleteBuffer(vbo)
    },
  }
}

export interface TextureDescriptor {
  width: number
  height: number
  internalFormat?: number
  format?: number
  type?: number
  minFilter?: number
  magFilter?: number
  wrapS?: number
  wrapT?: number
}

export function createTexture(gl: WebGL2RenderingContext, descriptor: TextureDescriptor): WebGLTexture {
  const texture = gl.createTexture()
  if (!texture) {
    throw new WebGLError('Failed to create texture.')
  }

  const {
    width,
    height,
    internalFormat = gl.RGBA16F,
    format = gl.RGBA,
    type = gl.FLOAT,
    minFilter = gl.LINEAR,
    magFilter = gl.LINEAR,
    wrapS = gl.CLAMP_TO_EDGE,
    wrapT = gl.CLAMP_TO_EDGE,
  } = descriptor

  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, magFilter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT)
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, null)
  gl.bindTexture(gl.TEXTURE_2D, null)

  return texture
}
