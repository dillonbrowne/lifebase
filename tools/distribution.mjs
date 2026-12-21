import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import assert from 'node:assert/strict'
import manifest from '../package.json' with { type: 'json' }

const file = await readFile('compose.yaml', 'utf8')
const reference = process.env.RELEASE_DIGEST
if (reference) assert.match(reference, /^sha256:[0-9a-f]{64}$/)
const image = reference
  ? `ghcr.io/dillonbrowne/lifebase@${reference}`
  : `ghcr.io/dillonbrowne/lifebase:${manifest.version}`
const compose = file.replaceAll('    build: .\n', `    image: \${LIFEBASE_IMAGE:-${image}}\n`)
const { services } = parse(compose)
for (const key of ['sandbox', 'lifebase']) {
  assert(services[key].image)
  assert(!services[key].build)
}
await mkdir('dist/release', { recursive: true })
await writeFile('dist/release/compose.yaml', compose)
await copyFile('.env.example', 'dist/release/env.example')
await copyFile('deploy/notes.compose.yaml', 'dist/release/notes.compose.yaml')
await copyFile('deploy/valkey.compose.yaml', 'dist/release/valkey.compose.yaml')
console.log('Image-only Compose:', image)
if (reference) {
  // Pin the tested image in a copy; the checked-in chart keeps following appVersion.
  const dir = await mkdtemp(join(tmpdir(), 'lb-chart-'))
  try {
    await cp('deploy/helm/lifebase', dir, { recursive: true })
    const values = await readFile(join(dir, 'values.yaml'), 'utf8')
    const pinned = values.replace(/^  digest: ''$/m, `  digest: ${reference}`)
    assert.equal(parse(pinned).image.digest, reference)
    await writeFile(join(dir, 'values.yaml'), pinned)
    execFileSync('helm', ['package', dir, '--destination', 'dist/release'], { stdio: 'inherit' })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
