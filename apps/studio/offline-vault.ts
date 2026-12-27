import { get, update, del } from 'idb-keyval'
import { z } from 'zod'
import { id, key, name, definition, record, type Entry } from '../../packages/contracts'

// Only the fields displayed by the offline reader are retained. A separate
// local passphrase unlocks the snapshot; it is never a server credential.
const item = z.object({
  id,
  kind: key,
  title: name,
  body: z.string(),
  version: z.int().positive(),
  editable: z.boolean(),
  draft: z.object({ title: name, body: z.string().max(4000000) }).optional(),
})
const snapshot = z.object({
  principal: z.string(),
  tenant: z.string(),
  kinds: z.array(key),
  rows: z.array(item),
  at: z.number(),
})
export type Snapshot = z.infer<typeof snapshot>
export type OfflineItem = Snapshot['rows'][number]
const slot = 'lb:offline:v1'
type Envelope = {
  salt: Uint8Array<ArrayBuffer>
  iv: Uint8Array<ArrayBuffer>
  bytes: ArrayBuffer
  revision: string
}
const encode = new TextEncoder()
const random = (length: number) => crypto.getRandomValues(new Uint8Array(length))
async function derive(pass: string, salt: Uint8Array<ArrayBuffer>) {
  const secret = await crypto.subtle.importKey('raw', encode.encode(pass), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    secret,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
const sessionSlot = 'lb:training:v1'
const workout = z.strictObject({
  principal: z.string(),
  tenant: z.string(),
  definition,
  base: record,
  local: record,
})
export type WorkoutCopy = z.infer<typeof workout>
export const hasWorkout = async () => !!(await get(sessionSlot))
export const unlockWorkout = (pass: string, initial?: WorkoutCopy) =>
  openVault(sessionSlot, workout, pass, initial)
export const unlock = (pass: string, initial?: Snapshot) => openVault(slot, snapshot, pass, initial)
async function openVault<T>(slot: string, schema: z.ZodType<T>, pass: string, initial?: T) {
  const stored = await get<Envelope>(slot)
  if (stored && initial) throw Error('Unlock or clear the existing offline collection first.')
  if (!stored && !initial) throw Error('No offline collection on this device.')
  const salt = stored?.salt ?? random(16)
  const secret = await derive(pass, salt)
  let revision = stored?.revision
  const clear = async () =>
    update<Envelope | undefined>(slot, (old) => {
      if (!old || old.revision !== revision) throw Error('Offline copy changed. Unlock it again.')
      return undefined
    })
  const persist = async (data: T) => {
    const iv = random(12)
    const bytes = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      secret,
      encode.encode(JSON.stringify(schema.parse(data))),
    )
    const next = crypto.randomUUID()
    await update<Envelope>(slot, (old) => {
      if (old?.revision !== revision) throw Error('Offline copy changed. Unlock it again.')
      return { iv, bytes, salt, revision: next }
    })
    revision = next
  }
  if (initial) {
    await persist(initial)
    return { persist, clear, data: initial }
  }
  if (!stored) throw Error('No offline collection.')
  const raw = await crypto.subtle
    .decrypt({ name: 'AES-GCM', iv: stored.iv }, secret, stored.bytes)
    .catch(() => {
      throw Error('Unable to unlock this copy.')
    })
  return { persist, clear, data: schema.parse(JSON.parse(new TextDecoder().decode(raw))) }
}
export const hasOffline = async () => !!(await get(slot))
export const clearOffline = () => del(slot)
export function reconcile(local: OfflineItem, remote: Entry) {
  if (
    !local.draft ||
    remote.id !== local.id ||
    remote.kind !== local.kind ||
    remote.doc ||
    remote.trashed
  )
    return 'blocked'
  const patch: { version: number; title?: string; body?: string } = { version: remote.version }
  for (const k of ['title', 'body'] as const) {
    if (local.draft[k] === local[k] || remote[k] === local.draft[k]) continue
    if (remote[k] !== local[k]) return 'conflict'
    patch[k] = local.draft[k]
  }
  return patch
}
