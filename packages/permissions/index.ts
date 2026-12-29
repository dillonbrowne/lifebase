import { sql } from 'drizzle-orm'
import { createHash } from 'node:crypto'
import { db, rootDB, principal, scoped, primaryTenant, type Principal, type Tx } from '../db'
import { initial } from '../core/seed'
import { type Entry, type Definition, type Settings, settings, viewEnabled } from '../contracts'
import { Problem } from '../core/service'
import { permits, project, globalPermission, fieldAllowed } from './policy'
import { scopeFor, type Scope } from './scopes'

export const grants = ['none', 'view', 'comment', 'edit', 'manage', 'owner'] as const
export { scopes } from './scopes'
export function allowed(scope: Scope) {
  const { scopes } = principal()
  return !scopes || scopes.includes(scopeFor(scope, scopes))
}
export function administrator() {
  return ['owner', 'admin'].includes(principal().role)
}
export function writer() {
  return ['owner', 'admin', 'editor'].includes(principal().role)
}
export async function requireLevel(record: string, level: number, client: Tx | typeof db = db) {
  const [row] = await client.execute<{ level: number }>(
    sql`select lb_level(id) as level from records where id=${record}`,
  )
  if (!row) throw new Problem('Page unavailable', 404)
  if (row.level < level || (level >= 3 && !writer())) throw new Problem('Insufficient page access', 403)
  return row.level
}
// Each account gets a distinct, reversible sync cursor. Expiration changes the
// namespace even when nobody has written a new workspace generation.
export async function cursor(client: Tx) {
  const [expiry] = await client.execute(
    sql`select max(expires)::text as last from grants where expires<=now()`,
  )
  const { id, tenant, role } = principal()
  const mask = createHash('sha256')
    .update(
      JSON.stringify([
        id,
        tenant,
        role,
        expiry?.['last'],
        principal().credential,
        principal().policy,
        principal().recordScopes,
      ]),
    )
    .digest()
  return (value: string) => {
    const bytes = Buffer.from(value.replaceAll('-', ''), 'hex')
    for (let i = 0; i < 16; i++)
      bytes[i] = (bytes[i] ?? 0) ^ ((mask[i] ?? 0) & (i === 6 ? 15 : i === 8 ? 63 : 255))
    const hex = bytes.toString('hex')
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join(
      '-',
    )
  }
}
export async function member(id: string, tenant?: string): Promise<Principal> {
  const [p] = await rootDB.execute<Principal>(
    sql`select m.principal as id,m.tenant,m.role from active_members m join principals u on u.id=m.principal where u.id=${id} and not u.disabled and m.tenant=coalesce(${tenant ?? null}::uuid,u.active,lb_tenant())`,
  )
  if (!p) throw new Problem('Workspace unavailable', 403)
  return p
}
export async function createTenant(id: string, name: string, client: Tx | typeof rootDB = rootDB) {
  const { objects, records: _examples, ...value } = initial(false)
  const [tenant] = await client.execute<{ id: string }>(
    sql`insert into tenants(name) values(${name}) returning id`,
  )
  if (!tenant) throw new Problem('Unable to create workspace')
  await client.execute(sql`insert into members values(${tenant.id},${id},'owner')`)
  await client.execute(
    sql`insert into workspace(tenant,id,value) values(${tenant.id},1,${JSON.stringify(value)}::jsonb)`,
  )
  await client.execute(
    sql`insert into object_types(tenant,slug,value) select ${tenant.id},x->>'slug',x from jsonb_array_elements(${JSON.stringify(objects)}::jsonb) x`,
  )
  return tenant.id
}
export async function provision(account: { id: string; name: string; email: string }) {
  return rootDB.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(27414821,hashtext(${account.id}))`)
    const [prior] = await tx.execute<{ id: string }>(
      sql`select id from principals where account_id=${account.id}`,
    )
    if (prior) return prior.id
    const email = account.email.toLowerCase()
    const [created] = await tx.execute<{ personal_enabled: boolean }>(
      sql`insert into principals(id,account_id,name,email,personal_enabled)
        values(${account.id},${account.id},${account.name},${email},not exists(
          select from invitations where email=${email} and expires>now() and shared_only and creator='local'))
        returning personal_enabled`,
    )
    if (!created?.personal_enabled) return account.id
    const tenant = await createTenant(account.id, 'Personal', tx)
    await tx.execute(sql`update principals set active=${tenant} where id=${account.id}`)
    return account.id
  })
}
export async function eachTenant<T>(work: () => Promise<T>, job = true) {
  const tenants = await rootDB.execute<{ id: string; tenant: string }>(
    sql`select distinct on(tenant) principal as id,tenant from active_members where role='owner' order by tenant,principal`,
  )
  const out: T[] = []
  for (const p of tenants) out.push(await scoped({ ...p, role: 'owner', job }, work))
  return out
}
export function primaryJob<T>(work: () => Promise<T>) {
  return scoped({ id: 'local', role: 'owner', tenant: primaryTenant }, work)
}
export async function changed(event: string, resource?: string) {
  await db.execute(sql`update workspace set generation=gen_random_uuid()`)
  await db.execute(sql`insert into access_log(event,resource) values(${event},${resource ?? null})`)
}
const { prefs: defaultPrefs, views: defaultViews } = initial(false)
export type Choices = { prefs?: Settings['prefs'] | null; views?: Settings['views'] | null }
/** The first workspace's owner starts from its settings. Everyone else starts from the defaults. */
export function personalChoices(base: Settings, row?: Choices | null, name = 'Member') {
  const original = principal().id === 'local' && principal().tenant === primaryTenant
  return {
    views: row?.views ?? (original ? base.views : defaultViews),
    prefs: row?.prefs ?? (original ? base.prefs : { ...defaultPrefs, name }),
  }
}
export async function personalSettings(
  base: Settings,
  client: Tx | typeof db,
  allViews = false,
  definitions?: Definition[],
) {
  const [row] = await client.execute<Choices & { name: string }>(
    sql`select p.prefs,p.views,u.name from principals u left join personal p on p.principal=u.id where u.id=lb_user()`,
  )
  const { views, prefs } = personalChoices(base, row, row?.name)
  const objects =
    definitions ??
    (allViews || !views.length
      ? []
      : (await client.execute<{ value: Definition }>(sql`select value from object_types`)).map(
          (x) => x.value,
        ))
  return settings.parse({
    prefs: principal().credential && principal().policy && !allViews ? defaultPrefs : prefs,
    views: views.filter(
      (v) =>
        allViews ||
        (viewEnabled(objects, v) &&
          permits('views.read', v.kind) &&
          [v.sort, v.group, ...v.columns, ...v.filters.map((f) => f.field)].every(
            (k) => !k || fieldAllowed(v.kind, ['tags', 'title'].includes(k) ? '$' + k : k),
          )),
    ),
    rules:
      administrator() && globalPermission('automations.manage') && !principal().policy ? base.rules : [],
  })
}
// Merge presentation changes without overwriting another tab’s appearance or dashboard edits.
export async function setPresentation(
  patch: Pick<Settings['prefs'], 'desktopMode' | 'shortcutsHome' | 'hideShortcuts'>,
  defaults: Settings['prefs'],
) {
  const changes = JSON.stringify(patch)
  await db.execute(sql`insert into personal(prefs) values(${JSON.stringify(defaults)}::jsonb || ${changes}::jsonb)
    on conflict(tenant,principal) do update set prefs=coalesce(personal.prefs,excluded.prefs) || ${changes}::jsonb`)
  await db.execute(sql`update workspace set generation=gen_random_uuid()`)
}
export async function setPersonal(patch: Partial<Settings>) {
  await db.execute(sql`insert into personal(prefs,views) values(${JSON.stringify(patch.prefs) ?? null}::jsonb,${JSON.stringify(patch.views) ?? null}::jsonb)
  on conflict(tenant,principal) do update set prefs=case
    when excluded.prefs is null then personal.prefs
    else excluded.prefs || jsonb_strip_nulls(jsonb_build_object('desktopMode',personal.prefs->'desktopMode','shortcutsHome',personal.prefs->'shortcutsHome','hideShortcuts',personal.prefs->'hideShortcuts')) end,views=coalesce(excluded.views,personal.views)`)
  await db.execute(sql`update workspace set generation=gen_random_uuid()`)
}
export async function present(rows: Entry[], client: Tx | typeof db = db, defs?: Definition[]) {
  if (!rows.length) return rows
  const starred = new Set(
    (
      await client.execute<{ record: string }>(
        sql`select record from stars where principal=lb_user() and tenant=lb_tenant() and record=any(${'{' + rows.map((x) => x.id).join(',') + '}'}::uuid[])`,
      )
    ).map((r) => r.record),
  )
  const types =
    (principal().policy ? undefined : defs) ??
    (await client.execute<{ value: Definition }>(sql`select value from object_types`)).map(
      (x) => x.value,
    )
  const fields = new Map(
    types.map((d) => [d.slug, d.fields.filter((f) => f.type === 'relation').map((f) => f.key)]),
  )
  const refs = new Set<string>()
  for (const r of rows) {
    if (r.parent) refs.add(r.parent)
    for (const x of r.links) refs.add(x.to)
    for (const k of fields.get(r.kind) ?? []) {
      const ids = r.data[k]
      if (Array.isArray(ids)) for (const id of ids) refs.add(id)
    }
  }
  const visible = new Set(
    refs.size
      ? (
          await client.execute<{ id: string }>(
            sql`select id from records where id=any(${'{' + [...refs].join(',') + '}'}::uuid[])`,
          )
        ).map((x) => x.id)
      : [],
  )
  return rows.map((r) => {
    const data = { ...r.data }
    for (const k of fields.get(r.kind) ?? []) {
      const ids = data[k]
      if (Array.isArray(ids)) data[k] = ids.filter((id) => visible.has(id))
    }
    return project({
      ...r,
      data,
      parent: r.parent && visible.has(r.parent) ? r.parent : null,
      links: r.links.filter((x) => visible.has(x.to)),
      favorite: starred.has(r.id),
    })
  })
}
export async function one(row: Entry, client: Tx | typeof db = db) {
  const [entry] = await present([row], client)
  if (!entry) throw new Problem('Page unavailable', 404)
  return entry
}
// Edits to a shared page cannot overwrite links the caller cannot see.
export function retainHidden(raw: Entry, visible: Entry, edited: Entry, def: Definition) {
  const data = { ...edited.data }
  for (const field of def.fields) {
    if (field.type !== 'relation') continue
    const all = raw.data[field.key]
    const shown = visible.data[field.key]
    const next = data[field.key]
    if (Array.isArray(all) && Array.isArray(shown) && shown.length !== all.length)
      data[field.key] = [
        ...(Array.isArray(next) ? next : []),
        ...all.filter((id) => !shown.includes(id)),
      ]
  }
  const shown = new Set(visible.links.map((x) => x.to))
  return {
    ...edited,
    ...(!fieldAllowed(raw.kind, '$title') && edited.title === visible.title ? { title: raw.title } : {}),
    ...(!fieldAllowed(raw.kind, '$body') && edited.body === visible.body
      ? { body: raw.body, doc: raw.doc }
      : {}),
    ...(!fieldAllowed(raw.kind, '$tags') && !edited.tags.length ? { tags: raw.tags } : {}),
    ...(!fieldAllowed(raw.kind, '$cover') && !edited.cover ? { cover: raw.cover } : {}),
    ...(!fieldAllowed(raw.kind, '$parent') ? { folderPath: raw.folderPath } : {}),
    data,
    parent: raw.parent && !visible.parent ? raw.parent : edited.parent,
    links: [...edited.links, ...raw.links.filter((x) => !shown.has(x.to))],
  }
}
