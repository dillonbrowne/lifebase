import { db } from '../../packages/db'
import { backup, restoreBackup } from '../../packages/jobs/backup'

const [command, name, target] = process.argv.slice(2)
try {
  if (command === 'create') await backup()
  else if (command === 'verify' && name) await restoreBackup(name)
  else if (command === 'restore' && name && target) await restoreBackup(name, target)
  else if (command === 'verify-s3' && name) await restoreBackup(name, undefined, true)
  else if (command === 'restore-s3' && name && target) await restoreBackup(name, target, true)
  else
    throw Error(
      'Usage: pnpm backup create | verify[-s3] <folder> | restore[-s3] <folder> <new_database>',
    )
} finally {
  await db.$client.end()
}
