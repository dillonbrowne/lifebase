import { Temporal } from '@js-temporal/polyfill'
import { Parser } from 'htmlparser2'
import { z } from 'zod'
import { type Entry, type Definition, type Patch, patch } from '../../contracts'
import { type ExchangeService } from '../../contracts/sync'
import { child, field, node as n, tag as t, type Element, type Tag, InvalidMessage } from './wbxml'

export type Collection = ExchangeService & { d: Definition }
const key = (d: Definition, name: string) => d.module?.fields[name] ?? name
const textValue = (value: unknown) => (typeof value === 'string' ? value : '')
const compact = (date: string) => new Date(date).toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z'
function instant(date: string, time: string, zone: string) {
  return Temporal.PlainDateTime.from(`${date}T${time || '00:00'}`)
    .toZonedDateTime(zone || 'UTC')
    .toInstant()
    .toString()
}
function parseInstant(value: string) {
  const iso = value.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z')
  return new Date(z.iso.datetime().parse(iso)).toISOString()
}
function plainText(html: string) {
  let text = ''
  const parser = new Parser({
    onopentag(tag) {
      if (['img', 'object', 'audio', 'video', 'script', 'style', 'iframe'].includes(tag))
        throw new InvalidMessage()
      if (tag === 'br') text += '\n'
    },
    ontext(value) {
      text += value
    },
    onclosetag(tag) {
      if (['p', 'div', 'li', 'tr'].includes(tag) && !text.endsWith('\n')) text += '\n'
    },
  })
  parser.end(html)
  return text.trimEnd()
}
export function render({ d, service }: Collection, r: Entry, html = false) {
  const get = (name: string) => textValue(r.data[key(d, name)])
  const fields: Element[] = []
  function add(tag: Tag, value: string) {
    if (value) fields.push(n(tag, value))
  }
  switch (service) {
    case 'Notes':
      fields.push(
        n(t.NoteSubject, r.title),
        n(t.MessageClass, 'IPM.StickyNote'),
        n(t.Modified, r.updated),
      )
      break
    case 'Contacts':
      add(t.FileAs, r.title)
      add(t.FirstName, get('first_name') || (!get('last_name') ? r.title : ''))
      add(t.LastName, get('last_name'))
      add(t.Email, get('email'))
      add(t.Mobile, get('phone'))
      add(t.JobTitle, get('job_title'))
      if (get('birthday')) add(t.Birthday, get('birthday') + 'T00:00:00.000Z')
      break
    case 'Tasks': {
      const done = get('status') === 'Done'
      fields.push(
        n(t.TaskSubject, r.title),
        n(t.Complete, Number(done)),
        n(t.Importance, get('priority') === 'High' ? 2 : get('priority') === 'Low' ? 0 : 1),
      )
      if (done) add(t.CompletedAt, r.updated)
      if (get('due')) {
        const time = get('due_time') || '00:00'
        add(t.Due, `${get('due')}T${time}:00.000Z`)
        add(t.UtcDue, new Date(instant(get('due'), time, get('time_zone'))).toISOString())
      }
      break
    }
    case 'Calendar': {
      const day = get('date'),
        time = get('start'),
        zone = time ? get('time_zone') : 'UTC'
      const start = instant(day, time, zone)
      const end =
        get('end_date') || get('end')
          ? instant(get('end_date') || day, get('end') || time, zone)
          : Temporal.Instant.from(start)
              .add({ hours: time ? 1 : 24 })
              .toString()
      fields.push(
        n(t.TimeZone, Buffer.alloc(172).toString('base64')),
        n(t.Stamp, compact(r.updated)),
        n(t.Start, compact(start)),
        n(t.End, compact(end)),
        n(t.Subject, r.title),
        n(t.UID, r.id),
        n(t.AllDay, Number(!time)),
        n(t.Sensitivity, r.data[key(d, 'private')] ? 2 : 0),
      )
      add(t.Location, get('location'))
    }
  }
  const content = html
    ? '<html><body>' +
      r.body
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replace(/\r?\n/g, '<br>') +
      '</body></html>'
    : r.body
  fields.push(
    n(t.Body, [
      n(t.BodyType, html ? 2 : 1),
      n(t.Size, Buffer.byteLength(content)),
      n(t.Truncated, 0),
      n(t.Data, content),
    ]),
  )
  return n(t.ApplicationData, fields)
}

// Apply only fields represented by this transport. Missing properties, custom
// fields and rich documents must survive a phone editing a single attribute.
export function changes({ d, service }: Collection, app: Element, old?: Entry): Patch {
  const data = { ...old?.data }
  function set(name: string, value: string | boolean | undefined) {
    const k = key(d, name)
    if (value === undefined || !d.fields.some((f) => f.key === k)) return
    if (value === '') delete data[k]
    else data[k] = value
  }
  const read = (id: Tag) => field(app, id)
  let title: string | undefined
  if (
    child(app, t.Recurrence) ||
    child(app, t.Repeat) ||
    child(app, t.Attachments)?.children.length ||
    child(app, t.Attendees)?.children.length
  )
    throw new InvalidMessage()
  switch (service) {
    case 'Notes':
      title = read(t.NoteSubject)
      break
    case 'Contacts': {
      set('first_name', read(t.FirstName))
      set('last_name', read(t.LastName))
      set('job_title', read(t.JobTitle))
      set('phone', read(t.Mobile) ?? read(t.HomePhone) ?? read(t.BusinessPhone))
      set('email', read(t.Email)?.replace(/^.*<([^<>]+)>$/, '$1'))
      const birthday = read(t.Birthday)
      set('birthday', birthday && parseInstant(birthday).slice(0, 10))
      title =
        read(t.FileAs) ||
        (!old ? [read(t.FirstName), read(t.LastName)].filter(Boolean).join(' ') : undefined)
      break
    }
    case 'Tasks': {
      title = read(t.TaskSubject)
      const done = read(t.Complete)
      if (done === '1') set('status', 'Done')
      else if (!old || (done === '0' && data['status'] === 'Done')) set('status', 'To do')
      const priority = read(t.Importance)
      if (priority) set('priority', ['Low', 'Medium', 'High'][Number(priority)])
      const due = read(t.Due) ?? read(t.UtcDue)
      if (due !== undefined) {
        const when = due && parseInstant(due)
        set('due', when.slice(0, 10))
        set('due_time', when.slice(11, 16) === '00:00' ? '' : when.slice(11, 16))
      }
      break
    }
    case 'Calendar': {
      title = read(t.Subject)
      set('location', read(t.Location))
      if (read(t.Sensitivity) !== undefined) set('private', read(t.Sensitivity) !== '0')
      if (!old || read(t.Start) || read(t.End) || read(t.AllDay) !== undefined) {
        const start = parseInstant(read(t.Start) ?? ''),
          end = parseInstant(read(t.End) ?? '')
        const allDay = read(t.AllDay) === '1'
        if (end <= start || (!allDay && start.slice(0, 16) === end.slice(0, 16)))
          throw new InvalidMessage()
        const zone = allDay ? 'UTC' : textValue(data[key(d, 'time_zone')]) || 'UTC'
        const local = (s: string) =>
          Temporal.Instant.from(s).toZonedDateTimeISO(zone).toPlainDateTime().toString()
        set('date', local(start).slice(0, 10))
        set('start', allDay ? '' : local(start).slice(11, 16))
        set('end_date', local(end).slice(0, 10))
        set('end', allDay ? '' : local(end).slice(11, 16))
        set('time_zone', allDay ? '' : zone)
      }
    }
  }
  const result: Patch = { data }
  const body = child(app, t.Body)
  if (body) {
    const type = field(body, t.BodyType),
      content = field(body, t.Data) ?? ''
    if ((type !== '1' && type !== '2') || field(body, t.Truncated) === '1') throw new InvalidMessage()
    const text = type === '2' ? plainText(content) : content
    if (text !== old?.body) {
      if (old?.doc) throw new InvalidMessage()
      result.body = text
    }
  }
  if (title?.trim()) result.title = title
  else if (!old) result.title = result.body?.split('\n')[0]?.slice(0, 300) || 'Untitled'
  if (old) result.version = old.version
  return patch.parse(result)
}
