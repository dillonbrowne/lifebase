// Keep the optional hero effect independent of navigation and the product tour.
async function hero() {
  const el = document.querySelector('.hero__window[data-fx]')
  if (!el) return
  const { mountAll } = await import('./effects/fx.js')
  const [effect] = await mountAll(el)
  if (!effect || el.dataset.fxFallback) return

  const still = matchMedia('(max-width: 639px), (prefers-reduced-motion: reduce)')
  const control = el.querySelector('.loop-pause')
  let paused = false
  function update() {
    if (still.matches || paused) effect.pause()
    else effect.resume()
    control.hidden = still.matches
    control.setAttribute('aria-label', paused ? 'Play animation' : 'Pause animation')
    control.classList.toggle('is-paused', paused)
  }
  control.addEventListener('click', () => {
    paused = !paused
    update()
  })
  still.addEventListener('change', update)
  update()
}

hero().catch(console.warn)
import('./moments/moments.js').catch(console.warn)

// Group words by their actual line after the font loads. Restore the original
// heading when the entrance finishes so resizing and text selection stay native.
async function enter() {
  const section = document.querySelector('.hero[data-enter]')
  const heading = section.querySelector('h1')
  if (!document.documentElement.classList.contains('m-enter') || section.getBoundingClientRect().bottom < 0) {
    section.classList.add('is-still', 'is-entered')
    return
  }
  await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 250))])
  if (document.documentElement.classList.contains('m-enter-done')) {
    section.classList.add('is-entered')
    return
  }
  const copy = heading.cloneNode(true)
  const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT)
  const nodes = []
  while (walker.nextNode()) nodes.push(walker.currentNode)
  for (const node of nodes) {
    node.replaceWith(...node.textContent.split(/(\s+)/).map((text) => {
      if (!text.trim()) return text
      const mask = document.createElement('span')
      const word = document.createElement('span')
      mask.className = 'm-w'
      mask.setAttribute('aria-hidden', 'true')
      word.className = 'm-w__in'
      word.textContent = text
      mask.append(word)
      return mask
    }))
  }
  copy.setAttribute('aria-label', heading.textContent.replace(/\s+/g, ' ').trim())
  heading.replaceWith(copy)
  section.classList.add('is-entering')
  try {
    const lines = []
    let top = -Infinity
    for (const mask of copy.querySelectorAll('.m-w')) {
      const y = mask.getBoundingClientRect().top
      if (Math.abs(y - top) > 3) {
        top = y
        lines.push([])
      }
      lines.at(-1).push(mask.firstElementChild)
    }
    const easing = 'cubic-bezier(.22, 1, .36, 1)'
    const step = Math.min(80, 240 / Math.max(1, lines.length - 1))
    const animations = lines.flatMap((line, i) => line.map((word) =>
      word.animate({ transform: ['translateY(calc(100% + .2em))', 'none'] },
        { duration: 700, delay: 80 + i * step, easing, fill: 'backwards' }),
    ))
    const after = 300 + (lines.length - 1) * step
    section.querySelectorAll('.pill, .hero__lead, .btn-row > *').forEach((el, i) => {
      animations.push(el.animate({ opacity: [0, 1], translate: ['0 12px', 'none'] },
        { duration: 520, delay: i ? after + (i - 1) * 60 : 40, easing, fill: 'backwards' }))
    })
    await Promise.allSettled(animations.map((a) => a.finished))
  } finally {
    copy.replaceWith(heading)
    section.classList.remove('is-entering')
    section.classList.add('is-entered')
  }
}
enter().catch(console.warn)
