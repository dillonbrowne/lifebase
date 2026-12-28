import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { checkPaths, sensitiveFixtures } from './distribution-policy.ts'
import manifest from '../package.json' with { type: 'json' }

const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trimEnd()
const list = (archive: string) => run('tar', '-tzf', archive).split('\n')
const tracked = run('git', 'ls-files', '-z').split('\0').filter(Boolean)
checkPaths(tracked)
for (const file of tracked.filter((path) => /(^|\/)package\.json$/.test(path))) {
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).license, 'AGPL-3.0-only', file)
}
const out = 'dist/release'
const assets = readdirSync(out)
checkPaths(assets)
const version = `lifebase-${manifest.version}`
const expected = [
  `${version}-source.tar.gz`,
  `${version}-client.tar.gz`,
  'cluster.tar.gz',
  'observability.tar.gz',
  'LICENSE',
  'NOTICE',
  'CHANGELOG.md',
  'RELEASE-NOTES.md',
  'openapi.json',
  'studio-third-party.txt',
  'compose.yaml',
  'notes.compose.yaml',
  'valkey.compose.yaml',
  'env.example',
  'helm-defaults.yaml',
  'CLUSTER.md',
  'BACKUPS.md',
  'HELM.md',
  'OBSERVABILITY.md',
  'UPGRADES.md',
  'apple-sync.md',
  'recovery.webp',
]
assert.deepEqual(assets.sort(), expected.sort(), 'Missing or unexpected files in release staging')
const install = readFileSync(join(out, 'UPGRADES.md'), 'utf8')
assert.deepEqual(install.match(/^TAG=.*$/gm), [`TAG=v${manifest.version}`], 'Wrong download tag')
const helm = readFileSync(join(out, 'HELM.md'), 'utf8')
const commands = helm
  .split('\n')
  .filter((line) => line.startsWith('helm ') && (line.includes('oci://') || line.includes('$chart')))
assert(commands.some((line) => line.startsWith('helm upgrade --install ')))
for (const line of commands)
  assert(line.includes(`--version ${manifest.version} `), `Wrong Helm version: ${line}`)
const license = readFileSync('LICENSE', 'utf8')
assert.equal(readFileSync(join(out, 'LICENSE'), 'utf8'), license)
for (const kind of ['client', 'source']) {
  const name = `${version}-${kind}`
  const prefix = kind === 'client' ? name : version
  assert.equal(run('tar', '-xzOf', join(out, name + '.tar.gz'), prefix + '/LICENSE'), license.trimEnd())
}
for (const name of assets.filter((path) => path.endsWith('.tar.gz'))) {
  const entries = list(join(out, name))
  checkPaths(entries)
  if (name === 'cluster.tar.gz')
    for (const file of ['cluster-auth.compose.yaml', 'config.example.yaml', 'config.schema.json'])
      assert(entries.includes(file))
  if (name.endsWith('-source.tar.gz')) {
    const files = entries
      .filter((path) => !path.endsWith('/'))
      .map((path) => path.slice(path.indexOf('/') + 1))
    assert.deepEqual(files.sort(), tracked.sort(), 'Source archive differs from the Git index')
  }
}
const dir = mkdtempSync(join(tmpdir(), 'lb-distribution-'))
try {
  const chart = join(dir, 'context/deploy/helm/lifebase')
  const context = join(dir, 'context')
  cpSync('deploy/helm/lifebase', chart, { recursive: true })
  for (const base of [context, chart]) {
    for (const file of sensitiveFixtures) {
      mkdirSync(dirname(join(base, file)), { recursive: true })
      writeFileSync(join(base, file), 'synthetic')
    }
  }
  run('helm', 'package', chart, '--destination', dir)
  const entries = list(join(dir, `lifebase-${manifest.version}.tgz`))
  checkPaths(entries)
  for (const file of ['Chart.yaml', 'values.yaml', 'templates/api.yaml'])
    assert(entries.includes('lifebase/' + file))
  if (process.argv.includes('--docker')) {
    cpSync('.dockerignore', join(context, '.dockerignore'))
    writeFileSync(join(context, 'Dockerfile'), 'FROM scratch\nCOPY . /\n')
    const destination = join(dir, 'export')
    run('docker', 'buildx', 'build', '--output', `type=local,dest=${destination}`, context)
    const files = readdirSync(destination, { recursive: true, encoding: 'utf8' })
    checkPaths(files)
    assert(files.includes('deploy/helm/lifebase/values.yaml'))
  }
  console.log(
    'Checked distribution paths:',
    tracked.length,
    'tracked files,',
    assets.length,
    'assets, Helm',
    process.argv.includes('--docker') ? 'and Docker' : '',
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
