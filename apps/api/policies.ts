import { randomBytes, createHash } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { app, route, base, params, success, body, ok } from './http'
import { db, principal, rootDB, scoped, primaryTenant } from '../../packages/db'
import { oidcTeam, serviceStatus } from '../../packages/contracts/permissions'
import { administrator, member, changed } from '../../packages/permissions'
import { conversionChecks } from '../../packages/permissions/conversion'
import { definitions } from '../../packages/db/repository'
import { readField } from '../../packages/contracts/productivity'
import { useFeature } from '../../packages/contracts/features'
import type { Entry } from '../../packages/contracts'
import {
  bind,
  authorize,
  freeze,
  fieldAllowed,
  permits,
  rule,
  canReadAllFields,
  recordManagementActions,
} from '../../packages/permissions/policy'
import {
  profile,
  profileEdit,
  assignment,
  policyDirectory,
  clientRule,
  inspection,
  decision,
  auditEvent,
  serviceInput,
  credentialOptions,
} from '../../packages/contracts/permissions'
import { Problem } from '@lifebase/core/service'
import { authentication, changeAuthentication } from './authentication-settings'

const path = `${base}/permissions`
const manager = () => administrator() && !principal().policy && !principal().credential
async function versions(id?: string) {
  const rows = await db.execute(sql`select v.profile id,v.name,v.version,v.policy,v.created::text updated
    from profile_versions v join permission_profiles p on v.profile=p.id and v.tenant=p.tenant
    where ${id ? sql`p.id=${id}` : sql`v.version=p.version`} order by v.created desc`)
  return rows.map((row) =>
    profile.parse({
      ...row,
      policy: z.object({ value: profile.shape.policy }).parse(row['policy']).value,
    }),
  )
}
app.openapi(
  route('permissions', 'Access', 'List permission profiles and current access', 'owner', {
    method: 'get',
    path,
    responses: ok(policyDirectory),
  }),
  async (c) => {
    const manage = manager()
    const clients = manage
      ? await db.execute(sql`select client,blocked,policy->'value' as policy from oauth_client_policies`)
      : []
    return c.json(
      policyDirectory.parse({
        manage,
        profiles: manage ? await versions() : [],
        effective: principal().policy ?? null,
        clients,
        assignments: manage
          ? await db.execute(
              sql`select target,subject,profile,to_char(expires at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') expires from principal_profiles`,
            )
          : [],
        managed: manage
          ? (await db.execute<{ principal: string }>(sql`select principal from profile_members`)).map(
              (x) => x.principal,
            )
          : [],
        code: !!process.env['LIFEBASE_SANDBOX'],
        mappings:
          manage && principal().tenant === primaryTenant && principal().id === 'local'
            ? (await authentication()).entries.flatMap((p) =>
                Object.entries(p.groupMapping).map(([claim, team]) => ({ provider: p.id, claim, team })),
              )
            : [],
        services: manage
          ? await rootDB.execute(
              sql`select s.principal,k.suspended from service_accounts s join api_keys k on k.tenant=s.tenant and k.owner_id=s.principal where s.tenant=${principal().tenant}`,
            )
          : [],
      }),
      200,
    )
  },
)
app.openapi(
  route('oidcTeam', 'Access', 'Map a managed identity claim to a workspace group', 'owner', {
    method: 'put',
    path: `${path}/oidc`,
    request: body(oidcTeam),
    responses: ok(success),
  }),
  async (c) => {
    if (!manager() || principal().tenant !== primaryTenant || principal().id !== 'local')
      throw new Problem('Instance owner required', 403)
    const input = c.req.valid('json')
    const config = await authentication()
    const provider = config.entries.find((p) => p.id === input.provider)
    if (!provider) throw new Problem('Unknown provider')
    const groupMapping = { ...provider.groupMapping }
    if (input.team) groupMapping[input.claim] = input.team
    else delete groupMapping[input.claim]
    await changeAuthentication(
      { action: 'save', id: input.provider, revision: config.revision, values: { groupMapping } },
      c.var.verifiedAt,
    )
    await changed('OIDC mapping')
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('serviceStatus', 'Access', 'Suspend or resume a service account', 'owner', {
    method: 'put',
    path: `${path}/services`,
    request: body(serviceStatus),
    responses: ok(success),
  }),
  async (c) => {
    if (!manager()) throw new Problem('Workspace administrator required', 403)
    const input = c.req.valid('json')
    const rows =
      await rootDB.execute(sql`update api_keys k set suspended=${input.suspended} from service_accounts s
    where k.owner_id=s.principal and k.tenant=s.tenant and s.tenant=${principal().tenant} and s.principal=${input.principal} returning k.id`)
    if (!rows.length) throw new Problem('Unknown service account', 404)
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('profileHistory', 'Access', 'Inspect immutable profile versions', 'owner', {
    method: 'get',
    path: `${path}/{id}/versions`,
    request: { params },
    responses: ok(z.array(profile)),
  }),
  async (c) => c.json(await versions(c.req.valid('param').id), 200),
)
app.openapi(
  route('editProfile', 'Access', 'Create a profile or publish a new version', 'owner', {
    method: 'post',
    path,
    request: body(profileEdit),
    responses: ok(profile),
  }),
  async (c) => {
    const input = c.req.valid('json')
    const value = await bind(input.policy)
    const [row] = await db.execute<{ id: string; version: number; updated: string }>(
      input.id
        ? sql`update permission_profiles set name=${input.name},version=version+1,updated=now() where id=${input.id} and version=${input.version ?? 0} returning id,version,updated::text`
        : sql`insert into permission_profiles(name,version) values(${input.name},1) returning id,version,updated::text`,
    )
    if (!row) throw new Problem('Profile changed. Reload before saving.', 409)
    await db.execute(
      sql`insert into profile_versions(profile,version,name,policy) values(${row.id},${row.version},${input.name},${JSON.stringify(value)}::jsonb)`,
    )
    await changed('profile', row.id)
    return c.json(profile.parse({ ...input, ...row }), 200)
  },
)
app.openapi(
  route('assignProfile', 'Access', 'Set a member or group permission boundary', 'owner', {
    method: 'post',
    path: `${path}/assign`,
    request: body(assignment),
    responses: ok(success),
  }),
  async (c) => {
    const a = c.req.valid('json')
    const [valid] = await db.execute(
      a.target === 'group'
        ? sql`select 1 from directory where id::text=${a.subject} and kind='group'`
        : sql`select 1 from members where tenant=lb_tenant() and principal=${a.subject} and role not in ('owner','admin')`,
    )
    if (!valid) throw new Problem('Select a workspace group or non-administrative member')
    if (a.profile) {
      if (!(await db.execute(sql`select id from permission_profiles where id=${a.profile}`)).length)
        throw new Problem('Unknown profile')
      await db.execute(sql`insert into principal_profiles(target,subject,profile,expires) values(${a.target},${a.subject},${a.profile},${a.expires})
      on conflict(tenant,target,subject) do update set profile=excluded.profile,expires=excluded.expires`)
    } else {
      await db.execute(
        sql`delete from principal_profiles where target=${a.target} and subject=${a.subject}`,
      )
      if (a.restoreRole && a.target === 'user')
        await db.execute(sql`delete from profile_members where principal=${a.subject}
      and not exists(select from group_users g join principal_profiles a on a.subject=g.team::text and a.target='group' where g.principal=${a.subject})
      and not exists(select from service_accounts where principal=${a.subject})`)
    }
    await changed('assignment', a.profile ?? undefined)
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('clientPolicy', 'Access', 'Limit or suspend an OAuth client in this workspace', 'owner', {
    method: 'put',
    path: `${path}/clients`,
    request: body(clientRule),
    responses: ok(success),
  }),
  async (c) => {
    const input = c.req.valid('json')
    const value = input.policy ? JSON.stringify(await bind(input.policy)) : null
    await db.execute(sql`insert into oauth_client_policies(client,blocked,policy) values(${input.client},${input.blocked},${value}::jsonb)
    on conflict(tenant,client) do update set blocked=excluded.blocked,policy=excluded.policy`)
    await changed('client policy')
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route(
    'inspectAccess',
    'Access',
    'Explain member or credential access to an object or record',
    'owner',
    {
      method: 'post',
      path: `${path}/inspect`,
      request: body(inspection),
      responses: ok(decision),
    },
  ),
  async (c) => {
    const q = c.req.valid('json')
    const user = await member(q.subject, principal().tenant)
    if (q.credential) {
      const [key] =
        await rootDB.execute(sql`select restrictions from api_keys where tenant=${user.tenant} and owner_id=${user.id} and id=${q.credential}
      and not suspended and (expires is null or expires>now()) and restrictions is not null`)
      if (!key) throw new Problem('Select an active custom credential', 404)
      user.credential = q.credential
      user.restrictions = key['restrictions']
    }
    if (
      q.record &&
      !(await db.execute(sql`select 1 from records where id=${q.record} and kind=${q.kind}`)).length
    )
      throw new Problem('Record unavailable', 404)
    const checks = await scoped(await authorize(user), async () => {
      const writer = ['owner', 'admin', 'editor'].includes(user.role)
      const role =
        q.action.endsWith('.read') ||
        q.action === 'comments.create' ||
        (writer && (!q.action.startsWith('schema.') || !!user.policy || administrator()))
      const list = [{ label: 'Workspace role', passed: role }]
      if (q.action === 'records.convert') {
        list.push(...conversionChecks(q.kind, q.destination, permits, rule))
        if (q.destination && q.destination !== q.kind) {
          const objects = await db.execute(
            sql`select slug from object_types where slug in (${q.kind}, ${q.destination})`,
          )
          list.push({ label: 'Source and destination objects available', passed: objects.length === 2 })
        }
      } else list.push({ label: 'Object and profile rules', passed: permits(q.action, q.kind) })
      if (
        ['files.read', 'codex.approve', 'finance.post'].includes(q.action) ||
        recordManagementActions.includes(q.action)
      )
        list.push({ label: 'Full field visibility', passed: canReadAllFields(q.kind) })
      if (q.field)
        list.push({
          label: 'Property access',
          passed: fieldAllowed(q.kind, q.field, !q.action.endsWith('.read')),
        })
      if (q.record) {
        const [record] = await db.execute<{ level: number; value: Entry }>(
          sql`select lb_level(id) level,value from records where id=${q.record} and kind=${q.kind}`,
        )
        if (
          record &&
          [
            'records.update',
            'records.archive',
            'records.convert',
            'records.history.restore',
            'finance.post',
          ].includes(q.action)
        ) {
          const d = (await definitions()).find((x) => x.slug === q.kind)
          const tx = useFeature(d, 'transactions'),
            standard = useFeature(d, 'standards')
          if (tx)
            list.push({
              label: 'Transaction is editable',
              passed: readField(tx, record.value, 'status') !== 'Posted',
            })
          if (standard)
            list.push({
              label: 'Standard approval policy',
              passed:
                readField(standard, record.value, 'status') !== 'Approved' ||
                (permits('codex.approve', q.kind) && canReadAllFields(q.kind)),
            })
        }
        list.push({
          label: 'Record sharing and space',
          passed:
            !!record &&
            record.level >=
              (q.action.endsWith('.read')
                ? 1
                : q.action === 'comments.create'
                  ? 2
                  : q.action === 'sharing.transfer'
                    ? 5
                    : recordManagementActions.includes(q.action) || q.action === 'records.convert'
                      ? 4
                      : 3),
        })
      }
      return list
    })
    return c.json({ allowed: checks.every((x) => x.passed), checks }, 200)
  },
)
app.openapi(
  route('policyAudit', 'Access', 'Inspect recent permission and execution decisions', 'owner', {
    method: 'get',
    path: `${path}/events`,
    responses: ok(z.array(auditEvent)),
  }),
  async (c) =>
    c.json(
      z
        .array(auditEvent)
        .parse(
          await db.execute(
            sql`select id,actor,credential,operation,resource,decision,request,created::text from audit_events order by audit_events.created desc limit 200`,
          ),
        ),
      200,
    ),
)
app.openapi(
  route('serviceAccount', 'Access', 'Provision a profile-bound integration identity and key', 'owner', {
    method: 'post',
    path: `${path}/services`,
    request: body(serviceInput),
    responses: ok(z.object({ principal: z.string(), secret: z.string() })),
  }),
  async (c) => {
    const input = c.req.valid('json')
    const tenant = principal().tenant
    const id = `service:${crypto.randomUUID()}`
    const secret = `lb_${randomBytes(32).toString('hex')}`
    const grant = await freeze(credentialOptions.parse({ profile: input.profile }))
    await rootDB.transaction(async (tx) => {
      await tx.execute(
        sql`insert into principals(id,name,email,active) values(${id},${input.name},'',${tenant})`,
      )
      await tx.execute(sql`insert into members values(${tenant},${id},'editor')`)
      await tx.execute(sql`insert into service_accounts values(${tenant},${id})`)
      await tx.execute(
        sql`insert into principal_profiles(tenant,target,subject,profile) values(${tenant},'user',${id},${input.profile})`,
      )
      await tx.execute(
        sql`insert into api_keys(tenant,owner_id,hash,label,scope,restrictions) values(${tenant},${id},${createHash('sha256').update(secret).digest('hex')},${input.name},'custom',${JSON.stringify(grant)}::jsonb)`,
      )
    })
    return c.json({ principal: id, secret }, 200)
  },
)
