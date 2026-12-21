import { createHash, randomBytes } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../../db'
import { create, type Entry } from '../../contracts'
import { permits, rule } from '../../permissions/policy'
import { createOnce, Problem, save } from '../service'
import { changes, render, type Collection } from './records'
import { child, encode, field, InvalidMessage, node as n, tag as t, type Element } from './wbxml'

const folderTypes = { Calendar: 8, Tasks: 7, Contacts: 9, Notes: 10 }
const folderId = (x: Collection) => String(folderTypes[x.service])
const newKey = () => randomBytes(16).toString('hex')
const versions = z.record(z.uuid(), z.int().nonnegative())
const receipt = z.object({
  operation: z.union([z.literal(t.Add), z.literal(t.Change), z.literal(t.Delete)]),
  id: z.string(),
  status: z.number(),
  created: z.uuid().optional(),
})
const cursor = z.object({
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
  await db.execute(sql`insert into exchange_state(connection,folder,state)
    values(${connection},${folder},${JSON.stringify(state)}::jsonb)
    on conflict(connection,folder) do update set state=excluded.state`)
}
async function hierarchy(connection: string, folders: Collection[], request: Element) {
  const key = field(request, t.FolderKey)
  const state = await load(connection, 'folders')
  if (key !== '0' && key !== state.key) return n(t.FolderSync, [n(t.FolderStatus, 9)])
  const list =
    key === '0'
      ? folders.map((x) =>
          n(t.FolderAdd, [
            n(t.FolderId, folderId(x)),
            n(t.ParentId, 0),
            n(t.DisplayName, x.d.label),
            n(t.FolderType, folderId(x)),
          ]),
        )
      : []
  if (list.length) {
    state.key = newKey()
    await store(connection, 'folders', state)
  }
  return n(t.FolderSync, [
    n(t.FolderStatus, 1),
    n(t.FolderKey, state.key),
    n(t.Changes, [n(t.Count, list.length), ...list]),
  ])
}
function visible(x: Collection) {
  const date =
    x.service === 'Calendar'
      ? sql`and coalesce(value->'data'->>${x.d.module?.fields['date'] ?? 'date'},'')<>''`
      : sql``
  return sql`kind=${x.kind} and value->>'trashed'='false' ${date}`
}
async function delta(x: Collection, state: Cursor) {
  const rows = await db.execute<{ id: string; version: number }>(
    sql`select id,(value->>'version')::int as version from records where ${visible(x)} order by id`,
  )
  const current = new Map(rows.map((r) => [r.id, r.version]))
  const ids = Object.keys(state.seen).filter((id) => !current.has(id))
  for (const [id, v] of current) if (state.seen[id] !== v) ids.push(id)
  return ids
}
async function read(x: Collection, id: string) {
  if (!z.uuid().safeParse(id).success) return
  const [row] = await db.execute<{ value: Entry }>(
    sql`select value from records where ${visible(x)} and id=${id}`,
  )
  return row?.value
}
async function apply(x: Collection, state: Cursor, command: Element) {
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
      const row = old
        ? await save(input, 'Exchange', old.id)
        : await createOnce(
            create.parse({ ...input, kind: x.kind }),
            'Exchange',
            `exchange:${x.service}:${id}`,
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
    const state = { ...empty(), key: newKey() }
    await store(connection, id, state)
    return reply(1, state.key)
  }
  const state = await load(connection, id)
  const hash = createHash('sha256').update(client).update(encode(request)).digest('hex')
  // A retry reuses write receipts, never a cached record. Rebuild the
  // outgoing page through RLS so a lost response cannot resurrect access.
  if (state.hash === hash) {
    for (const [uuid, version] of Object.entries(state.undo)) {
      if (version) state.seen[uuid] = version
      else delete state.seen[uuid]
    }
  } else {
    if (key !== state.key) return reply(3)
    state.receipts = []
    for (const command of commands) state.receipts.push(await apply(x, state, command))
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
  let bytes = 0
  for (const uuid of ids.slice(0, Math.min(window, 100))) {
    const row = await read(x, uuid)
    const size = row ? Buffer.byteLength(row.body) : 0
    if (outgoing.length && bytes + size > 4_000_000) break
    bytes += size
    state.undo[uuid] = state.seen[uuid] ?? 0
    if (row) {
      outgoing.push(n(state.seen[uuid] ? t.Change : t.Add, [n(t.ServerId, uuid), render(x, row, html)]))
      state.seen[uuid] = row.version
    } else {
      outgoing.push(n(t.Delete, [n(t.ServerId, uuid)]))
      delete state.seen[uuid]
    }
  }
  await store(connection, id, state)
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
  if (request.id === t.FolderSync) return hierarchy(connection, folders, request)
  const estimate = request.id === t.GetItemEstimate
  const list = child(request, estimate ? t.EstimateCollections : t.Collections)?.children
  if (!list?.length || list.length > 4) throw new InvalidMessage()
  const ids = new Set<string>()
  const results: Element[] = []
  for (const item of list) {
    if (item.id !== (estimate ? t.EstimateCollection : t.Collection)) throw new InvalidMessage()
    const id = field(item, estimate ? t.EstimateId : t.CollectionId) ?? ''
    if (ids.has(id)) throw new InvalidMessage()
    ids.add(id)
    if (estimate) {
      const x = folders.find((c) => folderId(c) === id)
      const state = await load(connection, id)
      const valid = x && state.key === field(item, t.Key)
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
    } else results.push(await syncCollection(connection, client, folders, item))
  }
  return estimate ? n(t.GetItemEstimate, results) : n(t.Sync, [n(t.Collections, results)])
}
