import { z } from '@hono/zod-openapi'
import {
  pauseInput,
  rollbackInput,
  rollbackOptions,
  rollbackPreview,
  rollbackResult,
  snapshotList,
} from '../../packages/contracts/snapshots'
import {
  listSnapshots,
  pauseAgent,
  previewRollback,
  rollBack,
  takeSnapshot,
} from '../../packages/core/snapshots'
import { primaryTenant, principal } from '../../packages/db'
import { runtime } from '../../packages/db/runtime'
import { configuration } from '../../packages/jobs/backup-settings'
import { app, base, body, ok, params, route, success } from './http'

// Snapshots share the database's fate, so say when nothing else protects it.
async function backupSchedule() {
  const p = principal()
  if (p.id !== 'local' || p.tenant !== primaryTenant) return null
  try {
    return !!(await configuration()).schedule
  } catch {
    return false
  }
}
app.openapi(
  route('listSnapshots', 'Rollback', 'List workspace snapshots', 'owner', {
    method: 'get',
    path: `${base}/snapshots`,
    responses: ok(snapshotList),
  }),
  async (c) =>
    c.json(
      {
        snapshots: await listSnapshots(),
        days: runtime.snapshotDays,
        backups: await backupSchedule(),
      },
      200,
    ),
)
app.openapi(
  route('takeSnapshot', 'Rollback', 'Take a workspace snapshot now', 'owner', {
    method: 'post',
    path: `${base}/snapshots`,
    responses: ok(z.object({ id: z.uuid() })),
  }),
  async (c) => c.json(await takeSnapshot(c.var.actor), 200),
)
app.openapi(
  route('previewRollback', 'Rollback', 'Show what a rollback would change', 'owner', {
    method: 'post',
    path: `${base}/snapshots/{id}/preview`,
    request: { params, ...body(rollbackOptions) },
    responses: ok(rollbackPreview),
  }),
  async (c) => c.json(await previewRollback(c.req.valid('param').id, c.req.valid('json')), 200),
)
app.openapi(
  route('rollBack', 'Rollback', 'Apply a previewed rollback in one transaction', 'owner', {
    method: 'post',
    path: `${base}/snapshots/{id}/rollback`,
    request: { params, ...body(rollbackInput) },
    responses: ok(rollbackResult),
  }),
  async (c) => {
    const { digest, ...options } = c.req.valid('json')
    return c.json(await rollBack(c.req.valid('param').id, options, digest, c.var.actor), 200)
  },
)
app.openapi(
  route('pauseAgent', 'Rollback', 'Pause or resume an agent that changed the workspace', 'owner', {
    method: 'patch',
    path: `${base}/snapshots/agents/{id}`,
    request: { params, ...body(pauseInput) },
    responses: ok(success),
  }),
  async (c) => {
    await pauseAgent(c.req.valid('param').id, c.req.valid('json').paused)
    return c.json({ ok: true as const }, 200)
  },
)
