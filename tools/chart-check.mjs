import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import manifest from '../package.json' with { type: 'json' }

// The context is never inferred: this creates and deletes a namespace.
const { values: args } = parseArgs({
  options: {
    context: { type: 'string' },
    image: { type: 'string' },
    // Install this chart and image first, then upgrade to the current ones.
    'previous-chart': { type: 'string' },
    'previous-image': { type: 'string' },
  },
})
const locate = (image = '') => {
  const at = image.lastIndexOf(':')
  return { repository: image.slice(0, Math.max(at, 0)), tag: image.slice(at + 1) }
}
const previous = args['previous-chart']
assert(
  args.context && locate(args.image).repository && !previous === !args['previous-image'],
  'Usage: node tools/chart-check.mjs --context <kube context> --image <repository:tag> [--previous-chart <dir> --previous-image <repository:tag>]',
)
const chart = 'deploy/helm/lifebase'
const namespace = 'lb-chart-' + randomBytes(4).toString('hex')
const port = 20000 + (process.pid % 20000)
const origin = `http://127.0.0.1:${port}`
const secret = () => randomBytes(32).toString('hex')
const password = secret()
const database = secret()

const run = (file, command, input) =>
  execFileSync(file, command, {
    encoding: 'utf8',
    input,
    timeout: 240000,
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim()
const kubectl = (command, input) =>
  run('kubectl', ['--context', args.context, '-n', namespace, ...command], input)
const apply = (...items) =>
  kubectl(['apply', '-f', '-'], JSON.stringify({ apiVersion: 'v1', kind: 'List', items }))
// Managed servers often use a private CA. Earlier charts have no setting for one.
const settings = {
  url: origin,
  existingSecret: 'lifebase',
  image: locate(args.image),
  ...(!previous && {
    database: { ca: { configMap: 'database-ca' } },
    authentication: {
      configMap: { name: 'auth-config' },
      secrets: [{ name: 'work', existingSecret: 'auth-client', key: 'secret' }],
    },
  }),
}
function certificates() {
  const dir = mkdtempSync(join(tmpdir(), 'lifebase-chart-'))
  const file = (name) => join(dir, name)
  const openssl = (...command) => run('openssl', command)
  try {
    const key = ['-newkey', 'rsa:2048', '-nodes']
    openssl(
      'req',
      '-x509',
      ...key,
      '-days',
      '2',
      '-subj',
      '/CN=Chart test CA',
      '-keyout',
      file('ca.key'),
      '-out',
      file('ca.pem'),
    )
    openssl('req', ...key, '-subj', '/CN=postgres', '-keyout', file('tls.key'), '-out', file('tls.csr'))
    writeFileSync(file('names'), 'subjectAltName=DNS:postgres')
    openssl(
      'x509',
      '-req',
      '-days',
      '2',
      '-in',
      file('tls.csr'),
      '-CA',
      file('ca.pem'),
      '-CAkey',
      file('ca.key'),
      '-CAcreateserial',
      '-extfile',
      file('names'),
      '-out',
      file('tls.crt'),
    )
    return Object.fromEntries(
      ['ca.pem', 'tls.key', 'tls.crt'].map((x) => [x, readFileSync(file(x), 'utf8')]),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const values = (extra) => JSON.stringify({ ...settings, ...extra })
const helm = (command, extra, source = chart) =>
  run(
    'helm',
    [
      ...command,
      'lifebase',
      source,
      '--kube-context',
      args.context,
      '-n',
      namespace,
      '-f',
      '-',
      ...(command[0] === 'template' ? [] : ['--wait', '--timeout', '180s']),
    ],
    values(extra),
  )
const upgrade = (extra) => helm(['upgrade'], extra)

let forward
async function connect() {
  forward?.kill()
  if (forward && forward.exitCode === null && !forward.signalCode)
    await new Promise((resolve) => forward.once('exit', resolve))
  forward = spawn(
    'kubectl',
    ['--context', args.context, '-n', namespace, 'port-forward', 'service/lifebase', `${port}:4310`],
    { stdio: 'ignore' },
  )
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(origin + '/ready').then(
        (r) => r.ok,
        () => false,
      )
    )
      return
    await delay(250)
  }
  throw Error('Service is not reachable')
}
let cookie = ''
async function call(path, body) {
  const upload = body instanceof FormData
  const res = await fetch(`${origin}/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      cookie,
      origin,
      connection: 'close',
      ...(!upload && { 'content-type': 'application/json' }),
    },
    body: upload ? body : JSON.stringify(body),
  })
  assert(res.ok, `${path}: ${res.status}`)
  if (path === 'login') cookie = res.headers.get('set-cookie').split(';')[0]
  return res
}
const api = async (path, body) => (await call('v1/' + path, body)).json()
async function replicas(expected) {
  let actual
  // A terminated pod's last heartbeat counts for 45s, even after Helm --wait.
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    actual = (await api('system-health')).replicas
    if (actual.apis === expected.apis && actual.workers === expected.workers) return
    await delay(500)
  }
  assert.deepEqual(actual, expected)
}
async function maintenance() {
  const job = kubectl(
    ['create', '-o', 'name', '-f', '-'],
    helm(['template', '--show-only', 'templates/maintenance.yaml'], {
      maintenance: { action: 'attachments' },
    }),
  )
  for (let i = 0; i < 120; i++) {
    const { status } = JSON.parse(kubectl(['get', job, '-o', 'json']))
    if (status.succeeded) return true
    if (status.failed) return false
    await delay(500)
  }
  throw Error('Maintenance job did not finish')
}

const label = { app: 'postgres' }
try {
  const tls = certificates()
  kubectl(['create', 'namespace', namespace])
  apply(
    {
      apiVersion: 'v1',
      kind: 'Secret',
      metadata: { name: 'postgres' },
      stringData: {
        'tls.key': tls['tls.key'],
        'tls.crt': tls['tls.crt'],
        POSTGRES_PASSWORD: secret(),
        // The least privileged account documented in the chart README.
        'init.sql': `create role lifebase_runtime nologin noinherit;
          create role lifebase login createdb password '${database}';
          grant lifebase_runtime to lifebase;
          create database lifebase owner lifebase;
          \\connect lifebase
          create extension vector;
          create extension pg_trgm;`,
      },
    },
    {
      apiVersion: 'v1',
      kind: 'Secret',
      metadata: { name: 'lifebase' },
      stringData: {
        LIFEBASE_PASSWORD: password,
        LIFEBASE_PASSWORD_LOGIN: 'true',
        BETTER_AUTH_SECRET: secret(),
        LIFEBASE_WRAPPING_KEY: secret(),
        DATABASE_URL: `postgres://lifebase:${database}@postgres/lifebase`,
      },
    },
    {
      apiVersion: 'v1',
      kind: 'ConfigMap',
      metadata: { name: 'auth-config' },
      data: {
        'config.yaml': JSON.stringify({
          version: 1,
          auth: {
            oidc: {
              providers: {
                work: {
                  issuer: 'https://id.example.org',
                  clientId: 'lifebase',
                  clientSecretFile: '/run/lifebase-auth/work',
                },
              },
            },
          },
        }),
      },
    },
    {
      apiVersion: 'v1',
      kind: 'Secret',
      metadata: { name: 'auth-client' },
      stringData: { secret: secret() },
    },
    {
      apiVersion: 'v1',
      kind: 'ConfigMap',
      metadata: { name: 'database-ca' },
      data: { 'ca.pem': tls['ca.pem'] },
    },
    {
      apiVersion: 'v1',
      kind: 'Service',
      metadata: { name: 'postgres' },
      spec: { selector: label, ports: [{ port: 5432 }] },
    },
    {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: { name: 'postgres' },
      spec: {
        selector: { matchLabels: label },
        template: {
          metadata: { labels: label },
          spec: {
            // PostgreSQL accepts a root-owned key that only its group can read.
            securityContext: { fsGroup: 999 },
            containers: [
              {
                name: 'postgres',
                args: ['ssl=on', 'ssl_cert_file=/tls/tls.crt', 'ssl_key_file=/tls/tls.key'].flatMap(
                  (x) => ['-c', x],
                ),
                image:
                  'pgvector/pgvector:pg17@sha256:5b07d56d9dff59b4dcfa6bb385f1870c9c4a2f30389bab4444e8d361e0739061',
                env: [
                  {
                    name: 'POSTGRES_PASSWORD',
                    valueFrom: { secretKeyRef: { name: 'postgres', key: 'POSTGRES_PASSWORD' } },
                  },
                ],
                // The entrypoint's temporary server listens on a socket only.
                readinessProbe: {
                  exec: { command: ['pg_isready', '-h', '127.0.0.1', '-U', 'postgres'] },
                  periodSeconds: 1,
                },
                volumeMounts: [
                  { name: 'tls', mountPath: '/tls' },
                  {
                    name: 'init',
                    mountPath: '/docker-entrypoint-initdb.d/init.sql',
                    subPath: 'init.sql',
                  },
                ],
              },
            ],
            volumes: [
              { name: 'init', secret: { secretName: 'postgres' } },
              { name: 'tls', secret: { secretName: 'postgres', defaultMode: 0o640 } },
            ],
          },
        },
      },
    },
  )
  // The current chart waits for a database that is still starting.
  if (previous) kubectl(['rollout', 'status', 'deployment/postgres', '--timeout=180s'])

  if (previous) helm(['install'], { image: locate(args['previous-image']) }, previous)
  else helm(['install'])
  run('helm', ['test', 'lifebase', '--kube-context', args.context, '-n', namespace, '--timeout', '60s'])
  await connect()
  await call('login', { password })
  if (!previous)
    assert.deepEqual((await api('account/options')).providers, [{ id: 'work', name: 'work' }])
  const file = new FormData()
  file.set('file', new File(['chart fixture'], 'fixture.txt'))
  const { id } = await api('files', file)
  const note = await api('records', { kind: 'notes', title: 'Chart fixture', body: 'Kept' })
  const intact = async () => {
    assert.equal((await api('records/' + note.id)).title, 'Chart fixture')
    assert.equal(await (await call('v1/files/' + id)).text(), 'chart fixture')
  }
  await intact()
  await replicas({ apis: 1, workers: 1 })
  console.log(
    `${previous ? 'Previous release' : 'Current'} chart:`,
    'install, helm test, sign-in, record and attachment passed without a superuser',
  )

  if (!previous) {
    const untrusted = [
      'LIFEBASE_ROLE=migrate',
      'LIFEBASE_DATABASE_CA=/etc/ssl/certs/ca-certificates.crt',
    ]
    const start = ['node', '--import', 'tsx', 'apps/api/server.ts']
    assert.throws(
      () => kubectl(['exec', 'deployment/lifebase-api', '--', 'env', ...untrusted, ...start]),
      ({ stderr }) =>
        /"code":"[A-Z_]*(CERT|SIGNATURE)[A-Z_]*","hint":/.test(stderr) && !stderr.includes(database),
    )
    console.log('An untrusted database certificate was refused and explained')
  }

  const scaled = { api: { replicas: 2 }, metrics: { enabled: true } }
  upgrade(scaled)
  await connect()
  assert.equal((await api('release')).version, manifest.version)
  await intact()
  await replicas({ apis: 2, workers: 1 })
  for (const role of ['api', 'worker'])
    kubectl([
      'exec',
      `deployment/lifebase-${role}`,
      '--',
      'node',
      '-e',
      `fetch('http://'+require('node:os').hostname()+':9464/metrics').then(r=>r.text()).then(t=>process.exit(t.includes('lifebase_')?0:1))`,
    ])
  console.log('Upgrade to two APIs, retained session and metrics endpoints passed')

  assert.throws(() => upgrade({ ...scaled, url: 'https://changed.example.org' }), /migrate|hook/i)
  await intact()
  await replicas({ apis: 2, workers: 1 })
  assert.equal(await maintenance(), false, 'Maintenance ran beside live replicas')
  console.log('Changed origin and online maintenance were refused while replicas kept serving')

  if (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' && !previous) {
    upgrade({ api: { replicas: 5 }, worker: { replicas: 2 } })
    await connect()
    await replicas({ apis: 5, workers: 2 })
    await intact()
    for (const name of ['deployment/lifebase-api', 'deployment/lifebase-worker']) {
      kubectl(['rollout', 'restart', name])
      kubectl(['rollout', 'status', name, '--timeout=180s'])
    }
    await connect()
    await replicas({ apis: 5, workers: 2 })
    await intact()
    console.log('Five APIs, two workers and rolling replacements retained session, record and file')
  }

  upgrade({ api: { replicas: 0 }, worker: { replicas: 0 } })
  kubectl([
    'wait',
    '--for=delete',
    'pod',
    '-l',
    'app.kubernetes.io/component in (api,worker)',
    '--timeout=90s',
  ])
  assert.equal(await maintenance(), true, 'Offline maintenance failed')
  upgrade()
  await connect()
  await intact()
  await replicas({ apis: 1, workers: 1 })
  console.log('Offline maintenance and restart passed')
} catch (error) {
  for (const command of [
    ['get', 'pods,jobs'],
    ['logs', '-l', 'app.kubernetes.io/instance=lifebase', '--prefix', '--tail=15'],
    ['get', 'events', '--field-selector=type=Warning'],
  ])
    try {
      console.error(kubectl(command))
    } catch {}
  if (error.stderr) console.error(error.stderr)
  throw error
} finally {
  forward?.kill()
  // Do not let a lost cluster hide the original failure.
  try {
    kubectl(['delete', 'namespace', namespace, '--ignore-not-found', '--wait=false'])
  } catch {
    console.error(`Could not delete namespace ${namespace}. Remove it manually.`)
    process.exitCode = 1
  }
}
