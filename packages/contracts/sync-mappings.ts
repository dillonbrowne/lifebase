import { z } from 'zod'
import { isFinancial, syncKey } from './features'
import { filter, id, key, name, type Definition, type Field } from './index'

export const destinations = ['Calendar', 'Contacts', 'Tasks', 'Notes'] as const
export type Destination = (typeof destinations)[number]
export const defaultTypes = { Calendar: 8, Contacts: 9, Tasks: 7, Notes: 10 }
export const additionalTypes = { Calendar: 13, Contacts: 14, Tasks: 15, Notes: 17 }
const common = {
  // Omission selects the record title. Body is opt-in; "$body" is not a field key.
  title: key.optional(),
  body: z
    .string()
    .refine((v) => v === '$body' || key.safeParse(v).success)
    .optional(),
}
const calendar = z.strictObject({
  ...common,
  date: key,
  start: key.optional(),
  end_date: key.optional(),
  end: key.optional(),
  time_zone: key.optional(),
  location: key.optional(),
  private: key.optional(),
  all_day: key.optional(),
})
const contacts = z.strictObject({
  ...common,
  first_name: key.optional(),
  last_name: key.optional(),
  email: key.optional(),
  phone: key.optional(),
  company: key.optional(),
  job_title: key.optional(),
  birthday: key.optional(),
})
const reminders = z.strictObject({
  ...common,
  status: key.optional(),
  due: key.optional(),
  due_time: key.optional(),
  time_zone: key.optional(),
  priority: key.optional(),
})
const base = {
  folderId: z
    .string()
    .refine((v) => ['7', '8', '9', '10'].includes(v) || id.safeParse(v).success)
    .optional(),
  kind: key,
  name: name.max(100).regex(/^[^/\\\p{Cc}]+$/u),
  paused: z.boolean().default(false),
  create: z.boolean().default(false),
  update: z.boolean().default(false),
  trash: z.boolean().default(false),
  filters: z
    .array(filter.extend({ field: name, value: z.string().max(1000) }))
    .max(20)
    .default([]),
  view: id.optional(),
}
// Only a standard Quick setup folder can omit fields. The server checks the
// object/service pair, including on every subsequent sync.
export const syncMapping = z
  .discriminatedUnion('service', [
    z.strictObject({ ...base, service: z.literal('Calendar'), fields: calendar.optional() }),
    z.strictObject({ ...base, service: z.literal('Contacts'), fields: contacts.optional() }),
    z.strictObject({
      ...base,
      service: z.literal('Tasks'),
      fields: reminders.optional(),
      open: name.optional(),
      done: name.optional(),
      priorities: z.array(name).length(3).optional(),
    }),
    z.strictObject({
      ...base,
      service: z.literal('Notes'),
      fields: z.strictObject(common).optional(),
      summary: z.array(key).max(20).optional(),
      link: z.boolean().optional(),
    }),
  ])
  .meta({ id: 'SyncMapping' })
export type SyncMapping = z.infer<typeof syncMapping>
export const writable = (m: SyncMapping) => m.create || m.update || m.trash
export const mappings = z
  .array(syncMapping)
  .min(1)
  .max(32)
  .superRefine((rows, ctx) => {
    const names = new Set<string>(),
      ids = new Set<string>(),
      writers = new Set<string>()
    rows.forEach((m, i) => {
      const label = m.service + ':' + m.name.toLowerCase()
      const issue = (message: string) => ctx.addIssue({ code: 'custom', path: [i], message })
      if (names.has(label) || (m.folderId && ids.has(m.folderId))) issue('Duplicate folder')
      if (writable(m) && writers.has(m.kind)) issue('Only one writable folder per object')
      if (writable(m)) writers.add(m.kind)
      names.add(label)
      if (m.folderId) ids.add(m.folderId)
    })
  })
const text = ['text', 'long text']
export const properties: Record<Destination, Record<string, string[]>> = {
  Calendar: {
    title: text,
    date: ['date'],
    start: ['time'],
    end_date: ['date'],
    end: ['time'],
    time_zone: ['timezone'],
    all_day: ['checkbox'],
    location: [...text, 'location'],
    private: ['checkbox'],
    body: text,
  },
  Contacts: {
    title: text,
    first_name: text,
    last_name: text,
    email: ['email', 'text'],
    phone: ['phone', 'text'],
    company: text,
    job_title: text,
    birthday: ['date'],
    body: text,
  },
  Tasks: {
    title: text,
    status: ['checkbox', 'status', 'select'],
    due: ['date'],
    due_time: ['time'],
    time_zone: ['timezone'],
    priority: ['select'],
    body: text,
  },
  Notes: { title: text, body: text },
}
const aliases: Record<string, string[]> = {
  date: ['start_date', 'departure_date', 'departure', 'deadline', 'birthday'],
  start: ['start_time', 'departure_time'],
  end_date: ['return_date', 'return'],
  end: ['end_time', 'return_time'],
  location: ['destination'],
  status: ['completed', 'complete', 'done'],
  due: ['due_date', 'deadline'],
  email: ['email_address'],
  phone: ['mobile'],
  body: ['instructions', 'description'],
  time_zone: ['timezone'],
}
export const simpleField = (f: Field) =>
  !['formula', 'rollup', 'relation', 'file', 'photo'].includes(f.type)
export function suggestFields(d: Definition, service: Destination) {
  const fields: Record<string, string> = {}
  for (const [slot, types] of Object.entries(properties[service])) {
    if (slot === 'title') continue
    const available = d.fields.filter(
      (f) => types.includes(f.type) && !Object.values(fields).includes(f.key),
    )
    const k = [syncKey(d, slot), slot, ...(aliases[slot] ?? [])].find(
      (x) => x && available.some((f) => f.key === x),
    )
    if (k) fields[slot] = k
    else if (available.length === 1 && available[0] && ['date', 'due', 'status'].includes(slot))
      fields[slot] = available[0].key
  }
  if (!fields['start'] && !fields['due_time']) delete fields['time_zone']
  if (!fields['start']) delete fields['end']
  if (service === 'Tasks' && !fields['due']) {
    delete fields['due_time']
    delete fields['time_zone']
  }
  return fields
}
export const systemFilters = ['title', 'tags', 'favorite', 'created', 'updated']
export function mappingKeys(m: SyncMapping) {
  return [
    ...Object.values(m.fields ?? {}).filter((k): k is string => typeof k === 'string' && k !== '$body'),
    ...(m.service === 'Notes' ? (m.summary ?? []) : []),
    ...m.filters.map((f) => f.field).filter((k) => !systemFilters.includes(k)),
  ]
}
export function mappingError(d: Definition, m: SyncMapping): string | undefined {
  if (d.slug !== m.kind || !d.enabled || isFinancial(d)) return 'Unavailable collection'
  const field = (k?: string) => d.fields.find((f) => f.key === k)
  if (
    m.filters.some(
      (f) =>
        !systemFilters.includes(f.field) && !d.fields.some((x) => x.key === f.field && simpleField(x)),
    )
  )
    return 'Unknown or unsupported filter field'
  if (!m.fields) {
    if (m.filters.length || m.view || (m.service === 'Notes' && (m.summary?.length || m.link)))
      return 'Map fields before customizing this folder'
    return
  }
  const keys = new Set<string>()
  for (const [slot, k] of Object.entries(m.fields)) {
    if (!k) continue
    if (slot === 'body' && k === '$body') continue
    const f = field(k)
    if (!f || !properties[m.service][slot]?.includes(f.type)) return `Choose a compatible ${slot} field`
    if (keys.has(k)) return 'Choose distinct fields'
    keys.add(k)
  }
  if (m.create && d.fields.some((f) => f.required && !keys.has(f.key)))
    return 'Map all required fields before enabling creation'
  if (m.service === 'Calendar') {
    if (!m.fields.start && (m.fields.end || m.fields.time_zone)) return 'Map start time first'
  } else if (m.service === 'Tasks') {
    const status = field(m.fields.status)
    if ((m.update || m.create) && !status) return 'Choose a completion field for editing'
    if (
      status &&
      status.type !== 'checkbox' &&
      (!m.open ||
        !m.done ||
        m.open === m.done ||
        !status.options.includes(m.open) ||
        !status.options.includes(m.done))
    )
      return 'Choose distinct open and completed values'
    if ((m.fields.due_time && !m.fields.due) || (m.fields.time_zone && !m.fields.due_time))
      return 'Choose a due date and time first'
    if (m.fields.priority) {
      const values = m.priorities ?? ['Low', 'Medium', 'High']
      if (
        new Set(values).size !== 3 ||
        !values.every((v) => field(m.fields?.priority)?.options.includes(v))
      )
        return 'Choose three valid priorities'
    }
  } else if (m.service === 'Notes') {
    if (m.summary && new Set(m.summary).size !== m.summary.length)
      return 'Choose each summary field once'
    if (m.summary?.some((k) => !d.fields.some((f) => f.key === k && simpleField(f))))
      return 'Choose readable summary fields'
    if ((m.summary?.length || m.link) && writable(m)) return 'Generated notes are read only'
  }
  return undefined
}
