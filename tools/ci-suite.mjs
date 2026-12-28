import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import postgres from 'postgres'
import { S3Client, CreateBucketCommand } from '@aws-sdk/client-s3'

const suite = process.argv[2]
const env = { ...process.env }
for (const key of Object.keys(env))
  if (/^(LIFEBASE_|OPENAI_|OPENROUTER_|AWS_|BETTER_AUTH_|DATABASE_URL)/.test(key)) delete env[key]
const admin = new URL(env.TEST_DATABASE_URL)
assert(admin.pathname.endsWith('_integration') && ['localhost', '127.0.0.1'].includes(admin.hostname))
const db = postgres(admin.href, { max: 1 })
const recovery = ['backups', 'replicas'].includes(suite)
const database = `ci_${crypto.randomUUID().replaceAll('-', '')}_${recovery ? 'backup' : 'integration'}`
const dir = await mkdtemp(join(tmpdir(), 'lb-'))
await mkdir('test-results', { recursive: true })
const children = []
function start(script) {
  const child = spawn(process.execPath, ['--import', 'tsx', script], { env, stdio: 'inherit' })
  children.push(child)
  return child
}
async function ready(child, check) {
  for (let i = 0; i < 300; i++) {
    if (child.exitCode !== null || child.signalCode) break
    if (await check().catch(() => false)) return
    await delay(200)
  }
  throw Error('Fixture did not start')
}
async function run(name) {
  const child = spawn('pnpm', [`test:${name}`], { env, stdio: 'inherit' })
  assert.equal((await once(child, 'exit'))[0], 0, name)
}
try {
  await db`create database ${db(database)}`
  admin.pathname = '/' + database
  Object.assign(env, {
    DATABASE_URL: admin.href,
    TEST_DATABASE_URL: admin.href,
    LIFEBASE_SAMPLE: 'true',
    LIFEBASE_PASSWORD_LOGIN: 'true',
    LIFEBASE_UPDATE_CHECK: 'false',
    LIFEBASE_STORAGE: 'postgres',
    LIFEBASE_SECRETS_DIR: join(dir, 'secrets'),
    LIFEBASE_FILES_DIR: join(dir, 'files'),
    LIFEBASE_BACKUP_CONFIG_DIR: join(dir, 'config'),
    LIFEBASE_BACKUPS_DIR: suite === 'replicas' ? '' : join(dir, 'backups'),
  })
  if (['integration', 'productivity', 'replicas'].includes(suite)) {
    env.LIFEBASE_SANDBOX = join(dir, 'q.sock')
    await ready(start('apps/sandbox/runner.mjs'), async () =>
      (await stat(env.LIFEBASE_SANDBOX)).isSocket(),
    )
  }
  if (suite === 'integration' || suite === 'productivity') {
    env.ACCOUNT_BROWSER = 'true'
    await run(suite)
  } else if (
    ['modules', 'dav', 'passwordless', 'performance', 'cache', 'telemetry', 'phone'].includes(suite)
  ) {
    if (suite === 'performance') env.TEST_CACHE_BENCHMARK = 'true'
    await run(suite)
  } else {
    assert(
      ['backups', 'replicas', 'browser', 'permissions', 'a11y', 'feedback', 'browsers'].includes(suite),
    )
    if (recovery) {
      // Use the matching client binaries in the throwaway database container.
      // Transfer only custom-format archive bytes through stdin/stdout.
      if (env.TEST_PG_CONTAINER) {
        assert.match(env.TEST_PG_CONTAINER, /^[a-f0-9]{12,64}$/)
        env.PATH = dir + ':' + env.PATH
        for (const tool of ['pg_dump', 'pg_restore']) {
          await writeFile(
            join(dir, tool),
            `#!/bin/sh
set -eu
if [ "$1" = --file ]; then
  exec docker exec -i "$TEST_PG_CONTAINER" pg_restore --file /dev/null < "$3"
fi
db=\${3##*/}
case "$db" in ci_*_backup|lifebase_verify_*|lifebase_recovery_*) ;; *) exit 2;; esac
if [ "${tool}" = pg_dump ]; then
  exec docker exec "$TEST_PG_CONTAINER" pg_dump -U postgres -d "$db" --snapshot "$5" -Fc --exclude-schema=lb_control > "$8"
fi
exec docker exec -i "$TEST_PG_CONTAINER" pg_restore -U postgres -d "$db" --exit-on-error --no-owner --no-privileges < "$7"
`,
            { mode: 0o700 },
          )
        }
      }
      assert.equal(new URL(env.TEST_S3_ENDPOINT).hostname, '127.0.0.1')
      env.TEST_S3_BUCKET = database.replaceAll('_', '-')
      if (suite === 'backups')
        Object.assign(env, {
          LIFEBASE_STORAGE: 's3',
          LIFEBASE_S3_BUCKET: env.TEST_S3_BUCKET,
          LIFEBASE_S3_ENDPOINT: env.TEST_S3_ENDPOINT,
          AWS_ACCESS_KEY_ID: env.TEST_S3_ACCESS,
          AWS_SECRET_ACCESS_KEY: env.TEST_S3_SECRET,
        })
      const client = new S3Client({
        endpoint: env.TEST_S3_ENDPOINT,
        region: 'us-east-1',
        forcePathStyle: true,
        credentials: { accessKeyId: env.TEST_S3_ACCESS, secretAccessKey: env.TEST_S3_SECRET },
      })
      try {
        await client.send(new CreateBucketCommand({ Bucket: env.TEST_S3_BUCKET }))
      } finally {
        client.destroy()
      }
    }
    const listener = createServer().listen(0, '127.0.0.1')
    await once(listener, 'listening')
    env.PORT = String(listener.address().port)
    env.LIFEBASE_TEST_URL = `http://localhost:${env.PORT}`
    env.LIFEBASE_BROWSER_TELEMETRY = String(suite === 'feedback')
    await new Promise((resolve) => listener.close(resolve))
    if (suite !== 'replicas')
      await ready(
        start('apps/api/server.ts'),
        async () => (await fetch(env.LIFEBASE_TEST_URL + '/ready')).ok,
      )
    await run(suite)
  }
} finally {
  let serverExit = 0
  for (const child of children) {
    if (child.exitCode === null && !child.signalCode) {
      const exit = once(child, 'exit')
      child.kill('SIGTERM')
      const [code] = await exit
      if (child.spawnargs.includes('apps/api/server.ts')) serverExit = code
    }
  }
  await db`drop database if exists ${db(database)} with (force)`
  await db.end()
  await rm(dir, { recursive: true, force: true })
  assert.equal(serverExit, 0, 'graceful shutdown')
}
