import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import manifest from '../package.json' with { type: 'json' }
import { repository } from '../packages/content/project.ts'

const number = '(0|[1-9][0-9]*)'
// Calendar versions, YYYY.M.N. npm and Helm need three numbers without leading zeros.
const versionPattern = new RegExp(
  `^(20[0-9]{2})\\.([1-9]|1[0-2])\\.${number}(?:-(alpha|beta|rc)\\.${number})?$`,
)
export function parseVersion(version: string) {
  const match = versionPattern.exec(version)
  assert(match, `${version} is not a YYYY.M.N version`)
  const [, year, month, count, stage, build] = match
  return {
    year: Number(year),
    month: Number(month),
    count: Number(count),
    stage,
    build: Number(build ?? 0),
  }
}
export function promotion(version: string, sha: string, tags: string[], imageOnly = false) {
  const match = versionPattern.exec(version)
  assert(match && version.length <= 128, 'Invalid release version')
  assert.match(sha, /^[a-f0-9]{40}$/)
  if (imageOnly) return [`sha-${sha}`]
  const [, year, month, , stage] = match
  assert(year && month)
  const rank = (parts: RegExpExecArray) => [
    ...parts.slice(1, 4).map((n) => BigInt(n)),
    BigInt(['alpha', 'beta', 'rc', 'stable'].indexOf(parts[4] ?? 'stable')),
    BigInt(parts[5] ?? 0),
  ]
  const current = rank(match)
  for (const tag of tags) {
    if (!tag.startsWith('v')) continue
    const parsed = versionPattern.exec(tag.slice(1))
    if (!parsed) continue
    const prior = rank(parsed)
    const index = current.findIndex((value, i) => value !== prior[i])
    const next = current[index],
      previous = prior[index]
    assert(
      next !== undefined && previous !== undefined && next > previous,
      `Release must be newer than ${tag}`,
    )
  }
  return stage
    ? [version, stage === 'alpha' ? 'alpha' : 'beta']
    : [version, `${year}.${month}`, year, 'latest']
}

// Accept plain headings and linked, dated headings.
export function releaseNotes(version: string, changelog: string) {
  assert.match(version, versionPattern)
  const entries = changelog.replaceAll('\r\n', '\n').split(/^## /m).slice(1)
  const headings = entries.map((entry) =>
    /^(?:\[([^\]]+)\]\(https:\/\/[^)]+\)|([^\s]+))(?: \(\d{4}-\d{2}-\d{2}\))?$/.exec(
      entry.split('\n')[0] ?? '',
    ),
  )
  const versions = headings.map((match) => match?.[1] ?? match?.[2])
  assert.equal(versions[0], version, 'The first changelog heading must match package.json')
  assert.equal(versions.filter((v) => v === version).length, 1, 'Duplicate release notes')
  const body = entries[0]?.split('\n').slice(1).join('\n').trim()
  assert(body, 'Missing release notes')
  assert.match(body, /^[-*] \S/m, 'Add at least one release note')
  assert.doesNotMatch(body, /\b(?:TBD|TODO|unreleased)\b/i, 'Resolve draft notes before shipping')
  // GitHub Release descriptions have no repository-relative base. Keep the
  // downloadable notes identical and point to this exact version of the docs.
  return body.replaceAll('](docs/', `](${repository}/blob/v${version}/docs/`) + '\n'
}

export function pinCompose(compose: string, digest: string) {
  assert.match(digest, /^sha256:[a-f0-9]{64}$/)
  const image = 'ghcr.io/dillonbrowne/lifebase'
  const parts = compose.split(`${image}:${manifest.version}}`)
  assert.equal(parts.length, 3, 'Expected both application and sandbox image references')
  return parts.join(`${image}@${digest}}`)
}

// Published charts reference the signed index, never a tag.
export function pinChart(values: string, digest: string) {
  assert.match(digest, /^sha256:[a-f0-9]{64}$/)
  const parts = values.split("\n  digest: ''\n")
  assert.equal(parts.length, 2, 'Expected one empty chart image digest')
  return parts.join(`\n  digest: ${digest}\n`)
}

// The promotion runner installs no dependencies, so read the two scalar lines directly.
export function checkChart(chart: string, version: string) {
  for (const key of ['version', 'appVersion'])
    assert.equal(
      new RegExp(`^${key}: (\\S+)`, 'm').exec(chart)?.[1],
      version,
      `Helm chart ${key} is out of sync`,
    )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_ENV, GITHUB_SHA, RELEASE_VERSION } = process.env
  checkChart(readFileSync('deploy/helm/lifebase/Chart.yaml', 'utf8'), manifest.version)
  const notes = releaseNotes(manifest.version, readFileSync('CHANGELOG.md', 'utf8'))
  const mode = process.argv[2]
  if (mode === '--publish') {
    assert(GITHUB_ENV && GITHUB_SHA)
    assert.equal(RELEASE_VERSION, manifest.version, 'Confirm the exact version without a v prefix')
    const tags = execFileSync('git', ['tag', '--list', 'v*'], { encoding: 'utf8' }).split('\n')
    const aliases = promotion(manifest.version, GITHUB_SHA, tags, process.env['IMAGE_ONLY'] === 'true')
    appendFileSync(GITHUB_ENV, `VERSION=${manifest.version}\nALIASES=${aliases.join(' ')}\n`)
    writeFileSync('release-notes.md', notes)
  } else if (mode === '--baseline') {
    const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim()
    assert.equal(
      git('rev-parse', '--is-shallow-repository'),
      'false',
      'Fetch full history before choosing an upgrade baseline',
    )
    const stable = git('tag', '-l', 'v*', '--sort=-version:refname', '--merged', 'HEAD')
      .split('\n')
      .find((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
    // The private development root predates the runnable image. A clean
    // distribution starts at its own reviewed root, without that history.
    const initial = '98624b1ab0717b8f97220754c17bea6d695f53e3'
    const root = git('rev-list', '--first-parent', '--max-parents=0', 'HEAD')
    const baseline =
      stable ??
      (spawnSync('git', ['merge-base', '--is-ancestor', initial, 'HEAD']).status === 0 ? initial : root)
    console.log(git('rev-parse', '--verify', `${baseline}^{commit}`))
  } else if (mode === '--pin') {
    const digest = process.env['RELEASE_DIGEST'] ?? ''
    for (const [file, pin] of [
      ['dist/release/compose.yaml', pinCompose],
      ['dist/chart/values.yaml', pinChart],
    ] as const)
      writeFileSync(file, pin(readFileSync(file, 'utf8'), digest))
  } else {
    assert.equal(mode, '--notes')
    process.stdout.write(notes)
  }
}
