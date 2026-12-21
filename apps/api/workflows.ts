import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { app, route, base, params, success, body, ok } from './http'
import { db, principal } from '../../packages/db'
import { id, key, ask, definition, field, preferences } from '../../packages/contracts'
import { agent, agentConfig, agentRun, agentAnswer, proposal } from '../../packages/contracts/workflows'
import { credentialOptions } from '../../packages/contracts/permissions'
import { freeze } from '../../packages/permissions/policy'
import { runAgent, applyProposal, history } from '../../packages/ai/agents'
import { blueprint, changeSet, schemaVersion } from '../../packages/contracts/workflows'
import { baselineSchema, stage, review } from '../../packages/core/blueprints'
import { Problem, addField, saveDashboard } from '@lifebase/core/service'

app.openapi(
  route('addField', 'Objects', 'Add a property without replacing unrelated fields', 'schema', {
    method: 'post',
    path: `${base}/objects/{slug}/fields`,
    request: { params: z.object({ slug: key }), ...body(field) },
    responses: ok(definition),
  }),
  async (c) => c.json(await addField(c.req.valid('param').slug, c.req.valid('json')), 200),
)
app.openapi(
  route('saveDashboard', 'Workspace', 'Set personal dashboard widgets and width', 'write', {
    method: 'put',
    path: `${base}/dashboard`,
    request: body(preferences.pick({ widgets: true, fullWidth: true, landscape: true })),
    responses: ok(success),
  }),
  async (c) => {
    if (principal().credential && !principal().restrictions)
      throw new Problem('Use a granular credential', 403)
    return c.json(await saveDashboard(c.req.valid('json')), 200)
  },
)

app.openapi(
  route('agents', 'Intelligence', 'List personal agents', 'owner', {
    method: 'get',
    path: `${base}/agents`,
    responses: ok(z.array(agent)),
  }),
  async (c) =>
    c.json(
      (await db.execute(sql`select id,config from agents order by config->>'name'`)).map((x) =>
        agent.parse({ ...agentConfig.parse(x['config']), id: x['id'] }),
      ),
      200,
    ),
)
app.openapi(
  route('saveAgent', 'Intelligence', 'Save an agent and confirm its access ceiling', 'owner', {
    method: 'put',
    path: `${base}/agents`,
    request: body(agentConfig.extend({ id: id.optional() })),
    responses: ok(agent),
  }),
  async (c) => {
    const { id: existing, ...config } = c.req.valid('json')
    const grant = await freeze(credentialOptions.parse({ profile: config.profile }))
    const due = config.enabled && config.schedule !== 'manual' ? new Date().toISOString() : null
    const [row] = await db.execute<{ id: string }>(
      existing
        ? sql`update agents set config=${JSON.stringify(config)}::jsonb,restrictions=case when config->>'profile'=${config.profile} then restrictions else ${JSON.stringify(grant)}::jsonb end,due=${due} where id=${existing} returning id`
        : sql`insert into agents(config,restrictions,due) values(${JSON.stringify(config)}::jsonb,${JSON.stringify(grant)}::jsonb,${due}) returning id`,
    )
    if (!row) throw new Problem('Agent unavailable', 404)
    return c.json({ ...config, id: row.id }, 200)
  },
)
app.openapi(
  route('deleteAgent', 'Intelligence', 'Remove a personal agent and its run history', 'owner', {
    method: 'delete',
    path: `${base}/agents/{id}`,
    request: { params },
    responses: ok(success),
  }),
  async (c) => {
    await db.execute(sql`delete from agents where id=${c.req.valid('param').id}`)
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('runAgent', 'Intelligence', 'Ask an agent with profile-filtered context', 'owner', {
    method: 'post',
    path: `${base}/agents/{id}`,
    request: { params, ...body(ask) },
    responses: ok(agentAnswer),
  }),
  async (c) => {
    const input = c.req.valid('json')
    return c.json(await runAgent(c.req.valid('param').id, input.prompt, input.context), 200)
  },
)
app.openapi(
  route('agentHistory', 'Intelligence', 'Inspect personal agent runs', 'owner', {
    method: 'get',
    path: `${base}/agents/{id}/history`,
    request: { params },
    responses: ok(z.array(agentRun)),
  }),
  async (c) => c.json(await history(c.req.valid('param').id), 200),
)
app.openapi(
  route(
    'applyAgentProposal',
    'Intelligence',
    'Apply one reviewed agent proposal with its live grant',
    'owner',
    {
      method: 'post',
      path: `${base}/agents/{id}/apply`,
      request: { params, ...body(proposal) },
      responses: ok(success),
    },
  ),
  async (c) => {
    await applyProposal(c.req.valid('param').id, c.req.valid('json'))
    return c.json({ ok: true as const }, 200)
  },
)

app.openapi(
  route('stageBlueprint', 'Objects', 'Submit a frozen workspace blueprint for review', 'schema', {
    method: 'post',
    path: `${base}/changes`,
    request: body(blueprint),
    responses: ok(z.object({ id, state: z.literal('pending') })),
  }),
  async (c) => {
    if (principal().credential && !principal().restrictions)
      throw new Problem('Use a granular credential', 403)
    return c.json(await stage(c.req.valid('json')), 200)
  },
)
app.openapi(
  route('changeSets', 'Objects', 'Review recent proposed workspace changes', 'owner', {
    method: 'get',
    path: `${base}/changes`,
    responses: ok(z.array(changeSet)),
  }),
  async (c) => {
    const items =
      await db.execute(sql`select id,actor,credential,blueprint,state,created::text,baseline->'objects' original from change_sets c
    where not exists(select from jsonb_array_elements(c.blueprint->'migrations') m where not exists(select from records r where r.id=(m->>'id')::uuid))
    order by c.created desc limit 100`)
    return c.json(
      items.map((x) =>
        changeSet.parse({
          ...x,
          baseline: Object.fromEntries(
            Object.entries(baselineSchema.parse(x['original'])).map(([slug, v]) => [
              slug,
              v?.value ?? null,
            ]),
          ),
        }),
      ),
      200,
    )
  },
)
app.openapi(
  route('reviewBlueprint', 'Objects', 'Approve or reject a pending change set', 'owner', {
    method: 'post',
    path: `${base}/changes/{id}`,
    request: { params, ...body(z.strictObject({ accept: z.boolean() })) },
    responses: ok(success),
  }),
  async (c) => {
    await review(c.req.valid('param').id, c.req.valid('json').accept)
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('schemaVersions', 'Objects', 'List immutable definition revisions', 'owner', {
    method: 'get',
    path: `${base}/objects/{slug}/versions`,
    request: { params: z.object({ slug: key }) },
    responses: ok(z.array(schemaVersion)),
  }),
  async (c) =>
    c.json(
      z
        .array(schemaVersion)
        .parse(
          await db.execute(
            sql`select v.version,v.value,v.created::text,v.actor from schema_versions v join object_types o on o.uid=v.object_id where o.slug=${c.req.valid('param').slug} order by v.version desc`,
          ),
        ),
      200,
    ),
)
