import {
  aiQuestions,
  audiences,
  controls,
  database,
  limits,
  photos,
  photosNote,
  retrieval,
  tagline,
  tools,
} from './ai'
import { alternatives, type Alternative } from './alternatives'
import { catalog, collectionTools, doc, repo, url } from './product'
import {
  alternatives as compared,
  comparison,
  comparisonDate,
  features,
  syncColumns,
  syncMethods,
} from './features'
import { groups, linked, pages, screenshot } from './docs'
import { questions } from './questions'
import { useCases, type UseCase } from './useCases'
import { relatedTo } from './related'

// Every page has a Markdown copy beside it. tests/site.mjs checks that none is missing.
const origin = import.meta.env.SITE
const absolute = (path: string) => new URL(path, origin).href
export const markdownPath = (path: string) => path + 'index.md'
const link = (label: string, path: string) =>
  `[${label}](${path.startsWith(url()) ? absolute(path.replace(/\/(?=#|$)/, '/index.md')) : path})`
const cell = (text: string) => text.replaceAll('|', '\\|')
const row = (cells: readonly string[]) => `| ${cells.map(cell).join(' | ')} |`
const table = (head: readonly string[], rows: readonly (readonly string[])[]) =>
  [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n')
const list = (items: readonly string[]) => items.map((item) => `- ${item}`).join('\n')
const related = (item: Alternative | UseCase) =>
  list(relatedTo(item).map(([name, href]) => link(name, href)))
const pairs = (items: readonly (readonly [string, string, ...string[]])[]) =>
  list(items.map(([title, body]) => `**${title}:** ${body}`))
const faq = (items: readonly (readonly [string, string])[]) =>
  items.map(([question, answer]) => `### ${question}\n\n${answer}`).join('\n\n')

export const summary =
  'Lifebase is a free, open source (AGPL-3.0), AI-native second brain that you host yourself, for people, AI agents or both. It keeps linked documents, typed databases, tasks and a personal CRM in PostgreSQL, searches them by meaning with pgvector and a bundled model, and connects agents over MCP. It also syncs with phones through Exchange ActiveSync, CalDAV and CardDAV.'
type Page = { path: string; title: string; note: string; body: string }

const product: Page[] = [
  {
    path: url(),
    title: 'Lifebase',
    note: 'What Lifebase is and common questions.',
    body: [
      summary,
      `- Source code: ${repo}`,
      `- ${link('Install with Docker', doc('install'))}`,
      `- ${link('Install on Kubernetes', doc('helm'))}`,
      `- ${link('Choose a self-hosting setup', url('use-cases/self-hosting/'))}`,
      `- ${link('Sync an iPhone', url('use-cases/iphone-sync/'))}`,
      '## What it includes',
      features.map(({ name, summary }) => `- **${name}:** ${summary}`).join('\n'),
      '## Questions',
      faq(questions),
    ].join('\n\n'),
  },
  {
    path: url('ai/'),
    title: 'One memory for you and your agents',
    note: 'How search by meaning works with pgvector, the MCP tools, agent permissions and limits.',
    body: [
      `${tagline}. One self-hosted memory for people, AI agents or both.`,
      '## Use it your way',
      pairs(audiences),
      '## Three searches in one',
      pairs(retrieval),
      '## Why pgvector matters',
      pairs(database),
      '## Turn a photo into records',
      pairs(photos),
      `${photosNote} ${link('Guide', doc('inventory'))}`,
      `## MCP tools\n\nConnect a client to \`https://your-server/api/v1/mcp\`. ${link('Setup guide', doc('api'))}`,
      table(['Tool', 'What it does'], tools),
      '## Agent controls',
      pairs(controls),
      '## What to know first',
      list(limits),
      '## Questions',
      faq(aiQuestions),
      '## Related pages',
      list(
        useCases
          .filter((item) => item.topic === 'AI and access')
          .map((item) => link(item.name, url(`use-cases/${item.slug}/`))),
      ),
    ].join('\n\n'),
  },
  {
    path: url('features/'),
    title: 'All Lifebase features',
    note: 'Every feature in one line, what each phone connection syncs and what each module stores.',
    body: [
      ...features.flatMap(({ name, summary, items }) => [
        `## ${name}`,
        summary,
        table(['Feature', 'What you get'], items),
      ]),
      '## What each connection syncs',
      table(
        ['Connection', ...syncColumns],
        syncMethods.map((cells) => cells.map((text) => text || 'Not included')),
      ),
      '## What each module stores',
      ...catalog.map(
        (item) =>
          `### ${item.name}\n\n${item.summary}\n\n${list(
            item.manifest.objects.map((object) => {
              const tools = collectionTools(object.slug)
              return `**${object.label}:** ${object.fields.map((field) => field.label).join(', ') || 'Title and document'}${tools.length ? `. Tools: ${tools.join(' · ')}` : ''}`
            }),
          )}`,
      ),
    ].join('\n\n'),
  },
  {
    path: url('compare/'),
    title: `Lifebase compared with ${compared.map((item) => item.name).join(', ')}`,
    note: 'One table across the products people most often compare.',
    body: [
      `Checked in ${comparisonDate}. Some capabilities depend on the plan or edition.`,
      table(
        ['Feature', 'Lifebase', ...compared.map((item) => item.name)],
        comparison.map(([label, , ...values]) => [label, ...values]),
      ),
      '## Which one fits?',
      ...compared.map(
        (item) =>
          `### ${item.name}\n\n${item.fit}\n\n${list(item.sources.map(([label, href]) => link(label, href)))}`,
      ),
    ].join('\n\n'),
  },
]
const options: Page[] = [
  {
    path: url('alternatives/'),
    title: 'Self-hosted alternatives for your personal workspace',
    note: 'Which products Lifebase can replace, and when it should not.',
    body: alternatives
      .map((item) => `## ${link(item.name, url(`alternatives/${item.slug}/`))}\n\n${item.answer}`)
      .join('\n\n'),
  },
  ...alternatives.map((item) => ({
    path: url(`alternatives/${item.slug}/`),
    title: item.heading,
    note: item.description,
    body: [
      item.answer,
      `## Why choose Lifebase over ${item.name}`,
      list(
        item.reasons.map(([title, body, guide]) => `**${title}.** ${body} ${link('Guide', doc(guide))}`),
      ),
      `## When to stay with ${item.name}`,
      list(item.stay),
      `## Lifebase and ${item.name} compared`,
      `Checked in ${item.verified}.`,
      table(['Feature', 'Lifebase', item.name], item.rows),
      `## Move from ${item.name}`,
      item.move.map((step, i) => `${i + 1}. ${step}`).join('\n'),
      '## Questions',
      faq(item.questions),
      '## Sources',
      list(item.sources.map(([label, href]) => link(label, href))),
      '## Related pages',
      related(item),
    ].join('\n\n'),
  })),
]
const uses: Page[] = [
  {
    path: url('use-cases/'),
    title: 'What can you self-host with Lifebase?',
    note: 'The most common reasons to run it, each with setup steps and limits.',
    body: useCases
      .map((item) => `## ${link(item.name, url(`use-cases/${item.slug}/`))}\n\n${item.answer}`)
      .join('\n\n'),
  },
  ...useCases.map((item) => ({
    path: url(`use-cases/${item.slug}/`),
    title: item.heading,
    note: item.description,
    body: [
      item.answer,
      ...(item.slug === 'import-data'
        ? [link('Download sample trip (ZIP)', url('samples/trip.zip'))]
        : []),
      ...(item.slug === 'self-hosting'
        ? [
            list([
              link('Split Compose', doc('cluster')),
              link('Helm on Kubernetes', doc('helm')),
              link('Verify a release', doc('upgrades')),
            ]),
          ]
        : []),
      ...item.images.map(([file, alt]) => `![${alt}](${absolute(screenshot(file).src)})`),
      `## ${item.why}`,
      list(
        item.points.map(([title, body, guide]) => `**${title}.** ${body} ${link('Guide', doc(guide))}`),
      ),
      ...(item.table ? [`## ${item.table.title}`, table(item.table.head, item.table.rows)] : []),
      `## ${item.start}`,
      item.steps.map((step, i) => `${i + 1}. ${step}`).join('\n'),
      link(item.guide[0], doc(item.guide[1])),
      '## What to know first',
      list(item.limits),
      '## Questions',
      faq(item.questions),
      '## Related pages',
      related(item),
    ].join('\n\n'),
  })),
]
const guides: Page[] = [
  {
    path: doc(),
    title: 'Lifebase documentation',
    note: 'Every guide by topic.',
    body: groups
      .map(
        (group) => `## ${group.name}\n\n${list(group.pages.map((page) => link(page.title, page.href)))}`,
      )
      .join('\n\n'),
  },
  ...pages.map((page) => ({
    path: page.href,
    title: page.title,
    note: '',
    // The page supplies the title, so drop the guide's own first heading.
    body: linked(page, (href) => (href.startsWith(url()) ? absolute(href) : href)).replace(
      /^\s*#+ .+\n/,
      '',
    ),
  })),
]
const render = ({ path, title, body }: Page) =>
  `# ${title}\n\nSource: ${absolute(path)}\n\n${body.trim()}\n`
export const documents = new Map(
  [...product, ...uses, ...options, ...guides].map((page) => [page.path, render(page)]),
)

const entries = (items: Page[]) =>
  items
    .map(
      ({ path, title, note }) =>
        `- [${title}](${absolute(markdownPath(path))})${note ? `: ${note}` : ''}`,
    )
    .join('\n')
export const index = `# Lifebase

> ${summary}

Every page on this site has a Markdown copy. Add \`index.md\` to the page address, for example ${absolute(url('features/index.md'))}. [All pages in one file](${absolute(url('llms-full.txt'))}).

## Product

${entries(product)}

## Use cases

${entries(uses)}

## Alternatives

${entries(options)}

${groups
  .map(
    (group) =>
      `## ${group.name}\n\n${entries(group.pages.map((page) => ({ path: page.href, title: page.title, note: '', body: '' })))}`,
  )
  .join('\n\n')}

## Source

- [GitHub repository](${repo}): Source code, issues and releases
`
// The license is long, standard and one link away.
export const full = [...documents]
  .filter(([path]) => path !== doc('license'))
  .map(([, text]) => text)
  .join('\n---\n\n')
