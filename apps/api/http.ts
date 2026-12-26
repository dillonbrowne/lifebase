import { createRoute, OpenAPIHono, z, type RouteConfig } from '@hono/zod-openapi'
import { requestId } from 'hono/request-id'
import { matchedRoutes } from 'hono/route'
import { secureHeaders } from 'hono/secure-headers'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import type { Context, MiddlewareHandler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { Problem } from '@lifebase/core/service'
import { beforeAgentChange } from '../../packages/core/snapshots'
import { administrator, writer } from '../../packages/permissions'
import { principal, primaryTenant } from '../../packages/db'
import { changesContent, operation } from '../../packages/operations/registry'
import { action, workspaceAction } from '../../packages/contracts/permissions'
import { anyPermission, globalPermission } from '../../packages/permissions/policy'
import { log, observeRequest } from '../../packages/observability'
import { runtime } from '../../packages/db/runtime'
import { accessVerifier, carriesOwnCredential } from './access'

type Env = {
  Variables: { actor: string; scope: string; requestId: string; operation?: string; verifiedAt?: number }
}
const codes: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'TOO_LARGE',
  429: 'RATE_LIMITED',
  503: 'UNAVAILABLE',
}
const failure = z
  .object({
    error: z.object({
      code: z.string(),
      message: z.string(),
      requestId: z.string(),
      details: z.array(z.object({ path: z.string(), message: z.string() })),
    }),
  })
  .openapi('ApiError')
export function fail(
  c: Context<Env>,
  status: ContentfulStatusCode,
  message: string,
  details: { path: string; message: string }[] = [],
) {
  return c.json(
    { error: { code: codes[status] ?? 'SERVER_ERROR', message, requestId: c.var.requestId, details } },
    status,
  )
}
function invalid(c: Context<Env>, err: z.ZodError) {
  const details = err.issues.map((x) => ({ path: x.path.join('.'), message: x.message }))
  return fail(
    c,
    400,
    details.map((x) => [x.path, x.message].filter(Boolean).join(': ')).join('; '),
    details,
  )
}
export const app = new OpenAPIHono<Env>({
  defaultHook: (result, c) => (result.success ? undefined : invalid(c, result.error)),
})
app.use(
  '*',
  requestId({ limitLength: 0 }),
  secureHeaders({ referrerPolicy: 'same-origin', crossOriginResourcePolicy: 'same-origin' }),
)
app.use('*', (c, next) =>
  observeRequest(c.req.raw, c.var.requestId, next, () => ({
    route:
      matchedRoutes(c).find((r) => r.path !== '/*' && r.path !== '/api/*' && r.path !== '*')?.path ??
      '*',
    response: c.res,
    operation: c.var.operation,
  })),
)
if (runtime.access) {
  const verify = accessVerifier(runtime.access)
  app.use('*', async (c, next) => {
    if (carriesOwnCredential(c.req.path, c.req.header('Authorization'))) {
      // A browser session has to come through Access, so it does not count here.
      c.req.raw.headers.delete('cookie')
      return next()
    }
    const result = await verify(c.req.header('Cf-Access-Jwt-Assertion'))
    if (result === 'valid') return next()
    c.header('Cache-Control', 'no-store')
    if (result === 'denied') {
      log('info', 'access.denied', { request_id: c.var.requestId })
      return fail(c, 403, 'Open Lifebase through its Cloudflare Access address.')
    }
    log('warn', 'access.keys_unavailable', { request_id: c.var.requestId })
    return fail(c, 503, 'Cloudflare Access could not be checked. Try again in a moment.')
  })
}
app.onError((err, c) => {
  if (err instanceof Problem) return fail(c, err.status, err.message)
  if (err instanceof z.ZodError) return invalid(c, err)
  if (err instanceof SyntaxError) return fail(c, 400, 'Invalid JSON')
  if (err instanceof HTTPException) return fail(c, err.status, err.message)
  if (err.cause && typeof err.cause === 'object' && 'code' in err.cause) {
    if (err.cause.code === '42501') return fail(c, 403, 'Resource access denied')
    if (err.cause.code === '23505') return fail(c, 409, 'A record with this key or date already exists')
    if (['40001', '40P01'].includes(String(err.cause.code)))
      return fail(c, 409, 'Concurrent change. Refresh and retry.')
  }
  log('error', 'http.error', { request_id: c.var.requestId })
  return fail(c, 500, 'Operation failed. Check the server logs.')
})
app.use(
  '/api/v1/studio-metrics',
  bodyLimit({ maxSize: 4096, onError: (c) => fail(c, 413, 'Measurement batch too large') }),
)
app.use(
  '/api/*',
  bodyLimit({ maxSize: 60 * 1024 * 1024, onError: (c) => fail(c, 413, 'Request exceeds 60 MiB') }),
)
app.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  description: 'Scoped API key from Settings → API',
})
app.openAPIRegistry.registerComponent('securitySchemes', 'mcpOAuth', {
  type: 'oauth2',
  description: 'MCP only. Use PKCE S256 and the absolute MCP URL as resource.',
  flows: {
    authorizationCode: {
      authorizationUrl: '/api/auth/oauth2/authorize',
      tokenUrl: '/api/auth/oauth2/token',
      scopes: {
        'records:read': 'Read accessible pages',
        'records:write': 'Create and edit pages',
        'records:create': 'Create records',
        'records:update': 'Update records',
        'records:archive': 'Move records to Trash',
        'views:write': 'Manage permitted views',
        'mcp:code': 'Run sandboxed Lifebase programs',
        'schema:read': 'Inspect permitted definitions',
        'schema:write': 'Modify permitted definitions',
        'records:delete': 'Archive pages',
        'objects:read': 'Read object definitions',
        'objects:write': 'Manage definitions',
        'search:read': 'Search permitted content',
        offline_access: 'Rotate refresh tokens',
      },
    },
  },
})
app.openAPIRegistry.registerComponent('securitySchemes', 'sessionAuth', {
  type: 'apiKey',
  name: 'better-auth.session_token',
  in: 'cookie',
  description: 'Better Auth browser session (secure prefix on HTTPS)',
})
app.openAPIRegistry.registerComponent('securitySchemes', 'legacyAuth', {
  type: 'apiKey',
  name: 'lb',
  in: 'cookie',
  description: 'Owner session created by signing in to Studio',
})
export const content = <T extends z.ZodType>(schema: T) => ({ 'application/json': { schema } })
export const body = <T extends z.ZodType>(schema: T) => ({
  body: { content: content(schema), required: true as const },
})
export const ok = <T extends z.ZodType>(schema: T) => ({
  200: { description: 'Success', content: content(schema) },
})
export const success = z.object({ ok: z.literal(true) })
export const count = z.object({ count: z.number().int() })
const access = ['public', 'read', 'write', 'schema', 'owner'] as const
type Access = (typeof access)[number]
const delegated = [
  'ask',
  'readInventoryPhoto',
  'readMealPhoto',
  'saveView',
  'deleteView',
  'exportArchive',
  'installModule',
  'saveRule',
  'deleteRule',
  'accessInfo',
  'share',
]
export function route<const R extends RouteConfig>(
  operationId: string,
  tag: string,
  summary: string,
  scope: Access,
  config: R,
) {
  const classified = operation(operationId, config.method)
  const middleware: MiddlewareHandler<Env> = async (c, next) => {
    c.set('operation', operationId)
    if (
      [
        'profileHistory',
        'editProfile',
        'assignProfile',
        'inspectAccess',
        'clientPolicy',
        'serviceAccount',
        'policyAudit',
        'reviewBlueprint',
        'changeSets',
        'schemaVersions',
      ].includes(operationId) &&
      (!administrator() || principal().policy)
    )
      return fail(c, 403, 'Workspace administrator required')
    if (scope !== 'public' && principal().policy) {
      const cap = classified.capability
      const obj = action.safeParse(cap),
        workspace = workspaceAction.safeParse(cap)
      if (
        cap === 'administration' ||
        (obj.success && !anyPermission(obj.data)) ||
        (workspace.success && !globalPermission(workspace.data))
      )
        return fail(c, 403, `Restricted operation: ${operationId}`)
    }
    // A member assignment may narrow a legacy key, but cannot make it a custom key.
    const p = principal()
    const granular = p.policy && (!p.credential || p.restrictions) && delegated.includes(operationId)
    if (
      scope !== 'public' &&
      !granular &&
      access.findIndex((x) => x === c.var.scope) < access.indexOf(scope)
    )
      return fail(c, 403, `${scope} access required`)
    if (scope === 'schema' && !administrator() && !principal().policy)
      return fail(c, 403, 'Workspace administrator required')
    if (scope === 'write' && !writer() && operationId !== 'updateRecord')
      return fail(c, 403, 'Editor access required')
    if (
      operationId === 'importNotion' &&
      (principal().id !== 'local' || principal().tenant !== primaryTenant)
    )
      return fail(c, 403, 'Instance owner required')
    if (
      scope === 'owner' &&
      !granular &&
      !administrator() &&
      [
        'replaceSettings',
        'installModule',
        'importArchive',
        'importWorkspace',
        'previewImport',
        'importFeed',
        'importNotion',
        'reindex',
        'aiProviders',
        'aiModels',
        'testAIProvider',
        'saveAIProvider',
        'resetAIProvider',
        'saveRule',
        'deleteRule',
        'listSessions',
        'revokeSession',
      ].includes(operationId)
    )
      return fail(c, 403, 'Workspace administrator required')
    if (config.method !== 'get' && changesContent(operationId)) await beforeAgentChange(c.var.actor)
    return next()
  }
  return createRoute({
    ...config,
    operationId,
    tags: [tag],
    summary,
    description: `Minimum access: ${scope}.`,
    'x-access': scope,
    'x-lifebase': classified,
    middleware,
    security:
      scope === 'public'
        ? []
        : scope === 'owner' && !delegated.includes(operationId)
          ? [{ sessionAuth: [] }, { legacyAuth: [] }]
          : [{ sessionAuth: [] }, { legacyAuth: [] }, { bearerAuth: [] }],
    responses: {
      ...Object.fromEntries(
        Object.entries({ ...codes, 500: 'SERVER_ERROR' }).map(([status, description]) => [
          status,
          { description, content: content(failure) },
        ]),
      ),
      ...config.responses,
    },
  })
}
export const base = '/api/v1'
export const params = z.object({ id: z.uuid() })
