import { app, route, base, ok, body } from './http'
import { codexQuery, codexResult, moduleRun } from '../../packages/contracts/productivity'
import { resolveCodex, runModule } from '../../packages/core/productivity'
import { record } from '../../packages/contracts'
app.openapi(
  route('resolveCodex', 'Modules', 'Resolve applicable approved coding standards and Markdown', 'read', {
    method: 'post',
    path: base + '/codex/resolve',
    request: body(codexQuery),
    responses: ok(codexResult),
  }),
  async (c) => c.json(await resolveCodex(c.req.valid('json')), 200),
)
app.openapi(
  route('runModule', 'Modules', 'Run a checklist, shopping list, workout or training program', 'write', {
    method: 'post',
    path: base + '/modules/run',
    request: body(moduleRun),
    responses: ok(record),
  }),
  async (c) => c.json(await runModule(c.req.valid('json'), c.var.actor), 200),
)
