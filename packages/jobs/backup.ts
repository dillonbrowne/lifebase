import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
  stat,
  mkdtemp,
} from 'node:fs/promises'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import postgres from 'postgres'
import { z } from 'zod'
import { connection, db } from '../db'
import { selection, stageDatabase } from '../db/selection'
import { runtime } from '../db/runtime'
import { refreshSelection } from '../db/cluster'
import { tmpdir } from 'node:os'
import { streamFile } from '../storage'
import { configuration, managed, persistSettings, resolveSettings } from './backup-settings'
import { RemoteSnapshots } from './remote-backup'
import {
  backupStatus,
  retention,
  snapshotName,
  type backupAction,
  type backupResult,
} from '../contracts/backups'
import { Problem } from '../core/service'
import { observe, meter } from '../observability'
import { mark } from './backup-health'

const root = runtime.cluster
  ? join(tmpdir(), 'lifebase-backups')
  : process.env['LIFEBASE_BACKUPS_DIR'] || '.lifebase/backups'
const files = process.env['LIFEBASE_FILES_DIR'] || '.lifebase/files'
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const manifest = z.object({
  format: z.literal(1),
  dump: hash,
  blobs: z.array(hash),
  records: z.number(),
  revisions: z.number(),
  attachments: z.number(),
  schema: z.int().optional(),
  bytes: z.int().optional(),
})
const source = new URL(connection)
const run = promisify(execFile)
async function pg(tool: 'pg_dump' | 'pg_restore', url: URL, args: string[]) {
  const target = new URL(url)
  const password = decodeURIComponent(target.password)
  target.password = ''
  await run(tool, ['--no-password', '--dbname', target.href, ...args], {
    env: { ...process.env, PGPASSWORD: password },
  })
}
async function digest(path: string) {
  const sum = createHash('sha256')
  for await (const bytes of createReadStream(path)) sum.update(bytes)
  return sum.digest('hex')
}
async function verify(path: string) {
  const info = manifest.parse(JSON.parse(await readFile(join(path, 'manifest.json'), 'utf8')))
  if ((await digest(join(path, 'workspace.dump'))) !== info.dump)
    throw Error('Database checksum mismatch')
  for (const key of info.blobs) {
    if ((await digest(join(path, key))) !== key) throw Error('Attachment checksum mismatch: ' + key)
  }
  return info
}
const counts = `select (select count(*)::int from records) as records,
  (select count(*)::int from revisions) as revisions,(select count(*)::int from attachments) as attachments`

// Keep retention from deleting a folder during a restore. The lock spans the file work
// without extending the repeatable-read snapshot beyond the database dump.
async function exclusive<T>(work: () => Promise<T>) {
  return db.$client.begin(async (sql) => {
    const [lock] = await sql`select pg_try_advisory_xact_lock(27414819) as acquired`
    if (!lock?.['acquired']) throw Error('A backup or restore is already running')
    return work()
  })
}
export function backup(trigger: 'cli' | 'scheduled' = 'scheduled') {
  return exclusive(() => createBackup(trigger))
}
async function localNames() {
  if (runtime.cluster) return []
  await mkdir(root, { recursive: true, mode: 0o700 })
  return (await readdir(root, { withFileTypes: true }))
    .filter((x) => x.isDirectory() && snapshotName.safeParse(x.name).success)
    .map((x) => x.name)
    .sort((a, b) => b.localeCompare(a))
}
const pruned = meter.createCounter('lifebase.backup.pruned')
function createBackup(trigger: 'scheduled' | 'manual' | 'safety' | 'cli') {
  return observe(
    'backup',
    async () => {
      try {
        const result = await snapshot(trigger !== 'safety')
        await mark('lastSuccess')
        return result
      } catch (error) {
        await mark('lastFailure')
        throw error
      }
    },
    { trigger },
  )
}
async function snapshot(prune: boolean) {
  const options = await configuration()
  if (runtime.cluster && options.destination !== 's3')
    throw new Problem('Configure an encrypted external backup destination first.', 409)
  await mkdir(root, { recursive: true, mode: 0o700 })
  const name = 'lifebase-' + new Date().toISOString().replace(/[:.]/g, '-')
  const staging = join(root, '.pending-' + crypto.randomUUID())
  await mkdir(staging, { mode: 0o700 })
  try {
    const dump = join(staging, 'workspace.dump')
    const data = await db.$client.begin('isolation level repeatable read read only', async (sql) => {
      const [snapshot] = await sql`select pg_export_snapshot() as id`
      const [totals] = await sql.unsafe(counts)
      const [schema] = await sql`select max(version) as version from schema_migrations`
      const objects =
        await sql`select distinct on (checksum) storage,checksum from attachments where storage<>'postgres' order by checksum,storage`
      await observe('backup.dump', () =>
        pg('pg_dump', source, [
          '--snapshot',
          z.string().parse(snapshot?.['id']),
          '-Fc',
          '--file',
          dump,
          ...(runtime.cluster ? ['--exclude-schema=lb_control'] : []),
        ]),
      )
      return { totals, objects, schema: schema?.['version'] }
    })
    const blobs: string[] = []
    for (const row of data.objects) {
      const key = hash.parse(row['checksum'])
      const storage = z.enum(['local', 's3']).parse(row['storage'])
      const stream = await streamFile({ storage, checksum: key, data: '' })
      await pipeline(stream, createWriteStream(join(staging, key), { mode: 0o600, flags: 'wx' }))
      blobs.push(key)
    }
    let bytes = (await stat(dump)).size
    for (const file of blobs) bytes += (await stat(join(staging, file))).size
    const info = manifest.parse({
      schema: data.schema,
      bytes,
      records: data.totals?.['records'],
      revisions: data.totals?.['revisions'],
      attachments: data.totals?.['attachments'],
      format: 1,
      dump: await digest(dump),
      blobs,
    })
    await writeFile(join(staging, 'manifest.json'), JSON.stringify(info), { mode: 0o600 })
    await observe('backup.integrity', async () => {
      await verify(staging)
      await run('pg_restore', ['--file', '/dev/null', dump])
    })
    if (!runtime.cluster) {
      await observe('backup.publish', () => rename(staging, join(root, name)), { destination: 'local' })
      await mark('local', bytes)
    }
    if (options.destination === 's3') {
      const remote = new RemoteSnapshots(options)
      try {
        await observe(
          'backup.publish',
          () => remote.publish(name, runtime.cluster ? staging : join(root, name), blobs),
          {
            destination: 's3',
          },
        )
        await mark('s3', bytes)
        if (prune)
          await observe(
            'backup.retention',
            async () => {
              for (const old of retention(await remote.names(), options)) {
                await remote.remove(old)
                pruned.add(1, { destination: 's3' })
              }
            },
            { destination: 's3' },
          )
      } finally {
        remote.close()
      }
    }
    if (prune)
      await observe(
        'backup.retention',
        async () => {
          for (const old of retention(await localNames(), options)) {
            await rm(join(root, old), { recursive: true, force: true })
            pruned.add(1, { destination: 'local' })
          }
        },
        { destination: 'local' },
      )
    return name
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

// Always create a new database. A verification drill never opens a restored job queue.
export function restoreBackup(name: string, destination?: string, remote = false) {
  return exclusive(() => recover(name, remote, destination))
}
async function recover(name: string, remote: boolean, destination?: string) {
  return observe(
    destination ? 'backup.restore' : 'backup.verify',
    async () => {
      try {
        await recoverSnapshot(name, remote, destination)
      } catch (error) {
        if (!destination) await mark(remote ? 's3DrillFailure' : 'localDrillFailure')
        throw error
      }
      if (!destination) await mark(remote ? 's3Drill' : 'localDrill')
    },
    { destination: remote ? 's3' : 'local' },
  )
}
async function recoverSnapshot(name: string, remote: boolean, destination?: string) {
  snapshotName.parse(name)
  if (!remote) {
    if (!(await localNames()).includes(name)) throw new Problem('Snapshot unavailable', 404)
    await restore(join(root, name), destination)
    if (!destination)
      await writeFile(join(root, name, 'verified'), new Date().toISOString(), { mode: 0o600 })
    return
  }
  const settings = await configuration()
  if (settings.destination !== 's3') throw new Problem('Remote backups are disabled')
  await mkdir(root, { recursive: true, mode: 0o700 })
  const client = new RemoteSnapshots(settings)
  const path = await mkdtemp(join(root, '.recover-'))
  try {
    await observe('backup.download', () => client.hydrate(name, path))
    await restore(path, destination)
  } finally {
    client.close()
    await rm(path, { force: true, recursive: true })
  }
}
async function restore(path: string, destination?: string) {
  const info = await observe('backup.integrity', () => verify(path))
  const [version] = await db.$client`select max(version) as version from schema_migrations`
  if (info.schema && info.schema > Number(version?.['version']))
    throw new Problem('Upgrade Lifebase before restoring this snapshot')
  const database = destination ?? 'lifebase_verify_' + crypto.randomUUID().replaceAll('-', '')
  if (!/^[a-z][a-z0-9_]{0,61}$/.test(database)) throw Error('Invalid database name')
  const url = new URL(source)
  url.pathname = '/' + database
  const admin = db.$client
  await admin`create database ${admin(database)} template template0`
  const restored = postgres(url.href, { max: 1 })
  let success = false
  try {
    await observe('backup.pg_restore', () =>
      pg('pg_restore', url, [
        '--exit-on-error',
        '--no-owner',
        '--no-privileges',
        join(path, 'workspace.dump'),
      ]),
    )
    const [row] = await restored.unsafe(counts)
    const [restoredSchema] = await restored`select max(version) as version from schema_migrations`
    if (Number(restoredSchema?.['version']) > Number(version?.['version']))
      throw new Problem('Newer database schema', 409)
    for (const key of ['records', 'revisions', 'attachments'] as const) {
      if (row?.[key] !== info[key]) throw Error('Restored count mismatch: ' + key)
    }
    const [schema] =
      await restored`select to_regclass('blob_registry') is not null as registry, to_regclass('session') is not null as accounts`
    const invalid = schema?.['registry']
      ? await restored`select a.id from attachments a left join blob_registry b using(storage,checksum)
      where a.storage='postgres' and a.checksum is distinct from encode(sha256(decode(b.data,'base64')),'hex') limit 1`
      : await restored`select id from attachments where storage='postgres' and checksum is distinct from encode(sha256(decode(data,'base64')),'hex') limit 1`
    if (invalid.length) throw Error('Invalid database attachment')
    const keys = new Set(info.blobs)
    const external = await restored`select distinct checksum from attachments where storage<>'postgres'`
    for (const item of external)
      if (!keys.has(hash.parse(item['checksum']))) throw Error('Incomplete backup')
    if (destination) {
      if (!runtime.cluster) await mkdir(files, { recursive: true })
      for (const key of keys) {
        if (runtime.cluster) {
          if (!schema?.['registry']) throw Error('Upgrade the legacy snapshot before cluster import')
          const content = await readFile(join(path, key))
          if (createHash('sha256').update(content).digest('hex') !== key)
            throw Error('Attachment mismatch')
          await restored`insert into blob_registry(checksum,storage,data) values(${key},'postgres',${content.toString('base64')}) on conflict(checksum,storage) do update set data=excluded.data`
          await restored`update attachments set storage='postgres' where checksum=${key}`
          continue
        }
        const temp = join(files, '.' + crypto.randomUUID())
        try {
          await copyFile(join(path, key), temp)
          if ((await digest(temp)) !== key) throw Error('Copy failed: ' + key)
          await rename(temp, join(files, key))
        } finally {
          await rm(temp, { force: true })
        }
      }
      if (!runtime.cluster) await restored`update attachments set storage='local' where storage='s3'`
      if (schema?.['registry']) {
        if (runtime.cluster) await restored`delete from blob_registry where storage<>'postgres'`
        else await restored`delete from blob_registry where storage='s3'`
        await restored`insert into blob_registry(checksum,storage,data) select distinct checksum,'local','' from attachments where storage='local' on conflict do nothing`
        await restored`delete from app_access`
        await restored`delete from invitations`
        await restored`delete from share_links`
      }
      if (schema?.['accounts']) {
        await restored`delete from "oauthAccessToken"`
        await restored`delete from "oauthRefreshToken"`
        await restored`delete from "oauthConsent"`
        await restored`delete from "session"`
        await restored`delete from verification`
      }
      await restored`delete from sessions`
      if ((await restored`select to_regclass('sync_connections') as devices`)[0]?.['devices'])
        await restored`delete from sync_connections`
      if ((await restored`select to_regclass('sync_devices') as devices`)[0]?.['devices'])
        await restored`delete from sync_devices`
      if ((await restored`select to_regclass('push_targets') as targets`)[0]?.['targets'])
        await restored`delete from push_targets`
      if ((await restored`select to_regclass('account_recovery') as codes`)[0]?.['codes'])
        await restored`delete from account_recovery`
      await restored`delete from outbox`
      if (
        (
          await restored`select 1 from information_schema.columns where table_name='api_keys' and column_name='suspended'`
        ).length
      )
        await restored`update api_keys set suspended=true`
      else await restored`delete from api_keys`
      if ((await restored`select to_regclass('agents') as agents`)[0]?.['agents'])
        await restored`update agents set config=jsonb_set(config,'{enabled}','false'),due=null`
      if ((await restored`select to_regclass('pgboss.job') as jobs`)[0]?.['jobs'])
        await restored`delete from pgboss.job where state in ('created','retry','active')`
    }
    success = true
  } finally {
    await restored.end()
    if (!success || !destination) await admin`drop database ${admin(database)}`
  }
}

export async function snapshots() {
  const options = await configuration()
  const { encryptionKey, secret, ...settings } = options
  const local = []
  for (const name of await localNames()) {
    const path = join(root, name)
    const data = manifest.safeParse(
      await readFile(join(path, 'manifest.json'), 'utf8')
        .then((s) => JSON.parse(s) as unknown)
        .catch(() => null),
    )
    if (!data.success) continue
    const verified = await readFile(join(path, 'verified'), 'utf8').catch(() => undefined)
    local.push({ ...data.data, name, verified, bytes: data.data.bytes ?? 0 })
  }
  let remote: string[] = [],
    remoteError = false
  if (options.destination === 's3') {
    try {
      const client = new RemoteSnapshots(options)
      try {
        remote = await client.names(AbortSignal.timeout(15000))
      } finally {
        client.close()
      }
    } catch {
      remoteError = true
    }
  }
  return backupStatus.parse({
    cluster: runtime.cluster,
    settings,
    managed,
    local,
    remote,
    remoteError,
    configured: !!secret,
    encrypted: !!encryptionKey,
    prunable: retention(
      local.map((x) => x.name),
      options,
    ),
    selection: runtime.cluster
      ? await refreshSelection().then(() => selection())
      : process.send
        ? selection()
        : undefined,
  })
}
let switching = false
export async function operate(
  input: z.infer<typeof backupAction>,
): Promise<z.infer<typeof backupResult>> {
  return exclusive(async () => {
    if (switching) throw new Problem('Database switch in progress', 409)
    if ('database' in input) {
      const current = selection()
      if (
        runtime.cluster ||
        !process.send ||
        !process.connected ||
        input.database !== (input.action === 'activate' ? current.candidate : current.previous)
      )
        throw new Problem('Recovery target unavailable. Reload and retry.', 409)
      const url = new URL(source)
      url.pathname = '/' + input.database
      const check = postgres(url.href, { max: 1, connect_timeout: 5 })
      try {
        const [row] =
          await check`select current_database() as name,vector_dims('[1]'::vector),generation from workspace where id=1`
        if (row?.['name'] !== input.database) throw new Problem('Invalid recovery database', 409)
      } finally {
        await check.end()
      }
      switching = true
      process.send(input.database)
      return { message: 'Switching databases. Sign in again after Lifebase restarts.' }
    }
    if (input.action === 'save' || input.action === 'test') {
      const next = await resolveSettings(input.settings)
      if (runtime.cluster && next.destination !== 's3')
        throw new Problem('Cluster backups require an encrypted external destination.', 409)
      if (next.destination === 's3') {
        const client = new RemoteSnapshots(next)
        try {
          await client.test()
        } finally {
          client.close()
        }
      } else await localNames()
      if (input.action === 'save') await persistSettings(next)
      return {
        message: input.action === 'save' ? 'Backup settings saved' : 'Storage connection verified',
      }
    }
    if (input.action === 'create') return { message: `Created ${await createBackup('manual')}` }
    if (input.action === 'verify') {
      await recover(input.name, input.source === 's3')
      return { message: 'Restore drill passed. Database and attachment checksums verified.' }
    }
    const recoveryPoint = await createBackup('safety')
    const database = 'lifebase_recovery_' + crypto.randomUUID().replaceAll('-', '')
    await recover(input.name, input.source === 's3', database)
    await stageDatabase(database)
    return {
      message: 'Restored into an isolated database. The current workspace is still active.',
      database,
      recoveryPoint,
    }
  })
}
