import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import manifest from '../package.json' with { type: 'json' }
import { parseVersion } from './release.ts'

// Versions are YYYY.M.N: the UTC year and month, then a count within that month.
// A candidate and its stable release share a number while the month lasts.
export function nextVersion(current: string, now: Date, candidate = false) {
  const { year, month, count, stage, build } = parseVersion(current)
  const date = [now.getUTCFullYear(), now.getUTCMonth() + 1] as const
  const age = (date[0] - year) * 12 + date[1] - month
  assert(age >= 0, `${current} is dated after the current month. Check the clock.`)
  const base = `${date.join('.')}.${age > 0 ? 0 : stage ? count : count + 1}`
  if (!candidate) return base
  return `${base}-rc.${age === 0 && stage === 'rc' ? build + 1 : 1}`
}

export function draftEntry(changelog: string, version: string, subjects: string[]) {
  assert(!changelog.includes(`\n## ${version}\n`), `${version} is already in the changelog`)
  const start = changelog.indexOf('\n## ')
  assert(start >= 0, 'Expected an existing changelog entry')
  // "TODO" makes tools/release.ts refuse the entry until someone edits it.
  const notes = ['TODO: Rewrite these commits as release notes.', ...subjects].map((s) => `- ${s}`)
  return `${changelog.slice(0, start)}\n## ${version}\n\n${notes.join('\n')}\n${changelog.slice(start)}`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  assert(args.every((arg) => arg === '--rc') && args.length < 2, 'Usage: pnpm release:next [--rc]')
  const git = (...input: string[]) => execFileSync('git', input, { encoding: 'utf8' }).trim()
  const version = nextVersion(manifest.version, new Date(), args.includes('--rc'))
  const tag = `v${manifest.version}`
  assert(git('tag', '--list', tag), `Fetch tags first. ${tag} is missing or was never released.`)
  const subjects = git('log', '--no-merges', '--format=%s', `${tag}..HEAD`).split('\n').filter(Boolean)
  assert(subjects.length, `Nothing has changed since ${tag}`)
  const changelog = draftEntry(readFileSync('CHANGELOG.md', 'utf8'), version, subjects)
  for (const [file, pattern, count] of [
    ['package.json', /^( {2}"version": ")[^"]+/gm, 1],
    ['deploy/helm/lifebase/Chart.yaml', /^((?:version|appVersion): )\S+/gm, 2],
  ] as const) {
    const text = readFileSync(file, 'utf8')
    assert.equal(text.match(pattern)?.length, count, `Unexpected version lines in ${file}`)
    writeFileSync(
      file,
      text.replace(pattern, (_, prefix: string) => prefix + version),
    )
  }
  writeFileSync('CHANGELOG.md', changelog)
  console.log(`${manifest.version} → ${version}. Edit CHANGELOG.md, then open a pull request.`)
}
