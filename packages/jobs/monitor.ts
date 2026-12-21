import { rootDB } from '../db'
import { aiStatus } from '../ai'
import { eachTenant } from '../permissions'
import { meter } from '../observability'
import { backupHealth } from './backup-health'
import { cache } from '../cache'
import { runtime } from '../db/runtime'
import { replicas } from '../db/cluster'

const nodes = meter.createGauge('lifebase.replicas')
export async function reportFleet() {
  if (!runtime.cluster) return
  const fleet = await replicas()
  if (fleet) {
    nodes.record(fleet.apis, { role: 'api' })
    nodes.record(fleet.workers, { role: 'worker' })
  }
  return fleet
}
export async function reportApi() {
  gauges.memory.record(process.memoryUsage.rss())
  await Promise.all([cache.health(), reportFleet()])
}

const gauges = {
  pending: meter.createGauge('lifebase.indexing.pending'),
  failed: meter.createGauge('lifebase.indexing.failed'),
  jobs: meter.createGauge('lifebase.jobs.pending'),
  webhooks: meter.createGauge('lifebase.webhook.pending'),
  storage: meter.createGauge('lifebase.storage.size', { unit: 'By' }),
  connections: meter.createGauge('lifebase.db.connections'),
  limit: meter.createGauge('lifebase.db.connection_limit'),
  memory: meter.createGauge('lifebase.memory', { unit: 'By' }),
}
export async function collectHealth() {
  const sql = rootDB.$client
  const [backup, cacheHealth, tenants, [row]] = await Promise.all([
    backupHealth(),
    cache.health(),
    eachTenant(aiStatus),
    sql`select (select count(*) from outbox) as webhooks,
      (select coalesce(sum(bytes),0) from attachments) as storage,
      (select count(*) from pg_stat_activity where backend_type='client backend') as connections,
      current_setting('max_connections') as capacity,
      current_setting('server_version') as version`,
  ])
  const [queue] = (await sql`select to_regclass('pgboss.job') as present`)[0]?.['present']
    ? await sql`select count(*) as pending from pgboss.job where state in ('created','retry')`
    : []
  const values = {
    pending: tenants.reduce((n, t) => n + t.pending, 0),
    failed: tenants.reduce((n, t) => n + t.failed, 0),
    jobs: Number(queue?.['pending'] ?? 0),
    webhooks: Number(row?.['webhooks']),
    storage: Number(row?.['storage']),
    connections: Number(row?.['connections']),
    limit: Number(row?.['capacity']),
    memory: process.memoryUsage.rss(),
  }
  for (const key of Object.keys(gauges) as (keyof typeof gauges)[]) gauges[key].record(values[key])
  const fleet = await reportFleet()
  return {
    ...values,
    postgres: String(row?.['version']).split(' ')[0],
    backup,
    cache: cacheHealth,
    replicas: fleet,
  }
}
