import type { EffectDefinition } from '../webgl/effect'
import { navierStokesEffect } from './fluidNavierStokes'
import { placeholderGradientEffect } from './placeholderGradient'

export const effects: EffectDefinition[] = [navierStokesEffect, placeholderGradientEffect]

export function getEffectById(id: string): EffectDefinition | undefined {
  return effects.find((effect) => effect.id === id)
}
