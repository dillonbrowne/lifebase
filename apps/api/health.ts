import { app, base, body, fail, ok, route, success } from './http'
import { isInstanceOwner, owner } from './backups'
import { updateChecker } from './updates'
import { batch, health, release } from '../../packages/contracts/health'
import { collectHealth } from '../../packages/jobs/monitor'
import { jobsRunning } from '../../packages/jobs'
import { build } from '../../packages/observability/config'
import { exporters, telemetryErrors } from '../../packages/observability/bootstrap'
import { duration, log, meter, summary } from '../../packages/observability'
import { principal } from '../../packages/db'

const browser =
  process.env['LIFEBASE_BROWSER_TELEMETRY'] === 'true' &&
  process.env['OTEL_SDK_DISABLED']?.toLowerCase() !== 'true'
const sourceUrl = process.env['LIFEBASE_SOURCE_URL'] || ''
const source =
  URL.canParse(sourceUrl) &&
  /^https?:\/\//.test(sourceUrl) &&
  !new URL(sourceUrl).username &&
  !new URL(sourceUrl).password &&
  !new URL(sourceUrl).search &&
  !new URL(sourceUrl).hash
    ? sourceUrl
    : undefined
const info = { ...build, browser, source }
const checkUpdate = updateChecker(build.version)
const target = process.env['LIFEBASE_GRAFANA_URL'] || ''
const grafana =
  URL.canParse(target) &&
  /^https?:\/\//.test(target) &&
  !new URL(target).username &&
  !new URL(target).password
    ? target
    : undefined
app.openapi(
  route('releaseInfo', 'System', 'Get build information and Studio metrics preference', 'read', {
    path: `${base}/release`,
    method: 'get',
    responses: ok(release),
  }),
  async (c) => {
    c.header('Cache-Control', 'no-store')
    const update = isInstanceOwner() ? await checkUpdate() : undefined
    return c.json(update ? { ...info, update } : info, 200)
  },
)
app.openapi(
  route('systemHealth', 'System', 'Inspect instance health and backup freshness', 'owner', {
    path: `${base}/system-health`,
    method: 'get',
    responses: ok(health),
  }),
  async (c) => {
    owner()
    c.header('Cache-Control', 'no-store')
    const metrics = await collectHealth()
    return c.json(
      health.parse({
        ...metrics,
        ...summary(),
        running: metrics.replicas ? metrics.replicas.workers > 0 : jobsRunning(),
        release: info,
        exporters,
        telemetryErrors,
        grafana,
      }),
      200,
    )
  },
)
const timing = duration('lifebase.studio.duration')
const layout = meter.createHistogram('lifebase.studio.cls')
const errors = meter.createCounter('lifebase.studio.errors')
let minute = 0,
  remaining = 0
app.openapi(
  route('studioMetrics', 'System', 'Submit bounded Studio measurements', 'read', {
    path: `${base}/studio-metrics`,
    method: 'post',
    request: body(batch),
    responses: ok(success),
  }),
  (c) => {
    if (!browser || principal().credential || !c.req.header('origin'))
      return fail(c, 403, 'Studio metrics disabled or unavailable')
    const now = Math.floor(Date.now() / 60000)
    if (now !== minute) {
      minute = now
      remaining = 240
    }
    if (--remaining < 0) return fail(c, 429, 'Measurement limit reached')
    for (const { event, value } of c.req.valid('json')) {
      if (event === 'CLS') layout.record(value)
      else if (event === 'exception' || event === 'failure') {
        errors.add(1, { event })
        log('warn', 'studio.error', { operation: event })
      } else timing.record(value / 1000, { event })
    }
    return c.json({ ok: true as const }, 200)
  },
)
