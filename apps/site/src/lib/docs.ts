import { posix } from 'node:path'
import { existsSync } from 'node:fs'
import GithubSlugger from 'github-slugger'
import { Marked, Renderer, type Tokens } from 'marked'
import { doc, repo } from './product'
import studio from '../../../../docs/images/studio.webp'
import recovery from '../../../../docs/images/recovery.webp'

const readme = 'README.md'
const sources = import.meta.glob<string>(
  [
    '../../../../docs/*.md',
    '../../../../{README,CONTRIBUTING,SECURITY,SUPPORT,CHANGELOG}.md',
    '../../../../LICENSE',
  ],
  { query: '?raw', import: 'default', eager: true },
)
const files = new Map(
  Object.entries(sources).map(([path, text]) => [path.replace(/^(\.\.\/)+/, ''), text]),
)
const images = new Map([
  ['docs/images/studio.webp', studio],
  ['docs/images/recovery.webp', recovery],
])

// Each README heading starts a chapter, through the next registered heading.
const chapters = [
  ['overview', 'About Lifebase', 'lifebase'],
  ['install', 'Install with Docker', 'run-in-docker'],
  ['accounts', 'Accounts and sign-in', 'accounts-upgrades-and-sharing'],
  ['backups', 'Storage and backups', 'storage-and-recovery'],
  ['scaling', 'Replicas and caching', 'interchangeable-application-replicas'],
  ['devices', 'Module and sync reference', 'personal-modules-and-device-sync'],
  ['develop', 'Local development', 'develop'],
  ['workflows', 'Studio shortcuts and tools', 'workflows'],
  ['ai', 'AI and search', 'ai-and-integrations'],
  ['permissions', 'Permissions and agents', 'permissions-and-programmable-workspaces'],
  ['api', 'API, SDK and MCP', 'api-and-agents'],
  ['checks', 'Developer checks', 'checks'],
] as const
const guides = [
  ['start', 'Your first project', 'docs/first-project.md'],
  ['organize', 'Import and organize', 'docs/organize.md'],
  ['modules', 'Personal modules', 'docs/modules.md'],
  ['sharing', 'Share a page', 'docs/sharing.md'],
  ['iphone', 'iPhone and mobile', 'docs/apple-sync.md'],
  ['cluster', 'Run a cluster', 'docs/CLUSTER.md'],
  ['monitor', 'Monitoring', 'docs/OBSERVABILITY.md'],
  ['upgrades', 'Upgrades and recovery', 'docs/UPGRADES.md'],
  ['release', 'Release process', 'docs/RELEASE.md'],
  ['site', 'Website and docs', 'docs/SITE.md'],
  ['changelog', 'Changelog', 'CHANGELOG.md'],
  ['support', 'Get help', 'SUPPORT.md'],
  ['security', 'Report a vulnerability', 'SECURITY.md'],
  ['contributing', 'Contribute', 'CONTRIBUTING.md'],
  ['license', 'Self-hosting license', 'LICENSE'],
  ['privacy', 'Site privacy', 'docs/site-privacy.md'],
] as const
type Slug = (typeof chapters)[number][0] | (typeof guides)[number][0]
const menu: Record<string, Slug[]> = {
  'Get started': ['overview', 'install', 'accounts', 'start'],
  'Use Studio': ['organize', 'modules', 'sharing', 'iphone', 'workflows', 'devices', 'ai'],
  Administration: ['permissions', 'backups', 'upgrades', 'scaling', 'cluster', 'monitor'],
  'Build and extend': ['api', 'develop', 'checks', 'contributing', 'release', 'site'],
  Project: ['changelog', 'support', 'security', 'license', 'privacy'],
}
type Heading = { id: string; title: string }
const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
function source(file: string) {
  const text = files.get(file)
  if (!text) throw Error(`Missing documentation: ${file}`)
  return text
}
const anchors = new Map<string, string>()
const sections = new Map<string, string>()
const slugger = new GithubSlugger()
let active = ''
for (const token of new Marked().lexer(source(readme))) {
  if (token.type === 'heading') {
    const id = slugger.slug(token.text)
    const chapter = chapters.find((row) => row[2] === id)
    if (chapter) active = chapter[0]
    anchors.set(id, active)
  }
  sections.set(active, (sections.get(active) ?? '') + token.raw)
}
function resolve(from: string, href: string) {
  if (/^(https?:\/\/|mailto:)/i.test(href)) return href
  if (/^(?:\w+:|\/)/.test(href)) throw Error(`Unexpected link: ${href}`)
  const [path = '', hash = ''] = href.split('#')
  const file = path ? posix.join(posix.dirname(from), path) : from
  const target =
    file === readme
      ? hash
        ? anchors.get(hash)
        : 'overview'
      : guides.find((row) => row[2] === file)?.[0]
  const fragment = hash ? '#' + hash : ''
  if (target) return doc(target) + fragment
  if (file.endsWith('.md') || file.startsWith('..') || !existsSync('../../' + file))
    throw Error(`${from}: unmapped link ${href}`)
  return `${repo}/${file.startsWith('packages/') ? 'tree' : 'blob'}/main/${file}${fragment}`
}
function render(slug: Slug, title: string, file: string) {
  const raw = file === readme ? sections.get(slug) : source(file)
  if (!raw) throw Error(`Missing chapter ${slug}`)
  const toc: Heading[] = []
  const ids = new GithubSlugger()
  const renderer = new Renderer()
  let base = 0
  let heading = ''
  renderer.heading = function (token: Tokens.Heading) {
    const id = ids.slug(token.text)
    if (!base) {
      base = token.depth
      heading = id
      return ''
    }
    const depth = Math.max(2, token.depth - base + 1)
    if (depth === 2) toc.push({ id, title: token.text })
    return `<h${depth} id="${id}">${this.parser.parseInline(token.tokens)}</h${depth}>`
  }
  renderer.link = function (token) {
    return Renderer.prototype.link.call(this, { ...token, href: resolve(file, token.href) })
  }
  renderer.image = ({ href, text }) => {
    const image = images.get(posix.join(posix.dirname(file), href))
    if (!image) throw Error(`Unmapped image: ${href}`)
    return `<img src="${image.src}" width="${image.width}" height="${image.height}" alt="${escape(text)}">`
  }
  renderer.html = ({ text }) => escape(text)
  const html =
    file === 'LICENSE'
      ? `<pre class="license">${escape(raw)}</pre>`
      : new Marked({ renderer }).parse(raw, { async: false })
  return { slug, title, file, toc, html, heading: heading || slug, href: doc(slug), raw }
}
export const groups = Object.entries(menu).map(([name, slugs]) => ({
  name,
  pages: slugs.map((slug) => {
    const chapter = chapters.find((row) => row[0] === slug)
    if (chapter) return render(slug, chapter[1], readme)
    const guide = guides.find((row) => row[0] === slug)
    if (!guide) throw Error(`Unknown guide ${slug}`)
    return render(slug, guide[1], guide[2])
  }),
}))
export const pages = groups.flatMap((group) => group.pages)
if (new Set(pages.map((page) => page.slug)).size !== chapters.length + guides.length)
  throw Error('Incomplete docs navigation')
for (const file of files.keys())
  if (!pages.some((page) => page.file === file)) throw Error(`Unlisted guide: ${file}`)
