import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import manifest from '../package.json' with { type: 'json' }
import releases from '../.github/release-please-manifest.json' with { type: 'json' }

const number = '(0|[1-9][0-9]*)'
const versionPattern = new RegExp(`^${number}\\.${number}\\.${number}(?:-(alpha|beta|rc)\\.${number})?$`)
export function promotion(version: string, sha: string, publish: boolean, tags: string[]) {
  const match = versionPattern.exec(version)
  assert(match && version.length <= 128, 'Invalid release version')
  assert.match(sha, /^[a-f0-9]{40}$/)
  if (!publish) return [`sha-${sha}`, 'edge']
  const [, major, minor, , stage] = match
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
    assert(index >= 0 && current[index]! > prior[index]!, `Release must be newer than ${tag}`)
  }
  return stage ? [version, 'beta'] : [version, `${major}.${minor}`, major!, 'latest']
}

// Runs before dependencies are installed, so read the two scalar lines directly.
export function checkChart(chart: string, version: string) {
  for (const key of ['version', 'appVersion'])
    assert.equal(
      new RegExp(`^${key}: (\\S+)`, 'm').exec(chart)?.[1],
      version,
      `Helm chart ${key} is out of sync`,
    )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_ENV, GITHUB_SHA, RELEASE } = process.env
  assert(GITHUB_ENV && GITHUB_SHA && (RELEASE === 'true' || RELEASE === 'false'))
  assert.equal(manifest.version, releases['.'], 'Release Please manifest is out of sync')
  checkChart(readFileSync('deploy/helm/lifebase/Chart.yaml', 'utf8'), manifest.version)
  const tags = execFileSync('git', ['tag', '--list', 'v*'], { encoding: 'utf8' }).split('\n')
  const aliases = promotion(manifest.version, GITHUB_SHA, RELEASE === 'true', tags)
  appendFileSync(GITHUB_ENV, `VERSION=${manifest.version}\nALIASES=${aliases.join(' ')}\n`)
}
