import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { connect, createServer as createProxy } from 'node:net'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import postgres from 'postgres'
import { withValkey } from './valkey.mjs'
import { mailbox } from './recovery.mjs'
import { child, decode, encode, field, node as n, tag as t } from '../packages/core/exchange/wbxml.ts'
import { exchangeAddress } from '../packages/contracts/sync.ts'
import { routine } from '../packages/module-sdk/training.ts'
import { rowsOf } from '../packages/contracts/training.ts'

const env = process.env
const url = new URL(env.TEST_DATABASE_URL)
assert(
  url.href === env.DATABASE_URL &&
    /^\/ci_[a-f0-9]{32}_backup$/.test(url.pathname) &&
    ['localhost', '127.0.0.1'].includes(url.hostname),
)
const db = postgres(url.href, { max: 2 })
const origin = env.LIFEBASE_TEST_URL
const secret = () => randomBytes(32).toString('hex')
const nodes = new Set()
const mail = await mailbox()
let embeddings = 0,
  hold = false
const provider = createServer((req, res) => {
  embeddings++
  if (hold) return
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify({ data: [{ embedding: [1, 2, 3] }] }))
}).listen(0, '127.0.0.1')
await once(provider, 'listening')
const settings = {
  ...env,
  LIFEBASE_URL: origin,
  LIFEBASE_SMTP_URL: mail.url,
  LIFEBASE_WRAPPING_KEY: secret(),
  BETTER_AUTH_SECRET: secret(),
  LIFEBASE_PASSWORD: secret(),
  LIFEBASE_PASSWORD_LOGIN: 'true',
  LIFEBASE_STORAGE: 'postgres',
  LIFEBASE_SAMPLE: 'false',
  LIFEBASE_EMBED_URL: `http://127.0.0.1:${provider.address().port}/v1`,
  LIFEBASE_EMBED_MODEL: 'fixture',
  LIFEBASE_CACHE_KEY: secret(),
}
function launch(role, extra = {}) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'apps/api/server.ts'], {
    env: { ...settings, LIFEBASE_ROLE: role, ...extra },
    stdio: 'inherit',
  })
  nodes.add(child)
  child.once('exit', () => nodes.delete(child))
  return child
}
async function onceOnly(role, extra = {}, code = 0) {
  const [result] = await once(launch(role, extra), 'exit')
  assert.equal(result, code, role)
}
async function stop(child, signal = 'SIGTERM') {
  if (!nodes.has(child)) return
  const exiting = once(child, 'exit')
  child.kill(signal)
  const [code] = await exiting
  if (signal === 'SIGTERM') assert.equal(code, 0)
}
async function until(check) {
  for (let i = 0; i < 600; i++) {
    if (await check()) return
    await delay(100)
  }
  throw Error('Replica fixture timed out')
}
async function start(role = 'api', extra = {}) {
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const port = listener.address().port
  await new Promise((resolve) => listener.close(resolve))
  const child = launch(role, { PORT: String(port), ...extra })
  const base = `http://127.0.0.1:${port}`
  await until(async () => {
    assert(nodes.has(child), role + ' exited during startup')
    return fetch(base + '/ready').then(
      (r) => r.ok,
      () => false,
    )
  })
  return { child, base }
}
let cookie = ''
async function login(node) {
  const res = await fetch(node.base + '/api/login', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ password: settings.LIFEBASE_PASSWORD }),
  })
  assert.equal(res.status, 200)
  cookie = res.headers.get('set-cookie').split(';')[0]
}
async function api(node, path, data, method = data ? 'POST' : 'GET', credential, expected = 200) {
  const upload = data instanceof FormData
  const res = await fetch(node.base + '/api/v1/' + path, {
    method,
    headers: {
      origin,
      ...(credential ? { authorization: 'Bearer ' + credential } : { cookie }),
      ...(!upload && { 'content-type': 'application/json' }),
    },
    body: upload ? data : JSON.stringify(data),
  })
  const text = await res.text()
  assert.equal(res.status, expected, `${path}: ${res.status} ${res.ok ? '' : text.slice(0, 120)}`)
  return path.startsWith('files/') ? text : JSON.parse(text)
}
async function load(pods, path) {
  const times = []
  const begin = performance.now()
  await Promise.all(
    [0, 1].map(async (i) => {
      for (let j = 0; j < 50; j++) {
        const t = performance.now()
        await api(pods[(j + i) % pods.length], path)
        times.push(performance.now() - t)
      }
    }),
  )
  times.sort((a, b) => a - b)
  const elapsed = performance.now() - begin
  const [connections] =
    await db`select count(*) as total from pg_stat_activity where datname=current_database()`
  const health = await Promise.all(pods.map((p) => api(p, 'system-health')))
  const rss = Math.round(health.reduce((n, x) => n + x.memory, 0) / 1048576)
  console.log(
    `${pods.length} API replicas, 100 reads: ${(100000 / elapsed).toFixed(1)} req/s; p50=${times[49].toFixed(1)} p95=${times[94].toFixed(1)} p99=${times[98].toFixed(1)} ms; connections=${connections.total}; total RSS=${rss} MiB`,
  )
}
let candidate
try {
  await Promise.all([onceOnly('migrate'), onceOnly('migrate')])
  await onceOnly('api', { LIFEBASE_SSO_ONLY: 'true' }, 1)
  // Simulate a prior installation whose storage volume is then detached.
  const legacy = await start('all')
  await login(legacy)
  assert.deepEqual((await api(legacy, 'system-health')).replicas, { apis: 1, workers: 1 })
  await onceOnly('maintenance', { LIFEBASE_MAINTENANCE: 'attachments' }, 1)
  const peerApi = await start('api')
  assert.deepEqual((await api(peerApi, 'system-health')).replicas, { apis: 2, workers: 1 })
  const upload = new FormData()
  upload.set('file', new File(['persistent bytes'], 'test.txt'))
  const { id } = await api(legacy, 'files', upload)
  assert.equal(await api(peerApi, 'files/' + id), 'persistent bytes')
  await stop(peerApi.child)
  const [{ checksum }] = await db`select checksum from attachments where id=${id}`
  await stop(legacy.child)
  await db`update attachments set storage='local' where id=${id}`
  await db`delete from blob_registry where checksum=${checksum}`
  await mkdir(env.LIFEBASE_FILES_DIR, { recursive: true })
  await writeFile(join(env.LIFEBASE_FILES_DIR, checksum), 'persistent bytes')
  await onceOnly('maintenance', { LIFEBASE_MAINTENANCE: 'attachments' })
  await onceOnly('maintenance', { LIFEBASE_MAINTENANCE: 'attachments' })
  settings.LIFEBASE_FILES_DIR = '/dev/null/files'
  settings.LIFEBASE_SECRETS_DIR = '/dev/null/secrets'
  settings.LIFEBASE_BACKUP_CONFIG_DIR = '/dev/null/config'
  await withValkey(async ({ endpoint, cli, pause, resume }) => {
    settings.LIFEBASE_CACHE_MODE = 'hybrid'
    settings.LIFEBASE_CACHE_URL = endpoint
    const pods = [await start()]
    const a = pods[0]
    assert.equal(await api(a, 'files/' + id), 'persistent bytes')
    const note = await api(a, 'records', { kind: 'notes', title: 'scale', body: 'original' })
    const path = 'records/' + note.id
    for (const size of [1, 2, 3, 5]) {
      pods.push(...(await Promise.all(Array.from({ length: size - pods.length }, () => start()))))
      await load(pods, path)
    }
    const [b, c, d, e] = pods.slice(1)
    assert.equal((await api(e, 'system-health')).replicas.apis, 5)
    const plan = rowsOf(routine('Plank'))
    const workout = await api(a, 'records', { kind: 'workouts', title: 'Core', data: { plan } })
    const date = '2026-12-26'
    const occurrence = await api(b, 'records', {
      kind: 'training_schedule',
      title: workout.title,
      data: { date, plan, status: 'Scheduled', workout: [workout.id], source_version: workout.version },
    })
    const starts = await Promise.all(
      pods.map((p) =>
        api(p, 'modules/run', {
          action: 'training_date',
          source: occurrence.id,
          version: occurrence.version,
          date,
          title: workout.title,
          request: crypto.randomUUID(),
        }),
      ),
    )
    assert.equal(new Set(starts.map((x) => x.id)).size, 1)
    const session = starts[0]
    const sessionPath = `records/${session.id}`
    const started = `${date}T12:00:00.000Z`
    const active = { version: session.version, data: { ...session.data, status: 'Active', started } }
    const running = await api(c, sessionPath, active, 'PATCH')
    await api(d, sessionPath, active, 'PATCH', undefined, 409)
    const finished = `${date}T12:00:40.000Z`
    const sets = structuredClone(plan)
    Object.assign(sets.rows[0], { seconds: 40, result: 'Done', at: finished })
    const completed = await api(
      e,
      sessionPath,
      { version: running.version, data: { ...running.data, sets, status: 'Completed', finished } },
      'PATCH',
    )
    assert.deepEqual(completed.data.plan, plan)
    assert.deepEqual((await api(a, sessionPath)).data.sets, sets)
    console.log(
      'Five concurrent scheduled starts produced one session; stale update rejected across replicas',
    )
    await api(a, path, { version: note.version, body: 'updated' }, 'PATCH')
    assert.equal((await api(c, path)).body, 'updated')
    const file = await api(c, 'files', upload)
    assert.equal(await api(e, 'files/' + file.id), 'persistent bytes')
    const { secret: token } = await api(a, 'keys', { scope: 'read', label: 'reader' })
    const key = (await api(d, 'keys')).find((x) => x.label === 'reader')
    assert.equal((await api(e, path, undefined, 'GET', token)).body, 'updated')
    await api(
      b,
      'keys/' + key.id,
      {
        permissions: {
          policy: { objects: [{ kind: 'notes', allow: ['records.read'], readFields: ['$title'] }] },
        },
      },
      'PATCH',
    )
    assert.equal((await api(d, path, undefined, 'GET', token)).body, '')
    await api(b, 'keys/' + key.hash, undefined, 'DELETE')
    await api(d, path, undefined, 'GET', token, 401)
    const program = await api(a, 'keys', {
      label: 'distributed-code',
      scope: 'custom',
      permissions: {
        interfaces: ['code'],
        policy: {
          global: ['mcp.code'],
          objects: [{ kind: 'notes', allow: ['records.create', 'records.read', 'schema.read'] }],
        },
      },
    })
    const execute = async (node, code) => {
      const response = await fetch(node.base + '/api/v1/mcp', {
        method: 'POST',
        headers: {
          origin,
          authorization: 'Bearer ' + program.secret,
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'execute', arguments: { code } },
        }),
      })
      assert.equal(response.status, 200)
      return (await response.json()).result
    }
    // Hold the workspace write fence to keep all three sandboxes in flight.
    const attempts = await db.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(27414811)`
      const pending = [a, b, c].map((p) =>
        execute(p, `async()=>lifebase.records.create({record:{kind:"notes",title:"interrupted"}})`),
      )
      await until(
        async () =>
          Number(
            (
              await db`select count(*) n from pg_locks where database=(select oid from pg_database where datname=current_database()) and locktype='advisory' and classid between 27414860 and 27414862 and granted`
            )[0].n,
          ) === 3,
      )
      assert.match((await execute(d, 'async()=>true')).content[0].text, /Too many executions/)
      const grant = (await api(e, 'keys')).find((x) => x.label === 'distributed-code')
      await api(e, 'keys/' + grant.id, { suspended: true }, 'PATCH')
      return { pending }
    })
    for (const result of await Promise.all(attempts.pending)) assert.equal(result.isError, true)
    assert.equal((await db`select id from records where value->>'title'='interrupted'`).length, 0)
    console.log('Distributed Code Mode limits and in-flight revocation passed')
    // Five replicas handle an agent's first changes together. One takes the snapshot before any of them.
    const { secret: rogue } = await api(a, 'keys', { scope: 'write', label: 'rogue' })
    const wrecked = await Promise.all(
      pods.map((p, i) => api(p, 'records', { kind: 'notes', title: 'before ' + i })),
    )
    await Promise.all(
      wrecked.map((r, i) => api(pods[i], 'records/' + r.id, { title: 'rogue' }, 'PATCH', rogue)),
    )
    const snapshots = async () => (await api(e, 'snapshots')).snapshots
    const [taken, ...duplicates] = (await snapshots()).filter((s) => s.label === 'rogue')
    assert(taken && !duplicates.length)
    const { digest, revert } = await api(b, `snapshots/${taken.id}/preview`, { agent: taken.agent })
    assert.equal(revert, wrecked.length)
    const rollback = (p) =>
      api(p, `snapshots/${taken.id}/rollback`, { agent: taken.agent, digest, settings: false })
    // Kill the replica that is rolling back while it waits for its last page. Nothing may change.
    const doomed = await start()
    const interrupted = await db.begin(async (tx) => {
      await tx`select id from records where id=${wrecked[0].id} for update`
      const pending = rollback(doomed).then(
        () => 'finished',
        () => 'lost',
      )
      await until(
        async () =>
          (
            await db`select 1 from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query like '%with incoming%'`
          ).length,
      )
      await stop(doomed.child, 'SIGKILL')
      return { pending }
    })
    assert.equal(await interrupted.pending, 'lost')
    const titles = () => Promise.all(wrecked.map(async (r) => (await api(c, 'records/' + r.id)).title))
    assert((await titles()).every((title) => title === 'rogue'))
    assert(!(await snapshots()).some((s) => s.reason === 'rollback'))
    // Another replica applies the same preview.
    assert.equal((await rollback(d)).revert, wrecked.length)
    assert((await titles()).every((title, i) => title === 'before ' + i))
    console.log('One snapshot across replicas, interrupted rollback and retry elsewhere passed')
    const grant = await api(b, 'sync', { kind: 'meetings', protocol: 'caldav', label: 'Phone' })
    const phone = await api(a, 'sync', {
      kind: 'notes',
      protocol: 'exchange',
      label: 'Unified',
      services: [{ service: 'Notes', kind: 'notes', write: true, trash: false }],
    })
    async function exchange(p, key, commands = [], status = 200) {
      const res = await fetch(
        p.base + '/Microsoft-Server-ActiveSync?Cmd=Sync&DeviceId=DEVICE1&DeviceType=iPhone',
        {
          method: 'POST',
          headers: {
            authorization:
              'Basic ' +
              Buffer.from(exchangeAddress(phone.id, phone.url) + ':' + phone.password).toString(
                'base64',
              ),
          },
          body: encode(
            n(t.Sync, [
              n(t.Collections, [n(t.Collection, [n(t.Key, key), n(t.CollectionId, 10), ...commands])]),
            ]),
          ),
        },
      )
      assert.equal(res.status, status)
      if (status === 200)
        return child(child(decode(new Uint8Array(await res.arrayBuffer())), t.Collections), t.Collection)
    }
    const syncKey = field(await exchange(a, 0), t.Key)
    const write = [
      n(t.Commands, [
        n(t.Add, [
          n(t.ClientId, 'new1'),
          n(t.ApplicationData, [n(t.NoteSubject, 'Cross replica note')]),
        ]),
      ]),
    ]
    const [first, second] = await Promise.all([exchange(b, syncKey, write), exchange(e, syncKey, write)])
    assert.deepEqual(first, second)
    assert.equal((await db`select id from records where value->>'title'='Cross replica note'`).length, 1)
    await api(c, 'sync/devices', {
      action: 'mappings',
      id: phone.id,
      revision: 0,
      mappings: [
        { kind: 'notes', service: 'Notes', folderId: '10', name: 'Titles', fields: {} },
        { kind: 'notes', service: 'Notes', name: 'Other', fields: { body: '$body' } },
      ],
    })
    assert.equal(field(await exchange(e, field(first, t.Key), write), t.Status), '3')
    const readOnly = field(await exchange(b, 0), t.Key)
    assert.equal(
      field(child(child(await exchange(a, readOnly, write), t.Responses), t.Add), t.Status),
      '5',
    )
    await api(d, 'sync/' + phone.id, undefined, 'DELETE')
    await exchange(a, field(first, t.Key), [], 401)
    const dav = (p, auth) =>
      fetch(p.base + '/dav/calendars/meetings/', {
        method: 'PROPFIND',
        headers: { authorization: 'Basic ' + Buffer.from(auth).toString('base64') },
      })
    assert.equal((await dav(e, grant.id + ':' + grant.password)).status, 207)
    await api(d, 'sync/' + grant.id, undefined, 'DELETE')
    assert.equal((await dav(a, grant.id + ':' + grant.password)).status, 401)
    for (let i = 0; i < 59; i++) assert.equal((await dav(pods[i % 5], 'bad:bad')).status, 401)
    assert.equal((await dav(e, 'bad:bad')).status, 429)
    console.log(
      'Cross-pod session, files, live edits, field reduction, key/device revocation and shared DAV throttling passed',
    )
    const search = (p) => api(p, 'search', { q: 'scale', semantic: true })
    await until(async () => (await api(e, 'system-health')).cache.status === 'connected')
    await search(a)
    await until(() => !!cli('keys', 'lb:v1:*'))
    await search(e)
    assert.equal(embeddings, 1)
    cli('flushdb')
    await search(c)
    assert.equal(embeddings, 2)
    pause()
    try {
      assert((await search(d)).some((x) => x.id === note.id))
      assert.equal((await api(d, 'system-health')).cache.status, 'degraded')
      await search(d)
      assert.equal(embeddings, 3)
    } finally {
      resume()
    }
    console.log('Cross-pod Valkey hit, flush, outage and L1 fallback passed')
    // The replica killed during a rollback counts until its last heartbeat is 45 seconds old.
    await until(async () => (await api(b, 'system-health')).replicas.apis === pods.length)
    await Promise.all([a, c, d, e].map((p) => stop(p.child)))
    assert.equal((await api(b, 'system-health')).replicas.apis, 1)
    const burst = await db.begin(async (tx) => {
      await tx`lock table records in access exclusive mode`
      const active = Array.from({ length: 3 }, () => api(b, path))
      await until(
        async () =>
          Number(
            (
              await db`select count(*) n from pg_stat_activity where datname=current_database() and wait_event_type='Lock'`
            )[0].n,
          ) >= 3,
      )
      assert.equal((await fetch(b.base + '/ready')).status, 200)
      const busy = await fetch(b.base + '/api/v1/' + path, { headers: { cookie } })
      assert.equal(busy.status, 503)
      assert.equal(busy.headers.get('retry-after'), '1')
      return { active }
    })
    await Promise.all(burst.active)
    assert.equal((await api(b, path)).body, 'updated')
    console.log('Bounded admission, readiness under load and recovery passed')
    // A failover drops every replica before the new primary accepts connections.
    const sockets = new Set()
    const proxy = createProxy((socket) => {
      const upstream = connect(Number(url.port || 5432), url.hostname)
      for (const side of [socket, upstream]) {
        sockets.add(side)
        side
          .on('error', () => {})
          .once('close', () => {
            sockets.delete(side)
            socket.destroy()
            upstream.destroy()
          })
      }
      socket.pipe(upstream).pipe(socket)
    }).listen(0, '127.0.0.1')
    await once(proxy, 'listening')
    const { port } = proxy.address()
    const failover = new URL(url)
    failover.port = String(port)
    const lost = await start('api', { DATABASE_URL: failover.href })
    const exited = once(lost.child, 'exit')
    proxy.close()
    for (const socket of sockets) socket.destroy()
    assert.equal((await exited)[0], 1)
    const stopped = launch('api', { DATABASE_URL: failover.href })
    const resumed = start('api', { DATABASE_URL: failover.href })
    await delay(6000)
    await stop(stopped)
    proxy.listen(port, '127.0.0.1')
    const returned = await resumed
    assert.equal((await api(returned, path)).body, 'updated')
    await stop(returned.child)
    proxy.close()
    failover.password = 'incorrect'
    failover.port = url.port
    const begin = performance.now()
    await onceOnly('api', { DATABASE_URL: failover.href }, 1)
    assert(performance.now() - begin < 20000)
    console.log('Database loss, delayed return and rejected credentials passed')
    await onceOnly('maintenance', { LIFEBASE_MAINTENANCE: 'attachments' }, 1)
    hold = true
    const w1 = await start('worker')
    assert.equal((await fetch(w1.base + '/api/v1/workspace')).status, 404)
    await until(() => embeddings > 3)
    const w2 = await start('worker')
    await stop(w1.child, 'SIGKILL')
    hold = false
    await until(async () => (await api(b, 'status')).pending === 0)
    assert((await db`select 1 from chunks where id=${note.id}`).length)
    await stop(w2.child)
    console.log('Offline maintenance fence, worker isolation and crash recovery passed')
    const replacement = await start()
    await stop(b.child)
    assert.equal((await api(replacement, path)).body, 'updated')
    await api(replacement, 'backups', {
      action: 'save',
      settings: {
        destination: 's3',
        endpoint: env.TEST_S3_ENDPOINT,
        bucket: env.TEST_S3_BUCKET,
        accessKey: env.TEST_S3_ACCESS,
        secret: env.TEST_S3_SECRET,
        encryptionKey: secret(),
      },
    })
    await api(replacement, 'backups', { action: 'create' })
    await stop(replacement.child)
    const fresh = await start('api', { LIFEBASE_CACHE_MODE: 'off' })
    assert.deepEqual((await api(fresh, sessionPath)).data, completed.data)
    const status = await api(fresh, 'backups')
    assert(
      !status.localDirectory && status.encrypted && status.remote.length === 1 && !status.local.length,
    )
    assert((await api(fresh, 'system-health')).backup.s3 > 0)
    const restored = await api(fresh, 'backups', {
      action: 'restore',
      source: 's3',
      name: status.remote[0],
    })
    candidate = restored.database
    assert.match(candidate, /^lifebase_recovery_[0-9a-f]{32}$/)
    await stop(fresh.child)
    await onceOnly('maintenance', {
      LIFEBASE_MAINTENANCE: 'activate',
      LIFEBASE_TARGET_DATABASE: candidate,
    })
    await onceOnly('migrate')
    const recovered = await start()
    await api(recovered, path, undefined, 'GET', undefined, 401)
    await login(recovered)
    assert.equal(await api(recovered, 'files/' + id), 'persistent bytes')
    assert.equal((await api(recovered, path)).body, 'updated')
    assert.deepEqual((await api(recovered, sessionPath)).data, completed.data)
    assert.equal((await api(recovered, 'backups')).selection.active, candidate)
    await stop(recovered.child)
    await onceOnly('maintenance', {
      LIFEBASE_MAINTENANCE: 'rollback',
      LIFEBASE_TARGET_DATABASE: url.pathname.slice(1),
    })
    const prior = await start()
    await login(prior)
    assert.equal((await api(prior, 'backups')).selection.active, url.pathname.slice(1))
    assert.equal((await api(prior, path)).body, 'updated')
    assert.deepEqual((await api(prior, sessionPath)).data, completed.data)
    console.log(
      'Workout plan, actuals and schedule link survived replacement, encrypted restore and rollback',
    )
    const peer = await start()
    const passwordless = (node, body) =>
      fetch(node.base + '/api/auth/lifebase/passwordless', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    const [link, issued] = await Promise.all([
      mail.link(),
      passwordless(prior, {
        action: 'email',
        email: 'owner@example.org',
        owner: { name: 'Owner', bootstrap: settings.LIFEBASE_PASSWORD },
      }),
    ])
    assert.equal(issued.status, 200)
    const confirm = { action: 'confirm', token: link.hash.slice('#confirm='.length) }
    const confirmed = await passwordless(peer, confirm)
    assert.equal(confirmed.status, 200)
    cookie = confirmed.headers
      .getSetCookie()
      .map((v) => v.split(';')[0])
      .join('; ')
    assert.equal((await api(prior, path)).body, 'updated')
    assert.equal((await passwordless(prior, confirm)).status, 403)
    const config = await api(peer, 'account/auth-settings')
    const changed = await api(prior, 'account/auth-settings', {
      action: 'policy',
      revision: config.revision,
      values: { passkeyLogin: false },
    })
    assert.equal((await api(peer, 'account/auth-settings')).revision, changed.revision)
    assert.equal((await api(peer, 'account/options')).passkeys, false)
    assert.equal(
      (
        await fetch(peer.base + '/api/auth/sign-out', {
          method: 'POST',
          headers: { origin, cookie, 'content-type': 'application/json' },
          body: '{}',
        })
      ).status,
      200,
    )
    await api(prior, path, undefined, 'GET', undefined, 401)
    console.log('Passwordless issue, single-use redemption and logout across replicas passed')
    await stop(peer.child)
    await stop(prior.child)
    console.log(
      'Rolling replacement, scale to zero, durable backup settings, encrypted restore, activation and rollback passed',
    )
  })
} finally {
  mail.close()
  provider.closeAllConnections()
  provider.close()
  await Promise.all([...nodes].map((p) => stop(p, 'SIGKILL')))
  if (candidate && /^lifebase_recovery_[0-9a-f]{32}$/.test(candidate))
    await db`drop database ${db(candidate)} with (force)`
  await db.end()
}
