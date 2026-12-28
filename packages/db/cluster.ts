import { writeSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { deploymentKeys } from './secrets'
import { setTimeout as delay } from 'node:timers/promises'
import { deploymentBinding } from './bindings'
import postgres from 'postgres'
import { z } from 'zod'
import { runtime } from './runtime'

// The original database is the stable control plane, even after a restore.
// Hold the deployment fence on one direct session, never a transaction pooler.
let fence = false
let client: ReturnType<typeof postgres> | undefined
export function control() {
  if (!client || !fence) throw Error('Deployment bootstrap required')
  return client
}
export async function closeControl() {
  fence = false
  await client?.end({ timeout: 3 })
  client = undefined
  current = undefined
}
type Key = 'config' | 'health' | 'switch' | 'selection'
export async function readControl(key: Key) {
  const [row] = await control()<
    { value: string }[]
  >`select value from lb_control.settings where key=${key}`
  return row?.value
}
export async function writeControl(key: Key, value: string) {
  await control()`insert into lb_control.settings(key,value) values(${key},${value})
    on conflict(key) do update set value=excluded.value`
}
export const target = z.string().regex(/^lifebase_recovery_[0-9a-f]{32}$/)
const original = () => decodeURIComponent(new URL(runtime.url).pathname.slice(1))
const pointer = () =>
  z.strictObject({
    active: z.union([z.literal(original()), target]),
    previous: z.union([z.literal(original()), target]).optional(),
    candidate: target.optional(),
    epoch: z.uuid(),
  })
export let current: z.infer<ReturnType<typeof pointer>> | undefined
export async function refreshSelection() {
  const raw = await readControl('selection')
  current = pointer().parse(JSON.parse(z.string().parse(raw)))
  return current
}
const unreachable = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ETIMEDOUT',
  'EPIPE',
  'EAI_AGAIN',
  'CONNECT_TIMEOUT',
  'CONNECTION_CLOSED',
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
])
// A database failover ends every replica at once, usually before the new
// primary accepts connections. Wait for it here: exiting again would add the
// orchestrator's restart backoff to the outage. Other errors still fail at once.
// Nothing serves /health yet, so stop before a liveness probe would.
async function connect(url: string) {
  const deadline = performance.now() + 35000
  // Node ignores these by default when it is a container's first process.
  const quit = () => process.exit(0)
  process.once('SIGTERM', quit).once('SIGINT', quit)
  let waiting = false
  try {
    for (;;) {
      const sql = postgres(url, {
        max: 1,
        connect_timeout: 5,
        idle_timeout: 0,
        max_lifetime: null,
        onnotice: () => {},
        // Losing the lease must stop execution against the old database.
        onclose: () => {
          if (fence) process.exit(1)
        },
      })
      try {
        // The address can still lead to a standby until promotion finishes.
        const [server] = await sql`select pg_is_in_recovery() as standby`
        if (!server?.['standby']) return sql
        if (performance.now() > deadline) throw Error('The database is a read-only standby')
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? ''
        if (!unreachable.has(code) || performance.now() > deadline) throw error
      }
      await sql.end({ timeout: 0 })
      // Telemetry starts later. Loading it here would register metrics too early.
      if (!waiting) writeSync(1, '{"severity":"WARN","event":"database.waiting"}\n')
      waiting = true
      await delay(500)
    }
  } finally {
    process.off('SIGTERM', quit).off('SIGINT', quit)
  }
}
async function legacyFile(directory: string, name: string) {
  try {
    return await readFile(join(directory, name), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return undefined
  }
}
// Only consult the previous installation's files when creating its first
// control row. A stale volume must never rewind an existing deployment.
async function initializeSelection(tx: postgres.TransactionSql) {
  if ((await tx`select 1 from lb_control.settings where key='selection'`).length) return
  const dir = process.env['LIFEBASE_BACKUP_CONFIG_DIR'] || '.lifebase/secrets'
  const backups = process.env['LIFEBASE_BACKUPS_DIR'] || '.lifebase/backups'
  const instance = createHash('sha256')
    .update(`${new URL(runtime.url).host}/${original()}`)
    .digest('hex')
    .slice(0, 24)
  const existing = (await tx`select to_regclass('workspace') as name`)[0]?.['name']
  const raw = existing ? await legacyFile(dir, `database-${instance}.json`) : undefined
  const prior =
    raw === undefined ? { active: original() } : pointer().omit({ epoch: true }).parse(JSON.parse(raw))
  if (existing) {
    for (const [key, folder, name] of [
      ['config', dir, 'backup.config'],
      ['health', backups, '.health.json'],
      ['switch', backups, '.recovery.json'],
    ] as const) {
      const value = await legacyFile(folder, name)
      if (value !== undefined)
        await tx`insert into lb_control.settings values(${key},${value}) on conflict do nothing`
    }
  }
  await tx`insert into lb_control.settings values ('selection',${JSON.stringify({ ...prior, epoch: crypto.randomUUID() })})`
}

// Before the deployment fence, Compose defaulted existing workspaces to
// 127.0.0.1. Migration 37 records that distinction even if bootstrap fails
// after schema migration and the first binding has to be retried.
async function legacyWorkspace(sql: postgres.Sql) {
  const [tables] = await sql`select to_regclass('workspace') as workspace,
    to_regclass('authentication_settings') as settings`
  if (!tables?.['workspace']) return false
  if (tables['settings'])
    return (await sql`select legacy from authentication_settings`)[0]?.['legacy'] === true
  return (await sql`select 1 from workspace limit 1`).length > 0
}

export async function openControl(migrate = runtime.migrate) {
  const env = process.env
  if (
    !env['LIFEBASE_PASSWORD'] &&
    !['localhost', '127.0.0.1'].includes(new URL(runtime.origin).hostname)
  )
    throw Error('Configure a bootstrap password before exposing Lifebase')
  const sql = (client = await connect(runtime.url))
  const [lock] =
    runtime.role === 'maintenance'
      ? await sql`select pg_try_advisory_lock(27414851) as ok`
      : await sql`select pg_try_advisory_lock_shared(27414851) as ok`
  if (!lock?.['ok']) throw Error('Drain all replicas before maintenance')
  fence = true
  if (migrate) {
    // Serialize the entire bootstrap, including key creation and validation,
    // so a competing process cannot initialize a different identity.
    await sql`select pg_advisory_lock(27414852)`
    await sql.begin(async (tx) => {
      await tx`create schema if not exists lb_control`
      await tx`create table if not exists lb_control.settings(key text primary key,value text not null)`
      await tx`create table if not exists lb_control.nodes(id uuid primary key, role text not null, seen timestamptz not null)`
      await tx`create table if not exists lb_control.failures(peer text primary key, started timestamptz not null, attempts int not null)`
      await initializeSelection(tx)
    })
  }
  const [row] = await sql<
    { value: string }[]
  >`select value from lb_control.settings where key='signature'`
  const keys = await deploymentKeys(migrate && !row)
  const binding = (origin: string) =>
    deploymentBinding(keys.wrapping, [keys.account, env['LIFEBASE_PASSWORD'] ?? '', origin], row?.value)
  const historical = !row && migrate && runtime.implicitOrigin && (await legacyWorkspace(sql))
  let signature = historical ? undefined : await binding(runtime.origin)
  // An existing binding always takes precedence over schema history.
  if (historical || (!signature && row && runtime.implicitOrigin)) {
    const prior = new URL(runtime.origin)
    prior.hostname = '127.0.0.1'
    signature = await binding(prior.origin)
    if (signature) runtime.origin = prior.origin
  }
  if (!signature || (!row && !migrate))
    throw Object.assign(Error('Inconsistent deployment secrets or public origin'), {
      code: 'DEPLOYMENT_SETTINGS_CHANGED',
    })
  await refreshSelection()
  // Bind only after verifying an existing installation's encrypted settings.
  // A failed first migration must be retryable with the correct key.
  if (migrate)
    return async () => {
      await sql`insert into lb_control.settings values('signature',${signature}) on conflict do nothing`
      const [saved] = await sql`select value from lb_control.settings where key='signature'`
      if (saved?.['value'] !== signature) throw Error('Concurrent migration used different secrets')
      await sql`select pg_advisory_unlock(27414852)`
    }
  return undefined
}

export async function heartbeat() {
  const id = crypto.randomUUID()
  const sql = control()
  async function beat() {
    await sql`insert into lb_control.nodes values (${id},${runtime.role},now()) on conflict(id) do update set seen=now()`
    await sql`delete from lb_control.nodes where seen<now()-interval '2 minutes'`
    await sql`delete from lb_control.failures where started<now()-interval '1 minute'`
  }
  await beat()
  const timer = setInterval(() => void beat().catch(() => process.exit(1)), 15000)
  return async () => {
    clearInterval(timer)
    await sql`delete from lb_control.nodes where id=${id}`
  }
}
export async function replicas() {
  const [row] = await control()<{ apis: number; workers: number }[]>`
    select count(*) filter(where role in ('api','all'))::int as apis,
      count(*) filter(where role in ('worker','all'))::int as workers
    from lb_control.nodes where seen>now()-interval '45 seconds'`
  return row
}
