import './fatal'
import { runtime } from '../../packages/db/runtime'
import { openControl } from '../../packages/db/cluster'

// Select the database before importing any module that creates a pool.
const bind = await openControl()
if (runtime.role === 'maintenance' || runtime.role === 'migrate') {
  await (await import('./maintenance')).run(bind)
} else {
  if (bind) await (await import('./maintenance')).initialize(bind)
  await import('./worker')
}
