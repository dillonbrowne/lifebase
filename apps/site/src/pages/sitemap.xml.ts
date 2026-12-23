import { pages } from '../lib/docs'
import { url } from '../lib/product'
import { alternatives } from '../lib/alternatives'
import { useCases } from '../lib/useCases'

// Every static page is found at build time. Guides come from the documentation menu.
const files = Object.keys(import.meta.glob('./**/*.astro')).filter((file) => !file.includes('['))

export function GET() {
  const paths = [
    ...files.map((file) =>
      url(file.replace(/^\.\//, '').replace(/(index)?\.astro$/, (_, index) => (index ? '' : '/'))),
    ),
    ...pages.map((page) => page.href),
    ...alternatives.map((item) => url(`alternatives/${item.slug}/`)),
    ...useCases.map((item) => url(`use-cases/${item.slug}/`)),
  ].sort()
  const entries = paths.map(
    (path) => `<url><loc>${new URL(path, import.meta.env.SITE).href}</loc></url>`,
  )
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join('\n')}</urlset>`,
    { headers: { 'Content-Type': 'application/xml' } },
  )
}
