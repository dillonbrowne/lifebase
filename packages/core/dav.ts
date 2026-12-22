import ICAL from 'ical.js'
import { Temporal } from '@js-temporal/polyfill'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db'
import { name, type Entry, type Definition } from '../contracts'
import { isGroup, timezone } from '../contracts/structured'
import { attachmentBytes, store } from '../storage'
import { requireAction } from '../permissions/policy'
import { requireLevel } from '../permissions'
import { Problem, save } from './service'
import { personalResources, putTask, writeTask, type SyncDefinition } from './tasks-dav'
import { projectEntry, eligible, favorite } from './sync/projection'
import {
  calendarData,
  calendarMatches,
  freeBusyComponent,
  type ComponentFilter,
  type CalendarReport,
  type CalendarWindow,
} from './calendar-report'

type Component = InstanceType<typeof ICAL.Component>
type Property = InstanceType<typeof ICAL.Property>
export type Resource = { entry: Entry; href: string; uid: string; original: string }
const hash = (input: string) => createHash('sha256').update(input).digest('hex')
export const etag = (resource: Resource) =>
  `"${hash(JSON.stringify([resource.entry.id, resource.entry.version, resource.uid, resource.original]))}"`
export const isCalendar = (d: Definition) => d.module?.id === 'calendar'
const key = (d: Definition, k: string) => d.module?.fields[k] ?? k
function string(v: unknown) {
  return typeof v === 'string' ? v : ''
}
const raw = (p: Property | null): unknown => p?.toJSON()[3]
const value = (c: Component, k: string) => string(raw(c.getFirstProperty(k)))
const parts = (p: Property | null) => z.array(z.string()).catch([]).parse(raw(p))
const event = (c: Component) =>
  c.getAllSubcomponents('vevent').find((x) => !x.hasProperty('recurrence-id'))
function property(
  c: Component,
  k: string,
  v: string | string[],
  type = 'text',
  params: Record<string, string> = {},
) {
  c.addProperty(new ICAL.Property([k, params, type, v]))
}
function replace(
  c: Component,
  k: string,
  v: string,
  type = 'text',
  params: Record<string, string> = {},
) {
  if (value(c, k) === v && type === 'text') return
  c.removeAllProperties(k)
  if (v) property(c, k, v, type, params)
}
function calendar() {
  const c = new ICAL.Component('vcalendar')
  property(c, 'version', '2.0')
  property(c, 'prodid', '-//Lifebase//Calendar//EN')
  return c
}
function parse(text: string, cal: boolean) {
  try {
    if (text.includes('\0') || text.length > 24 * 1024 * 1024) throw Error()
    const c = ICAL.Component.fromString(text.trim())
    if (c.name !== (cal ? 'vcalendar' : 'vcard')) throw Error()
    if (
      cal &&
      (!event(c) || c.getAllSubcomponents().some((x) => !['vevent', 'vtimezone'].includes(x.name)))
    )
      throw Error()
    return c
  } catch {
    throw new Problem(cal ? 'Expected a calendar event' : 'Expected a vCard')
  }
}
const photoMime = (bytes: Uint8Array) => {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg'
  if (Buffer.from(bytes.subarray(0, 8)).toString('hex') === '89504e470d0a1a0a') return 'png'
  if (Buffer.from(bytes.subarray(0, 3)).toString() === 'GIF') return 'gif'
  if (Buffer.from(bytes.subarray(8, 12)).toString() === 'WEBP') return 'webp'
  throw new Problem('Choose a PNG, GIF, WebP or JPEG contact photo')
}
function label(p: Property) {
  const type = p.getParameter('type')
  return (Array.isArray(type) ? type.join(',') : string(type)) || 'other'
}
function readCard(c: Component) {
  const [last_name, first_name] = parts(c.getFirstProperty('n'))
  const values = (k: string) =>
    c.getAllProperties(k).flatMap((p) => {
      const v = string(raw(p)).replace(k === 'tel' ? /^tel:/i : /^mailto:/i, '')
      return v ? [{ label: label(p), value: v }] : []
    })
  const emails = values('email'),
    phones = values('tel')
  const addresses = c.getAllProperties('adr').map((p) => {
    const [, , street, city, region, postal, country] = parts(p)
    return {
      label: label(p),
      ...Object.fromEntries(
        Object.entries({ street, city, region, postal, country }).filter(([, v]) => v),
      ),
    }
  })
  const title = value(c, 'fn') || [first_name, last_name].filter(Boolean).join(' ') || value(c, 'org')
  const data = {
    first_name,
    last_name,
    preferred_name: value(c, 'nickname'),
    job_title: value(c, 'title'),
    email: z.email().safeParse(emails[0]?.value).data,
    phone: phones[0]?.value,
    emails: emails.length ? { rows: emails } : undefined,
    phones: phones.length ? { rows: phones } : undefined,
    addresses: addresses.length ? { rows: addresses } : undefined,
    birthday: z.iso.date().safeParse(value(c, 'bday')).data,
    website: z.httpUrl().safeParse(value(c, 'url')).data,
  }
  return { title: name.parse(title), body: value(c, 'note'), data }
}
function readEvent(c: Component) {
  const start = value(c, 'dtstart'),
    end = value(c, 'dtend')
  const zone = start.endsWith('Z') ? 'UTC' : string(c.getFirstProperty('dtstart')?.getParameter('tzid'))
  const date = z.iso.date().parse(start.slice(0, 10))
  if (start.length > 10 && !z.iso.time().safeParse(start.slice(11).replace(/Z$/, '')).success)
    throw new Problem('Invalid start time')
  if (zone && !timezone.safeParse(zone).success && !c.parent?.getTimeZoneByID(zone))
    throw new Problem('Invalid event time zone')
  if (c.hasProperty('duration')) {
    try {
      const duration = ICAL.Duration.fromString(value(c, 'duration'))
      if (
        duration.toSeconds() <= 0 ||
        (start.length === 10 && (duration.hours || duration.minutes || duration.seconds))
      )
        throw Error()
    } catch {
      throw new Problem('Invalid event duration')
    }
  }
  if (end) {
    if ((start.length === 10) !== (end.length === 10) || c.hasProperty('duration'))
      throw new Problem('Inconsistent event dates')
    try {
      const asInstant = (value: string, field: string) => {
        if (value.endsWith('Z')) return Temporal.Instant.from(value).epochMilliseconds
        const tz = string(c.getFirstProperty(field)?.getParameter('tzid')) || 'UTC'
        if (c.parent?.getTimeZoneByID(tz)) {
          const time = c.getFirstPropertyValue(field)
          if (time instanceof ICAL.Time) return time.toUnixTime() * 1000
        }
        return Temporal.PlainDateTime.from(value).toZonedDateTime(tz).epochMilliseconds
      }
      if (asInstant(end, 'dtend') <= asInstant(start, 'dtstart')) throw Error()
    } catch {
      throw new Problem('Check the event time zone and end date')
    }
  }
  return {
    title: value(c, 'summary') || 'Calendar event',
    body: value(c, 'description'),
    data: {
      date,
      start: start.slice(11, 16),
      end_date: end.slice(0, 10),
      end: end.slice(11, 16),
      location: value(c, 'location'),
      time_zone: timezone.safeParse(zone).data,
      private: ['PRIVATE', 'CONFIDENTIAL'].includes(value(c, 'class').toUpperCase()),
    },
  }
}
export async function resources(d: SyncDefinition, sharing = false) {
  if (d.todo?.personal) return personalResources(d)
  const rows = await db.execute<{
    entry: Entry
    href: string | null
    uid: string | null
    original: string | null
  }>(sql`
    select ${d.projection ? sql`r.value || jsonb_build_object('favorite',${favorite})` : sql`r.value`} as entry,s.href,s.uid,s.original from records r left join sync_resources s on s.record=r.id and s.kind=r.kind
    where r.kind=${d.slug} and r.value->>'trashed'='false' ${sharing ? sql`and lb_level(r.id)>=4` : sql``} order by r.id`)
  return rows.flatMap(({ entry, href, uid, original }): Resource[] => {
    if (d.projection) {
      if (!eligible(d.projection, entry)) return []
      if (sharing && entry.data[d.projection.d.module?.fields['private'] ?? 'private']) return []
      entry = projectEntry(d.projection, entry)
      // Stored DAV originals can contain fields outside the projection.
      original = href = uid = null
    }
    if (d.todo?.folder != null && (entry.folderPath ?? '') !== d.todo.folder) return []
    if (isCalendar(d) && (!entry.data[key(d, 'date')] || (sharing && entry.data[key(d, 'private')])))
      return []
    return [
      {
        entry,
        href: href ?? entry.id + (isCalendar(d) || d.todo ? '.ics' : '.vcf'),
        uid: uid ?? entry.id,
        original: original ?? '',
      },
    ]
  })
}
export async function putResource(
  d: SyncDefinition,
  text: string,
  href: string,
  prior?: Resource,
  importing = false,
) {
  if (d.todo) return putTask(d, text, href, prior)
  const cal = isCalendar(d)
  const doc = parse(text, cal)
  const c = cal ? (event(doc) ?? doc) : doc
  const uid = value(c, 'uid') || (importing ? hash(value(c, 'email') || value(c, 'fn') || text) : '')
  if (!uid || uid.length > 1024 || /[\r\n]/.test(uid) || (prior && prior.uid !== uid))
    throw new Problem('Missing or conflicting UID', 409)
  requireAction(prior ? 'records.update' : 'records.create', d.slug)
  if (prior) await requireLevel(prior.entry.id, 3)
  if (!prior) {
    const duplicate =
      await db.execute(sql`select 1 from records r left join sync_resources s on s.record=r.id and s.kind=r.kind
      where r.kind=${d.slug} and r.value->>'trashed'='false' and coalesce(s.uid,r.id::text)=${uid} limit 1`)
    if (duplicate.length) throw new Problem('UID already in use', 409)
  }
  if (
    cal &&
    doc
      .getAllSubcomponents('vevent')
      .some((x) => value(x, 'uid') !== value(c, 'uid') || (x !== c && !x.hasProperty('recurrence-id')))
  )
    throw new Problem('Use one UID per resource', 409)
  const parsed = cal ? readEvent(c) : readCard(c)
  if (cal) {
    const seen = new Set<string>()
    for (const part of doc.getAllSubcomponents('vevent')) {
      if (
        part.getAllProperties('dtstart').length !== 1 ||
        part.getAllProperties('uid').length > 1 ||
        part.getAllProperties('dtend').length > 1
      )
        throw new Problem('Invalid event properties')
      if (part === c) continue
      const id = value(part, 'recurrence-id')
      if (!id || seen.has(id) || (id.length === 10) !== (value(c, 'dtstart').length === 10))
        throw new Problem('Invalid recurrence exception')
      seen.add(id)
      readEvent(part)
    }
  }
  const data = { ...prior?.entry.data }
  for (const [k, v] of Object.entries(parsed.data)) {
    const field = key(d, k)
    if (v !== undefined && v !== '') data[field] = v
    else delete data[field]
  }
  if (!cal) {
    const photo = value(c, 'photo')
    const field = key(d, 'photo')
    if (!photo) delete data[field]
    else if (!/^https?:/i.test(photo)) {
      const encoded = photo.replace(/^data:image\/[\w+.-]+;base64,/i, '').replace(/\s/g, '')
      if (!/^[\w+/]+=*$/.test(encoded)) throw new Problem('Invalid contact photo')
      const bytes = Buffer.from(encoded, 'base64')
      const ext = photoMime(bytes)
      requireAction('files.upload', d.slug)
      const previous = string(prior?.entry.data[field]).split('/').at(-1)
      if (!previous || !bytes.equals(await attachmentBytes(z.uuid().parse(previous)))) {
        const id = crypto.randomUUID()
        await db.transaction((tx) =>
          store(tx, { id, mime: 'image/' + ext, bytes, name: `contact.${ext}` }),
        )
        data[field] = '/api/v1/files/' + id
      }
      c.removeAllProperties('photo')
    } else delete data[field]
  }
  const original = doc.toString()
  if (
    prior &&
    prior.original === original &&
    prior.entry.title === parsed.title &&
    prior.entry.body === parsed.body &&
    isDeepStrictEqual(data, prior.entry.data)
  )
    return prior
  const entry = await save(
    {
      ...(prior ? { version: prior.entry.version } : { kind: d.slug }),
      title: parsed.title,
      ...(prior?.entry.body === parsed.body ? {} : { body: parsed.body }),
      data,
    },
    cal ? 'CalDAV' : 'CardDAV',
    prior?.entry.id,
  )
  await db.execute(sql`insert into sync_resources(kind,record,href,uid,original) values(${d.slug},${entry.id},${href},${uid},${original})
    on conflict(record) do update set href=excluded.href,uid=excluded.uid,original=excluded.original,kind=excluded.kind`)
  return { entry, href, uid, original }
}
function writeEvent(d: Definition, r: Resource) {
  const c = r.original ? parse(r.original, true) : calendar()
  const item = event(c) ?? c.addSubcomponent(new ICAL.Component('vevent'))
  const field = (k: string) => string(r.entry.data[key(d, k)])
  const date = field('date'),
    start = field('start'),
    end = field('end'),
    zone = field('time_zone')
  const dateTime = (day: string, time: string) =>
    time ? `${day}T${time}:00${zone === 'UTC' ? 'Z' : ''}` : day
  const previous = value(item, 'dtstart') ? readEvent(item).data : null
  const params: Record<string, string> = start && zone && zone !== 'UTC' ? { tzid: zone } : {}
  if (
    !previous ||
    previous.date !== date ||
    previous.start !== start ||
    (previous.time_zone ?? '') !== zone
  )
    replace(item, 'dtstart', dateTime(date, start), start ? 'date-time' : 'date', params)
  if (
    !previous ||
    previous.end_date !== field('end_date') ||
    previous.end !== end ||
    (previous.time_zone ?? '') !== zone ||
    !!start !== !!previous.start
  ) {
    item.removeAllProperties('duration')
    const day =
      field('end_date') ||
      (end ? date : !start ? Temporal.PlainDate.from(date).add({ days: 1 }).toString() : '')
    replace(item, 'dtend', day ? dateTime(day, end || start) : '', start ? 'date-time' : 'date', params)
  }
  replace(item, 'uid', r.uid)
  replace(item, 'summary', r.entry.title)
  replace(item, 'description', r.entry.body)
  replace(item, 'location', field('location'))
  if (!!r.entry.data[key(d, 'private')] !== !!previous?.private)
    replace(item, 'class', r.entry.data[key(d, 'private')] ? 'PRIVATE' : 'PUBLIC')
  replace(item, 'dtstamp', new Date(r.entry.updated).toISOString().slice(0, 19) + 'Z', 'date-time')
  return c
}
async function writeCard(d: Definition, r: Resource, includePhoto = true) {
  const c = r.original ? parse(r.original, false) : new ICAL.Component('vcard')
  if (!c.hasProperty('version')) property(c, 'version', '3.0')
  const v4 = value(c, 'version') === '4.0'
  const field = (k: string) => string(r.entry.data[key(d, k)])
  const rows = (k: string) => {
    const v = r.entry.data[key(d, k)]
    return isGroup(v) ? v.rows : []
  }
  replace(c, 'fn', r.entry.title)
  replace(c, 'uid', r.uid)
  replace(c, 'note', r.entry.body)
  const initial = readCard(c).data
  if (
    !c.hasProperty('n') ||
    field('last_name') !== (initial.last_name ?? '') ||
    field('first_name') !== (initial.first_name ?? '')
  ) {
    const prior = parts(c.getFirstProperty('n'))
    c.removeAllProperties('n')
    property(c, 'n', [
      field('last_name'),
      field('first_name'),
      ...Array.from({ length: 3 }, (_, i) => prior[i + 2] ?? ''),
    ])
  }
  replace(c, 'nickname', field('preferred_name'))
  replace(c, 'title', field('job_title'))
  if (d.fields.some((f) => f.key === 'company') && field('company')) replace(c, 'org', field('company'))
  if (field('website') !== (initial.website ?? '')) replace(c, 'url', field('website'), 'uri')
  if (field('birthday') !== (initial.birthday ?? '')) replace(c, 'bday', field('birthday'), 'date')
  for (const k of ['email', 'phone'] as const) {
    const prop = k === 'phone' ? 'tel' : 'email'
    const all = rows(k + 's').map((row) => ({
      label: string(row['label']),
      value: string(row['value']),
    }))
    const primary = field(k)
    if (primary !== (initial[k] ?? '') && all[0]?.value === initial[k]) all.shift()
    if (primary && !all.some((x) => x.value === primary)) all.unshift({ label: 'other', value: primary })
    if (JSON.stringify(all) === JSON.stringify(initial[k === 'phone' ? 'phones' : 'emails']?.rows ?? []))
      continue
    c.removeAllProperties(prop)
    for (const row of all)
      property(
        c,
        prop,
        (v4 && k === 'phone' ? 'tel:' : '') + row.value,
        k === 'phone' ? (v4 ? 'uri' : 'phone-number') : 'text',
        { type: row.label.replace(/[^\w,-]/g, '') || 'other' },
      )
  }
  if (JSON.stringify(rows('addresses')) !== JSON.stringify(initial.addresses?.rows ?? [])) {
    c.removeAllProperties('adr')
    for (const a of rows('addresses'))
      property(
        c,
        'adr',
        ['', '', ...['street', 'city', 'region', 'postal', 'country'].map((k) => string(a[k]))],
        'text',
        { type: string(a['label']).replace(/[^\w-]/g, '') || 'other' },
      )
  }
  if (includePhoto && field('photo')) {
    const bytes = await attachmentBytes(z.uuid().parse(field('photo').split('/').at(-1)))
    const mime = photoMime(bytes)
    const encoded = Buffer.from(bytes).toString('base64')
    replace(
      c,
      'photo',
      v4 ? `data:image/${mime};base64,${encoded}` : encoded,
      v4 ? 'uri' : 'binary',
      v4 ? {} : { type: mime.toUpperCase(), encoding: 'b' },
    )
  }
  return c
}
export async function renderResource(d: SyncDefinition, r: Resource, report?: CalendarReport) {
  if (!isCalendar(d) && !d.todo) return (await writeCard(d, r)).toString() + '\r\n'
  const doc = d.todo ? writeTask(d, r) : writeEvent(d, r)
  return (report ? calendarData(doc, report) : doc).toString() + '\r\n'
}
// Match individual properties of the same representation served by GET.
// Do not load attachment bytes just to test whether a PHOTO exists.
export async function matchesCard(
  d: Definition,
  r: Resource,
  filters: { name: string; match: (values: string[]) => boolean }[],
  all: boolean,
) {
  const card = await writeCard(d, r, false)
  const test = ({ name, match }: (typeof filters)[number]) => {
    const values = card.getAllProperties(name).map((p) => {
      const v = raw(p)
      return Array.isArray(v) ? v.join(';') : string(v)
    })
    if (name === 'photo' && r.entry.data[key(d, 'photo')]) values.push('')
    return match(values)
  }
  return all ? filters.every(test) : filters.some(test)
}
export function matchesCalendar(d: SyncDefinition, r: Resource, filter: ComponentFilter) {
  return calendarMatches(d.todo ? writeTask(d, r) : writeEvent(d, r), filter)
}
export function freeBusy(d: Definition, items: Resource[], range: CalendarWindow) {
  function* calendars() {
    for (const item of items) yield writeEvent(d, item)
  }
  const doc = calendar()
  doc.addSubcomponent(freeBusyComponent(calendars(), range))
  return doc.toString() + '\r\n'
}
export async function exportData(d: SyncDefinition, sharing = false) {
  const items = await resources(d, sharing)
  if (!isCalendar(d) && !d.todo) {
    const out = []
    for (const r of items) out.push(await renderResource(d, r))
    return out.join('')
  }
  const all = calendar(),
    zones = new Set<string>()
  property(all, 'x-wr-calname', d.label)
  for (const r of items) {
    const doc = d.todo ? writeTask(d, r) : writeEvent(d, r)
    if (
      sharing &&
      doc
        .getAllSubcomponents('vevent')
        .some((x) => ['PRIVATE', 'CONFIDENTIAL'].includes(value(x, 'class').toUpperCase()))
    )
      continue
    for (const component of [...doc.getAllSubcomponents()]) {
      if (component.name === 'vtimezone') {
        const zone = value(component, 'tzid')
        if (zones.has(zone)) continue
        zones.add(zone)
      }
      if (sharing) {
        const clean = (part: Component) => {
          const allowed = [
            'uid',
            'dtstamp',
            'dtstart',
            'dtend',
            'duration',
            'summary',
            'location',
            'rrule',
            'exdate',
            'rdate',
            'recurrence-id',
            'status',
            'transp',
            'sequence',
            'tzid',
            'tzname',
            'tzoffsetfrom',
            'tzoffsetto',
          ]
          for (const prop of [...part.getAllProperties()]) {
            if (!allowed.includes(prop.name)) part.removeProperty(prop)
            else
              for (const param of Object.keys(objectParams(prop)))
                if (!['tzid', 'value', 'range'].includes(param)) prop.removeParameter(param)
          }
          for (const child of [...part.getAllSubcomponents()]) {
            if (child.name === 'standard' || child.name === 'daylight') clean(child)
            else part.removeSubcomponent(child)
          }
        }
        clean(component)
      }
      all.addSubcomponent(component)
    }
  }
  return all.toString() + '\r\n'
}
export async function importData(d: Definition, text: string) {
  const cal = isCalendar(d)
  const docs: Component[] = []
  if (cal) {
    const source = parse(text, true)
    const grouped = new Map<string, Component>()
    for (const item of [...source.getAllSubcomponents('vevent')]) {
      const uid = value(item, 'uid') || hash(item.toString())
      const doc = grouped.get(uid) ?? calendar()
      doc.addSubcomponent(item)
      grouped.set(uid, doc)
    }
    for (const doc of grouped.values()) {
      for (const zone of source.getAllSubcomponents('vtimezone'))
        doc.addSubcomponent(ICAL.Component.fromString(zone.toString()))
      docs.push(doc)
    }
  } else
    for (const item of text.matchAll(/^BEGIN:VCARD\s*$[\s\S]*?^END:VCARD\s*$/gim))
      docs.push(parse(item[0], false))
  if (!docs.length) throw new Problem('No entries found')
  const known = new Map((await resources(d)).map((r) => [r.uid, r]))
  let count = 0
  for (const doc of docs) {
    const body = doc.toString()
    const uid = value(event(doc) ?? doc, 'uid') || hash(value(doc, 'email') || value(doc, 'fn') || body)
    const existing = known.get(uid)
    if (existing?.original === body) continue
    const saved = await putResource(
      d,
      body,
      existing?.href ?? hash(uid) + (cal ? '.ics' : '.vcf'),
      existing,
      true,
    )
    if (saved === existing) continue
    known.set(uid, saved)
    count++
  }
  return count
}
function objectParams(prop: Property) {
  return z.record(z.string(), z.unknown()).parse(prop.toJSON()[1])
}
