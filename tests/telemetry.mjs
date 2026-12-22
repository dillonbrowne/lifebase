import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parse } from 'yaml'

const { services } = parse(await readFile('deploy/observability/compose.yaml', 'utf8'))
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()
const network = 'lb-otel-' + process.pid
await mkdir('test-results', { recursive: true })
const dir = await mkdtemp(resolve('test-results', 'otel-'))
const sinks = `http://${network}-collector:4318`
const port = (n) => docker('port', network, n).split(':').at(-1)
const identity = randomBytes(32).toString('hex')
const wrapping = randomBytes(32).toString('hex')
const probe = async (name, options) => {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('OTEL_') && !k.startsWith('LIFEBASE_')),
  )
  const { stdout, stderr } = await promisify(execFile)(
    process.execPath,
    ['--import', 'tsx', 'tests/telemetry-probe.mjs'],
    {
      env: {
        ...env,
        BETTER_AUTH_SECRET: identity,
        LIFEBASE_WRAPPING_KEY: wrapping,
        LIFEBASE_LOG_REQUESTS: 'true',
        OTEL_SERVICE_NAME: name,
        OTEL_EXPORTER_OTLP_TIMEOUT: '1000',
        ...options,
      },
      timeout: 18000,
    },
  )
  assert(!/PRIVATE_CANARY/.test(stdout + stderr))
  assert(stdout.includes('"route":"/health"'))
}
let traffic = 0
const paths = new Set()
const server = createServer((req, res) => {
  traffic++
  paths.add(req.url)
  res.end()
}).listen(0, '127.0.0.1')
await once(server, 'listening')
const spare = server.address().port
await probe('disabled', {
  OTEL_SDK_DISABLED: 'true',
  OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${spare}`,
})
assert.equal(traffic, 0)
for (const signal of ['metrics', 'traces', 'logs']) {
  paths.clear()
  await probe(signal, {
    [`OTEL_EXPORTER_OTLP_${signal.toUpperCase()}_ENDPOINT`]: `http://127.0.0.1:${spare}/v1/${signal}`,
  })
  assert.deepEqual([...paths], [`/v1/${signal}`])
}
for (const entry of ['server', 'backup', 'worker']) {
  await assert.rejects(
    promisify(execFile)(process.execPath, ['--import', 'tsx', `apps/api/${entry}.ts`], {
      env: { PATH: process.env.PATH, DATABASE_URL: 'PRIVATE_CANARY_9321' },
    }),
    (err) =>
      err.code === 1 && err.stderr.includes('process.failed') && !err.stderr.includes('PRIVATE_CANARY'),
  )
}
await new Promise((resolve) => server.close(resolve))
await probe('disconnected', { OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${spare}` })
await probe('scrape', {
  OTEL_METRICS_EXPORTER: 'prometheus',
  OTEL_EXPORTER_PROMETHEUS_HOST: '127.0.0.1',
  OTEL_EXPORTER_PROMETHEUS_HOST: '127.0.0.1',
  OTEL_EXPORTER_PROMETHEUS_PORT: String(spare),
})
console.log('No disabled traffic; disconnected collector and Prometheus scrape passed')
docker('network', 'create', network)
try {
  docker(
    'run',
    '--name',
    network + '-collector',
    '-d',
    '--network',
    network,
    '--user',
    '0:0',
    '-v',
    `${dir}:/out`,
    '-v',
    `${resolve('tests/collector.yaml')}:/config.yaml:ro`,
    'otel/opentelemetry-collector-contrib:0.138.0',
    '--config=/config.yaml',
  )
  docker(
    'run',
    '--name',
    network,
    '-d',
    '--network',
    network,
    '-p',
    '127.0.0.1::4317',
    '-p',
    '127.0.0.1::4318',
    '-v',
    `${resolve('deploy/observability/config.alloy')}:/alloy/config.alloy:ro`,
    ...['METRICS', 'LOGS', 'TRACES'].flatMap((s) => ['-e', `${s}_ENDPOINT=${sinks}`]),
    services.alloy.image,
    'run',
    '/alloy/config.alloy',
  )
  const http = `http://127.0.0.1:${port('4318')}`
  for (let n = 0; n < 80; n++) {
    if (
      await fetch(http)
        .then(() => true)
        .catch(() => false)
    )
      break
    await delay(250)
  }
  for (const protocol of ['http/protobuf', 'grpc']) {
    const name = 'lifebase-' + protocol.replace('/', '-')
    await probe(name, {
      OTEL_EXPORTER_OTLP_ENDPOINT: protocol === 'grpc' ? `http://127.0.0.1:${port('4317')}` : http,
      OTEL_EXPORTER_OTLP_PROTOCOL: protocol,
      OTEL_EXPORTER_OTLP_TIMEOUT: '3000',
      LIFEBASE_INSTANCE_ID: `replica-${name}`,
    })
    const expected = [
      'resourceLogs',
      'resourceMetrics',
      'resourceSpans',
      'service.instance.id',
      `replica-${name}`,
      'lifebase.role',
      'lifebase.backup.publish.operations',
      'lifebase.backup.verify.operations',
      'lifebase.sync.auth_failures',
      'lifebase.cache.operations',
      'GET /health',
      '1234567890abcdef1234567890abcdef',
      'failure',
      'scheduled',
    ]
    // Alloy batches signals independently. The collector can also be in the
    // middle of writing a line when the first three signal names are visible.
    let missing = expected
    for (let n = 0; n < 60; n++) {
      const raw = await readFile(`${dir}/capture.json`, 'utf8').catch((err) => {
        if (err.code === 'ENOENT') return ''
        throw err
      })
      assert(!raw.includes('PRIVATE_CANARY'))
      const lines = raw
        .split('\n')
        .slice(0, -1)
        .filter((line) => line.includes(name))
      const text = lines.join('\n')
      missing = expected.filter((key) => !text.includes(key))
      if (
        !lines.some(
          (line) => line.includes('resourceLogs') && line.includes('1234567890abcdef1234567890abcdef'),
        )
      )
        missing.push('correlated log')
      if (!missing.length) break
      await delay(250)
    }
    assert.deepEqual(missing, [], `Missing ${missing.join(', ')} over ${protocol}`)
    console.log(
      `${protocol}: Alloy → Collector traces, metrics, correlated logs, backup outcomes, flush and canary passed`,
    )
  }
} catch (error) {
  for (const id of [network, network + '-collector'])
    execFileSync('docker', ['logs', '--tail', '10', id], { stdio: 'inherit' })
  throw error
} finally {
  docker('rm', '-f', network, network + '-collector')
  docker('network', 'rm', network)
  await rm(dir, { recursive: true, force: true })
}
