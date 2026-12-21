import './fatal'
import { shutdownTelemetry } from '../../packages/observability/bootstrap'
import { log, observe } from '../../packages/observability'
import { getRequestListener } from '@hono/node-server'
import { createServer } from 'node:http'
import { db, migrate } from '../../packages/db'
import { startJobs } from '../../packages/jobs'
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
await observe('db.migrate', migrate)
if (trial) {
  await db.$client`delete from sessions`
  if ((await db.$client`select to_regclass('session') as accounts`)[0]?.['accounts']) {
    await db.$client`delete from "session"`
    await db.$client`delete from verification`
  }
}
const port = Number(process.env['PORT'] ?? 4310)
cache.start()
const stop = await startJobs()
let ready = false
const server = createServer(
  getRequestListener((request, env) =>
    ready
      ? app.fetch(request, env)
      : Response.json({ error: { message: 'Database switch in progress' } }, { status: 503 }),
  ),
)
server.listen(port, process.env['LIFEBASE_PASSWORD'] ? '0.0.0.0' : '127.0.0.1')
await once(server, 'listening')
const stopNotes = await startNotes()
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
  stopNotes()
  // A browser may preconnect without sending an HTTP request. Bound the drain
  // so an unused socket cannot keep the next worker from starting.
  const limit = setTimeout(() => server.closeAllConnections(), 5000)
  try {
    await Promise.all([new Promise<void>((resolve) => server.close(() => resolve())), stop()])
  } finally {
    clearTimeout(limit)
  }
  cache.close()
  await Promise.all([disposeModel(), closeIdentity(), db.$client.end({ timeout: 5 })])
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
    })
    .catch(() => process.exit(1))
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, drain)
process.once('message', (message) => {
  if (message === 'drain') drain()
})
