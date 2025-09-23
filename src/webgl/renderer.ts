import { createFullscreenQuad, getGLContext } from './gl-utils'
import { PingPongTarget, RenderTarget } from './render-target'
import type { RenderTargetOptions } from './render-target'
import type {
  EffectDefinition,
  EffectInstance,
  EffectPointerEvent,
  ParameterRecord,
  PointerState,
  SharedResources,
} from './effect'

export interface RendererOptions {
  devicePixelRatio?: number
  onError?: (error: Error) => void
  maxDeltaTime?: number
}

export class WebGLRenderer {
  private readonly canvas: HTMLCanvasElement
  private readonly gl: WebGL2RenderingContext
  private readonly quad
  private readonly resources: SharedResources

  private effect: EffectInstance | null = null

  private running = false
  private rafHandle: number | null = null
  private lastTime = 0
  private readonly maxDeltaTime: number
  private readonly devicePixelRatio: number | undefined
  private readonly onError?: (error: Error) => void

  private pointerState: PointerState = {
    x: 0,
    y: 0,
    ndcX: 0,
    ndcY: 0,
    viewportWidth: 1,
    viewportHeight: 1,
    isDown: false,
    deltaX: 0,
    deltaY: 0,
    pressure: 0,
  }

  private readonly handleResize = () => this.resize()
  private readonly resizeObserver: ResizeObserver
  private readonly handleContextMenu = (event: Event) => event.preventDefault()
  private readonly handlePointerCancel = (event: PointerEvent) => {
    this.dispatchPointerEvent('cancel', event)
    this.pointerState.isDown = false
    if (this.canvas.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId)
    }
  }

  constructor(canvas: HTMLCanvasElement, options: RendererOptions = {}) {
    this.canvas = canvas
    this.gl = getGLContext(canvas)
    this.quad = createFullscreenQuad(this.gl)
    this.devicePixelRatio = options.devicePixelRatio
    this.maxDeltaTime = options.maxDeltaTime ?? 1 / 30
    this.onError = options.onError

    this.resources = {
      quad: this.quad,
      createRenderTarget: (opts) => new RenderTarget(this.gl, prepareRenderTargetOptions(opts)),
      createPingPongTarget: (opts) => new PingPongTarget(this.gl, prepareRenderTargetOptions(opts)),
    }

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas)
    window.addEventListener('resize', this.handleResize)

    canvas.addEventListener('pointerdown', this.handlePointerDown, { passive: false })
    canvas.addEventListener('pointermove', this.handlePointerMove, { passive: false })
    canvas.addEventListener('pointerup', this.handlePointerUp, { passive: false })
    canvas.addEventListener('pointerleave', this.handlePointerLeave)
    canvas.addEventListener('pointercancel', this.handlePointerCancel)
    canvas.addEventListener('contextmenu', this.handleContextMenu)

    this.resize()
  }

  get context(): WebGL2RenderingContext {
    return this.gl
  }

  start() {
    if (this.running) return
    this.running = true
    this.lastTime = performance.now()
    this.rafHandle = requestAnimationFrame(this.tick)
  }

  stop() {
    this.running = false
    if (this.rafHandle !== null) {
      cancelAnimationFrame(this.rafHandle)
      this.rafHandle = null
    }
  }

  dispose() {
    this.stop()

    this.effect?.dispose()
    this.effect = null
    this.quad.dispose()

    this.resizeObserver.disconnect()
    window.removeEventListener('resize', this.handleResize)

    const { canvas } = this
    canvas.removeEventListener('pointerdown', this.handlePointerDown)
    canvas.removeEventListener('pointermove', this.handlePointerMove)
    canvas.removeEventListener('pointerup', this.handlePointerUp)
    canvas.removeEventListener('pointerleave', this.handlePointerLeave)
    canvas.removeEventListener('pointercancel', this.handlePointerCancel)
    canvas.removeEventListener('contextmenu', this.handleContextMenu)
  }

  setEffect(definition: EffectDefinition, parameterDefaults: ParameterRecord) {
    try {
      this.effect?.dispose()
    } catch (error) {
      console.error('Failed to dispose previous effect', error)
    }

    try {
      this.effect = definition.create({
        gl: this.gl,
        canvas: this.canvas,
        resources: this.resources,
        initialParameters: parameterDefaults,
      })
    } catch (error) {
      this.effect = null
      this.reportError(error)
      return
    }

    if (this.effect?.resize) {
      this.effect.resize(this.canvas.width, this.canvas.height)
    }
    if (this.effect?.setParameters) {
      this.effect.setParameters(parameterDefaults)
    }
  }

  updateParameters(parameters: ParameterRecord) {
    this.effect?.setParameters?.(parameters)
  }

  private tick = (now: number) => {
    if (!this.running) return

    const deltaMs = now - this.lastTime
    this.lastTime = now
    const deltaTime = Math.min(deltaMs / 1000, this.maxDeltaTime)
    const elapsedTime = now / 1000

    try {
      this.effect?.update(deltaTime, elapsedTime)
    } catch (error) {
      this.reportError(error)
    }

    this.rafHandle = requestAnimationFrame(this.tick)
  }

  private resize() {
    const dpr = this.devicePixelRatio ?? window.devicePixelRatio ?? 1
    const rect = this.canvas.getBoundingClientRect()
    const width = Math.max(1, Math.floor(rect.width * dpr))
    const height = Math.max(1, Math.floor(rect.height * dpr))

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
      this.pointerState.viewportWidth = width
      this.pointerState.viewportHeight = height
      this.gl.viewport(0, 0, width, height)
      this.effect?.resize(width, height)
    }
  }

  private updatePointerState(event: PointerEvent): PointerState {
    const rect = this.canvas.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top

    const prevX = this.pointerState.x
    const prevY = this.pointerState.y

    const viewportWidth = this.canvas.width
    const viewportHeight = this.canvas.height

    const ndcX = rect.width > 0 ? x / rect.width : 0
    const ndcY = rect.height > 0 ? 1 - y / rect.height : 0

    this.pointerState = {
      x,
      y,
      ndcX: Math.min(1, Math.max(0, ndcX)),
      ndcY: Math.min(1, Math.max(0, ndcY)),
      viewportWidth,
      viewportHeight,
      isDown: this.pointerState.isDown,
      deltaX: x - prevX,
      deltaY: y - prevY,
      pressure: event.pressure ?? (this.pointerState.isDown ? 1 : 0),
    }

    return this.pointerState
  }

  private dispatchPointerEvent(type: EffectPointerEvent['type'], event: PointerEvent) {
    if (!this.effect?.handlePointerEvent) return
    const state = this.updatePointerState(event)
    this.effect.handlePointerEvent({ type, state, nativeEvent: event })
  }

  private handlePointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'mouse') {
      this.canvas.setPointerCapture(event.pointerId)
    }
    this.pointerState.isDown = true
    this.dispatchPointerEvent('down', event)
  }

  private handlePointerMove = (event: PointerEvent) => {
    this.dispatchPointerEvent('move', event)
  }

  private handlePointerUp = (event: PointerEvent) => {
    this.dispatchPointerEvent('up', event)
    this.pointerState.isDown = false
    if (this.canvas.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId)
    }
  }

  private handlePointerLeave = (event: PointerEvent) => {
    this.dispatchPointerEvent('leave', event)
    this.pointerState.isDown = false
  }

  private reportError(error: unknown) {
    if (error instanceof Error) {
      this.onError?.(error)
    } else {
      this.onError?.(new Error(String(error)))
    }
  }
}

export function extractParameterDefaults(definition?: EffectDefinition): ParameterRecord {
  if (!definition?.parameters) return {}

  const result: ParameterRecord = {}
  for (const parameter of definition.parameters) {
    switch (parameter.kind) {
      case 'range':
        result[parameter.key] = parameter.defaultValue
        break
      case 'toggle':
        result[parameter.key] = parameter.defaultValue
        break
      case 'select':
        result[parameter.key] = parameter.defaultValue
        break
      case 'color':
        result[parameter.key] = parameter.defaultValue
        break
      default:
        break
    }
  }
  return result
}

function prepareRenderTargetOptions(opts: RenderTargetOptions): RenderTargetOptions {
  return {
    ...opts,
    width: Math.max(1, Math.floor(opts.width)),
    height: Math.max(1, Math.floor(opts.height)),
  }
}
