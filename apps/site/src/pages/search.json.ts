import { pages } from '../lib/docs'
import { plainText } from '@lifebase/content/markdown'
import type { SearchEntry } from '../lib/search'

export function GET() {
  const index: SearchEntry[] = pages.map(({ title, href, raw, file }) => ({
    title,
    href,
    text: file === 'LICENSE' ? raw.replace(/\s+/g, ' ') : plainText(raw),
  }))
  return Response.json(index)
}
