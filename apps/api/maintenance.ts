import '../../packages/observability/bootstrap'
import { z } from 'zod'
import postgres from 'postgres'
import { db, migrate, connection, checkCompatibleSchema } from '../../packages/db'
import { closeControl, current } from '../../packages/db/cluster'
import { commitDatabase } from '../../packages/db/selection'
import { migrateAttachments } from '../../packages/storage'
import { recordSwitch } from '../../packages/jobs/backup-health'
import { shutdownTelemetry } from '../../packages/observability/bootstrap'
import { closeIdentity, identity } from './identity'
import { initializeAuthentication } from './authentication-settings'
import { verifyCredentials } from '../../packages/ai/providers'
import { configuration, importBackupSettings } from '../../packages/jobs/backup-settings'

export async function initialize(bind: () => Promise<void>) {
  await migrate()
  await verifyCredentials()
  await configuration()
  await initializeAuthentication()
  await identity()
  await migrateAttachments()
  await bind()
}

export async function run(bind?: () => Promise<void>) {
  try {
    if (bind) {
      await initialize(bind)
      console.log('Database and identity migrations complete')
    } else {
      const action = z
        .enum(['attachments', 'activate', 'rollback', 'backup', 'import-settings'])
        .parse(process.env['LIFEBASE_MAINTENANCE'])
      if (action === 'import-settings') {
        await importBackupSettings()
        console.log('Imported encrypted backup settings')
      } else if (action === 'attachments') {
        console.log('Migrated local objects:', await migrateAttachments())
      } else if (action === 'backup') {
        const { backup } = await import('../../packages/jobs/backup')
        console.log(await backup('cli'))
      } else {
        const target = action === 'activate' ? current?.candidate : current?.previous
        if (!target || target !== process.env['LIFEBASE_TARGET_DATABASE'])
          throw Error('Stale recovery target')
        const url = new URL(connection)
        url.pathname = '/' + target
        const check = postgres(url.href, { max: 1, connect_timeout: 5 })
        try {
          const [row] =
            await check`select current_database() as name,vector_dims('[1]'::vector),generation from workspace where id=1`
          if (row?.['name'] !== target) throw Error('Invalid recovery target')
          await checkCompatibleSchema(check)
          await check.begin(async (tx) => {
            await tx`delete from sessions`
            if ((await tx`select to_regclass('session') as account`)[0]?.['account']) {
              await tx`delete from "session"`
              await tx`delete from verification`
            }
          })
        } finally {
          await check.end()
        }
        await commitDatabase(target)
        await recordSwitch(action === 'activate' ? 'activated' : 'rollback')
        console.log('Database switched. Run migrations before restarting replicas.')
      }
    }
  } finally {
    await Promise.all([closeIdentity(), db.$client.end(), shutdownTelemetry()])
    await closeControl()
  }
}
