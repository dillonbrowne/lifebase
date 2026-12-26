import { useEffect, useState } from 'react'
import { createHashHistory } from '@tanstack/react-router'
import { leaveTopLayer, openLayers, watchLayers } from '../../packages/ui'

declare module '@tanstack/react-router' {
  interface HistoryState {
    layer?: boolean
  }
}

// Earlier workers can serve a cached "/" after sign-in. A one-use query bypasses
// both that route and the browser's document cache. Restore the offline URL before
// the router starts, remembering the attempt only for the life of this document.
export const freshShell = location.pathname === '/' && /^\?studio=\d+$/.test(location.search)
if (freshShell) window.history.replaceState(window.history.state, '', '/' + location.hash)
export function openStudio(hash = '') {
  location.replace(`/?studio=${Date.now()}${hash}`)
}

export const history = createHashHistory()

/*
 * Back on a phone closes the open dialog or drawer instead of leaving the page underneath.
 * One extra history entry with the same address stands for whatever is open.
 */
const touchscreen = matchMedia('(pointer: coarse)')
const covered = () => !!history.location.state.layer
// Our own step back over that entry is on its way. Navigation has to wait for it.
let returning: ReturnType<typeof setTimeout> | undefined
let next: string | undefined
function returned() {
  clearTimeout(returning)
  returning = undefined
  const path = next
  next = undefined
  if (path) history.push(path)
  else settle()
}
function settle() {
  if (returning) return
  if (openLayers() && !covered()) {
    if (touchscreen.matches) history.push(history.location.pathname, { layer: true })
  } else if (!openLayers() && covered()) {
    returning = setTimeout(returned, 700)
    history.back()
  }
}
// Closing a dialog is often the first half of opening a page, so wait for the second half.
const settleSoon = () => void setTimeout(settle)
watchLayers(settleSoon)
history.subscribe(({ action }) => {
  if (action.type === 'PUSH' || action.type === 'REPLACE') return
  if (returning) returned()
  // It says when it has gone, or when it asks a question first.
  else if (openLayers() && !covered()) leaveTopLayer()
  else settleSoon()
})
// Reloading with a dialog open leaves its entry behind.
settleSoon()

export function navigate(path: string) {
  if (returning) next = path
  else if (covered()) history.replace(path)
  else history.push(path)
}
export function goBack(fallback: string) {
  if (history.canGoBack()) history.back()
  else navigate(fallback)
}

/* Returning to a page brings back where it was scrolled and how it was set up. */
const entry = () => String(history.location.state.__TSR_key ?? '')
const scrolls = new Map<string, number>()
let restoring = false
export function rememberScroll(top: number) {
  if (!restoring) scrolls.set(entry(), top)
}
export function restoreScroll(main: HTMLElement) {
  const top = scrolls.get(entry()) ?? 0
  main.scrollTop = top
  if (main.scrollTop >= top - 1) return
  // Tables and pictures arrive a moment later. Keep trying until they fit or a finger takes over.
  restoring = true
  const until = performance.now() + 1500
  let frame = 0
  const stop = () => {
    restoring = false
    cancelAnimationFrame(frame)
    for (const type of ['touchstart', 'wheel', 'keydown']) main.removeEventListener(type, stop)
  }
  const attempt = () => {
    main.scrollTop = top
    if (main.scrollTop >= top - 1 || performance.now() > until) stop()
    else frame = requestAnimationFrame(attempt)
  }
  for (const type of ['touchstart', 'wheel', 'keydown'])
    main.addEventListener(type, stop, { passive: true })
  frame = requestAnimationFrame(attempt)
  return stop
}

const kept = new Map<string, unknown>()
/** State that survives leaving a page and coming back to it, but not opening it afresh. */
export function useKept<T>(name: string | undefined, initial: () => T) {
  const [slot] = useState(() => name && `${entry()}:${name}`)
  const [value, set] = useState<T>(() => (slot && kept.has(slot) ? (kept.get(slot) as T) : initial()))
  useEffect(() => {
    if (slot) kept.set(slot, value)
  }, [slot, value])
  return [value, set] as const
}
