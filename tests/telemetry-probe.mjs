import assert from 'node:assert/strict'
import { openControl, closeControl } from '../packages/db/cluster.ts'
import { shutdownTelemetry } from '../packages/observability/bootstrap.ts'
import { observe, traceHeaders } from '../packages/observability/index.ts'
import { cache } from '../packages/cache/index.ts'
import { aiModels } from '../packages/contracts/ai.ts'
const database = new URL(process.env.DATABASE_URL)
assert(['localhost', '127.0.0.1'].includes(database.hostname))
assert.match(database.pathname, /^\/ci_[a-f0-9]{32}_integration$/)
const bind = await openControl()
await bind()
const { default: app } = await import('../apps/api/app.ts')
const secret = `PRIVATE_CANARY_${crypto.randomUUID()}`
const headers = {
  authorization: 'Bearer ' + secret,
  cookie: 'lb=' + secret,
  'x-request-id': secret,
  traceparent: '00-1234567890abcdef1234567890abcdef-1234567890abcdef-01',
  baggage: `private=${secret}`,
}
try {
  cache.start(`invalid://${secret}`)
  await cache.remember('catalog', { tenant: secret, id: secret }, [secret], aiModels, async () => [])
  await cache.health()
  const response = await app.request(`http://localhost/health?query=${secret}`, { headers })
  assert.equal(response.status, 200)
  assert.notEqual(response.headers.get('x-request-id'), secret)
  await app.request(`http://localhost/${secret}`, { headers })
  const denied = await app.request(`http://localhost/dav/calendars/${secret}/`, { headers })
  assert.equal(denied.status, 401)
  await observe(
    'backup',
    () =>
      observe(
        'backup.publish',
        async () => {
          const headers = traceHeaders()
          if (process.env.OTEL_TRACES_EXPORTER === 'otlp') {
            assert.deepEqual(Object.keys(headers), ['traceparent'])
            assert.match(headers.traceparent, /^00-[a-f0-9]{32}-[a-f0-9]{16}-01$/)
          } else assert.deepEqual(headers, {})
        },
        { destination: 'local' },
      ),
    {
      trigger: 'scheduled',
    },
  )
  await assert.rejects(
    observe(
      'backup.verify',
      async () => {
        throw Error(secret)
      },
      { destination: 's3' },
    ),
  )
  if (process.env.OTEL_METRICS_EXPORTER === 'prometheus') {
    const text = await (
      await fetch(`http://127.0.0.1:${process.env.OTEL_EXPORTER_PROMETHEUS_PORT}/metrics`)
    ).text()
    assert.match(text, /lifebase_backup_verify_operations/)
    assert.match(text, /lifebase_sync_auth_failures/)
    assert.match(text, /lifebase_cache_operations/)
    assert(!text.includes(secret))
  }
} finally {
  cache.close()
  await closeControl()
  await shutdownTelemetry()
}
