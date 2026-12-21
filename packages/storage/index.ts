import { createHash } from 'node:crypto'
import { observe } from '../observability'
import { createReadStream } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { eq, sql } from 'drizzle-orm'
import postgres from 'postgres'
import { connection, db, rootDB, files, type Tx } from '../db'
import { selection } from '../db/selection'
import { runtime } from '../db/runtime'
import { refreshSelection } from '../db/cluster'
import { Problem } from '../core/service'

type Stored = typeof files.$inferSelect
export type Attachment = { id: string; name: string; mime: string; bytes: Uint8Array }
const root = process.env['LIFEBASE_FILES_DIR'] || '.lifebase/files'
const mode = process.env['LIFEBASE_STORAGE'] || 'local'
const bucket = process.env['LIFEBASE_S3_BUCKET']
if (!['local', 'postgres', 's3'].includes(mode) || (mode === 's3' && !bucket))
  throw Error('Invalid attachment storage configuration')
async function s3() {
  if (!bucket) throw Error('Set LIFEBASE_S3_BUCKET')
  const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } =
    await import('@aws-sdk/client-s3')
  const endpoint = process.env['LIFEBASE_S3_ENDPOINT']
  const client = new S3Client({
    region: process.env['AWS_REGION'] || 'us-east-1',
    ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
  })
  return { client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand }
}
export const checksum = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
// Offline, resumable conversion. Only change references after checking both
// copies, and leave the source volume intact for a previous-image rollback.
export async function migrateAttachments() {
  const sql = rootDB.$client
  const hashes = await sql<
    { checksum: string }[]
  >`select distinct checksum from attachments where storage='local'`
  for (const { checksum: key } of hashes) {
    const bytes = await new Response(
      await streamFile({ storage: 'local', checksum: key, data: '' }),
    ).bytes()
    if (checksum(bytes) !== key) throw Error('Invalid local attachment')
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(27414817,hashtext(${key}))`
      await tx`insert into blob_registry(checksum,storage,data) values(${key},'postgres',${Buffer.from(bytes).toString('base64')}) on conflict do nothing`
      const valid =
        await tx`select 1 from blob_registry where checksum=${key} and storage='postgres' and checksum=encode(sha256(decode(data,'base64')),'hex')`
      if (!valid.length) throw Error('Invalid database attachment')
      await tx`update attachments set storage='postgres' where storage='local' and checksum=${key}`
      await tx`delete from blob_registry where storage='local' and checksum=${key}`
    })
  }
  return hashes.length
}
export async function store(tx: Tx, file: Attachment) {
  return observe('storage.write', () => persist(tx, file), { provider: mode })
}
async function persist(tx: Tx, file: Attachment) {
  const { id, name, mime, bytes } = file
  if (bytes.length > 20 * 1024 * 1024) throw new Problem('Choose a file under 20 MiB')
  const hash = checksum(bytes)
  await tx.execute(sql`select pg_advisory_xact_lock(27414816,hashtext(${id}))`)
  const [prior] = await tx.select().from(files).where(eq(files.id, id))
  if (prior) {
    if (prior.checksum !== hash || prior.mime !== mime || prior.name !== name)
      throw new Problem('Attachment ID already belongs to another file', 409)
    return
  }
  await tx.execute(sql`select pg_advisory_xact_lock(27414817,hashtext(${hash}))`)
  const [registered] = await tx.execute<{ fresh: boolean }>(
    sql`select lb_store_blob(${hash},${mode},${mode === 'postgres' ? Buffer.from(bytes).toString('base64') : ''}) fresh`,
  )
  if (registered?.fresh && mode === 'local') {
    await mkdir(root, { recursive: true })
    const temp = join(root, '.' + crypto.randomUUID())
    try {
      await writeFile(temp, bytes, { flag: 'wx', mode: 0o600 })
      await rename(temp, join(root, hash))
    } finally {
      await rm(temp, { force: true })
    }
  } else if (registered?.fresh && mode === 's3') {
    const { client, PutObjectCommand } = await s3()
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: `lifebase/${hash}`, Body: bytes }))
  }
  await tx.insert(files).values({
    id,
    name,
    mime,
    storage: mode,
    checksum: hash,
    bytes: bytes.length,
    data: '',
  })
}
export async function streamFile(
  file: Pick<Stored, 'storage' | 'checksum' | 'data'> & { id?: string },
): Promise<ReadableStream<Uint8Array>> {
  return observe('storage.read', () => openFile(file))
}
async function openFile(
  file: Pick<Stored, 'storage' | 'checksum' | 'data'> & { id?: string },
): Promise<ReadableStream<Uint8Array>> {
  if (file.storage === 'postgres') {
    const [row] = await db.execute<{ data: string | null }>(
      sql`select lb_read_blob(${file.id ?? null}) data`,
    )
    if (row?.data == null) throw new Problem('Missing attachment', 404)
    return new Blob([Buffer.from(row.data, 'base64')]).stream()
  }
  if (!file.checksum || !/^[a-f0-9]{64}$/.test(file.checksum)) throw Error('Invalid object reference')
  if (file.storage === 'local')
    return Readable.toWeb(createReadStream(join(root, file.checksum))) as ReadableStream<Uint8Array>
  if (file.storage !== 's3') throw Error('Unknown attachment storage')
  const { client, GetObjectCommand } = await s3()
  const { Body } = await client.send(
    new GetObjectCommand({ Bucket: bucket, Key: `lifebase/${file.checksum}` }),
  )
  if (!Body) throw Error('Missing attachment body')
  return Body.transformToWebStream()
}
// A recovery copy shares the local directory and S3 prefix. Its registry can
// reuse existing bytes even when its last attachment has just been removed.
// Check the entire batch before deleting anything; fail closed on connection errors.
async function sharedBlobs(batch: { checksum: string; storage: string }[]) {
  const shared = new Set<string>()
  const hashes = batch.filter((b) => b.storage !== 'postgres').map((b) => b.checksum)
  if (!hashes.length) return shared
  const url = new URL(connection)
  const current = decodeURIComponent(url.pathname.slice(1))
  const { active, previous, candidate } = runtime.cluster ? await refreshSelection() : selection()
  for (const name of new Set([active, previous, candidate])) {
    if (!name || name === current) continue
    url.pathname = '/' + name
    const other = postgres(url.href, { max: 1, connect_timeout: 5 })
    try {
      const rows = await other<{ checksum: string; storage: string }[]>`
        select checksum,storage from blob_registry where checksum in ${other(hashes)}`
      for (const row of rows) shared.add(`${row.storage}:${row.checksum}`)
    } finally {
      await other.end()
    }
  }
  return shared
}
// Serialize with backup and recheck all tenants after obtaining the upload lock.
export async function collectBlobs() {
  return rootDB.transaction(async (tx) => {
    const [lock] = await tx.execute(sql`select pg_try_advisory_xact_lock(27414819) acquired`)
    if (!lock?.['acquired']) return 0
    const stale = await tx.execute<{
      checksum: string
      storage: string
    }>(sql`select checksum,storage from blob_registry b where created<now()-interval '7 days'
      and not exists(select from attachments a where a.checksum=b.checksum and a.storage=b.storage) order by checksum limit 100`)
    const shared = await sharedBlobs(stale)
    let count = 0
    for (const { checksum: hash, storage } of stale) {
      if (!/^[0-9a-f]{64}$/.test(hash)) continue
      await tx.execute(sql`select pg_advisory_xact_lock(27414817,hashtext(${hash}))`)
      const removed =
        await tx.execute(sql`delete from blob_registry where checksum=${hash} and storage=${storage}
        and not exists(select from attachments where checksum=${hash} and storage=${storage}) returning checksum`)
      // Retire this database's orphan registration, leaving the shared
      // physical object under the other database's lifecycle.
      if (!removed.length || shared.has(`${storage}:${hash}`)) continue
      if (storage === 'local' && !runtime.cluster) await rm(join(root, hash), { force: true })
      if (storage === 's3') {
        const { client, DeleteObjectCommand } = await s3()
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: 'lifebase/' + hash }))
      }
      count++
    }
    return count
  })
}
export function metadataFiles() {
  return db
    .select({
      id: files.id,
      mime: files.mime,
      name: files.name,
      checksum: files.checksum,
      bytes: files.bytes,
    })
    .from(files)
}
export async function attachmentBytes(id: string) {
  const [row] = await db.select().from(files).where(eq(files.id, id))
  if (!row) throw new Problem('Missing attachment', 404)
  const bytes = new Uint8Array(await new Response(await streamFile(row)).arrayBuffer())
  if (checksum(bytes) !== row.checksum) throw new Problem('Checksum mismatch: ' + row.name)
  return bytes
}
