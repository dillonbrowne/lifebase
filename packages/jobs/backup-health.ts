import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { CronExpressionParser } from 'cron-parser'
import { z } from 'zod'
import { log, meter } from '../observability'
import { configuration } from './backup-settings'
import { runtime } from '../db/runtime'
import { readControl, writeControl } from '../db/cluster'
import { snapshotName, type BackupSettings } from '../contracts/backups'

const root = process.env['LIFEBASE_BACKUPS_DIR'] || '.lifebase/backups'
const path = join(root, '.health.json')
const switchPath = join(root, '.recovery.json')
const recoveryState = z.object({
  event: z.enum(['activated', 'rollback', 'fallback']),
  at: z.int().positive(),
})
const recovery = meter.createGauge('lifebase.recovery.last_switch', { unit: 's' })
// Only the new worker knows whether a requested database switch completed.
// Keep its outcome separate from snapshots, which a scheduled job may be creating.
export async function recordSwitch(event: z.infer<typeof recoveryState>['event']) {
  if (runtime.cluster) return writeControl('switch', JSON.stringify({ event, at: Date.now() }))
  const temp = switchPath + '.' + crypto.randomUUID()
  try {
    await mkdir(root, { recursive: true, mode: 0o700 })
    await writeFile(temp, JSON.stringify({ event, at: Date.now() }), { mode: 0o600, flag: 'wx' })
    await rename(temp, switchPath)
  } catch {
    log('warn', 'backup.state_error')
    await rm(temp, { force: true }).catch(() => undefined)
  }
}
const state = z.object({
  local: z.int().default(0),
  s3: z.int().default(0),
  localDrill: z.int().default(0),
  s3Drill: z.int().default(0),
  localDrillFailure: z.int().default(0),
  s3DrillFailure: z.int().default(0),
  target: z.string().default(''),
  lastFailure: z.int().default(0),
  lastSuccess: z.int().default(0),
  bytes: z.int().default(0),
})
type State = z.infer<typeof state>
const latest = meter.createGauge('lifebase.backup.last_success', { unit: 's' })
const drill = meter.createGauge('lifebase.backup.last_verified', { unit: 's' })
const drillFailed = meter.createGauge('lifebase.backup.verification_failed')
const size = meter.createGauge('lifebase.backup.size', { unit: 'By' })
const stale = meter.createGauge('lifebase.backup.overdue')
const failed = meter.createGauge('lifebase.backup.failed')
const scheduled = meter.createGauge('lifebase.backup.scheduled')
async function existing() {
  const names = await readdir(root).catch(() => [])
  const snapshots = names
    .filter((name) => snapshotName.safeParse(name).success)
    .sort()
    .reverse()
  const data = state.parse({})
  for (const name of snapshots) {
    const folder = join(root, name)
    const raw = await readFile(join(folder, 'manifest.json'), 'utf8')
      .then((text) => JSON.parse(text) as unknown)
      .catch(() => null)
    const manifest = z
      .object({
        format: z.literal(1),
        dump: z.string().regex(/^[a-f0-9]{64}$/),
        bytes: z.int().nonnegative().optional(),
      })
      .safeParse(raw)
    const timestamp = Date.parse(
      name.slice(9, 20) + name.slice(20, 28).replaceAll('-', ':') + '.' + name.slice(29),
    )
    if (manifest.success && Number.isFinite(timestamp)) {
      data.local = timestamp
      data.bytes = manifest.data.bytes ?? 0
      data.localDrill = Date.parse(await readFile(join(folder, 'verified'), 'utf8').catch(() => '')) || 0
      break
    }
  }
  return data
}
async function read(settings: BackupSettings) {
  const text = runtime.cluster
    ? await readControl('health')
    : await readFile(path, 'utf8').catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return ''
        throw err
      })
  let data: State
  try {
    data = text ? state.parse(JSON.parse(text)) : runtime.cluster ? state.parse({}) : await existing()
  } catch {
    log('warn', 'backup.state_error')
    data = runtime.cluster ? state.parse({}) : await existing()
  }
  const target = createHash('sha256')
    .update(JSON.stringify([settings.endpoint, settings.region, settings.bucket, settings.prefix]))
    .digest('hex')
  if (data.target !== target) {
    data.s3 = data.s3Drill = data.s3DrillFailure = 0
    data.target = target
  }
  return data
}
// Called under the backup advisory lock. Keep this outside the database so an
// activation can't rewind the last successful drill, and don't fail a backup
// when the optional status file is unavailable.
export async function mark(key: Exclude<keyof State, 'bytes' | 'target'>, bytes?: number) {
  const temp = path + '.' + crypto.randomUUID()
  try {
    if (!runtime.cluster) await mkdir(root, { recursive: true, mode: 0o700 })
    const data = await read(await configuration())
    data[key] = Date.now()
    if (bytes !== undefined) data.bytes = bytes
    if (runtime.cluster) {
      await writeControl('health', JSON.stringify(data))
      await backupHealth()
      return
    }
    await writeFile(temp, JSON.stringify(data), { mode: 0o600, flag: 'wx' })
    await rename(temp, path)
    await backupHealth()
  } catch {
    log('warn', 'backup.state_error')
    await rm(temp, { force: true }).catch(() => undefined)
  }
}
export function overdue(
  schedule: string,
  timestamp: number,
  now = Date.now(),
  tz = process.env['TZ'] || 'UTC',
) {
  if (!schedule) return false
  const due = CronExpressionParser.parse(schedule, {
    tz,
    currentDate: new Date(now - 15 * 60000),
  }).prev()
  return timestamp < due.getTime()
}
export async function backupHealth() {
  const settings = await configuration()
  const { target: _target, ...data } = await read(settings)
  const lastSwitch = await (runtime.cluster ? readControl('switch') : readFile(switchPath, 'utf8'))
    .then((text) => (text ? recoveryState.parse(JSON.parse(text)) : undefined))
    .catch(() => undefined)
  for (const event of recoveryState.shape.event.options)
    recovery.record(lastSwitch?.event === event ? lastSwitch.at / 1000 : 0, { event })
  const isLate = overdue(settings.schedule, data[settings.destination])
  for (const destination of ['local', 's3'] as const) {
    latest.record(data[destination] / 1000, { destination })
    drill.record(data[`${destination}Drill`] / 1000, { destination })
    drillFailed.record(Number(data[`${destination}DrillFailure`] > data[`${destination}Drill`]), {
      destination,
    })
  }
  scheduled.record(Number(!!settings.schedule))
  stale.record(Number(isLate))
  failed.record(Number(data.lastFailure > data.lastSuccess))
  size.record(data.bytes)
  return {
    ...data,
    lastSwitch,
    scheduled: !!settings.schedule,
    destination: settings.destination,
    overdue: isLate,
  }
}
