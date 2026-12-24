import { expect, it } from 'vitest'
import { definition, record, type Entry } from '../packages/contracts'
import { settle, type Draft } from '../packages/core/rollback'
import { object, property } from '../packages/module-sdk'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const at = '2027-01-01T00:00:00.000Z'
const page = (n: number, change: Partial<Entry> = {}) =>
  record.parse({
    id: id(n),
    kind: 'notes',
    title: 'Page ' + n,
    version: 1,
    created: at,
    updated: at,
    ...change,
  })
const collection = (slug: string, fields: ReturnType<typeof property>[] = [], extra: object = {}) =>
  definition.parse({ ...object(slug, slug, 'Box', '#556677', fields), slug, ...extra })
const placed = (r: Entry, date: string | null = null) =>
  [r.id, { kind: r.kind, parent: r.parent, trashed: r.trashed, owner: 'me', date }] as const
function draft(now: Entry[], next: Entry[], definitions = [collection('notes')]): Draft {
  return {
    placed: new Map(now.map((r) => placed(r))),
    definitions: new Map(definitions.map((d) => [d.slug, d])),
    changes: new Map(
      next.map((r) => [r.id, { now: now.find((x) => x.id === r.id) ?? r, next: r, owner: 'me' }]),
    ),
    shapes: new Map(),
    stored: now.map(({ id, kind, trashed, data }) => ({ id, kind, trashed, data })),
  }
}
const reasons = (d: Draft) => settle(d).map((k) => [k.title, k.reason])

it('keeps a page that would end up inside itself', () => {
  // The snapshot had 2 inside 1. Since then 2 moved out, and a page being kept put 1 inside 2.
  const d = draft([page(1, { parent: id(2) }), page(2)], [page(2, { parent: id(1) })])
  expect(reasons(d)).toEqual([['Page 2', 'It would end up inside itself.']])
  expect(d.changes.size).toBe(0)
  // Undoing both moves is fine.
  const both = draft([page(1, { parent: id(2) }), page(2)], [page(1), page(2, { parent: id(1) })])
  expect(reasons(both)).toEqual([])
  expect(both.changes.size).toBe(2)
})

it('keeps a page whose link now leads to another collection, and whatever relied on it', () => {
  const people = collection('people')
  const notes = collection('notes', [property('Who', 'relation', [], 'people')])
  const now = [page(1), page(2, { kind: 'notes' })]
  const next = [page(1, { data: { who: [id(2)] } })]
  expect(reasons(draft(now, next, [notes, people]))).toEqual([
    ['Page 1', 'A page it links to is now in another collection.'],
  ])
  // It works when the other page goes back to that collection too.
  const both = draft(now, [...next, page(2, { kind: 'people' })], [notes, people])
  expect(reasons(both)).toEqual([])
})

it('allows two pages to swap dates but not to share one', () => {
  const log = collection('log', [property('Day', 'date')], {
    recipe: {
      version: 1,
      features: [{ type: 'daily', id: 'log', version: 1, fields: { date: 'day' } }],
    },
  })
  const [a, b] = ['2027-01-01', '2027-01-02']
  const entry = (n: number, day: string) => page(n, { kind: 'log', data: { day } })
  const make = (next: Entry[]) => {
    const d = draft([entry(1, a), entry(2, b)], next, [log])
    d.placed = new Map([placed(entry(1, a), a), placed(entry(2, b), b)])
    return d
  }
  expect(reasons(make([entry(1, b), entry(2, a)]))).toEqual([])
  expect(reasons(make([entry(1, b)]))).toEqual([['Page 1', 'Another page already covers that date.']])
})

it('keeps a new collection while a page in it stays, and trims pages on their way to Trash', () => {
  const before = collection('notes')
  const after = collection('notes', [property('Size', 'text')])
  const using = page(1, { data: { size: 'Large' } })
  const shape = (hide: boolean) => ({ slug: 'notes', now: after, goal: before, hide })
  const kept = draft([using], [], [after])
  kept.shapes.set('notes', shape(false))
  expect(reasons(kept)).toEqual([['notes', 'Pages that you are keeping use its current properties.']])
  const gone = draft([using], [{ ...using, trashed: true }], [after])
  gone.shapes.set('notes', shape(false))
  expect(reasons(gone)).toEqual([])
  expect(gone.changes.get(using.id)?.next.data).toEqual({})
  const hidden = draft([using], [], [after])
  hidden.shapes.set('notes', shape(true))
  expect(reasons(hidden)).toEqual([['notes', 'It still has pages that you are keeping.']])
})

it('keeps a page whose earlier properties are gone when the collection stays as it is', () => {
  const old = page(1, { data: { size: 'Large' } })
  expect(reasons(draft([page(1)], [old]))).toEqual([
    ['Page 1', 'Its earlier properties no longer fit this collection.'],
  ])
})
