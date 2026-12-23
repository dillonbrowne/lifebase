import { describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import { signals } from '../packages/observability/config'
import { batch } from '../packages/contracts/health'
import { diagnostics, issue } from '../apps/studio/issues'
import { Lifebase } from '../packages/sdk'
import { checkChart, pinChart, pinCompose, promotion, releaseNotes } from '../tools/release'
import { draftEntry, nextVersion } from '../tools/next-version'
import { includeClient } from '../tools/runtime-sbom'
import { tagChart } from '../tools/tag-chart'
import manifest from '../package.json'

describe('registry promotion', () => {
  it('recovers only the exact staged Helm manifest and never moves an existing tag', async () => {
    const version = '2026.12.0-rc.1'
    const archive = Buffer.from('attested chart')
    const hash = (bytes: Uint8Array) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`
    const raw = Buffer.from(
      JSON.stringify(
        {
          schemaVersion: 2,
          config: { mediaType: 'application/vnd.cncf.helm.config.v1+json' },
          annotations: {
            'org.opencontainers.image.title': 'lifebase',
            'org.opencontainers.image.version': version,
          },
          layers: [
            {
              mediaType: 'application/vnd.cncf.helm.chart.content.v1.tar+gzip',
              size: archive.length,
              digest: hash(archive),
            },
          ],
        },
        null,
        2,
      ),
    )
    const digest = hash(raw)
    const put = vi.fn()
    let tag: () => Response = () =>
      Response.json({ errors: [{ code: 'MANIFEST_UNKNOWN' }] }, { status: 404 })
    const request = async (ref: string, body?: Buffer) => {
      if (ref === digest && !body) return new Response(raw)
      expect(ref).toBe(version)
      if (!body) return tag()
      put(body)
      tag = () => new Response(raw)
      return new Response(null, { status: 201 })
    }
    await expect(tagChart('latest', digest, archive, request)).rejects.toThrow()
    await expect(tagChart('2026.12.0', digest, archive, request)).rejects.toThrow()
    await expect(tagChart(version, digest, Buffer.from('modified chart'), request)).rejects.toThrow()
    await expect(
      tagChart(version, digest, archive, async () => new Response('changed')),
    ).rejects.toThrow()
    expect(put).not.toHaveBeenCalled()
    await tagChart(version, digest, archive, request)
    expect(put).toHaveBeenCalledWith(raw)
    await tagChart(version, digest, archive, request)
    for (const status of [200, 401, 403, 404, 503]) {
      tag = () => Response.json({ errors: [{ code: 'DENIED' }] }, { status })
      await expect(tagChart(version, digest, archive, request)).rejects.toThrow()
    }
    expect(put).toHaveBeenCalledTimes(1)
  })
  it('attributes compiled clients to the pinned source and rejects mixed binaries or missing inventories', async () => {
    const file = await readFile('Dockerfile', 'utf8')
    const input = {
      spdxVersion: 'SPDX-2.3',
      packages: [
        { name: 'lifebase', SPDXID: 'image', primaryPackagePurpose: 'CONTAINER' },
        { name: 'node', SPDXID: 'node', versionInfo: '26.15.1' },
      ],
      relationships: [],
    }
    const version = (tool: string) => `${tool} (PostgreSQL) 17.12\n`
    const sbom = includeClient(input, file, version)
    expect(sbom.packages[1]).toEqual(input.packages[1])
    expect(sbom.packages[2]).toMatchObject({ name: 'postgresql-client', versionInfo: '17.12' })
    expect(sbom.relationships[0]?.relatedSpdxElement).toBe(sbom.packages[2]?.SPDXID)
    expect(() => includeClient(sbom, file, version)).toThrow(/Duplicate/)
    expect(() => includeClient(input, file.replace('--checksum=', ''), version)).toThrow(/checksum/)
    expect(() => includeClient({ ...input, packages: [] }, file, version)).toThrow()
    expect(() =>
      includeClient(input, file, (tool) =>
        tool === 'pg_restore' ? 'pg_restore (PostgreSQL) 17.10' : version(tool),
      ),
    ).toThrow()
  })
  it('pins both runtime references, failing closed on an unexpected template or digest', () => {
    const digest = 'sha256:' + 'f'.repeat(64)
    const line = '    image: ${LIFEBASE_IMAGE:-ghcr.io/dillonbrowne/lifebase:' + manifest.version + '}\n'
    expect(pinCompose(line.repeat(2), digest)).toEqual(
      line.replace(':' + manifest.version, '@' + digest).repeat(2),
    )
    expect(() => pinCompose(line, digest)).toThrow()
    expect(() => pinCompose(line.repeat(2), 'latest')).toThrow()
  })
  it('pins the Helm chart image and requires its versions to match the application', async () => {
    const digest = 'sha256:' + 'f'.repeat(64)
    const values = await readFile('deploy/helm/lifebase/values.yaml', 'utf8')
    expect(parse(pinChart(values, digest))).toMatchObject({ image: { digest } })
    expect(() => pinChart(pinChart(values, digest), digest)).toThrow()
    expect(() => pinChart(values, 'latest')).toThrow()
    expect(() => pinChart(values.replace('ghcr.io', 'mirror.example'), digest)).toThrow(/repository/)
    const chart = await readFile('deploy/helm/lifebase/Chart.yaml', 'utf8')
    expect(() => checkChart(chart, manifest.version)).not.toThrow()
    for (const key of ['version', 'appVersion'])
      expect(() =>
        checkChart(chart.replace(new RegExp(`^${key}: \\S+`, 'm'), `${key}: 9.9.9`), manifest.version),
      ).toThrow()
  })
  const sha = 'f'.repeat(40)
  it('uses only the full commit for image-only builds, even after a release', () => {
    expect(promotion('2026.12.0', sha, ['v2026.12.0'], true)).toBe(`sha-${sha}`)
    expect(() => promotion('2026.12.0', 'main', [], true)).toThrow()
    expect(() => promotion('2026.12.0', sha.slice(0, 7), [], true)).toThrow()
  })
  it('uses only the exact release version at every stage', () => {
    const prior: string[] = []
    for (const version of ['2026.12.0-alpha.1', '2026.12.0-beta.2', '2026.12.0-rc.10', '2026.12.0']) {
      expect(promotion(version, sha, prior)).toBe(version)
      prior.push(`v${version}`)
    }
  })
  it('writes only a confirmed missing tag and verifies the result', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lb-tag-'))
    const script = await readFile('tools/publish-image-tag.sh', 'utf8')
    const image = 'ghcr.io/example/fixture'
    const digest = 'sha256:' + 'a'.repeat(64)
    const version = '2026.12.0'
    const run = (lookup: string, tag = version, imageOnly = false) => {
      const result = spawnSync('bash', {
        cwd: dir,
        encoding: 'utf8',
        env: {
          PATH: process.env['PATH'],
          IMAGE: image,
          VERSION: version,
          IMAGE_TAG: tag,
          GITHUB_SHA: sha,
          IMAGE_ONLY: String(imageOnly),
          RELEASE_DIGEST: digest,
          LOOKUP: lookup,
        },
        input: `
          docker() {
            case "$3" in
              inspect)
                case "$LOOKUP" in
                  absent|mismatch) echo "ERROR: $4: not found" >&2; return 1 ;;
                  error) echo "ERROR: credentials not found" >&2; return 1 ;;
                  *) echo "$LOOKUP" ;;
                esac ;;
              create)
                echo "$5 $6" >&2
                if [[ "$LOOKUP" == absent ]]; then LOOKUP="$RELEASE_DIGEST"; fi ;;
              *) return 1 ;;
            esac
          }
          ${script}`,
      })
      if (result.error) throw result.error
      return {
        ok: result.status === 0,
        wrote: result.stderr.includes(`${image}:${tag} ${image}@${digest}`),
      }
    }
    try {
      expect(run('absent')).toEqual({ ok: true, wrote: true })
      expect(run('absent', `sha-${sha}`, true)).toEqual({ ok: true, wrote: true })
      expect(run('mismatch')).toEqual({ ok: false, wrote: true })
      expect(run(digest)).toEqual({ ok: true, wrote: false })
      expect(run('sha256:' + 'b'.repeat(64))).toEqual({ ok: false, wrote: false })
      expect(run('error')).toEqual({ ok: false, wrote: false })
      expect(run('absent', 'latest')).toEqual({ ok: false, wrote: false })
      expect(run('absent', version, true)).toEqual({ ok: false, wrote: false })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  it('rejects duplicates, regressions and invalid tag inputs before pushing', () => {
    for (const version of [
      '2026.12.0',
      '2026.11.9',
      '2026.12.0-beta.1',
      '2027.1.0-rc.01',
      '2027.01.0',
      '2027.1.0\nlatest',
      '2027.13.0',
      '2027.0.1',
      '2027.1.5.1',
      '1.0.0',
    ]) {
      expect(() => promotion(version, sha, ['v2026.12.0'])).toThrow()
    }
  })
  it('publishes only the reviewed entry and rejects mismatches, drafts and duplicates', () => {
    const log =
      '# Changelog\n\n## [2027.1.0](https://example.org/diff) (2026-12-21)\n\n### Changes\n\n* New feature\n\n## 2026.12.0\n\n- Older\n'
    expect(releaseNotes('2027.1.0', log)).toBe('### Changes\n\n* New feature\n')
    expect(releaseNotes('2026.12.0', '## 2026.12.0\r\n- Older\r\n')).toBe('- Older\n')
    expect(releaseNotes('2027.1.0', '## 2027.1.0\n- [Upgrade](docs/UPGRADES.md#install)')).toBe(
      '- [Upgrade](https://github.com/dillonbrowne/lifebase/blob/v2027.1.0/docs/UPGRADES.md#install)\n',
    )
    for (const invalid of [
      log + log,
      log.replace('New feature', 'TBD'),
      log.replace('* New feature', ''),
      log.replace('2027.1.0', '2027.1.1'),
    ])
      expect(() => releaseNotes('2027.1.0', invalid)).toThrow()
  })
})

describe('calendar versions', () => {
  const december = new Date('2026-12-31T23:59:59Z')
  const january = new Date('2027-01-01T00:00:00Z')
  it('counts within a month and restarts in the next one', () => {
    expect(nextVersion('2026.12.0', december)).toBe('2026.12.1')
    expect(nextVersion('2026.12.9', december)).toBe('2026.12.10')
    expect(nextVersion('2026.12.9', january)).toBe('2027.1.0')
  })
  it('keeps the number from candidate to stable within a month', () => {
    expect(nextVersion('2026.12.0', december, true)).toBe('2026.12.1-rc.1')
    expect(nextVersion('2026.12.1-rc.1', december, true)).toBe('2026.12.1-rc.2')
    expect(nextVersion('2026.12.1-beta.4', december, true)).toBe('2026.12.1-rc.1')
    expect(nextVersion('2026.12.1-rc.2', december)).toBe('2026.12.1')
    expect(nextVersion('2026.12.1-rc.2', january, true)).toBe('2027.1.0-rc.1')
  })
  it('always moves to a version that promotion accepts', () => {
    let version = '2026.12.0-rc.1'
    for (const [date, candidate] of [
      [december, true],
      [december, false],
      [december, false],
      [january, true],
      [january, false],
      [new Date('2027-10-05Z'), false],
      [new Date('2027-11-05Z'), false],
    ] as const) {
      const next = nextVersion(version, date, candidate)
      expect(() => promotion(next, 'f'.repeat(40), ['v' + version])).not.toThrow()
      version = next
    }
    expect(version).toBe('2027.11.0')
  })
  it('refuses a clock behind the current version and other version schemes', () => {
    expect(() => nextVersion('2027.1.0', december)).toThrow(/clock/)
    expect(() => nextVersion('0.1.0', december)).toThrow()
  })
  it('drafts an entry that cannot be published until it is edited', () => {
    const log = '# Changelog\n\nIntro.\n\n## 2026.12.0\n\n- First\n'
    const draft = draftEntry(log, '2026.12.1', ['fix: Repair sync'])
    expect(() => releaseNotes('2026.12.1', draft)).toThrow(/draft notes/)
    expect(releaseNotes('2026.12.1', draft.replace(/- TODO.*\n/, ''))).toBe('- fix: Repair sync\n')
    expect(() => draftEntry(draft, '2026.12.1', ['again'])).toThrow()
  })
})

describe('telemetry consent', () => {
  it('requires explicit per-signal or general configuration and honors disablement', () => {
    const off = { metrics: 'none', traces: 'none', logs: 'none' }
    expect(signals({})).toEqual(off)
    expect(signals({ OTEL_SERVICE_NAME: 'lifebase', OTEL_EXPORTER_OTLP_HEADERS: 'test' })).toEqual(off)
    expect(signals({ OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'http://localhost:4318/v1/logs' })).toEqual({
      ...off,
      logs: 'otlp',
    })
    expect(signals({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://alloy', OTEL_LOGS_EXPORTER: 'none' })).toEqual(
      { metrics: 'otlp', traces: 'otlp', logs: 'none' },
    )
    expect(
      signals({
        OTEL_SDK_DISABLED: 'TRUE',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://alloy',
        OTEL_METRICS_EXPORTER: 'prometheus',
      }),
    ).toEqual(off)
    expect(signals({ OTEL_METRICS_EXPORTER: 'prometheus' })).toEqual({ ...off, metrics: 'prometheus' })
  })
  it('rejects arbitrary browser attributes, excessive batches, high-cardinality labels and invalid times', () => {
    const item = { event: 'api', value: 5 }
    expect(batch.parse([item])).toEqual([item])
    for (const invalid of [
      [{ ...item, url: 'private' }],
      [{ ...item, event: 'private' }],
      Array(33).fill(item),
      [{ ...item, value: -1 }],
      [{ ...item, value: Infinity }],
    ])
      expect(batch.safeParse(invalid).success).toBe(false)
  })
})
describe('backup monitoring', () => {
  it('uses the server timezone and a grace period, and ignores disabled schedules', async () => {
    const { overdue } = await import('../packages/jobs/backup-health')
    const yesterday = Date.parse('2026-07-01T07:10Z')
    expect(overdue('', 0)).toBe(false)
    expect(overdue('0 3 * * *', yesterday, Date.parse('2026-07-02T07:14Z'), 'America/New_York')).toBe(
      false,
    )
    expect(overdue('0 3 * * *', yesterday, Date.parse('2026-07-02T07:16Z'), 'America/New_York')).toBe(
      true,
    )
    expect(
      overdue(
        '0 3 * * *',
        Date.parse('2026-07-02T07:01Z'),
        Date.parse('2026-07-02T08:00Z'),
        'America/New_York',
      ),
    ).toBe(false)
  })
  it('recognizes pre-upgrade manifests and distinguishes partial publication, failures, and drills', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lb-monitor-'))
    try {
      const name = 'lifebase-2026-12-21T05-29-25-517Z'
      await mkdir(join(dir, name))
      await writeFile(
        join(dir, name, 'manifest.json'),
        JSON.stringify({ format: 1, dump: 'a'.repeat(64), bytes: 16384 }),
      )
      const partial = join(dir, 'lifebase-2026-12-21T06-29-25-517Z')
      await mkdir(partial)
      await writeFile(join(partial, 'manifest.json'), '{')
      vi.stubEnv('LIFEBASE_BACKUPS_DIR', dir)
      vi.stubEnv('LIFEBASE_BACKUP_PROVIDER', 's3')
      vi.stubEnv('LIFEBASE_BACKUP_S3_BUCKET', 'canary-private')
      vi.resetModules()
      const settings = new Map<string, string>()
      vi.doMock('../packages/db/cluster', () => ({
        current: undefined,
        readControl: async (key: string) => settings.get(key),
        writeControl: async (key: string, value: string) => {
          settings.set(key, value)
        },
      }))
      const { backupHealth, mark } = await import('../packages/jobs/backup-health')
      expect(await backupHealth()).toMatchObject({
        local: Date.parse('2026-12-21T05:29:25.517Z'),
        bytes: 16384,
        s3: 0,
      })
      await mark('local', 1024)
      await mark('lastFailure')
      expect(await backupHealth()).toMatchObject({ s3: 0, lastSuccess: 0, bytes: 1024 })
      await mark('s3')
      await mark('lastSuccess')
      expect((await backupHealth()).s3Drill).toBe(0)
      await mark('s3Drill')
      expect((await backupHealth()).s3Drill).toBeGreaterThan(0)
      vi.stubEnv('LIFEBASE_BACKUP_S3_BUCKET', 'different')
      expect(await backupHealth()).toMatchObject({ s3: 0, s3Drill: 0 })
      expect(settings.get('health')).not.toContain('canary-private')
    } finally {
      vi.doUnmock('../packages/db/cluster')
      vi.unstubAllEnvs()
      vi.resetModules()
      await rm(dir, { recursive: true, force: true })
    }
  })
})
describe('GitHub drafts', () => {
  it('encodes report parameters matching the issue forms without allowing URL injection', async () => {
    for (const kind of ['bug', 'feature'] as const) {
      const { url, report } = issue(
        kind,
        'Save & reload #2',
        '?secret=☕&labels=oops',
        'Expected',
        'Steps',
        '',
      )
      const draft = new URL(url)
      expect(draft.origin + draft.pathname).toBe('https://github.com/dillonbrowne/lifebase/issues/new')
      const form: unknown = parse(await readFile('.github/ISSUE_TEMPLATE/' + kind + '.yml', 'utf8'))
      expect(form).toMatchObject({
        body: expect.arrayContaining([expect.objectContaining({ id: 'report' })]),
      })
      expect(Object.fromEntries(draft.searchParams)).toEqual({
        template: kind + '.yml',
        title: 'Save & reload #2',
        report,
      })
    }
  })
  it('keeps long content out of the URL and only shares explicitly safe diagnostics', () => {
    const { url, report, copy } = issue('bug', 'Bug', '🔒'.repeat(350), '', '', '')
    expect(report).toContain('🔒')
    expect(copy).toBe(true)
    expect(new URL(url).searchParams.has('report')).toBe(false)
    const info = diagnostics(
      { version: '1.0.0', revision: 'dev' },
      'Chrome/159.23 private-token',
      'Light',
      'Forest',
      'SERVER_ERROR private-token',
    )
    expect(info).toContain('Chrome 159')
    expect(info).not.toContain('private-token')
  })
  it('retains server-generated error references in the SDK', async () => {
    const requestId = crypto.randomUUID()
    const error = { status: 503, code: 'UNAVAILABLE', message: 'Unavailable', requestId }
    vi.stubGlobal('fetch', async () => Response.json({ error }, { status: 503 }))
    try {
      await expect(new Lifebase().health()).rejects.toMatchObject(error)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
