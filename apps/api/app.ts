import { readFile } from 'node:fs/promises'
import type { Context } from 'hono'
import { build } from '../../packages/observability/config'
import { serveStatic } from '@hono/node-server/serve-static'
import { Scalar } from '@scalar/hono-api-reference'
import { z } from '@hono/zod-openapi'
import { sql } from 'drizzle-orm'
import { db } from '../../packages/db'
import { Problem } from '@lifebase/core/service'
import { search, hit, ask, answer } from '../../packages/contracts'
import { askAI, aiStatus, find, reindex } from '../../packages/ai'
import { mcp } from './mcp'
import { app, base, route, body, ok, success, fail } from './http'
import { password } from './auth'
import './records'
import './portability'
import './providers'
import './collaboration'
import './policies'
import './workflows'
import './backups'
import './snapshots'
import './health'
import './dav'
import './exchange'
import './productivity'
import './inventory'
import './photos'
import { productLookup } from '../../packages/core/inventory'
import { claimed } from './identity'
import { authentication } from './authentication-settings'
import { runtime } from '../../packages/db/runtime'

app.openapi(
  route('health', 'System', 'Check application liveness', 'public', {
    method: 'get',
    path: '/health',
    responses: ok(success),
  }),
  (c) => c.json({ ok: true as const }, 200),
)
app.openapi(
  route('ready', 'System', 'Check database and vector readiness', 'public', {
    method: 'get',
    path: '/ready',
    responses: ok(success),
  }),
  async (c) => {
    try {
      await db.execute(sql`select vector_dims('[1]'::vector), generation from workspace limit 1`)
      if (runtime.api) await authentication()
    } catch {
      throw new Problem('Database unavailable', 503)
    }
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('status', 'System', 'Inspect indexing and AI providers', 'read', {
    method: 'get',
    path: `${base}/status`,
    responses: ok(
      z.object({
        pending: z.number(),
        failed: z.number(),
        chat: z.string(),
        vision: z.string(),
        visionRevision: z.string(),
        protected: z.boolean(),
        embeddingName: z.string(),
        productLookup: z.boolean(),
      }),
    ),
  }),
  async (c) =>
    c.json(
      {
        ...(await aiStatus()),
        productLookup: productLookup(),
        protected: !!password || (await claimed()),
      },
      200,
    ),
)
app.openapi(
  route('reindex', 'System', 'Queue all records for fresh embeddings', 'owner', {
    method: 'post',
    path: `${base}/reindex`,
    responses: ok(success),
  }),
  async (c) => {
    await reindex()
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('search', 'Intelligence', 'Search by text or meaning', 'read', {
    method: 'post',
    path: `${base}/search`,
    request: body(search),
    responses: ok(z.array(hit)),
  }),
  async (c) => c.json(await find(c.req.valid('json')), 200),
)
app.openapi(
  route('ask', 'Intelligence', 'Ask about the workspace and preview proposed edits', 'owner', {
    method: 'post',
    path: `${base}/ask`,
    request: body(ask),
    responses: ok(answer),
  }),
  async (c) => {
    const p = c.req.valid('json')
    return c.json(await askAI(p.prompt, p.context), 200)
  },
)
// MCP owns JSON-RPC parsing and content negotiation. Do not consume the request stream in a validator.
app.openAPIRegistry.registerPath({
  method: 'post',
  path: `${base}/mcp`,
  operationId: 'mcp',
  ...{ 'x-lifebase': { capability: 'dispatch', effect: 'dispatch', interfaces: ['mcp'] } },
  summary: 'Send an MCP JSON-RPC message',
  tags: ['Intelligence'],
  description:
    'Minimum access: read. Send Accept: application/json, text/event-stream. Tools are filtered by scope.',
  security: [
    { sessionAuth: [] },
    { legacyAuth: [] },
    { bearerAuth: [] },
    { mcpOAuth: ['records:read'] },
  ],
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: z.record(z.string(), z.unknown()) } },
    },
  },
  responses: {
    ...ok(z.record(z.string(), z.unknown())),
    202: { description: 'Notification accepted' },
    400: { description: 'Invalid JSON-RPC' },
    401: { description: 'Authentication required' },
    403: { description: 'Forbidden' },
    406: { description: 'Unsupported Accept header' },
  },
})
app.post(`${base}/mcp`, (c) => mcp(c.req.raw, c.var.scope, c.var.actor))
const config = {
  openapi: '3.1.0',
  info: {
    title: 'Lifebase',
    version: build.version,
    license: { name: 'AGPL-3.0-only', url: 'https://www.gnu.org/licenses/agpl-3.0.html' },
    description:
      'Manage workspaces and share pages. Sign in to Studio or supply a workspace API key. MCP also accepts resource-bound OAuth tokens. Permissions are evaluated for every resource. Send the last known version on edits to detect conflicts.',
  },
}
export const specification = () => app.getOpenAPI31Document(config)
app.doc31(`${base}/openapi.json`, config)
app.get(
  '/api/docs',
  Scalar({
    url: `${base}/openapi.json`,
    cdn: '/api/docs/scalar.js',
    pageTitle: 'Lifebase API',
    withDefaultFonts: false,
    theme: 'default',
    telemetry: false,
    showDeveloperTools: 'never',
    hideClientButton: true,
    agent: { disabled: true },
  }),
)
app.get('/api/docs/scalar.js', async (c) => {
  const bundle = new URL('./browser/standalone.js', import.meta.resolve('@scalar/api-reference'))
  return c.body(await readFile(bundle), 200, { 'Content-Type': 'text/javascript; charset=utf-8' })
})
app.all('/api/*', (c) => fail(c, 404, 'Unknown API endpoint'))
// File names under /assets change with their content. Everything else is checked for updates.
const files = {
  precompressed: true,
  onFound(path: string, c: Context) {
    c.header(
      'Cache-Control',
      /(^|\/)assets\//.test(path)
        ? 'public, max-age=31536000, immutable'
        : /\.(webp|png|svg)$/.test(path)
          ? 'public, max-age=86400'
          : 'no-cache',
    )
  },
}
// Follow old local bookmarks to the bound WebAuthn host before loading Studio.
app.use('*', async (c, next) => {
  if (
    runtime.implicitOrigin &&
    c.req.method === 'GET' &&
    c.req.header('accept')?.includes('text/html')
  ) {
    const target = new URL(runtime.origin)
    const request = new URL(c.req.url)
    if (
      request.protocol === target.protocol &&
      request.port === target.port &&
      request.hostname !== target.hostname &&
      ['localhost', '127.0.0.1'].includes(request.hostname)
    ) {
      target.pathname = request.pathname
      target.search = request.search
      return c.redirect(target.href, 302)
    }
  }
  return next()
})
app.use('*', serveStatic({ root: './dist', ...files }))
app.get('/assets/*', (c) => c.notFound())
app.get('*', serveStatic({ path: './dist/index.html', ...files }))
export default app
