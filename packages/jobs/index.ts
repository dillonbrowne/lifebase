import { createHmac } from 'node:crypto'
import { PgBoss } from 'pg-boss'
import { eq } from 'drizzle-orm'
import { connection, db, outbox } from '../db'
import { runDaily } from '../core/service'
import { importFeed } from '../core/integrations'
import { indexBatch } from '../ai'
import { scheduledAgents } from '../ai/agents'
import { backup } from './backup'
import { configuration } from './backup-settings'
import { eachTenant, primaryJob } from '../permissions'
import { collectBlobs } from '../storage'

let scheduler: PgBoss | undefined
export async function syncBackupSchedule() {
  const boss = scheduler
  if (!boss) return
  const { schedule } = await configuration()
  if (schedule) await boss.schedule('backup', schedule, {}, { tz: process.env['TZ'] || 'UTC' })
  else await boss.unschedule('backup')
}
export async function startJobs() {
  const boss = new PgBoss({ connectionString: connection, max: 3 })
  boss.on('error', (e) => console.error('Job error:', e.message))
  await boss.start()
  async function recurring(queue: string, schedule: string, work: () => Promise<void>) {
    await boss.createQueue(queue, {
      retryLimit: 3,
      retryDelay: 20,
      retryBackoff: true,
      policy: 'singleton',
    })
    await boss.work(queue, { pollingIntervalSeconds: 2 }, async () => {
      try {
        await work()
      } catch (error) {
        console.error(
          'Background job failed:',
          queue,
          error instanceof Error ? error.message : 'Unknown error',
        )
        throw error
      }
    })
    await boss.schedule(queue, schedule)
    await boss.send(queue)
  }
  await recurring('daily-rules', '*/5 * * * *', async () => {
    await eachTenant(runDaily, false)
  })
  await recurring('agent-schedules', '*/5 * * * *', scheduledAgents)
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
  await boss.work('backup', async () => {
    try {
      if ((await configuration()).schedule) await backup()
    } catch (error) {
      console.error('Backup failed:', error instanceof Error ? error.message : 'Unknown error')
      throw error
    }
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
        const res = await fetch(target, {
          method: 'POST',
          body,
          headers: { 'Content-Type': 'application/json', 'X-Lifebase-Signature': signature },
          signal: AbortSignal.timeout(5000),
          redirect: 'error',
        })
        if (!res.ok) throw Error(`Webhook ${item.id} returned ${res.status}`)
        await db.delete(outbox).where(eq(outbox.id, item.id))
      }
    })
  let timer: ReturnType<typeof setTimeout>
  let inFlight: Promise<number> | undefined
  let stopping = false
  async function worker() {
    let wait = 2500
    try {
      inFlight = eachTenant(indexBatch).then((counts) => counts.reduce((a, b) => a + b, 0))
      if (await inFlight) wait = 25
    } catch (err) {
      console.error('Indexing failed', err)
      wait = 30000
    }
    if (!stopping) timer = setTimeout(() => void worker(), wait)
  }
  void worker()
  return async () => {
    stopping = true
    scheduler = undefined
    clearTimeout(timer)
    await Promise.allSettled([inFlight, boss.stop({ graceful: true, timeout: 5000 })])
  }
}
