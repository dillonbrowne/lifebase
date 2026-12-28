import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { updateChecker } from '../apps/api/updates'

const published = (version: string) => ({
  tag_name: 'v' + version,
  immutable: true,
  draft: false,
  prerelease: version.includes('-'),
  published_at: '2026-12-24T19:02:51Z',
})

beforeEach(() => vi.stubEnv('LIFEBASE_UPDATE_CHECK', 'true'))
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('checks the stable feed without sending the installed version or credentials', async () => {
  const fetch = vi.fn(async () => Response.json(published('2027.1.0')))
  vi.stubGlobal('fetch', fetch)
  expect(await updateChecker('2026.12.19')()).toBe('2027.1.0')
  expect(fetch).toHaveBeenCalledWith(
    'https://api.github.com/repos/dillonbrowne/lifebase/releases/latest',
    {
      headers: { 'User-Agent': 'Lifebase', Accept: 'application/vnd.github+json' },
      redirect: 'error',
      signal: expect.any(AbortSignal),
    },
  )
})

it.each([
  published('2026.12.1'),
  published('2026.9.99'),
  published('2027.1.0-rc.1'),
  published('2027.01.0'),
  { ...published('2027.1.0'), draft: true },
  { ...published('2027.1.0'), immutable: false },
  { ...published('2027.1.0'), published_at: null },
  { ...published('2027.1.0'), prerelease: true },
])('ignores ineligible stable update %j', async (release) => {
  vi.stubGlobal('fetch', async () => Response.json(release))
  expect(await updateChecker('2026.12.1')()).toBeUndefined()
})

it('compares numeric prerelease identifiers, ignores less mature builds and offers the final release', async () => {
  const fetch = vi.fn(async () =>
    Response.json([
      published('2027.1.0-beta.1'),
      published('2026.12.0-rc.10'),
      published('2026.12.0-rc.9'),
    ]),
  )
  vi.stubGlobal('fetch', fetch)
  expect(await updateChecker('2026.12.0-rc.9')()).toBe('2026.12.0-rc.10')
  fetch.mockResolvedValueOnce(Response.json([published('2026.12.0')]))
  expect(await updateChecker('2026.12.0-rc.10')()).toBe('2026.12.0')
})

it('coalesces checks, caches failures and picks up releases after the cache expires', async () => {
  vi.useFakeTimers()
  const fetch = vi.fn(async () => Response.json(published('2027.1.1')))
  fetch.mockRejectedValueOnce(new Error('Offline'))
  vi.stubGlobal('fetch', fetch)
  const check = updateChecker('2027.1.0')
  expect(await Promise.all([check(), check()])).toEqual([undefined, undefined])
  expect(await check()).toBeUndefined()
  expect(fetch).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(6 * 60 * 60 * 1000)
  expect(await check()).toBe('2027.1.1')
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('does not contact GitHub when disabled or running an unversioned build', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  expect(await updateChecker('dev')()).toBeUndefined()
  vi.stubEnv('LIFEBASE_UPDATE_CHECK', 'false')
  expect(await updateChecker('2027.1.0')()).toBeUndefined()
  expect(fetch).not.toHaveBeenCalled()
})
