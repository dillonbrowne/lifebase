import { describe, expect, it } from 'vitest'
import { match } from '../apps/site/src/lib/search'
import { objects, library, defaults, layouts, url, version } from '../apps/site/src/lib/product'
import { alternatives } from '../apps/site/src/lib/alternatives'
import { useCases } from '../apps/site/src/lib/useCases'
import { relatedTo } from '../apps/site/src/lib/related'
import { features, comparison, syncMethods } from '../apps/site/src/lib/features'
import { tools } from '../apps/site/src/lib/ai'
import { kinds } from '../packages/contracts'
import { toolNames } from '../packages/operations/registry'
import { readdirSync, readFileSync } from 'node:fs'
import { chapters } from '../packages/content/chapters'
import { excerpt, plainText } from '../packages/content/markdown'
import { localLink } from '../packages/content/links'

describe('canonical Markdown', () => {
  it('preserves numbered Helm headings in GitHub and offline links', () => {
    const { anchors } = chapters('### 1. Prepare the **database**', 'helm', new Map<string, string>())
    expect(anchors.get('1-prepare-the-database')).toBe('helm')
  })
  it('keeps whole-file deep links when splitting repeated headings and ignores fenced examples', () => {
    const raw =
      '# Manual\n\n## Examples\n\n```md\n# Install\n```\n\n# **Install**\n\n## Examples\n\nRun it.\n'
    const { sections, anchors } = chapters(
      raw,
      'intro',
      new Map([
        ['manual', 'intro'],
        ['install', 'install'],
      ]),
    )
    expect(anchors.get('examples')).toBe('intro')
    expect(anchors.get('examples-1')).toBe('install')
    expect(sections.get('install')?.headings).toEqual([
      { id: 'install', title: 'Install' },
      { id: 'examples-1', title: 'Examples' },
    ])
    expect([...sections.values()].map((section) => section.raw).join('')).toBe(raw)
  })
  it('fails closed when a chapter disappears rather than silently merging guides', () => {
    expect(() => chapters('# Manual', 'intro', new Map([['install', 'setup']]))).toThrow(/install/)
  })
  it('indexes late table rows and literal code without including image or link destinations', () => {
    const raw =
      'Words '.repeat(1000) +
      '\n\nName | Value\n---|---\n[Link](/private) | `#literal_*`\n\n![Photo](/secret)'
    const full = plainText(raw)
    expect(full).toContain('Link #literal_*')
    expect(full).not.toMatch(/private|secret/)
    expect(excerpt(raw)).not.toContain('literal')
  })
  it('resolves local fragments and nested relative links without permitting repository escapes', () => {
    expect(localLink('docs/how/start.md', '../../README.md#foo%20bar')).toEqual({
      file: 'README.md',
      hash: 'foo bar',
    })
    expect(localLink('README.md', '#api')).toEqual({ file: 'README.md', hash: 'api' })
    expect(localLink('README.md', 'https://example.org/')).toBeUndefined()
    for (const href of ['//other', '/root', 'javascript:bad', '%2e%2e/hidden', '..\\hidden'])
      expect(() => localLink('README.md', href)).toThrow()
  })
})

describe('discovery pages', () => {
  it('uses the latest published verification record rather than a pending package version', () => {
    const releases = readFileSync('docs/RELEASE.md', 'utf8')
    const latest = releases.match(/^\[v([\d.rc-]+)\]\([^)]+\) was published/m)
    expect(latest?.[1]).toBe(version)
  })

  it('keeps one route per topic and links workflows and comparisons both ways', () => {
    const routes = new Set<string>()
    const linked = new Set<string>()
    for (const item of [...alternatives, ...useCases]) {
      const route = url(`${'topic' in item ? 'use-cases' : 'alternatives'}/${item.slug}/`)
      expect(item.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      expect(routes.has(route)).toBe(false)
      routes.add(route)
      const links = relatedTo(item).map(([, path]) => path)
      expect(links).not.toContain(route)
      expect(new Set(links).size).toBe(links.length)
      if ('topic' in item) {
        for (const slug of item.related) {
          linked.add(slug)
          expect(links).toContain(url(`alternatives/${slug}/`))
          const alternative = alternatives.find((other) => other.slug === slug)
          if (!alternative) throw Error(`Unknown comparison: ${slug}`)
          expect(relatedTo(alternative).map(([, path]) => path)).toContain(route)
        }
        if (item.table)
          for (const row of item.table.rows) expect(row).toHaveLength(item.table.head.length)
      } else {
        expect(item.sources.length).toBeGreaterThan(0)
        for (const [, href] of item.sources) expect(new URL(href).protocol).toBe('https:')
        expect(item.stay.length).toBeGreaterThan(0)
      }
    }
    expect(linked).toEqual(new Set(alternatives.map((item) => item.slug)))
  })
})
describe('public feature inventory', () => {
  it('lists the same features, modules and comparison in the README and on the site', () => {
    const readme = readFileSync('README.md', 'utf8')
    for (const { name, items } of features) {
      const section = readme.split(`\n### ${name}\n`)[1]?.split(/\n##+ /)[0] ?? ''
      // Later tables in a section have more columns.
      const rows = [...section.matchAll(/^\| \*\*([^|]+)\*\* \| ([^|]+) \|$/gm)]
      expect(
        rows.map(([, label, text]) => [label, text]),
        name,
      ).toEqual(items)
    }
    for (const [label, , ...cells] of comparison)
      expect(readme).toContain(`| **${label}** | ${cells.join(' | ')} |`)
    for (const [method] of syncMethods) expect(readme).toContain(`| **${method}** |`)
  })
  it('gives every feature its own name and one short line', () => {
    const items = features.flatMap((group) => group.items.map(([label, text]) => ({ label, text })))
    expect(items.filter(({ text }) => text.length > 70)).toEqual([])
    const modules = features.find((group) => group.id === 'modules')
    expect(modules?.items.map(([label]) => String(label)).sort()).toEqual(
      library.map((kit) => kit.name).sort(),
    )
    // A module may share its name with a feature. Two features may not.
    const labels = features
      .filter((group) => group !== modules)
      .flatMap((group) => group.items.map(([label]) => String(label)))
    expect(new Set(labels).size).toBe(labels.length)
  })
  it('keeps addresses that other sites and guides link to', () => {
    expect(features.map((group) => String(group.id))).toEqual(
      expect.arrayContaining(
        'ai agents activesync crm sync writing databases planning modules sharing permissions data developers operations'.split(
          ' ',
        ),
      ),
    )
  })
  it('states numbers that match the product', () => {
    const text = (label: string) =>
      features.flatMap((group) => [...group.items]).find(([name]) => name === label)?.[1]
    const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
    const dashboards = readdirSync('deploy/observability/dashboards')
    expect(dashboards.filter((file) => file.endsWith('.json'))).toHaveLength(9)
    expect(text('OpenTelemetry')).toContain('nine Grafana dashboards')
    expect(readFileSync('apps/api/app.ts', 'utf8')).toContain("openapi: '3.1.")
    expect(text('REST API')).toContain('OpenAPI 3.1')
    const { minReplicas, maxReplicas } = json('deploy/helm/lifebase/values.schema.json').properties.api
      .properties.autoscaling.properties
    expect([minReplicas.minimum, maxReplicas.maximum]).toEqual([1, 5])
    expect(text('Replicas')).toContain('One to five')
    expect(readFileSync('README.md', 'utf8')).toContain(`all ${library.length} modules`)
  })
  it('describes exactly the MCP tools the server registers', () => {
    expect(tools.map(([name]) => String(name)).sort()).toEqual(Object.values(toolNames).sort())
    expect(tools).toHaveLength(10)
  })
  it('states the real number of layouts and field types', () => {
    const labels = features.flatMap((group) => group.items.map(([label]) => String(label)))
    expect(layouts).toHaveLength(8)
    expect(labels).toContain('Eight layouts')
    expect(labels).toContain(`${kinds.length} field types`)
  })
  it('counts People once and includes the contacts extension', () => {
    expect(library).toHaveLength(15)
    expect(objects.size).toBe(41)
    expect(objects.get('people')?.fields.some((field) => field.type === 'photo')).toBe(true)
    expect(objects.get('people')?.module?.id).toBe('contacts')
    expect(defaults.find((item) => item.slug === 'people')?.module).toBeUndefined()
    expect(
      new Set([...objects.values()].flatMap((item) => (item.module ? [item.module.id] : []))),
    ).toEqual(new Set(library.map((kit) => kit.id)))
  })
})
describe('guide search', () => {
  const entries = [
    { title: 'Mobile', href: '/phone', text: 'Sync contact photos. Connect a device using QR.' },
    { title: 'Device sync', href: '/sync', text: 'Use an application password.' },
  ]
  it('matches terms across title and body and puts exact topics first', () => {
    expect(match(entries, '  SYNC   device ').map((hit) => hit.href)).toEqual(['/sync', '/phone'])
    expect(match(entries, 'device password')[0]?.href).toBe('/sync')
    expect(match(entries, '   ')).toEqual([])
    expect(match(entries, 'device missing')).toEqual([])
  })
  it('finds late matches in a long guide and treats special characters literally', () => {
    const page = { title: 'Setup', href: '/setup', text: 'prefix '.repeat(200) + '[[Page#Heading]]' }
    expect(match([page], '[[page')[0]?.snippet).toContain('[[Page#Heading]]')
    expect(match([page], '.*')).toEqual([])
  })
})
