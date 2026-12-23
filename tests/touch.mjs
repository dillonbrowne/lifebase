// Checks shared by the Studio and website tests for phones and tablets.
export const devices = {
  phone: { width: 390, height: 844 },
  small: { width: 320, height: 568 },
  landscape: { width: 844, height: 390 },
  tablet: { width: 820, height: 1180 },
}
export const touch = (device) => ({
  viewport: devices[device],
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 1,
  reducedMotion: 'reduce',
})

// Runs in the page. Returns what a person holding the device would trip over.
export function measure(width) {
  const found = []
  const name = (el) =>
    `${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className)
      .split(/\s+/)
      .filter((c) => c && !/[:[\]/]/.test(c))
      .slice(0, 3)
      .join(
        '.',
      )} "${(el.ariaLabel || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 32)}"`
  const dialogs = document.querySelectorAll('.modal, .menu, .pickerMenu, .selectMenu, .dateMenu')
  const root = [...dialogs].at(-1) ?? document.querySelector('.mobile aside') ?? document.body
  const wide = width
  // Mobile browsers widen the page to fit stray content, so compare with the device.
  if (Math.max(innerWidth, document.documentElement.scrollWidth) > wide + 1)
    found.push([
      'page-overflow',
      'document',
      Math.max(innerWidth, document.documentElement.scrollWidth) - wide,
    ])
  for (const el of root.querySelectorAll('main, section, form, .stack, .row, .panel, .modal, fieldset'))
    if (
      el.clientWidth &&
      el.scrollWidth > el.clientWidth + 1 &&
      getComputedStyle(el).overflowX === 'visible'
    ) {
      const box = el.getBoundingClientRect()
      if (box.left + el.scrollWidth > wide + 1 && !scroller(el))
        found.push(['overflow', name(el), el.scrollWidth - el.clientWidth])
    }
  function scroller(el) {
    for (let p = el.parentElement; p; p = p.parentElement)
      if (
        ['auto', 'scroll'].includes(getComputedStyle(p).overflowX) &&
        p.scrollWidth > p.clientWidth + 1 &&
        !p.matches('main, .modal')
      )
        return p
    return null
  }
  const controls = root.querySelectorAll(
    'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=menuitem], [role=option], label:has(input[type=checkbox])',
  )
  for (const el of controls) {
    if (
      el.closest('[inert], [aria-hidden=true], .sr-only, .skip-link:not(:focus)') ||
      el.matches('.columnSizer')
    )
      continue
    const style = getComputedStyle(el)
    if (!el.checkVisibility({ visibilityProperty: true }) || style.pointerEvents === 'none') continue
    const box = el.getBoundingClientRect()
    if (!box.width || !box.height || style.opacity === '0') continue
    if (el.tagName === 'A' && style.display === 'inline') continue
    if (el.matches('input[type=checkbox]') && el.closest('label')) continue
    let { width, height } = box
    // Count invisible padding that extends the touch area.
    for (const pseudo of ['::before', '::after']) {
      const p = getComputedStyle(el, pseudo)
      if (p.content === 'none' || p.position !== 'absolute') continue
      if (style.position === 'static' && p.inset === '0px' && el.offsetParent) {
        ;({ width, height } = el.offsetParent.getBoundingClientRect())
        continue
      }
      const grow = (a, b) => -Math.min(0, parseFloat(a) || 0) - Math.min(0, parseFloat(b) || 0)
      width += grow(p.left, p.right)
      height += grow(p.top, p.bottom)
    }
    // Seven calendar columns can't all be 44px wide on the smallest phone.
    if (Math.min(width, height) < 38 || Math.max(width, height) < 43.5)
      found.push(['target', name(el), `${Math.round(width)}x${Math.round(height)}`])
    if (box.right > wide + 1 && !scroller(el))
      found.push(['off-screen', name(el), Math.round(box.right - wide)])
    if (
      el.matches(
        'input:not([type=checkbox], [type=file], [type=color], [type=range]), textarea, select',
      ) &&
      parseFloat(style.fontSize) < 16
    )
      found.push(['zoom', name(el), style.fontSize])
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    if (x > 0 && x < wide && y > 0 && y < innerHeight) {
      const hit = document.elementFromPoint(x, y)
      if (
        hit &&
        !el.contains(hit) &&
        !hit.contains(el) &&
        !hit.closest('label')?.contains(el) &&
        // Scrolling brings these out from under a sticky bar.
        !hit.closest('.formFooter, .appearanceFooter, .dialogHead, .toolbar') &&
        !scrolledOut(el, x, y)
      )
        found.push(['covered', name(el), 'by ' + name(hit)])
    }
  }
  function scrolledOut(el, x, y) {
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (getComputedStyle(p).overflow === 'visible') continue
      const b = p.getBoundingClientRect()
      if (x < b.left || x > b.right || y < b.top || y > b.bottom) return true
    }
    return false
  }
  for (const el of root.querySelectorAll('p, small, span, strong, h1, h2, h3, label, td, li')) {
    if (
      !el.childElementCount &&
      el.textContent.trim() &&
      el.getBoundingClientRect().width &&
      parseFloat(getComputedStyle(el).fontSize) < 11
    )
      found.push(['tiny-text', name(el), getComputedStyle(el).fontSize])
  }
  const modal = document.querySelector('.modal')
  if (modal && modal.scrollWidth > modal.clientWidth + 1)
    found.push(['overflow', 'modal', modal.scrollWidth - modal.clientWidth])
  return found
}
