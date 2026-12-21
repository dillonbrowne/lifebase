import { z } from 'zod'
import { id, key, name } from './index'

export const dataActions = [
  'records.read',
  'records.create',
  'records.update',
  'records.archive',
  'records.restore',
  'records.duplicate',
  'records.convert',
  'records.move',
  'records.history.read',
  'records.history.restore',
  'records.bulk',
  'search.read',
  'comments.read',
  'comments.create',
  'files.read',
  'files.upload',
  'sharing.manage',
  'sharing.links',
  'sharing.transfer',
  'finance.post',
  'codex.approve',
] as const
export const structureActions = [
  'schema.read',
  'schema.objects.update',
  'schema.objects.disable',
  'schema.fields.create',
  'schema.fields.update',
  'schema.fields.delete',
  'schema.fields.retype',
  'schema.relations.manage',
  'schema.formulas.manage',
  'schema.templates.manage',
  'schema.migrate',
] as const
export const presentationActions = [
  'views.read',
  'views.create',
  'views.update',
  'views.delete',
  'layouts.manage',
] as const
export const action = z.enum([...dataActions, ...structureActions, ...presentationActions])
export const workspaceAction = z.enum([
  'schema.objects.create',
  'dashboards.manage',
  'navigation.manage',
  'modules.install',
  'records.export',
  'automations.manage',
  'ai.ask',
  'mcp.code',
])
export type Action = z.infer<typeof action>
export type WorkspaceAction = z.infer<typeof workspaceAction>
export const baseFields = ['$title', '$body', '$tags', '$links', '$parent', '$cover'] as const
export const fieldName = z
  .string()
  .refine((v) => key.safeParse(v).success || baseFields.some((k) => v === k), 'Invalid property key')
const actions = z.array(action).max(action.options.length)
export const objectRule = z.strictObject({
  kind: key,
  allow: actions,
  deny: actions.default([]),
  readFields: z.array(fieldName).max(110).optional(),
  writeFields: z.array(fieldName).max(110).optional(),
})
export const policy = z.strictObject({
  objects: z
    .array(objectRule)
    .max(500)
    .refine((rows) => new Set(rows.map((x) => x.kind)).size === rows.length, 'Duplicate object rule'),
  global: z.array(workspaceAction).default([]),
  deny: z.array(workspaceAction).default([]),
  spaces: z.array(id).max(200).optional(),
  records: z.enum(['accessible', 'owned', 'shared', 'assigned', 'created']).default('accessible'),
  future: actions.default([]),
})
export type Policy = z.infer<typeof policy>
export type ObjectRule = z.infer<typeof objectRule>
export const credentialOptions = z
  .strictObject({
    profile: id.optional(),
    policy: policy.optional(),
    interfaces: z
      .array(z.enum(['rest', 'mcp', 'code']))
      .min(1)
      .max(3)
      .default(['rest', 'mcp']),
    rate: z.int().min(1).max(6000).default(120),
    bulk: z.int().min(1).max(100).default(50),
  })
  .refine((x) => !!x.profile || !!x.policy, 'Choose a profile or explicit permissions')
export type CredentialOptions = z.infer<typeof credentialOptions>
export const keyInput = z.strictObject({
  label: name,
  scope: z.enum(['read', 'write', 'schema', 'custom']),
  expires: z.iso.datetime().optional(),
  permissions: credentialOptions.optional(),
})
export const keyInfo = z.object({
  id,
  hash: z.string(),
  label: name,
  scope: z.string(),
  expires: z.string().nullable(),
  suspended: z.boolean(),
  used: z.string().nullable(),
  permissions: credentialOptions.nullable(),
})
export const editCredential = z.strictObject({
  suspended: z.boolean().optional(),
  permissions: credentialOptions.optional(),
})
export const profile = z.object({ id, name, version: z.int(), policy, updated: z.string() })
export const profileEdit = z.strictObject({
  id: id.optional(),
  version: z.int().optional(),
  name,
  policy,
})
export const assignment = z.strictObject({
  target: z.enum(['user', 'group']),
  subject: name,
  profile: id.nullable(),
  expires: z.iso.datetime().nullable().default(null),
  restoreRole: z.boolean().optional(),
})
export const clientRule = z.strictObject({
  client: z.string().min(1).max(2048),
  blocked: z.boolean(),
  policy: policy.nullable(),
})
export const inspection = z.strictObject({
  subject: name,
  credential: id.optional(),
  kind: key,
  action,
  destination: key.describe('Destination object slug for records.convert').optional(),
  field: fieldName.optional(),
  record: id.optional(),
})
export const decision = z.object({
  allowed: z.boolean(),
  checks: z.array(z.object({ label: name, passed: z.boolean() })),
})
export const auditEvent = z.object({
  id,
  created: z.string(),
  actor: z.string(),
  credential: id.nullable(),
  operation: z.string(),
  decision: z.string(),
  resource: z.string().nullable(),
  request: z.string().nullable(),
})
export const serviceInput = z.strictObject({ name, profile: id })
export const oidcTeam = z.strictObject({ provider: key, claim: name, team: id.nullable() })
export const serviceStatus = z.strictObject({ principal: name, suspended: z.boolean() })
export const policyDirectory = z.object({
  profiles: z.array(profile),
  assignments: z.array(assignment),
  effective: policy.nullable(),
  clients: z.array(clientRule),
  manage: z.boolean(),
  managed: z.array(z.string()),
  code: z.boolean(),
  mappings: z.array(oidcTeam),
  services: z.array(serviceStatus),
})
export const presets: Record<string, readonly Action[]> = {
  Reader: ['records.read', 'schema.read', 'search.read', 'views.read'],
  Contributor: ['records.read', 'records.create', 'schema.read', 'search.read'],
  Editor: [
    'records.read',
    'records.create',
    'records.update',
    'search.read',
    'schema.read',
    'views.read',
  ],
  'Data manager': dataActions.filter((a) => !a.startsWith('sharing.')),
  Commenter: ['records.read', 'schema.read', 'comments.read', 'comments.create'],
  'Schema designer': structureActions,
  'Workspace designer': ['schema.read', ...presentationActions],
  'AI researcher': ['schema.read', 'records.read', 'search.read'],
  'AI assistant': ['schema.read', 'search.read', 'records.read', 'records.create', 'records.update'],
  'AI builder': [
    'schema.read',
    'schema.fields.create',
    'schema.relations.manage',
    'schema.formulas.manage',
    ...presentationActions,
  ],
  Integration: [],
  Automation: [],
}
