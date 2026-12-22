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
for (const name of assets.filter((path) => path.endsWith('.tar.gz'))) {
  const entries = list(join(out, name))
  checkPaths(entries)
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
