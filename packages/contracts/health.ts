import { z } from 'zod'

export const release = z.object({
  version: z.string(),
  revision: z.string(),
  browser: z.boolean(),
  source: z.url().optional(),
  update: z.string().optional(),
})
const n = z.number().nonnegative()
const exporter = z.enum(['none', 'otlp', 'prometheus'])
export const health = z.object({
  release,
  postgres: z.string(),
  running: z.boolean(),
  replicas: z.object({ apis: n, workers: n }).optional(),
  pending: n,
  failed: n,
  jobs: n,
  webhooks: n,
  storage: n,
  connections: n,
  limit: n,
  memory: n,
  requests: n,
  uptime: n,
  httpP95: n,
  searchP95: n,
  exporters: z.object({ logs: exporter, metrics: exporter, traces: exporter }),
  telemetryErrors: n,
  cache: z
    .object({
      status: z.enum(['disabled', 'connected', 'degraded']),
      mode: z.enum(['off', 'memory', 'valkey', 'hybrid']).optional(),
      memoryBytes: n.optional(),
      memoryHits: n.optional(),
      coalesced: n.optional(),
      hits: n,
      misses: n,
      bypasses: n,
      bytes: n.optional(),
      evicted: n.optional(),
    })
    .optional(),
  grafana: z.string().optional(),
  backup: z.object({
    localDirectory: z.boolean(),
    scheduled: z.boolean(),
    overdue: z.boolean(),
    destination: z.enum(['local', 's3']),
    local: n,
    s3: n,
    localDrill: n,
    s3Drill: n,
    localDrillFailure: n,
    s3DrillFailure: n,
    lastFailure: n,
    lastSuccess: n,
    lastSwitch: z.object({ event: z.enum(['activated', 'rollback', 'fallback']), at: n }).optional(),
    bytes: n,
  }),
})
export const measurement = z.strictObject({
  event: z.enum([
    'LCP',
    'CLS',
    'INP',
    'FCP',
    'TTFB',
    'api',
    'failure',
    'exception',
    'navigation',
    'autosave',
    'sync',
  ]),
  value: n.max(600000),
})
export const batch = z.array(measurement).min(1).max(32)
export type Measurement = z.infer<typeof measurement>
