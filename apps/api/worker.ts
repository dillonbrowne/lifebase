import './fatal'
import { exporters, shutdownTelemetry } from '../../packages/observability/bootstrap'
import { log, meter, observe } from '../../packages/observability'
import { getRequestListener } from '@hono/node-server'
import { createServer } from 'node:http'
import { db, checkSchema } from '../../packages/db'
import { runtime } from '../../packages/db/runtime'
import { cacheKey } from '../../packages/db/secrets'
import { closeControl, heartbeat, current } from '../../packages/db/cluster'
import { startJobs } from '../../packages/jobs'
import { reportApi } from '../../packages/jobs/monitor'
import { disposeModel } from '@lifebase/ai'
import { cache } from '@lifebase/cache'
import app from './app'
import { startNotes } from './imap'
import { closeIdentity } from './identity'
import { initializeAuthentication } from './authentication-settings'
import { once } from 'node:events'
if (!current) throw Error('Start through the server entrypoint')
await observe('db.migrate', checkSchema)
if (runtime.role === 'api') await initializeAuthentication()
if ((await db.$client`select 1 from attachments where storage='local' limit 1`).length)
  throw Error('Mount the legacy attachment volume and run migrations')
const port = Number(process.env['PORT'] ?? 4310)
cache.start(undefined, current.epoch, { ...process.env, LIFEBASE_CACHE_KEY: await cacheKey() })
const stop = runtime.background ? await startJobs() : async () => {}
const leave = await heartbeat()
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
    if (probe || !/^\/(?:api|dav|\.well-known|Microsoft-Server-ActiveSync|calendar)(?:\/|$)/.test(path))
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
ready = true
log('info', 'worker.ready')
async function shutdown() {
  clearInterval(monitor)
  stopNotes()
  // A browser may preconnect without sending an HTTP request. Bound the drain
  // so an unused socket cannot keep the next worker from starting.
  const limit = setTimeout(() => server.closeAllConnections(), 30000)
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
      // Let Node tear down native model resources before process exit.
      // Bound the wait if a library leaves a referenced handle behind.
      setTimeout(() => process.exit(0), 5000).unref()
    })
    .catch(() => process.exit(1))
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, drain)
