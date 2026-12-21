import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolated } from './isolated.mjs'

// Each worker loads the selected database once, just as it does at cutover.
if (process.argv[2] === 'collect') {
  assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/lifebase_ui_[a-f0-9]{32}$/)
  assert.match(process.argv[3], /^lifebase_recovery_[a-f0-9]{32}$/)
  const { connection, migrate, rootDB } = await import('../packages/db/index.ts')
  assert.equal(new URL(connection).pathname, '/' + process.argv[3])
  const { store, collectBlobs } = await import('../packages/storage/index.ts')
  const { stageDatabase } = await import('../packages/db/selection.ts')
  const sql = rootDB.$client
  try {
    await migrate()
    for (const name of ['shared', 'orphan']) {
      const id = crypto.randomUUID()
      await rootDB.transaction((tx) =>
        store(tx, { id, name, mime: 'text/plain', bytes: Buffer.from(name) }),
      )
      await sql`delete from attachments where id=${id}`
    }
    await sql`update blob_registry set created=now()-interval '8 days'`
    assert.equal(await collectBlobs(), 1)
    assert.equal((await sql`select * from blob_registry`).length, 0)
    await rootDB.transaction((tx) =>
      store(tx, {
        id: crypto.randomUUID(),
        name: 'staged',
        mime: 'text/plain',
        bytes: Buffer.from('staged'),
      }),
    )
    await stageDatabase('lifebase_recovery_' + crypto.randomUUID().replaceAll('-', ''))
    await sql`insert into blob_registry values(${'a'.repeat(64)},'local','',now()-interval '8 days')`
    await assert.rejects(collectBlobs(), { code: '3D000' })
  } finally {
    await sql.end()
  }
} else {
  const dir = await mkdtemp(join(tmpdir(), 'lifebase-recovery-'))
  try {
    await isolated(
      async ({ sql }) => {
        const { rootDB } = await import('../packages/db/index.ts')
        const { store, attachmentBytes, checksum, collectBlobs } =
          await import('../packages/storage/index.ts')
        const { stageDatabase, commitDatabase, selection } = await import('../packages/db/selection.ts')
        const original = selection().active
        const copy = 'lifebase_recovery_' + crypto.randomUUID().replaceAll('-', '')
        const id = crypto.randomUUID()
        const bytes = Buffer.from('shared')
        await rootDB.transaction((tx) => store(tx, { id, name: 'shared', mime: 'text/plain', bytes }))
        await sql`create database ${sql(copy)}`
        try {
          await stageDatabase(copy)
          await commitDatabase(copy)
          execFileSync(process.execPath, ['--import', 'tsx', process.argv[1], 'collect', copy], {
            stdio: 'inherit',
          })
          await commitDatabase(original)
          assert.equal(selection().active, original)
          assert.deepEqual(Buffer.from(await attachmentBytes(id)), bytes)
          await assert.rejects(access(join(dir, checksum(Buffer.from('orphan')))), { code: 'ENOENT' })
          const staged = checksum(Buffer.from('staged'))
          await sql`insert into blob_registry values(${staged},'local','',now()-interval '8 days')`
          assert.equal(await collectBlobs(), 0)
          await access(join(dir, staged))
          console.log('Recovery: cleanup failed closed, removed an orphan and preserved rollback bytes')
        } finally {
          await sql`drop database ${sql(copy)}`
        }
      },
      { LIFEBASE_STORAGE: 'local', LIFEBASE_FILES_DIR: dir, LIFEBASE_BACKUP_CONFIG_DIR: dir },
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
