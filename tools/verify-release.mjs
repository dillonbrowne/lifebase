import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import manifest from '../package.json' with { type: 'json' }

const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit' })
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()
const containers = []
const start = (port, image, ...args) => {
  const id = docker('run', '--rm', '-d', '-p', `127.0.0.1::${port}`, ...args, image)
  containers.push(id)
  return docker('port', id, String(port)).split(':').at(-1)
}
const previous = process.env.PREVIOUS_IMAGE
assert(previous, 'Set PREVIOUS_IMAGE to the previous release image for the mandatory upgrade drill')
docker('image', 'inspect', '--format', '{{.Id}}', previous)
for (const key of Object.keys(process.env))
  if (/^(OTEL_|LIFEBASE_|OPENAI_|OPENROUTER_|AWS_|BETTER_AUTH_|DATABASE_URL)/.test(key))
    delete process.env[key]
for (const task of [
  'check',
  'lint',
  'format:check',
  'release:notes',
  'test:unit',
  'site:build',
  'site:test',
  'build',
  'client:check',
  'test:components',
  'test:telemetry',
  'test:scale',
  'test:relationships',
])
  run('pnpm', task)
try {
  const pg = start(
    5432,
    'pgvector/pgvector:pg17@sha256:5b07d56d9dff59b4dcfa6bb385f1870c9c4a2f30389bab4444e8d361e0739061',
    '-e',
    'POSTGRES_DB=ci_integration',
    '-e',
    'POSTGRES_PASSWORD=ci',
  )
  const secret = randomBytes(16).toString('hex')
  const s3 = start(
    9000,
    'rustfs/rustfs:1.0.7@sha256:69bd3c4d8d79b74723bfd68c9fbd9085155d4d4b44a5a136d87502f3075cc68c',
    '-e',
    'RUSTFS_ACCESS_KEY=releaseCI',
    '-e',
    `RUSTFS_SECRET_KEY=${secret}`,
  )
  Object.assign(process.env, {
    TEST_DATABASE_URL: `postgres://postgres:ci@127.0.0.1:${pg}/ci_integration`,
    TEST_PG_CONTAINER: containers[0],
    TEST_S3_ENDPOINT: `http://127.0.0.1:${s3}`,
    TEST_S3_ACCESS: 'releaseCI',
    TEST_S3_SECRET: secret,
  })
  for (let i = 0; i < 100; i++) {
    try {
      docker(
        'exec',
        containers[0],
        'pg_isready',
        '-h',
        '127.0.0.1',
        '-U',
        'postgres',
        '-d',
        'ci_integration',
      )
      if ((await fetch(process.env.TEST_S3_ENDPOINT + '/health/ready')).ok) break
    } catch {
      /* The disposable services are starting. */
    }
    if (i === 99) throw Error('Fixture startup timeout')
    await delay(300)
  }
  for (const suite of [
    'integration',
    'cache',
    'replicas',
    'passwordless',
    'modules',
    'dav',
    'productivity',
    'a11y',
    'browser',
    'permissions',
    'feedback',
    'browsers',
    'backups',
    'performance',
  ])
    run(process.execPath, 'tools/ci-suite.mjs', suite)
} finally {
  if (containers.length) docker('rm', '-f', ...containers)
}
const candidate = `lifebase:rehearsal-${process.pid}`
run('docker', 'build', '--build-arg', `VERSION=${manifest.version}`, '-t', candidate, '.')
run('node', '--import', 'tsx', 'tools/image-check.mjs', candidate)
run('node', '--import', 'tsx', 'tools/image-check.mjs', candidate, previous)
