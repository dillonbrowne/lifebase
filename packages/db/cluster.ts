import { writeSync } from 'node:fs'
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
  if (!client) throw Error('Cluster bootstrap required')
  return client
}
export async function closeControl() {
  fence = false
  await client?.end({ timeout: 3 })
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
export const original = () =>
  decodeURIComponent(new URL(z.string().parse(process.env['DATABASE_URL'])).pathname.slice(1))
export const pointer = () =>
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
export async function openControl() {
  if (!runtime.cluster) return
  const env = process.env
  const sql = (client = await connect(z.string().parse(env['DATABASE_URL'])))
  const [lock] =
    runtime.role === 'maintenance'
      ? await sql`select pg_try_advisory_lock(27414851) as ok`
      : await sql`select pg_try_advisory_lock_shared(27414851) as ok`
  if (!lock?.['ok']) throw Error('Drain all replicas before maintenance')
  fence = true
  if (runtime.role === 'migrate') {
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(27414852)`
      await tx`create schema if not exists lb_control`
      await tx`create table if not exists lb_control.settings(key text primary key,value text not null)`
      await tx`create table if not exists lb_control.nodes(id uuid primary key, role text not null, seen timestamptz not null)`
      await tx`create table if not exists lb_control.failures(peer text primary key, started timestamptz not null, attempts int not null)`
      await tx`insert into lb_control.settings values ('selection',${JSON.stringify({ active: original(), epoch: crypto.randomUUID() })}) on conflict do nothing`
    })
  }
  const [row] = await sql<
    { value: string }[]
  >`select value from lb_control.settings where key='signature'`
  const signature = await deploymentBinding(
    Buffer.from(z.string().parse(env['LIFEBASE_WRAPPING_KEY']), 'hex'),
    [
      z.string().parse(env['BETTER_AUTH_SECRET']),
      z.string().parse(env['LIFEBASE_PASSWORD']),
      z.string().parse(env['LIFEBASE_URL']),
    ],
    row?.value,
  )
  if (!signature || (!row && runtime.role !== 'migrate'))
    throw Error('Inconsistent deployment secrets or public origin')
  await refreshSelection()
  // Bind only after verifying an existing installation's encrypted settings.
  // A failed first migration must be retryable with the correct key.
  if (runtime.role === 'migrate')
    return async () => {
      await sql`insert into lb_control.settings values('signature',${signature}) on conflict do nothing`
      const [saved] = await sql`select value from lb_control.settings where key='signature'`
      if (saved?.['value'] !== signature) throw Error('Concurrent migration used different secrets')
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
