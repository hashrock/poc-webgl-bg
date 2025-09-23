import type { EffectDefinition } from '../webgl/effect'
import { placeholderGradientEffect } from './placeholderGradient'

export const effects: EffectDefinition[] = [placeholderGradientEffect]

export function getEffectById(id: string): EffectDefinition | undefined {
  return effects.find((effect) => effect.id === id)
}
