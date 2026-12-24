import { createHash } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { sql } from 'drizzle-orm'
import { definition, record, settings, type Definition, type Entry, type Settings } from '../contracts'
import { governed } from '../contracts/features'
import type { RollbackOptions, RollbackPreview, SnapshotInfo } from '../contracts/snapshots'
import { db, fileIds, principal, replaceRecords, rootDB, type Tx } from '../db'
import { runtime } from '../db/runtime'
import { administrator, changed, personalChoices, setPersonal, type Choices } from '../permissions'
import { syncAutomations } from '../permissions/automations'
import { validatePosting } from './finance'
import { settle, type Change, type Draft, type Placed, type Shape } from './rollback'
import { Problem } from './service'

const uuids = (ids: Iterable<string>) => `{${[...ids].join(',')}}`

/**
 * Take a snapshot before an agent's first change, then hourly while it keeps working. Call it before
 * the request locks any record. Requests without a credential are people, and return immediately.
 */
export async function beforeAgentChange(actor: string) {
  if (principal().credential) await db.execute(sql`select lb_agent_snapshot(${actor})`)
}
export async function dailySnapshot() {
  await db.execute(sql`select lb_take_snapshot('daily','') from workspace w
    where w.generation is distinct from (select generation from snapshots order by created desc limit 1)`)
}
export async function pruneSnapshots() {
  await rootDB.execute(
    sql`delete from snapshots where created<now()-make_interval(days => ${runtime.snapshotDays})`,
  )
}
function authorized() {
  const p = principal()
  if (!administrator() || p.credential || p.policy)
    throw new Problem('Workspace administrator required', 403)
  return p
}

type Agent = { id: string; label: string; paused: boolean | null; owner: string }
async function agentsById(ids: string[]) {
  const found = new Map<string, Agent>()
  if (!ids.length) return found
  const tenant = principal().tenant
  const list = uuids(new Set(ids))
  const apps = await rootDB.execute<{ id: string; client: string }>(
    sql`select binding id,client from app_access where tenant=${tenant} and binding=any(${list}::uuid[])`,
  )
  // Better Auth owns the client table, which exists once an app has connected.
  const names = apps.length
    ? await rootDB.execute<{ client: string; name: string | null }>(
        sql`select "clientId" client,name from "oauthClient" where "clientId" in (select client from app_access
          where tenant=${tenant} and binding=any(${list}::uuid[]))`,
      )
    : []
  const rows = await rootDB.execute<Agent>(sql`
    select id,label,suspended paused,owner_id owner from api_keys where tenant=${tenant} and id=any(${list}::uuid[])
    union all select binding,client,suspended,principal from app_access where tenant=${tenant} and binding=any(${list}::uuid[])
    union all select id,config->>'name',not coalesce((config->>'enabled')::boolean,true),owner_id from agents
      where tenant=${tenant} and id=any(${list}::uuid[])
    union all select id,label,null,principal from sync_connections where tenant=${tenant} and id=any(${list}::uuid[])`)
  for (const row of rows) {
    const client = apps.find((a) => a.id === row.id)?.client
    found.set(row.id, { ...row, label: names.find((n) => n.client === client)?.name ?? row.label })
  }
  return found
}
export async function listSnapshots(): Promise<SnapshotInfo[]> {
  authorized()
  const rows = await db.execute<SnapshotInfo>(
    sql`select id,reason,label,credential agent,created::text,records from snapshots order by created desc limit 500`,
  )
  const agents = await agentsById(rows.flatMap((r) => r.agent ?? []))
  return rows.map((r) => ({ ...r, label: (r.agent && agents.get(r.agent)?.label) || r.label }))
}
export async function takeSnapshot(actor: string) {
  authorized()
  const [row] = await db.execute<{ id: string }>(sql`select lb_take_snapshot('manual',${actor}) id`)
  if (!row) throw new Problem('Workspace not initialized')
  return { id: row.id }
}
/** Stop an agent, or let it continue. An administrator can stop any agent, but only resume their own. */
export async function pauseAgent(id: string, paused: boolean) {
  const p = authorized()
  const scope = sql`tenant=${p.tenant} and (${paused} or `
  const service = sql`(select principal from service_accounts where tenant=${p.tenant})`
  const count = await rootDB.transaction(async (tx) => {
    const updated = [
      await tx.execute(sql`update api_keys set suspended=${paused} where id=${id} and ${scope}
        owner_id=${p.id} or owner_id in ${service}) returning id`),
      await tx.execute(sql`update app_access set suspended=${paused} where binding=${id} and ${scope}
        principal=${p.id}) returning binding`),
      await tx.execute(sql`update agents set config=jsonb_set(config,'{enabled}',to_jsonb(${!paused}::boolean))
        where id=${id} and ${scope} owner_id=${p.id}) returning id`),
    ]
    return updated.reduce((n, rows) => n + rows.length, 0)
  })
  if (!count) throw new Problem('This agent cannot be changed here', 404)
  await changed(paused ? 'agent paused' : 'agent resumed', id)
}

/**
 * Match pages with a snapshot by hash. The access rules make PostgreSQL expect very few pages, so it
 * would otherwise compare every page with every entry. Ruling that out raises its cost estimate, which
 * would then compile even the smallest query first, so turn that off too.
 */
async function matching<T>(tx: Tx, work: () => Promise<T>) {
  await tx.execute(sql`select set_config('enable_nestloop','off',true),set_config('jit','off',true)`)
  const found = await work()
  await tx.execute(sql`set local enable_nestloop to default`)
  await tx.execute(sql`set local jit to default`)
  return found
}
type Versioned = { slug: string; uid: string; version: number; value: Definition; base: number | null }
const dashboard = ({ widgets, fullWidth, landscape }: Settings['prefs']) => ({
  widgets,
  fullWidth,
  landscape,
})
const content = ({ version: _v, updated: _u, favorite: _f, ...rest }: Entry) => rest
function differing<T extends { id: string }>(a: T[], b: T[]) {
  return [...new Set([...a, ...b].map((x) => x.id))].filter(
    (id) =>
      !same(
        a.find((x) => x.id === id),
        b.find((x) => x.id === id),
      ),
  ).length
}
async function plan(tx: Tx, id: string, options: RollbackOptions) {
  const p = authorized()
  const [snapshot] = await tx.execute<{ settings: Settings; personal: Record<string, Choices> }>(
    sql`select settings,personal from snapshots where id=${id}`,
  )
  if (!snapshot) throw new Problem('This snapshot is no longer available', 404)
  const agent = options.agent ?? null
  // `base` is the version in the snapshot: null when the record is newer, zero when it had no history.
  // For one agent, go back to the version just before its first change instead.
  const rows = await matching(tx, () =>
    tx.execute<{
      id: string
      owner: string
      value: unknown
      base: number | null
      goal: number | null
      target: unknown
      later: boolean
      editable: boolean
    }>(sql`
    with listed as materialized (
      select i.id,i.seq from snapshots s cross join lateral unnest(s.ids,s.seqs) i(id,seq) where s.id=${id}
    ), moved as materialized (
      select r.id,r.owner_id,r.value,l.seq base from records r left join listed l on l.id=r.id
      cross join lateral (select seq from revisions v where v.id=r.id order by seq desc limit 1) newest
      where newest.seq>coalesce(l.seq,0)
    ), steps as (
      select m.*,first.seq first,case when ${agent}::uuid is null then nullif(m.base,0)
        else (select max(seq) from revisions v where v.id=m.id and v.seq<first.seq) end goal
      from moved m left join lateral (
        select min(seq) seq from revisions v where v.id=m.id and v.seq>coalesce(m.base,0) and v.credential=${agent}::uuid
      ) first on true
    )
    select s.id,s.owner_id owner,s.value,s.base,s.goal,t.snapshot target,
      ${agent}::uuid is not null and exists(select from revisions v where v.id=s.id and v.seq>s.first
        and v.credential is distinct from ${agent}::uuid) later,
      (s.owner_id=lb_user() or lb_level(s.id)>=4) editable
    from steps s left join lateral (select snapshot from revisions where seq=s.goal limit 1) t on true
    where ${agent}::uuid is null or s.first is not null
    order by s.value->>'updated' desc,s.id`),
  )
  const types = await tx.execute<Versioned>(sql`
    select t.slug,t.uid,t.version,t.value,(s.definitions->>t.uid::text)::int base
    from object_types t join snapshots s on s.id=${id} order by t.slug`)
  const definitions = new Map(types.map((t) => [t.slug, definition.parse(t.value)]))
  const kept: { id?: string; title: string; reason: string }[] = []
  let later = 0

  const at = new Date().toISOString()
  const changes = new Map<string, Change>()
  const goals = new Map(rows.map((r) => [r.id, r.goal ?? 0]))
  const label = (kind: string) => definitions.get(kind)?.label ?? kind
  for (const row of rows) {
    const now = record.parse(row.value)
    const keep = (reason: string) => void kept.push({ id: row.id, title: now.title, reason })
    const target = row.goal === null ? undefined : record.safeParse(row.target)
    if (row.goal === null ? row.base === 0 : !target?.success) {
      keep('Its earlier version is not available.')
      continue
    }
    const next: Entry = {
      ...(target?.data ?? { ...now, trashed: true }),
      id: row.id,
      favorite: false,
      version: now.version + 1,
      updated: at,
    }
    const unchanged = same(content(now), content(next))
    if (unchanged && !now.trashed) continue
    if (!unchanged && row.later && !options.later) {
      later++
      keep('Someone else edited it after the agent.')
      continue
    }
    if (!row.editable) {
      if (!unchanged) keep('You cannot change this page.')
      continue
    }
    if ([now.kind, next.kind].some((kind) => governed(definitions.get(kind))) && !unchanged)
      try {
        await validatePosting(tx, [...definitions.values()], next, now)
      } catch (err) {
        if (!(err instanceof Problem)) throw err
        keep(err.message)
        continue
      }
    changes.set(row.id, { now, next, owner: row.owner })
  }

  const moved = types.filter((t) => t.version > (t.base ?? 0))
  const versions = moved.length
    ? await tx.execute<{ uid: string; version: number; value: unknown; credential: string | null }>(
        sql`select object_id uid,version,value,credential from schema_versions
          where object_id=any(${uuids(moved.map((t) => t.uid))}::uuid[]) order by version`,
      )
    : []
  const shapes = new Map<string, Shape>()
  const targets = new Map<string, [string, number, number]>()
  for (const t of moved) {
    const now = definition.parse(t.value)
    const steps = versions.filter((v) => v.uid === t.uid && v.version > (t.base ?? 0))
    const first = agent ? steps.find((v) => v.credential === agent) : undefined
    if (agent && !first) continue
    const version = first ? first.version - 1 : (t.base ?? 0)
    const hide = !version
    const saved = versions.find((v) => v.uid === t.uid && v.version === version)
    const parsed = hide ? { data: { ...now, enabled: false } } : definition.safeParse(saved?.value)
    if (!parsed.data) {
      kept.push({ title: now.label, reason: 'Its earlier setup is not available.' })
      continue
    }
    const goal = parsed.data
    if (same(now, goal)) continue
    if (
      first &&
      !options.later &&
      steps.some((v) => v.version > first.version && v.credential !== agent)
    ) {
      later++
      kept.push({ title: now.label, reason: 'Someone else changed it after the agent.' })
      continue
    }
    if (!same(governed(now), governed(goal))) {
      kept.push({ title: now.label, reason: 'Change finance and standards collections yourself.' })
      continue
    }
    shapes.set(t.slug, { slug: t.slug, now, goal, hide })
    targets.set(t.slug, [t.uid, t.version, version])
  }

  if (changes.size || shapes.size) {
    const placed = await tx.execute<Placed & { id: string }>(sql`select id,kind,owner_id owner,
      value->>'parent' parent,(value->>'trashed')::boolean trashed,daily_date date from records`)
    // Structure applies to private pages too. Check their properties without showing them.
    const stored = shapes.size
      ? await rootDB.execute<Draft['stored'][number]>(sql`select id,kind,value->'data' data,
          (value->>'trashed')::boolean trashed from records where tenant=${p.tenant}
          and kind in ${[...shapes.keys()]}`)
      : []
    kept.push(
      ...settle({
        placed: new Map(placed.map((r) => [r.id, r])),
        definitions,
        changes,
        shapes,
        stored: [...stored],
      }),
    )
  }
  for (const [key, c] of changes) if (same(content(c.now), content(c.next))) changes.delete(key)

  const [current] = await tx.execute<{ value: Settings; personal: Choices | null }>(
    sql`select value,(select to_jsonb(p) from personal p where principal=lb_user()) personal from workspace`,
  )
  if (!current) throw new Problem('Workspace not initialized')
  const base = settings.parse(current.value)
  const old = settings.parse(snapshot.settings)
  const chosen = personalChoices(base, current.personal)
  const before = personalChoices(old, snapshot.personal[p.id])
  const profiles = new Set(
    (await tx.execute<{ id: string }>(sql`select id from permission_profiles`)).map((x) => x.id),
  )
  // A deleted permission profile cannot be granted again, so leave those automations as they are.
  const rules = [
    ...old.rules.filter((r) => !r.profile || profiles.has(r.profile)),
    ...base.rules.filter((r) =>
      old.rules.some((x) => x.id === r.id && x.profile && !profiles.has(x.profile)),
    ),
  ]
  const choices = {
    views: before.views,
    prefs: { ...chosen.prefs, ...dashboard(before.prefs) },
    rules,
  }
  const differences = {
    views: differing(before.views, chosen.views),
    dashboard: !same(dashboard(before.prefs), dashboard(chosen.prefs)),
    automations: differing(rules, base.rules),
  }

  const action = ({ now, next }: Change) =>
    next.trashed ? ('trash' as const) : now.trashed ? ('restore' as const) : ('revert' as const)
  const list = [...changes].map(([key, c]) => ({
    id: key,
    title: c.now.title,
    kind: label(c.now.kind),
    action: action(c),
  }))
  const number = (a: (typeof list)[number]['action']) => list.filter((x) => x.action === a).length
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        id,
        options,
        list.map((x) => [x.id, x.action, changes.get(x.id)?.now.version, goals.get(x.id)]),
        [...shapes.keys()].map((slug) => targets.get(slug)),
        options.settings && [differences, choices],
      ]),
    )
    .digest('hex')
  return {
    changes: [...changes.values()],
    shapes: [...shapes.values()].map((s) => ({ ...s, version: targets.get(s.slug)?.[1] })),
    choices: { ...choices, automations: differences.automations > 0 },
    moved: rows.map((r) => r.id),
    summary: {
      digest,
      revert: number('revert'),
      restore: number('restore'),
      trash: number('trash'),
      later,
      changes: list,
      structure: [...shapes.values()].map((s) => ({
        label: s.now.label,
        action: s.hide ? ('hide' as const) : ('revert' as const),
      })),
      kept: kept.map(({ title, reason }) => ({ title, reason })),
      keptCount: kept.length,
      settings: differences,
    },
  }
}
/** Who changed visible pages or structure through a key, connected app, agent or device since then. */
async function activeAgents(id: string) {
  const rows = await db.transaction((tx) =>
    matching(tx, () =>
      tx.execute<{ id: string; actor: string | null; changes: number }>(sql`
    with listed as materialized (
      select i.id,i.seq from snapshots s cross join lateral unnest(s.ids,s.seqs) i(id,seq) where s.id=${id}
    ), work as (
      select v.credential,v.id::text item,v.actor from records r left join listed l on l.id=r.id
        cross join lateral (select id,credential,actor from revisions x where x.id=r.id and x.seq>coalesce(l.seq,0)
          and x.credential is not null offset 0) v
      union all
      select v.credential,v.object_id::text,null from object_types t join snapshots s on s.id=${id}
        join schema_versions v on v.object_id=t.uid and v.version>coalesce((s.definitions->>t.uid::text)::int,0)
        where v.credential is not null
    ) select credential id,max(actor) actor,count(distinct item)::int changes from work group by credential
      order by changes desc,credential limit 100`),
    ),
  )
  const known = await agentsById(rows.map((r) => r.id))
  return rows.map((r) => {
    const agent = known.get(r.id)
    return {
      id: r.id,
      label: agent?.label ?? r.actor ?? 'Removed agent',
      changes: r.changes,
      paused: agent?.paused ?? null,
      own: agent?.owner === principal().id,
    }
  })
}
export async function previewRollback(id: string, options: RollbackOptions): Promise<RollbackPreview> {
  const { summary } = await db.transaction((tx) => plan(tx, id, options))
  return {
    ...summary,
    changes: summary.changes.slice(0, 200),
    kept: summary.kept.slice(0, 200),
    agents: await activeAgents(id),
  }
}
/** Apply exactly what the preview showed, in one transaction, after saving the current state. */
export async function rollBack(id: string, options: RollbackOptions, digest: string, actor: string) {
  authorized()
  return db.transaction(async (tx) => {
    // Every writer holds one of these, so nothing changes between the plan and the last write.
    await tx.execute(sql`select pg_advisory_xact_lock(27414811),pg_advisory_xact_lock(27414812)`)
    await tx.execute(sql`select id from workspace for update`)
    const { changes, shapes, choices, moved, summary } = await plan(tx, id, options)
    if (summary.digest !== digest)
      throw new Problem('The workspace changed after this preview. Review it again.', 409)
    const personal = options.settings && (summary.settings.views > 0 || summary.settings.dashboard)
    const automations = options.settings && choices.automations
    if (!changes.length && !shapes.length && !personal && !automations)
      throw new Problem('There is nothing to roll back', 409)
    const [undo] = await tx.execute<{ id: string }>(sql`select lb_take_snapshot('rollback',${actor}) id`)
    if (!undo) throw new Problem('Workspace not initialized')
    // Two pages can swap dates, so check that rule once all of them are saved.
    await tx.execute(sql`set constraints all deferred`)
    for (const s of shapes) {
      const saved = await tx.execute(sql`update object_types set value=${JSON.stringify(s.goal)}::jsonb
        where slug=${s.slug} and version=${s.version} returning slug`)
      if (!saved.length) throw new Problem('A collection changed. Review the rollback again.', 409)
    }
    const saved = await replaceRecords(
      tx,
      changes.map((c) => c.next),
      actor,
      'rolled back',
    )
    if (saved !== changes.length)
      throw new Problem('A page changed at the same time. Review the rollback again.', 409)
    await tx.execute(sql`set constraints all immediate`)
    const files = changes.flatMap(({ next }) => fileIds(next).map((file) => [next.id, file] as const))
    const links = sql`unnest(${uuids(files.map((f) => f[0]))}::uuid[],${uuids(files.map((f) => f[1]))}::uuid[]) l(record,file)`
    await tx.execute(sql`delete from file_refs f where record=any(${uuids(changes.map((c) => c.next.id))}::uuid[])
      and not exists(select from ${links} where l.record=f.record and l.file=f.file)`)
    // Give back only attachments that the page had in the snapshot, or that this person uploaded.
    await tx.execute(sql`insert into file_refs(record,file) select l.record,l.file from ${links} where exists(
        select from snapshots s cross join lateral unnest(s.file_records,s.file_ids) i(record,file)
        where s.id=${id} and i.record=l.record and i.file=l.file
      ) or exists(select from attachments a where a.id=l.file and a.owner_id=lb_user()) on conflict do nothing`)
    // Completing a recurring task creates the next one. Let that happen again if both were undone.
    await tx.execute(
      sql`delete from recurrence where successor=any(${uuids(
        changes.filter((c) => c.next.trashed && !c.now.trashed).map((c) => c.next.id),
      )}::uuid[]) and source=any(${uuids(moved)}::uuid[])`,
    )
    if (personal) await setPersonal({ views: choices.views, prefs: choices.prefs })
    if (automations) {
      await syncAutomations(tx, choices.rules)
      await tx.execute(
        sql`update workspace set value=jsonb_set(value,'{rules}',${JSON.stringify(choices.rules)}::jsonb)`,
      )
    }
    await changed('workspace rolled back', id)
    return {
      undo: undo.id,
      revert: summary.revert,
      restore: summary.restore,
      trash: summary.trash,
      kept: summary.keptCount,
    }
  })
}
