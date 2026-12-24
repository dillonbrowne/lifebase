import { z } from 'zod'

const count = z.int().nonnegative()
const agent = z.object({
  id: z.uuid(),
  label: z.string(),
  changes: count,
  // Null for a connection that is paused elsewhere, such as a synced device.
  paused: z.boolean().nullable(),
  own: z.boolean(),
})
export const snapshotInfo = z.object({
  id: z.uuid(),
  reason: z.enum(['agent', 'daily', 'manual', 'rollback']),
  label: z.string(),
  agent: z.uuid().nullable(),
  created: z.string(),
  records: count,
})
export const snapshotList = z.object({
  snapshots: z.array(snapshotInfo),
  days: count,
  // Whether the server has a backup schedule. Null for anyone who cannot set one.
  backups: z.boolean().nullable(),
})
export const rollbackOptions = z.strictObject({
  /** Undo only what this credential changed. Leave it out to undo everything since the snapshot. */
  agent: z.uuid().optional(),
  /** Also undo pages that someone else edited after the agent. */
  later: z.boolean().default(false),
  /** Also put views, the dashboard and automations back. Lifebase does not record who changed them. */
  settings: z.boolean().default(false),
})
export const rollbackPreview = z.object({
  digest: z.string(),
  revert: count,
  restore: count,
  trash: count,
  later: count,
  changes: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      kind: z.string(),
      action: z.enum(['revert', 'restore', 'trash']),
    }),
  ),
  structure: z.array(z.object({ label: z.string(), action: z.enum(['revert', 'hide']) })),
  kept: z.array(z.object({ title: z.string(), reason: z.string() })),
  keptCount: count,
  settings: z.object({ views: count, dashboard: z.boolean(), automations: count }),
  agents: z.array(agent),
})
export const rollbackInput = rollbackOptions.extend({ digest: z.string().regex(/^[a-f0-9]{64}$/) })
export const rollbackResult = z.object({
  /** The snapshot taken just before, which undoes this rollback. */
  undo: z.uuid(),
  revert: count,
  restore: count,
  trash: count,
  kept: count,
})
export const pauseInput = z.strictObject({ paused: z.boolean() })
export type RollbackOptions = z.infer<typeof rollbackOptions>
export type RollbackPreview = z.infer<typeof rollbackPreview>
export type SnapshotInfo = z.infer<typeof snapshotInfo>
