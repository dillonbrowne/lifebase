import { createHash, randomBytes } from 'node:crypto'
import { bootstrapBindings } from '../../packages/db/bindings'
import { observe } from '../../packages/observability'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { and, eq, gt, lt, sql } from 'drizzle-orm'
import { z } from '@hono/zod-openapi'
import {
  db,
  rootDB,
  keys,
  sessions,
  scoped,
  principal,
  primaryTenant,
  type Principal,
} from '../../packages/db'
import {
  account,
  accountSecret,
  claimed,
  identity,
  identityEndpoints,
  mcpAccess,
  mcpChallenge,
  origin,
} from './identity'
import { signedOut } from './access'
import { authentication, authenticationEndpoints } from './authentication-settings'
import { member } from '../../packages/permissions'
import { authorize, freeze, restrictions } from '../../packages/permissions/policy'
import { keyInfo, keyInput, editCredential } from '../../packages/contracts/permissions'
import { Problem } from '@lifebase/core/service'
import { app, fail, base, body, ok, params, route, success } from './http'

export const password = process.env['LIFEBASE_PASSWORD']
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const bootstrap = bootstrapBindings(password ?? '', accountSecret)
const token = () => randomBytes(32).toString('hex')
identityEndpoints()
export async function legacyAvailable() {
  return (await authentication()).pwd && !(await claimed())
}
export async function checkBootstrap(input: string) {
  if (!password) return
  const bucket = Math.floor(Date.now() / 60000)
  await rootDB.execute(sql`delete from login_attempts where bucket<${bucket}`)
  const [row] = await rootDB.execute<{
    attempts: number
  }>(sql`insert into login_attempts values(${bucket},1)
    on conflict(bucket) do update set attempts=login_attempts.attempts+1 returning attempts`)
  if (row && row.attempts > 10) throw new Problem('Too many attempts. Try again in a minute.', 429)
  if (!(await bootstrap.matches(input))) throw new Problem('Incorrect password', 401)
  await rootDB.execute(sql`delete from login_attempts where bucket=${bucket}`)
}
app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  const source = c.req.header('origin')
  const host = c.req.header('host')
  const mcp = c.req.path === '/api/v1/mcp'
  const authorization = c.req.header('Authorization')
  const challenge = () => {
    if (mcp) c.header('WWW-Authenticate', mcpChallenge(authorization ? 'invalid_token' : undefined))
  }
  if (
    (source &&
      (!URL.canParse(source) ||
        !/^https?:/.test(source) ||
        (new URL(source).host !== host && source !== origin))) ||
    c.req.header('sec-fetch-site') === 'cross-site'
  )
    return fail(c, 403, 'Invalid origin')
  if (!password && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host ?? '') && !process.env['LIFEBASE_URL'])
    return fail(c, 403, 'Configure LIFEBASE_PASSWORD')
  if (signedOut.includes(c.req.path)) return next()
  let user: Principal
  let authenticated = false
  if (authorization !== undefined) {
    const bearer = /^Bearer (.+)$/i.exec(authorization)?.[1]
    if (!bearer) {
      challenge()
      return fail(c, 401, 'Expected a bearer token')
    }
    if (mcp && !bearer.startsWith('lb_')) {
      try {
        const access = await mcpAccess(bearer)
        user = access
        c.set('actor', `${access.id} via ${access.client}`)
        c.set('scope', 'read')
      } catch {
        challenge()
        return fail(c, 401, 'Invalid or expired access token')
      }
    } else {
      const [key] = await db
        .select()
        .from(keys)
        .where(eq(keys.hash, digest(bearer)))
      if (
        !key ||
        key.suspended ||
        (key.scope === 'custom' && !key.restrictions) ||
        (key.expires && Date.parse(key.expires) <= Date.now())
      ) {
        challenge()
        return fail(c, 401, 'Invalid or expired API key')
      }
      user = await member(key.owner, key.tenant)
      user.credential = key.id
      user.tokenDigest = key.hash
      user.restrictions = key.restrictions
      await rootDB.update(keys).set({ used: new Date().toISOString() }).where(eq(keys.hash, key.hash))
      c.set('actor', key.label)
      c.set('scope', key.scope === 'custom' ? 'schema' : key.scope)
    }
  } else {
    const session = await observe('auth.session', () => account(c.req.raw.headers))
    if (session) {
      authenticated = true
      c.set('verifiedAt', session.session.createdAt.getTime())
      c.set('actor', session.user.name + ' · ' + session.principal)
      c.set('scope', 'owner')
      // A shared-only account can accept its first invitation before it has
      // any workspace. Preview and acceptance are bound to the session.
      if (
        c.req.method === 'POST' &&
        [`${base}/account/join`, `${base}/account/invitation`].includes(c.req.path)
      ) {
        c.set('joining', session.principal)
        return next()
      }
      user = await member(session.principal)
    } else {
      if (!(await legacyAvailable()) || (!password && process.env['LIFEBASE_URL'])) {
        challenge()
        return fail(c, 401, 'Sign in to continue')
      }
      if (password) {
        const value = getCookie(c, 'lb')
        if (!value) {
          challenge()
          return fail(c, 401, 'Sign in to continue')
        }
        const [session] = await db
          .select()
          .from(sessions)
          .where(and(eq(sessions.hash, digest(value)), gt(sessions.expires, sql`now()`)))
        if (!session || !(await bootstrap.valid(value, session.credential))) {
          challenge()
          return fail(c, 401, 'Session expired')
        }
        c.set('verifiedAt', new Date(session.expires).getTime() - 14 * 86400000)
      }
      c.set('actor', 'Studio')
      c.set('scope', 'owner')
      user = { id: 'local', tenant: primaryTenant, role: 'owner' }
    }
  }
  const expected = c.req.header('x-lifebase-workspace')
  const who = c.req.header('x-lifebase-principal')
  if ((expected && user.tenant !== expected) || (who && who !== user.id))
    return fail(c, 409, 'Workspace changed. Reload Studio.')
  await observe('permissions.authorize', () => authorize(user, mcp ? 'mcp' : 'rest'))
  c.header('X-Lifebase-Workspace', user.tenant)
  c.header('X-Lifebase-Principal', user.id)
  c.header('X-Lifebase-Account', String(authenticated))
  const log =
    user.credential || user.policy || c.req.method !== 'GET' || c.req.path.includes('/permissions')
  try {
    await scoped(
      user,
      async () => {
        await next()
        if (c.error) throw c.error
      },
      c.req.method === 'GET' && c.req.path.startsWith('/api/v1/workspace'),
    )
  } finally {
    if (log && !mcp)
      await rootDB.execute(sql`insert into audit_events(tenant,actor,credential,operation,resource,decision,request)
      values(${user.tenant},${user.id},${user.credential ?? null},${c.req.method + ' ' + c.req.path.replace(/[a-f0-9]{64}/gi, '[key]')},${c.req.param('id') ?? null},${c.error || c.res.status >= 400 ? 'denied' : 'allowed'},${c.var.requestId})`)
  }
})
authenticationEndpoints()
app.openapi(
  route('login', 'Access', 'Start an owner session', 'public', {
    method: 'post',
    path: '/api/login',
    request: body(z.object({ password: z.string().max(500) })),
    responses: ok(success),
  }),
  async (c) => {
    if (!(await legacyAvailable())) return fail(c, 401, 'Use your account to sign in.')
    try {
      await checkBootstrap(c.req.valid('json').password)
    } catch (err) {
      if (err instanceof Problem && err.status === 429)
        c.header('Retry-After', String(60 - (Math.floor(Date.now() / 1000) % 60)))
      throw err
    }
    const value = token(),
      maxAge = 86400 * 14
    await db.delete(sessions).where(lt(sessions.expires, sql`now()`))
    await db.insert(sessions).values({
      hash: digest(value),
      credential: await bootstrap.issue(value),
      agent: (c.req.header('user-agent') ?? '').slice(0, 300),
      expires: new Date(Date.now() + maxAge * 1000).toISOString(),
    })
    setCookie(c, 'lb', value, {
      httpOnly: true,
      sameSite: 'Strict',
      secure: c.req.header('x-forwarded-proto') === 'https' || new URL(c.req.url).protocol === 'https:',
      path: '/',
      maxAge,
    })
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('logout', 'Access', 'End this session', 'owner', {
    method: 'post',
    path: '/api/logout',
    responses: ok(success),
  }),
  async (c) => {
    if (await account(c.req.raw.headers))
      return (await identity()).api.signOut({ headers: c.req.raw.headers, asResponse: true })
    await rootDB.delete(sessions).where(eq(sessions.hash, digest(getCookie(c, 'lb') ?? '')))
    deleteCookie(c, 'lb', { path: '/' })
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('listSessions', 'Access', 'Inspect active owner sessions', 'owner', {
    method: 'get',
    path: `${base}/sessions`,
    responses: ok(
      z.array(z.object({ id: z.uuid(), expires: z.string(), agent: z.string(), current: z.boolean() })),
    ),
  }),
  async (c) => {
    const hash = digest(getCookie(c, 'lb') ?? '')
    if (principal().id !== 'local' || (await claimed())) throw new Problem('Use account sessions.', 403)
    const rows = await rootDB
      .select()
      .from(sessions)
      .where(gt(sessions.expires, sql`now()`))
    return c.json(
      rows.map((r) => ({ id: r.id, expires: r.expires, agent: r.agent, current: r.hash === hash })),
      200,
    )
  },
)
app.openapi(
  route('revokeSession', 'Access', 'Revoke a session', 'owner', {
    method: 'delete',
    path: `${base}/sessions/{id}`,
    request: { params },
    responses: ok(success),
  }),
  async (c) => {
    if (principal().id !== 'local' || (await claimed())) throw new Problem('Use account sessions.', 403)
    await rootDB.delete(sessions).where(eq(sessions.id, c.req.valid('param').id))
    return c.json({ ok: true as const }, 200)
  },
)
const hashParams = z.object({ hash: z.string().regex(/^[a-f0-9]{64}$/) })
const secretResponse = ok(z.object({ secret: z.string() }))
app.openapi(
  route('listKeys', 'Access', 'List API keys', 'owner', {
    method: 'get',
    path: `${base}/keys`,
    responses: ok(z.array(keyInfo)),
  }),
  async (c) =>
    c.json(
      (await db.select().from(keys)).map((row) => {
        if (!row.restrictions) return keyInfo.parse({ ...row, permissions: null })
        const { ceilings: _ceilings, ...permissions } = restrictions.parse(row.restrictions)
        return keyInfo.parse({ ...row, permissions })
      }),
      200,
    ),
)
app.openapi(
  route('createKey', 'Access', 'Issue a scoped API key', 'owner', {
    method: 'post',
    path: `${base}/keys`,
    request: body(keyInput),
    responses: secretResponse,
  }),
  async (c) => {
    const secret = `lb_${token()}`
    const { label, scope, expires, permissions } = c.req.valid('json')
    if ((scope === 'custom') !== !!permissions)
      throw new Problem('Custom keys require explicit permissions')
    if (!permissions && principal().policy) throw new Problem('Select a bounded permission profile', 403)
    if (scope === 'write' && !['owner', 'admin', 'editor'].includes(principal().role))
      throw new Problem('Editor access required', 403)
    if (principal().role !== 'owner' && scope === 'schema') throw new Problem('Owner required', 403)
    if (expires && Date.parse(expires) <= Date.now())
      throw new Problem('Expiration must be in the future')
    await db.insert(keys).values({
      label,
      scope,
      expires: expires ?? null,
      hash: digest(secret),
      restrictions: permissions ? await freeze(permissions) : null,
    })
    return c.json({ secret }, 200)
  },
)
app.openapi(
  route('editCredential', 'Access', 'Suspend or explicitly replace a credential grant', 'owner', {
    method: 'patch',
    path: `${base}/keys/{id}`,
    request: { params, ...body(editCredential) },
    responses: ok(success),
  }),
  async (c) => {
    const { suspended, permissions } = c.req.valid('json')
    if (suspended === undefined && !permissions) throw new Problem('No changes')
    const [updated] = await db
      .update(keys)
      .set({
        ...(suspended !== undefined ? { suspended } : {}),
        ...(permissions ? { scope: 'custom', restrictions: await freeze(permissions) } : {}),
      })
      .where(eq(keys.id, c.req.valid('param').id))
      .returning({ id: keys.id })
    if (!updated) throw new Problem('Key not found', 404)
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('rotateKey', 'Access', 'Replace a key and invalidate its old secret', 'owner', {
    method: 'post',
    path: `${base}/keys/{hash}/rotate`,
    request: { params: hashParams },
    responses: secretResponse,
  }),
  async (c) => {
    const secret = `lb_${token()}`
    const rows = await db
      .update(keys)
      .set({ hash: digest(secret) })
      .where(eq(keys.hash, c.req.valid('param').hash))
      .returning()
    if (!rows.length) throw new Problem('Key not found', 404)
    return c.json({ secret }, 200)
  },
)
app.openapi(
  route('revokeKey', 'Access', 'Revoke an API key', 'owner', {
    method: 'delete',
    path: `${base}/keys/{hash}`,
    request: { params: hashParams },
    responses: ok(success),
  }),
  async (c) => {
    await db.delete(keys).where(eq(keys.hash, c.req.valid('param').hash))
    return c.json({ ok: true as const }, 200)
  },
)
