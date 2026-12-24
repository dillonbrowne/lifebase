// Runs before the first paint, so opening the app in the dark theme doesn't flash white.
;(() => {
  let theme
  try {
    theme = localStorage.getItem('theme')
  } catch {}
  if (!theme) return
  document.documentElement.dataset.theme = theme
  const dark =
    theme === 'Dark' || (theme === 'System' && matchMedia('(prefers-color-scheme: dark)').matches)
  if (dark) document.querySelector('meta[name=theme-color]')?.setAttribute('content', '#141414')
})()
