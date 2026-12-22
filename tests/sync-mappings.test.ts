import { describe, expect, it } from 'vitest'
import { object, property } from '../packages/module-sdk'
import { mappingError, mappings, suggestFields, syncMapping } from '../packages/contracts/sync-mappings'
import { connectionInput } from '../packages/contracts/sync'
import { record } from '../packages/contracts'
import { eligible, projectEntry, sourcePatch } from '../packages/core/sync/projection'
import { appleProfile } from '../apps/studio/device-profile'
import { changes, render, type Collection } from '../packages/core/exchange/records'
import { field, node as n, tag as t } from '../packages/core/exchange/wbxml'

const d = object('Trips', 'Trip', 'Plane', '#007755', [
  property('Departure date', 'date'),
  property('Return date', 'date'),
  property('Destination'),
  property('Instructions', 'long text'),
  property('Mobile', 'phone'),
  property('Vault'),
  property('Packed', 'checkbox'),
  property('Phase', 'status', ['Waiting', 'Active', 'Finished']),
  property('Rank', 'select', ['Minor', 'Regular', 'Urgent']),
  property('Computed', 'formula'),
])
const base = { name: 'Travel', kind: d.slug }
const calendar = {
  ...base,
  service: 'Calendar',
  fields: { date: 'departure_date', end_date: 'return_date' },
}
const tasks = {
  ...base,
  service: 'Tasks',
  fields: { status: 'phase', priority: 'rank' },
  open: 'Active',
  done: 'Finished',
  priorities: ['Minor', 'Regular', 'Urgent'],
  update: true,
}
const notes = { ...base, service: 'Notes', fields: { body: 'instructions' } }
const r = record.parse({
  kind: d.slug,
  id: crypto.randomUUID(),
  version: 9,
  title: 'Osaka',
  body: 'Secret',
  doc: { type: 'doc' },
  created: '2026-01-01',
  updated: '2026-01-01',
  data: {
    departure_date: '2027-03-13',
    return_date: '2027-03-15',
    destination: '大阪',
    instructions: 'Meet at 9',
    vault: 'Private',
    phase: 'Waiting',
    rank: 'Urgent',
    packed: false,
  },
})
function projection(input: unknown) {
  return { d, origin: 'https://example.org', mapping: syncMapping.parse(input) }
}

describe('custom sync contracts', () => {
  it('suggests compatible aliases without guessing between ambiguous fields', () => {
    expect(suggestFields(d, 'Calendar')).toMatchObject({
      date: 'departure_date',
      end_date: 'return_date',
      location: 'destination',
    })
    expect(suggestFields(d, 'Contacts')['phone']).toBe('mobile')
    expect(suggestFields(d, 'Tasks')['due']).toBeUndefined()
    expect(suggestFields(d, 'Tasks')['status']).toBeUndefined()
  })
  it('allows independent read projections but refuses overlapping writers and duplicate folders', () => {
    expect(mappings.parse([calendar, tasks, notes]).map((m) => m.create)).toEqual([false, false, false])
    expect(mappings.safeParse([tasks, { ...notes, trash: true }]).success).toBe(false)
    expect(mappings.safeParse([notes, { ...notes, name: ' travel ' }]).success).toBe(false)
    expect(
      mappings.safeParse(Array.from({ length: 33 }, (_, i) => ({ ...notes, name: String(i) }))).success,
    ).toBe(false)
  })
  it('rejects malformed inputs and prevents authorization through a different protocol', () => {
    for (const fields of [
      { date: 'title' },
      { date: 'departure_date', extra: 'vault' },
      { date: '__proto__' },
      {},
    ])
      expect(syncMapping.safeParse({ ...calendar, fields }).success).toBe(false)
    const account = { ...base, label: 'Phone', protocol: 'caldav', mappings: [calendar] }
    const input = connectionInput.parse({
      kind: account.kind,
      label: account.label,
      protocol: account.protocol,
      mappings: account.mappings,
    })
    for (const extra of [
      { protocol: 'carddav' },
      { write: true },
      { mappings: [{ ...calendar, create: true }] },
      { mappings: [{ ...calendar, folderId: '8' }] },
    ])
      expect(connectionInput.safeParse({ ...input, ...extra }).success).toBe(false)
  })
  it('enforces schema compatibility, explicit access and non-executable summary fields', () => {
    for (const spec of [
      { ...calendar, fields: { date: 'phase' } },
      { ...tasks, open: 'unknown' },
      { ...tasks, done: 'Active' },
      { ...tasks, fields: {} },
      { ...notes, fields: { body: 'vault', title: 'vault' } },
      { ...notes, summary: ['computed'] },
      { ...notes, summary: ['instructions', 'instructions'] },
      { ...notes, link: true, update: true },
      { ...notes, filters: [{ field: 'missing', op: 'empty', value: '' }] },
    ])
      expect(mappingError(d, syncMapping.parse(spec))).toBeTruthy()
    expect(
      mappingError(
        { ...d, module: { id: 'finance', source: 'accounts', version: 1, fields: {} } },
        syncMapping.parse(notes),
      ),
    ).toBeTruthy()
  })
  it('uses only enabled services in password-free profiles', () => {
    const profile = appleProfile('https://example.org', 'Phone', [
      {
        id: r.id,
        protocol: 'exchange',
        label: 'Phone',
        mappings: mappings.parse([calendar, { ...notes, paused: true }]),
      },
    ])
    expect(profile).toContain('EnableCalendars</key><true/>')
    expect(profile).toContain('EnableNotes</key><false/>')
    expect(profile).not.toContain('instructions')
  })
})
describe('projection and write-back', () => {
  it('keeps the source zone across DST and rejects lossy date-only edits', () => {
    const timed = {
      ...d,
      fields: [
        ...d.fields,
        property('Start', 'time'),
        property('End', 'time'),
        property('Time zone', 'timezone'),
      ],
    }
    const fields = suggestFields(timed, 'Calendar')
    expect(fields['time_zone']).toBe('time_zone')
    const x: Collection = {
      kind: d.slug,
      service: 'Calendar',
      write: true,
      trash: false,
      d: timed,
      projection: { ...projection({ ...calendar, fields, update: true }), d: timed },
    }
    const entry = {
      ...r,
      data: { ...r.data, start: '09:30', end: '10:00', time_zone: 'America/New_York' },
    }
    const wire = render(x, entry)
    expect(field(wire, t.Start)).toBe('20270313T143000Z')
    expect(field(wire, t.End)).toBe('20270315T140000Z')
    const move = n(t.ApplicationData, [
      n(t.AllDay, 0),
      n(t.Start, '20270314T133000Z'),
      n(t.End, '20270315T140000Z'),
    ])
    const target = {
      ...x,
      d: { ...timed, fields: [...timed.fields, property('Date', 'date'), property('End date', 'date')] },
    }
    expect(changes(target, move, entry).data).toEqual({ ...entry.data, departure_date: '2027-03-14' })
    expect(() =>
      changes(
        { ...target, projection: projection(calendar), d: { ...d, fields: [property('Date', 'date')] } },
        move,
        r,
      ),
    ).toThrow()
  })
  it('skips invalid dates, missing titles and nonmembers', () => {
    const p = projection(calendar)
    expect(eligible(p, r)).toBe(true)
    for (const date of ['', '2027-02-29', '2027-03-16'])
      expect(eligible(p, { ...r, data: { ...r.data, departure_date: date } })).toBe(false)
    expect(
      eligible(projection({ ...notes, filters: [{ field: 'phase', op: 'is', value: 'Finished' }] }), r),
    ).toBe(false)
    expect(eligible(projection({ ...notes, fields: { title: 'missing' } }), r)).toBe(false)
  })
  it('never copies unselected fields, body or document to the wire representation', () => {
    const visible = projectEntry(projection({ ...notes, summary: ['destination'], link: true }), r)
    expect(visible.data).toEqual({})
    expect(visible.body).toBe(`Meet at 9\n\nDestination: 大阪\n\nhttps://example.org/#/page/${r.id}`)
    expect(visible.doc).toBeNull()
    expect(projectEntry(projection({ ...notes, fields: {} }), r).body).toBe('')
    expect(() =>
      sourcePatch(projection({ ...notes, fields: { body: '$body' } }), { body: 'replacement' }, r),
    ).toThrow()
  })
  it('round trips select and checkbox completion without resetting unrepresented states or priorities', () => {
    const p = projection(tasks)
    const projected = projectEntry(p, r)
    expect(projected.data).toEqual({ status: 'To do', priority: 'High' })
    expect(sourcePatch(p, { data: projected.data }, r).data).toEqual(r.data)
    const finished = sourcePatch(p, { data: { status: 'Done', priority: 'Low' } }, r)
    expect(finished.data).toEqual({ ...r.data, phase: 'Finished', rank: 'Minor' })
    expect(
      sourcePatch(p, { data: projected.data }, { ...r, data: { ...r.data, phase: 'Finished' } }).data?.[
        'phase'
      ],
    ).toBe('Active')
    const check = projection({ ...tasks, fields: { status: 'packed' } })
    expect(sourcePatch(check, { data: { status: 'Done' } }, r).data).toEqual({ ...r.data, packed: true })
  })
  it('preserves every other field when changing mapped text, including Unicode and empty content', () => {
    const p = projection({ ...notes, update: true })
    for (const body of ['', '雪と海', 'one\ntwo', 'a'.repeat(4096)]) {
      const patch = sourcePatch(p, { body }, r)
      const data = { ...r.data }
      if (body) data['instructions'] = body
      else delete data['instructions']
      expect(patch).toEqual({ version: r.version, data })
      expect(projectEntry(p, { ...r, data: patch.data ?? {} }).body).toBe(body)
    }
  })
})
