import GithubSlugger from 'github-slugger'
import { Lexer } from 'marked'
import { plainText } from './markdown'

export interface Chapter {
  raw: string
  headings: { id: string; title: string }[]
}

// Compute GitHub IDs once for the entire file. Resetting the slugger on each
// generated page breaks deep links to repeated headings such as "Examples".
export function chapters<Slug extends string>(
  source: string,
  first: Slug,
  starts: ReadonlyMap<string, Slug>,
) {
  const anchors = new Map<string, Slug>()
  const sections = new Map<Slug, Chapter>()
  const ids = new GithubSlugger()
  let active = first
  for (const token of Lexer.lex(source)) {
    let heading
    if (token.type === 'heading') {
      // Re-parsing the heading as a block would turn "1. Prepare" into a list.
      const title = plainText(token.tokens ?? Lexer.lexInline(token.text))
      const id = ids.slug(title)
      active = starts.get(id) ?? active
      anchors.set(id, active)
      heading = { id, title }
    }
    const section: Chapter = sections.get(active) ?? { raw: '', headings: [] }
    if (heading) section.headings.push(heading)
    section.raw += token.raw
    sections.set(active, section)
  }
  for (const [anchor, slug] of starts) {
    if (sections.get(slug)?.headings[0]?.id !== anchor)
      throw Error(`Missing or duplicate chapter: ${anchor}`)
  }
  return { anchors, sections }
}
