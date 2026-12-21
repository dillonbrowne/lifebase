import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { isolated } from './isolated.mjs'
import { until, withValkey } from './valkey.mjs'
import { cache } from '../packages/cache/index.ts'

let embeddings = 0,
  catalogs = 0
const provider = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  if (req.url === '/v1/embeddings') {
    embeddings++
    res.end(JSON.stringify({ data: [{ embedding: [1, 2, 3] }] }))
  } else {
    catalogs++
    res.end(JSON.stringify({ data: [{ id: 'PRIVATE_CANARY' }] }))
  }
})
provider.listen(0, '127.0.0.1')
await once(provider, 'listening')
const url = `http://127.0.0.1:${provider.address().port}/v1`
try {
  await withValkey(async ({ endpoint, cli, pause, resume }) => {
    await isolated(
      async ({ origin }) => {
        const login = await fetch(origin + '/api/login', {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ password: 'initial-secret' }),
        })
        const cookie = login.headers.get('set-cookie').split(';')[0]
        const api = async (path, data, method = data ? 'POST' : 'GET') => {
          const r = await fetch(origin + '/api/v1/' + path, {
            method,
            headers: { origin, cookie, 'content-type': 'application/json' },
            body: JSON.stringify(data),
          })
          assert.equal(r.status, 200, path)
          return r.json()
        }
        const query = { q: 'CacheFixture', semantic: true }
        const search = () => api('search', query)
        const health = async () => (await api('system-health')).cache
        assert.equal((await health()).status, 'disabled')
        await search()
        await search()
        assert.equal(embeddings, 2)
        cache.start(endpoint)
        await until(async () => (await cache.health()).status === 'connected')
        const note = await api('records', { kind: 'notes', title: query.q, body: 'Initial text' })
        assert((await search()).some((r) => r.id === note.id))
        await api('records/' + note.id, { version: note.version, body: 'Updated text' }, 'PATCH')
        assert((await search()).some((r) => r.id === note.id && r.excerpt === 'Updated text'))
        assert.equal(embeddings, 3)
        const key = cli('keys', 'lb:v1:*')
        assert.match(key, /^lb:v1:[a-f0-9]{64}$/)
        assert(Number(cli('ttl', key)) > 0 && Number(cli('ttl', key)) <= 300)
        cli('set', key, 'invalid')
        await search()
        assert.equal(embeddings, 4)
        const input = {
          provider: 'custom',
          purpose: 'embedding',
          url,
          model: 'fixture',
          apiKey: 'PRIVATE_CANARY',
        }
        for (const apiKey of [input.apiKey, input.apiKey, 'other']) {
          const list = await api('ai/providers/models', { ...input, apiKey })
          assert.equal(list[0].id, 'PRIVATE_CANARY')
        }
        assert.equal(catalogs, 2)
        for (const key of cli('keys', '*').split('\n')) {
          assert(!key.includes('PRIVATE_CANARY'))
          assert(!cli('get', key).includes('PRIVATE_CANARY'))
        }
        await api('ai/providers', input, 'PUT')
        await search()
        assert.equal(embeddings, 6, 'probe and new profile must bypass old entry')
        const { secret } = await api('keys', { label: 'cache reader', scope: 'read' })
        const bearer = () =>
          fetch(origin + '/api/v1/search', {
            method: 'POST',
            headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
            body: JSON.stringify(query),
          })
        assert.equal((await bearer()).status, 200)
        assert.equal((await bearer()).status, 200)
        const { hash } = (await api('keys')).find((k) => k.label === 'cache reader')
        await api('keys/' + hash, undefined, 'DELETE')
        assert.equal((await bearer()).status, 401)
        const stats = await health()
        assert(stats.hits >= 3 && stats.misses >= 5 && stats.bytes > 0 && stats.evicted === 0)
        console.log(
          'Encrypted Valkey hits, current records, provider rotation, isolation, TTL, corruption and live revocation passed',
          stats,
        )
        const prior = embeddings
        pause()
        try {
          const start = performance.now()
          assert((await search()).some((r) => r.id === note.id))
          assert(performance.now() - start < 2000)
          assert.equal(embeddings, prior + 1)
          assert.equal((await health()).status, 'degraded')
          assert.equal((await fetch(origin + '/ready')).status, 200)
        } finally {
          resume()
        }
        cli('client', 'kill', 'type', 'normal', 'skipme', 'yes')
        await until(async () => {
          await search()
          return (await cache.health()).status === 'connected'
        })
        const recovered = embeddings
        await search()
        assert.equal(embeddings, recovered)
        console.log('Stalled cache fallback, readiness, disconnect and automatic recovery passed')
      },
      { LIFEBASE_EMBED_URL: url, LIFEBASE_EMBED_MODEL: 'fixture' },
    )
  })
} finally {
  cache.close()
  provider.close()
}
