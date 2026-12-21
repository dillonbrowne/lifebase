import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { current, refreshSelection, writeControl } from './cluster'
import { runtime } from './runtime'

const base = new URL(
  process.env['DATABASE_URL'] ?? 'postgres://postgres:lifebase-dev@127.0.0.1:55439/lifebase',
)
const original = decodeURIComponent(base.pathname.slice(1))
const folder = process.env['LIFEBASE_BACKUP_CONFIG_DIR'] || '.lifebase/secrets'
const instance = createHash('sha256').update(`${base.host}/${original}`).digest('hex').slice(0, 24)
const file = join(folder, `database-${instance}.json`)
const recovery = z.string().regex(/^lifebase_recovery_[0-9a-f]{32}$/)
const target = z.union([z.literal(original), recovery])
const state = z.strictObject({
  active: target,
  previous: target.optional(),
  candidate: recovery.optional(),
})
export function selection() {
  if (runtime.cluster) {
    if (!current) throw Error('Start a clustered role through the server entrypoint')
    return { active: current.active, previous: current.previous, candidate: current.candidate }
  }
  return state.parse(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { active: original })
}
async function persist(next: z.infer<typeof state>) {
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const temp = file + '.' + crypto.randomUUID()
  try {
    await writeFile(temp, JSON.stringify(state.parse(next)), { flag: 'wx', mode: 0o600 })
    await rename(temp, file)
  } finally {
    await rm(temp, { force: true })
  }
}
export async function stageDatabase(database: string) {
  if (runtime.cluster) {
    const next = { ...(await refreshSelection()), candidate: recovery.parse(database) }
    await writeControl('selection', JSON.stringify(next))
    await refreshSelection()
    return
  }
  await persist({ ...selection(), candidate: recovery.parse(database) })
}
export function selectedConnection() {
  const current = selection()
  const trial = process.env['LIFEBASE_TRIAL_DATABASE']
  if (trial && trial !== current.previous && trial !== current.candidate)
    throw Error('Unknown recovery target')
  const url = new URL(base)
  url.pathname = '/' + (trial || current.active)
  return url.href
}
export async function commitDatabase(database: string) {
  const current = selection()
  if (database !== current.previous && database !== current.candidate)
    throw Error('Stale recovery target')
  if (runtime.cluster) {
    if (runtime.role !== 'maintenance') throw Error('Maintenance role required')
    await writeControl(
      'selection',
      JSON.stringify({ active: database, previous: current.active, epoch: crypto.randomUUID() }),
    )
    await refreshSelection()
    return
  }
  await persist({ active: database, previous: current.active })
}
