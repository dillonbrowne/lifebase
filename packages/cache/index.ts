import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import { Redis } from 'ioredis'
import type { z } from 'zod'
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

// Database switches drain the worker. Its keys are deliberately ephemeral:
// even an external cache cannot replay data across installations or restores.
export class Cache {
  private readonly indexKey = randomBytes(32)
  private readonly dataKey = randomBytes(32)
  private client: Redis | undefined
  private enabled = false
  private retryAt = 0
  private hits = 0
  private misses = 0
  private bypasses = 0

  // A stalled socket can stay "ready" long after a command times out.
  // Don't charge every concurrent search the full timeout during that window.
  private defer() {
    this.retryAt = performance.now() + 1000
  }

  start(endpoint = process.env['LIFEBASE_CACHE_URL']?.trim()) {
    if (!endpoint || this.enabled) return
    this.enabled = true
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
    this.enabled = false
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
    const status = !this.enabled
      ? 'disabled'
      : responsive && client?.status === 'ready'
        ? 'connected'
        : 'degraded'
    if (this.enabled) connected.record(Number(status === 'connected'))
    return { status, hits: this.hits, misses: this.misses, bypasses: this.bypasses, ...stats }
  }

  async remember<T>(
    workload: Workload,
    scope: Scope,
    identity: readonly (string | number | null)[],
    schema: z.ZodType<T>,
    load: () => Promise<T>,
  ): Promise<T> {
    if (!this.enabled) return load()
    const client = this.client
    const report = (
      operation: 'read' | 'write',
      outcome: 'hit' | 'miss' | 'bypass' | 'invalid' | 'stored' | 'error' | 'oversize',
      start?: number,
    ) => {
      operations.add(1, { workload, operation, outcome })
      if (start !== undefined)
        latency.record((performance.now() - start) / 1000, { workload, operation })
    }
    if (client?.status !== 'ready' || performance.now() < this.retryAt) {
      this.bypasses++
      report('read', 'bypass')
      return load()
    }
    const digest = createHmac('sha256', this.indexKey)
      .update(
        JSON.stringify([workload, scope.tenant, scope.id, scope.credential, scope.client, identity]),
      )
      .digest('hex')
    const key = `lb:v1:${digest}`
    const start = performance.now()
    let raw: Buffer
    try {
      // Bound even a malformed external value before allocating or decoding it.
      raw = await client.getrangeBuffer(key, 0, limit)
    } catch {
      this.defer()
      this.bypasses++
      report('read', 'error', start)
      return load()
    }
    if (raw.length && raw.length <= limit) {
      try {
        const cipher = createDecipheriv('aes-256-gcm', this.dataKey, raw.subarray(0, 12))
        cipher.setAAD(Buffer.from(key))
        cipher.setAuthTag(raw.subarray(12, 28))
        const plain = Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()])
        if (plain.readDoubleBE() > Date.now()) {
          const value = schema.parse(JSON.parse(plain.subarray(8).toString()))
          this.hits++
          report('read', 'hit', start)
          return value
        }
      } catch {
        // An invalid, expired or misbound value is replaced on a successful load.
      }
    }
    this.misses++
    report('read', raw.length ? 'invalid' : 'miss', start)
    // Source failures must propagate exactly once and must never be cached.
    const value = await load()
    if (client.status !== 'ready' || performance.now() < this.retryAt) return value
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
      await client.set(key, Buffer.concat([iv, cipher.getAuthTag(), data]), 'EX', lifetime[workload])
      report('write', 'stored', write)
    } catch {
      this.defer()
      report('write', 'error', write)
    }
    return value
  }
}

export const cache = new Cache()
