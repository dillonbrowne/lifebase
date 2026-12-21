import { app, base, body, ok, route } from './http'
import { principal, primaryTenant } from '../../packages/db'
import { Problem } from '../../packages/core/service'
import { backupAction, backupResult, backupStatus } from '../../packages/contracts/backups'
import { operate, snapshots } from '../../packages/jobs/backup'
import { syncBackupSchedule } from '../../packages/jobs'

function owner() {
  const p = principal()
  if (p.id !== 'local' || p.tenant !== primaryTenant || p.credential || p.policy || p.role !== 'owner')
    throw new Problem('Instance owner required', 403)
}
app.openapi(
  route('listBackups', 'Backups', 'Inspect full instance snapshots and backup settings', 'owner', {
    path: `${base}/backups`,
    method: 'get',
    responses: ok(backupStatus),
  }),
  async (c) => {
    owner()
    c.header('Cache-Control', 'no-store')
    return c.json(await snapshots(), 200)
  },
)
app.openapi(
  route(
    'manageBackups',
    'Backups',
    'Configure, create, verify or restore an instance snapshot',
    'owner',
    {
      path: `${base}/backups`,
      method: 'post',
      request: body(backupAction),
      responses: ok(backupResult),
    },
  ),
  async (c) => {
    owner()
    const input = c.req.valid('json')
    try {
      const result = await operate(input)
      if (input.action === 'save') await syncBackupSchedule()
      return c.json(result, 200)
    } catch (error) {
      if (error instanceof Problem) throw error
      if (error instanceof Error && error.message === 'A backup or restore is already running')
        throw new Problem(error.message, 409)
      console.error(
        'Backup operation failed',
        input.action,
        error instanceof Error ? error.name : 'Unknown error',
      )
      throw new Problem(
        input.action === 'test' || input.action === 'save'
          ? 'Could not verify storage access. Check the bucket and credentials.'
          : 'Snapshot operation failed. Check storage, integrity and PostgreSQL client compatibility.',
        503,
      )
    }
  },
)
