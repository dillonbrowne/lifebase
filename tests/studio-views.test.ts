import { expect, it } from 'vitest'
import { defaultView, missingRelation, viewRows } from '../apps/studio/records/view'
import { initial } from '../packages/core/seed'
import { property } from '../packages/module-sdk'

it('keeps projected formulas out of edits while filtering and sorting by them', () => {
  const w = initial(true)
  const d = w.objects.find((x) => x.slug === 'projects')
  if (!d) throw Error('Projects fixture missing')
  const def = {
    ...d,
    fields: [...d.fields, { ...property('Remaining', 'formula'), expression: '100 - progress' }],
  }
  const source = w.records.filter((r) => r.kind === def.slug)
  const v = defaultView(def)
  v.sort = 'remaining'
  v.filters.push({ field: 'remaining', op: 'after', value: '25' })
  const { stored, filtered, rawRows } = viewRows(source, def, v, w.records)
  expect(filtered.map((r) => r.data['remaining'])).toEqual([35, 60])
  expect(stored.map((r) => r.title)).toEqual(['Japan trip', 'Portfolio redesign'])
  for (const r of stored) {
    expect(r).toBe(rawRows.get(r.id))
    expect(r).toBe(source.find((row) => row.id === r.id))
    expect(r.data).not.toHaveProperty('remaining')
  }
})

it('keeps a saved relation filter bound to the selected record across renames and multiple links', () => {
  const w = initial(true)
  const def = w.objects.find((x) => x.slug === 'tasks')
  const trip = w.records.find((x) => x.title === 'Japan trip')
  const task = w.records.find((x) => x.title === 'Book flights to Tokyo')
  if (!def || !trip || !task) throw Error('Trip fixture missing')
  const v = defaultView(def)
  v.filters.push({ field: 'project', op: 'contains', value: trip.id })
  trip.title = 'Weekend in Kyoto'
  task.data['project'] = [crypto.randomUUID(), trip.id]
  const source = w.records.filter((r) => r.kind === def.slug)
  expect(viewRows(source, def, v, w.records).stored).toEqual([task])
  expect(missingRelation(def, { field: 'project', op: 'contains', value: '' })).toBe(true)
  expect(missingRelation(def, { field: 'project', op: 'empty', value: '' })).toBe(false)
  expect(missingRelation(def, { field: 'project', op: 'not empty', value: '' })).toBe(false)
})
