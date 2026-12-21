import postgres from 'postgres'
import { cpus, platform, arch } from 'node:os'
import assert from 'node:assert/strict'
const url = new URL(process.env.TEST_DATABASE_URL)
assert(url.pathname.endsWith('_integration'), 'Supply TEST_DATABASE_URL for a local test server')
const admin = postgres(url.href, { max: 1 })
const name = 'lifebase_bench_' + crypto.randomUUID().replaceAll('-', '')
await admin`create database ${admin(name)}`
url.pathname = '/' + name
process.env.DATABASE_URL = url.href
process.env.LIFEBASE_SAMPLE = 'false'
delete process.env.LIFEBASE_EMBED_URL
delete process.env.LIFEBASE_EMBED_PROVIDER
const { db, migrate, scoped, principal } = await import('../packages/db/index.ts')
try {
  await migrate()
  const sql = db.$client
  const { get, save } = await import('../packages/core/service.ts')
  const { find, indexBatch, disposeModel } = await import('../packages/ai/index.ts')
  await sql`insert into records(id,kind,value)
    select id, 'notes',jsonb_build_object('id',id,'kind','notes','title','Field log '||i,'body',
      case when i%5000=0 then 'Plane ticket and airfare for the Tokyo trip' else 'Project diary '||md5(i::text)||' weekly observations' end,
      'created','2026-01-01T00:00:00.000Z','updated','2026-01-01T00:00:00.000Z','doc',null,'tags','[]'::jsonb,'data','{}'::jsonb,
      'parent',null,'favorite',false,'trashed',false,'cover','','version',1,'links','[]'::jsonb)
      from (select gen_random_uuid() id,i from generate_series(1,100000) i)s`
  await sql`vacuum analyze records`
  const plan =
    await sql`explain (analyze,buffers) select id from records where value->>'trashed'='false' and
    ((value->>'title') % 'airfare' or (value->>'title') ilike '%airfare%' or
    ((value->>'body')||' '||(value->>'tags')||' '||(value->>'data')) ilike '%airfare%' or
    to_tsvector('simple',value->>'body') @@ websearch_to_tsquery('simple','airfare'))`
  console.log(plan.map((x) => x['QUERY PLAN']).join('\n'))
  for (let i = 0; i < 10; i++) await indexBatch()
  const ids = await sql`select id from records order by id limit 60`
  const { byIds } = await import('../packages/db/repository.ts')
  const wide = Array.from({ length: 66000 }, () => crypto.randomUUID())
  const lookup = performance.now()
  const found = await scoped(principal(), () => byIds([...wide, ...ids.map((x) => x.id), ids[0].id]))
  assert.equal(found.length, ids.length)
  console.log(
    '66,061 reference lookup, 60 visible matches, ms:',
    (performance.now() - lookup).toFixed(1),
  )
  console.log('100,000 notes; local pgvector; 120 embedded notes;', platform(), arch(), cpus()[0].model)
  const run = async (label, action) => {
    const times = []
    for (const { id } of ids) {
      const start = performance.now()
      await scoped(principal(), () => action(id))
      times.push(performance.now() - start)
    }
    times.sort((a, b) => a - b)
    console.log(label, `n=${times.length} p50=${times[29].toFixed(1)}ms p95=${times[56].toFixed(1)}ms`)
  }
  await run('Read', get)
  await run('Edit', (id) => save({ tags: ['reviewed'] }, 'benchmark', id))
  await run('Text', async () => assert((await find({ q: 'airfare', semantic: false })).length >= 20))
  await run('Warm hybrid', async () =>
    assert((await find({ q: 'airfare', semantic: true })).length >= 20),
  )
  if (process.env.TEST_CACHE_BENCHMARK === 'true') {
    const { cache } = await import('../packages/cache/index.ts')
    const { withValkey, until } = await import('../tests/valkey.mjs')
    const unique = async (id) => find({ q: `airfare ${id}`, semantic: true })
    const repeat = async () => assert((await find({ q: 'airfare', semantic: true })).length >= 20)
    await run('Disabled · unique', unique)
    cache.start('', undefined, { LIFEBASE_CACHE_MODE: 'memory' })
    try {
      await run('Memory · unique', unique)
      await repeat()
      await run('Memory · repeated', repeat)
      assert.equal((await cache.health()).memoryHits, 60)
    } finally {
      cache.close()
    }
    await withValkey(async ({ endpoint, pause, resume }) => {
      cache.start(endpoint)
      try {
        await until(async () => (await cache.health()).status === 'connected')
        await run('Cold · unique', unique)
        await repeat()
        await run('Valkey · repeated', repeat)
        const stats = await cache.health()
        console.log('Valkey benchmark', stats)
        assert(stats.hits >= 55 && stats.misses >= 55)
        pause()
        try {
          await until(async () => (await cache.health()).status === 'degraded')
          await run('Unavailable · repeated', repeat)
        } finally {
          resume()
        }
      } finally {
        cache.close()
      }
      cache.start(endpoint, undefined, { LIFEBASE_CACHE_MODE: 'hybrid' })
      try {
        await run('Hybrid · local model · unique', unique)
        await repeat()
        await run('Hybrid · local model · repeated', repeat)
        assert.equal((await cache.health()).memoryHits, 60)
      } finally {
        cache.close()
      }
    })
  }
  await disposeModel()
} finally {
  await db.$client.end()
  await admin`drop database ${admin(name)}`
  await admin.end()
}
