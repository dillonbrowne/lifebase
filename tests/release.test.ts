import { describe, expect, it, vi } from 'vitest'
import { readFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import { signals } from '../packages/observability/config'
import { batch } from '../packages/contracts/health'
import { diagnostics, issue } from '../apps/studio/issues'
import { Lifebase } from '../packages/sdk'
import manifest from '../package.json' with { type: 'json' }
import { checkChart, promotion } from '../tools/release'

describe('registry promotion', () => {
  const sha = 'f'.repeat(40)
  it('keeps edge and release candidates out of stable channels', () => {
    expect(promotion('0.1.0', sha, false, ['v0.1.0'])).toEqual([`sha-${sha}`, 'edge'])
    expect(promotion('0.1.0-rc.10', sha, true, ['v0.1.0-rc.9'])).toEqual(['0.1.0-rc.10', 'beta'])
    expect(promotion('0.1.0', sha, true, ['v0.1.0-rc.10'])).toEqual(['0.1.0', '0.1', '0', 'latest'])
  })
  it('rejects duplicates, regressions and invalid tag inputs before pushing', () => {
    for (const version of ['0.1.0', '0.0.9', '0.1.0-beta.1', '1.0.0-rc.01', '01.0.0', '1.0.0\nlatest']) {
      expect(() => promotion(version, sha, true, ['v0.1.0'])).toThrow()
    }
  })
  it('requires the Helm chart to match the application version', async () => {
    const chart = await readFile('deploy/helm/lifebase/Chart.yaml', 'utf8')
    expect(() => checkChart(chart, manifest.version)).not.toThrow()
    expect(() =>
      checkChart(chart.replace(/^version: \S+/m, 'version: 9.9.9'), manifest.version),
    ).toThrow()
    expect(() =>
      checkChart(chart.replace(/^appVersion: \S+/m, 'appVersion: 9.9.9'), manifest.version),
    ).toThrow()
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
      expect(await readFile(join(dir, '.health.json'), 'utf8')).not.toContain('canary-private')
    } finally {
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
