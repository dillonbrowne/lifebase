import { z } from 'zod'
import { accessSettings } from '../cloudflare-access'

const role = z.enum(['all', 'api', 'worker', 'migrate', 'maintenance'])
const pool = (fallback: number, minimum = 1) =>
  z.coerce.number().int().min(minimum).max(200).default(fallback)
export function runtimeConfig(env: NodeJS.ProcessEnv) {
  const mode = role.parse(env['LIFEBASE_ROLE'] || 'all')
  if (env['LIFEBASE_TRIAL_DATABASE'] || env['LIFEBASE_RECOVERY_FALLBACK'] === 'true')
    throw Error('Database selection requires offline maintenance')
  const url = env['DATABASE_URL'] ?? 'postgres://postgres:lifebase-dev@127.0.0.1:55439/lifebase'
  const configuredOrigin = env['LIFEBASE_URL'] || env['LIFEBASE_ORIGIN']
  const localPort = z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .parse(env['LIFEBASE_LOCAL_PORT'] || env['PORT'] || 4310)
  const publicUrl = configuredOrigin || new URL(`http://localhost:${localPort}`).origin
  const origin = new URL(publicUrl)
  const database = new URL(url)
  if (
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.origin !== publicUrl ||
    !['postgres:', 'postgresql:'].includes(database.protocol) ||
    database.pathname.length < 2
  )
    throw Error('Invalid database or public origin')
  // Set it here so that both drivers and pg_dump verify the server the same way.
  const ca = env['LIFEBASE_DATABASE_CA']
  if (ca) {
    database.searchParams.set('sslmode', 'verify-full')
    database.searchParams.set('sslrootcert', ca)
  }
  if (env['BETTER_AUTH_SECRET']) z.string().min(32).parse(env['BETTER_AUTH_SECRET'])
  if (env['LIFEBASE_WRAPPING_KEY'])
    z.string()
      .regex(/^[a-f0-9]{64}$/i)
      .parse(env['LIFEBASE_WRAPPING_KEY'])
  const storage = z.enum(['local', 'postgres', 's3']).parse(env['LIFEBASE_STORAGE'] || 'postgres')
  return {
    role: mode,
    migrate: mode === 'all' || mode === 'migrate',
    url: ca ? database.href : url,
    origin: origin.origin,
    implicitOrigin: !configuredOrigin,
    storage: storage === 'local' ? 'postgres' : storage,
    database: pool(6, 4).parse(env['LIFEBASE_DB_POOL']),
    auth: pool(2).parse(env['LIFEBASE_AUTH_POOL']),
    jobs: pool(3, 2).parse(env['LIFEBASE_JOB_POOL']),
    api: mode === 'all' || mode === 'api',
    background: mode === 'all' || mode === 'worker',
    access: accessSettings(env),
    snapshotDays: z.coerce
      .number()
      .int()
      .min(1)
      .max(90)
      .default(7)
      .parse(env['LIFEBASE_SNAPSHOT_DAYS'] || undefined),
  }
}
export const runtime = runtimeConfig(process.env)
