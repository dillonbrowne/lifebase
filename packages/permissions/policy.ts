import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { appLimits } from '../contracts/access'
import { principal, rootDB, type Principal } from '../db'
import { Problem } from '../core/service'
import {
  action,
  baseFields,
  credentialOptions,
  policy,
  workspaceAction,
  type Action,
  type CredentialOptions,
  type ObjectRule,
  type Policy,
  type WorkspaceAction,
} from '../contracts/permissions'
import type { Definition, Entry } from '../contracts'

const identity = z.object({ slug: z.string(), uid: z.uuid(), fields: z.record(z.string(), z.uuid()) })
const bound = z.object({ value: policy, identities: z.array(identity) })
type Bound = z.infer<typeof bound>
export const restrictions = credentialOptions.safeExtend({
  ceilings: z.array(bound).min(1),
  limits: appLimits.optional(),
})
type Identity = z.infer<typeof identity>
const empty = () => policy.parse({ objects: [] })
const intersect = <T>(a: T[] | undefined, b: T[] | undefined) =>
  a === undefined ? b : b === undefined ? a : a.filter((x) => b.includes(x))
const constrained = (fields: string[] | undefined, key: string) => !fields || fields.includes(key)
export function rule(kind: string, p = principal()) {
  return p.policy?.objects.find((x) => x.kind === kind)
}
export function permits(cap: Action, kind: string, p = principal()) {
  if (p.kinds?.length && !p.kinds.includes(kind)) return false
  return !p.policy || !!rule(kind, p)?.allow.includes(cap)
}
export const recordManagementActions: readonly Action[] = [
  'sharing.manage',
  'sharing.links',
  'sharing.transfer',
  'records.move',
]
// Match attachment RLS: every explicit read allowlist, including [], is partial.
export function canReadAllFields(kind: string) {
  return permits('records.read', kind) && rule(kind)?.readFields === undefined
}
export function anyPermission(cap: Action, p = principal()) {
  return !p.policy || p.policy.objects.some((x) => permits(cap, x.kind, p))
}
export function globalPermission(cap: WorkspaceAction, p = principal()) {
  return !p.policy || p.policy.global.includes(cap)
}
export function requireAction(cap: Action, kind: string) {
  if (!permits(cap, kind)) throw new Problem(`Requires ${cap}`, 403)
}
export function fieldAllowed(kind: string, key: string, write = false) {
  const r = rule(kind)
  return constrained(write ? r?.writeFields : r?.readFields, key)
}
export function project(r: Entry): Entry {
  if (!permits('records.read', r.kind))
    return {
      ...r,
      title: 'Restricted',
      body: '',
      doc: null,
      links: [],
      data: {},
      tags: [],
      cover: '',
      parent: null,
      folderPath: undefined,
      favorite: false,
    }
  const fields = rule(r.kind)?.readFields
  if (!fields) return r
  return {
    ...r,
    title: fields.includes('$title') ? r.title : 'Restricted',
    body: fields.includes('$body') ? r.body : '',
    doc: fields.includes('$body') ? r.doc : null,
    tags: fields.includes('$tags') ? r.tags : [],
    links: fields.includes('$links') ? r.links : [],
    parent: fields.includes('$parent') ? r.parent : null,
    folderPath: fields.includes('$parent') ? r.folderPath : undefined,
    cover: fields.includes('$cover') ? r.cover : '',
    data: Object.fromEntries(Object.entries(r.data).filter(([k]) => fields.includes(k))),
  }
}
export function visibleDefinition(d: Definition): Definition {
  const p = principal()
  if (!p.policy && !p.kinds?.length) return d
  const schema = permits('schema.read', d.slug)
  const partial = p.policy?.objects.some((x) => x.readFields)
  const fields = d.fields.filter(
    (f) =>
      fieldAllowed(d.slug, f.key) &&
      (!f.target || permits('schema.read', f.target)) &&
      (!partial || !['formula', 'rollup'].includes(f.type)),
  )
  const visible = new Set(fields.map((f) => f.key))
  return {
    ...d,
    ...(!schema ||
    rule(d.slug)?.readFields ||
    fields.length !== d.fields.length ||
    d.recipe?.features.some((f) => f.target && !permits('schema.read', f.target))
      ? { module: undefined, recipe: { version: 1 as const, features: [], offline: false as const } }
      : {}),
    page: d.page.highlights
      ? {
          ...d.page,
          highlights: d.page.highlights.filter((k) => visible.has(k)),
        }
      : d.page,
    template: schema && fieldAllowed(d.slug, '$body') ? d.template : '',
    fields: fields.map((f) => (schema ? f : { ...f, expression: '', options: [], target: '' })),
  }
}
async function identities(tenant: string) {
  return rootDB.execute<Identity>(
    sql`select slug,uid,field_ids fields from object_types where tenant=${tenant} order by uid`,
  )
}
export async function bind(value: Policy, tenant = principal().tenant): Promise<Bound> {
  const entries = await identities(tenant)
  for (const row of value.objects) {
    const item = entries.find((x) => x.slug === row.kind)
    if (!item) throw new Problem('Unknown object type')
    for (const field of [...(row.readFields ?? []), ...(row.writeFields ?? [])])
      if (!baseFields.some((k) => k === field) && !Object.hasOwn(item.fields, field))
        throw new Problem('Unknown field')
  }
  if (value.spaces?.length) {
    const ids = await rootDB.execute(
      sql`select id from directory where tenant=${tenant} and kind='space' and id=any(${`{${value.spaces.join(',')}}`}::uuid[])`,
    )
    if (ids.length !== value.spaces.length) throw new Problem('Invalid space selection')
  }
  return { value, identities: entries }
}
function resolve({ value, identities }: Bound, now: Identity[]): Policy {
  return {
    ...value,
    objects: now.flatMap<ObjectRule>((item) => {
      const before = identities.find((x) => x.uid === item.uid)
      if (!before) return value.future.length ? [{ kind: item.slug, allow: value.future, deny: [] }] : []
      const row = value.objects.find((r) => r.kind === before.slug)
      if (!row) return []
      const valid = (key: string) =>
        key.startsWith('$') || (!!before.fields[key] && before.fields[key] === item.fields[key])
      return [
        {
          ...row,
          kind: item.slug,
          readFields: row.readFields?.filter(valid),
          writeFields: row.writeFields?.filter(valid),
        },
      ]
    }),
  }
}
// Human grants add capabilities, but all explicit denies, field and location
// boundaries constrain them. A credential can only intersect that result.
export function combine(values: Policy[], mode: 'union' | 'intersection'): Policy {
  if (!values.length) return empty()
  const matches = <T>(list: T[][], x: T) =>
    mode === 'union' ? list.some((v) => v.includes(x)) : list.every((v) => v.includes(x))
  const all = new Set(values.flatMap((x) => x.objects.map((o) => o.kind)))
  const objects: ObjectRule[] = []
  for (const kind of all) {
    const rules = values.map((v) => v.objects.find((o) => o.kind === kind))
    const allow = action.options.filter(
      (a) =>
        matches(
          rules.map((r) => r?.allow ?? []),
          a,
        ) && !rules.some((r) => r?.deny.includes(a)),
    )
    const fields = (key: 'readFields' | 'writeFields') =>
      rules.reduce<string[] | undefined>((list, r) => intersect(list, r?.[key]), undefined)
    if (allow.length)
      objects.push({
        kind,
        allow,
        deny: [],
        readFields: fields('readFields'),
        writeFields: fields('writeFields'),
      })
  }
  const global = workspaceAction.options.filter(
    (a) =>
      matches(
        values.map((v) => v.global),
        a,
      ) && !values.some((v) => v.deny.includes(a)),
  )
  const spaces = values.reduce<string[] | undefined>((list, v) => intersect(list, v.spaces), undefined)
  const future = action.options.filter((a) =>
    matches(
      values.map((v) => v.future),
      a,
    ),
  )
  return {
    ...empty(),
    objects,
    global,
    spaces,
    future,
    records: values.find((v) => v.records !== 'accessible')?.records ?? 'accessible',
  }
}
async function latest(tenant: string, id: string) {
  const [row] = await rootDB.execute(
    sql`select v.policy from permission_profiles p join profile_versions v on (p.tenant,p.id,p.version)=(v.tenant,v.profile,v.version) where p.tenant=${tenant} and p.id=${id}`,
  )
  if (!row) throw new Problem('Unknown permission profile', 403)
  return bound.parse(row['policy'])
}
// Apply the same ceilings when issuing a credential and when authorizing
// a request. A managed editor can receive explicit schema permissions.
export function roleLimits(role: string, managed: boolean, credential: boolean) {
  const privileged = role === 'admin' || role === 'owner' || (role === 'editor' && managed)
  return {
    action: (cap: Action) => {
      if (privileged) return true
      if (role === 'editor')
        return (
          !credential ||
          (cap !== 'layouts.manage' && (!cap.startsWith('schema.') || cap === 'schema.read'))
        )
      return cap.endsWith('.read') || cap.startsWith('comments.') || cap.startsWith('views.')
    },
    global: (cap: WorkspaceAction) => {
      return (
        privileged || !['schema.objects.create', 'modules.install', 'automations.manage'].includes(cap)
      )
    },
  }
}
export async function freeze(options: CredentialOptions, p = principal()) {
  const ceilings: Bound[] = []
  if (options.profile) ceilings.push(await latest(p.tenant, options.profile))
  if (options.policy) ceilings.push(await bind(options.policy, p.tenant))
  if (p.policy) {
    const snapshot = await bind(p.policy, p.tenant)
    for (const records of p.recordScopes ?? [p.policy.records])
      ceilings.push({
        ...snapshot,
        value: { ...snapshot.value, records: policy.shape.records.parse(records) },
      })
  }
  if (!ceilings.length) throw new Problem('Explicit grant required', 403)
  // A subsequent role promotion cannot upgrade a credential minted by a
  // viewer or grant an editor schema privileges they did not have at issue.
  if (!['admin', 'owner'].includes(p.role)) {
    const limits = roleLimits(p.role, !!p.policy, true)
    for (const b of ceilings) {
      b.value = {
        ...b.value,
        objects: b.value.objects.map((o) => ({ ...o, allow: o.allow.filter(limits.action) })),
        future: b.value.future.filter(limits.action),
        global: b.value.global.filter(limits.global),
      }
    }
  }
  return { ...options, ceilings }
}
export async function authorize(p: Principal, channel?: 'mcp' | 'rest') {
  const layers: Bound[] = []
  const grants: Bound[] = []
  let managed = false
  if (!['owner', 'admin'].includes(p.role)) {
    const profiles =
      await rootDB.execute(sql`select v.policy from profile_members m left join principal_profiles a on a.tenant=m.tenant and (a.expires is null or a.expires>now())
      and ((a.target='user' and a.subject=m.principal) or (a.target='group' and exists(select from group_users where tenant=m.tenant and principal=m.principal and team::text=a.subject)))
      left join permission_profiles d on d.tenant=m.tenant and d.id=a.profile left join profile_versions v on (v.tenant,v.profile,v.version)=(d.tenant,d.id,d.version)
      where m.tenant=${p.tenant} and m.principal=${p.id}`)
    managed = profiles.length > 0
    for (const row of profiles) if (row['policy']) grants.push(bound.parse(row['policy']))
  }
  if (p.client) {
    const [app] = await rootDB.execute(
      sql`select policy,blocked from oauth_client_policies where tenant=${p.tenant} and client=${p.client}`,
    )
    if (app?.['blocked']) throw new Problem('Application suspended', 403)
    if (app?.['policy']) layers.push(bound.parse(app['policy']))
  }
  if (p.restrictions) {
    const options = restrictions.parse(p.restrictions)
    if (options.limits?.until && Date.parse(options.limits.until) <= Date.now())
      throw new Problem('Connection expired. Reconnect to continue.', 403)
    if (options.limits?.recordIds) p.recordIds = options.limits.recordIds
    if (
      channel &&
      !options.interfaces.includes(channel) &&
      !(channel === 'mcp' && options.interfaces.includes('code'))
    )
      throw new Problem('Interface not authorized', 403)
    p.bulk = options.bulk
    p.interfaces = options.interfaces
    if (p.credential && channel) {
      const [usage] = await rootDB.execute<{
        requests: number
      }>(sql`insert into credential_usage values(${p.credential},floor(extract(epoch from now())/60),1)
        on conflict(credential) do update set minute=excluded.minute,requests=case when credential_usage.minute=excluded.minute then credential_usage.requests+1 else 1 end returning requests`)
      if (!usage || usage.requests > options.rate)
        throw new Problem('Credential request limit reached', 429)
    }
    layers.push(...options.ceilings)
    if (options.profile) layers.push(await latest(p.tenant, options.profile))
  }
  if (!managed && !layers.length) return p
  const catalog = await identities(p.tenant)
  const policies = layers.map((x) => resolve(x, catalog))
  if (managed)
    policies.push(
      combine(
        grants.map((x) => resolve(x, catalog)),
        'union',
      ),
    )
  const effective = combine(policies, 'intersection')
  const limits = roleLimits(p.role, managed, !!p.credential)
  for (const row of effective.objects) {
    row.allow = p.kinds?.length && !p.kinds.includes(row.kind) ? [] : row.allow.filter(limits.action)
  }
  effective.global = effective.global.filter(limits.global)
  if (p.space) effective.spaces = intersect(effective.spaces, [p.space])
  p.policy = effective
  p.recordScopes = [...new Set([...layers, ...grants].map((x) => x.value.records))]
  return p
}
