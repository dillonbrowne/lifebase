import { useRef, useState } from 'react'
import { deviceStorage } from './storage'
export function usePanelWidth(key: string, min: number, max: number, initial: number) {
  const [width, set] = useState(() => {
    const stored = Number(deviceStorage.get(key))
    return stored >= min && stored <= max ? stored : initial
  })
  const start = useRef({ x: 0, width })
  function change(next: number) {
    const value = Math.round(Math.max(min, Math.min(max, next)))
    set(value)
    deviceStorage.set(key, String(value))
  }
  return {
    width,
    separator: (label: string, reverse = false) => (
      <div
        role="separator"
        aria-label={label}
        aria-orientation="vertical"
        tabIndex={0}
        aria-valuenow={width}
        aria-valuemin={min}
        aria-valuemax={max}
        className="resizeHandle"
        onDoubleClick={() => change(initial)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            change(width + ((e.key === 'ArrowRight') !== reverse ? 10 : -10))
          }
        }}
        onPointerDown={(e) => {
          start.current = { x: e.clientX, width }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            change(start.current.width + (e.clientX - start.current.x) * (reverse ? -1 : 1))
        }}
      />
    ),
  }
}
