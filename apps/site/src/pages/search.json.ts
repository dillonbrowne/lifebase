import { pages } from '../lib/docs'
import type { SearchEntry } from '../lib/search'

export function GET() {
  const index: SearchEntry[] = pages.map(({ title, href, raw }) => ({
    title,
    href,
    text: raw
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[`*#]/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  }))
  return Response.json(index)
}
