import { url } from '../lib/product'

export function GET() {
  const sitemap = new URL(url('sitemap.xml'), import.meta.env.SITE).href
  return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${sitemap}\n`, {
    headers: { 'Content-Type': 'text/plain' },
  })
}
