import ICAL from 'ical.js'
import { isDeepStrictEqual } from 'node:util'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db'
import { name, type Definition, type Entry } from '../contracts'
import { timezone } from '../contracts/structured'
import { repeatReminder } from '../contracts/access'
import type { TaskFields } from '../contracts/sync'
import { requireAction } from '../permissions/policy'
import { nextReminder } from './reminders'
import { Problem, save } from './service'
import type { Resource } from './dav'

export type SyncDefinition = Definition & {
  projection?: import('./sync/projection').Projection
  todo?: {
    origin: string
    folder?: string | null | undefined
  } & ({ personal: true; fields?: never } | { personal: false; fields: TaskFields })
}

type Component = InstanceType<typeof ICAL.Component>
function text(item: Component, field: string) {
  const value: unknown = item.getFirstProperty(field)?.toJSON()[3]
  return typeof value === 'string' ? value : ''
}
function set(item: Component, field: string, value: string | number, type = 'text', zone = '') {
  item.removeAllProperties(field)
  if (value !== '') item.addProperty(new ICAL.Property([field, zone ? { tzid: zone } : {}, type, value]))
}
const stamp = (date: string) => new Date(date).toISOString().replace(/\.\d{3}Z$/, 'Z')
const priority = (n: number) => (n === 0 ? '' : n < 5 ? 'High' : n === 5 ? 'Medium' : 'Low')
const number = (item: Component, key: string, max: number) =>
  z
    .number()
    .int()
    .min(0)
    .max(max)
    .parse(item.getFirstPropertyValue(key) ?? 0)
function parse(text: string) {
  try {
    const doc = ICAL.Component.fromString(text.trim())
    const todos = doc.getAllSubcomponents('vtodo')
    const task = todos[0]
    if (
      text.includes('\0') ||
      doc.name !== 'vcalendar' ||
      !task ||
      todos.length !== 1 ||
      doc.getAllSubcomponents().some((c) => !['vtodo', 'vtimezone'].includes(c.name)) ||
      task.getAllSubcomponents().some((c) => c.name !== 'valarm') ||
      task.hasProperty('recurrence-id') ||
      task.hasProperty('rdate') ||
      task.hasProperty('exdate') ||
      ['uid', 'summary', 'due', 'dtstart', 'status', 'priority', 'rrule', 'completed'].some(
        (k) => task.getAllProperties(k).length > 1,
      )
    )
      throw Error()
    return { doc, task }
  } catch {
    throw new Problem('Expected a single reminder')
  }
}

// Personal alarms are per-recipient, never stored in the shared DAV resource or
// in the source document. RLS on both notices and records is required here.
export async function personalResources(d: SyncDefinition): Promise<Resource[]> {
  const rows = await db.execute<{ entry: Entry; uid: string; due: string }>(sql`
    select r.value as entry,n.id as uid,n.created::text as due from notices n join records r on n.record=r.id
    where r.kind=${d.slug} and n.tenant=lb_tenant() and n.recipient=lb_user() and n.message='Reminder'
      and not n.seen and r.value->>'trashed'='false' order by n.id`)
  return rows
    .filter((r) => d.todo?.folder == null || (r.entry.folderPath ?? '') === d.todo.folder)
    .map(({ entry, uid, due }) => ({ entry, uid, href: uid + '.ics', original: stamp(due) }))
}
export async function dismissPersonal(r: Resource) {
  const [row] = await db.execute<{ anchor: string; zone: string; frequency: string | null }>(sql`
    select anchor::text,zone,frequency from notices where id=${r.uid} and record=${r.entry.id}
      and recipient=lb_user() and message='Reminder' and not seen for update`)
  if (!row) throw new Problem('Reminder already changed', 409)
  if (row.frequency) {
    const due = nextReminder(
      row.anchor,
      row.zone,
      repeatReminder.parse(row.frequency),
      new Date(Math.max(Date.now(), Date.parse(r.original))),
    )
    await db.execute(sql`update notices set created=${due},id=gen_random_uuid() where id=${r.uid}`)
  } else await db.execute(sql`update notices set seen=true where id=${r.uid}`)
}

export function writeTask(d: SyncDefinition, r: Resource) {
  const binding = d.todo
  if (!binding) throw new Problem('Not a reminder list')
  const { doc, task } =
    !binding.personal && r.original
      ? parse(r.original)
      : parse(
          'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Lifebase//Reminders//EN\r\nBEGIN:VTODO\r\nEND:VTODO\r\nEND:VCALENDAR',
        )
  const entry = r.entry
  set(task, 'uid', r.uid)
  set(task, 'summary', entry.title)
  set(task, 'dtstamp', stamp(entry.updated), 'date-time')
  if (!task.hasProperty('url')) set(task, 'url', binding.origin + '/#/page/' + entry.id, 'uri')
  if (binding.personal) {
    set(task, 'due', r.original, 'date-time')
    set(task, 'status', 'NEEDS-ACTION')
    const alarm = new ICAL.Component('valarm')
    set(alarm, 'action', 'DISPLAY')
    set(alarm, 'description', entry.title)
    set(alarm, 'trigger', r.original, 'date-time')
    task.addSubcomponent(alarm)
    return doc
  }
  const f = binding.fields
  const str = (k?: string) => (k && typeof entry.data[k] === 'string' ? entry.data[k] : '')
  const done = entry.data[f.status] === true || str(f.status) === f.done
  set(task, 'description', entry.body)
  set(
    task,
    'status',
    done ? 'COMPLETED' : str(f.status) === 'In progress' ? 'IN-PROCESS' : 'NEEDS-ACTION',
  )
  if (done) {
    if (!task.hasProperty('completed')) set(task, 'completed', stamp(entry.updated), 'date-time')
    set(task, 'percent-complete', 100, 'integer')
  } else {
    task.removeAllProperties('completed')
    if (number(task, 'percent-complete', 100) === 100) task.removeAllProperties('percent-complete')
  }
  if (f.due) {
    const date = str(f.due)
    // Older or custom objects may only have a date field. Preserve client
    // time data in the resource without silently changing their definitions.
    const time = f.time ? str(f.time) : text(task, 'due').slice(11, 16)
    const zone = f.zone
      ? str(f.zone)
      : text(task, 'due').endsWith('Z')
        ? 'UTC'
        : String(task.getFirstProperty('due')?.getParameter('tzid') ?? '')
    if (date && time) {
      const seconds = text(task, 'due').slice(16, 19) || ':00'
      set(
        task,
        'due',
        `${date}T${time}${seconds}${zone === 'UTC' ? 'Z' : ''}`,
        'date-time',
        zone === 'UTC' ? '' : zone,
      )
    } else set(task, 'due', date, 'date')
  }
  if (f.priority) {
    const level = str(f.priority)
    if (priority(number(task, 'priority', 9)) !== level)
      set(
        task,
        'priority',
        level === 'High' ? 1 : level === 'Medium' ? 5 : level === 'Low' ? 9 : '',
        'integer',
      )
  }
  // Lifebase creates the next record on completion. Advertising RRULE as
  // well causes clients to independently create a second successor.
  if (f.repeat) set(task, 'x-lifebase-repeat', str(f.repeat))
  return doc
}

export async function putTask(
  d: SyncDefinition,
  body: string,
  href: string,
  prior?: Resource,
): Promise<Resource> {
  const binding = d.todo
  if (!binding) throw new Problem('Not a reminder list')
  const { doc, task } = parse(body)
  const uid = text(task, 'uid')
  if (!uid || uid.length > 1024 || /[\r\n]/.test(uid) || (prior && uid !== prior.uid))
    throw new Problem('Missing or conflicting UID', 409)
  const status = z
    .enum(['NEEDS-ACTION', 'IN-PROCESS', 'COMPLETED', ''])
    .parse(text(task, 'status').toUpperCase())
  const complete =
    status === 'COMPLETED' ||
    (!status && (task.hasProperty('completed') || number(task, 'percent-complete', 100) === 100))
  if (binding.personal) {
    if (!prior || !complete)
      throw new Problem('Only completion is supported for personal reminders', 403)
    await dismissPersonal(prior)
    return prior
  }
  requireAction(prior ? 'records.update' : 'records.create', d.slug)
  if (
    !prior &&
    (
      await db.execute(sql`select 1 from records r left join sync_resources s on s.record=r.id and s.kind=r.kind
     where r.kind=${d.slug} and (coalesce(s.uid,r.id::text)=${uid} or coalesce(s.href,r.id::text||'.ics')=${href}) limit 1`)
    ).length
  )
    throw new Problem('Reminder already exists', 409)
  const f = binding.fields
  const data = { ...prior?.entry.data }
  const field = d.fields.find((x) => x.key === f.status)
  if (field?.type === 'checkbox') data[f.status] = complete
  else if (complete) data[f.status] = f.done
  else if (status === 'IN-PROCESS' && field?.options.includes('In progress'))
    data[f.status] = 'In progress'
  else if (!data[f.status] || data[f.status] === f.done || data[f.status] === 'In progress')
    data[f.status] = f.open
  const assign = (k: string | undefined, v: string) => {
    if (!k) return
    if (v) data[k] = v
    else delete data[k]
  }
  const due = text(task, 'due')
  const zone = due.endsWith('Z')
    ? 'UTC'
    : String(task.getFirstProperty('due')?.getParameter('tzid') ?? '')
  if (due) {
    z.iso.date().parse(due.slice(0, 10))
    if (due.length > 10) z.iso.time().parse(due.slice(11).replace(/Z$/, ''))
    if (zone) timezone.parse(zone)
  }
  assign(f.due, due.slice(0, 10))
  assign(f.time, due.slice(11, 16))
  assign(f.zone, zone)
  assign(f.priority, priority(number(task, 'priority', 9)))
  if (task.hasProperty('rrule')) {
    const rule = String(task.getFirstPropertyValue('rrule')).toUpperCase()
    const match = /^FREQ=(DAILY|WEEKLY|MONTHLY)(;INTERVAL=1)?$/.exec(rule)
    if (!f.repeat || !due || !match?.[1]) throw new Problem('Unsupported task recurrence', 409)
    data[f.repeat] = repeatReminder.parse(match[1][0] + match[1].slice(1).toLowerCase())
    task.removeAllProperties('rrule')
  }
  const title = name.parse(text(task, 'summary') || 'Reminder')
  const description = text(task, 'description')
  if (prior?.entry.doc && description !== prior.entry.body)
    throw new Problem('Edit rich content in Studio', 409)
  const original = doc.toString()
  if (
    prior &&
    prior.entry.title === title &&
    prior.entry.body === description &&
    isDeepStrictEqual(prior.entry.data, data) &&
    (prior.original === original || writeTask(d, prior).toString() === original)
  )
    return prior
  const entry = await save(
    {
      ...(prior ? { version: prior.entry.version } : { kind: d.slug, folderPath: binding.folder ?? '' }),
      title,
      data,
      ...(prior?.entry.body === description ? {} : { body: description }),
    },
    'Reminders',
    prior?.entry.id,
  )
  await db.execute(sql`insert into sync_resources(kind,record,href,uid,original) values(${d.slug},${entry.id},${href},${uid},${original})
    on conflict(record) do update set href=excluded.href,uid=excluded.uid,original=excluded.original,kind=excluded.kind`)
  return { entry, href, uid, original }
}
