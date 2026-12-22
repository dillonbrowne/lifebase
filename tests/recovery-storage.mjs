import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import postgres from 'postgres'
import { isolated } from './isolated.mjs'

const dir = await mkdtemp(join(tmpdir(), 'lifebase-recovery-'))
const copy = 'lifebase_recovery_' + crypto.randomUUID().replaceAll('-', '')
const launch = (role, extra = {}) =>
  execFileSync(process.execPath, ['--import', 'tsx', 'apps/api/server.ts'], {
    env: { ...process.env, LIFEBASE_ROLE: role, ...extra },
    timeout: 30000,
    stdio: 'pipe',
  })
const switchTo = (action, database) =>
  launch('maintenance', {
    LIFEBASE_MAINTENANCE: action,
    LIFEBASE_TARGET_DATABASE: database,
  })
try {
  await isolated(
    async ({ sql }) => {
      const { closeControl, openControl, refreshSelection, readControl } =
        await import('../packages/db/cluster.ts')
      const { store, checksum, collectBlobs } = await import('../packages/storage/index.ts')
      const { rootDB } = await import('../packages/db/index.ts')
      const { seal } = await import('../packages/ai/credentials.ts')
      const { configuration } = await import('../packages/jobs/backup-settings.ts')
      const { stageDatabase, commitDatabase } = await import('../packages/db/selection.ts')
      const url = new URL(process.env.DATABASE_URL)
      const original = url.pathname.slice(1)
      const hash = createHash('sha256').update(`${url.host}/${original}`).digest('hex').slice(0, 24)
      const file = join(dir, `database-${hash}.json`)
      const id = crypto.randomUUID()
      const bytes = Buffer.from('legacy attachment')
      const key = checksum(bytes)
      await rootDB.transaction((tx) => store(tx, { id, name: 'legacy', mime: 'text/plain', bytes }))
      assert.equal((await sql`select storage from attachments where id=${id}`)[0].storage, 'postgres')
      await stageDatabase(copy)
      await sql`insert into blob_registry values(${'a'.repeat(64)},'s3','',now()-interval '8 days')`
      await assert.rejects(collectBlobs(), { code: '3D000' })
      assert.equal((await sql`select count(*)::int n from blob_registry where storage='s3'`)[0].n, 1)
      await sql`delete from blob_registry where storage='s3'`
      await sql`update attachments set storage='local' where id=${id}`
      await sql`delete from blob_registry where checksum=${key}`
      await writeFile(join(dir, key), 'corrupt')
      await writeFile(file, JSON.stringify({ active: copy, previous: original }))
      await writeFile(
        join(dir, 'backup.config'),
        await seal(JSON.stringify({ keep: 19 }), 'backup:configuration'),
      )
      await writeFile(join(dir, '.health.json'), JSON.stringify({ lastSuccess: 1234 }))
      await closeControl()
      await sql`drop schema lb_control cascade`
      await sql.end()
      const admin = postgres(process.env.TEST_DATABASE_URL, { max: 1 })
      url.pathname = '/' + copy
      const restored = postgres(url.href, { max: 1 })
      try {
        await admin`create database ${admin(copy)} template ${admin(original)}`
        assert.throws(() => launch('migrate'), { status: 1 })
        assert.equal(
          (await restored`select storage from attachments where id=${id}`)[0].storage,
          'local',
        )
        await writeFile(join(dir, key), bytes)
        launch('migrate')
        const [row] =
          await restored`select a.storage,b.data from attachments a join blob_registry b using(checksum,storage) where a.id=${id}`
        assert.equal(row.storage, 'postgres')
        assert.deepEqual(Buffer.from(row.data, 'base64'), bytes)
        assert.deepEqual(await readFile(join(dir, key)), bytes)
        await writeFile(file, JSON.stringify({ active: original }))
        await writeFile(join(dir, 'backup.config'), 'stale')
        assert.throws(() => launch('migrate', { LIFEBASE_WRAPPING_KEY: '1'.repeat(64) }), { status: 1 })
        await openControl(false)
        const initial = await refreshSelection()
        assert.equal(initial.active, copy)
        assert.equal((await configuration()).keep, 19)
        assert.equal(JSON.parse(await readControl('health')).lastSuccess, 1234)
        await assert.rejects(commitDatabase(original), /Maintenance role required/)
        assert.throws(() => switchTo('rollback', original), { status: 1 })
        await closeControl()
        switchTo('rollback', original)
        launch('migrate')
        await openControl(false)
        const rolledBack = await refreshSelection()
        assert.equal(rolledBack.active, original)
        assert.equal(rolledBack.previous, copy)
        assert.notEqual(rolledBack.epoch, initial.epoch)
        assert.equal(JSON.parse(await readControl('switch')).event, 'rollback')
        await stageDatabase(copy)
        await closeControl()
        await restored`insert into schema_migrations(version) values(9999)`
        assert.throws(() => switchTo('activate', copy), { status: 1 })
        await restored`delete from schema_migrations where version=9999`
        switchTo('activate', copy)
        await openControl(false)
        assert.equal((await refreshSelection()).active, copy)
        assert.equal(JSON.parse(await readControl('switch')).event, 'activated')
        assert.equal((await configuration()).keep, 19)
      } finally {
        await restored.end()
        await admin`drop database if exists ${admin(copy)} with (force)`
        await admin.end()
      }
    },
    {
      LIFEBASE_STORAGE: 'local',
      LIFEBASE_FILES_DIR: dir,
      LIFEBASE_BACKUPS_DIR: dir,
      LIFEBASE_SECRETS_DIR: dir,
      LIFEBASE_BACKUP_CONFIG_DIR: dir,
    },
  )
  console.log('Legacy pointer, settings, file conversion, deployment fence and offline recovery passed')
} finally {
  await rm(dir, { recursive: true, force: true })
}
