import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import { Redis } from 'ioredis'
import { z } from 'zod'
import type { health } from '../contracts/health'
import { duration, meter } from '../observability'

const lifetime = { embedding: 300, catalog: 60 }
type Workload = keyof typeof lifetime
type Scope = { tenant: string; id: string; credential?: string; client?: string }
type CacheHealth = NonNullable<z.output<typeof health>['cache']>
const limit = 512 * 1024
const operations = meter.createCounter('lifebase.cache.operations')
const latency = duration('lifebase.cache.duration')
const memory = meter.createGauge('lifebase.cache.memory', { unit: 'By' })
const evictions = meter.createGauge('lifebase.cache.evictions')
const connected = meter.createGauge('lifebase.cache.connected')
const resident = meter.createGauge('lifebase.cache.resident', { unit: 'By' })
const modeSchema = z.enum(['off', 'memory', 'valkey', 'hybrid'])
type Mode = z.output<typeof modeSchema>
export function cacheConfig(env: NodeJS.ProcessEnv, endpoint?: string) {
  const mode = modeSchema.parse(env['LIFEBASE_CACHE_MODE'] || (endpoint ? 'valkey' : 'off'))
  const local = mode === 'memory' || mode === 'hybrid'
  const budget = local
    ? z.coerce.number().int().min(1).max(1024).default(32).parse(env['LIFEBASE_CACHE_MAX_MEMORY_MB']) *
      1024 *
      1024
    : 0
  return { mode, budget }
}

function open(endpoint: string) {
  const url = new URL(endpoint)
  if (
    !['redis:', 'rediss:'].includes(url.protocol) ||
    !url.hostname ||
    url.search ||
    url.hash ||
    !/^\/?\d*$/.test(url.pathname)
  )
    return
  const host = url.hostname.replace(/^\[|\]$/g, '')
  return new Redis({
    host,
    port: Number(url.port || 6379),
    db: Number(url.pathname.slice(1)),
    ...(url.username && { username: decodeURIComponent(url.username) }),
    ...(url.password && { password: decodeURIComponent(url.password) }),
    ...(url.protocol === 'rediss:' && {
      tls: { rejectUnauthorized: true, ...(!isIP(host) && { servername: host }) },
    }),
    lazyConnect: true,
    enableOfflineQueue: false,
    enableReadyCheck: false,
    autoResendUnfulfilledCommands: false,
    maxRetriesPerRequest: 0,
    connectTimeout: 500,
    commandTimeout: 50,
    socketTimeout: 1000,
    retryStrategy: (attempt) => Math.min(30000, 250 * 2 ** Math.min(attempt, 7)),
  })
}

// Single-instance keys die with the worker. Replicas use a deployment secret
// and a PostgreSQL epoch that is replaced at every activation or rollback.
export class Cache {
  private indexKey: Buffer = randomBytes(32)
  private dataKey: Buffer = randomBytes(32)
  private client: Redis | undefined
  private mode: Mode = 'off'
  private readonly local = new Map<string, Buffer>()
  private readonly pending = new Map<string, Promise<unknown>>()
  private budget = 0
  private used = 0
  private memoryHits = 0
  private coalesced = 0
  private writes = 0
  private retryAt = 0
  private hits = 0
  private misses = 0
  private bypasses = 0

  // A stalled socket can stay "ready" long after a command times out.
  // Don't charge every concurrent search the full timeout during that window.
  private defer() {
    this.retryAt = performance.now() + 1000
  }

  start(
    endpoint = process.env['LIFEBASE_CACHE_URL']?.trim(),
    epoch?: string,
    env: NodeJS.ProcessEnv = process.env,
  ) {
    if (this.mode !== 'off') return
    const { mode, budget } = cacheConfig(env, endpoint)
    this.mode = mode
    this.budget = budget
    if (mode === 'off' || mode === 'memory' || !endpoint) return
    if (epoch) {
      const seed = Buffer.from(
        z
          .string()
          .regex(/^[a-f0-9]{64}$/i)
          .parse(env['LIFEBASE_CACHE_KEY']),
        'hex',
      )
      const derive = (purpose: string) =>
        createHmac('sha256', seed).update(`lifebase:v1:${purpose}:${epoch}`).digest()
      this.indexKey = derive('index')
      this.dataKey = derive('data')
    }
    try {
      const client = open(endpoint)
      if (!client) return
      this.client = client
      // Never log provider errors, URLs or command arguments.
      client.on('error', () => this.defer())
      client.on('ready', () => {
        this.retryAt = 0
      })
      void client.connect().catch(() => this.defer())
    } catch {
      this.defer()
    }
  }

  close() {
    this.mode = 'off'
    this.local.clear()
    this.pending.clear()
    this.budget = 0
    this.memoryHits = this.hits = this.misses = this.bypasses = this.coalesced = 0
    this.used = 0
    this.retryAt = 0
    this.indexKey = randomBytes(32)
    this.dataKey = randomBytes(32)
    this.client?.disconnect()
    this.client = undefined
  }

  async health(): Promise<CacheHealth> {
    const client = this.client
    let stats: Pick<CacheHealth, 'bytes' | 'evicted'> = {}
    let responsive = false
    if (client?.status === 'ready' && performance.now() >= this.retryAt) {
      try {
        const info = await client.info()
        responsive = true
        const bytes = Number(/^used_memory:(\d+)/m.exec(info)?.[1])
        const evicted = Number(/^evicted_keys:(\d+)/m.exec(info)?.[1])
        if (Number.isFinite(bytes) && Number.isFinite(evicted)) {
          memory.record(bytes)
          evictions.record(evicted)
          stats = { bytes, evicted }
        }
      } catch (error) {
        // Managed providers may allow key operations without INFO.
        responsive = error instanceof Error && error.message.startsWith('NOPERM')
        if (!responsive) this.defer()
      }
    }
    const status =
      this.mode === 'off'
        ? 'disabled'
        : this.mode === 'memory' || (responsive && client?.status === 'ready')
          ? 'connected'
          : 'degraded'
    if (this.mode === 'valkey' || this.mode === 'hybrid')
      connected.record(Number(status === 'connected'))
    if (this.budget) resident.record(this.used)
    return {
      status,
      mode: this.mode,
      hits: this.hits,
      misses: this.misses,
      bypasses: this.bypasses,
      coalesced: this.coalesced,
      ...(this.budget && { memoryBytes: this.used, memoryHits: this.memoryHits }),
      ...stats,
    }
  }

  private evict(key: string) {
    const value = this.local.get(key)
    if (value) {
      this.used -= value.byteLength + 256
      this.local.delete(key)
    }
  }
  private retain(key: string, value: Buffer) {
    if (!this.budget) return
    this.evict(key)
    while (this.used + value.byteLength + 256 > this.budget) {
      const oldest = this.local.keys().next().value
      if (!oldest) return
      this.evict(oldest)
    }
    this.local.set(key, value)
    this.used += value.byteLength + 256
  }

  // Isolate provider accounts without serializing their tokens alongside
  // queries. Only the opaque namespace can enter a cache lookup.
  providerNamespace(token: string) {
    if (!token || this.mode === 'off') return ''
    return Buffer.from(hkdfSync('sha256', token, this.indexKey, 'lifebase:provider:v1', 32)).toString(
      'hex',
    )
  }

  async remember<T>(
    workload: Workload,
    scope: Scope,
    identity: readonly (string | number | null)[],
    schema: z.ZodType<T>,
    load: () => Promise<T>,
    localOnly = false,
  ): Promise<T> {
    if (this.mode === 'off') return load()
    const digest = createHmac('sha256', this.indexKey)
      .update(
        JSON.stringify([workload, scope.tenant, scope.id, scope.credential, scope.client, identity]),
      )
      .digest('hex')
    const key = `lb:v1:${digest}`
    const existing = this.pending.get(key)
    if (existing) {
      this.coalesced++
      operations.add(1, { workload, operation: 'read', outcome: 'coalesced' })
      return schema.parse(await existing)
    }
    const task = this.lookup(key, workload, schema, load, localOnly && this.mode === 'hybrid')
    if (this.pending.size >= 256) return task
    this.pending.set(key, task)
    try {
      return await task
    } finally {
      this.pending.delete(key)
    }
  }
  private async lookup<T>(
    key: string,
    workload: Workload,
    schema: z.ZodType<T>,
    load: () => Promise<T>,
    localOnly: boolean,
  ) {
    const client = localOnly ? undefined : this.client
    const remote = client?.status === 'ready' && performance.now() >= this.retryAt
    const report = (
      operation: 'read' | 'write',
      outcome: 'hit' | 'miss' | 'bypass' | 'invalid' | 'stored' | 'error' | 'oversize',
      start?: number,
    ) => {
      operations.add(1, { workload, operation, outcome })
      if (start !== undefined)
        latency.record((performance.now() - start) / 1000, { workload, operation })
    }
    if (!this.budget && !remote) {
      this.bypasses++
      report('read', 'bypass')
      return load()
    }
    const start = performance.now()
    const local = this.local.get(key)
    let raw: Buffer | undefined = local
    try {
      if (!raw && remote && client) raw = await client.getrangeBuffer(key, 0, limit)
    } catch {
      this.defer()
      this.bypasses++
      report('read', 'error', start)
      if (!this.budget) return load()
    }
    if (raw?.length && raw.length <= limit) {
      try {
        const cipher = createDecipheriv('aes-256-gcm', this.dataKey, raw.subarray(0, 12))
        cipher.setAAD(Buffer.from(key))
        cipher.setAuthTag(raw.subarray(12, 28))
        const plain = Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()])
        if (plain.readDoubleBE() > Date.now()) {
          const value = schema.parse(JSON.parse(plain.subarray(8).toString()))
          this.retain(key, raw)
          if (local) this.memoryHits++
          this.hits++
          report('read', 'hit', start)
          return value
        }
      } catch {
        // An invalid, expired or misbound value is replaced on a successful load.
      }
    }
    this.misses++
    if (local) this.evict(key)
    report('read', raw?.length ? 'invalid' : 'miss', start)
    // Source failures must propagate exactly once and must never be cached.
    const value = await load()
    if (this.mode === 'off') return value
    const write = performance.now()
    try {
      const body = Buffer.from(JSON.stringify(value))
      if (body.length + 36 > limit) {
        report('write', 'oversize')
        return value
      }
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', this.dataKey, iv)
      cipher.setAAD(Buffer.from(key))
      const expiry = Buffer.alloc(8)
      expiry.writeDoubleBE(Date.now() + lifetime[workload] * 1000)
      const data = Buffer.concat([cipher.update(expiry), cipher.update(body), cipher.final()])
      const buffer = Buffer.concat([iv, cipher.getAuthTag(), data])
      this.retain(key, buffer)
      if (remote && client?.status === 'ready' && performance.now() >= this.retryAt) {
        if (this.mode === 'hybrid') {
          // Bounded background writes: never queue an outage backlog.
          if (this.writes >= 16) return value
          this.writes++
          void client
            .set(key, buffer, 'EX', lifetime[workload])
            .then(
              () => report('write', 'stored', write),
              () => {
                this.defer()
                report('write', 'error', write)
              },
            )
            .finally(() => {
              this.writes--
            })
          return value
        }
        await client.set(key, buffer, 'EX', lifetime[workload])
      }
      report('write', 'stored', write)
    } catch {
      this.defer()
      report('write', 'error', write)
    }
    return value
  }
}

export const cache = new Cache()
