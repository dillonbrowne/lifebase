import { execFileSync } from 'node:child_process'
import { randomUUID, randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { moduleFor } from '../packages/module-sdk/library.ts'
import { recipeOf } from '../packages/contracts/features.ts'
import { library, objects as expectedObjects } from '../packages/core/catalog.ts'
import manifest from '../package.json' with { type: 'json' }
import './distribution.mjs'

const [image, previous] = process.argv.slice(2)
assert(image, 'Supply a local candidate image')
const project = 'lb-rehearsal-' + randomUUID().slice(0, 8)
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  POSTGRES_PASSWORD: randomBytes(20).toString('hex'),
  LIFEBASE_PASSWORD: randomBytes(20).toString('hex'),
  LIFEBASE_PASSWORD_LOGIN: previous ? '' : 'true',
  BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
  LIFEBASE_WRAPPING_KEY: randomBytes(32).toString('hex'),
  LIFEBASE_SAMPLE: 'true',
  LIFEBASE_SANDBOX: '/run/lifebase/code.sock',
  LIFEBASE_PORT: String(20000 + (process.pid % 20000)),
  LIFEBASE_IMAGE: previous || image,
  LIFEBASE_CACHE_PASSWORD: randomBytes(32).toString('hex'),
}
let caching = false
const origin = `http://${previous ? '127.0.0.1' : 'localhost'}:${env.LIFEBASE_PORT}`
// Older Compose supplied the published loopback URL to the previous binary.
if (previous) env.LIFEBASE_URL = origin
const compose = (...args) =>
  execFileSync(
    'docker',
    [
      'compose',
      '--env-file',
      '/dev/null',
      '-f',
      'dist/release/compose.yaml',
      ...(caching ? ['-f', 'dist/release/valkey.compose.yaml'] : []),
      '-p',
      project,
      '--profile',
      'code',
      ...args,
    ],
    { env, encoding: 'utf8', timeout: 180000 },
  ).trim()
const sql = (query) =>
  compose(
    'exec',
    '-T',
    'postgres',
    'psql',
    '-U',
    'postgres',
    '-d',
    env.LIFEBASE_DATABASE || 'lifebase',
    '-Atc',
    query,
  )
let cookie = ''
async function call(path, body, method = body ? 'POST' : 'GET') {
  const upload = body instanceof FormData
  const res = await fetch(origin + '/api/' + path, {
    method,
    headers: {
      cookie,
      origin,
      connection: 'close',
      ...(upload ? {} : { 'content-type': 'application/json' }),
    },
    body: upload ? body : JSON.stringify(body),
  })
  assert(res.ok, `${path}: ${res.status} ${res.ok ? '' : await res.text()}`)
  if (path === 'login') cookie = res.headers.get('set-cookie').split(';')[0]
  return res.json()
}
const api = (path, ...args) => call('v1/' + path, ...args)
async function clusterCheck(id, checkDevice, cursor) {
  // Reuse only this rehearsal's database and mount its old attachments for
  // conversion. The serving containers then get no persistent volume at all.
  const dir = mkdtempSync(join(tmpdir(), 'lb-cluster-'))
  const settings = join(dir, 'roles.env')
  const overlay = join(dir, 'network.yaml')
  writeFileSync(
    settings,
    [
      `DATABASE_URL=postgres://postgres:${env.POSTGRES_PASSWORD}@postgres/lifebase`,
      `LIFEBASE_URL=${origin}`,
      `BETTER_AUTH_SECRET=${env.BETTER_AUTH_SECRET}`,
      `LIFEBASE_PASSWORD=${env.LIFEBASE_PASSWORD}`,
      'LIFEBASE_PASSWORD_LOGIN=true',
      `LIFEBASE_WRAPPING_KEY=${env.LIFEBASE_WRAPPING_KEY}`,
      'LIFEBASE_STORAGE=postgres',
      'LIFEBASE_CACHE_MODE=off',
    ].join('\n'),
    { mode: 0o600 },
  )
  writeFileSync(overlay, `networks:\n  default: { external: true, name: ${project}_default }\n`)
  const cluster = (...args) =>
    execFileSync(
      'docker',
      [
        'compose',
        '--env-file',
        '/dev/null',
        '-p',
        project + '-cluster',
        '-f',
        'deploy/cluster.compose.yaml',
        '-f',
        'deploy/cluster-code.compose.yaml',
        '-f',
        overlay,
        ...args,
      ],
      { env: { ...env, LIFEBASE_CLUSTER_ENV: settings }, encoding: 'utf8', timeout: 180000 },
    )
  try {
    compose('stop', 'lifebase', 'sandbox')
    cluster('run', '--rm', '--no-deps', 'migrate')
    cluster(
      'run',
      '--rm',
      '--no-deps',
      '-e',
      'LIFEBASE_ROLE=maintenance',
      '-e',
      'LIFEBASE_MAINTENANCE=attachments',
      '-v',
      `${project}_attachments:/app/.lifebase/files:ro`,
      'migrate',
    )
    cluster('up', '-d', '--wait', '--wait-timeout', '120')
    for (let i = 0; i < 60; i++) {
      if (
        await fetch(origin + '/ready').then(
          (r) => r.ok,
          () => false,
        )
      )
        break
      await delay(500)
    }
    const health = await api('system-health')
    assert.equal(
      cluster(
        'exec',
        '-T',
        'api',
        'node',
        '-e',
        `require('node:net').connect(process.env.LIFEBASE_SANDBOX,function(){console.log('connected');this.end()})`,
      ).trim(),
      'connected',
    )
    assert.deepEqual(health.replicas, { apis: 2, workers: 1 })
    assert.equal(health.cache.status, 'disabled')
    assert.equal(await checkDevice(), cursor)
    assert.equal(
      await (
        await fetch(`${origin}/api/v1/files/${id}`, { headers: { cookie, connection: 'close' } })
      ).text(),
      'upgrade fixture',
    )
    assert.equal(sql("select count(*) from attachments where storage<>'postgres'"), '0')
    console.log(
      'Read-only Compose replicas, gateway, retained session, device cursor and converted attachments passed',
    )
  } finally {
    try {
      cluster('down', '-v', '--remove-orphans')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}
async function start(retainSession = false) {
  compose('up', '-d', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '120')
  for (const path of ['/health', '/ready', '/'])
    assert((await fetch(origin + path, { headers: { connection: 'close' } })).ok)
  if (!retainSession) await call('login', { password: env.LIFEBASE_PASSWORD })
  else assert((await api('workspace')).objects.length > 0, 'Original session lost during upgrade')
  assert.equal(compose('exec', '-T', 'lifebase', 'id', '-un'), 'node')
  const id = compose('ps', '-q', 'sandbox')
  assert.equal(
    execFileSync('docker', ['inspect', '-f', '{{.HostConfig.NetworkMode}}', id], {
      encoding: 'utf8',
    }).trim(),
    'none',
  )
  compose(
    'exec',
    '-T',
    'lifebase',
    'node',
    '-e',
    `const socket=require('node:net').connect(process.env.LIFEBASE_SANDBOX,()=>socket.end());socket.setTimeout(3000,()=>process.exit(1))`,
  )
}
const fingerprint = () =>
  sql(`select json_build_array(
  (select md5(jsonb_agg(jsonb_build_array(id,kind,value) order by id)::text) from records),
  (select md5(jsonb_agg(jsonb_build_array(seq,id,actor,event,snapshot) order by seq)::text) from revisions),
  (select md5(jsonb_agg(jsonb_build_array(id,name,mime,bytes,checksum) order by id)::text) from attachments),
  (select md5(jsonb_agg(jsonb_build_array(tenant,slug,value) order by tenant,slug)::text) from object_types),
  (select md5(jsonb_agg(m order by tenant,principal)::text) from members m)
)`)
try {
  await start()
  const file = new FormData()
  file.set('file', new File(['upgrade fixture'], 'fixture.txt'))
  const { id } = await api('files', file)
  const note = await api('records', {
    kind: 'notes',
    title: 'Release fixture',
    body: `[file](/api/v1/files/${id})`,
  })
  await api('records/' + note.id, { title: 'Updated release fixture', version: note.version }, 'PATCH')
  // Older release baselines start with core only. A clean candidate must supply the whole catalog.
  const deferred = []
  if (previous) {
    for (const kit of library) {
      const { objects } = await api('workspace')
      if (objects.some((d) => d.module?.id === kit.id)) continue
      // Older clients cannot parse nutrition (through RC3) or training
      // (through RC5). Install missing modules only on the candidate.
      if (kit.id === 'nutrition' || kit.id === 'training') {
        deferred.push(kit)
        continue
      }
      // Seed pre-RC3 servers with their strict, pre-recipe manifest format.
      // Clone first: the catalog is also the reference for post-upgrade checks.
      const legacy = structuredClone(moduleFor(kit, objects))
      for (const d of legacy.objects) delete d.recipe
      await api('modules', legacy)
    }
  }
  // Preserve real nutrition values through a backup drill and restart on
  // compatible baselines, including a correction with a revision history.
  if (!deferred.some((kit) => kit.id === 'nutrition')) {
    const ingredient = {
      ingredient: 'Oats',
      serving: 30,
      calories: 112,
      grams: 30,
      protein: 4,
      carbs: 19,
      fat: 2,
    }
    const meal = await api('records', {
      kind: 'food_log',
      title: 'Breakfast fixture',
      data: { date: '2026-12-24', ingredients: { rows: [ingredient] } },
    })
    await api(
      'records/' + meal.id,
      {
        version: meal.version,
        data: { ...meal.data, ingredients: { rows: [{ ...ingredient, grams: 45 }] } },
      },
      'PATCH',
    )
  }
  if (!deferred.some((kit) => kit.id === 'training')) {
    const set = {
      id: crypto.randomUUID(),
      movement: 'catalog:plank',
      exercise: 'Plank',
      block: 'Straight',
      group: 'A',
      role: 'Working',
      method: 'Time',
      seconds: 30,
      rest: 15,
    }
    const workout = await api('records', {
      kind: 'workouts',
      title: 'Timed fixture',
      data: { plan: { rows: [set] } },
    })
    const log = await api('modules/run', {
      action: 'workout',
      source: workout.id,
      version: workout.version,
      title: workout.title,
      date: '2026-12-26',
      request: crypto.randomUUID(),
    })
    const started = '2026-12-26T10:00:00.000Z'
    const at = '2026-12-26T10:00:35.000Z'
    await api(
      'records/' + log.id,
      {
        version: log.version,
        data: {
          ...log.data,
          status: 'Completed',
          started,
          finished: at,
          sets: { rows: [{ ...set, seconds: 35, result: 'Done', at }] },
        },
      },
      'PATCH',
    )
  }
  const credential = await api('sync', {
    kind: 'meetings',
    protocol: 'caldav',
    label: 'Upgrade fixture',
  })
  const checkDevice = async () => {
    const res = await fetch(origin + '/dav/calendars/meetings/', {
      method: 'PROPFIND',
      headers: {
        authorization:
          'Basic ' + Buffer.from(`${credential.id}:${credential.password}`).toString('base64'),
        connection: 'close',
      },
    })
    assert.equal(res.status, 207)
    return (await res.text()).match(/<d:sync-token>([^<]+)<\/d:sync-token>/)?.[1]
  }
  const cursor = await checkDevice()
  assert(cursor)
  const before = fingerprint()
  await api('backups', { action: 'create' })
  const {
    local: [snapshot],
  } = await api('backups')
  await api('backups', { action: 'verify', source: 'local', name: snapshot.name })
  console.log(
    `Verified pre-upgrade restore drill for ${snapshot.records} records, ${snapshot.revisions} revisions, ${snapshot.attachments} files and ${library.length - deferred.length} installed modules`,
  )
  compose('stop', 'lifebase', 'sandbox')
  env.LIFEBASE_IMAGE = image
  delete env.LIFEBASE_URL
  if (!previous) {
    caching = true
    compose('pull', '--quiet', 'valkey')
  }
  await start(true)
  assert.equal(sql('select legacy from authentication_settings'), previous ? 't' : 'f')
  assert.equal((await api('account/options')).password, true)
  const bookmark = await fetch(origin.replace('localhost', '127.0.0.1'), {
    headers: { accept: 'text/html' },
    redirect: 'manual',
  })
  assert.equal(bookmark.status, previous ? 200 : 302)
  if (!previous) assert.equal(bookmark.headers.get('location'), origin + '/')
  const alternate = previous ? origin.replace('127.0.0.1', 'localhost') : origin
  const navigation = await fetch(alternate + '/sign-in?next=studio', {
    headers: { accept: 'text/html' },
    redirect: 'manual',
  })
  assert.equal(navigation.status, previous ? 302 : 200)
  if (previous) assert.equal(navigation.headers.get('location'), origin + '/sign-in?next=studio')
  console.log('Verified Studio bookmarks and canonical local origin:', new URL(origin).hostname)
  compose(
    'exec',
    '-T',
    'lifebase',
    'sh',
    '-ec',
    `test "$(id -u)" = 1000
     grep -Eq '^NoNewPrivs:[[:space:]]+1$' /proc/self/status
     grep -Eq '^CapEff:[[:space:]]+0+$' /proc/self/status
     for tool in apk apt dpkg npm pnpm yarn; do
       if command -v "$tool"; then exit 1; fi
     done`,
  )
  const release = await api('release')
  assert.equal(release.version, manifest.version)
  if (process.env.GITHUB_SHA) assert.equal(release.revision, process.env.GITHUB_SHA.slice(0, 12))
  assert.equal(fingerprint(), before)
  for (const kit of deferred) {
    const { objects } = await api('workspace')
    assert(!objects.some((d) => d.module?.id === kit.id))
    await api('modules', moduleFor(kit, objects))
  }
  // Legacy definitions retain their original fields, but must resolve the same tools.
  const installed = (await api('workspace')).objects.filter((object) => object.enabled)
  assert.deepEqual(new Set(installed.map((object) => object.slug)), new Set(expectedObjects.keys()))
  const properties = (definition) => definition.fields.map((field) => [field.key, field.type])
  const tools = (definition) => recipeOf(definition).features.map((feature) => feature.type)
  for (const object of installed) {
    const expected = expectedObjects.get(object.slug)
    assert.deepEqual(tools(object), tools(expected), object.slug)
    if (!previous) {
      assert.deepEqual(properties(object), properties(expected), object.slug)
      assert.deepEqual(object.recipe, expected.recipe, object.slug)
    }
  }
  console.log(`Verified feature parity across ${installed.length} collections`)
  assert.equal(await checkDevice(), cursor)
  assert((await api('sync')).some((row) => row.id === credential.id && row.device))
  console.log('Existing device password and sync cursor survived upgrade')
  assert.equal(
    await (
      await fetch(`${origin}/api/v1/files/${id}`, { headers: { cookie, connection: 'close' } })
    ).text(),
    'upgrade fixture',
  )
  for (let n = 0; n < 45; n++) {
    if (sql('select count(*) from vector_cache') !== '0') break
    await delay(1000)
  }
  assert(Number(sql('select count(*) from vector_cache')) > 0, 'Native embedding model did not index')
  if (caching) {
    const query = { q: 'release fixture', semantic: true }
    await api('search', query)
    await api('search', query)
    const { cache } = await api('system-health')
    assert.equal(cache.status, 'connected')
    assert(cache.hits >= 1)
    compose('stop', 'valkey')
    assert((await fetch(origin + '/ready')).ok)
    assert((await api('search', query)).some((x) => x.id === note.id))
    assert.equal((await api('system-health')).cache.status, 'degraded')
    console.log('Packaged Valkey overlay, warm search and outage passed')
  } else assert.equal((await api('system-health')).cache.status, 'disabled')
  await api('records', { kind: 'notes', title: 'Only on candidate' })
  console.log('Candidate startup, persistence, permissions, integrity, sandbox, model and write passed')
  if (!previous) await clusterCheck(id, checkDevice, cursor)
  else {
    compose('stop', 'lifebase', 'sandbox')
    env.LIFEBASE_IMAGE = previous
    env.LIFEBASE_URL = origin
    compose(
      'run',
      '--rm',
      '--no-deps',
      'lifebase',
      'node',
      '--import',
      'tsx',
      'apps/api/backup.ts',
      'restore',
      snapshot.name,
      'ci_rollback',
    )
    env.LIFEBASE_DATABASE = 'ci_rollback'
    await start()
    assert.equal(fingerprint(), before)
    console.log('Rollback to previous image and restored database passed')
  }
} catch (error) {
  console.error(compose('logs', '--tail', '12', 'lifebase', 'sandbox'))
  throw error
} finally {
  compose('down', '-v', '--remove-orphans')
}
