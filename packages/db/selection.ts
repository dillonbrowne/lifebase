import { current, refreshSelection, target, writeControl } from './cluster'
import { runtime } from './runtime'

export function selection() {
  if (!current) throw Error('Deployment bootstrap required')
  return { active: current.active, previous: current.previous, candidate: current.candidate }
}

export async function stageDatabase(database: string) {
  const next = { ...(await refreshSelection()), candidate: target.parse(database) }
  await writeControl('selection', JSON.stringify(next))
  await refreshSelection()
}

export function selectedConnection() {
  // Schema generators and isolated library consumers import the database
  // without starting a server. Serving and CLI entry points open control first.
  const url = new URL(runtime.url)
  if (current) url.pathname = '/' + current.active
  return url.href
}

export async function commitDatabase(database: string) {
  if (runtime.role !== 'maintenance') throw Error('Maintenance role required')
  const prior = await refreshSelection()
  if (database !== prior.previous && database !== prior.candidate) throw Error('Stale recovery target')
  await writeControl(
    'selection',
    JSON.stringify({ active: database, previous: prior.active, epoch: crypto.randomUUID() }),
  )
  await refreshSelection()
}
