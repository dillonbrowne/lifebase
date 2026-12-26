import './bootstrap'
import {
  isSpanContextValid,
  context,
  logs,
  metrics,
  propagation,
  ROOT_CONTEXT,
  SeverityNumber,
  SpanKind,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api'
import pino from 'pino'
import { build } from './config'
import type { SpanContext } from '@opentelemetry/api'

const tracer = trace.getTracer('lifebase', build.version)
// Only propagate to the operator-configured webhook, never tenant-controlled
// destinations, and never forward arbitrary baggage or vendor state.
export function traceHeaders() {
  const carrier: Record<string, string> = {}
  propagation.inject(context.active(), carrier)
  const parent = carrier['traceparent']
  return parent ? { traceparent: parent } : {}
}
// Trace links are best-effort within one worker. Never export record keys or
// put user-controlled trace headers into the durable workspace or job payload.
const writes = new Map<string, SpanContext>()
type Version = { id: string; version: number; updated: string }
const writeKey = (tenant: string, r: Version) => `${tenant}:${r.id}:${r.version}:${r.updated}`
export function rememberWrite(tenant: string, r: Version) {
  const span = trace.getActiveSpan()
  if (!span?.isRecording()) return
  if (writes.size >= 1024) {
    const first = writes.keys().next()
    if (!first.done) writes.delete(first.value)
  }
  writes.set(writeKey(tenant, r), span.spanContext())
}
export function linkWrite(tenant: string, r: Version) {
  if (!writes.size) return
  const key = writeKey(tenant, r)
  const context = writes.get(key)
  if (context) trace.getActiveSpan()?.addLink({ context })
  writes.delete(key)
}
export const meter = metrics.getMeter('lifebase', build.version)
const logger = logs.getLogger('lifebase', build.version)
const level = process.env['LIFEBASE_LOG_LEVEL'] ?? 'info'
const stdout = pino({
  level: /^(trace|debug|info|warn|error|fatal)$/.test(level) ? level : 'info',
  base: { service: process.env['OTEL_SERVICE_NAME'] || 'lifebase', ...build },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: { level: (name) => ({ severity: name.toUpperCase() }) },
})
type Task =
  | 'db.transaction'
  | 'db.migrate'
  | 'auth.session'
  | 'permissions.authorize'
  | 'jobs'
  | 'indexing'
  | 'search'
  | 'ai.embedding'
  | 'ai.chat'
  | 'ai.load'
  | 'webhook'
  | 'mcp'
  | 'sandbox'
  | 'storage.write'
  | 'storage.read'
  | 'backup'
  | 'backup.dump'
  | 'backup.integrity'
  | 'backup.publish'
  | 'backup.retention'
  | 'backup.download'
  | 'backup.restore'
  | 'backup.verify'
  | 'backup.pg_restore'
  | 'backup.control'
type Event =
  | Task
  | 'http.request'
  | 'http.error'
  | 'worker.ready'
  | 'worker.drain'
  | 'jobs.error'
  | 'recovery.fallback'
  | 'recovery.activated'
  | 'recovery.rollback'
  | 'indexing.deferred'
  | 'search.fallback'
  | 'backup.state_error'
  | 'auth.connection_error'
  | 'auth.delivery_error'
  | 'access.denied'
  | 'access.keys_unavailable'
  | 'db.maintenance'
  | 'monitor.failed'
  | 'studio.error'
type Tags = {
  destination?: 'local' | 's3'
  trigger?: 'scheduled' | 'manual' | 'safety' | 'cli'
  queue?: string
  operation?: string
  provider?: string
}
type Fields = Tags & {
  outcome?: string
  duration_ms?: number
  status?: number
  route?: string
  method?: string
  request_id?: string
}
const severity = {
  trace: SeverityNumber.TRACE,
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
  fatal: SeverityNumber.FATAL,
}
export function log(level: keyof typeof severity, event: Event, fields: Fields = {}) {
  if (!stdout.isLevelEnabled(level)) return
  const span = trace.getActiveSpan()?.spanContext()
  const ids = span && isSpanContextValid(span) ? { trace_id: span.traceId, span_id: span.spanId } : {}
  stdout[level]({ event, ...fields, ...ids })
  logger.emit({
    eventName: event,
    body: event,
    severityNumber: severity[level],
    severityText: level.toUpperCase(),
    attributes: { ...fields },
  })
}

const boundaries = [
  0.001, 0.003, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 300, 1800,
]
export const duration = (name: string) =>
  meter.createHistogram(name, { unit: 's', advice: { explicitBucketBoundaries: boundaries } })
function instruments(task: Task) {
  return {
    count: meter.createCounter(`lifebase.${task}.operations`),
    time: duration(`lifebase.${task}.duration`),
  }
}
const operations = new Map<Task, ReturnType<typeof instruments>>()
const active = meter.createUpDownCounter('lifebase.operations.active')
const samples = { http: [] as number[], search: [] as number[] }
function sample(key: keyof typeof samples, ms: number) {
  const values = samples[key]
  if (values.length >= 512) values.shift()
  values.push(ms)
}
let requests = 0
export function summary() {
  const p95 = (values: number[]) =>
    Math.round([...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1] ?? 0)
  return {
    requests,
    httpP95: p95(samples.http),
    searchP95: p95(samples.search),
    memory: process.memoryUsage.rss(),
    uptime: Math.floor(process.uptime()),
  }
}
export function observe<T>(task: Task, work: () => Promise<T>, tags: Tags = {}): Promise<T> {
  const instrument = operations.get(task) ?? instruments(task)
  operations.set(task, instrument)
  return tracer.startActiveSpan(task, { attributes: { ...tags } }, async (span) => {
    const start = performance.now()
    let outcome = 'success'
    active.add(1, { task })
    try {
      return await work()
    } catch (error) {
      outcome = 'failure'
      span.setStatus({ code: SpanStatusCode.ERROR })
      throw error
    } finally {
      const ms = performance.now() - start
      active.add(-1, { task })
      if (task === 'search') sample('search', ms)
      instrument.count.add(1, { ...tags, outcome })
      instrument.time.record(ms / 1000, { ...tags, outcome })
      span.setAttribute('outcome', outcome)
      if (task.startsWith('backup') || task === 'jobs' || task === 'webhook' || task === 'db.migrate')
        log(outcome === 'success' ? 'info' : 'error', task, {
          ...tags,
          outcome,
          duration_ms: Math.round(ms),
        })
      span.end()
    }
  })
}
const httpTime = duration('http.server.request.duration')
const httpCount = meter.createCounter('lifebase.http.requests')
const httpActive = meter.createUpDownCounter('http.server.active_requests')
const httpFailures = meter.createCounter('lifebase.http.failures')
const sizes = {
  request: meter.createHistogram('http.server.request.body.size', { unit: 'By' }),
  response: meter.createHistogram('http.server.response.body.size', { unit: 'By' }),
}
const records = meter.createCounter('lifebase.records.operations')
const sync = meter.createCounter('lifebase.sync.operations')
export function observeRequest(
  request: Request,
  id: string,
  next: () => Promise<void>,
  result: () => { route: string; response: Response; operation?: string | undefined },
) {
  const method =
    /^(GET|POST|PATCH|PUT|DELETE|HEAD|OPTIONS|REPORT|PROPFIND|PROPPATCH|MKCOL|MKCALENDAR|MOVE|COPY|LOCK|UNLOCK)$/.test(
      request.method,
    )
      ? request.method
      : '_OTHER'
  const parent = propagation.extract(ROOT_CONTEXT, {
    traceparent: request.headers.get('traceparent') ?? '',
  })
  return tracer.startActiveSpan(method, { kind: SpanKind.SERVER }, parent, async (span) => {
    const start = performance.now()
    const base = { 'http.request.method': method }
    requests++
    httpActive.add(1, base)
    try {
      await next()
    } finally {
      requests--
      httpActive.add(-1, base)
      const { route, response, operation } = result()
      const status = response.status
      const attrs = { ...base, 'http.route': route, 'http.response.status_code': status }
      const ms = performance.now() - start
      sample('http', ms)
      httpCount.add(1, attrs)
      httpTime.record(ms / 1000, attrs)
      for (const key of ['request', 'response'] as const) {
        const size = (key === 'request' ? request : response).headers.get('content-length')
        if (size && Number.isSafeInteger(+size) && +size >= 0) sizes[key].record(+size, attrs)
      }
      if (status >= 400) httpFailures.add(1, { status })
      if (operation?.includes('Record')) records.add(1, { operation, status })
      if (route.startsWith('/dav') || route.startsWith('/calendar')) sync.add(1, { method, status })
      span.updateName(`${method} ${route}`).setAttributes({ ...attrs, 'request.id': id })
      if (operation) span.setAttribute('lifebase.operation', operation)
      if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR })
      if (process.env['LIFEBASE_LOG_REQUESTS'] === 'true' || status >= 500)
        log(status >= 500 ? 'error' : 'info', 'http.request', {
          request_id: id,
          method,
          route,
          status,
          duration_ms: Math.round(ms),
        })
      span.end()
    }
  })
}
