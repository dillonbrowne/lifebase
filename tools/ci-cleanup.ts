import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

type Cache = { id: number; ref: string; size_in_bytes: number }

// Cache keys can be identical across refs. Delete only numeric IDs from the
// initial inventory, never by key, age, or a prefix shared with another branch.
export function inactiveCaches(caches: Cache[], branches: Set<string>, closed: Set<number>) {
  if (!branches.has('main')) throw Error('Incomplete branch inventory')
  return caches.filter(({ ref, id }) => {
    if (!Number.isSafeInteger(id) || id <= 0) throw Error('Invalid cache ID')
    const pull = /^refs\/pull\/([1-9]\d*)\/merge$/.exec(ref)
    if (pull) return closed.has(Number(pull[1]))
    const branch = /^refs\/heads\/(.+)$/.exec(ref)
    return !!branch?.[1] && !branches.has(branch[1])
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repo = 'repos/dillonbrowne/lifebase'
  const rows = (path: string, filter: string) =>
    execFileSync('gh', ['api', '--paginate', `${repo}/${path}`, '--jq', filter], {
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean)
  const caches: Cache[] = rows('actions/caches?per_page=100', '.actions_caches[] | @json').map((row) =>
    JSON.parse(row),
  )
  const branches = rows('branches?per_page=100', '.[].name')
  const closed = rows('pulls?state=closed&per_page=100', '.[].number').map(Number)
  const stale = inactiveCaches(caches, new Set(branches), new Set(closed))
  const apply = process.argv[2] === '--apply'
  if (apply) {
    for (const { id } of stale)
      execFileSync('gh', ['api', '-X', 'DELETE', `${repo}/actions/caches/${id}`])
  }
  const bytes = stale.reduce((total, cache) => total + cache.size_in_bytes, 0)
  const message = `${apply ? 'Removed' : 'Would remove'} ${stale.length} inactive caches (${(bytes / 2 ** 30).toFixed(2)} GiB).`
  console.log(message)
  const summary = process.env['GITHUB_STEP_SUMMARY']
  if (summary) appendFileSync(summary, message + '\n')
}
