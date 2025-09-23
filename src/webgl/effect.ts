import type { FullscreenQuad } from './gl-utils'
import type { RenderTarget, PingPongTarget } from './render-target'

export type PointerEventType = 'down' | 'up' | 'move' | 'leave' | 'cancel'

export interface PointerState {
  x: number
  y: number
  ndcX: number
  ndcY: number
  viewportWidth: number
  viewportHeight: number
  isDown: boolean
  deltaX: number
  deltaY: number
  pressure: number
}

export interface EffectPointerEvent {
  type: PointerEventType
  state: PointerState
  nativeEvent: PointerEvent
}

export type ParameterKind = 'range' | 'toggle' | 'select' | 'color'

export interface BaseParameter {
  key: string
  label: string
  kind: ParameterKind
}

export interface RangeParameter extends BaseParameter {
  kind: 'range'
  min: number
  max: number
  step: number
  defaultValue: number
}

export interface ToggleParameter extends BaseParameter {
  kind: 'toggle'
  defaultValue: boolean
}

export interface SelectParameter extends BaseParameter {
  kind: 'select'
  options: { label: string; value: string }[]
  defaultValue: string
}

export interface ColorParameter extends BaseParameter {
  kind: 'color'
  defaultValue: string
}

export type ParameterDefinition = RangeParameter | ToggleParameter | SelectParameter | ColorParameter

export type ParameterRecord = Record<string, number | boolean | string>

export interface SharedResources {
  quad: FullscreenQuad
  createRenderTarget: (options: { width: number; height: number; depth?: boolean }) => RenderTarget
  createPingPongTarget: (options: { width: number; height: number; depth?: boolean }) => PingPongTarget
}

export interface EffectCreateContext {
  gl: WebGL2RenderingContext
  canvas: HTMLCanvasElement
  resources: SharedResources
  initialParameters: ParameterRecord
}

export interface EffectInstance {
  resize: (width: number, height: number) => void
  update: (deltaTime: number, elapsedTime: number) => void
  dispose: () => void
  setParameters?: (parameters: ParameterRecord) => void
  handlePointerEvent?: (event: EffectPointerEvent) => void
}

export interface EffectDefinition {
  id: string
  name: string
  description?: string
  parameters?: ParameterDefinition[]
  create: (context: EffectCreateContext) => EffectInstance
}
