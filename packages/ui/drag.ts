import { useEffect, useRef, type RefObject } from 'react'

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const ease = 'cubic-bezier(0.23, 1, 0.32, 1)'

/**
 * Slides an element out from wherever a finger left it, then closes it.
 * Puts it back afterwards, because a drawer is the same element the next time it opens.
 */
export async function slideAway(el: HTMLElement | null, to: string, close: () => void) {
  const slide =
    el && !still()
      ? el.animate([{ translate: el.style.translate || '0 0' }, { translate: to }], {
          duration: 190,
          easing: 'cubic-bezier(0.4, 0, 1, 1)',
          fill: 'forwards',
        })
      : undefined
  await slide?.finished.catch(() => {})
  close()
  requestAnimationFrame(() => {
    slide?.cancel()
    if (el) el.style.translate = ''
  })
}

/** Something under the finger that needs the movement for itself. */
function busy(target: Element, el: HTMLElement, down: boolean) {
  if (target.closest('input, textarea, select, [contenteditable=true], canvas, video, [role=separator]'))
    return true
  for (let p: Element | null = target; p; p = p === el ? null : p.parentElement) {
    if (down ? p.scrollTop > 0 : p.scrollLeft > 0) return true
    if (!down && p.scrollWidth > p.clientWidth + 1 && getComputedStyle(p).overflowX !== 'visible')
      return true
  }
  return false
}

/** Lets a finger push a sheet down, or a drawer left, to close it. */
export function useDragAway(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
  direction: 'down' | 'left',
  leave: () => void,
) {
  const latest = useRef(leave)
  useEffect(() => {
    latest.current = leave
  })
  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    const down = direction === 'down'
    let start: { x: number; y: number; at: number } | undefined
    let moved = 0
    let dragging = false
    function begin(e: TouchEvent) {
      const touch = e.touches[0]
      dragging = false
      moved = 0
      start =
        touch && e.touches.length === 1 && e.target instanceof Element && el && !busy(e.target, el, down)
          ? { x: touch.clientX, y: touch.clientY, at: e.timeStamp }
          : undefined
    }
    function move(e: TouchEvent) {
      const touch = e.touches[0]
      if (!start || !touch || !el) return
      const x = touch.clientX - start.x
      const y = touch.clientY - start.y
      const [along, across] = down ? [y, x] : [-x, y]
      if (!dragging) {
        if (!along && !across) return
        // Decide on the first movement. Once the browser starts to scroll it can't be taken back.
        if (along <= 0 || Math.abs(across) > along) {
          start = undefined
          return
        }
        dragging = true
      }
      if (e.cancelable) e.preventDefault()
      moved = Math.max(0, along)
      el.style.translate = down ? `0 ${moved}px` : `${-moved}px 0`
    }
    function end(e: TouchEvent) {
      if (!start || !dragging || !el) return
      const speed = moved / Math.max(1, e.timeStamp - start.at)
      const size = down ? el.offsetHeight : el.offsetWidth
      start = undefined
      if (e.type === 'touchend' && (moved > Math.min(150, size * 0.35) || (speed > 0.5 && moved > 24))) {
        latest.current()
        return
      }
      const from = el.style.translate
      el.style.translate = ''
      if (!still())
        el.animate([{ translate: from }, { translate: '0 0' }], { duration: 220, easing: ease })
    }
    el.addEventListener('touchstart', begin, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    return () => {
      el.removeEventListener('touchstart', begin)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
  }, [ref, enabled, direction])
}
