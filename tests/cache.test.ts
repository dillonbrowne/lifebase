import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { Cache } from '../packages/cache'

const store = vi.hoisted(() => new Map<string, Buffer>())
vi.mock('ioredis', () => ({
  Redis: class {
    status = 'ready'
    on() {}
    async connect() {}
    async getrangeBuffer(key: string) {
      return store.get(key) ?? Buffer.alloc(0)
    }
    async set(key: string, value: Buffer) {
      store.set(key, value)
    }
  },
}))
const scope = { tenant: 'workspace', id: 'alice' }
const schema = z.array(z.number())
let cache: Cache
beforeEach(() => {
  store.clear()
  cache = new Cache()
})
afterEach(() => {
  vi.useRealTimers()
})

it('bypasses absent and malformed cache configuration without swallowing source errors', async () => {
  for (const [url, status] of [
    ['', 'disabled'],
    ['not a url', 'degraded'],
    ['http://wrong', 'degraded'],
  ] as const) {
    cache = new Cache()
    cache.start(url)
    const source = vi.fn(async () => {
      throw Error('provider unavailable')
    })
    await expect(cache.remember('embedding', scope, [], schema, source)).rejects.toThrow(
      'provider unavailable',
    )
    expect(source).toHaveBeenCalledTimes(1)
    expect((await cache.health()).status).toBe(status)
    expect(store.size).toBe(0)
  }
})
it('returns fresh values when a cache write fails or exceeds the entry limit', async () => {
  vi.useFakeTimers()
  cache.start('redis://localhost')
  const get = () => cache.remember('catalog', scope, [], schema, async () => [3])
  const failure = vi.spyOn(store, 'set').mockImplementationOnce(() => {
    throw Error('out of memory')
  })
  try {
    expect(await get()).toEqual([3])
    expect(store.size).toBe(0)
  } finally {
    failure.mockRestore()
  }
  expect(await get()).toEqual([3])
  expect(store.size).toBe(0)
  vi.advanceTimersByTime(1000)
  const large = 'a'.repeat(512 * 1024)
  expect(await cache.remember('catalog', scope, [], z.string(), async () => large)).toBe(large)
  expect(store.size).toBe(0)
  expect(await get()).toEqual([3])
  expect(store.size).toBe(1)
})
it('bypasses a stalled socket after one failed read and resumes when the cooldown ends', async () => {
  vi.useFakeTimers()
  cache.start('redis://localhost')
  const get = () => cache.remember('embedding', scope, ['test'], schema, async () => [1])
  const reads = vi.spyOn(store, 'get').mockImplementationOnce(() => {
    throw Error('timeout')
  })
  try {
    await get()
    await get()
    expect(reads).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1000)
    await get()
    expect(reads).toHaveBeenCalledTimes(2)
    expect(store.size).toBe(1)
  } finally {
    reads.mockRestore()
  }
})
it('binds encrypted values to the worker, principal, workspace, credential and exact input', async () => {
  cache.start('redis://localhost')
  let calls = 0
  const get = (p: typeof scope & { credential?: string }, query = 'private query') =>
    cache.remember('embedding', p, [query], schema, async () => [++calls])
  expect(await get(scope)).toEqual([1])
  expect(await get(scope)).toEqual([1])
  expect(await get({ ...scope, id: 'bob' })).toEqual([2])
  expect(await get({ ...scope, tenant: 'other' })).toEqual([3])
  expect(await get({ ...scope, credential: 'key' })).toEqual([4])
  expect(await get(scope, 'Private query')).toEqual([5])
  const [first, second] = Array.from(store.keys())
  if (!first || !second) throw Error('expected separate entries')
  expect(first).toMatch(/^lb:v1:[a-f0-9]{64}$/)
  store.set(first, store.get(second) ?? Buffer.alloc(0))
  expect(await get(scope)).toEqual([6])
  store.set(first, Buffer.from('broken'))
  expect(await get(scope)).toEqual([7])
  cache = new Cache()
  cache.start('redis://localhost')
  expect(await get(scope)).toEqual([8])
})
it('enforces expiry independently of server TTL and only caches valid successes', async () => {
  vi.useFakeTimers()
  cache.start('redis://localhost')
  const get = () => cache.remember('catalog', scope, ['secret'], schema, async () => [Date.now()])
  const first = await get()
  vi.advanceTimersByTime(59000)
  expect(await get()).toEqual(first)
  vi.advanceTimersByTime(1000)
  expect(await get()).not.toEqual(first)
  await expect(
    cache.remember('catalog', scope, ['other'], schema, async () => {
      throw Error('offline')
    }),
  ).rejects.toThrow('offline')
  expect(store.size).toBe(1)
})
