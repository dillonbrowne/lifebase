import { sql } from 'drizzle-orm'
import { db, principal, scoped, rootDB } from '../db'
import { agentConfig, agentRun, type proposal } from '../contracts/workflows'
import { answer } from '../contracts'
import type { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'
import { member } from '../permissions'
import { authorize, globalPermission, permits } from '../permissions/policy'
import { checkMutation, checkDefinition } from '../permissions/changes'
import { get, Problem, save, savePersonalView, define } from '../core/service'
import { beforeAgentChange } from '../core/snapshots'
import { definitions } from '../db/repository'
import { askAI } from './index'

async function identity(id: string) {
  const p = principal()
  const [row] = await db.execute(sql`select config,restrictions from agents where id=${id}`)
  if (!row) throw new Problem('Agent unavailable', 404)
  const config = agentConfig.parse(row['config'])
  const agent = await authorize({
    ...(await member(p.id, p.tenant)),
    credential: id,
    restrictions: row['restrictions'],
  })
  const snapshot = JSON.parse(
    JSON.stringify({ policy: agent.policy, limits: agent.recordScopes, profile: config.profile }),
  ) as unknown
  return { config, agent, snapshot }
}
export async function runAgent(id: string, prompt = '', context?: string) {
  const { config, agent, snapshot } = await identity(id)
  if (!config.enabled) throw new Problem('Agent is disabled', 403)
  const result = await scoped(agent, async () => {
    if (!globalPermission('ai.ask')) throw new Problem('This agent requires ai.ask permission', 403)
    const output = await askAI([config.instructions, prompt].join('\n'), context, config.model)
    output.suggestions = output.suggestions.filter((x) => {
      try {
        checkMutation(x)
        return true
      } catch {
        return false
      }
    })
    output.views = output.views.filter((v) => permits('views.create', v.kind))
    output.objects = output.objects.filter((d) => {
      try {
        checkDefinition(d)
        return true
      } catch {
        return false
      }
    })
    const edits = []
    for (const edit of output.changes) {
      try {
        checkMutation(edit.patch, await get(edit.id))
        edits.push(edit)
      } catch {
        continue
      }
    }
    return { ...output, changes: edits }
  })
  const live = await identity(id)
  if (
    !live.config.enabled ||
    !isDeepStrictEqual(live.snapshot, snapshot) ||
    !(await scoped(live.agent, () => sourcesAvailable(result)))
  )
    throw new Problem('Agent access changed', 403)
  const runId = crypto.randomUUID()
  await db.execute(
    sql`insert into agent_runs(id,agent,outcome,result,access_snapshot) values(${runId},${id},'completed',${JSON.stringify(result)}::jsonb,${JSON.stringify(snapshot)}::jsonb)`,
  )
  await db.execute(
    sql`insert into audit_events(credential,operation,decision) values(${id},'agent.run','allowed')`,
  )
  return { ...result, runId }
}

async function sourcesAvailable(raw: unknown) {
  const sources = answer.parse(raw).sources.map((x) => x.id)
  if (!sources.length) return true
  const rows = await db.execute(
    sql`select id from records where id=any(${'{' + sources.join(',') + '}'}::uuid[]) and value->>'trashed'='false'`,
  )
  return rows.length === new Set(sources).size
}
export async function history(id: string) {
  const { agent, snapshot } = await identity(id)
  return scoped(agent, async () => {
    const rows = await db.execute(
      sql`select id,agent,created::text,outcome,result,access_snapshot,applied from agent_runs where agent=${id} order by agent_runs.created desc limit 20`,
    )
    return Promise.all(
      rows.map(async (row) =>
        agentRun.parse({
          ...row,
          result:
            row['result'] &&
            isDeepStrictEqual(snapshot, row['access_snapshot']) &&
            (await sourcesAvailable(row['result']))
              ? row['result']
              : null,
        }),
      ),
    )
  })
}

// The client names a stored proposal. It cannot supply a replacement patch or
// apply an agent's projected fields using the human's broader permissions.
export async function applyProposal(id: string, input: z.infer<typeof proposal>) {
  const { agent, config, snapshot } = await identity(id)
  if (!config.enabled) throw new Problem('Agent is disabled', 403)
  await scoped(agent, async () => {
    await beforeAgentChange(config.name)
    const marker = input.section + ':' + input.index
    const [row] = await db.execute(sql`update agent_runs set applied=array_append(applied,${marker})
      where agent=${id} and id=${input.runId} and outcome='completed' and not(${marker}=any(applied))
      returning result,access_snapshot`)
    if (!row) throw new Problem('Proposal unavailable or already applied', 409)
    if (!isDeepStrictEqual(row['access_snapshot'], snapshot) || !(await sourcesAvailable(row['result'])))
      throw new Problem('Agent access changed', 403)
    const result = answer.parse(row['result'])
    const i = input.index
    const actor = `Agent ${config.name} · ${input.runId}`
    const change = result.changes[i],
      suggestion = result.suggestions[i],
      view = result.views[i],
      object = result.objects[i]
    if (input.section === 'changes' && change) await save(change.patch, actor, change.id)
    else if (input.section === 'suggestions' && suggestion) await save(suggestion, actor)
    else if (input.section === 'views' && view) await savePersonalView(view.id, view)
    else if (input.section === 'objects' && object) {
      await db.execute(sql`select pg_advisory_xact_lock(27414811)`)
      if ((await definitions()).some((d) => d.slug === object.slug))
        throw new Problem('Object already exists', 409)
      await define(object)
    } else throw new Problem('Unknown proposal', 404)
    await db.execute(
      sql`insert into audit_events(credential,operation,decision,request) values(${id},${'agent.apply.' + input.section},'allowed',${input.runId})`,
    )
  })
}
export async function scheduledAgents() {
  const due = await rootDB.execute<{
    id: string
    tenant: string
    owner_id: string
  }>(sql`update agents set due=now()+case config->>'schedule' when 'weekly' then interval '7 days' else interval '1 day' end
    where id in(select id from agents where due<=now() order by due limit 10 for update skip locked) returning id,tenant,owner_id`)
  for (const row of due) {
    try {
      const owner = await authorize(await member(row.owner_id, row.tenant))
      await scoped(owner, () => runAgent(row.id))
    } catch {
      await rootDB.execute(
        sql`insert into agent_runs(tenant,agent,actor,outcome) select tenant,id,owner_id,'failed' from agents where id=${row.id}`,
      )
    }
  }
}
