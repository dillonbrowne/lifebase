import { z } from 'zod'

const role = z.enum(['all', 'api', 'worker', 'migrate', 'maintenance'])
const pool = (fallback: number, minimum = 1) =>
  z.coerce.number().int().min(minimum).max(200).default(fallback)
export function runtimeConfig(env: NodeJS.ProcessEnv) {
  const mode = role.parse(env['LIFEBASE_ROLE'] || 'all')
  const cluster =
    mode !== 'all' ||
    z.enum(['true', 'false']).default('false').parse(env['LIFEBASE_CLUSTER']) === 'true'
  if (cluster) {
    if (env['LIFEBASE_TRIAL_DATABASE'] || env['LIFEBASE_RECOVERY_FALLBACK'] === 'true')
      throw Error('Cluster database selection requires offline maintenance')
    if (!env['DATABASE_URL'] || !env['LIFEBASE_URL'] || !env['LIFEBASE_PASSWORD'])
      throw Error('Cluster requires database, origin and bootstrap configuration')
    const origin = new URL(env['LIFEBASE_URL'])
    const database = new URL(env['DATABASE_URL'])
    if (
      !['http:', 'https:'].includes(origin.protocol) ||
      origin.origin !== env['LIFEBASE_URL'] ||
      !['postgres:', 'postgresql:'].includes(database.protocol) ||
      database.pathname.length < 2
    )
      throw Error('Invalid database or public origin')
    if (!['postgres', 's3'].includes(env['LIFEBASE_STORAGE'] ?? ''))
      throw Error('Cluster requires shared attachment storage')
    if (
      (env['BETTER_AUTH_SECRET']?.length ?? 0) < 32 ||
      !/^[a-f0-9]{64}$/i.test(env['LIFEBASE_WRAPPING_KEY'] ?? '')
    )
      throw Error('Cluster requires shared identity and wrapping keys')
  }
  return {
    role: mode,
    cluster,
    database: pool(cluster ? 6 : 16, 4).parse(env['LIFEBASE_DB_POOL']),
    auth: pool(cluster ? 2 : 6).parse(env['LIFEBASE_AUTH_POOL']),
    jobs: pool(3, 2).parse(env['LIFEBASE_JOB_POOL']),
    api: mode === 'all' || mode === 'api',
    background: mode === 'all' || mode === 'worker',
  }
}
export const runtime = runtimeConfig(process.env)
