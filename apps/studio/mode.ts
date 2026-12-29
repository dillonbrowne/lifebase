import type { StudioMode } from '../../packages/contracts'
import type { Directory } from '../../packages/contracts/access'

// Decide once when opening the app. Rotating a phone or resizing the window
// must not change the active interface or the destination of a preference write.
export function mobileSession() {
  return (
    matchMedia('(max-width: 900px), (pointer: coarse)').matches ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
}

export function openingMode(
  mobile: boolean,
  saved: StudioMode | undefined,
  account: boolean,
  directory?: Pick<Directory, 'administrator'>,
): StudioMode {
  if (mobile) return 'user'
  return saved ?? (!account || directory?.administrator ? 'studio' : 'user')
}
