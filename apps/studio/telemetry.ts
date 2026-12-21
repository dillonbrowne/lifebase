import type { Measurement } from '../../packages/contracts/health'
import { api } from './store'

export function startMeasurements() {
  const queue: Measurement[] = []
  let stopped = false
  function record({ event, value }: Measurement) {
    if (!stopped && queue.length < 32 && Number.isFinite(value))
      queue.push({ event, value: Math.min(600000, Math.max(0, value)) })
  }
  function flush() {
    if (queue.length) void api.sendMetrics(queue.splice(0)).catch(() => undefined)
  }
  function exception() {
    record({ event: 'exception', value: 1 })
  }
  function navigate() {
    const start = performance.now()
    requestAnimationFrame(() =>
      requestAnimationFrame(() => record({ event: 'navigation', value: performance.now() - start })),
    )
  }
  api.onMeasurement = record
  const timer = setInterval(flush, 10000)
  window.addEventListener('error', exception)
  window.addEventListener('unhandledrejection', exception)
  window.addEventListener('hashchange', navigate)
  document.addEventListener('visibilitychange', flush)
  void import('web-vitals')
    .then(({ onINP, onLCP, onCLS, onFCP, onTTFB }) => {
      if (stopped) return
      for (const watch of [onINP, onLCP, onCLS, onFCP, onTTFB])
        watch(({ name, value }) => record({ event: name, value }))
    })
    .catch(() => undefined)
  return () => {
    stopped = true
    delete api.onMeasurement
    clearInterval(timer)
    window.removeEventListener('error', exception)
    window.removeEventListener('unhandledrejection', exception)
    window.removeEventListener('hashchange', navigate)
    document.removeEventListener('visibilitychange', flush)
  }
}
