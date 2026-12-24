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

/**
 * To show the text being edited, Safari pushes the whole app up and the header off the screen.
 * Scroll the page under the header by that distance instead. The text stays where it was put.
 */
function keepHeader(view: VisualViewport) {
  const pushed = view.offsetTop
  const main = document.activeElement?.closest('main')
  if (pushed < 1 || !main) return
  const root = document.documentElement
  root.style.setProperty('--covered', `${Math.max(0, root.clientHeight - view.height)}px`)
  // A short page may have nowhere to go. Leave Safari's position rather than hide the text.
  if (main.scrollHeight - main.clientHeight - main.scrollTop < pushed) return
  main.scrollTop += pushed
  window.scrollTo(0, 0)
}

/** Safari doesn't know about the tools over the keyboard, or that the phone was turned while typing. */
function showCaret() {
  const field = document.activeElement
  const caret = field instanceof HTMLElement && field.isContentEditable && getSelection()?.anchorNode
  const place = caret ? (caret instanceof Element ? caret : caret.parentElement) : field
  if (place !== document.body) place?.scrollIntoView({ block: 'nearest' })
}

/** The on-screen keyboard covers fixed layouts on iPhone. Publish what is still visible to CSS. */
export function trackVisibleArea() {
  const view = window.visualViewport
  if (!view) return
  const root = document.documentElement
  let last = 0
  const fit = () => {
    // Pinch zoom also shrinks this viewport. Leave the layout alone for that.
    if (view.scale > 1.01) return
    const covered = Math.max(0, root.clientHeight - view.height - view.offsetTop)
    root.style.setProperty('--visible-height', `${view.height}px`)
    root.style.setProperty('--covered', `${covered}px`)
    // A phone on its side has room for a line or two over the keyboard. Give it all to the text.
    const keyboard = root.clientHeight - view.height
    root.toggleAttribute('data-cramped', keyboard > 60 && view.height < 200)
    keepHeader(view)
    if (keyboard > 60 && keyboard !== last) requestAnimationFrame(showCaret)
    last = keyboard
  }
  fit()
  view.addEventListener('resize', fit)
  view.addEventListener('scroll', fit)
}
