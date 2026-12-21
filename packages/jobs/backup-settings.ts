import { readFile, rename, mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { CronExpressionParser } from 'cron-parser'
import { seal, unseal } from '../ai/credentials'
import { backupSettings, type BackupSettings } from '../contracts/backups'
import { Problem } from '../core/service'
import { runtime } from '../db/runtime'
import { readControl, writeControl } from '../db/cluster'

const env = process.env
const directory = env['LIFEBASE_BACKUP_CONFIG_DIR'] || '.lifebase/secrets'
const path = join(directory, 'backup.config')
export const managed = !!(
  env['LIFEBASE_BACKUP_PROVIDER'] ||
  env['LIFEBASE_BACKUP_CRON'] ||
  env['LIFEBASE_BACKUP_S3_BUCKET']
)
export async function configuration(): Promise<BackupSettings> {
  if (!managed) {
    try {
      const wrapped = runtime.cluster ? await readControl('config') : await readFile(path, 'utf8')
      if (wrapped) return backupSettings.parse(JSON.parse(await unseal(wrapped, 'backup:configuration')))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return backupSettings.parse({
    destination: env['LIFEBASE_BACKUP_PROVIDER'] || (env['LIFEBASE_BACKUP_S3_BUCKET'] ? 's3' : 'local'),
    schedule: env['LIFEBASE_BACKUP_ENABLED'] === 'false' ? '' : env['LIFEBASE_BACKUP_CRON'] || '',
    keep: Number(env['LIFEBASE_BACKUP_KEEP'] || 7),
    daily: Number(env['LIFEBASE_BACKUP_KEEP_DAILY'] || 0),
    weekly: Number(env['LIFEBASE_BACKUP_KEEP_WEEKLY'] || 0),
    monthly: Number(env['LIFEBASE_BACKUP_KEEP_MONTHLY'] || 0),
    endpoint: env['LIFEBASE_BACKUP_S3_ENDPOINT'] || '',
    bucket: env['LIFEBASE_BACKUP_S3_BUCKET'] || '',
    region: env['LIFEBASE_BACKUP_S3_REGION'] || 'us-east-1',
    prefix: env['LIFEBASE_BACKUP_S3_PREFIX'] || 'lifebase/',
    accessKey: env['LIFEBASE_BACKUP_S3_ACCESS_KEY_ID'] || '',
    secret: env['LIFEBASE_BACKUP_S3_SECRET_ACCESS_KEY'] || '',
    encryptionKey: env['LIFEBASE_BACKUP_ENCRYPTION_KEY'] || '',
  })
}
export async function resolveSettings(next: BackupSettings) {
  const prior = await configuration()
  if (managed) throw new Problem('Backup settings are managed by the server', 403)
  if (next.schedule) {
    try {
      if (next.schedule.split(/\s+/).length !== 5) throw Error()
      CronExpressionParser.parse(next.schedule).next()
    } catch {
      throw new Problem('Enter a five-part cron schedule')
    }
  }
  const same = prior.endpoint === next.endpoint && prior.accessKey === next.accessKey
  const secret = next.secret || (same ? prior.secret : '')
  const encryptionKey = next.encryptionKey || prior.encryptionKey
  if (next.destination === 's3' && (!next.bucket || !next.accessKey || !secret || !encryptionKey))
    throw new Problem('Provide the backup bucket, credentials and a 64-character hex recovery key')
  return { ...next, secret, encryptionKey }
}
export async function persistSettings(settings: BackupSettings) {
  if (runtime.cluster)
    return writeControl('config', await seal(JSON.stringify(settings), 'backup:configuration'))
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temp = path + '.' + crypto.randomUUID()
  try {
    await writeFile(temp, await seal(JSON.stringify(settings), 'backup:configuration'), {
      mode: 0o600,
      flag: 'wx',
    })
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true })
  }
}
export async function importBackupSettings() {
  if (!runtime.cluster || runtime.role !== 'maintenance' || managed || (await readControl('config')))
    throw Error('Backup configuration already managed')
  const wrapped = await readFile(path, 'utf8')
  const settings = backupSettings.parse(JSON.parse(await unseal(wrapped, 'backup:configuration')))
  if (settings.destination !== 's3') throw Error('Configure an encrypted external destination first')
  await persistSettings(await resolveSettings(settings))
}
