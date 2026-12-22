import './fatal'
import { shutdownTelemetry } from '../../packages/observability/bootstrap'
import { openControl, closeControl } from '../../packages/db/cluster'

await openControl(false)
const { db } = await import('../../packages/db')
const { backup, restoreBackup } = await import('../../packages/jobs/backup')

const [command, name, target] = process.argv.slice(2)
try {
  if (command === 'create') console.log(await backup('cli'))
  else if (command === 'verify' && name) await restoreBackup(name)
  else if (command === 'restore' && name && target) await restoreBackup(name, target)
  else if (command === 'verify-s3' && name) await restoreBackup(name, undefined, true)
  else if (command === 'restore-s3' && name && target) await restoreBackup(name, target, true)
  else {
    console.error(
      'Usage: node --import tsx apps/api/backup.ts create | verify[-s3] <folder> | restore[-s3] <folder> <new_database>',
    )
    process.exitCode = 2
  }
} catch {
  console.error('{"severity":"ERROR","event":"backup.cli_failed"}')
  process.exitCode = 1
} finally {
  await Promise.all([db.$client.end(), shutdownTelemetry()])
  await closeControl()
}
