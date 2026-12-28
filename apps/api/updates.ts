import { z } from 'zod'
import { newer, sameOrLaterStage, versionPattern } from '../../packages/content/version'

const releases = 'https://api.github.com/repos/dillonbrowne/lifebase/releases'
const published = z.object({
  tag_name: z.string().startsWith('v').max(129),
  immutable: z.literal(true),
  draft: z.literal(false),
  prerelease: z.boolean(),
  published_at: z.iso.datetime(),
})

async function latest(installed: RegExpExecArray) {
  // GitHub's /latest deliberately excludes prereleases.
  const preview = !!installed[4]
  const response = await fetch(releases + (preview ? '?per_page=5' : '/latest'), {
    headers: { 'User-Agent': 'Lifebase', Accept: 'application/vnd.github+json' },
    redirect: 'error',
    signal: AbortSignal.timeout(3000),
  })
  if (!response.ok) return
  const data: unknown = await response.json()
  const entries = preview ? z.array(z.unknown()).parse(data) : [data]
  let best = installed
  for (const item of entries) {
    const release = published.safeParse(item).data
    if (!release) continue
    const candidate = versionPattern.exec(release.tag_name.slice(1))
    if (!candidate || release.prerelease !== !!candidate[4]) continue
    if (sameOrLaterStage(candidate, installed) && newer(candidate, best)) best = candidate
  }
  return best === installed ? undefined : best[0]
}

// One shared request per API process, including concurrent opens and failed checks.
// Only the public version is returned; the upgrade destination is fixed in Studio.
export function updateChecker(version: string) {
  const installed = versionPattern.exec(version)
  let cached: { expires: number; result: Promise<string | undefined> } | undefined
  return () => {
    if (!installed || process.env['LIFEBASE_UPDATE_CHECK'] === 'false') return
    if (!cached || Date.now() >= cached.expires) {
      cached = {
        expires: Date.now() + 6 * 60 * 60 * 1000,
        result: latest(installed).catch(() => undefined),
      }
    }
    return cached.result
  }
}
