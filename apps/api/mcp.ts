import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { build } from '../../packages/observability/config'
import { observe } from '../../packages/observability'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { sql } from 'drizzle-orm'
import { db, principal } from '../../packages/db'
import { allowed } from '../../packages/permissions'
import { globalPermission } from '../../packages/permissions/policy'
import { catalog } from '../../packages/operations/catalog'
import { execute } from '../../packages/operations/executor'
import { Problem } from '@lifebase/core/service'
import { beforeAgentChange } from '../../packages/core/snapshots'

export async function mcp(request: Request, scope: string, actor: string) {
  const server = new McpServer({ name: 'lifebase-mcp', version: build.version })
  const p = principal()
  const operations = await catalog(scope, actor)
  const result = (data: unknown) => ({
    content: [{ type: 'text' as const, text: JSON.stringify(data) }],
  })
  const execution = crypto.randomUUID()
  async function invoke(name: string, raw: unknown) {
    const op = operations.get(name)
    if (!op) throw new Problem('Operation unavailable', 403)
    if (op.changes) await beforeAgentChange(actor)
    const data = await observe('mcp', async () => op.invoke(raw), { operation: name })
    await db.execute(
      sql`insert into audit_events(credential,operation,decision,request) values(${p.credential ?? null},${name},'allowed',${execution})`,
    )
    return data
  }
  async function guarded(work: () => Promise<unknown>) {
    try {
      return result(await db.transaction(async () => work()))
    } catch (err) {
      await db.execute(
        sql`insert into audit_events(credential,operation,decision,request) values(${p.credential ?? null},'mcp','denied',${execution})`,
      )
      return {
        ...result({ error: err instanceof Problem ? err.message : 'Operation failed or input invalid' }),
        isError: true,
      }
    }
  }
  if (!p.interfaces || p.interfaces.includes('mcp'))
    for (const [name, op] of operations) {
      if (op.tool)
        server.registerTool(
          op.tool,
          { description: op.description, inputSchema: op.input },
          async (input) => guarded(() => invoke(name, input)),
        )
    }
  if (
    process.env['LIFEBASE_SANDBOX'] &&
    p.interfaces?.includes('code') &&
    allowed('mcp:code') &&
    globalPermission('mcp.code')
  ) {
    server.registerTool(
      'search',
      {
        description:
          'Discover methods on lifebase. Each takes one object and returns a Promise. Supply an exact name for its JSON input schema.',
        inputSchema: { query: z.string().max(160).optional(), name: z.string().max(100).optional() },
      },
      async ({ query, name }) => {
        const words = query?.toLowerCase().split(/\W+/).filter(Boolean) ?? []
        return result(
          [...operations]
            .filter(([id, op]) =>
              name
                ? name === id
                : !words.length ||
                  words.some((w) => (id + ' ' + op.description).toLowerCase().includes(w)),
            )
            .map(([id, op]) => ({
              name: id,
              description: op.description,
              ...(name ? { input: z.toJSONSchema(op.input, { io: 'input' }) } : {}),
            })),
        )
      },
    )
    server.registerTool(
      'execute',
      {
        description:
          'Run an async JavaScript function, e.g. async () => await lifebase.objects.list(). Await every call. No network. Errors roll back the entire execution.',
        inputSchema: { code: z.string().min(1).max(32768) },
      },
      async ({ code }) =>
        guarded(() =>
          observe('sandbox', () => execute(code, [...operations.keys()], invoke, request.signal)),
        ),
    )
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
  await server.connect(transport)
  return transport.handleRequest(request)
}
