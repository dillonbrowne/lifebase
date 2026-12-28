import { createHash, createHmac } from 'node:crypto'
import { isIP } from 'node:net'
import { isDeepStrictEqual } from 'node:util'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { seal, unseal } from '../../packages/ai/credentials'
import {
  loadAuthentication,
  resolveAuthentication,
  type Authentication,
  type Studio,
} from '../../packages/configuration/authentication'
import {
  authChange,
  authPolicy,
  authSettings,
  providerPatch,
  type AuthChange,
  type ProviderPatch,
} from '../../packages/contracts/authentication'
import { Problem } from '../../packages/core/service'
import { primaryTenant, principal, rootDB, type Tx } from '../../packages/db'
import { accountSecret } from '../../packages/db/secrets'
import { runtime } from '../../packages/db/runtime'
import { app, base, body, ok, route } from './http'

type Snapshot = Authentication & { revision: string }
type State = {
  revision: string
  legacy: boolean
  policy: unknown
  deployment: string | null
  authorization: Record<string, string>
}
let cached: Snapshot | undefined
let external: ReturnType<typeof loadAuthentication> | undefined
let deployment: string | undefined
const invalid = () =>
  Object.assign(new Problem('Check authentication settings, issuer bindings and secret mounts.', 400), {
    code: 'INVALID_AUTH_SETTINGS',
  })
const conflict = () => new Problem('Authentication settings changed. Refresh and retry.', 409)
const mismatch = () =>
  Object.assign(new Problem('Authentication configuration differs from the migration job.', 503), {
    code: 'AUTH_DEPLOYMENT_CHANGED',
  })
const locked = () => new Problem('This setting is managed by the deployment.', 403)
function inputs() {
  try {
    return (external ??= loadAuthentication(process.env))
  } catch {
    throw invalid()
  }
}
// PostgreSQL jsonb, Helm and YAML need not preserve object key order.
function canonical(value: unknown) {
  return JSON.stringify(value, (_key, entry: unknown) =>
    entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : entry,
  )
}
async function signature() {
  return (deployment ??= createHmac('sha256', await accountSecret())
    .update('lifebase:auth:v1:')
    .update(canonical(inputs()))
    .digest('hex'))
}
async function readStudio(tx: Tx, state: State) {
  const result: Studio = { policy: authPolicy.partial().parse(state.policy), providers: {} }
  const rows = await tx.execute<{
    id: string
    name: string | null
    issuer: string | null
    client: string | null
    secret: string | null
    domains: string[] | null
    mapping: unknown
    options: unknown
  }>(sql`select * from identity_sources`)
  for (const r of rows) {
    const options = providerPatch.parse(r.options)
    result.providers[r.id] = providerPatch.parse({
      ...options,
      ...(r.name && { name: r.name }),
      ...(r.issuer && { issuer: r.issuer }),
      ...(r.client && { clientId: r.client }),
      ...(r.secret && {
        clientSecret: await unseal(r.secret, 'oidc:' + r.id).catch(() => {
          throw new Problem(
            'Restore the original credential wrapping key for saved sign-in providers.',
            503,
          )
        }),
      }),
      ...(r.domains && { domains: r.domains }),
      ...(r.mapping ? { roleMapping: r.mapping } : {}),
    })
  }
  for (const row of await tx.execute<{ provider: string; claim: string; team: string }>(
    sql`select provider,claim,team from oidc_teams where tenant=${primaryTenant} order by claim`,
  )) {
    const p = (result.providers[row.provider] ??= {})
    ;(p.groupMapping ??= {})[row.claim] = row.team
  }
  return result
}
function resolve(state: State, studio: Studio): Snapshot {
  try {
    return { ...resolveAuthentication(inputs(), studio, state.legacy), revision: state.revision }
  } catch {
    throw invalid()
  }
}
function domainAllowed(domains: string[], email: string) {
  return !domains.length || domains.includes(email.toLowerCase().split('@')[1] ?? '')
}
async function discover(issuer: string) {
  try {
    const res = await fetch(issuer.replace(/\/$/, '') + '/.well-known/openid-configuration', {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    const endpoint = z.url().refine((value) => {
      const u = URL.parse(value)
      return (
        !!u &&
        !u.username &&
        !u.password &&
        (u.protocol === 'https:' ||
          (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)))
      )
    })
    const metadata = z.object({
      issuer: z.literal(issuer),
      jwks_uri: endpoint,
      authorization_endpoint: endpoint,
      token_endpoint: endpoint,
    })
    if (!res.ok || !metadata.safeParse(await res.json()).success) throw Error()
  } catch {
    throw new Problem('Could not verify issuer discovery.', 503)
  }
}
async function validate(tx: Tx, c: Snapshot, changing = false) {
  const [owner] = await tx.execute<{ account_id: string | null; email: string }>(
    sql`select account_id,email from principals where id='local'`,
  )
  const { hostname, protocol } = new URL(runtime.origin)
  const secure =
    hostname === 'localhost' || (protocol === 'https:' && !isIP(hostname) && !hostname.startsWith('['))
  let local = c.pwd || c.magic || (secure && c.passkeys)
  let routes: Snapshot['active'] = []
  if (!owner?.account_id) {
    if (!c.pwd && c.ownerEmail) {
      const bootstrap = c.active.find((p) => p.id === c.ownerProvider)
      if (!bootstrap || !domainAllowed(bootstrap.domains, c.ownerEmail)) throw invalid()
      routes = [bootstrap]
    }
  } else {
    const id = owner.account_id
    local = !!(
      await tx.execute(sql`select from "user" u where u.id=${id} and (
      (${c.pwd} and exists(select from account where "userId"=u.id and "providerId"='credential' and password is not null))
      or (${secure && c.passkeys} and exists(select from passkey where "userId"=u.id))
      or (${c.magic} and u."emailVerified" and not coalesce(u."twoFactorEnabled",false)
        and (not exists(select from account where "userId"=u.id) or exists(select from account where "userId"=u.id and "providerId"='credential') or exists(select from passkey where "userId"=u.id)))
    )`)
    ).length
    if (!local) {
      const linked = await tx.execute<{ providerId: string }>(
        sql`select "providerId" from account where "userId"=${id}`,
      )
      routes = c.active.filter(
        (p) => domainAllowed(p.domains, owner.email) && linked.some((a) => a.providerId === p.id),
      )
    }
  }
  if (!local && !routes.length)
    throw Object.assign(
      new Problem(
        'Keep a working sign-in method for the owner. Link the owner before requiring SSO.',
        409,
      ),
      { code: 'OWNER_LOGIN_REQUIRED' },
    )
  // Verify a transition away from the last local method. An ordinary restart
  // with unchanged settings must still work during an identity provider outage.
  if (changing && !local) {
    try {
      await Promise.any(routes.map((p) => discover(p.issuer)))
    } catch {
      throw new Problem('No owner sign-in provider passed discovery. Check the issuer and retry.', 409)
    }
  }
  for (const p of c.entries) {
    if (p.issuer) {
      await tx.execute(
        sql`insert into identity_issuers values(${p.id},${p.issuer}) on conflict do nothing`,
      )
      if (
        !(await tx.execute(sql`select from identity_issuers where id=${p.id} and issuer=${p.issuer}`))
          .length
      )
        throw new Problem('This provider ID belongs to a different issuer. Choose another ID.', 409)
    }
    for (const team of new Set(Object.values(p.groupMapping))) {
      if (
        !(
          await tx.execute(
            sql`select from directory where tenant=${primaryTenant} and kind='group' and id=${team} for share`,
          )
        ).length
      )
        throw new Problem('Unknown workspace group.', 400)
    }
  }
}
// Suspend, rather than deleting a membership: deletion also destroys its keys and grants.
async function activate(tx: Tx, state: State, c: Snapshot) {
  await validate(tx, c, true)
  const authorization = Object.fromEntries(
    c.active.map((p) => [
      p.id,
      createHash('sha256')
        .update(
          canonical([
            p.domains.toSorted(),
            p.roleMapping,
            p.groupMapping,
            p.groupsClaim,
            p.scopes.toSorted(),
          ]),
        )
        .digest('hex'),
    ]),
  )
  const changed = Object.keys(state.authorization).filter(
    (id) => authorization[id] !== state.authorization[id],
  )
  if (!state.deployment) {
    // The first upgrade has no previous fingerprint. Compare against RC5's UI grants.
    const prior = await readStudio(tx, state)
    for (const [id, p] of Object.entries(prior.providers)) {
      const next = c.active.find((v) => v.id === id)
      if (
        !next ||
        !isDeepStrictEqual(
          [next.domains, next.roleMapping, next.groupMapping, next.groupsClaim],
          [p.domains ?? [], p.roleMapping ?? {}, p.groupMapping ?? {}, 'groups'],
        )
      )
        changed.push(id)
    }
  }
  if (changed.length) {
    await tx.execute(
      sql`update oidc_members set suspended=true where ${JSON.stringify(changed)}::jsonb ? provider`,
    )
    await tx.execute(sql`update principals p set active=(select tenant from active_members where principal=p.id and role='owner' order by tenant limit 1)
      from oidc_members o where o.suspended and o.principal=p.id and o.tenant=p.active`)
    await tx.execute(
      sql`delete from group_users where tenant=${primaryTenant} and ${JSON.stringify(changed)}::jsonb ? provider`,
    )
  }
  const [row] = await tx.execute<{ revision: string }>(
    sql`update authentication_settings set revision=gen_random_uuid(),deployment=${await signature()},"authorization"=${JSON.stringify(authorization)}::jsonb returning revision`,
  )
  await tx.execute(sql`update workspace set generation=gen_random_uuid() where tenant=${primaryTenant}`)
  if (!row) throw conflict()
  return { ...c, revision: row.revision }
}
async function load(install: boolean) {
  const fingerprint = await signature()
  return rootDB.transaction(async (tx) => {
    const [state] = await tx.execute<State>(sql`select * from authentication_settings for update`)
    if (!state) throw mismatch()
    const c = resolve(state, await readStudio(tx, state))
    if (state.deployment !== fingerprint) {
      if (!install) throw mismatch()
      return activate(tx, state, c)
    }
    if (install) await validate(tx, c)
    return c
  })
}
export async function initializeAuthentication() {
  cached = await load(runtime.migrate)
}
export async function authentication() {
  const [row] = await rootDB.$client<
    { revision: string; deployment: string | null }[]
  >`select revision,deployment from authentication_settings`
  if (!row) throw mismatch()
  if (row.deployment !== null && row.deployment !== (await signature())) throw mismatch()
  if (!cached || cached.revision !== row.revision)
    cached = await load(!row.deployment && runtime.migrate)
  return cached
}
export async function checkRevision(tx: Tx, revision: string) {
  if (
    !(await tx.execute(sql`select from authentication_settings where revision=${revision} for share`))
      .length
  )
    throw conflict()
}
function view(c: Snapshot) {
  const { policy, sources, revision, smtp, allowedProviders } = c
  return authSettings.parse({
    policy,
    sources,
    revision,
    smtp,
    allowedProviders,
    providers: c.entries.map(({ secret, ...p }) => ({ ...p, configured: !!secret })),
  })
}
export function checkOwner(at?: number) {
  const p = principal()
  if (p.id !== 'local' || p.tenant !== primaryTenant || p.role !== 'owner' || p.credential || p.policy)
    throw new Problem('Instance owner required', 403)
  if (!at || Date.now() - at > 600000) throw new Problem('Sign in again to manage authentication.', 403)
}
function writable(sources: Record<string, string>, values: object) {
  if (Object.keys(values).some((k) => ['file', 'environment'].includes(sources[k] ?? ''))) throw locked()
}
async function persist(tx: Tx, id: string, p: ProviderPatch, changes: ProviderPatch) {
  const { issuer, name, clientId, clientSecret, domains, roleMapping, groupMapping, ...options } = p
  const secret = clientSecret ? await seal(clientSecret, 'oidc:' + id) : null
  await tx.execute(sql`insert into identity_sources(id,name,issuer,client,secret,domains,mapping,options)
    values(${id},${name ?? null},${issuer ?? null},${clientId ?? null},${secret},
    ${domains ? sql`array(select jsonb_array_elements_text(${JSON.stringify(domains)}::jsonb))` : sql`null`},
    ${roleMapping ? JSON.stringify(roleMapping) : null}::jsonb,${JSON.stringify(options)}::jsonb)
    on conflict(id) do update set name=excluded.name,issuer=excluded.issuer,client=excluded.client,
    secret=excluded.secret,domains=excluded.domains,mapping=excluded.mapping,options=excluded.options`)
  if (changes.groupMapping) {
    await tx.execute(sql`delete from oidc_teams where provider=${id} and tenant=${primaryTenant}`)
    for (const [claim, team] of Object.entries(groupMapping ?? {}))
      await tx.execute(
        sql`insert into oidc_teams(tenant,provider,claim,team) values(${primaryTenant},${id},${claim},${team})`,
      )
  }
}
export async function changeAuthentication(change: AuthChange, at?: number) {
  checkOwner(at)
  const input = authChange.parse(change)
  if (input.action === 'test') {
    const c = await authentication()
    if (input.revision !== c.revision) throw conflict()
    const p = c.entries.find((x) => x.id === input.id)
    if (!p?.issuer || !p.allowed) throw new Problem('Unknown provider', 404)
    await discover(p.issuer)
    return view(c)
  }
  const next = await rootDB.transaction(async (tx) => {
    const [state] = await tx.execute<State>(sql`select * from authentication_settings for update`)
    if (!state || state.revision !== input.revision || state.deployment !== (await signature()))
      throw conflict()
    if (
      !(await tx.execute(sql`select from principals where id='local' and account_id is not null`)).length
    )
      throw new Problem('Owner account required', 403)
    const studio = await readStudio(tx, state)
    const before = resolve(state, studio)
    if (input.action === 'policy') {
      writable(before.sources, input.values)
      studio.policy = { ...studio.policy, ...input.values }
      await tx.execute(
        sql`update authentication_settings set policy=${JSON.stringify(studio.policy)}::jsonb`,
      )
    } else {
      const id = input.id
      const current = before.entries.find((p) => p.id === id)
      if (before.allowedProviders && !before.allowedProviders.includes(id)) throw locked()
      if (input.action === 'remove') {
        if (!current) throw new Problem('Unknown provider', 404)
        if (current.managed) throw locked()
        delete studio.providers[id]
        await tx.execute(sql`delete from oidc_teams where provider=${id} and tenant=${primaryTenant}`)
        await tx.execute(sql`delete from identity_sources where id=${id}`)
        await tx.execute(
          sql`delete from members m using oidc_members o where o.provider=${id} and o.tenant=m.tenant and m.tenant=${primaryTenant} and o.principal=m.principal and m.role<>'owner'`,
        )
      } else {
        const v = input.values
        if (current) writable(current.sources, v)
        if (!current && (id === 'oidc' || !v.issuer || !v.clientId || !v.clientSecret))
          throw new Problem('Provide a unique ID, issuer and credentials.')
        if (current?.issuer && v.issuer && current.issuer !== v.issuer)
          throw new Problem('Provider issuer is permanent.', 409)
        if (current && v.clientId && v.clientId !== current.clientId && !v.clientSecret)
          throw new Problem('Replace the client secret when changing client ID.')
        if (
          v.clientSecret &&
          current?.managed &&
          current.clientId !== studio.providers[id]?.clientId &&
          !v.clientId
        )
          throw new Problem('Manage credentials with the configured client ID.')
        studio.providers[id] = { ...studio.providers[id], ...v }
      }
    }
    const updated = await activate(tx, state, resolve(state, studio))
    if (input.action === 'save')
      await persist(tx, input.id, studio.providers[input.id] ?? {}, input.values)
    await tx.execute(
      sql`insert into access_log(tenant,actor,event) values(${primaryTenant},'local',${'Authentication ' + input.action})`,
    )
    return updated
  })
  cached = next
  return view(next)
}
export function authenticationEndpoints() {
  const path = base + '/account/auth-settings'
  app.openapi(
    route('authSettings', 'Accounts', 'Read sign-in configuration without secrets', 'owner', {
      method: 'get',
      path,
      responses: ok(authSettings),
    }),
    async (c) => {
      const p = principal()
      if (
        p.id !== 'local' ||
        p.tenant !== primaryTenant ||
        p.credential ||
        p.policy ||
        !(await rootDB.execute(sql`select from principals where id='local' and account_id is not null`))
          .length
      )
        throw new Problem('Owner account required', 403)
      return c.json(view(await authentication()), 200)
    },
  )
  app.openapi(
    route('manageAuthentication', 'Accounts', 'Manage sign-in configuration', 'owner', {
      method: 'post',
      path,
      request: body(authChange),
      responses: ok(authSettings),
    }),
    async (c) => c.json(await changeAuthentication(c.req.valid('json'), c.var.verifiedAt), 200),
  )
}
