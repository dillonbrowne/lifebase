import { useSyncExternalStore } from 'react'

/** Phones either way up. Keep in step with the media queries in apps/studio/touch.css. */
const compact = () => matchMedia('(max-width: 700px), (max-height: 500px) and (pointer: coarse)')
function subscribe(change: () => void) {
  const query = compact()
  query.addEventListener('change', change)
  return () => query.removeEventListener('change', change)
}
export function useCompact() {
  return useSyncExternalStore(
    subscribe,
    () => compact().matches,
    () => false,
  )
}

/** Focusing a field opens the on-screen keyboard, so only do it unprompted with a mouse. */
export const finePointer = () => matchMedia('(pointer: fine)').matches

/** The on-screen keyboard covers fixed layouts on iPhone. Publish what is still visible to CSS. */
export function trackVisibleArea() {
  const view = window.visualViewport
  if (!view) return
  const root = document.documentElement
  const fit = () => {
    // Pinch zoom also shrinks this viewport. Leave the layout alone for that.
    if (view.scale > 1.01) return
    const covered = Math.max(0, root.clientHeight - view.height - view.offsetTop)
    root.style.setProperty('--visible-height', `${view.height}px`)
    root.style.setProperty('--covered', `${covered}px`)
  }
  fit()
  view.addEventListener('resize', fit)
  view.addEventListener('scroll', fit)
}
