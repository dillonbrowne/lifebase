import { randomBytes } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { app, base, route, body, ok, success, params } from './http'
import { origin, digest } from './identity'
import { db, principal, rootDB, scoped } from '../../packages/db'
import { definitions } from '../../packages/db/repository'
import { member, writer } from '../../packages/permissions'
import {
  authorize,
  canReadAllFields,
  freeze,
  globalPermission,
  permits,
  rule,
} from '../../packages/permissions/policy'
import { Problem } from '../../packages/core/service'
import { credentialOptions } from '../../packages/contracts/permissions'
import {
  connectionInput,
  connectionInfo,
  issuedConnection,
  collectionExport,
  exchangeFile,
  type SyncProtocol,
} from '../../packages/contracts/sync'
import { exportData } from '../../packages/core/dav'
import type { Definition } from '../../packages/contracts'

const list = sql`id,label,protocol,kind,write,expires::text,used::text`
const path = base + '/sync'
const unavailable = () => new Problem('Connection unavailable', 401)
export function protocol(d: Definition) {
  if (d.module?.id === 'contacts' && d.module.source === 'people') return 'carddav'
  if (d.module?.id === 'calendar' && d.module.source === 'meetings') return 'caldav'
  return undefined
}
async function collection(kind: string, method?: SyncProtocol) {
  const d = (await definitions()).find((x) => x.slug === kind)
  if (
    !d?.enabled ||
    !protocol(d) ||
    (method && protocol(d) !== (method === 'subscription' ? 'caldav' : method))
  )
    throw new Problem('Install the matching module first', 409)
  if (
    !globalPermission('records.export') ||
    !canReadAllFields(kind) ||
    !permits('schema.read', kind) ||
    (method === 'subscription' && (!writer() || !permits('sharing.links', kind))) ||
    (protocol(d) === 'carddav' && !permits('files.read', kind))
  )
    throw new Problem('Full collection read and export permissions required', 403)
  return d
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
        .parse(await db.execute(sql`select ${list} from sync_connections order by label`)),
      200,
    ),
)
app.openapi(
  route(
    'issueConnection',
    'Sync',
    'Issue a single-collection app password or subscription link',
    'owner',
    {
      method: 'post',
      path,
      request: body(connectionInput),
      responses: ok(issuedConnection),
    },
  ),
  async (c) => {
    const { label, protocol: method, kind, write, expires } = c.req.valid('json')
    if (principal().credential) throw unavailable()
    await collection(kind, method)
    if (expires && Date.parse(expires) <= Date.now()) throw new Problem('Choose a future expiration')
    if (write && (!writer() || rule(kind)?.writeFields || !permits('records.update', kind)))
      throw new Problem('Full edit access required', 403)
    const allowed = [
      'records.read',
      'schema.read',
      ...(method === 'carddav' ? ['files.read'] : []),
      ...(method === 'subscription' ? ['sharing.links'] : []),
      ...(write
        ? [
            'records.create',
            'records.update',
            'records.archive',
            ...(method === 'carddav' ? ['files.upload'] : []),
          ]
        : []),
    ]
    const restrictions = await freeze(
      credentialOptions.parse({
        policy: { global: ['records.export'], objects: [{ kind, allow: allowed }] },
        rate: 600,
      }),
    )
    const token = randomBytes(32).toString('base64url')
    const [row] =
      await db.execute(sql`insert into sync_connections(label,protocol,kind,write,digest,restrictions,expires)
    values(${label},${method},${kind},${write},${digest(token)},${JSON.stringify(restrictions)}::jsonb,${expires ?? null}) returning ${list}`)
    const result = connectionInfo.parse(row)
    return c.json(
      {
        ...result,
        ...(method === 'subscription'
          ? { url: origin + '/calendar/' + token + '.ics' }
          : { url: origin + '/dav/', password: token }),
      },
      200,
    )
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

export async function connected<T>(
  token: string,
  user: string | undefined,
  operation: string,
  work: (d: Definition, connection: z.infer<typeof connectionInfo>) => Promise<T>,
) {
  if (!/^[\w-]{43}$/.test(token)) throw unavailable()
  const hash = digest(token)
  const [row] = await rootDB.execute<{
    principal: string
    tenant: string
    restrictions: unknown
  }>(sql`select ${list},principal,tenant,restrictions from sync_connections
    where digest=${hash} and (expires is null or expires>now())`)
  if (!row) throw unavailable()
  const device = connectionInfo.parse(row)
  if (device.protocol === 'subscription' ? user !== undefined : device.id !== user) throw unavailable()
  const current = await member(row.principal, row.tenant)
  const p = await authorize(
    { ...current, credential: device.id, restrictions: row.restrictions },
    'rest',
  )
  let decision = 'denied'
  try {
    const result = await scoped(p, async () => {
      const d = await collection(device.kind, device.protocol)
      const result = await work(d, {
        ...device,
        write:
          device.write && writer() && !rule(d.slug)?.writeFields && permits('records.update', d.slug),
      })
      if (
        !(
          await rootDB.execute(
            sql`update sync_connections set used=now() where id=${device.id} and digest=${hash} and (expires is null or expires>now()) returning id`,
          )
        ).length
      )
        throw unavailable()
      return result
    })
    decision = 'allowed'
    return result
  } finally {
    await rootDB.execute(sql`insert into audit_events(tenant,actor,credential,operation,resource,decision,request)
    values(${p.tenant},${p.id},${device.id},${device.protocol + '.' + operation},${device.kind},${decision},${crypto.randomUUID()})`)
  }
}
