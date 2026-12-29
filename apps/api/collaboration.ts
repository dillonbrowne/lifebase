import { randomBytes } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { z } from '@hono/zod-openapi'
import { db, rootDB, principal, primaryTenant } from '../../packages/db'
import { conversionChecks } from '../../packages/permissions/conversion'
import {
  authorize,
  roleLimits,
  canReadAllFields,
  permits,
  recordManagementActions,
  requireAction,
  rule,
} from '../../packages/permissions/policy'
import { Problem, metadata, save } from '../../packages/core/service'
import { record } from '../../packages/contracts'
import { connectionSummary, householdCommand } from './connections'
import { scopeActions, scopeGlobals } from '../../packages/contracts/consent'
import { policy } from '../../packages/contracts/permissions'
import {
  createTenant,
  administrator,
  changed,
  grants,
  requireLevel,
  writer,
} from '../../packages/permissions'
import {
  accessInfo,
  invitationInfo,
  sharedCreation,
  consentInfo,
  directory,
  directoryCommand,
  joinWorkspace,
  loginOptions,
  result,
  setup,
  sharedPage,
  externalEdit,
  externalPage,
  shareCommand,
  type DirectoryCommand,
  type ShareCommand,
} from '../../packages/contracts/access'
import { authentication, changeAuthentication } from './authentication-settings'
import { claimed, consentQuery, digest, identity, origin, registering, resource } from './identity'
import { password, legacyAvailable, checkBootstrap } from './auth'
import { app, base, body, ok, params, route, success } from './http'

const path = `${base}/collaboration`
const secret = () => randomBytes(32).toString('base64url')
const denied = () => new Problem('This action requires additional permission.', 403)
function admin() {
  if (!administrator()) throw denied()
}
async function inWorkspace(user: string) {
  const [row] = await db.execute(
    sql`select role from members where tenant=lb_tenant() and principal=${user}`,
  )
  if (!row) throw new Problem('Unknown member')
  return row['role']
}
async function space(id: string) {
  if (!(await db.execute(sql`select 1 from directory where kind='space' and id=${id}`)).length)
    throw new Problem('Unknown space')
}
async function ensureTarget(target: string) {
  const [kind, key, ...rest] = target.split(':')
  if (target === 'everyone') return
  if (kind === 'user') return inWorkspace(target.slice(5))
  if (!key || rest.length) throw denied()
  if (
    kind === 'group' &&
    (await db.execute(sql`select 1 from directory where kind='group' and id=${z.uuid().parse(key)}`))
      .length
  )
    return
  if (
    kind === 'workspace' &&
    (
      await db.execute(
        sql`select 1 from active_members where tenant=${z.uuid().parse(key)} and principal=lb_user() and role in ('owner','admin')`,
      )
    ).length
  )
    return
  throw denied()
}
async function list() {
  const p = principal()
  const [me] = await db.execute(
    sql`select email,account_id,personal_enabled from principals where id=lb_user()`,
  )
  const manager = administrator() && !p.policy
  const account = !!me?.['account_id']
  const guest = p.role === 'guest'
  const workspaces = await db.execute(
    sql`select t.id,t.name,m.role from tenants t join active_members m on m.tenant=t.id where m.principal=lb_user() order by t.created`,
  )
  const members = await db.execute(
    sql`select p.id,p.name,m.role,case when ${manager} then p.email else '' end email,
      case when ${p.id === 'local' && p.tenant === primaryTenant && manager && account} and p.account_id is not null
        then p.personal_enabled end as "personalEnabled"
      from members m join principals p on m.principal=p.id where m.tenant=lb_tenant() and (not ${guest} or p.id=lb_user()) order by p.name`,
  )
  const spaces = await db.execute(
    sql`select id,name from directory where kind='space' and (${manager} or exists(select 1 from grants g where g.resource=directory.id and g.target in(select lb_targets()) and (g.expires is null or g.expires>now()))) order by name`,
  )
  const groups = guest
    ? []
    : await db.execute(
        sql`select d.id,d.name,array(select principal from group_users where team=d.id) users from directory d where d.kind='group' order by d.name`,
      )
  const notices = await db.execute(
    sql`select id,record,message,seen from notices where created<=now() order by created desc limit 100`,
  )
  const placements = await db.execute(
    sql`select record,space from placements union select id,space from records where space is not null`,
  )
  const ids = await db.execute<{ id: string; kind: string; mine: boolean; level: number }>(
    sql`select id,kind,owner_id=lb_user() mine,case when ${writer()} and lb_permit(kind,'records.update') then case when owner_id=lb_user() then 5 else lb_level(id) end else 0 end as level from records`,
  )
  const assigned = await db.execute<{ record: string }>(
    sql`select distinct record from discussions where assigned=lb_user()`,
  )
  const invites = manager
    ? await rootDB.execute(
        sql`select email,role,expires::text,shared_only as "sharedOnly" from invitations where tenant=${p.tenant} and expires>now()`,
      )
    : []
  const audit = manager
    ? await db.execute(
        sql`select actor,event,created::text from access_log order by created desc limit 100`,
      )
    : []
  const connections = account
    ? await rootDB.execute(
        sql`select a.client,a.binding,a.tenant,coalesce(c.name,a.client) as name,a.scopes,a.kinds,a.restrictions is not null granular,t.name as workspace,d.name as space,a.used::text,a.created::text,
          case when not exists(select from active_members m where m.tenant=a.tenant and m.principal=a.principal) then 'Workspace unavailable'
          when exists(select from oauth_client_policies cp where cp.tenant=a.tenant and cp.client=a.client and cp.blocked) then 'Blocked'
          when (a.restrictions#>>'{limits,until}')::timestamptz<=now() then 'Expired'
          when a.suspended then 'Paused' else 'Available' end status
          from app_access a join tenants t on t.id=a.tenant left join directory d on d.tenant=a.tenant and d.id=a.space
          left join "oauthClient" c on c."clientId"=a.client where a.principal=${p.id}`,
      )
    : []
  const external =
    guest || p.policy
      ? []
      : await rootDB.execute(
          sql`select r.id,r.value->>'title' title,t.name as source from grants g join records r on g.resource=r.id and g.tenant=r.tenant join tenants t on t.id=r.tenant join available_workspaces w on w.id=r.tenant where g.target=${'workspace:' + p.tenant} and (g.expires is null or g.expires>now()) and r.value->>'trashed'='false'`,
        )
  return directory.parse({
    ...p,
    account,
    personalEnabled: me?.['personal_enabled'],
    administrator: manager,
    invitationsEnabled: (await authentication()).registration !== 'disabled',
    instanceOwner: p.id === 'local' && p.tenant === primaryTenant,
    email: me?.['email'],
    mcp: resource,
    workspaces,
    members: members.map((m) => ({ ...m, personalEnabled: m['personalEnabled'] ?? undefined })),
    spaces: spaces.filter((x) => !p.policy?.spaces || p.policy.spaces.includes(String(x['id']))),
    groups,
    notices,
    placements,
    shared: ids.filter((x) => !x.mine).map((x) => x.id),
    editableShared: ids.filter((x) => !x.mine && x.level >= 3).map((x) => x.id),
    manageableShared: ids
      .filter(
        (x) => !x.mine && x.level >= 4 && permits('records.move', x.kind) && canReadAllFields(x.kind),
      )
      .map((x) => x.id),
    editableOwned: ids.filter((x) => x.mine && x.level >= 3).map((x) => x.id),
    owned: ids.filter((x) => x.mine).map((x) => x.id),
    assigned: assigned.map((x) => x.record),
    requests:
      account && !p.credential
        ? await db.execute(
            sql`select id,author,description,collection,seen from collection_requests where not seen and (author=lb_user() or (${manager} and collection is null)) order by created`,
          )
        : [],
    connections,
    audit,
    invites,
    external,
  })
}
import { nextReminder } from '../../packages/core/reminders'
import { repeatReminder } from '../../packages/contracts/access'
async function acceptInvitation(id: string, token: string) {
  await rootDB.transaction(async (tx) => {
    const [user] = await tx.execute<{ email: string }>(
      sql`select email from principals where id=${id} and account_id is not null and not disabled for update`,
    )
    if (!user) throw denied()
    const [invite] = await tx.execute<{ tenant: string; role: string; shared_only: boolean }>(
      sql`delete from invitations i where hash=${digest(token)} and email=${user.email} and expires>now()
        and exists(select from active_members m where m.principal=i.creator and m.tenant=i.tenant and m.role in ('owner','admin'))
        returning tenant,role,shared_only`,
    )
    if (!invite) throw new Problem('Invitation expired, already used, or addressed to another account.')
    const added = await tx.execute(
      sql`insert into members values(${invite.tenant},${id},${invite.role}) on conflict do nothing returning tenant`,
    )
    if (!added.length) throw new Problem('You are already a member of this workspace.')
    await tx.execute(sql`update principals set active=${invite.tenant},
      personal_enabled=personal_enabled and not ${invite.shared_only} where id=${id}`)
    await tx.execute(
      sql`update workspace set generation=gen_random_uuid() where tenant=${invite.tenant}`,
    )
    await tx.execute(
      sql`insert into access_log(tenant,actor,event) values(${invite.tenant},${id},'accept')`,
    )
  })
}

function instanceOwner() {
  const p = principal()
  return (
    p.id === 'local' && p.tenant === primaryTenant && p.role === 'owner' && !p.credential && !p.policy
  )
}

async function changePersonal(input: Extract<DirectoryCommand, { action: 'personal' }>) {
  if (!instanceOwner() || !(await claimed())) throw denied()
  await rootDB.transaction(async (tx) => {
    const [target] = await tx.execute<{ personal_enabled: boolean }>(
      sql`select p.personal_enabled from principals p join members m on m.principal=p.id
        where p.id=${input.user} and m.tenant=${primaryTenant} and p.account_id is not null for update of p,m`,
    )
    if (!target) throw denied()
    if (input.sharedName) {
      if (input.user !== 'local' || input.enabled) throw denied()
      await tx.execute(sql`update tenants set name=${input.sharedName} where id=${primaryTenant}`)
    }
    if (target.personal_enabled === input.enabled) return
    // Preserve private data and credentials. Disabling removes their active
    // membership; restoring an invitee without a private tenant creates one.
    if (input.enabled) {
      const prior =
        await tx.execute(sql`select 1 from members m where m.principal=${input.user} and m.role='owner'
        and not exists(select from shared_workspaces t where t.id=m.tenant) limit 1`)
      if (!prior.length) await createTenant(input.user, 'Personal', tx)
    }
    await tx.execute(sql`update principals set personal_enabled=${input.enabled} where id=${input.user}`)
  })
}

async function command(input: DirectoryCommand, at?: number) {
  const p = principal()
  if (await householdCommand(input)) return { ok: true as const }
  if (p.policy && !['switch', 'accept', 'disconnect', 'seen', 'create'].includes(input.action))
    throw denied()
  let url: string | undefined
  if (input.action === 'seen') {
    const [row] = await db.execute<{ anchor: string; zone: string; frequency: string }>(
      sql`select anchor::text,zone,frequency from notices where id=${input.id} and not seen and created<=now() for update`,
    )
    if (row?.frequency) {
      const next = nextReminder(row.anchor, row.zone, repeatReminder.parse(row.frequency))
      await db.execute(sql`update notices set created=${next},id=gen_random_uuid() where id=${input.id}`)
    } else if (row) await db.execute(sql`update notices set seen=true where id=${input.id}`)
  } else if (input.action === 'disconnect') {
    const auth = await identity()
    await auth.$context
    await rootDB.transaction(async (tx) => {
      const removed = await tx.execute(
        sql`delete from app_access where principal=${p.id} and client=${input.client} and binding=coalesce(${input.binding ?? null}::uuid,binding) returning binding`,
      )
      if (input.binding && !removed.length) throw new Problem('Connection changed. Review again.', 409)
      for (const table of ['oauthConsent', 'oauthAccessToken', 'oauthRefreshToken']) {
        await tx.execute(
          sql`delete from ${sql.identifier(table)} where "clientId"=${input.client} and "userId"=(select account_id from principals where id=${p.id})`,
        )
      }
    })
  } else if (input.action === 'accept') {
    await acceptInvitation(p.id, input.token)
    return { ok: true as const }
  } else if (input.action === 'personal') {
    await changePersonal(input)
  } else if (input.action === 'create' || input.action === 'switch') {
    if (!(await claimed()) && p.id === 'local') throw new Problem('Create an owner account first.')
    await rootDB.transaction(async (tx) => {
      const [user] = await tx.execute<{ personal_enabled: boolean }>(
        sql`select personal_enabled from principals where id=${p.id} for update`,
      )
      if (input.action === 'create' && !user?.personal_enabled) throw denied()
      const tenant = input.action === 'create' ? await createTenant(p.id, input.name, tx) : input.tenant
      const rows = await tx.execute(
        sql`update principals set active=${tenant} where id=${p.id} and exists(select 1 from active_members where principal=${p.id} and tenant=${tenant}) returning id`,
      )
      if (!rows.length) throw denied()
    })
  } else {
    admin()
    switch (input.action) {
      case 'invite': {
        if (input.sharedOnly && !instanceOwner()) throw denied()
        if ((await authentication()).registration === 'disabled')
          throw new Problem('Invitations disabled')
        if (p.role !== 'owner' && input.role === 'admin') throw denied()
        const token = secret()
        await rootDB.transaction(async (tx) => {
          const email = input.email.toLowerCase()
          await tx.execute(sql`select pg_advisory_xact_lock(27414843,hashtext(${p.tenant + email}))`)
          if (
            (
              await tx.execute(
                sql`select 1 from invitations where tenant=${p.tenant} and email=${email} and expires>now()`,
              )
            ).length
          )
            throw new Problem('Cancel the existing invitation before replacing it.', 409)
          await tx.execute(
            sql`insert into invitations(hash,tenant,email,role,expires,creator,shared_only)
            values(${digest(token)},${p.tenant},${input.email.toLowerCase()},${input.role},now()+interval '7 days',${p.id},${input.sharedOnly ?? false})`,
          )
        })
        url = origin + '/?invite=' + token
        break
      }
      case 'cancel':
        await rootDB.execute(
          sql`delete from invitations where email=${input.email.toLowerCase()} and tenant=${p.tenant}`,
        )
        break
      case 'member': {
        const role = await inWorkspace(input.user)
        if (
          role === 'owner' ||
          p.id === input.user ||
          (p.role !== 'owner' && (role === 'admin' || input.role === 'admin'))
        )
          throw denied()
        if (input.role)
          await rootDB.execute(
            sql`update members set role=${input.role} where tenant=${p.tenant} and principal=${input.user}`,
          )
        else
          await rootDB.execute(
            sql`delete from members where tenant=${p.tenant} and principal=${input.user} and role<>'owner'`,
          )
        break
      }
      case 'directory':
        await db.execute(sql`insert into directory(kind,name) values(${input.kind},${input.name})`)
        break
      case 'remove':
        if (
          p.tenant === primaryTenant &&
          (await authentication()).entries.some((v) => Object.values(v.groupMapping).includes(input.id))
        )
          throw new Problem('Remove the identity group mapping first.', 409)
        await db.execute(sql`delete from directory where id=${input.id}`)
        break
      case 'group':
        await ensureTarget('group:' + input.id)
        await inWorkspace(input.user)
        if (input.add)
          await db.execute(
            sql`insert into group_users(team,principal) values(${input.id},${input.user}) on conflict do nothing`,
          )
        else
          await db.execute(
            sql`delete from group_users where team=${input.id} and principal=${input.user}`,
          )
        break
      case 'oidc': {
        const v = input.provider
        await changeAuthentication(
          {
            action: 'save',
            id: v.id,
            revision: (await authentication()).revision,
            values: {
              name: v.name,
              issuer: v.issuer,
              clientId: v.client,
              clientSecret: v.secret,
              domains: v.domains,
              roleMapping: v.mapping,
            },
          },
          at,
        )
        break
      }
      case 'deleteProvider':
        await changeAuthentication(
          { action: 'remove', id: input.id, revision: (await authentication()).revision },
          at,
        )
    }
  }
  await changed(input.action)
  return { ok: true as const, ...(url ? { url } : {}) }
}
async function info(id: string) {
  const p = principal()
  const [page] = await db.execute(
    sql`select kind,lb_level(id) level,space,inherit,owner_id as owner from records where id=${id}`,
  )
  if (!page) {
    if (p.policy) throw denied()
    admin()
    await space(id)
  }
  const kind = String(page?.['kind'])
  const level = page ? Number(page['level']) : 4
  const canManage =
    writer() && canReadAllFields(kind) && recordManagementActions.some((action) => permits(action, kind))
  // Conversion needs a Manage grant, but never authorizes sharing metadata.
  const manage = level >= 4 && canManage
  const canConvert =
    level >= 4 &&
    !manage &&
    writer() &&
    permits('records.convert', kind) &&
    p.policy?.objects.some((target) =>
      conversionChecks(kind, target.kind, permits, rule).every((check) => check.passed),
    )
  const effective =
    manage || !page
      ? level
      : canConvert
        ? 4
        : Math.min(
            level,
            writer() && permits('records.update', kind) ? 3 : permits('comments.create', kind) ? 2 : 1,
          )
  if (p.credential && !manage && !permits('comments.read', kind)) throw denied()
  const [reminder] = await db.execute(
    sql`select created::text as due,frequency from notices where record=${id} and message='Reminder' and not seen`,
  )
  const grants =
    manage && permits('sharing.manage', kind)
      ? await db.execute(
          sql`select id,target,level,children,expires::text from grants where resource=${id} order by target`,
        )
      : []
  const links =
    manage && permits('sharing.links', kind)
      ? await db.execute(
          sql`select id,expires::text from share_links where record=${id} and expires>now()`,
        )
      : []
  const comments = !permits('comments.read', kind)
    ? []
    : await db.execute(
        sql`select id,author,body,assigned,created::text from discussions where record=${id} order by created`,
      )
  const paths = p.policy ? [] : await db.execute(sql`select * from lb_paths(${id})`)
  const audience =
    page && !p.credential && manage && permits('sharing.manage', kind) && permits('sharing.links', kind)
      ? (
          await rootDB.execute<{ target: string }>(sql`with recursive tree as (
        select id,space,inherit,(value->>'parent')::uuid parent from records where tenant=${p.tenant} and id=${id}
        union select r.id,r.space,r.inherit,(r.value->>'parent')::uuid from records r join tree t on t.parent=r.id where t.inherit and r.tenant=${p.tenant})
        select distinct g.target from grants g join tree t on ((g.resource=t.id and (t.id=${id} or g.children)) or (t.inherit and g.resource=t.space))
        where g.tenant=${p.tenant} and (g.expires is null or g.expires>now())`)
        ).map((r) => r.target)
      : undefined
  return accessInfo.parse({
    audience,
    space: null,
    inherit: false,
    owner: '',
    ...page,
    level: effective,
    ...(p.credential && !manage ? { owner: '', space: null, inherit: false } : {}),
    reminder: p.credential ? null : (reminder?.['due'] ?? null),
    repeat: p.credential ? null : (reminder?.['frequency'] ?? null),
    grants,
    comments,
    paths,
    links,
  })
}
async function share(id: string, input: ShareCommand) {
  const p = principal()
  if (input.action === 'snooze') {
    if (p.credential) throw denied()
    await requireLevel(id, 1)
    const result =
      await db.execute(sql`update notices set created=now()+${input.minutes}*interval '1 minute',id=gen_random_uuid()
      where record=${id} and id=${input.notice} and message='Reminder' and not seen and created<=now() returning id`)
    if (!result.length) throw new Problem('This reminder has already changed', 409)
    return { ok: true as const }
  }
  if (input.action === 'remind') {
    if (p.credential) throw denied()
    await requireLevel(id, 1)
    await db.execute(sql`select pg_advisory_xact_lock(27414842,hashtext(${p.id + id}))`)
    await db.execute(
      sql`delete from notices where record=${id} and message='Reminder' and recipient=lb_user()`,
    )
    if (input.at)
      await db.execute(
        sql`insert into notices(record,recipient,message,created,anchor,frequency,zone) values(${id},lb_user(),'Reminder',${input.at},${input.at},${input.repeat ?? null},${input.zone ?? 'UTC'})`,
      )
    return { ok: true as const }
  }
  const isSpace =
    (await db.execute(sql`select 1 from directory where id=${id} and kind='space'`)).length > 0
  if (isSpace) {
    admin()
    if (p.policy) throw denied()
    if (input.action !== 'grant' && input.action !== 'revoke') throw denied()
  } else {
    await requireLevel(id, input.action === 'comment' ? 2 : input.action === 'transfer' ? 5 : 4)
    if (p.policy) {
      const [row] = await db.execute<{ kind: string }>(sql`select kind from records where id=${id}`)
      if (!row) throw denied()
      if (input.action !== 'comment' && !canReadAllFields(row.kind)) throw denied()
      requireAction(
        input.action === 'comment'
          ? 'comments.create'
          : input.action === 'transfer'
            ? 'sharing.transfer'
            : ['link', 'unlink'].includes(input.action)
              ? 'sharing.links'
              : ['move', 'placement'].includes(input.action)
                ? 'records.move'
                : 'sharing.manage',
        row.kind,
      )
      if (
        input.action === 'move' &&
        p.policy.spaces &&
        (!input.space || !p.policy.spaces.includes(input.space))
      )
        throw denied()
      if (input.action === 'placement' && p.policy.spaces && !p.policy.spaces.includes(input.space))
        throw denied()
      if (input.action === 'grant' && input.children) throw denied()
    }
  }
  let url: string | undefined
  switch (input.action) {
    case 'grant':
      if (input.expires && Date.parse(input.expires) <= Date.now())
        throw new Problem('Choose a future expiration')
      for (const target of new Set(input.targets)) {
        await ensureTarget(target)
        let mapping = null
        if (target.startsWith('workspace:')) {
          const destination = target.slice('workspace:'.length)
          if (
            destination === p.tenant ||
            isSpace ||
            input.children ||
            !['view', 'edit'].includes(input.level)
          )
            throw new Problem('Share a single page for viewing or mapped text editing.')
          if (input.level === 'edit') {
            await requireLevel(id, 5)
            if (
              !input.mapping ||
              !(
                await rootDB.execute(
                  sql`select 1 from records r,object_types t where r.id=${id} and r.tenant=${p.tenant} and r.kind=${input.mapping.source} and t.tenant=${destination} and t.slug=${input.mapping.destination}`,
                )
              ).length
            )
              throw new Problem('Choose a valid source and destination object mapping.')
            mapping = JSON.stringify(input.mapping)
          }
        }
        await db.execute(sql`insert into grants(resource,target,level,children,expires,mapping) values(${id},${target},${grants.indexOf(input.level)},${input.children},${input.expires},${mapping}::jsonb)
          on conflict(tenant,resource,target) do update set level=excluded.level,children=excluded.children,expires=excluded.expires,mapping=excluded.mapping`)
      }
      break
    case 'revoke':
      await db.execute(sql`delete from grants where id=${input.id} and resource=${id}`)
      break
    case 'move':
      if (input.space) await space(input.space)
      await db.execute(
        sql`update records set space=${input.space},inherit=${input.inherit} where id=${id}`,
      )
      break
    case 'placement':
      await space(input.space)
      if (input.add)
        await db.execute(
          sql`insert into placements(record,space) values(${id},${input.space}) on conflict do nothing`,
        )
      else await db.execute(sql`delete from placements where record=${id} and space=${input.space}`)
      break
    case 'transfer':
      if (!['owner', 'admin', 'editor'].includes(String(await inWorkspace(input.user)))) throw denied()
      await rootDB.execute(
        sql`update records set owner_id=${input.user} where tenant=${p.tenant} and id=${id} and owner_id=${p.id}`,
      )
      break
    case 'comment': {
      const recipients = new Set(input.mentions)
      if (input.assigned) recipients.add(input.assigned)
      for (const user of recipients) {
        await inWorkspace(user)
        await db.execute(
          sql`insert into notices(record,recipient,message) values(${id},${user},${input.assigned === user ? 'Assigned to you' : 'Mentioned you'})`,
        )
      }
      await db.execute(
        sql`insert into discussions(record,body,assigned) values(${id},${input.body},${input.assigned})`,
      )
      break
    }
    case 'link': {
      if (Date.parse(input.expires) <= Date.now()) throw new Problem('Choose a future expiration')
      const token = secret()
      await db.execute(
        sql`insert into share_links(record,hash,expires) values(${id},${digest(token)},${input.expires})`,
      )
      url = origin + '/?shared=' + token
      break
    }
    case 'unlink':
      await db.execute(sql`delete from share_links where record=${id} and id=${input.id}`)
  }
  await changed(input.action, id)
  return { ok: true as const, ...(url ? { url } : {}) }
}

app.openapi(
  route('loginOptions', 'Accounts', 'List enabled login methods', 'public', {
    method: 'get',
    path: base + '/account/options',
    responses: ok(loginOptions),
  }),
  async (c) => {
    const { pwd, passkeys, magic, registration, active } = await authentication()
    return c.json(
      {
        legacy: !!password && (await legacyAvailable()),
        setup: !(await claimed()),
        registration,
        password: pwd,
        passkeys,
        magic,
        bootstrap: !!password,
        recovery: !!process.env['LIFEBASE_SMTP_URL'] && pwd,
        providers: active.map(({ id, name }) => ({ id, name })),
      },
      200,
    )
  },
)
app.openapi(
  route('claimOwner', 'Accounts', 'Upgrade the original workspace owner to an account', 'public', {
    method: 'post',
    path: base + '/account/setup',
    request: body(setup),
    responses: ok(success),
  }),
  async (c) => {
    const input = c.req.valid('json')
    if (!password && process.env['LIFEBASE_URL']) throw denied()
    if (!(await legacyAvailable())) throw denied()
    await checkBootstrap(input.bootstrap)
    const auth = await identity()
    await rootDB.transaction(async (tx) => {
      const [row] = await tx.execute(sql`select account_id from principals where id='local' for update`)
      if (row?.['account_id']) throw new Problem('Already configured', 409)
      const response = await registering(input.email, () =>
        auth.api.signUpEmail({
          body: { name: input.name, email: input.email, password: input.password },
        }),
      )
      const created = await tx.execute(
        sql`select 1 from "user" where id=${response.user.id} and email=${input.email.toLowerCase()}`,
      )
      if (!created.length) throw new Problem('Use an unregistered address to set up the owner.', 409)
      await tx.execute(
        sql`update principals set account_id=${response.user.id},email=${response.user.email},name=${input.name},active=lb_tenant() where id='local'`,
      )
      await tx.execute(sql`delete from sessions`)
    })
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('invitationInfo', 'Accounts', 'Preview my invitation', 'owner', {
    method: 'post',
    path: base + '/account/invitation',
    request: body(joinWorkspace),
    responses: ok(invitationInfo),
  }),
  async (c) => {
    if (!c.var.joining) throw denied()
    const [row] =
      await rootDB.execute(sql`select t.name workspace,i.role,p.name inviter,i.shared_only as "sharedOnly"
    from invitations i join tenants t on t.id=i.tenant join principals p on p.id=i.creator
    join principals u on u.email=i.email where u.id=${c.var.joining} and not u.disabled
    and exists(select from active_members m where m.principal=i.creator and m.tenant=i.tenant and m.role in ('owner','admin'))
    and i.hash=${digest(c.req.valid('json').token)} and i.expires>now()`)
    if (!row) throw new Problem('This invitation has expired, was used, or belongs to another account.')
    return c.json(invitationInfo.parse(row), 200)
  },
)
app.openapi(
  route('createShared', 'Sharing', 'Create a page and grant access together', 'owner', {
    method: 'post',
    path: base + '/account/shared-record',
    request: body(sharedCreation),
    responses: ok(record),
  }),
  async (c) => {
    const { input, targets, level } = c.req.valid('json')
    if (!writer() || input.parent || targets.some((t) => t !== 'everyone' && !t.startsWith('user:')))
      throw denied()
    const created = await save(input, c.var.actor)
    await share(created.id, { action: 'grant', targets, level, expires: null, children: false })
    return c.json(created, 200)
  },
)
app.openapi(
  route('joinWorkspace', 'Accounts', 'Accept an invitation using a signed-in account', 'owner', {
    method: 'post',
    path: base + '/account/join',
    request: body(joinWorkspace),
    responses: ok(success),
  }),
  async (c) => {
    if (!c.var.joining) throw denied()
    await acceptInvitation(c.var.joining, c.req.valid('json').token)
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('collaboration', 'Sharing', 'Read my workspaces, groups, spaces and notifications', 'owner', {
    method: 'get',
    path,
    responses: ok(directory),
  }),
  async (c) => c.json(await list(), 200),
)
app.openapi(
  route('collaborate', 'Sharing', 'Manage workspaces, membership and connections', 'owner', {
    method: 'post',
    path,
    request: body(directoryCommand),
    responses: ok(result),
  }),
  async (c) => c.json(await command(c.req.valid('json'), c.var.verifiedAt), 200),
)
app.openapi(
  route('accessInfo', 'Sharing', 'Inspect permissions, inheritance and discussion', 'owner', {
    method: 'get',
    path: path + '/{id}',
    request: { params },
    responses: ok(accessInfo),
  }),
  async (c) => c.json(await info(c.req.valid('param').id), 200),
)
app.openapi(
  route('share', 'Sharing', 'Grant, revoke, place or discuss a page or space', 'owner', {
    method: 'post',
    path: path + '/{id}',
    request: { params, ...body(shareCommand) },
    responses: ok(result),
  }),
  async (c) => c.json(await share(c.req.valid('param').id, c.req.valid('json')), 200),
)
app.openapi(
  route('consentRequest', 'Accounts', 'Verify an OAuth consent request', 'owner', {
    method: 'post',
    path: base + '/account/consent',
    request: body(z.object({ query: z.string() })),
    responses: ok(consentInfo),
  }),
  async (c) => {
    const request = await consentQuery(c.req.valid('json').query)
    const [client] = await rootDB.execute<{ name: string | null }>(
      sql`select name from "oauthClient" where "clientId"=${request.client}`,
    )
    const p = principal()
    const limits = roleLimits(p.role, !!p.policy, true)
    const app = await authorize({ ...p, client: request.client })
    const objects = (await metadata()).objects.filter((d) => d.enabled)
    const actions = scopeActions(request.scopes).filter(limits.action)
    const ceiling = policy.parse({
      records: app.policy?.records,
      spaces: app.policy?.spaces,
      objects: objects.map(({ slug }) => {
        const rule = app.policy?.objects.find((row) => row.kind === slug)
        return {
          kind: slug,
          allow: actions.filter((a) => permits(a, slug, app)),
          readFields: rule?.readFields,
          writeFields: rule?.writeFields,
        }
      }),
      global: scopeGlobals(request.scopes).filter(
        (a) =>
          limits.global(a) &&
          (!app.policy || app.policy.global.includes(a)) &&
          (a !== 'mcp.code' || !!process.env['LIFEBASE_SANDBOX']),
      ),
    })
    return c.json(
      consentInfo.parse({
        ...(await connectionSummary(request.client, ceiling.spaces)),
        ...request,
        name: client?.name ?? undefined,
        ceiling,
        objects,
      }),
      200,
    )
  },
)
app.openapi(
  route('readShared', 'Sharing', 'Read an expiring link without following related pages', 'public', {
    method: 'post',
    path: base + '/shared',
    request: body(z.object({ token: z.string().max(100) })),
    responses: ok(sharedPage),
  }),
  async (c) => {
    const [row] = await rootDB.execute(
      sql`select value from share_links s join records r on r.id=s.record and s.tenant=r.tenant join available_workspaces w on w.id=r.tenant where hash=${digest(c.req.valid('json').token)} and expires>now() and value->>'trashed'='false'`,
    )
    if (!row) throw new Problem('Link unavailable', 404)
    return c.json(sharedPage.parse(row['value']), 200)
  },
)
app.openapi(
  route('readExternal', 'Sharing', 'Read a canonical reference shared into my workspace', 'owner', {
    method: 'get',
    path: base + '/external/{id}',
    request: { params },
    responses: ok(externalPage),
  }),
  async (c) => {
    const [row] = await rootDB.execute(
      sql`select r.value,coalesce(g.level=3 and g.mapping->>'source'=r.kind and exists(select from object_types where tenant=${principal().tenant} and slug=g.mapping->>'destination'),false) editable from grants g join records r on g.resource=r.id and g.tenant=r.tenant join available_workspaces w on w.id=r.tenant where r.id=${c.req.valid('param').id} and g.target=${'workspace:' + principal().tenant} and (g.expires is null or g.expires>now()) and r.value->>'trashed'='false'`,
    )
    if (!row || principal().role === 'guest') throw new Problem('Page unavailable', 404)
    return c.json(
      externalPage.parse({
        ...z.record(z.string(), z.unknown()).parse(row['value']),
        editable: writer() && row['editable'],
      }),
      200,
    )
  },
)
app.openapi(
  route('editExternal', 'Sharing', 'Edit mapped page text in its source workspace', 'owner', {
    method: 'patch',
    path: base + '/external/{id}',
    request: { params, ...body(externalEdit) },
    responses: ok(success),
  }),
  async (c) => {
    const p = principal()
    const { id } = c.req.valid('param')
    const { title, body: text, version } = c.req.valid('json')
    if (!writer()) throw denied()
    await rootDB.transaction(async (tx) => {
      const [grant] = await tx.execute<{ tenant: string; version: number }>(sql`
      select r.tenant,(r.value->>'version')::int as version from grants g join records r on r.id=g.resource and r.tenant=g.tenant
       join available_workspaces w on w.id=r.tenant
      join object_types t on t.tenant=${p.tenant} and t.slug=g.mapping->>'destination'
      join active_members m on m.tenant=t.tenant and m.principal=${p.id} and m.role in ('owner','admin','editor')
      where g.target=${'workspace:' + p.tenant} and g.level=3 and (g.expires is null or g.expires>now()) and r.id=${id}
      and r.kind=g.mapping->>'source' and r.value->>'trashed'='false' for update of g,r`)
      if (!grant) throw denied()
      if (grant.version !== version)
        throw new Problem('Source page changed. Reload before editing.', 409)
      const change = JSON.stringify({
        title,
        body: text,
        updated: new Date().toISOString(),
        version: version + 1,
      })
      await tx.execute(sql`with saved as (update records set value=value||${change}::jsonb||case when value->>'body'=${text} then '{}'::jsonb else '{"doc":null}'::jsonb end,attempts=0,retry_at=null
      where id=${id} and tenant=${grant.tenant} returning tenant,id,value)
      insert into revisions(tenant,id,snapshot,actor,event) select tenant,id,value,${c.var.actor},'updated' from saved`)
      await tx.execute(
        sql`delete from file_refs f where record=${id} and tenant=${grant.tenant} and not exists(select from records r where r.id=${id} and position('/api/v1/files/'||f.file::text in r.value::text)>0)`,
      )
      await tx.execute(
        sql`update workspace set generation=gen_random_uuid() where tenant=${grant.tenant}`,
      )
      await tx.execute(
        sql`insert into access_log(tenant,actor,event,resource) values(${grant.tenant},${p.id},'external edit',${id})`,
      )
    })
    return c.json({ ok: true as const }, 200)
  },
)
