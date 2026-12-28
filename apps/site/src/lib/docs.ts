import { statSync } from 'node:fs'
import { chapters } from '@lifebase/content/chapters'
import { Marked, Renderer, type Tokens } from 'marked'
import { doc, repo } from './product'
import { menu, type Guide, type Slug } from './guides'
import { localLink } from '@lifebase/content/links'

const readme = 'README.md'
const sources = import.meta.glob<string>(
  [
    '../../../../docs/**/*.md',
    '../../../../packages/sdk/README.md',
    '../../../../deploy/helm/lifebase/README.md',
    '../../../../{README,CONTRIBUTING,SECURITY,SUPPORT,CHANGELOG}.md',
    '../../../../LICENSE',
  ],
  { query: '?raw', import: 'default', eager: true },
)
const images = import.meta.glob<ImageMetadata>('../../../../docs/images/**/*.{webp,png,jpg,jpeg}', {
  import: 'default',
  eager: true,
})
const root = '../../../../'
function source(file: string) {
  const text = sources[root + file]
  if (!text) throw Error(`Missing documentation: ${file}`)
  return text
}
export function screenshot(file: string) {
  const image = images[root + 'docs/images/' + file]
  if (!image) throw new Error(`Missing screenshot: ${file}`)
  return image
}
const starts = new Map<string, Slug>()
const guides = new Map<string, Slug>()
const slugs = new Set<Slug>()
for (const [slug, , path] of Object.values(menu).flat()) {
  if (slugs.has(slug) || (path.startsWith('#') ? starts.has(path.slice(1)) : guides.has(path)))
    throw Error(`Duplicate guide: ${slug}`)
  slugs.add(slug)
  if (path.startsWith('#')) starts.set(path.slice(1), slug)
  else guides.set(path, slug)
}
const { sections, anchors } = chapters(source(readme), 'overview', starts)
for (const path of Object.keys(sources)) {
  const file = path.slice(root.length)
  if (file !== readme && !guides.has(file)) throw Error(`Unlisted guide: ${file}`)
}

function resolve(from: string, href: string) {
  const local = localLink(from, href)
  if (!local) return href
  const { file, hash } = local
  const target = file === readme ? (hash ? anchors.get(hash) : 'overview') : guides.get(file)
  const fragment = hash ? '#' + encodeURIComponent(hash) : ''
  if (target) return doc(target) + fragment
  const entry = statSync('../../' + file, { throwIfNoEntry: false })
  if (file.endsWith('.md') || !entry) throw Error(`${from}: unmapped link ${href}`)
  return `${repo}/${entry.isDirectory() ? 'tree' : 'blob'}/main/${file}${fragment}`
}
const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
function render([slug, title, path]: Guide) {
  const file = path.startsWith('#') ? readme : path
  const chapter =
    file === readme
      ? sections.get(slug)
      : chapters(source(file), slug, new Map<string, Slug>()).sections.get(slug)
  if (!chapter) throw Error(`Missing chapter ${slug}`)
  const { raw, headings } = chapter
  const toc: typeof headings = []
  let base = 0
  let index = 0
  const renderer = new Renderer()
  renderer.heading = function (token: Tokens.Heading) {
    const item = headings[index++]
    if (!item) throw Error(`Unmapped heading in ${file}: ${token.text}`)
    if (!base) {
      base = token.depth
      return ''
    }
    const depth = Math.max(2, token.depth - base + 1)
    if (depth === 2) toc.push(item)
    return `<h${depth} id="${escape(item.id)}">${this.parser.parseInline(token.tokens)}</h${depth}>`
  }
  renderer.link = function (token) {
    return Renderer.prototype.link.call(this, { ...token, href: resolve(file, token.href) })
  }
  renderer.image = ({ href, text }) => {
    const image = images[root + localLink(file, href)?.file]
    if (!image) throw Error(`Unmapped image: ${href}`)
    return `<img src="${image.src}" width="${image.width}" height="${image.height}" alt="${escape(text)}">`
  }
  renderer.html = ({ text }) => escape(text)
  // Wide tables scroll sideways, so keyboard users need to be able to focus them.
  renderer.table = function (token) {
    return Renderer.prototype.table.call(this, token).replace('<table>', '<table tabindex="0">')
  }
  const html =
    file === 'LICENSE'
      ? `<pre class="license">${escape(raw)}</pre>`
      : new Marked({ renderer }).parse(raw, { async: false })
  return { slug, title, file, toc, html, heading: headings[0]?.id ?? slug, href: doc(slug), raw }
}
// Rewrite links outside code so a guide's Markdown works away from the repository.
export function linked(
  { file, raw }: { file: string; raw: string },
  absolute: (href: string) => string,
) {
  if (file === 'LICENSE') return raw
  return raw.replace(
    /```[\s\S]*?```|`[^`\n]+`|(!?)\[([^\]]*)\]\(([^)\s]+)\)/g,
    (match, image: string | undefined, text: string, href: string | undefined) => {
      if (href === undefined) return match
      if (!image) return `[${text}](${absolute(resolve(file, href).replace(/\/(?=#|$)/, '/index.md'))})`
      const source = images[root + localLink(file, href)?.file]
      if (!source) throw Error(`Unmapped image: ${href}`)
      return `![${text}](${absolute(source.src)})`
    },
  )
}
export const groups = Object.entries(menu).map(([name, items]) => ({ name, pages: items.map(render) }))
export const pages = groups.flatMap((group) => group.pages)
