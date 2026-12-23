import { createHash, randomBytes } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { syncKey } from '../../contracts/features'
import { z } from 'zod'
import { db } from '../../db'
import { create, type Entry } from '../../contracts'
import { defaultTypes } from '../../contracts/sync-mappings'
import { eligible, favorite, members } from '../sync/projection'
import { meter } from '../../observability'
import { permits, rule } from '../../permissions/policy'
import { createOnce, Problem, save } from '../service'
import { changes, render, type Collection } from './records'
import { child, encode, field, InvalidMessage, node as n, tag as t, type Element } from './wbxml'

const events = meter.createCounter('lifebase.sync.items')
const folderId = (x: Collection) => x.projection?.mapping.folderId ?? String(defaultTypes[x.service])
function binding(x: Collection) {
  const m = x.projection?.mapping
  if (!m?.fields) return ''
  return createHash('sha256')
    .update(JSON.stringify({ ...m, name: undefined }))
    .digest('hex')
}
const newKey = () => randomBytes(16).toString('hex')
const versions = z.record(z.uuid(), z.int().nonnegative())
const receipt = z.object({
  operation: z.union([z.literal(t.Add), z.literal(t.Change), z.literal(t.Delete)]),
  id: z.string(),
  status: z.number(),
  created: z.uuid().optional(),
})
const cursor = z.object({
  binding: z.string().optional(),
  hierarchy: z.record(z.string(), z.object({ name: z.string(), type: z.number() })).optional(),
  key: z.string(),
  seen: versions,
  undo: versions,
  hash: z.string(),
  receipts: z.array(receipt),
})
type Cursor = z.infer<typeof cursor>
const empty = (): Cursor => ({ key: '0', seen: {}, undo: {}, hash: '', receipts: [] })
async function load(connection: string, folder: string) {
  const [row] = await db.execute(
    sql`select state from exchange_state where connection=${connection} and folder=${folder}`,
  )
  return row ? cursor.parse(row['state']) : empty()
}
async function store(connection: string, folder: string, state: Cursor) {
  await db.execute(sql`insert into exchange_state(connection,folder,state,synced_at)
    values(${connection},${folder},${JSON.stringify(state)}::jsonb,now())
    on conflict(connection,folder) do update set state=excluded.state,synced_at=excluded.synced_at`)
}
async function hierarchy(connection: string, folders: Collection[], request: Element, prefix: string) {
  const key = field(request, t.FolderKey)
  const state = await load(connection, prefix + 'folders')
  if (key !== '0' && key !== state.key) return n(t.FolderSync, [n(t.FolderStatus, 9)])
  // A pre-migration hierarchy key has no snapshot. Ask for a fresh folder
  // listing without discarding any per-folder item cursors.
  if (key !== '0' && !state.hierarchy) return n(t.FolderSync, [n(t.FolderStatus, 9)])
  const previous = key === '0' ? {} : (state.hierarchy ?? {})
  const next: NonNullable<Cursor['hierarchy']> = {}
  const list: Element[] = []
  for (const x of folders) {
    const id = folderId(x),
      name = x.projection?.mapping.name ?? x.d.label,
      type = x.folderType ?? defaultTypes[x.service]
    next[id] = { name, type }
    if (previous[id]?.name === name && previous[id]?.type === type) continue
    list.push(
      n(previous[id] ? t.FolderUpdate : t.FolderAdd, [
        n(t.FolderId, id),
        n(t.ParentId, 0),
        n(t.DisplayName, name),
        n(t.FolderType, type),
      ]),
    )
  }
  for (const id of Object.keys(previous)) {
    if (!next[id]) list.push(n(t.FolderDelete, [n(t.FolderId, id)]))
  }
  if (list.length || key === '0') {
    state.hierarchy = next
    state.key = newKey()
    await store(connection, prefix + 'folders', state)
  }
  return n(t.FolderSync, [
    n(t.FolderStatus, 1),
    n(t.FolderKey, state.key),
    n(t.Changes, [n(t.Count, list.length), ...list]),
  ])
}
function visible(x: Collection) {
  const date =
    x.service === 'Calendar' && !x.projection?.mapping.fields
      ? sql`and coalesce(value->'data'->>${syncKey(x.d, 'date')},'')<>''`
      : sql``
  return sql`kind=${x.kind} and value->>'trashed'='false' ${date}`
}
async function delta(x: Collection, state: Cursor) {
  const mapping = x.projection?.mapping
  const scan =
    x.projection &&
    (mapping?.filters.length || mapping?.fields?.title || mapping?.service === 'Calendar')
  const rows = scan
    ? []
    : await db.execute<{ id: string; version: number }>(
        sql`select id,(value->>'version')::int as version from records where ${visible(x)} order by id`,
      )
  const current =
    scan && x.projection
      ? (await members(x.projection)).versions
      : new Map(rows.map((r) => [r.id, r.version]))
  const ids = Object.keys(state.seen).filter((id) => !current.has(id))
  for (const [id, v] of current) if (state.seen[id] !== v) ids.push(id)
  return ids
}
async function read(x: Collection, id: string) {
  if (!z.uuid().safeParse(id).success) return
  const [row] = await db.execute<{ value: Entry }>(
    sql`select r.value || jsonb_build_object('favorite',${favorite}) as value from records r where ${visible(x)} and id=${id}`,
  )
  if (row && x.projection && !eligible(x.projection, row.value)) return
  return row?.value
}
async function apply(x: Collection, state: Cursor, command: Element, prefix: string) {
  const operation = command.id
  if (operation !== t.Add && operation !== t.Change && operation !== t.Delete) throw new InvalidMessage()
  const id = field(command, operation === t.Add ? t.ClientId : t.ServerId)
  if (!id || id.length > 128) throw new InvalidMessage()
  const result: z.infer<typeof receipt> = { operation, id, status: 1 }
  const capability =
    operation === t.Add
      ? 'records.create'
      : operation === t.Delete
        ? 'records.archive'
        : 'records.update'
  if (
    !x.write ||
    (x.projection && operation === t.Add && !x.projection.mapping.create) ||
    (x.projection && operation === t.Change && !x.projection.mapping.update) ||
    !permits(capability, x.kind) ||
    rule(x.kind)?.writeFields ||
    (operation === t.Delete && !x.trash)
  )
    return { ...result, status: 5 }
  const old = operation === t.Add ? undefined : await read(x, id)
  if (operation !== t.Add) {
    if (!old || !state.seen[id]) return { ...result, status: 8 }
    if (state.seen[id] !== old.version) return { ...result, status: 7 }
  }
  try {
    if (operation === t.Delete && old) {
      await save({ version: old.version, trashed: true }, 'Exchange', id)
      delete state.seen[id]
    } else {
      const app = child(command, t.ApplicationData)
      if (!app) throw new InvalidMessage()
      const input = changes(x, app, old)
      if (!old && x.projection) {
        const candidate = create.parse({ ...input, kind: x.kind })
        if (
          !eligible(x.projection, {
            ...candidate,
            id: crypto.randomUUID(),
            version: 1,
            updated: '',
            created: '',
          })
        )
          return { ...result, status: 6 }
      }
      const row = old
        ? await save(input, 'Exchange', old.id)
        : await createOnce(
            create.parse({ ...input, kind: x.kind }),
            'Exchange',
            `exchange:${prefix}${x.projection?.mapping.fields ? folderId(x) : x.service}:${id}`,
          )
      if (!old) result.created = row.id
      state.seen[row.id] = row.version
    }
  } catch (error) {
    if (error instanceof Problem && error.status < 500) result.status = error.status === 409 ? 7 : 5
    else if (
      error instanceof InvalidMessage ||
      error instanceof z.ZodError ||
      error instanceof RangeError
    )
      result.status = 6
    else throw error
  }
  return result
}
async function syncCollection(
  connection: string,
  client: string,
  folders: Collection[],
  request: Element,
  prefix: string,
  budget: { bytes: number },
) {
  const id = field(request, t.CollectionId) ?? ''
  const x = folders.find((c) => folderId(c) === id)
  const key = field(request, t.Key)
  const reply = (status: number, next = '0', content: Element[] = []) =>
    n(t.Collection, [n(t.Key, next), n(t.CollectionId, id), n(t.Status, status), ...content])
  if (!x) return reply(12)
  const commands = child(request, t.Commands)?.children ?? []
  const window = Number(field(request, t.WindowSize) ?? 100)
  if (!Number.isInteger(window) || window < 1 || commands.length > 100) return reply(4)
  if (key === '0') {
    if (commands.length) return reply(4)
    const state = { ...empty(), key: newKey(), binding: binding(x) }
    await store(connection, prefix + id, state)
    return reply(1, state.key)
  }
  const state = await load(connection, prefix + id)
  if ((state.binding ?? '') !== binding(x)) return reply(3)
  const hash = createHash('sha256').update(client).update(encode(request)).digest('hex')
  // A retry reuses write receipts, never a cached record. Rebuild the
  // outgoing page through RLS so a lost response cannot resurrect access.
  if (state.hash === hash) {
    events.add(1, { service: x.service, outcome: 'replay' })
    for (const [uuid, version] of Object.entries(state.undo)) {
      if (version) state.seen[uuid] = version
      else delete state.seen[uuid]
    }
  } else {
    if (key !== state.key) return reply(3)
    state.receipts = []
    for (const command of commands) {
      const receipt = await apply(x, state, command, prefix)
      events.add(1, {
        service: x.service,
        outcome: receipt.status === 1 ? 'applied' : receipt.status === 7 ? 'conflict' : 'rejected',
      })
      state.receipts.push(receipt)
    }
    state.key = newKey()
    state.hash = hash
  }
  const responses = state.receipts.flatMap(({ operation, id, status, created }) =>
    status === 1 && operation !== t.Add
      ? []
      : [
          n(operation, [
            n(operation === t.Add ? t.ClientId : t.ServerId, id),
            ...(created ? [n(t.ServerId, created)] : []),
            n(t.Status, status),
          ]),
        ],
  )
  const outgoing: Element[] = []
  const preferences = request.children
    .filter((el) => el.id === t.Options)
    .flatMap((el) => el.children)
    .filter((el) => el.id === t.BodyPreference)
    .map((el) => field(el, t.BodyType))
  const html = preferences.find((type) => type === '1' || type === '2') === '2'
  state.undo = {}
  const ids = field(request, t.GetChanges) === '0' ? [] : await delta(x, state)
  for (const uuid of ids.slice(0, Math.min(window, 100))) {
    if (budget.bytes >= 4_000_000) break
    const row = await read(x, uuid)
    const item = row ? render(x, row, html) : undefined
    const size = item ? encode(item).byteLength : 0
    // The page budget is shared across folders. Allow one individually
    // oversized item to make progress, but never one per folder.
    if (budget.bytes && budget.bytes + size > 4_000_000) break
    budget.bytes += size
    state.undo[uuid] = state.seen[uuid] ?? 0
    if (row && item) {
      outgoing.push(n(state.seen[uuid] ? t.Change : t.Add, [n(t.ServerId, uuid), item]))
      state.seen[uuid] = row.version
    } else {
      outgoing.push(n(t.Delete, [n(t.ServerId, uuid)]))
      delete state.seen[uuid]
    }
  }
  if (outgoing.length) events.add(outgoing.length, { service: x.service, outcome: 'sent' })
  await store(connection, prefix + id, state)
  return reply(1, state.key, [
    ...(responses.length ? [n(t.Responses, responses)] : []),
    ...(ids.length > outgoing.length ? [n(t.MoreAvailable)] : []),
    ...(outgoing.length ? [n(t.Commands, outgoing)] : []),
  ])
}
export async function synchronize(
  connection: string,
  client: string,
  folders: Collection[],
  request: Element,
) {
  await db.execute(sql`select pg_advisory_xact_lock(27414819,hashtext(${connection}))`)
  // Slot zero adopts the original unsuffixed cursor keys on upgrade.
  const clients = await db.execute<{ client: string; slot: number }>(
    sql`select client,slot from exchange_clients where connection=${connection}`,
  )
  const known = clients.find((c) => c.client === client)
  const slot = known?.slot ?? clients.length
  if (!known) {
    if (slot >= 16) throw new InvalidMessage()
    await db.execute(
      sql`insert into exchange_clients(connection,client,slot) values(${connection},${client},${slot})`,
    )
  }
  const prefix = slot ? `${slot}:` : ''
  if (request.id === t.FolderSync) return hierarchy(connection, folders, request, prefix)
  const estimate = request.id === t.GetItemEstimate
  const list = child(request, estimate ? t.EstimateCollections : t.Collections)?.children
  if (!list?.length || list.length > 32) throw new InvalidMessage()
  const ids = new Set<string>()
  const results: Element[] = []
  const budget = { bytes: 0 }
  for (const item of list) {
    if (item.id !== (estimate ? t.EstimateCollection : t.Collection)) throw new InvalidMessage()
    const id = field(item, estimate ? t.EstimateId : t.CollectionId) ?? ''
    if (ids.has(id)) throw new InvalidMessage()
    ids.add(id)
    if (estimate) {
      const x = folders.find((c) => folderId(c) === id)
      const state = await load(connection, prefix + id)
      const valid = x && (state.binding ?? '') === binding(x) && state.key === field(item, t.Key)
      results.push(
        n(t.EstimateResponse, [
          n(t.EstimateStatus, valid ? 1 : 4),
          ...(valid
            ? [
                n(t.EstimateCollection, [
                  n(t.EstimateId, id),
                  n(t.Estimate, (await delta(x, state)).length),
                ]),
              ]
            : []),
        ]),
      )
    } else results.push(await syncCollection(connection, client, folders, item, prefix, budget))
  }
  return estimate ? n(t.GetItemEstimate, results) : n(t.Sync, [n(t.Collections, results)])
}
