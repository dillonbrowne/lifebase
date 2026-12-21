import { pages } from '../lib/docs'
import { url } from '../lib/product'

export function GET() {
  const paths = [
    url(),
    url('features/'),
    url('compare/'),
    url('docs/'),
    ...pages.map((page) => page.href),
  ]
  const entries = paths.map(
    (path) => `<url><loc>${new URL(path, import.meta.env.SITE).href}</loc></url>`,
  )
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join('\n')}</urlset>`,
    { headers: { 'Content-Type': 'application/xml' } },
  )
}
