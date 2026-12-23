import { isDeepStrictEqual } from 'node:util'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { settings } from '../../packages/contracts'
import { config, db, principal } from '../../packages/db'
import { definitions } from '../../packages/db/repository'
import { personalSettings, writer } from '../../packages/permissions'
import {
  canReadAllFields,
  freeze,
  globalPermission,
  permits,
  restrictions,
  rule,
} from '../../packages/permissions/policy'
import { credentialOptions, type Action } from '../../packages/contracts/permissions'
import { connectionInfo, exchangeKind, type SyncProtocol } from '../../packages/contracts/sync'
import {
  defaultTypes,
  additionalTypes,
  mappingError,
  mappingKeys,
  writable,
  type SyncMapping,
} from '../../packages/contracts/sync-mappings'
import { Problem } from '../../packages/core/service'
import type { Collection } from '../../packages/core/exchange/records'
import type { Projection } from '../../packages/core/sync/projection'
import type { SyncDefinition } from '../../packages/core/tasks-dav'
import { origin } from './identity'

type Connection = z.infer<typeof connectionInfo>
export const connectionColumns = sql`id,label,protocol,ltrim(kind,'@') as kind,write,expires::text,used::text,device,suspended,last_success::text as "lastSuccess",failure,mapping,folder,trash,services,
  mapping_revision as revision,(select jsonb_agg(m.value order by m.position) from sync_mappings m where m.connection=sync_connections.id) mappings`
export const progress = sql`(select jsonb_agg(jsonb_build_object('folderId',folder,'synced',synced_at,'records',seen))
  from (select distinct on (split_part(s.folder,':',-1)) split_part(s.folder,':',-1) folder,s.synced_at,
    (select count(*) from jsonb_object_keys(s.state->'seen')) seen from exchange_state s
    where s.connection=sync_connections.id and split_part(s.folder,':',-1)<>'folders' and s.synced_at is not null
    order by split_part(s.folder,':',-1),s.synced_at desc) latest) as progress`

export async function resolveMappings(
  rows: SyncMapping[],
  protocol: SyncProtocol = 'exchange',
): Promise<Projection[]> {
  const objects = await definitions()
  const views = rows.some((m) => m.view)
    ? (
        await personalSettings(
          settings.parse((await db.select().from(config))[0]?.value),
          db,
          false,
          objects,
        )
      ).views
    : []
  const bound = principal().credential
    ? restrictions.parse(principal().restrictions).ceilings[0]?.identities
    : undefined
  const identities = bound
    ? await db.execute<{ slug: string; field_ids: Record<string, string> }>(
        sql`select slug,field_ids from object_types`,
      )
    : []
  return rows.map((mapping) => {
    const d = objects.find((o) => o.slug === mapping.kind)
    if (!d || (!mapping.fields && exchangeKind(d) !== mapping.service))
      throw new Problem('Incompatible collection', 409)
    if (
      !globalPermission('records.export') ||
      !canReadAllFields(d.slug) ||
      !permits('schema.read', d.slug)
    )
      throw new Problem('Full collection read and export permissions required', 403)
    if (protocol === 'subscription' && (!writer() || !permits('sharing.links', d.slug)))
      throw new Problem('Sharing permission required', 403)
    if (protocol === 'notes' && !process.env['LIFEBASE_IMAP_PORT'])
      throw new Problem('Notes gateway unavailable', 409)
    const error = mappingError(d, mapping)
    if (error) throw new Problem(error, 409)
    if (mapping.view) {
      const view = views.find((v) => v.id === mapping.view && v.kind === mapping.kind)
      if (!view || !isDeepStrictEqual(view.filters, mapping.filters))
        throw new Problem('Saved view changed. Review the filters before syncing.', 409)
    }
    if (bound) {
      const before = bound.find((x) => x.slug === d.slug)?.fields
      const now = identities.find((x) => x.slug === d.slug)?.field_ids
      if (mappingKeys(mapping).some((k) => !before?.[k] || before[k] !== now?.[k]))
        throw new Problem('Remap replaced fields', 409)
    }
    return { d, mapping, origin }
  })
}

export async function mappingGrant(rows: SyncMapping[], protocol: SyncProtocol) {
  await resolveMappings(rows, protocol)
  const grants = new Map<string, Set<Action>>()
  for (const m of rows) {
    const allow = grants.get(m.kind) ?? new Set<Action>(['records.read', 'schema.read'])
    if (m.view) allow.add('views.read')
    if (protocol === 'subscription') allow.add('sharing.links')
    if (writable(m) && (!writer() || rule(m.kind)?.writeFields))
      throw new Problem('Full field access required', 403)
    if (m.create) allow.add('records.create')
    if (m.update) allow.add('records.update')
    if (m.trash) allow.add('records.archive')
    if ([...allow].some((action) => !permits(action, m.kind)))
      throw new Problem('Insufficient mapping permissions', 403)
    grants.set(m.kind, allow)
  }
  return freeze(
    credentialOptions.parse({
      policy: {
        global: ['records.export'],
        objects: Array.from(grants, ([kind, allow]) => ({ kind, allow: [...allow] })),
      },
      rate: 600,
    }),
  )
}

export async function storeMappings(id: string, rows: SyncMapping[], prior?: Connection) {
  const old =
    prior?.mappings ??
    prior?.services?.map((s) => ({ ...s, folderId: String(defaultTypes[s.service]) })) ??
    []
  for (const m of rows) {
    const existing = old.find((x) => x.folderId === m.folderId)
    if (!m.fields && (!existing || m.folderId !== String(defaultTypes[m.service])))
      throw new Problem('Select custom fields for this collection', 409)
    if (m.folderId && (!existing || existing.kind !== m.kind || existing.service !== m.service))
      throw new Problem('Unknown folder or changed destination. Add a new folder instead.', 409)
  }
  for (const was of old) {
    const next = rows.find((m) => m.folderId === was.folderId)
    const reset =
      !next ||
      next.paused ||
      ('filters' in was ? !isDeepStrictEqual({ ...was, name: next.name }, next) : !!next.fields)
    if (reset && was.folderId)
      await db.execute(
        sql`delete from exchange_state where connection=${id} and split_part(folder,':',-1)=${was.folderId}`,
      )
  }
  await db.execute(sql`delete from sync_mappings where connection=${id}`)
  for (const [i, m] of rows.entries()) {
    const value = { ...m, folderId: m.folderId ?? crypto.randomUUID() }
    await db.execute(
      sql`insert into sync_mappings(connection,position,value) values(${id},${i},${JSON.stringify(value)}::jsonb)`,
    )
  }
}

// Serialize changes for a device as well as a connection: two concurrent
// issuances must not both approve a writable Exchange folder for the same kind.
export async function checkWriters(device: string, kinds: string[], except?: string) {
  if (!kinds.length) return
  await db.execute(sql`select pg_advisory_xact_lock(27414820,hashtext(${device}))`)
  const existing = await db.execute(sql`select ${connectionColumns} from sync_connections where
    device=${device} and protocol='exchange' and write and (expires is null or expires>now())
    ${except ? sql`and id<>${except}` : sql``}`)
  for (const raw of existing) {
    const c = connectionInfo.parse(raw)
    if (
      c.mappings?.some((m) => writable(m) && kinds.includes(m.kind)) ||
      c.services?.some((s) => s.write && kinds.includes(s.kind))
    )
      throw new Problem('This device already has a writable Exchange folder for this object', 409)
  }
}

export async function replaceMappings(id: string, revision: number, rows: SyncMapping[]) {
  await db.execute(sql`select pg_advisory_xact_lock(27414819,hashtext(${id}))`)
  const [prior] = await db.execute(
    sql`select ${connectionColumns} from sync_connections where id=${id} and protocol='exchange' for update`,
  )
  if (!prior) throw new Problem('Account unavailable', 404)
  const item = connectionInfo.parse(prior)
  const first = rows[0]
  if (!first) throw new Problem('Choose a collection')
  if (item.revision !== revision) throw new Problem('Account changed. Refresh before saving.', 409)
  if (item.device)
    await checkWriters(
      item.device,
      rows.filter(writable).map((m) => m.kind),
      id,
    )
  const grant = await mappingGrant(rows, 'exchange')
  await storeMappings(id, rows, item)
  await db.execute(sql`update sync_connections set restrictions=${JSON.stringify(grant)}::jsonb,
    kind=${first.kind},write=${rows.some(writable)},services=null,mapping_revision=mapping_revision+1,
    pairing=null,pair_until=null where id=${id}`)
}

export function exchangeFolders(projections: Projection[]): Collection[] {
  const active = projections.filter((x) => !x.mapping.paused)
  return active.map((p) => {
    const { mapping: m, d } = p
    const first =
      active.find(
        (x) => x.mapping.service === m.service && x.mapping.folderId === String(defaultTypes[m.service]),
      ) ?? active.find((x) => x.mapping.service === m.service)
    return {
      projection: p,
      kind: m.kind,
      service: m.service,
      write: writable(m),
      trash: m.trash,
      folderType: (first === p ? defaultTypes : additionalTypes)[m.service],
      d: m.fields ? transportDefinition(p) : d,
    }
  })
}
export function transportDefinition(p: Projection): SyncDefinition {
  const { mapping: m, d } = p
  const fields = Object.entries(m.fields ?? {}).flatMap(([slot, k]) => {
    const source = d.fields.find((f) => f.key === k)
    return source ? [{ ...source, key: slot }] : []
  })
  const result: SyncDefinition = {
    ...d,
    label: m.name,
    fields,
    projection: p,
    module: undefined,
    recipe: {
      version: 1,
      features:
        m.service === 'Calendar' ? [{ type: 'calendar', id: 'transport', version: 1, fields: {} }] : [],
    },
  }
  if (m.service === 'Tasks')
    result.todo = {
      personal: false,
      origin,
      fields: {
        status: 'status',
        open: 'To do',
        done: 'Done',
        due: 'due',
        time: 'due_time',
        zone: 'time_zone',
        priority: 'priority',
      },
    }
  return result
}
