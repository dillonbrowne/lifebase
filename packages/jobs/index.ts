import { createHmac } from 'node:crypto'
import { PgBoss } from 'pg-boss'
import { runtime } from '../db/runtime'
import { eq } from 'drizzle-orm'
import { connection, db, outbox } from '../db'
import { runDaily } from '../core/service'
import { importFeed } from '../core/integrations'
import { dailySnapshot, pruneSnapshots } from '../core/snapshots'
import { indexBatch } from '../ai'
import { scheduledAgents } from '../ai/agents'
import { backup } from './backup'
import { configuration } from './backup-settings'
import { eachTenant, primaryJob } from '../permissions'
import { collectBlobs } from '../storage'
import { log, meter, observe, traceHeaders } from '../observability'
import { exporters } from '../observability/bootstrap'
import { collectHealth } from './monitor'
import { deliverReminders, vapid } from './push'

let scheduler: PgBoss | undefined
const retries = meter.createCounter('lifebase.jobs.retries')
export const jobsRunning = () => !!scheduler
export async function syncBackupSchedule() {
  const boss = scheduler
  if (!boss) return
  const { schedule } = await configuration()
  if (schedule) await boss.schedule('backup', schedule, {}, { tz: process.env['TZ'] || 'UTC' })
  else await boss.unschedule('backup')
}
export async function startJobs() {
  const boss = new PgBoss({ connectionString: connection, max: runtime.jobs })
  boss.on('error', () => log('error', 'jobs.error'))
  await boss.start()
  async function recurring(queue: string, schedule: string, work: () => Promise<void>) {
    await boss.createQueue(queue, {
      retryLimit: 3,
      retryDelay: 20,
      retryBackoff: true,
      policy: 'singleton',
    })
    await boss.work(queue, { pollingIntervalSeconds: 2, includeMetadata: true }, async ([job]) => {
      if (job?.retryCount) retries.add(1, { queue })
      await observe('jobs', work, { queue })
    })
    await boss.schedule(queue, schedule)
  }
  await recurring('daily-rules', '*/5 * * * *', async () => {
    await eachTenant(runDaily, false)
  })
  await recurring('agent-schedules', '*/5 * * * *', scheduledAgents)
  if (vapid) await recurring('reminder-push', '* * * * *', () => deliverReminders())
  await recurring('snapshots', '47 2 * * *', async () => {
    await pruneSnapshots()
    await eachTenant(dailySnapshot)
  })
  await recurring('collect-blobs', '17 3 * * *', async () => {
    await collectBlobs()
  })
  scheduler = boss
  await boss.createQueue('backup', {
    policy: 'singleton',
    retryLimit: 2,
    retryDelay: 300,
    expireInSeconds: 7200,
  })
  await boss.work('backup', { includeMetadata: true }, async ([job]) => {
    if (job?.retryCount) retries.add(1, { queue: 'backup' })
    if ((await configuration()).schedule) await observe('jobs', () => backup(), { queue: 'backup' })
  })
  await syncBackupSchedule()
  for (const [name, url, format] of [
    ['calendar', process.env['LIFEBASE_CALENDAR_URL'], 'ics'],
    ['contacts', process.env['LIFEBASE_CONTACTS_URL'], 'vcf'],
  ] as const) {
    if (url)
      await recurring(name, '*/30 * * * *', async () => {
        const res = await fetch(url, { signal: AbortSignal.timeout(20000) })
        if (!res.ok) throw Error(`${name} sync returned ${res.status}`)
        const text = await res.text()
        await primaryJob(() => importFeed(format, text))
      })
  }
  const target = process.env['LIFEBASE_WEBHOOK_URL']
  if (target)
    await recurring('webhooks', '* * * * *', async () => {
      const items = await db.select().from(outbox).orderBy(outbox.id).limit(100)
      for (const item of items) {
        const body = JSON.stringify({ id: item.id, ...item.body })
        const key = process.env['LIFEBASE_WEBHOOK_SECRET']
        const signature = key ? createHmac('sha256', key).update(body).digest('hex') : ''
        await observe('webhook', async () => {
          const res = await fetch(target, {
            method: 'POST',
            body,
            headers: {
              ...traceHeaders(),
              'Idempotency-Key': `lifebase-webhook-${item.id}`,
              'Content-Type': 'application/json',
              'X-Lifebase-Signature': signature,
            },
            signal: AbortSignal.timeout(5000),
            redirect: 'error',
          })
          if (!res.ok) throw Error(`Webhook ${item.id} returned ${res.status}`)
          await db.delete(outbox).where(eq(outbox.id, item.id))
        })
      }
    })
  let timer: ReturnType<typeof setTimeout>
  let inFlight: Promise<number> | undefined
  let stopping = false
  async function worker() {
    let wait = 2500
    try {
      inFlight = observe('indexing', () => eachTenant(indexBatch)).then((counts) =>
        counts.reduce((a, b) => a + b, 0),
      )
      if (await inFlight) wait = 25
    } catch {
      log('error', 'indexing')
      wait = 30000
    }
    if (!stopping) timer = setTimeout(() => void worker(), wait)
  }
  void worker()
  let monitor: Promise<unknown> | undefined
  function refresh() {
    if (monitor) return
    monitor = collectHealth()
      .catch(() => log('warn', 'monitor.failed'))
      .finally(() => {
        monitor = undefined
      })
  }
  const interval = exporters.metrics !== 'none' ? setInterval(refresh, 30000) : undefined
  const schedules = setInterval(
    () => void syncBackupSchedule().catch(() => log('error', 'jobs.error')),
    30000,
  )
  if (interval) refresh()
  return async () => {
    stopping = true
    scheduler = undefined
    clearTimeout(timer)
    clearInterval(interval)
    clearInterval(schedules)
    await Promise.allSettled([monitor, inFlight, boss.stop({ graceful: true, timeout: 5000 })])
  }
}
