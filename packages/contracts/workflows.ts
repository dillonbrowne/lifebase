import { z } from 'zod'
import { id, name, definition, view, answer, create } from './index'
const migration = z.strictObject({
  id,
  version: z.int().positive(),
  data: create.shape.data.removeDefault(),
})
export const blueprint = z
  .strictObject({
    name,
    objects: z.array(definition).max(50),
    views: z.array(view).max(100).default([]),
    migrations: z.array(migration).max(100).default([]),
  })
  .refine(
    (x) =>
      x.objects.length + x.views.length > 0 &&
      new Set(x.objects.map((d) => d.slug)).size === x.objects.length,
    'Select unique objects or views',
  )
  .refine(
    (x) =>
      new Set(x.migrations.map((m) => m.id)).size === x.migrations.length &&
      new Set(x.views.map((v) => v.id)).size === x.views.length,
    'Duplicate target',
  )
export const changeSet = z.object({
  id,
  actor: z.string(),
  credential: id.nullable(),
  blueprint,
  baseline: z.record(z.string(), definition.nullable()),
  created: z.string(),
  state: z.enum(['pending', 'approved', 'rejected']),
})
export const schemaVersion = z.object({
  version: z.int(),
  created: z.string(),
  value: definition,
  actor: z.string(),
})
export const agentConfig = z.strictObject({
  name,
  profile: id,
  instructions: z.string().trim().min(1).max(4000),
  enabled: z.boolean().default(true),
  model: z.string().trim().max(200).default(''),
  schedule: z.enum(['manual', 'daily', 'weekly']).default('manual'),
})
export const agent = agentConfig.extend({ id })
export const agentAnswer = answer.extend({ runId: id })
export const proposal = z.strictObject({
  runId: id,
  section: z.enum(['objects', 'views', 'suggestions', 'changes']),
  index: z.int().nonnegative(),
})
export const agentRun = z.object({
  id,
  agent: id,
  created: z.string(),
  outcome: z.string(),
  result: answer.nullable(),
  applied: z.array(z.string()),
})
