import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { effects, getEffectById } from './effects'
import type { ParameterDefinition, ParameterRecord } from './webgl/effect'
import { WebGLRenderer, extractParameterDefaults } from './webgl/renderer'

const INITIAL_EFFECT_ID = effects[0]?.id

function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const rendererRef = useRef<WebGLRenderer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [activeEffectId, setActiveEffectId] = useState<string>(INITIAL_EFFECT_ID ?? '')
  const [parameters, setParameters] = useState<ParameterRecord>(() => {
    const effect = INITIAL_EFFECT_ID ? getEffectById(INITIAL_EFFECT_ID) : undefined
    return extractParameterDefaults(effect)
  })

  const activeEffect = useMemo(() => getEffectById(activeEffectId), [activeEffectId])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const renderer = new WebGLRenderer(canvas, {
      onError: (err) => setError(err.message),
      maxDeltaTime: 1 / 24,
    })

    rendererRef.current = renderer
    renderer.start()

    return () => {
      renderer.dispose()
      rendererRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!canvasRef.current) return
    const renderer = rendererRef.current
    const effect = activeEffect
    if (!renderer || !effect) return

    const defaults = extractParameterDefaults(effect)
    renderer.setEffect(effect, defaults)
    renderer.updateParameters(defaults)
    setParameters(defaults)
    setError(null)
  }, [activeEffect])

  useEffect(() => {
    const renderer = rendererRef.current
    if (!renderer || !activeEffect) return
    renderer.updateParameters(parameters)
  }, [parameters, activeEffect])

  const handleParameterChange = (parameter: ParameterDefinition, value: number | string | boolean) => {
    setParameters((prev) => ({
      ...prev,
      [parameter.key]: value,
    }))
  }

  const renderParameterControl = (parameter: ParameterDefinition) => {
    const value = parameters[parameter.key]
    switch (parameter.kind) {
      case 'range':
        const numericValue = typeof value === 'number' ? value : parameter.defaultValue
        return (
          <label key={parameter.key} className="control">
            <span>{parameter.label}</span>
            <input
              type="range"
              min={parameter.min}
              max={parameter.max}
              step={parameter.step}
              value={numericValue}
              onChange={(event) => handleParameterChange(parameter, Number.parseFloat(event.target.value))}
            />
            <span className="control-value">
              {numericValue.toFixed(2)}
            </span>
          </label>
        )
      case 'toggle':
        return (
          <label key={parameter.key} className="control toggle">
            <span>{parameter.label}</span>
            <input
              type="checkbox"
              checked={Boolean(value)}
              onChange={(event) => handleParameterChange(parameter, event.target.checked)}
            />
          </label>
        )
      case 'select':
        return (
          <label key={parameter.key} className="control select">
            <span>{parameter.label}</span>
            <select
              value={typeof value === 'string' ? value : parameter.defaultValue}
              onChange={(event) => handleParameterChange(parameter, event.target.value)}
            >
              {parameter.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )
      case 'color':
        return (
          <label key={parameter.key} className="control color">
            <span>{parameter.label}</span>
            <input
              type="color"
              value={typeof value === 'string' ? value : parameter.defaultValue}
              onChange={(event) => handleParameterChange(parameter, event.target.value)}
            />
          </label>
        )
      default:
        return null
    }
  }

  if (!activeEffect) {
    return (
      <div className="fallback">
        <h1>No effects registered</h1>
        <p>Add EffectDefinition instances under <code>src/effects</code> to get started.</p>
      </div>
    )
  }

  return (
    <div className="app">
      <canvas ref={canvasRef} className="webgl-canvas" />
      <div className="ui-layer">
        <div className="toolbar">
          <div className="toolbar-group">
            <label htmlFor="effect-selector">Effect</label>
            <select
              id="effect-selector"
              value={activeEffectId}
              onChange={(event) => setActiveEffectId(event.target.value)}
            >
              {effects.map((effect) => (
                <option key={effect.id} value={effect.id}>
                  {effect.name}
                </option>
              ))}
            </select>
          </div>
          {activeEffect.description && <p className="effect-description">{activeEffect.description}</p>}
        </div>
        {error && <div className="error-banner">{error}</div>}
        {activeEffect.parameters && activeEffect.parameters.length > 0 && (
          <div className="control-panel">
            {activeEffect.parameters.map((parameter) => renderParameterControl(parameter))}
          </div>
        )}
      </div>
    </div>
  )
}

export default App
