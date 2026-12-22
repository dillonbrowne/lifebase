import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { inactiveCaches } from '../tools/ci-cleanup'
import { scope } from '../tools/ci-scope'

describe('CI change selection', () => {
  const docs = ['README.md', 'docs/UPGRADES.md', 'apps/site/src/pages/ai.astro']
  it('only shortens pure content PRs', () => {
    expect(scope('pull_request', docs)).toBe('site')
    for (const event of ['push', 'workflow_dispatch', 'schedule', 'merge_group'])
      expect(scope(event, docs)).toBe('full')
    expect(scope('pull_request', [])).toBe('full')
    for (const other of [
      'Dockerfile',
      '.github/workflows/ci.yml',
      'apps/site/package.json',
      'apps/site/tests/site.mjs',
      'apps/api/app.ts',
      'packages/db/index.ts',
      'docs/unusual\nname.md',
    ])
      expect(scope('pull_request', [other, ...docs])).toBe('full')
  })

  const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8'))
  const required: string[] = workflow.jobs.gate.needs
  const runtime = ['tests', 'components', 'observability', 'images']
  function passes(
    lane: string,
    overrides: Record<string, string> = {},
    event = 'pull_request',
    privateRepo = false,
  ) {
    const needs = Object.fromEntries(
      required.map((name) => [
        name,
        {
          result: overrides[name] ?? (lane === 'site' && runtime.includes(name) ? 'skipped' : 'success'),
          outputs: name === 'plan' ? { scope: lane } : {},
        },
      ]),
    )
    const result = spawnSync('jq', ['-e', '-f', 'tools/ci-gate.jq'], {
      input: JSON.stringify(needs),
      env: { ...process.env, GITHUB_EVENT_NAME: event, PRIVATE: String(privateRepo) },
    })
    if (result.error) throw result.error
    return result.status === 0
  }
  it('fails closed on missing scope, failed planning or unapproved skips', () => {
    expect(passes('full')).toBe(true)
    expect(passes('site')).toBe(true)
    expect(passes('site', {}, 'workflow_dispatch')).toBe(false)
    expect(passes('')).toBe(false)
    expect(passes('site', { plan: 'failure' })).toBe(false)
    expect(passes('site', { security: 'skipped' })).toBe(false)
    expect(passes('site', { site: 'cancelled' })).toBe(false)
    expect(passes('full', { codeql: 'skipped' }, 'push', true)).toBe(true)
    for (const name of required) expect(passes('full', { [name]: 'skipped' })).toBe(false)
  })
})

describe('cache reclamation', () => {
  it('preserves live and unknown refs even when their cache keys match inactive entries', () => {
    const caches = [
      'refs/heads/main',
      'refs/heads/feature/active',
      'refs/heads/feature/gone',
      'refs/pull/1/merge',
      'refs/pull/10/merge',
      'refs/pull/1/head',
      'refs/tags/v1',
    ].map((ref, i) => ({ ref, id: i + 1, key: 'same', size_in_bytes: 10 }))
    const branches = new Set(['main', 'feature/active'])
    const closed = new Set([1])
    expect(inactiveCaches(caches, branches, closed).map((c) => c.id)).toEqual([3, 4])
    expect(() => inactiveCaches(caches, new Set(), closed)).toThrow('Incomplete branch inventory')
  })
})

describe('image verification', () => {
  it('propagates a concurrent scan or Compose failure before promotion', () => {
    // Use the arm64 lane to exercise the real wait/exit behavior without kind.
    const dir = mkdtempSync(join(tmpdir(), 'lifebase-ci-'))
    try {
      for (const failure of ['none', 'scan', 'compose']) {
        const check = spawnSync(
          'bash',
          [
            '-c',
            `
          df() { printf 'filesystem\\nroot 0 0 99999999\\n'; }
          docker() { echo "$*"; }
          sudo() { exit 99; }
          node() { if [[ "$1" == -p ]]; then echo version; else [[ "$FAIL" != compose ]]; fi; }
          trivy() { [[ "$FAIL" != scan ]]; }
          source tools/ci-images.sh
        `,
          ],
          {
            encoding: 'utf8',
            env: {
              PATH: '/usr/bin:/bin',
              ARCH: 'arm64',
              RUNNER_ENVIRONMENT: 'github-hosted',
              RUNNER_TEMP: dir,
              GITHUB_STEP_SUMMARY: join(dir, 'summary'),
              GITHUB_REF: 'refs/pull/1/merge',
              GITHUB_EVENT_NAME: 'pull_request',
              GITHUB_SHA: 'a'.repeat(40),
              FAIL: failure,
            },
          },
        )
        expect(check.status, check.stderr).toBe(failure === 'none' ? 0 : 1)
        expect(check.stdout).toContain('--cache-from')
        expect(check.stdout).not.toContain('--cache-to')
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
