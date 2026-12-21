import { describe, expect, it } from 'vitest'
import { match } from '../apps/site/src/lib/search'
import { objects, library } from '../apps/site/src/lib/product'

describe('public feature inventory', () => {
  it('counts People once and includes the contacts extension', () => {
    expect(library).toHaveLength(13)
    expect(objects.size).toBe(33)
    expect(objects.get('people')?.fields.some((field) => field.type === 'photo')).toBe(true)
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
