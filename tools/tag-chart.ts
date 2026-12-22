import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import manifest from '../package.json' with { type: 'json' }
import { parseVersion } from './release.ts'

// Helm can successfully upload the manifest by digest, then fail to tag it.
// Reuse those bytes: packaging or pushing again can change the OCI digest.
const repository = 'dillonbrowne/charts/lifebase'
const endpoint = `https://ghcr.io/v2/${repository}/manifests/`
const mediaType = 'application/vnd.oci.image.manifest.v1+json'
const hash = (bytes: Uint8Array) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`

export async function tagChart(
  version: string,
  digest: string,
  archive: Uint8Array,
  request: (reference: string, body?: Buffer) => Promise<Response>,
) {
  parseVersion(version)
  assert.match(digest, /^sha256:[0-9a-f]{64}$/)
  const source = await request(digest)
  assert.equal(source.status, 200, 'Missing staged chart')
  const raw = Buffer.from(await source.arrayBuffer())
  assert.equal(hash(raw), digest, 'Unexpected chart manifest')
  const chart = JSON.parse(raw.toString('utf8'))
  assert.equal(chart.schemaVersion, 2)
  assert.equal(chart.config.mediaType, 'application/vnd.cncf.helm.config.v1+json')
  assert.equal(chart.annotations['org.opencontainers.image.title'], 'lifebase')
  assert.equal(chart.annotations['org.opencontainers.image.version'], version)
  assert.equal(chart.layers.length, 1)
  const layer = chart.layers[0]
  assert.equal(layer.mediaType, 'application/vnd.cncf.helm.chart.content.v1.tar+gzip')
  assert.equal(layer.size, archive.byteLength)
  assert.equal(layer.digest, hash(archive), 'Staged chart differs from release archive')

  let current = await request(version)
  if (current.status === 404) {
    const error = await current.json()
    assert.equal(error.errors.length, 1)
    assert.equal(error.errors[0].code, 'MANIFEST_UNKNOWN')
    const result = await request(version, raw)
    assert.equal(result.status, 201, 'Failed to tag staged chart')
    current = await request(version)
  }
  assert.equal(current.status, 200, 'Cannot verify chart tag')
  assert.equal(hash(new Uint8Array(await current.arrayBuffer())), digest, 'Refusing to move chart tag')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_ACTOR, GH_TOKEN, VERSION } = process.env
  assert(GITHUB_ACTOR && GH_TOKEN && VERSION === manifest.version)
  const auth = Buffer.from(`${GITHUB_ACTOR}:${GH_TOKEN}`).toString('base64')
  const response = await fetch(
    `https://ghcr.io/token?service=ghcr.io&scope=repository:${repository}:pull,push`,
    {
      headers: { Authorization: `Basic ${auth}` },
      redirect: 'error',
    },
  )
  assert.equal(response.status, 200, 'Failed to authenticate to GHCR')
  const { token } = await response.json()
  assert(typeof token === 'string' && token.length > 0)
  await tagChart(
    VERSION,
    process.argv[2] ?? '',
    readFileSync(`dist/release/lifebase-${VERSION}.tgz`),
    (ref, body) =>
      fetch(endpoint + ref, {
        headers: { Authorization: `Bearer ${token}`, Accept: mediaType, 'Content-Type': mediaType },
        redirect: 'error',
        ...(body && { method: 'PUT', body: new Uint8Array(body) }),
      }),
  )
}
