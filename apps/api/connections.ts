import { sql } from 'drizzle-orm'
import { db, rootDB, principal, scoped, type Principal } from '../../packages/db'
import { administrator, changed } from '../../packages/permissions'
import { authorize, bind, freeze, restrictions } from '../../packages/permissions/policy'
import { Problem } from '../../packages/core/service'
import {
  connectionInfo,
  previewInput,
  previewResult,
  type DirectoryCommand,
} from '../../packages/contracts/access'
import { narrowConsent, scopeActions, scopeGlobals, hasConsent } from '../../packages/contracts/consent'
import { consentQuery } from './identity'
import { app, base, body, ok, params, route } from './http'

export async function connectionSummary(client: string, allowed?: string[]) {
  const p = principal()
  const [context] = await db.execute(
    sql`select t.name workspace,p.email from tenants t,principals p where t.id=lb_tenant() and p.id=lb_user()`,
  )
  const [prior] = await rootDB.execute(
    sql`select t.name from app_access a join tenants t on t.id=a.tenant where a.principal=${p.id} and a.client=${client}`,
  )
  const spaces = await db.execute(
    sql`select id,name from directory where kind='space' and (${administrator()} or exists(select from grants g where g.resource=directory.id and g.target in(select lb_targets()) and (g.expires is null or g.expires>now()))) order by name`,
  )
  const selections = await db.execute(sql`select name,ids from sharing_selections order by name`)
  return {
    ...context,
    selections,
    replacing: prior?.['name'],
    spaces: spaces.filter((s) => !allowed || allowed.includes(String(s['id']))),
  }
}
async function connection(binding: string) {
  const p = principal()
  const [row] = await rootDB.execute<{
    client: string
    restrictions: unknown
    scopes: string[]
    kinds: string[]
    space: string | null
  }>(sql`
    select client,restrictions,scopes,kinds,space from app_access where tenant=${p.tenant} and principal=${p.id} and binding=${binding}`)
  if (!row) throw new Problem('Connection unavailable', 404)
  const options = row.restrictions ? restrictions.parse(row.restrictions) : undefined
  const effective = await authorize({
    ...p,
    client: row.client,
    credential: binding,
    restrictions: options,
    kinds: row.kinds,
    ...(row.space ? { space: row.space } : {}),
  })
  const policy =
    effective.policy &&
    narrowConsent(
      effective.policy,
      scopeActions(row.scopes),
      scopeGlobals(row.scopes).filter(
        (a) =>
          a !== 'mcp.code' ||
          (process.env['LIFEBASE_SANDBOX'] && effective.interfaces?.includes('code')),
      ),
      [],
    )
  return {
    options,
    policy,
    effective,
    records: effective.recordScopes ?? [],
    original: row.restrictions,
  }
}
// Use the same RLS context as the app, and project the title before filtering.
async function preview(effective: Principal, filter = '', offset = 0) {
  if (!effective.policy) throw new Problem('Access restricted', 403)
  const titles = effective.policy.objects
    .filter((r) => !r.readFields || r.readFields.includes('$title'))
    .map((r) => r.kind)
  const size = effective.recordIds?.length ?? 50
  const items = await scoped(effective, () =>
    db.execute(sql`
    select id,kind,title from (select id,kind,case when kind=any(${`{${titles.join(',')}}`}::text[]) then value->>'title' else 'Restricted' end title
    from records where value->>'trashed'='false') visible
    where strpos(lower(title),lower(${filter}))>0 order by title,id limit ${size + 1} offset ${offset}`),
  )
  return previewResult.parse({ items: items.slice(0, size), more: items.length > size })
}
app.openapi(
  route('connectionInfo', 'Accounts', 'Review my app in this workspace', 'owner', {
    method: 'get',
    path: base + '/account/connections/{id}',
    request: { params },
    responses: ok(connectionInfo),
  }),
  async (c) => {
    const binding = c.req.valid('param').id
    const { options, policy, records, effective } = await connection(binding)
    const selected =
      effective.recordIds && policy ? (await preview({ ...effective, policy })).items : undefined
    const activity = await rootDB.execute(
      sql`select operation,decision,created::text from audit_events where credential=${binding} and tenant=${principal().tenant} order by created desc limit 10`,
    )
    return c.json(
      connectionInfo.parse({ policy, records, limits: options?.limits ?? {}, activity, selected }),
      200,
    )
  },
)
app.openapi(
  route('previewConsent', 'Accounts', 'Preview visible record titles for consent', 'owner', {
    method: 'post',
    path: base + '/account/preview',
    request: body(previewInput),
    responses: ok(previewResult),
  }),
  async (c) => {
    const { query, permissions, filter, offset, selected } = c.req.valid('json')
    const { client, scopes } = await consentQuery(query)
    const p = principal()
    const effective = await authorize(
      { ...p, client, restrictions: await freeze(permissions, p) },
      'mcp',
    )
    if (!effective.policy) throw new Problem('Access restricted', 403)
    const policy = narrowConsent(effective.policy, scopeActions(scopes), scopeGlobals(scopes), [])
    return c.json(
      await preview(
        { ...effective, policy, ...(selected ? { recordIds: selected } : {}) },
        filter,
        offset,
      ),
      200,
    )
  },
)

export async function householdCommand(input: DirectoryCommand) {
  const p = principal()
  if (p.credential) return false
  switch (input.action) {
    case 'pauseConnection': {
      const rows = await rootDB.execute(
        sql`update app_access set suspended=${input.paused} where tenant=${p.tenant} and principal=${p.id} and binding=${input.binding} returning binding`,
      )
      if (!rows.length) throw new Problem('Connection unavailable', 404)
      break
    }
    case 'reduceConnection': {
      const { options, policy, original } = await connection(input.binding)
      if (!options || !policy) throw new Problem('Reconnect before changing access.')
      // Append a ceiling; never replace frozen permissions, profile versions or identities.
      const reduced = narrowConsent(
        input.policy,
        policy.objects.flatMap((r) => r.allow),
        policy.global,
        [policy],
      )
      if (!hasConsent(reduced)) throw new Problem('Use Revoke to remove all access.')
      if (input.recordIds) {
        const prior = options.limits?.recordIds
        if (!prior || input.recordIds.some((id) => !prior.includes(id)))
          throw new Problem('Reconnect to add records.', 403)
        options.limits = { ...options.limits, recordIds: input.recordIds }
      }
      options.ceilings.push(await bind(reduced))
      const rows =
        await rootDB.execute(sql`update app_access set restrictions=${JSON.stringify(options)}::jsonb
        where tenant=${p.tenant} and principal=${p.id} and binding=${input.binding} and restrictions=${JSON.stringify(original)}::jsonb returning binding`)
      if (!rows.length) throw new Problem('Access changed. Review again.', 409)
      break
    }
    case 'saveSelection':
      if (
        (
          await db.execute(
            sql`select id from records where id=any(${`{${input.ids.join(',')}}`}::uuid[])`,
          )
        ).length !== input.ids.length
      )
        throw new Problem('Review unavailable records.', 403)
      await db.execute(
        sql`insert into sharing_selections(name,ids) values(${input.name},${`{${input.ids.join(',')}}`}::uuid[]) on conflict(tenant,principal,name) do update set ids=excluded.ids`,
      )
      return true
    case 'forgetSelection':
      await db.execute(sql`delete from sharing_selections where name=${input.name}`)
      return true
    case 'requestCollection':
      await db.execute(sql`insert into collection_requests(description) values(${input.description})`)
      break
    case 'fulfill': {
      if (!administrator() || p.policy) throw new Problem('Administrator required', 403)
      const rows = await db.execute(sql`update collection_requests set collection=${input.collection}
        where id=${input.id} and collection is null and exists(select from object_types where slug=${input.collection} and (value->>'enabled')::boolean) returning id`)
      if (!rows.length) throw new Problem('Choose an available collection for an open request.', 409)
      break
    }
    case 'acknowledge':
      await db.execute(
        sql`update collection_requests set seen=true where id=${input.id} and author=lb_user() and collection is not null`,
      )
      break
    default:
      return false
  }
  await changed(input.action)
  return true
}
