import { randomBytes, createHash } from 'node:crypto'
import { log } from '../../packages/observability'
import { AsyncLocalStorage } from 'node:async_hooks'
import { accountSecret } from '../../packages/db/secrets'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { genericOAuth, jwt, twoFactor } from 'better-auth/plugins'
import { passkey } from '@better-auth/passkey'
import {
  createAuthEndpoint,
  freshSessionMiddleware,
  sensitiveSessionMiddleware,
  getAuthoritativeSessionFromCtx,
} from 'better-auth/api'
import { setSessionCookie } from 'better-auth/cookies'
import { passwordlessRequest, enrollment } from '../../packages/contracts/passwordless'
import {
  oauthProvider,
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
  verifyOAuthQueryParams,
} from '@better-auth/oauth-provider'
import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { createLocalJWKSet, jwtVerify } from 'jose'
import { Pool } from 'pg'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { createTransport } from 'nodemailer'
import { connection, rootDB, primaryTenant, scoped, db } from '../../packages/db'
import { appLimits } from '../../packages/contracts/access'
import { member, provision, scopes } from '../../packages/permissions'
import { authorize, bind, freeze } from '../../packages/permissions/policy'
import { credentialOptions } from '../../packages/contracts/permissions'
import {
  hasConsent,
  narrowConsent,
  scopeActions,
  scopeGlobals,
  individualPolicy,
} from '../../packages/contracts/consent'
import { authentication, checkRevision } from './authentication-settings'
import { Problem } from '../../packages/core/service'
import { clientAddress, ipAddress } from './client'
import { app, fail } from './http'
import { runtime } from '../../packages/db/runtime'
import { trustedEmail } from '../../packages/cloudflare-access'

const env = process.env
export const origin = runtime.origin
export const resource = origin + '/api/v1/mcp'
const issuer = origin + '/api/auth'
const resourceMetadata = '/.well-known/oauth-protected-resource/api/v1/mcp'
export function mcpChallenge(
  error?: 'invalid_token' | 'insufficient_scope',
  requested: string[] = ['records:read'],
) {
  const scope = scopes.filter((s) => requested.includes(s)).join(' ')
  return `Bearer resource_metadata="${origin}${resourceMetadata}", scope="${scope}"${error ? `, error="${error}"` : ''}`
}
export const digest = (v: string) => createHash('sha256').update(v).digest('hex')
type Settings = Awaited<ReturnType<typeof authentication>>
const database = new Pool({
  connectionString: connection,
  max: runtime.auth,
  connectionTimeoutMillis: 5000,
  allowExitOnIdle: true,
})
database.on('error', () => log('error', 'auth.connection_error'))
export const closeIdentity = () => database.end()
const smtp = env['LIFEBASE_SMTP_URL']
const context = new AsyncLocalStorage<{
  claim?: { id: string; email: string; name: string }
  grant?: string
  email?: string
  federation?: { provider: string; email: string; role?: string; groups: string[] }
}>()
export const registering = <T>(email: string, work: () => Promise<T>) =>
  context.run({ email: email.toLowerCase() }, work)
const ticketData = enrollment
  .pick({ name: true, email: true })
  .extend({ inviteHash: z.string(), id: z.string() })
const linkData = z.object({
  email: z.email(),
  account: z.string(),
  inviteHash: z.string(),
  owner: z.string().optional(),
})
const opaque = () => randomBytes(32).toString('base64url')
async function invited(email: string, hash: string) {
  return (
    (await authentication()).registration !== 'disabled' &&
    !!hash &&
    !!(
      await rootDB.execute(
        sql`select 1 from invitations where email=${email} and hash=${hash} and expires>now()`,
      )
    ).length
  )
}
async function localLogin(id: string) {
  const [row] =
    await rootDB.execute(sql`select 1 from "user" u where u.id=${id} and not coalesce(u."twoFactorEnabled",false)
    and not exists(select 1 from principals p where p.account_id=u.id and p.disabled)
    and not exists(select 1 from oidc_members o join principals p on p.id=o.principal where p.account_id=u.id)
    and (exists(select from passkey where "userId"=u.id) or exists(select from account where "userId"=u.id and "providerId"='credential')
      or (u."emailVerified" and not exists(select from account where "userId"=u.id)))`)
  return !!row
}
function passwordless({ ssoOnly, passkeys, magic }: Settings) {
  return {
    id: 'lifebase-passwordless',
    rateLimit: [{ pathMatcher: (path: string) => path.startsWith('/lifebase/'), window: 60, max: 10 }],
    endpoints: {
      recoveryCodes: createAuthEndpoint(
        '/lifebase/recovery-codes',
        { method: 'POST', use: [sensitiveSessionMiddleware, freshSessionMiddleware] },
        async (ctx) => {
          const { user, session } = ctx.context.session
          if (
            ctx.headers?.get('origin') !== origin ||
            !passkeys ||
            Date.now() - session.createdAt.getTime() > 600000 ||
            !(await localLogin(user.id))
          )
            throw ctx.error('FORBIDDEN', {
              message: 'Sign in again with a local account to generate recovery codes.',
            })
          const codes = Array.from({ length: 8 }, () => randomBytes(16).toString('hex'))
          await rootDB.transaction(async (tx) => {
            await tx.execute(sql`select pg_advisory_xact_lock(27414836,hashtext(${user.id}))`)
            await tx.execute(sql`delete from account_recovery where account=${user.id}`)
            for (const code of codes)
              await tx.execute(
                sql`insert into account_recovery values(${digest(code)},${user.id},now()+interval '2 years')`,
              )
          })
          return ctx.json({ codes })
        },
      ),
      passwordless: createAuthEndpoint(
        '/lifebase/passwordless',
        { method: 'POST', body: passwordlessRequest },
        async (ctx) => {
          const input = ctx.body
          const adapter = ctx.context.internalAdapter
          const denied = () =>
            ctx.error('FORBIDDEN', { message: 'This sign-in request is unavailable or has expired.' })
          if (ssoOnly || ctx.headers?.get('origin') !== origin) throw denied()
          if (input.action === 'enroll') {
            if (!passkeys || (await getAuthoritativeSessionFromCtx(ctx))) throw denied()
            const inviteHash = input.invite ? digest(input.invite) : ''
            if (inviteHash) {
              if (!(await invited(input.email, inviteHash))) throw denied()
            } else {
              const { password, checkBootstrap } = await import('./auth')
              if ((await claimed()) || (!password && env['LIFEBASE_URL'])) throw denied()
              await checkBootstrap(input.bootstrap ?? '')
            }
            if (await adapter.findUserByEmail(input.email)) throw denied()
            const ticket = opaque()
            await adapter.createVerificationValue({
              identifier: 'enroll:' + digest(ticket),
              expiresAt: new Date(Date.now() + 300000),
              value: JSON.stringify({
                email: input.email,
                name: input.name,
                id: crypto.randomUUID(),
                inviteHash,
              }),
            })
            return ctx.json({ ok: true as const, ticket })
          }
          if (input.action === 'email') {
            if (!magic || !smtp) throw denied()
            const url = new URL('/sign-in', origin)
            if (input.oauth_query && !input.invite && !input.owner) {
              await consentQuery(input.oauth_query)
              url.search = input.oauth_query
            }
            const email = input.email
            const account = (await adapter.findUserByEmail(email))?.user.id ?? ''
            const inviteHash = input.invite ? digest(input.invite) : ''
            const token = opaque()
            if (input.owner) {
              const { password, checkBootstrap } = await import('./auth')
              if (inviteHash || (await claimed()) || (!password && env['LIFEBASE_URL'])) throw denied()
              await checkBootstrap(input.owner.bootstrap)
            }
            const eligible = input.owner
              ? !account
              : account
                ? await localLogin(account)
                : await invited(email, inviteHash)
            if (eligible) {
              await adapter.createVerificationValue({
                identifier: 'mail:' + digest(token),
                expiresAt: new Date(Date.now() + 600000),
                value: JSON.stringify({ email, account, inviteHash, owner: input.owner?.name }),
              })
              if (input.invite) url.searchParams.set('invite', input.invite)
              url.hash = 'confirm=' + token
              void createTransport(smtp)
                .sendMail({
                  from: env['LIFEBASE_MAIL_FROM'] || 'Lifebase <noreply@localhost>',
                  to: email,
                  subject: 'Sign in to Lifebase',
                  text: `Confirm your sign-in within ten minutes:\n${url.href}\n\nIf you did not request this link, ignore this email.`,
                })
                .catch(() => log('error', 'auth.delivery_error'))
            }
            return ctx.json({ ok: true as const })
          }
          let user
          if (input.action === 'recover') {
            if (!passkeys) throw denied()
            const [used] = await rootDB.execute<{ account: string }>(
              sql`delete from account_recovery where digest=${digest(input.code)} and expires>now() returning account`,
            )
            if (!used || !(await localLogin(used.account))) throw denied()
            user = await adapter.findUserById(used.account)
            if (user) {
              await rootDB.execute(
                sql`delete from push_targets where principal in (select id from principals where account_id=${user.id})`,
              )
              await rootDB.execute(sql`update sync_connections set suspended=true,pairing=null
                where principal in (select id from principals where account_id=${user.id})`)
              await adapter.deleteUserSessions(user.id)
            }
          } else {
            if (!magic) throw denied()
            const record = await adapter.consumeVerificationValue('mail:' + digest(input.token))
            if (!record || record.expiresAt <= new Date()) throw denied()
            const { account, email, inviteHash, owner } = linkData.parse(JSON.parse(record.value))
            if (account) {
              if (!(await localLogin(account))) throw denied()
              user = await adapter.findUserById(account)
              if (user?.email.toLowerCase() !== email) throw denied()
            } else {
              if (
                (owner ? await claimed() : !(await invited(email, inviteHash))) ||
                (await adapter.findUserByEmail(email))
              )
                throw denied()
              user = await registering(email, () =>
                adapter.createUser(
                  { name: owner || email, email, emailVerified: true },
                  { method: 'magic-link' },
                ),
              )
              if (owner) await claimLocal({ id: user.id, name: owner, email })
            }
          }
          if (!user) throw denied()
          const session = await adapter.createSession(user.id)
          if (!session) throw denied()
          await setSessionCookie(ctx, { session, user })
          return ctx.json({ ok: true as const })
        },
      ),
    },
  }
}
async function claimLocal({ id, email, name }: { id: string; email: string; name: string }) {
  await rootDB.transaction(async (tx) => {
    const updated =
      await tx.execute(sql`update principals set account_id=${id},email=${email},name=${name},active=${primaryTenant}
      where id='local' and account_id is null returning id`)
    if (!updated.length) throw new Problem('Owner already configured', 409)
    await tx.execute(sql`delete from sessions`)
  })
}
async function federate(user: { id: string; email: string; name: string }, settings: Settings) {
  const federation = context.getStore()?.federation
  if (!federation) return
  const { pwd, ownerEmail, ownerProvider, revision } = settings
  const provider = settings.active.find((p) => p.id === federation.provider)
  if (!provider) throw new Problem('Unavailable provider', 403)
  if (
    !pwd &&
    ownerEmail &&
    federation.provider === ownerProvider &&
    federation.email === ownerEmail &&
    user.email.toLowerCase() === ownerEmail
  ) {
    await rootDB.transaction(async (tx) => {
      await checkRevision(tx, revision)
      const claimed =
        await tx.execute(sql`update principals set account_id=${user.id},email=${ownerEmail},name=${user.name},active=${primaryTenant}
        where id='local' and account_id is null and not exists(select 1 from principals where account_id=${user.id}) returning id`)
      if (claimed.length) await tx.execute(sql`delete from sessions`)
    })
  }
  const id = await provision(user)
  if (id === 'local') return
  await rootDB.transaction(async (tx) => {
    await checkRevision(tx, revision)
    const [managed] = await tx.execute(
      sql`select 1 from oidc_members where principal=${id} and provider=${federation.provider} for update`,
    )
    if (federation.role) {
      if (managed) {
        await tx.execute(
          sql`update oidc_members set suspended=false where principal=${id} and provider=${provider.id}`,
        )
        await tx.execute(
          sql`update members set role=${federation.role} where principal=${id} and tenant=${primaryTenant} and role<>'owner'`,
        )
      } else {
        const created = await tx.execute(
          sql`insert into members values(${primaryTenant},${id},${federation.role}) on conflict do nothing returning tenant`,
        )
        if (created.length)
          await tx.execute(
            sql`insert into oidc_members(provider,principal) values(${federation.provider},${id})`,
          )
      }
    } else if (managed) {
      await tx.execute(
        sql`delete from members where tenant=${primaryTenant} and principal=${id} and role<>'owner'`,
      )
    }
    await tx.execute(
      sql`delete from group_users where tenant=${primaryTenant} and principal=${id} and provider=${federation.provider}`,
    )
    if (federation.role) {
      const teams = Object.entries(provider.groupMapping)
        .filter(([claim]) => federation.groups.includes(claim))
        .map(([, team]) => team)
      await tx.execute(sql`insert into group_users(tenant,team,principal,provider)
      select m.tenant,d.id,${id},m.provider from directory d join oidc_members m on m.tenant=d.tenant
      where m.principal=${id} and m.tenant=${primaryTenant} and m.provider=${federation.provider} and d.kind='group' and ${JSON.stringify(teams)}::jsonb ? d.id::text
      on conflict do nothing`)
    }
    if (federation.role || managed)
      await tx.execute(
        sql`update workspace set generation=gen_random_uuid() where tenant=${primaryTenant}`,
      )
  })
}
export { accountSecret }
async function selected(account: string) {
  const [row] = await rootDB.execute<{ active: string }>(
    sql`select coalesce(active,lb_tenant()) active from principals where account_id=${account} and not disabled`,
  )
  if (!row) throw new Problem('Open the workspace before connecting an application.', 403)
  return row.active
}
async function initialize(settings: Settings) {
  const { active: providers, pwd, passkeys, registration, ownerEmail, ownerProvider } = settings
  const secret = await accountSecret()
  const options = {
    appName: 'Lifebase',
    baseURL: origin,
    secret,
    database,
    trustedOrigins: [origin],
    databaseHooks: {
      user: {
        create: {
          before: async (user: { email: string }) => {
            if (registration !== 'open' && context.getStore()?.email !== user.email.toLowerCase())
              return false
            return
          },
        },
      },
      session: {
        create: {
          after: async (session: { userId: string }) => {
            if (!context.getStore()?.federation) return
            const [user] = await rootDB.execute<{ id: string; name: string; email: string }>(
              sql`select id,name,email from "user" where id=${session.userId}`,
            )
            if (user) await federate(user, settings)
          },
        },
      },
    },
    advanced: {
      useSecureCookies: origin.startsWith('https:'),
      ipAddress,
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 120,
      storage: 'database' as const,
    },
    emailAndPassword: {
      enabled: pwd,
      minPasswordLength: 12,
      maxPasswordLength: 256,
      revokeSessionsOnPasswordReset: true,
      ...(smtp
        ? {
            sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }) => {
              await createTransport(smtp).sendMail({
                from: env['LIFEBASE_MAIL_FROM'] || 'Lifebase <noreply@localhost>',
                to: user.email,
                subject: 'Reset your Lifebase password',
                text: `Choose a new password: ${url}`,
              })
            },
          }
        : {}),
    },
    account: {
      accountLinking: { enabled: true, disableImplicitLinking: true },
      encryptOAuthTokens: true,
    },
    session: { expiresIn: 1209600, updateAge: 86400 },
    plugins: [
      genericOAuth({
        config: providers.map((p) => ({
          providerId: p.id,
          clientId: p.clientId,
          clientSecret: p.secret,
          issuer: p.issuer,
          discoveryUrl: p.issuer.replace(/\/$/, '') + '/.well-known/openid-configuration',
          requireIdTokenVerification: true,
          pkce: true,
          scopes: [
            ...new Set([
              'openid',
              'profile',
              'email',
              ...p.scopes,
              ...(Object.keys(p.roleMapping).length && p.groupsClaim === 'groups' ? ['groups'] : []),
            ]),
          ],
          async mapProfileToUser(profile: Record<string, unknown>) {
            const email = z.email().parse(profile['email']).toLowerCase()
            if (
              !trustedEmail(p.issuer, profile) ||
              (p.domains.length && !p.domains.includes(email.split('@')[1] ?? ''))
            )
              throw new Problem('Verified email on an allowed domain required', 403)
            if (profile['iss'] && profile['iss'] !== p.issuer)
              throw new Problem('Unexpected issuer', 403)
            if ((await authentication()).revision !== settings.revision)
              throw new Problem('Sign in again', 403)
            const groups = z.array(z.string()).catch([]).parse(profile[p.groupsClaim])
            const role = ['admin', 'editor', 'viewer', 'guest'].find((r) =>
              groups.some((g) => p.roleMapping[g] === r),
            )
            const state = context.getStore()
            if (state) {
              state.federation = { provider: p.id, email, groups, ...(role ? { role } : {}) }
              if (!pwd && p.id === ownerProvider && email === ownerEmail && !(await claimed()))
                state.email = email
              else if (
                registration === 'invite' &&
                (role ||
                  (
                    await rootDB.execute(
                      sql`select 1 from invitations where email=${email} and expires>now()`,
                    )
                  ).length)
              )
                state.email = email
            }
            return {
              email,
              emailVerified: true,
              name: z.string().trim().min(1).catch(email).parse(profile['name']),
            }
          },
        })),
      }),
      twoFactor({ issuer: 'Lifebase' }),
      passwordless(settings),
      passkey({
        rpName: 'Lifebase',
        rpID: new URL(origin).hostname,
        origin,
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        registration: {
          requireSession: false,
          async resolveUser({ ctx, context: ticket }) {
            if (!ticket || !passkeys) throw ctx.error('FORBIDDEN')
            const pending = await ctx.context.internalAdapter.findVerificationValue(
              'enroll:' + digest(ticket),
            )
            if (!pending || pending.expiresAt < new Date()) throw ctx.error('FORBIDDEN')
            const user = ticketData.parse(JSON.parse(pending.value))
            return { id: user.id, name: user.email, displayName: user.name }
          },
          async afterVerification({ ctx, user, context: ticket }) {
            if (!passkeys) throw ctx.error('FORBIDDEN')
            const session = await getAuthoritativeSessionFromCtx(ctx)
            if (session) {
              if (
                ticket ||
                session.user.id !== user.id ||
                Date.now() - session.session.createdAt.getTime() > 86400000
              )
                throw ctx.error('FORBIDDEN')
              return
            }
            if (!ticket || !ctx.body?.createSession) throw ctx.error('FORBIDDEN')
            const verified = await ctx.context.internalAdapter.consumeVerificationValue(
              'enroll:' + digest(ticket),
            )
            if (!verified || verified.expiresAt <= new Date()) throw ctx.error('FORBIDDEN')
            const { id, email, name, inviteHash } = ticketData.parse(JSON.parse(verified.value))
            if (id !== user.id || (inviteHash ? !(await invited(email, inviteHash)) : await claimed()))
              throw ctx.error('FORBIDDEN')
            const created = await registering(email, () =>
              ctx.context.internalAdapter.createUser(
                { name, email, emailVerified: !!inviteHash },
                { method: 'passkey' },
              ),
            )
            const state = context.getStore()
            if (!created || !state) throw ctx.error('FORBIDDEN')
            if (!inviteHash) state.claim = { id: created.id, email, name }
            return { userId: created.id, name: 'Lifebase' }
          },
        },
        authentication: {
          afterVerification: async ({ ctx, clientData }) => {
            if (!passkeys) throw ctx.error('FORBIDDEN')
            const managed =
              await rootDB.execute(sql`select 1 from passkey k join principals p on p.account_id=k."userId"
            where k."credentialID"=${clientData.id} and (p.disabled or exists(select from oidc_members where principal=p.id))`)
            if (managed.length) throw ctx.error('FORBIDDEN')
          },
        },
      }),
      jwt({ jwt: { issuer } }),
      oauthProvider({
        loginPage: '/sign-in',
        consentPage: '/consent',
        scopes: [...scopes],
        requireOpenId: false,
        resources: [resource],
        clientRegistrationDefaultResources: [resource],
        clientRegistrationAllowedResources: [resource],
        clientRegistrationDefaultScopes: ['records:read', 'objects:read', 'search:read'],
        clientRegistrationAllowedScopes: [...scopes],
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: env['LIFEBASE_MCP_DCR'] !== 'false',
        clientRegistrationRequirePKCE: true,
        clientRegistrationDefaultApplicationType: 'infer',
        grantTypes: ['authorization_code', 'refresh_token'],
        accessTokenExpiresIn: 600,
        refreshTokenExpiresIn: 2592000,
        refreshTokenReuseInterval: 0,
        clientPrivileges: async ({ user, action }) =>
          !!user &&
          action !== 'configure-client-credentials-scopes' &&
          !!(
            await rootDB.execute(
              sql`select 1 from principals where id='local' and not disabled and account_id=${user.id}`,
            )
          ).length,
        resourcePrivileges: () => false,
        postLogin: {
          page: '/consent',
          shouldRedirect: () => false,
          consentReferenceId: async ({ user }) => context.getStore()?.grant ?? (await selected(user.id)),
        },
        customAccessTokenClaims: ({ referenceId }) => {
          const [workspace, binding] = referenceId?.split(':') ?? []
          return { workspace, ...(binding ? { binding } : {}) }
        },
      }),
      cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' }),
    ],
  }
  if (runtime.migrate)
    await rootDB.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(27414822)`)
      const migrations = await getMigrations(options)
      await migrations.runMigrations()
    })
  const auth = betterAuth(options)
  await auth.$context
  return auth
}
let instance: ReturnType<typeof initialize> | undefined
let providerVersion = ''
export async function identity(input?: Settings) {
  const settings = input ?? (await authentication())
  if (settings.revision !== providerVersion) {
    providerVersion = settings.revision
    instance = undefined
  }
  return (instance ??= initialize(settings).catch((err) => {
    instance = undefined
    throw err
  }))
}
export async function account(headers: Headers) {
  if (!headers.get('cookie')?.includes('better-auth.')) return null
  const session = await (await identity()).api.getSession({ headers })
  if (!session) return null
  return { ...session, principal: await provision(session.user) }
}
export async function claimed() {
  const [row] = await rootDB.execute(sql`select account_id from principals where id='local'`)
  return !!row?.['account_id']
}
export async function mcpAccess(token: string) {
  const auth = await identity()
  const jwks = await auth.api.getJwks()
  const { payload } = await jwtVerify(token, createLocalJWKSet(jwks), {
    audience: resource,
    issuer,
    requiredClaims: ['sub', 'exp', 'iat', 'client_id', 'scope', 'workspace'],
  })
  const client = z.string().parse(payload['client_id'])
  const tenant = z.uuid().parse(payload['workspace'])
  const [row] = await rootDB.execute<{
    id: string
    space: string | null
    kinds: string[]
    scopes: string[]
    restrictions: unknown
    binding: string
  }>(sql`
    update app_access a set used=now() from principals p where a.principal=p.id and p.account_id=${z.string().parse(payload.sub)}
    and a.client=${client} and a.tenant=${tenant} and a.created<to_timestamp(${z.number().parse(payload.iat)}+1)
    and not exists(select from revoked_tokens where digest=${digest(token)})
    and coalesce((a.restrictions#>>'{limits,until}')::timestamptz>now(),true)
    and (a.binding::text=${typeof payload['binding'] === 'string' ? payload['binding'] : null}
      or (a.legacy_binding and ${payload['binding'] === undefined}))
    and not a.suspended returning p.id,a.space,a.kinds,a.scopes,a.restrictions,a.binding`)
  if (!row) throw new Problem('Connection revoked', 401)
  const permitted = z
    .string()
    .parse(payload['scope'])
    .split(' ')
    .filter((v) => row.scopes.includes(v))
  return {
    ...(await member(row.id, tenant)),
    scopes: permitted,
    restrictions: row.restrictions,
    credential: row.binding,
    tokenDigest: digest(token),
    tokenExpiry: z.number().parse(payload.exp),
    kinds: row.kinds,
    ...(row.space ? { space: row.space } : {}),
    client,
  }
}
export async function consentQuery(query: string) {
  const auth = await identity()
  if (!(await verifyOAuthQueryParams(query, (await auth.$context).secret)))
    throw new Problem('This connection request has expired.', 400)
  const params = new URLSearchParams(query)
  if (params.get('resource') !== resource) throw new Problem('Unexpected application resource')
  return {
    client: z.string().min(1).parse(params.get('client_id')),
    scopes: (params.get('scope') ?? '').split(' ').filter(Boolean),
    redirect: z.url().parse(params.get('redirect_uri')),
  }
}
const consent = z.object({
  limits: appLimits.optional(),
  oauth_query: z.string(),
  accept: z.boolean(),
  scope: z.string().optional(),
  space: z.uuid().optional(),
  kinds: z.array(z.string().regex(/^[a-z][a-z0-9_]*$/)).optional(),
  permissions: credentialOptions.optional(),
})
export function identityEndpoints() {
  app.all(resourceMetadata, (c) =>
    c.json({
      resource,
      authorization_servers: [issuer],
      scopes_supported: scopes,
      bearer_methods_supported: ['header'],
    }),
  )
  for (const path of [
    '/.well-known/oauth-authorization-server/api/auth',
    '/.well-known/oauth-authorization-server',
  ])
    app.all(path, async (c) => oauthProviderAuthServerMetadata(await identity())(c.req.raw))
  app.all('/.well-known/openid-configuration/api/auth', async (c) =>
    oauthProviderOpenIdConfigMetadata(await identity())(c.req.raw),
  )
  app.all('/api/auth/*', async (c) => {
    clientAddress(c)
    c.header('Cache-Control', 'no-store')
    const path = c.req.path.slice('/api/auth'.length).replace(/\/+$/, '')
    const settings = await authentication()
    const { passkeys, pwd, magic, registration } = settings
    const auth = await identity(settings)
    if (path === '/unlink-account') return fail(c, 403, 'Manage provider access in Security.')
    if (settings.ssoOnly && path.startsWith('/two-factor/')) return fail(c, 403, 'Use single sign-on.')
    if (!passkeys && path.startsWith('/passkey/')) return fail(c, 403, 'Passkeys are disabled.')
    if (
      !pwd &&
      [
        '/sign-up/email',
        '/sign-in/email',
        '/request-password-reset',
        '/reset-password',
        '/set-password',
        '/change-password',
      ].includes(path)
    )
      return fail(c, 403, 'Password sign-in is disabled.')
    if (path === '/passkey/delete-passkey') {
      const session = await auth.api.getSession({ headers: c.req.raw.headers })
      if (!session) return fail(c, 401, 'Sign in first')
      return rootDB.transaction(async (tx) => {
        const id = session.user.id
        await checkRevision(tx, settings.revision)
        await tx.execute(sql`select pg_advisory_xact_lock(27414836,hashtext(${id}))`)
        const [fallback] =
          await tx.execute(sql`select 1 where (select count(*) from passkey where "userId"=${id})>1
          or (${pwd} and exists(select from account where "userId"=${id} and "providerId"='credential' and password is not null))
          or (${magic} and exists(select from "user" where id=${id} and "emailVerified" and not coalesce("twoFactorEnabled",false))
            and not exists(select from account where "userId"=${id} and "providerId"<>'credential'))`)
        if (!fallback) return fail(c, 409, 'Add another passkey before removing this one.')
        return auth.handler(c.req.raw)
      })
    }
    if (
      path === '/oauth2/revoke' &&
      c.req.method === 'POST' &&
      c.req.header('content-type')?.includes('application/x-www-form-urlencoded')
    ) {
      const data = new URLSearchParams(await c.req.raw.clone().text())
      const token = data.get('token') ?? ''
      if (token.split('.').length === 3) {
        const verified = await jwtVerify(token, createLocalJWKSet(await auth.api.getJwks()), {
          audience: resource,
          issuer,
        }).catch(() => null)
        if (verified && verified.payload['client_id'] === data.get('client_id')) {
          await rootDB.execute(
            sql`insert into revoked_tokens values(${digest(token)},to_timestamp(${verified.payload.exp ?? 0})) on conflict do nothing`,
          )
          await rootDB.execute(sql`delete from revoked_tokens where expires<now()`)
          return c.body(null, 200)
        }
      }
    }
    if (path === '/sign-up/email') {
      const { email } = z.object({ email: z.email() }).parse(await c.req.raw.clone().json())
      const invite = c.req.header('x-invitation') || ''
      const invited = await rootDB.execute(
        sql`select 1 from invitations where email=${email.toLowerCase()} and hash=${digest(invite)} and expires>now()`,
      )
      if (registration === 'disabled' || (registration === 'invite' && !invited.length))
        return fail(c, 403, 'A valid invitation is required.')
      return registering(email, () => auth.handler(c.req.raw))
    }
    if (path === '/oauth2/consent') {
      if (c.req.method !== 'POST' || c.req.header('origin') !== origin)
        return fail(c, 403, 'Invalid consent origin')
      const who = await account(c.req.raw.headers)
      if (!who) return fail(c, 401, 'Sign in first')
      const {
        space,
        kinds,
        permissions,
        limits: bounds,
        ...body
      } = consent.parse(await c.req.raw.json())
      const request = await consentQuery(body.oauth_query)
      const p = await authorize(await member(who.principal))
      const [clientPolicy] = await rootDB.execute(
        sql`select blocked,policy from oauth_client_policies where tenant=${p.tenant} and client=${request.client}`,
      )
      if (body.accept && clientPolicy?.['blocked']) return fail(c, 403, 'Application is blocked')
      const limits = permissions ? { ...(await freeze(permissions, p)), limits: bounds } : null
      if (limits && clientPolicy?.['policy'])
        limits.ceilings.push(clientPolicy['policy'] as (typeof limits.ceilings)[number])
      const expected = c.req.header('x-lifebase-workspace')
      const expectedUser = c.req.header('x-lifebase-principal')
      if ((expected && expected !== p.tenant) || (expectedUser && expectedUser !== p.id))
        return fail(c, 409, 'Account or workspace changed. Restart authorization.')
      if (body.accept && !permissions) return fail(c, 403, 'Choose explicit permissions')
      if (body.accept && body.scope !== undefined && !body.scope.trim())
        return fail(c, 400, 'Select at least one permission.')
      const accepted = request.scopes.filter((s) => !body.scope || body.scope.split(' ').includes(s))
      if (body.accept && limits) {
        const effective = await authorize(
          { ...p, restrictions: limits, ...(kinds ? { kinds } : {}), ...(space ? { space } : {}) },
          'mcp',
        )
        const globals = scopeGlobals(accepted).filter(
          (a) =>
            a !== 'mcp.code' ||
            (!!process.env['LIFEBASE_SANDBOX'] && permissions?.interfaces.includes('code')),
        )
        const allowed =
          effective.policy && narrowConsent(effective.policy, scopeActions(accepted), globals, [])
        if (!allowed || !hasConsent(allowed))
          return fail(c, 400, 'Choose at least one permitted action.')
        const permitted = bounds?.recordIds ? individualPolicy(allowed) : allowed
        if (!permissions?.interfaces.includes('mcp') && !permitted.global.includes('mcp.code'))
          return fail(c, 400, 'Choose an available app interface.')
        // Keep policy and OAuth scope checks separate for the legacy update
        // tool. It challenges for a missing deletion scope only when the
        // workspace policy already permits archiving.
        const ceiling =
          effective.policy && !bounds?.recordIds
            ? narrowConsent(effective.policy, scopeActions([...accepted, 'records:delete']), globals, [])
            : permitted
        if (bounds?.recordIds) {
          if (!hasConsent(permitted)) return fail(c, 400, 'Choose readable records.')
          const selected = await scoped({ ...effective, policy: permitted }, () =>
            db.execute<{ kind: string }>(sql`select kind from records where value->>'trashed'='false'`),
          )
          if (selected.length !== bounds.recordIds.length)
            return fail(c, 400, 'Review the selected records. Some are no longer available.')
          const kinds = new Set(selected.map((r) => r.kind))
          ceiling.objects = ceiling.objects.filter((row) => kinds.has(row.kind))
        }
        limits.ceilings.push(await bind(ceiling, p.tenant))
      }
      if (
        space &&
        !(
          await rootDB.execute(
            sql`select 1 from directory where id=${space} and tenant=${p.tenant} and kind='space'`,
          )
        ).length
      )
        throw new Problem('Unknown space')
      const binding = crypto.randomUUID()
      const response = await context.run({ grant: p.tenant + ':' + binding }, () =>
        auth.handler(
          new Request(c.req.url, {
            method: 'POST',
            headers: c.req.raw.headers,
            body: JSON.stringify(body),
          }),
        ),
      )
      if (response.ok && body.accept) {
        await rootDB.execute(sql`insert into app_access(principal,client,tenant,space,kinds,scopes,restrictions,binding) values(${p.id},${request.client},${p.tenant},${space ?? null},${'{' + (kinds ?? []).join(',') + '}'}::text[],${'{' + accepted.join(',') + '}'}::text[],${limits ? JSON.stringify(limits) : null}::jsonb,${binding})
          on conflict(principal,client) do update set tenant=excluded.tenant,space=excluded.space,kinds=excluded.kinds,scopes=excluded.scopes,restrictions=excluded.restrictions,binding=excluded.binding,suspended=false,legacy_binding=false,created=now(),used=null`)
      }
      return response
    }
    const state: { claim?: { id: string; email: string; name: string } } = {}
    const response = await context.run(state, () => auth.handler(c.req.raw))
    if (response.ok && state.claim) await claimLocal(state.claim)
    if (
      path === '/oauth2/authorize' &&
      response.ok &&
      c.req.header('accept')?.includes('text/html') &&
      response.headers.get('content-type')?.includes('json')
    ) {
      const redirect = z
        .object({ redirect: z.literal(true), url: z.string() })
        .safeParse(await response.clone().json())
      if (redirect.success) {
        const headers = new Headers(response.headers)
        headers.set('location', redirect.data.url)
        return new Response(null, { status: 302, headers })
      }
    }
    return response
  })
}
