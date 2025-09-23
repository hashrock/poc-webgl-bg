import { createTexture, type TextureDescriptor, WebGLError } from './gl-utils'

export interface RenderTargetOptions extends TextureDescriptor {
  depth?: boolean
}

export class RenderTarget {
  readonly gl: WebGL2RenderingContext
  readonly framebuffer: WebGLFramebuffer
  readonly texture: WebGLTexture
  readonly depthBuffer: WebGLRenderbuffer | null
  width: number
  height: number
  private readonly descriptor: Required<Omit<RenderTargetOptions, 'depth'>>
  
  constructor(gl: WebGL2RenderingContext, options: RenderTargetOptions) {
    this.gl = gl
    this.width = options.width
    this.height = options.height
    this.descriptor = {
      width: options.width,
      height: options.height,
      internalFormat: options.internalFormat ?? gl.RGBA16F,
      format: options.format ?? gl.RGBA,
      type: options.type ?? gl.FLOAT,
      minFilter: options.minFilter ?? gl.LINEAR,
      magFilter: options.magFilter ?? gl.LINEAR,
      wrapS: options.wrapS ?? gl.CLAMP_TO_EDGE,
      wrapT: options.wrapT ?? gl.CLAMP_TO_EDGE,
    }

    const framebuffer = gl.createFramebuffer()
    if (!framebuffer) {
      throw new WebGLError('Failed to create framebuffer object.')
    }
    this.framebuffer = framebuffer

    this.texture = createTexture(gl, this.descriptor)

    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0)

    if (options.depth) {
      const depthBuffer = gl.createRenderbuffer()
      if (!depthBuffer) {
        throw new WebGLError('Failed to create depth buffer.')
      }
      this.depthBuffer = depthBuffer
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer)
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, options.width, options.height)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthBuffer)
    } else {
      this.depthBuffer = null
    }

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new WebGLError(`Framebuffer is incomplete: 0x${status.toString(16)}`)
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindRenderbuffer(gl.RENDERBUFFER, null)
  }

  resize(width: number, height: number) {
    if (width === this.width && height === this.height) return

    this.width = width
    this.height = height
    this.descriptor.width = width
    this.descriptor.height = height

    const { gl } = this
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    const { internalFormat, format, type } = this.descriptor
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, null)
    gl.bindTexture(gl.TEXTURE_2D, null)

    if (this.depthBuffer) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthBuffer)
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height)
      gl.bindRenderbuffer(gl.RENDERBUFFER, null)
    }
  }

  bind() {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.framebuffer)
  }

  dispose() {
    const { gl } = this
    gl.deleteFramebuffer(this.framebuffer)
    gl.deleteTexture(this.texture)
    if (this.depthBuffer) {
      gl.deleteRenderbuffer(this.depthBuffer)
    }
  }
}

export class PingPongTarget {
  readonly gl: WebGL2RenderingContext
  readonly targets: [RenderTarget, RenderTarget]
  private index = 0

  constructor(gl: WebGL2RenderingContext, options: RenderTargetOptions) {
    this.gl = gl
    this.targets = [new RenderTarget(gl, options), new RenderTarget(gl, options)]
  }

  get read(): RenderTarget {
    return this.targets[this.index ^ 1]
  }

  get write(): RenderTarget {
    return this.targets[this.index]
  }

  swap() {
    this.index ^= 1
  }

  resize(width: number, height: number) {
    for (const target of this.targets) {
      target.resize(width, height)
    }
  }

  dispose() {
    for (const target of this.targets) {
      target.dispose()
    }
  }
}
