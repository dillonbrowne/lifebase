import { McpServer, type ToolCallback } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { build } from '../../packages/observability/config'
import { observe } from '../../packages/observability'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { sql } from 'drizzle-orm'
import { db, principal } from '../../packages/db'
import { allowed } from '../../packages/permissions'
import { globalPermission } from '../../packages/permissions/policy'
import { catalog } from '../../packages/operations/catalog'
import { codeExecutionInput, codeSearchInput } from '../../packages/operations/inputs'
import { codeExecution, codeSearch, toolDescriptor } from '../../packages/operations/metadata'
import type { ToolName } from '../../packages/operations/registry'
import { execute } from '../../packages/operations/executor'
import { MissingScope, Problem } from '@lifebase/core/service'
import { beforeAgentChange } from '../../packages/core/snapshots'
import { mcpChallenge } from './identity'

export async function mcp(request: Request, scope: string, actor: string) {
  const server = new McpServer(
    { name: 'lifebase-mcp', title: 'Lifebase', version: build.version },
    {
      capabilities: { tools: {} },
      instructions:
        'Use collection slugs and record UUIDs from Lifebase. Check field definitions before writing and use the latest record version for edits. Only tools permitted by this connection are listed.',
    },
  )
  const p = principal()
  const operations = await catalog(scope, actor)
  const tools: (ReturnType<typeof toolDescriptor> & { inputSchema: z.ZodObject })[] = []
  function register<T extends z.ZodObject>(
    name: ToolName,
    info: typeof codeSearch,
    inputSchema: T,
    callback: ToolCallback<T>,
  ) {
    const tool = { ...toolDescriptor(name, info, p.scopes), inputSchema }
    server.registerTool(name, tool, callback)
    tools.push(tool)
  }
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
      // Do not prompt for more OAuth scopes on ordinary workspace policy denials.
      let challenge: string | undefined
      if (p.client && p.scopes) {
        if (err instanceof MissingScope)
          challenge = mcpChallenge('insufficient_scope', [...p.scopes, err.scope])
        else if (
          (err instanceof Problem && err.status === 401) ||
          (p.tokenExpiry && Date.now() >= p.tokenExpiry * 1000)
        )
          challenge = mcpChallenge('invalid_token', p.scopes)
      }
      return {
        ...result({ error: err instanceof Problem ? err.message : 'Operation failed or input invalid' }),
        isError: true,
        ...(challenge ? { _meta: { 'mcp/www_authenticate': [challenge] } } : {}),
      }
    }
  }
  if (!p.interfaces || p.interfaces.includes('mcp'))
    for (const [name, op] of operations) {
      if (op.tool) register(op.tool, op, op.input, async (input) => guarded(() => invoke(name, input)))
    }
  if (
    process.env['LIFEBASE_SANDBOX'] &&
    p.interfaces?.includes('code') &&
    allowed('mcp:code') &&
    globalPermission('mcp.code')
  ) {
    register('search', codeSearch, codeSearchInput, async ({ query, name }) => {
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
            title: op.title,
            description: op.description,
            changes: op.changes,
            annotations: op.annotations,
            ...(name ? { input: z.toJSONSchema(op.input, { io: 'input' }) } : {}),
          })),
      )
    })
    register('execute', codeExecution([...operations.values()]), codeExecutionInput, async ({ code }) =>
      guarded(() =>
        observe('sandbox', () => execute(code, [...operations.keys()], invoke, request.signal)),
      ),
    )
  }
  // The SDK's default tools/list drops extension fields such as top-level
  // securitySchemes. Keep its validation and dispatch for tools/call.
  server.server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map(({ inputSchema, ...tool }) => ({
      ...tool,
      inputSchema: z.toJSONSchema(inputSchema, { io: 'input', target: 'draft-7' }),
      execution: { taskSupport: 'forbidden' },
    })),
  }))
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
  await server.connect(transport)
  return transport.handleRequest(request)
}
