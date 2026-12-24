import { useEffect, useRef } from 'react'

/** Dialogs and drawers that are open, oldest first. Back closes the last one. */
type Layer = { leave: () => void }
const layers: Layer[] = []
const watchers = new Set<() => void>()
function changed() {
  for (const fn of watchers) fn()
}
export function useLayer(open: boolean, leave: () => void) {
  const latest = useRef(leave)
  useEffect(() => {
    latest.current = leave
  })
  useEffect(() => {
    if (!open) return
    const layer = { leave: () => latest.current() }
    layers.push(layer)
    changed()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      changed()
    }
  }, [open])
}
export const openLayers = () => layers.length
export const leaveTopLayer = () => layers.at(-1)?.leave()
export function watchLayers(fn: () => void) {
  watchers.add(fn)
  return () => {
    watchers.delete(fn)
  }
}
