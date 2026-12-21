import './fatal'
import { exporters, shutdownTelemetry } from '../../packages/observability/bootstrap'
import { log, meter, observe } from '../../packages/observability'
import { getRequestListener } from '@hono/node-server'
import { createServer } from 'node:http'
import { db, migrate, checkSchema } from '../../packages/db'
import { runtime } from '../../packages/db/runtime'
import { closeControl, heartbeat, current } from '../../packages/db/cluster'
import { startJobs } from '../../packages/jobs'
import { reportApi } from '../../packages/jobs/monitor'
import { recordSwitch } from '../../packages/jobs/backup-health'
import { disposeModel } from '@lifebase/ai'
import { cache } from '@lifebase/cache'
import app from './app'
import { startNotes } from './imap'
import { closeIdentity } from './identity'
import { commitDatabase, selection } from '../../packages/db/selection'
import { once } from 'node:events'
const trial = process.env['LIFEBASE_TRIAL_DATABASE']
if (trial) {
  const [row] =
    await db.$client`select current_database() as name,vector_dims('[1]'::vector),generation from workspace where id=1`
  if (row?.['name'] !== trial) throw Error('Recovery database unavailable')
}
await observe('db.migrate', runtime.cluster ? checkSchema : migrate)
if (runtime.cluster) {
  if ((await db.$client`select 1 from attachments where storage='local' limit 1`).length)
    throw Error('Move local attachments before starting replicas')
}
if (trial) {
  await db.$client`delete from sessions`
  if ((await db.$client`select to_regclass('session') as accounts`)[0]?.['accounts']) {
    await db.$client`delete from "session"`
    await db.$client`delete from verification`
  }
}
const port = Number(process.env['PORT'] ?? 4310)
cache.start(undefined, current?.epoch)
const stop = runtime.background ? await startJobs() : async () => {}
const leave = runtime.cluster ? await heartbeat() : async () => {}
const monitor =
  !runtime.background && exporters.metrics !== 'none'
    ? setInterval(() => void reportApi().catch(() => log('warn', 'monitor.failed')), 15000)
    : undefined
let ready = false
let active = 0
const waiting = new Set<() => void>()
const saturated = meter.createCounter('lifebase.http.overload')
async function admit() {
  const capacity = runtime.database - 3
  if (active < capacity) {
    active++
    return true
  }
  if (waiting.size >= capacity * 4) return false
  return new Promise<boolean>((resolve) => {
    const resume = () => {
      clearTimeout(timeout)
      waiting.delete(resume)
      resolve(true)
    }
    const timeout = setTimeout(() => {
      waiting.delete(resume)
      resolve(false)
    }, 1000)
    waiting.add(resume)
  })
}
const server = createServer(
  getRequestListener(async (request, env) => {
    const path = new URL(request.url).pathname
    const probe = path === '/health' || path === '/ready'
    if (!ready) return new Response(null, { status: 503 })
    if (!runtime.api && !probe) return new Response(null, { status: 404 })
    // Reserve connections for nested work. Allow short Studio bursts to queue
    // without blocking probes or static assets behind slow database requests.
    if (!runtime.cluster || probe || !/^\/(?:api|dav|\.well-known)(?:\/|$)/.test(path))
      return app.fetch(request, env)
    if (!(await admit())) {
      saturated.add(1)
      return Response.json(
        { error: { message: 'Server busy' } },
        { status: 503, headers: { 'Retry-After': '1' } },
      )
    }
    try {
      if (!ready) return new Response(null, { status: 503 })
      return await app.fetch(request, env)
    } finally {
      const next = waiting.values().next().value
      if (next) next()
      else active--
    }
  }),
)
server.listen(port, process.env['LIFEBASE_PASSWORD'] ? '0.0.0.0' : '127.0.0.1')
await once(server, 'listening')
const stopNotes = runtime.api ? await startNotes() : () => {}
if (trial) {
  const rollback = trial === selection().previous
  await commitDatabase(trial)
  await recordSwitch(rollback ? 'rollback' : 'activated')
  log('info', rollback ? 'recovery.rollback' : 'recovery.activated')
}
if (process.env['LIFEBASE_RECOVERY_FALLBACK'] === 'true') {
  await recordSwitch('fallback')
  log('error', 'recovery.fallback')
}
ready = true
process.send?.('ready')
log('info', 'worker.ready')
async function shutdown() {
  clearInterval(monitor)
  stopNotes()
  // A browser may preconnect without sending an HTTP request. Bound the drain
  // so an unused socket cannot keep the next worker from starting.
  const limit = setTimeout(() => server.closeAllConnections(), runtime.cluster ? 30000 : 5000)
  try {
    await Promise.all([new Promise<void>((resolve) => server.close(() => resolve())), stop()])
  } finally {
    clearTimeout(limit)
  }
  cache.close()
  await Promise.all([disposeModel(), closeIdentity(), db.$client.end({ timeout: 5 })])
  await leave()
  await closeControl()
}
function drain() {
  if (!ready) return
  ready = false
  void shutdown()
    .finally(async () => {
      log('info', 'worker.drain')
      await shutdownTelemetry()
    })
    .then(() => {
      if (process.connected) process.send?.('drained', () => process.disconnect?.())
      else if (runtime.cluster) process.exit(0)
    })
    .catch(() => process.exit(1))
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, drain)
process.once('message', (message) => {
  if (message === 'drain') drain()
})
