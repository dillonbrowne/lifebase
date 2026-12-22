import { randomBytes } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { app, base, route, body, ok, success, params } from './http'
import { origin, digest } from './identity'
import { control } from '../../packages/db/cluster'
import { runtime } from '../../packages/db/runtime'
import { db, principal, rootDB, scoped } from '../../packages/db'
import { definitions } from '../../packages/db/repository'
import { administrator, member, writer } from '../../packages/permissions'
import {
  authorize,
  canReadAllFields,
  freeze,
  globalPermission,
  permits,
  rule,
} from '../../packages/permissions/policy'
import { Problem } from '../../packages/core/service'
import { duration, meter } from '../../packages/observability'
import { credentialOptions } from '../../packages/contracts/permissions'
import {
  connectionInput,
  connectionInfo,
  issuedConnection,
  devices,
  syncCommand,
  syncResult,
  pushCommand,
  suggestedTasks,
  isMail,
  type TaskFields,
  collectionExport,
  exchangeFile,
  type SyncProtocol,
  type ExchangeService,
  exchangeAddress,
  exchangeKind,
} from '../../packages/contracts/sync'
import { exportData } from '../../packages/core/dav'
import { hierarchyEnabled, type Definition } from '../../packages/contracts'
import type { SyncDefinition } from '../../packages/core/tasks-dav'
import { vapid } from '../../packages/jobs/push'
import {
  connectionColumns as list,
  exchangeFolders,
  mappingGrant,
  replaceMappings,
  resolveMappings,
  storeMappings,
  transportDefinition,
  progress,
  checkWriters,
} from './mappings'
import { writable } from '../../packages/contracts/sync-mappings'
import { members } from '../../packages/core/sync/projection'
import type { Collection } from '../../packages/core/exchange/records'

const path = base + '/sync'
const notesEnabled = !!process.env['LIFEBASE_IMAP_PORT']
const unavailable = () => new Problem('Connection unavailable', 401)
export function basic(header: string | undefined) {
  const credentials = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(header ?? '')?.[1]
  const [user, token, extra] = Buffer.from(credentials ?? '', 'base64')
    .toString()
    .split(':')
  if (extra !== undefined || !user || !token) throw unavailable()
  return { user, token }
}
const rejected = meter.createCounter('lifebase.sync.auth_failures')
export function loginThrottle(protocol: 'dav' | 'imap' | 'exchange') {
  const failures = new Map<string, { start: number; count: number }>()
  return {
    async blocked(peer: string) {
      if (runtime.cluster) {
        const [row] =
          await control()`select 1 from lb_control.failures where peer=${digest(protocol + ':' + peer)}
          and attempts>=60 and started>now()-interval '1 minute'`
        return !!row
      }
      const attempts = failures.get(peer)
      if (!attempts) return false
      if (Date.now() - attempts.start < 60000) return attempts.count >= 60
      failures.delete(peer)
      return false
    },
    async reject(peer: string) {
      rejected.add(1, { protocol })
      if (runtime.cluster) {
        await control()`insert into lb_control.failures as f values(${digest(protocol + ':' + peer)},now(),1)
          on conflict(peer) do update set attempts=case when f.started<=now()-interval '1 minute' then 1 else f.attempts+1 end,
          started=case when f.started<=now()-interval '1 minute' then now() else f.started end`
        return
      }
      const bucket = failures.get(peer) ?? { start: Date.now(), count: 0 }
      if (!bucket.count && failures.size >= 4096) failures.delete(failures.keys().next().value ?? '')
      bucket.count++
      failures.set(peer, bucket)
    },
  }
}
const enabled = async () => !(await db.execute(sql`select 1 from sync_policy where not enabled`)).length
function fresh(at?: number) {
  if (!at || Date.now() - at > 600000 || principal().credential)
    throw new Problem('Sign in again to authorize device access. Use your usual sign-in method.', 403)
}
function issued(row: unknown, token: string) {
  const result = connectionInfo.parse(row)
  if (result.protocol === 'exchange')
    return { ...result, url: origin + '/Microsoft-Server-ActiveSync', password: token }
  if (isMail(result.protocol))
    return {
      ...result,
      url: `imaps://${new URL(origin).hostname}:${process.env['LIFEBASE_IMAP_PORT']}`,
      password: token,
    }
  return result.protocol === 'subscription'
    ? { ...result, url: origin + '/calendar/' + token + '.ics' }
    : { ...result, url: origin + '/dav/', password: token }
}
app.openapi(
  route('syncDevices', 'Sync', 'List my devices and workspace policy', 'owner', {
    method: 'get',
    path: path + '/devices',
    responses: ok(devices),
  }),
  async (c) =>
    c.json(
      devices.parse({
        enabled: await enabled(),
        server: origin,
        notes: notesEnabled,
        pushKey: vapid?.publicKey ?? null,
        devices: await db.execute(sql`select id,label,suspended from sync_devices order by label,id`),
      }),
      200,
    ),
)

app.openapi(
  route('pushPreferences', 'Sync', 'Set reminder delivery for this browser', 'owner', {
    method: 'post',
    path: path + '/push',
    request: body(pushCommand),
    responses: ok(success),
  }),
  async (c) => {
    const input = c.req.valid('json')
    if (input.action === 'unsubscribe')
      await db.execute(sql`delete from push_targets where endpoint=${input.endpoint}`)
    else {
      fresh(c.var.verifiedAt)
      if (!vapid || !(await enabled())) throw new Problem('Push is disabled', 403)
      await db.execute(sql`insert into push_targets(endpoint,keys,include_native) values(${input.endpoint},${JSON.stringify(input.keys)}::jsonb,${input.includeNative})
      on conflict(endpoint) do update set keys=excluded.keys,include_native=excluded.include_native`)
    }
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('manageSync', 'Sync', 'Manage devices and rotate app passwords', 'owner', {
    method: 'post',
    path: path + '/devices',
    request: body(syncCommand),
    responses: ok(syncResult),
  }),
  async (c) => {
    const input = c.req.valid('json')
    const success = { ok: true as const }
    if (input.action === 'preview' || input.action === 'mappings') {
      fresh(c.var.verifiedAt)
      if (!(await enabled())) throw new Problem('Device synchronization disabled', 403)
      if (input.action === 'preview') {
        const [p] = await resolveMappings([{ ...input.mapping, paused: false }])
        if (!p) throw unavailable()
        const { versions, skipped, titles } = await members(p, true)
        return c.json({ ...success, preview: { count: versions.size, skipped, titles } }, 200)
      }
      await replaceMappings(input.id, input.revision, input.mappings)
      return c.json(success, 200)
    }
    if (input.action === 'pair' || input.action === 'redeem') {
      fresh(c.var.verifiedAt)
      if (!(await enabled())) throw new Problem('Device synchronization disabled', 403)
      const token = randomBytes(32).toString('base64url')
      const [row] = await db.execute(
        input.action === 'pair'
          ? sql`update sync_connections set pairing=${digest(token)},pair_until=now()+interval '2 minutes' where id=${input.id} and device in (select id from sync_devices where not suspended) and not suspended and (expires is null or expires>now()) returning id`
          : sql`update sync_connections set pairing=null,pair_until=null,digest=${digest(token)} where pairing=${digest(input.code)} and pair_until>clock_timestamp()
          and not suspended and (expires is null or expires>clock_timestamp()) and device in (select id from sync_devices where not suspended) returning ${list}`,
      )
      if (!row) throw new Problem('Pairing unavailable or expired', 404)
      if (input.action === 'pair') return c.json({ ...success, pairing: token }, 200)
      const item = connectionInfo.parse(row)
      await validateConnection(item)
      return c.json({ ...success, issued: issued(row, token) }, 200)
    }
    if (input.action === 'policy') {
      if (!administrator() || principal().policy)
        throw new Problem('Workspace administrator required', 403)
      if (input.enabled) fresh(c.var.verifiedAt)
      await db.execute(
        sql`insert into sync_policy(enabled) values(${input.enabled}) on conflict(tenant) do update set enabled=excluded.enabled`,
      )
    } else {
      const { id } = input
      if (
        input.action === 'rotate' ||
        ((input.action === 'pauseDevice' || input.action === 'pause') && !input.suspended)
      ) {
        fresh(c.var.verifiedAt)
        if (!(await enabled())) throw new Problem('Device synchronization disabled', 403)
      }
      const token = randomBytes(32).toString('base64url')
      // The RLS policy admits only credentials belonging to this member in this workspace.
      const [row] = await db.execute(
        input.action === 'rename'
          ? sql`update sync_devices set label=${input.label} where id=${id} returning id`
          : input.action === 'revokeDevice'
            ? sql`delete from sync_devices where id=${id} returning id`
            : input.action === 'pauseDevice'
              ? sql`update sync_devices set suspended=${input.suspended} where id=${id} returning id`
              : input.action === 'pause'
                ? sql`update sync_connections set suspended=${input.suspended},pairing=null where id=${id} returning id`
                : input.action === 'readOnly'
                  ? sql`update sync_connections set write=false,mapping_revision=mapping_revision+1 where id=${id} returning id`
                  : sql`update sync_connections set pairing=null,digest=${digest(token)},used=null,last_success=null,failure=null where id=${id} and (expires is null or expires>now()) returning ${list}`,
      )
      if (!row) throw new Problem('Device or connection unavailable', 404)
      if (input.action === 'pauseDevice' && input.suspended)
        await db.execute(
          sql`update sync_connections set pairing=null,pair_until=null where device=${id}`,
        )
      if (input.action === 'rotate') {
        const item = connectionInfo.parse(row)
        await validateConnection(item)
        return c.json({ ...success, issued: issued(row, token) }, 200)
      }
    }
    return c.json(success, 200)
  },
)
export function protocol(d: Definition) {
  if (d.module?.id === 'contacts' && d.module.source === 'people') return 'carddav'
  if (d.module?.id === 'calendar' && d.module.source === 'meetings') return 'caldav'
  return undefined
}
export async function exchangeCollections(services: ExchangeService[]) {
  const objects = await definitions()
  return services.map((grant) => {
    const d = objects.find((x) => x.slug === grant.kind)
    if (!d?.enabled || exchangeKind(d) !== grant.service)
      throw new Problem('Incompatible Exchange collection', 409)
    if (
      !globalPermission('records.export') ||
      !canReadAllFields(d.slug) ||
      !permits('schema.read', d.slug)
    )
      throw new Problem('Full collection read and export permissions required', 403)
    return { ...grant, d }
  })
}
type Validated = SyncDefinition & { folders?: Collection[] }
async function validateConnection(item: z.infer<typeof connectionInfo>): Promise<Validated> {
  if (item.mappings) {
    const projections = await resolveMappings(item.mappings, item.protocol)
    const first = projections[0]
    if (!first) throw unavailable()
    if (item.protocol === 'exchange') return { ...first.d, folders: exchangeFolders(projections) }
    return transportDefinition(first)
  }
  if (item.protocol !== 'exchange')
    return collection(item.kind, item.protocol, item.mapping, item.folder)
  const folders = await exchangeCollections(item.services ?? [])
  const first = folders[0]
  if (!first) throw unavailable()
  return { ...first.d, folders }
}
async function collection(
  kind: string,
  method?: SyncProtocol,
  mapping?: TaskFields | null,
  folder?: string | null,
): Promise<SyncDefinition> {
  const d = (await definitions()).find((x) => x.slug === kind)
  const tasks = method === 'reminders'
  const mail = method && isMail(method)
  const special = tasks || method === 'personal' || mail
  if (
    !d?.enabled ||
    (!special &&
      (!protocol(d) || (method && protocol(d) !== (method === 'subscription' ? 'caldav' : method))))
  )
    throw new Problem('Install the matching module first', 409)
  if (
    !globalPermission('records.export') ||
    !canReadAllFields(kind) ||
    !permits('schema.read', kind) ||
    (method === 'subscription' && (!writer() || !permits('sharing.links', kind))) ||
    (!special && protocol(d) === 'carddav' && !permits('files.read', kind))
  )
    throw new Problem('Full collection read and export permissions required', 403)
  if (!special) return d
  if (folder != null && !hierarchyEnabled(d)) throw new Problem('Hierarchy is disabled', 409)
  if (mail) {
    if (!notesEnabled || protocol(d) || d.module?.id === 'finance')
      throw new Problem('Notes gateway unavailable', 409)
    return d
  }
  if (method === 'personal')
    return { ...d, todo: { personal: true, origin, folder }, label: `${d.label} · Personal reminders` }
  if (d.module?.id === 'finance' || protocol(d)) throw new Problem('Choose a task-compatible object')
  const fields = mapping ?? suggestedTasks(d)
  if (!fields) throw new Problem('Map a completion field')
  const get = (k: string) => d.fields.find((f) => f.key === k)
  const status = get(fields.status)
  const priority = fields.priority && get(fields.priority)
  const names = [
    fields.status,
    fields.due,
    fields.time,
    fields.zone,
    fields.priority,
    fields.repeat,
  ].filter((k): k is string => !!k)
  if (
    new Set(names).size !== names.length ||
    !status ||
    (status.type !== 'checkbox' &&
      (!['select', 'status'].includes(status.type) ||
        ![fields.open, fields.done].every((s) => status.options.includes(s)))) ||
    (fields.due && get(fields.due)?.type !== 'date') ||
    (fields.time && get(fields.time)?.type !== 'time') ||
    (fields.zone && get(fields.zone)?.type !== 'timezone') ||
    (fields.priority &&
      (!priority ||
        priority.type !== 'select' ||
        !['High', 'Medium', 'Low'].every((v) => priority.options.includes(v)))) ||
    (fields.repeat &&
      (fields.repeat !== 'repeat' ||
        kind !== 'tasks' ||
        fields.status !== 'status' ||
        fields.done !== 'Done' ||
        fields.due !== 'due' ||
        !get(fields.repeat)))
  )
    throw new Problem('Incompatible reminder fields', 409)
  return { ...d, todo: { personal: false, fields, origin, folder }, label: folder || d.label }
}
app.openapi(
  route('syncConnections', 'Sync', 'List my devices and calendar subscriptions', 'owner', {
    method: 'get',
    path,
    responses: ok(z.array(connectionInfo)),
  }),
  async (c) =>
    c.json(
      z
        .array(connectionInfo)
        .parse(await db.execute(sql`select ${list},${progress} from sync_connections order by label`)),
      200,
    ),
)
app.openapi(
  route('issueConnection', 'Sync', 'Issue a scoped app password or subscription link', 'owner', {
    method: 'post',
    path,
    request: body(connectionInput),
    responses: ok(issuedConnection),
  }),
  async (c) => {
    const { label, protocol: method, kind, write, expires } = c.req.valid('json')
    fresh(c.var.verifiedAt)
    if (!(await enabled())) throw new Problem('Device synchronization disabled', 403)
    const input = c.req.valid('json')
    const mapped = input.mappings ? await mappingGrant(input.mappings, method) : undefined
    const exchange = input.services ? await exchangeCollections(input.services) : undefined
    const d: SyncDefinition | undefined = mapped
      ? undefined
      : (exchange?.[0]?.d ?? (await collection(kind, method, input.mapping, input.folder)))
    if (
      (input.mapping && method !== 'reminders') ||
      (input.folder != null && !d?.todo && !isMail(method))
    )
      throw new Problem('Invalid mapping')
    const mapping = d?.todo?.fields ?? null
    const trash =
      write && method !== 'personal' && (input.trash ?? (method !== 'reminders' && !isMail(method)))
    if (expires && Date.parse(expires) <= Date.now()) throw new Problem('Choose a future expiration')
    if (write && (!writer() || rule(kind)?.writeFields || !permits('records.update', kind)))
      throw new Problem('Full edit access required', 403)
    const allowed = [
      'records.read',
      'schema.read',
      ...(method === 'carddav' ? ['files.read'] : []),
      ...(method === 'subscription' ? ['sharing.links'] : []),
      ...(write && method !== 'personal'
        ? [
            'records.create',
            ...(method === 'capture' ? [] : ['records.update']),
            ...(trash ? ['records.archive'] : []),
            ...(method === 'carddav' ? ['files.upload'] : []),
          ]
        : []),
    ]
    const grants = exchange?.map((service) => {
      const allow = ['records.read', 'schema.read']
      if (service.write) {
        if (
          !writer() ||
          rule(service.kind)?.writeFields ||
          !permits('records.update', service.kind) ||
          !permits('records.create', service.kind) ||
          (service.trash && !permits('records.archive', service.kind))
        )
          throw new Problem('Full edit access required', 403)
        allow.push('records.create', 'records.update')
        if (service.trash) allow.push('records.archive')
      }
      return { kind: service.kind, allow }
    })
    const restrictions =
      mapped ??
      (await freeze(
        credentialOptions.parse({
          policy: { global: ['records.export'], objects: grants ?? [{ kind, allow: allowed }] },
          rate: 600,
        }),
      ))
    const token = randomBytes(32).toString('base64url')
    let device = c.req.valid('json').device
    if (method === 'subscription') device = undefined
    else if (device) {
      if (
        !(
          await db.execute(
            sql`select id from sync_devices where id=${device} and not suspended for share`,
          )
        ).length
      )
        throw new Problem('Device unavailable', 404)
    } else {
      const [created] = await db.execute(
        sql`insert into sync_devices(label) values(${label}) returning id`,
      )
      device = z.uuid().parse(created?.['id'])
    }
    if (method === 'exchange' && device)
      await checkWriters(
        device,
        input.mappings?.filter(writable).map((m) => m.kind) ??
          input.services?.filter((s) => s.write).map((s) => s.kind) ??
          [],
      )
    // The sentinel prevents an older DAV/IMAP replica from serving an
    // unprojected collection during an upgrade.
    const storedKind = mapped && method !== 'exchange' ? '@' + kind : kind
    const [row] =
      await db.execute(sql`insert into sync_connections(label,protocol,kind,write,digest,restrictions,expires,device,mapping,folder,trash,services)
    values(${label},${method},${storedKind},${input.mappings?.some(writable) ?? exchange?.some((x) => x.write) ?? write},${digest(token)},${JSON.stringify(restrictions)}::jsonb,${expires ?? null},${device ?? null},${mapping ? JSON.stringify(mapping) : null}::jsonb,${input.folder ?? null},${trash},${input.services ? JSON.stringify(input.services) : null}::jsonb) returning ${list}`)
    if (input.mappings) {
      const id = z.uuid().parse(row?.['id'])
      await storeMappings(id, input.mappings)
      const [saved] = await db.execute(sql`select ${list} from sync_connections where id=${id}`)
      return c.json(issued(saved, token), 200)
    }
    return c.json(issued(row, token), 200)
  },
)
app.openapi(
  route('revokeConnection', 'Sync', 'Revoke a device or subscription', 'owner', {
    method: 'delete',
    path: path + '/{id}',
    request: { params },
    responses: ok(success),
  }),
  async (c) => {
    await db.execute(sql`delete from sync_connections where id=${c.req.valid('param').id}`)
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('exportCollection', 'Sync', 'Export a calendar or address book with photos', 'owner', {
    method: 'get',
    path: path + '/export/{kind}',
    request: { params: collectionExport },
    responses: ok(exchangeFile),
  }),
  async (c) => {
    const d = await collection(c.req.valid('param').kind)
    return c.json(
      {
        format: protocol(d) === 'caldav' ? ('ics' as const) : ('vcf' as const),
        text: await exportData(d),
      },
      200,
    )
  },
)

const operations = meter.createCounter('lifebase.device.operations')
const elapsed = duration('lifebase.device.duration')
const active = sql`not suspended and (expires is null or expires>clock_timestamp())
  and (device is null or exists(select from sync_devices d where d.id=sync_connections.device and not d.suspended))
  and not exists(select from sync_policy p where p.tenant=sync_connections.tenant and not p.enabled)`
export async function connected<T>(
  token: string,
  user: string | undefined,
  operation: string,
  work: (d: Validated, connection: z.infer<typeof connectionInfo>) => Promise<T>,
  channel: 'dav' | 'imap' | 'exchange' = 'dav',
) {
  if (!/^[\w-]{43}$/.test(token)) throw unavailable()
  const hash = digest(token)
  const [row] = await rootDB.execute<{
    principal: string
    tenant: string
    restrictions: unknown
  }>(sql`select ${list},principal,tenant,restrictions from sync_connections
    where digest=${hash} and ${active}`)
  if (!row) throw unavailable()
  const device = connectionInfo.parse(row)
  if (isMail(device.protocol) !== (channel === 'imap')) throw unavailable()
  if ((device.protocol === 'exchange') !== (channel === 'exchange')) throw unavailable()
  const expectedUser = device.protocol === 'exchange' ? exchangeAddress(device.id, origin) : device.id
  if (device.protocol === 'subscription' ? user !== undefined : expectedUser !== user)
    throw unavailable()
  const current = await member(row.principal, row.tenant)
  const p = await authorize(
    { ...current, credential: device.id, restrictions: row.restrictions },
    'rest',
  )
  let decision = 'denied'
  let status = 500
  const start = performance.now()
  try {
    const result = await scoped(p, async () => {
      const d = await validateConnection(device)
      if (device.mapping) {
        const [meta] = await db.execute(sql`select field_ids from object_types where slug=${d.slug}`)
        const fields = z.record(z.string(), z.uuid()).parse(meta?.['field_ids'])
        const bound = z
          .object({
            ceilings: z.array(
              z.object({
                identities: z.array(
                  z.object({ slug: z.string(), fields: z.record(z.string(), z.uuid()) }),
                ),
              }),
            ),
          })
          .parse(row.restrictions)
        const before = bound.ceilings[0]?.identities.find((x) => x.slug === d.slug)?.fields
        for (const [k, v] of Object.entries(device.mapping))
          if (v && k !== 'done' && k !== 'open' && (!fields[v] || before?.[v] !== fields[v]))
            throw new Problem('Remap replaced reminder fields', 409)
      }
      const result = await work(d, {
        ...device,
        write:
          device.write &&
          writer() &&
          (device.protocol === 'exchange' ||
            (!rule(d.slug)?.writeFields &&
              (device.protocol === 'capture'
                ? permits('records.create', d.slug)
                : device.protocol === 'personal' || permits('records.update', d.slug)))),
      })
      status = result instanceof Response ? result.status : 200
      if (
        !(
          await rootDB.execute(
            sql`update sync_connections set used=now(),failure=${status >= 400 ? status : null},
            last_success=case when ${status}::int<400 then now() else last_success end
            where id=${device.id} and digest=${hash} and write=${device.write} and mapping_revision=${device.revision} and ${active} returning id`,
          )
        ).length
      )
        throw unavailable()
      return result
    })
    if (status < 400) decision = 'allowed'
    return result
  } catch (error) {
    status = error instanceof Problem ? error.status : error instanceof z.ZodError ? 400 : 500
    await rootDB.execute(
      sql`update sync_connections set failure=${status},used=now() where id=${device.id} and digest=${hash} and ${active}`,
    )
    throw error
  } finally {
    const verb = [
      'GET',
      'HEAD',
      'PROPFIND',
      'REPORT',
      'PUT',
      'DELETE',
      'LOGIN',
      'SELECT',
      'FETCH',
      'APPEND',
      'STORE',
      'EXPUNGE',
      'Sync',
      'FolderSync',
      'GetItemEstimate',
      'Autodiscover',
      'Settings',
      'Provision',
      'OPTIONS',
    ].includes(operation)
      ? operation
      : 'other'
    const outcome =
      status === 409 || status === 412
        ? 'conflict'
        : status >= 500
          ? 'failure'
          : status >= 400
            ? 'rejected'
            : 'success'
    const tags = {
      protocol: device.protocol,
      operation: verb,
      direction: ['PUT', 'DELETE', 'STORE', 'EXPUNGE', 'APPEND'].includes(verb) ? 'upload' : 'download',
      outcome,
    }
    operations.add(1, tags)
    elapsed.record((performance.now() - start) / 1000, tags)
    await rootDB.execute(sql`insert into audit_events(tenant,actor,credential,operation,resource,decision,request)
    values(${p.tenant},${p.id},${device.id},${device.protocol + '.' + verb},${device.kind},${decision},${crypto.randomUUID()})`)
  }
}
