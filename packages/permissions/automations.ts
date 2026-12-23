import { sql } from 'drizzle-orm'
import type { Entry, Rule } from '../contracts'
import { credentialOptions } from '../contracts/permissions'
import { principal, type Tx, type db } from '../db'
import { authorize, freeze, permits, rule, fieldAllowed, globalPermission } from './policy'
import { allowed } from './index'
import { Problem } from '../core/service'

// A delegated rule can run only on the installing identity's own requests.
// Global and scheduled rules remain administrative operations.
export async function personalRules(tx: Tx | typeof db) {
  if (!principal().policy || !globalPermission('automations.manage')) return []
  const rows = await tx.execute<{ rule: Rule }>(sql`select rule from personal_rules order by id`)
  return rows.map((r) => r.rule).filter((r) => permits('records.read', r.kind))
}
export async function savePersonalRule(tx: Tx, id: string, item?: Rule) {
  const p = principal()
  if (!p.policy || !globalPermission('automations.manage'))
    throw new Problem('Automation permission required', 403)
  if (!item) {
    await tx.execute(sql`delete from personal_rules where id=${id}`)
  } else {
    if (item.event === 'daily' || !permits('records.read', item.kind))
      throw new Problem('Choose an accessible object and a request trigger', 403)
    const limits = await freeze(credentialOptions.parse({ policy: p.policy, profile: item.profile }))
    await tx.execute(sql`insert into personal_rules(id,rule,restrictions) values(${id},${JSON.stringify(item)}::jsonb,${JSON.stringify(limits)}::jsonb)
      on conflict(tenant,principal,origin,id) do update set rule=excluded.rule,
        restrictions=case when personal_rules.rule->>'profile' is distinct from excluded.rule->>'profile'
        then excluded.restrictions else personal_rules.restrictions end`)
  }
  await tx.execute(sql`update workspace set generation=gen_random_uuid()`)
}

export async function syncAutomations(tx: Tx, items: Rule[]) {
  if (new Set(items.map((x) => x.id)).size !== items.length) throw new Problem('Duplicate automation ID')
  await tx.execute(
    sql`delete from rule_bindings where not(id=any(${'{' + items.map((x) => x.id).join(',') + '}'}::uuid[]))`,
  )
  for (const item of items) await bindAutomation(tx, item)
}

export async function bindAutomation(tx: Tx, item: Rule) {
  if (!item.profile) {
    await tx.execute(sql`delete from rule_bindings where id=${item.id}`)
    return
  }
  const grant = await freeze(credentialOptions.parse({ profile: item.profile }))
  // Toggling a rule is not a new grant. Changing profiles is explicit.
  await tx.execute(sql`insert into rule_bindings(id,profile,restrictions) values(${item.id},${item.profile},${JSON.stringify(grant)}::jsonb)
    on conflict(tenant,id) do update set profile=excluded.profile,restrictions=excluded.restrictions
    where rule_bindings.profile<>excluded.profile`)
}

// Rules are additional limits on their trigger, never a way to assume the
// privileges of the administrator who installed them. The enclosing transaction
// enforces the caller's RLS and keeps the side effect atomic with the write.
export async function automationAllowed(
  tx: Tx,
  item: Rule,
  r: Entry,
  creating: boolean,
  personal = false,
  required?: 'finance.post' | 'codex.approve',
  task?: { kind: string; status: string; due: string },
) {
  if (item.action === 'task' && !task) return false
  const caller = principal()
  const [bound] = await tx.execute(
    personal
      ? sql`select restrictions from personal_rules where id=${item.id}`
      : sql`select profile,restrictions from rule_bindings where id=${item.id}`,
  )
  if (!personal && !item.profile) return !bound && !caller.policy && !caller.credential
  if (!bound || (!personal && bound['profile'] !== item.profile)) return false
  const agent = await authorize({
    tenant: caller.tenant,
    id: caller.id,
    role: caller.role,
    credential: item.id,
    restrictions: bound['restrictions'],
  })
  const source = rule(r.kind, agent)
  if (
    required &&
    (source?.readFields || !permits(required, r.kind, agent) || !permits(required, r.kind))
  )
    return false
  const read = (key: string) =>
    fieldAllowed(r.kind, key) && (!source?.readFields || source.readFields.includes(key))
  const write = (key: string) =>
    fieldAllowed(r.kind, key, true) && (!source?.writeFields || source.writeFields.includes(key))
  if (
    !allowed('records:read') ||
    !permits('records.read', r.kind) ||
    !permits('records.read', r.kind, agent)
  )
    return false
  if (item.value.includes('{{title}}') && !read('$title')) return false
  if (
    item.filter &&
    !read(['title', 'tags'].includes(item.filter.field) ? '$' + item.filter.field : item.filter.field)
  )
    return false
  if (item.action === 'task') {
    if (!task) return false
    const target = rule(task.kind, agent)
    if (
      !allowed('records:create') ||
      !permits('records.create', task.kind) ||
      !permits('records.create', task.kind, agent) ||
      !['$title', '$links', task.status, task.due].every(
        (k) =>
          fieldAllowed(task.kind, k, true) && (!target?.writeFields || target.writeFields.includes(k)),
      )
    )
      return false
  } else if (
    !allowed(creating ? 'records:create' : 'records:update') ||
    !permits(creating ? 'records.create' : 'records.update', r.kind) ||
    !permits('records.update', r.kind, agent) ||
    !write(item.action === 'tag' ? '$tags' : item.field)
  )
    return false
  const scopes = agent.recordScopes ?? []
  const spaces = agent.policy?.spaces
  const destination = caller.space ?? caller.policy?.spaces?.[0]
  if (item.action === 'task' && spaces && (!destination || !spaces.includes(destination))) return false
  if (creating)
    return (
      !scopes.some((x) => ['created', 'shared', 'assigned'].includes(x)) &&
      (!spaces || (!!destination && spaces.includes(destination)))
    )
  const [row] = await tx.execute(
    sql`select owner_id,space,credential,lb_assigned(id) assigned from records where id=${r.id}`,
  )
  return (
    !!row &&
    (!spaces || spaces.includes(String(row['space']))) &&
    (!scopes.includes('created') || row['credential'] === item.id) &&
    (!scopes.includes('assigned') || !!row['assigned']) &&
    (!scopes.includes('owned') || row['owner_id'] === caller.id) &&
    (!scopes.includes('shared') || row['owner_id'] !== caller.id)
  )
}
