import { Temporal } from '@js-temporal/polyfill'
import { sql } from 'drizzle-orm'
import { syncKey } from '../../contracts/features'
import { db } from '../../db'
import { patch, type Definition, type Entry, type Patch } from '../../contracts'
import { valueText } from '../../contracts/structured'
import type { SyncMapping } from '../../contracts/sync-mappings'
import { match } from '../query'
import { Problem } from '../service'

export type Projection = { mapping: SyncMapping; d: Definition; origin: string }
const priorities = ['Low', 'Medium', 'High']
const text = (v: unknown) => (typeof v === 'string' ? v : '')
const invalid = () => new Problem('This change cannot be represented by the selected fields', 409)

// Start with an empty transport representation. A missing mapping must never
// fall back to a similarly named source field, DAV original, or document body.
export function projectEntry({ mapping: m, d, origin }: Projection, r: Entry): Entry {
  if (!m.fields) return r
  const data: Entry['data'] = {}
  for (const [slot, key] of Object.entries(m.fields)) {
    if (!key || slot === 'title' || slot === 'body') continue
    const v = r.data[key]
    if (v !== undefined) data[slot] = v
  }
  if (m.service === 'Tasks') {
    data['status'] =
      data['status'] === true || (m.done !== undefined && data['status'] === m.done) ? 'Done' : 'To do'
    const priority = text(data['priority'])
    if (priority)
      data['priority'] = priorities[(m.priorities ?? priorities).indexOf(priority)] ?? 'Medium'
  }
  if (m.service === 'Calendar' && data['all_day'] === true) {
    delete data['start']
    delete data['end']
    delete data['time_zone']
  }
  const title = m.fields.title ? text(r.data[m.fields.title]) : r.title
  const body = m.fields.body === '$body' ? r.body : m.fields.body ? text(r.data[m.fields.body]) : ''
  const parts = [body]
  if (m.service === 'Notes') {
    for (const k of m.summary ?? []) {
      const v = valueText(r.data[k])
      if (v) parts.push(`${d.fields.find((f) => f.key === k)?.label ?? k}: ${v}`)
    }
    if (m.link) parts.push(`${origin}/#/page/${r.id}`)
  }
  return {
    ...r,
    title,
    body: parts.filter(Boolean).join('\n\n'),
    data,
    doc: m.fields.body === '$body' ? r.doc : null,
  }
}

export function eligible(p: Projection, r: Entry) {
  const m = p.mapping
  if (m.paused || r.trashed || r.kind !== m.kind || !m.filters.every((f) => match(r, f))) return false
  if (m.fields?.title && !text(r.data[m.fields.title]).trim()) return false
  if (m.service !== 'Calendar') return true
  const { data } = projectEntry(p, r)
  const get = (k: string) => text(data[m.fields ? k : syncKey(p.d, k)])
  const date = get('date')
  if (!date) return false
  try {
    const time = get('start')
    if (m.fields && !time && get('end')) return false
    const zone = time ? get('time_zone') || 'UTC' : 'UTC'
    const start = Temporal.PlainDateTime.from(`${date}T${time || '00:00'}`).toZonedDateTime(zone)
    if (!get('end_date') && !get('end')) return true
    const end = Temporal.PlainDateTime.from(
      `${get('end_date') || date}T${get('end') || time || '00:00'}`,
    ).toZonedDateTime(zone)
    return Temporal.ZonedDateTime.compare(end, start) > 0
  } catch {
    return false
  }
}

export const favorite = sql`exists(select from stars where stars.record=r.id and principal=lb_user())`
// Membership scans never load document bodies, attachments or rich documents.
// Fetch a bounded page of the columns used for filters and date validation.
export async function members(p: Projection, preview = false) {
  const versions = new Map<string, number>()
  const titles: string[] = []
  let after: string | null = null,
    skipped = 0
  for (;;) {
    const rows: { value: Entry }[] = await db.execute<{ value: Entry }>(sql`
      select jsonb_build_object('id',r.id,'version',r.value->'version','kind',r.kind,
        'title',r.value->'title','created',r.value->'created','updated',r.value->'updated',
        'data',r.value->'data','tags',r.value->'tags','favorite',${favorite}) as value
      from records r where r.kind=${p.mapping.kind} and r.value->>'trashed'='false'
      ${after ? sql`and r.id>${after}` : sql``} order by r.id limit 256`)
    for (const { value: r } of rows) {
      if (!eligible(p, r)) {
        skipped++
        continue
      }
      versions.set(r.id, r.version)
      if (preview && titles.length < 3) {
        const key = p.mapping.fields?.title
        titles.push((key ? text(r.data[key]) : r.title).slice(0, 300))
      }
    }
    const last = rows.at(-1)
    if (rows.length < 256 || !last) break
    after = last.value.id
  }
  return { versions, skipped, titles }
}

// Reverse only changes to explicitly bound fields. Keep the original data
// (including unrepresented statuses) when the phone echoes unchanged values.
export function sourcePatch(p: Projection, change: Patch, old?: Entry): Patch {
  const m = p.mapping
  if (!m.fields) return change
  const prior = old ? projectEntry(p, old) : undefined
  const data = { ...old?.data }
  const result: Patch = { data }
  if (old) result.version = old.version
  if (change.title !== undefined) {
    if (m.fields.title) data[m.fields.title] = change.title
    if (!m.fields.title || !old) result.title = change.title
  }
  if (change.body !== undefined) {
    if (m.fields.body === '$body') {
      if (old?.doc) throw invalid()
      result.body = change.body
    } else if (m.fields.body) {
      if (change.body.trim()) data[m.fields.body] = change.body
      else delete data[m.fields.body]
    } else if (change.body) throw invalid()
  }
  for (const [slot, k] of Object.entries(m.fields)) {
    if (!k || slot === 'title' || slot === 'body') continue
    let value = change.data?.[slot]
    if (prior && value === prior.data[slot]) continue
    if (m.service === 'Tasks' && slot === 'status') {
      const done = value === 'Done'
      value = p.d.fields.find((f) => f.key === k)?.type === 'checkbox' ? done : done ? m.done : m.open
    }
    if (m.service === 'Tasks' && slot === 'priority' && typeof value === 'string')
      value = (m.priorities ?? priorities)[priorities.indexOf(value)]
    if (value === undefined) delete data[k]
    else data[k] = value
  }
  return patch.parse(result)
}
