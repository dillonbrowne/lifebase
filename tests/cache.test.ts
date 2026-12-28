import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { Cache, cacheConfig } from '../packages/cache'
import { runtimeConfig } from '../packages/db/runtime'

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
it('uses the same storage, pool limits and configuration validation for every role', () => {
  const env = {
    LIFEBASE_ROLE: 'api',
    DATABASE_URL: 'postgres://localhost/db',
    LIFEBASE_URL: 'http://localhost',
    LIFEBASE_PASSWORD: 'test',
    LIFEBASE_STORAGE: 'postgres',
    BETTER_AUTH_SECRET: 's'.repeat(32),
    LIFEBASE_WRAPPING_KEY: 'e'.repeat(64),
  }
  const defaults = runtimeConfig({})
  expect(defaults.origin).toBe('http://localhost:4310')
  expect(runtimeConfig({ LIFEBASE_LOCAL_PORT: '54321' }).origin).toBe('http://localhost:54321')
  expect(runtimeConfig({ LIFEBASE_URL: 'http://127.0.0.1:4310' })).toMatchObject({
    origin: 'http://127.0.0.1:4310',
    implicitOrigin: false,
  })
  expect(defaults).toMatchObject({ migrate: true, api: true, background: true, storage: 'postgres' })
  expect(runtimeConfig({ LIFEBASE_CLUSTER: 'false', LIFEBASE_STORAGE: 'local' })).toEqual(defaults)
  expect(runtimeConfig({ LIFEBASE_CLUSTER: 'true' })).toEqual(defaults)
  expect(runtimeConfig(env)).toMatchObject({ migrate: false, api: true, background: false })
  expect(runtimeConfig({ ...env, LIFEBASE_ROLE: 'worker' })).toMatchObject({
    api: false,
    background: true,
  })
  for (const role of ['all', 'api', 'worker', 'migrate', 'maintenance']) {
    const config = { ...env, LIFEBASE_ROLE: role }
    expect(runtimeConfig(config)).toMatchObject({
      database: defaults.database,
      auth: defaults.auth,
      jobs: defaults.jobs,
      storage: 'postgres',
    })
    for (const override of [
      { LIFEBASE_STORAGE: 'invalid' },
      { LIFEBASE_DB_POOL: '2' },
      { LIFEBASE_WRAPPING_KEY: 'invalid' },
      { BETTER_AUTH_SECRET: 'invalid' },
      { LIFEBASE_TRIAL_DATABASE: 'other' },
      { LIFEBASE_URL: 'https://example.org/path' },
      { LIFEBASE_ROLE: 'wrong' },
    ])
      expect(() => runtimeConfig({ ...config, ...override })).toThrow()
  }
  expect(cacheConfig({}, 'redis://localhost').mode).toBe('valkey')
  expect(cacheConfig({ LIFEBASE_CACHE_MODE: 'off' }, 'redis://localhost').mode).toBe('off')
})
it('partitions provider credentials across rotations and shares only within a deployment epoch', () => {
  const namespace = (epoch: string, token: string) => {
    const worker = new Cache()
    worker.start('redis://localhost', epoch, { LIFEBASE_CACHE_KEY: '2'.repeat(64) })
    return worker.providerNamespace(token)
  }
  const id = namespace('initial', 'private')
  expect(id).toMatch(/^[a-f0-9]{64}$/)
  expect(namespace('initial', 'private')).toBe(id)
  expect(namespace('initial', 'changed')).not.toBe(id)
  expect(namespace('next', 'private')).not.toBe(id)
  expect(namespace('initial', '')).toBe('')
})
it('bounds L1, promotes recent entries, and never returns mutable shared values', async () => {
  cache.start('', undefined, { LIFEBASE_CACHE_MODE: 'memory', LIFEBASE_CACHE_MAX_MEMORY_MB: '1' })
  let calls = 0
  const get = (key: string) =>
    cache.remember('catalog', scope, [key], z.array(z.string()), async () => [
      String(++calls),
      'x'.repeat(400000),
    ])
  const first = await get('a')
  first[0] = 'changed'
  await get('b')
  expect((await get('a'))[0]).toBe('1')
  await get('c')
  expect((await get('b'))[0]).toBe('4')
  expect((await cache.health()).memoryBytes).toBeLessThan(1048576)
  expect(store.size).toBe(0)
})
it('shares only within the same deployment epoch and coalesces identical reads including failed loads', async () => {
  const env = { LIFEBASE_CACHE_KEY: '1'.repeat(64), LIFEBASE_CACHE_MODE: 'hybrid' }
  const worker = (epoch: string) => {
    const instance = new Cache()
    instance.start('redis://localhost', epoch, env)
    return instance
  }
  const a = worker('one')
  const fail = vi.fn(async () => {
    throw Error('offline')
  })
  const requests = await Promise.allSettled(
    Array.from({ length: 5 }, () => a.remember('embedding', scope, ['q'], schema, fail)),
  )
  expect(requests.every((x) => x.status === 'rejected')).toBe(true)
  expect(fail).toHaveBeenCalledTimes(1)
  let calls = 0
  const get = (c: Cache) => c.remember('embedding', scope, ['q'], schema, async () => [++calls])
  expect(await get(a)).toEqual([1])
  expect(await get(worker('one'))).toEqual([1])
  expect(await get(worker('two'))).toEqual([2])
  expect(await get(a)).toEqual([1])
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
