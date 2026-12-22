import { describe, expect, it } from 'vitest'
import { match } from '../apps/site/src/lib/search'
import { objects, library, defaults } from '../apps/site/src/lib/product'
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

describe('public feature inventory', () => {
  it('counts People once and includes the contacts extension', () => {
    expect(library).toHaveLength(13)
    expect(objects.size).toBe(33)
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
