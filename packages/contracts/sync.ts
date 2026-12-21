import { z } from 'zod'
import { id, key, name, folderPath, type Definition } from './index'

export const syncProtocol = z.enum([
  'caldav',
  'carddav',
  'subscription',
  'reminders',
  'personal',
  'notes',
  'capture',
])
export const isMail = (protocol: SyncProtocol) => protocol === 'notes' || protocol === 'capture'
export const taskFields = z
  .strictObject({
    status: key,
    open: name.default('To do'),
    done: name.default('Done'),
    due: key.optional(),
    time: key.optional(),
    zone: key.optional(),
    priority: key.optional(),
    repeat: key.optional(),
  })
  .refine(
    (x) => x.open !== x.done && (!x.time || x.due) && (!x.zone || x.time),
    'Inconsistent task mapping',
  )
export type TaskFields = z.infer<typeof taskFields>
export function suggestedTasks(d: Definition): TaskFields | undefined {
  const status =
    d.fields.find(
      (f) => ['select', 'status'].includes(f.type) && f.options.includes('Done') && f.options.length > 1,
    ) ?? d.fields.find((f) => f.type === 'checkbox')
  if (!status) return
  const field = (key: string, type: string) => d.fields.find((f) => f.type === type && f.key === key)
  const due = field('due', 'date')?.key ?? d.fields.find((f) => f.type === 'date')?.key
  const time = due ? field('due_time', 'time')?.key : undefined
  return taskFields.parse({
    status: status.key,
    open: status.options.find((o) => o !== 'Done') ?? 'To do',
    due,
    time,
    zone: time ? field('time_zone', 'timezone')?.key : undefined,
    priority: field('priority', 'select')?.options.includes('High') ? 'priority' : undefined,
    repeat: d.slug === 'tasks' && field('repeat', 'select') ? 'repeat' : undefined,
  })
}
export const connectionInput = z
  .strictObject({
    label: name,
    kind: key,
    protocol: syncProtocol,
    device: id.optional(),
    mapping: taskFields.optional(),
    folder: folderPath.optional(),
    trash: z.boolean().optional(),
    write: z.boolean().default(false),
    expires: z.iso.datetime().optional(),
  })
  .refine((x) => x.protocol !== 'subscription' || !x.write, 'Subscriptions are read-only')
  .refine((x) => x.protocol !== 'capture' || (x.write && !x.trash), 'Capture only creates notes')
export const connectionInfo = z.object({
  id,
  label: name,
  kind: key,
  protocol: syncProtocol,
  write: z.boolean(),
  expires: z.string().nullable(),
  used: z.string().nullable(),
  device: id.nullable(),
  suspended: z.boolean(),
  lastSuccess: z.string().nullable(),
  failure: z.number().int().nullable(),
  mapping: taskFields.nullable(),
  folder: folderPath.nullable(),
  trash: z.boolean(),
})
export const issuedConnection = connectionInfo.extend({ url: z.url(), password: z.string().optional() })
export const devices = z.object({
  enabled: z.boolean(),
  notes: z.boolean(),
  pushKey: z.string().nullable(),
  devices: z.array(z.object({ id, label: name, suspended: z.boolean() })),
})
export const syncCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('policy'), enabled: z.boolean() }),
  z.strictObject({ action: z.literal('rename'), id, label: name }),
  z.strictObject({ action: z.literal('revokeDevice'), id }),
  z.strictObject({ action: z.literal('pauseDevice'), id, suspended: z.boolean() }),
  z.strictObject({ action: z.literal('pause'), id, suspended: z.boolean() }),
  z.strictObject({ action: z.literal('readOnly'), id }),
  z.strictObject({ action: z.literal('rotate'), id }),
  z.strictObject({ action: z.literal('pair'), id }),
  z.strictObject({ action: z.literal('redeem'), code: z.string().regex(/^[\w-]{43}$/) }),
])
export const syncResult = z.object({
  ok: z.literal(true),
  issued: issuedConnection.optional(),
  pairing: z.string().optional(),
})
const pushEndpoint = z
  .url()
  .max(2048)
  .refine((s) => {
    if (!URL.canParse(s)) return false
    const u = new URL(s)
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.hash &&
      ['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com'].includes(
        u.hostname,
      )
    )
  }, 'Unsupported push service')
export const pushCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('subscribe'),
    endpoint: pushEndpoint,
    keys: z.strictObject({
      auth: z.string().regex(/^[\w-]{22}$/),
      p256dh: z.string().regex(/^[\w-]{87}$/),
    }),
    includeNative: z.boolean().default(false),
  }),
  z.strictObject({ action: z.literal('unsubscribe'), endpoint: pushEndpoint }),
])
export type SyncProtocol = z.infer<typeof syncProtocol>
export const collectionExport = z.object({ kind: key })
export const exchangeFile = z.object({ format: z.enum(['ics', 'vcf']), text: z.string() })
