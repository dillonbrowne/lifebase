import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'
import postgres from 'postgres'
import { runtimeMembership } from '../packages/permissions/schema'

// Run only on a fresh loopback cluster. Even successful fixtures roll back all role DDL.
const url = new URL(process.env['TEST_DATABASE_URL'] ?? '')
assert(url.hostname === '127.0.0.1' && url.pathname.endsWith('_integration'))
const db = postgres(url.href, { max: 1, onnotice: () => {} })
const rollback = new Error('fixture complete')
const setup = new PgDialect().sqlToQuery(runtimeMembership).sql
try {
  assert.equal((await db`select 1 from pg_roles where rolname='lifebase_runtime'`).length, 0)
  for (const scenario of ['fresh', 'repair', 'prepared', 'denied', 'unsafe']) {
    const test = db.begin(async (tx) => {
      await tx`create role lb_migrator login`
      if (scenario === 'fresh' || scenario === 'repair') await tx`alter role lb_migrator createrole`
      if (scenario === 'prepared' || scenario === 'denied') {
        await tx`create role lifebase_runtime nologin noinherit`
        if (scenario === 'prepared') await tx`grant lifebase_runtime to lb_migrator`
        else await tx`grant lifebase_runtime to lb_migrator with set false`
      }
      if (scenario === 'unsafe') await tx`create role lifebase_runtime nologin bypassrls`
      await tx`set local session authorization lb_migrator`
      if (scenario === 'repair') await tx`create role lifebase_runtime nologin noinherit`
      await tx.unsafe(setup)
      await tx.unsafe(setup)
      await tx`create temporary table sample (id int)`
      await tx`alter table sample enable row level security`
      await tx`create policy scoped on sample using (id = 1)`
      await tx`insert into sample values (2)`
      await tx`grant select,insert,update,delete on sample to lifebase_runtime`
      await tx`set local role lifebase_runtime`
      await tx`insert into sample values (1)`
      assert.equal((await tx`update sample set id = 1 returning id`).length, 1)
      assert.equal((await tx`delete from sample returning id`).length, 1)
      assert.equal((await tx`select * from sample`).length, 0)
      throw rollback
    })
    if (scenario === 'denied') await assert.rejects(test, /Ask the database administrator/)
    else if (scenario === 'unsafe') await assert.rejects(test, /NOBYPASSRLS/)
    else await assert.rejects(test, (error) => error === rollback)
  }
  console.log(
    (await db`show server_version`)[0],
    'fresh, repair, prepared, denied, unsafe and scoped CRUD passed',
  )
} finally {
  await db.end()
}
