import { z } from 'zod'
import { name, record, id, key, create } from './index'
import { policy, credentialOptions } from './permissions'
export const selectionIds = z
  .array(id)
  .min(1)
  .max(200)
  .refine((ids) => new Set(ids).size === ids.length, 'Choose each record once')
const previewItem = record.pick({ id: true, title: true, kind: true })
export const appLimits = z.strictObject({
  recordIds: selectionIds.optional(),
  until: z.iso.datetime().optional(),
})
export const connectionInfo = z.object({
  policy: policy.optional(),
  records: z.array(policy.shape.records),
  limits: appLimits,
  selected: z.array(previewItem).optional(),
  activity: z.array(z.object({ operation: z.string(), decision: z.string(), created: z.string() })),
})
export const previewInput = z.object({
  query: z.string(),
  permissions: credentialOptions,
  filter: z.string().max(120),
  offset: z.int().min(0).max(1000000),
  selected: selectionIds.optional(),
})
export const previewResult = z.object({ items: z.array(previewItem), more: z.boolean() })
const selection = z.object({ name, ids: selectionIds })
export const role = z.enum(['owner', 'admin', 'editor', 'viewer', 'guest'])
const roleInput = role.exclude(['owner'])
export const invitationInfo = z.object({
  workspace: name,
  role: roleInput,
  inviter: name,
  sharedOnly: z.boolean(),
})
export const level = z.enum(['view', 'comment', 'edit', 'manage'])
const source = z.object({ id: z.string(), name })
export const loginOptions = z.object({
  legacy: z.boolean(),
  setup: z.boolean(),
  registration: z.enum(['invite', 'open', 'disabled']),
  password: z.boolean(),
  passkeys: z.boolean(),
  magic: z.boolean(),
  bootstrap: z.boolean(),
  recovery: z.boolean(),
  providers: z.array(source),
})
export const setup = z.object({
  name,
  email: z.email(),
  password: z.string().min(12).max(256),
  bootstrap: z.string().max(500),
})
export const directory = z.object({
  id: z.string(),
  tenant: id,
  role,
  account: z.boolean(),
  personalEnabled: z.boolean().optional(),
  administrator: z.boolean(),
  instanceOwner: z.boolean(),
  invitationsEnabled: z.boolean(),
  email: z.string(),
  mcp: z.string(),
  workspaces: z.array(z.object({ id, name, role })),
  members: z.array(source.extend({ role, email: z.string(), personalEnabled: z.boolean().optional() })),
  spaces: z.array(z.object({ id, name })),
  groups: z.array(z.object({ id, name, users: z.array(z.string()) })),
  notices: z.array(z.object({ id, record: id, message: z.string(), seen: z.boolean() })),
  placements: z.array(z.object({ record: id, space: id })),
  shared: z.array(id),
  editableShared: z.array(id),
  manageableShared: z.array(id).optional(),
  owned: z.array(id),
  policy: policy.optional(),
  editableOwned: z.array(id).optional(),
  assigned: z.array(id),
  requests: z.array(
    z.object({
      id,
      author: z.string(),
      description: name,
      collection: key.nullable(),
      seen: z.boolean(),
    }),
  ),
  connections: z.array(
    z.object({
      binding: id,
      tenant: id,
      status: z.enum(['Available', 'Paused', 'Blocked', 'Workspace unavailable', 'Expired']),
      client: z.string(),
      name: z.string(),
      scopes: z.array(z.string()),
      workspace: name,
      space: name.nullable(),
      kinds: z.array(key),
      granular: z.boolean().optional(),
      used: z.string().nullable(),
      created: z.string(),
    }),
  ),
  audit: z.array(z.object({ actor: z.string(), event: z.string(), created: z.string() })),
  invites: z.array(
    z.object({ email: z.string(), role, expires: z.string(), sharedOnly: z.boolean().optional() }),
  ),
  external: z.array(z.object({ id, title: name, source: name })),
})
const oidc = z.object({
  id: key,
  name,
  issuer: z.url(),
  client: name,
  secret: z.string().min(1).max(4096),
  domains: z.array(z.string()),
  mapping: z.record(z.string(), roleInput),
})
export const directoryCommand = z.discriminatedUnion('action', [
  z.object({ action: z.literal('requestCollection'), description: name }),
  z.object({ action: z.literal('fulfill'), id, collection: key }),
  z.object({ action: z.literal('acknowledge'), id }),
  z.object({ action: z.literal('saveSelection'), ...selection.shape }),
  z.object({ action: z.literal('forgetSelection'), name }),
  z.object({ action: z.literal('pauseConnection'), binding: id, paused: z.boolean() }),
  z.object({
    action: z.literal('reduceConnection'),
    binding: id,
    policy,
    recordIds: selectionIds.optional(),
  }),
  z.object({ action: z.literal('create'), name }),
  z.object({ action: z.literal('switch'), tenant: id }),
  z.object({
    action: z.literal('invite'),
    email: z.email(),
    role: roleInput,
    sharedOnly: z.boolean().optional(),
  }),
  z.strictObject({
    action: z.literal('personal'),
    user: name,
    enabled: z.boolean(),
    sharedName: name.optional(),
  }),
  z.object({ action: z.literal('cancel'), email: z.email() }),
  z.object({ action: z.literal('accept'), token: name }),
  z.object({ action: z.literal('member'), user: name, role: roleInput.nullable() }),
  z.object({ action: z.literal('directory'), kind: z.enum(['group', 'space']), name }),
  z.object({ action: z.literal('remove'), id }),
  z.object({ action: z.literal('group'), id, user: name, add: z.boolean() }),
  z.object({ action: z.literal('disconnect'), client: z.string(), binding: id.optional() }),
  z.object({ action: z.literal('seen'), id }),
  z.object({ action: z.literal('oidc'), provider: oidc }),
  z.object({ action: z.literal('deleteProvider'), id: key }),
])
import { timezone } from './structured'
export const repeatReminder = z.enum(['Daily', 'Weekly', 'Monthly'])
export const shareCommand = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('grant'),
    targets: z.array(name).min(1).max(200),
    level,
    children: z.boolean(),
    expires: z.iso.datetime().nullable(),
    mapping: z.object({ source: key, destination: key }).optional(),
  }),
  z.object({
    action: z.literal('remind'),
    at: z.iso.datetime().nullable(),
    repeat: repeatReminder.optional(),
    zone: timezone.optional(),
  }),
  z.object({ action: z.literal('snooze'), notice: id, minutes: z.int().min(1).max(10080) }),
  z.object({ action: z.literal('revoke'), id }),
  z.object({ action: z.literal('placement'), space: id, add: z.boolean() }),
  z.object({ action: z.literal('move'), space: id.nullable(), inherit: z.boolean() }),
  z.object({ action: z.literal('transfer'), user: name }),
  z.object({
    action: z.literal('comment'),
    body: z.string().trim().min(1).max(8000),
    mentions: z.array(name).max(50),
    assigned: name.nullable(),
  }),
  z.object({ action: z.literal('link'), expires: z.iso.datetime() }),
  z.object({ action: z.literal('unlink'), id }),
])
export const result = z.object({ ok: z.literal(true), url: z.string().optional() })
export const joinWorkspace = z.strictObject({ token: name })
export const sharedCreation = z.object({
  input: create,
  targets: z.array(name).min(1).max(200),
  level: level.exclude(['manage']),
})
export const accessInfo = z.object({
  audience: z.array(z.string()).optional(),
  reminder: z.string().nullable(),
  repeat: repeatReminder.nullish(),
  level: z.number(),
  space: id.nullable(),
  inherit: z.boolean(),
  owner: z.string(),
  paths: z.array(z.object({ via: z.string(), level: z.number(), source: id })),
  grants: z.array(
    z.object({
      id,
      target: z.string(),
      level: z.number(),
      children: z.boolean(),
      expires: z.string().nullable(),
    }),
  ),
  comments: z.array(
    z.object({
      id,
      author: z.string(),
      body: z.string(),
      assigned: z.string().nullable(),
      created: z.string(),
    }),
  ),
  links: z.array(z.object({ id, expires: z.string() })),
})
export const sharedPage = record.pick({ title: true, body: true, updated: true, kind: true }).strip()
export const externalPage = sharedPage.extend({ version: record.shape.version, editable: z.boolean() })
export const externalEdit = record.pick({ title: true, body: true, version: true })
export const consentInfo = z.object({
  objects: z.array(
    z.object({
      slug: key,
      label: name,
      fields: z.array(z.object({ key, label: name })),
      enabled: z.boolean(),
    }),
  ),
  workspace: name,
  email: z.string(),
  spaces: z.array(z.object({ id, name })),
  selections: z.array(selection),
  replacing: z.string().optional(),
  client: z.string(),
  name: z.string().optional(),
  ceiling: policy.optional(),
  redirect: z.string(),
  scopes: z.array(z.string()),
})
export type Directory = z.infer<typeof directory>
export type DirectoryCommand = z.infer<typeof directoryCommand>
export type ShareCommand = z.infer<typeof shareCommand>
