import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'

// Syft identifies the Node binary and the Wolfi package database. The PostgreSQL
// tools are built directly from upstream source and have no OS package record.
const inventory = z.looseObject({
  spdxVersion: z.literal('SPDX-2.3'),
  packages: z.array(z.looseObject({ SPDXID: z.string(), name: z.string() })),
  relationships: z.array(
    z.looseObject({
      spdxElementId: z.string(),
      relationshipType: z.string(),
      relatedSpdxElement: z.string(),
    }),
  ),
})
const tools = ['pg_dump', 'pg_restore', 'pg_isready'] as const
const id = 'SPDXRef-Package-postgresql-client'

export function includeClient(
  input: unknown,
  dockerfile: string,
  run: (tool: (typeof tools)[number]) => string,
) {
  const document = inventory.parse(input)
  const roots = document.packages.filter((pkg) => pkg['primaryPackagePurpose'] === 'CONTAINER')
  assert(roots.length === 1 && roots[0], 'Expected one container')
  assert(
    document.packages.some((pkg) => pkg.name === 'node'),
    'Missing Node binary',
  )
  assert(!document.packages.some((pkg) => pkg.SPDXID === id), 'Duplicate PostgreSQL inventory')
  const source =
    /^ADD --checksum=sha256:([a-f0-9]{64}) (https:\/\/ftp\.postgresql\.org\/pub\/source\/v(17\.\d+)\/postgresql-\3\.tar\.bz2) \/tmp\/postgres\.tar\.bz2$/m.exec(
      dockerfile,
    )
  assert(source, 'Expected a checksum-pinned PostgreSQL 17 source archive')
  const [, checksum, downloadLocation, versionInfo] = source
  for (const tool of tools) assert.equal(run(tool).trim(), `${tool} (PostgreSQL) ${versionInfo}`)
  document.packages.push({
    SPDXID: id,
    name: 'postgresql-client',
    versionInfo,
    downloadLocation,
    sourceInfo: `Built pg_dump, pg_restore, pg_isready and libpq from upstream source (SHA256: ${checksum})`,
    filesAnalyzed: false,
    licenseConcluded: 'PostgreSQL',
    licenseDeclared: 'PostgreSQL',
    copyrightText: 'NOASSERTION',
    externalRefs: [
      {
        referenceCategory: 'PACKAGE-MANAGER',
        referenceType: 'purl',
        referenceLocator: `pkg:generic/postgresql-client@${versionInfo}`,
      },
    ],
  })
  document.relationships.push({
    spdxElementId: roots[0].SPDXID,
    relationshipType: 'CONTAINS',
    relatedSpdxElement: id,
  })
  return document
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arch = z.enum(['amd64', 'arm64']).parse(process.argv[2])
  const file = `sbom-${arch}.spdx.json`
  const sbom = includeClient(
    JSON.parse(readFileSync(file, 'utf8')),
    readFileSync('Dockerfile', 'utf8'),
    (tool) =>
      execFileSync(
        'docker',
        ['run', '--rm', '--network', 'none', `lifebase:${arch}`, tool, '--version'],
        {
          encoding: 'utf8',
        },
      ),
  )
  writeFileSync(file, JSON.stringify(sbom) + '\n')
}
