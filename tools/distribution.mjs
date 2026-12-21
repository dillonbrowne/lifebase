import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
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
