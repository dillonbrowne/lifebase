import assert from 'node:assert/strict'
import { isolated } from './isolated.mjs'
import { library, suggestedBindings } from '../packages/module-sdk/library.ts'
import { child, field, node as n, tag as t, encode, decode } from '../packages/core/exchange/wbxml.ts'
import { exchangeAddress } from '../packages/contracts/sync.ts'

await isolated(async ({ origin, sql }) => {
  const login = await fetch(origin + '/api/login', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'initial-secret' }),
  })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  async function api(path, data, method = data ? 'POST' : 'GET', expected = 200) {
    const r = await fetch(origin + '/api/v1/' + path, {
      method,
      headers: { origin, cookie, 'content-type': 'application/json' },
      body: JSON.stringify(data),
    })
    const result = await r.json()
    assert.equal(r.status, expected, `${path}: ${result.error?.message}`)
    return result
  }
  for (const kit of library.filter((x) => ['calendar', 'contacts'].includes(x.id))) {
    const bindings = suggestedBindings(kit, (await api('workspace')).objects)
    await api('modules', { ...kit.manifest, package: { ...kit.manifest.package, bindings } })
  }
  const services = ['Notes', 'Tasks', 'Calendar', 'Contacts'].map((service, i) => ({
    service,
    kind: ['notes', 'tasks', 'meetings', 'people'][i],
    write: true,
    trash: !i,
  }))
  const input = { label: 'One phone', kind: 'notes', protocol: 'exchange', services }
  await api(
    'sync',
    { ...input, services: [{ ...services[0], kind: 'projects' }], kind: 'projects' },
    'POST',
    409,
  )
  let account = await api('sync', input)
  const address = exchangeAddress(account.id, origin)
  const standard = await api('sync', {
    label: 'Calendar only',
    kind: 'meetings',
    protocol: 'caldav',
    device: account.device,
  })
  const auth = (grant, user = address) =>
    'Basic ' + Buffer.from(`${user}:${grant.password}`).toString('base64')
  const send = async (cmd, body, status = 200, authorization = auth(account)) => {
    const discovery = cmd === 'Autodiscover'
    const res = await fetch(
      discovery
        ? origin + '/autodiscover/autodiscover.xml'
        : account.url + `?Cmd=${cmd}&DeviceId=IPHONE01&DeviceType=iPhone`,
      {
        method: cmd === 'OPTIONS' ? 'OPTIONS' : 'POST',
        headers: {
          authorization,
          'MS-ASProtocolVersion': '14.1',
          'Content-Type': discovery ? 'text/xml' : 'application/vnd.ms-sync.wbxml',
        },
        body: body?.children ? encode(body) : body,
      },
    )
    assert.equal(res.status, status, `${cmd} returned ${res.status}`)
    if (status !== 200 || cmd === 'OPTIONS') return res
    return discovery ? res.text() : decode(new Uint8Array(await res.arrayBuffer()))
  }
  const opts = await send('OPTIONS')
  assert.match(opts.headers.get('ms-asprotocolcommands'), /FolderSync/)
  await send('OPTIONS', undefined, 401, auth(standard, standard.id))
  assert.equal(
    (await fetch(origin + '/dav/', { method: 'PROPFIND', headers: { authorization: auth(account) } }))
      .status,
    401,
  )
  const xml = `<Autodiscover><Request><EMailAddress>${address}</EMailAddress></Request></Autodiscover>`
  assert((await send('Autodiscover', xml)).includes(account.url))
  await send('Autodiscover', xml.replace(address, 'elsewhere@example.com'), 400)
  await send('Sync', Buffer.from([3, 1, 106, 0, 69]), 400)
  const hierarchy = await send('FolderSync', n(t.FolderSync, [n(t.FolderKey, 0)]))
  assert.equal(field(child(hierarchy, t.Changes), t.Count), '4')
  assert.equal(
    field(
      child(
        await send('FolderSync', n(t.FolderSync, [n(t.FolderKey, field(hierarchy, t.FolderKey))])),
        t.Changes,
      ),
      t.Count,
    ),
    '0',
  )
  const provision = await send(
    'Provision',
    n(t.Provision, [n(t.Policies, [n(t.Policy, [n(t.PolicyType, 'MS-EAS-Provisioning-WBXML')])])]),
  )
  assert.equal(field(provision, t.PolicyStatus), '1')
  assert.equal(field(child(child(provision, t.Policies), t.Policy), t.PolicyStatus), '2')
  const info = await send('Settings', n(t.Settings, [n(t.DeviceInformation)]))
  assert.equal(field(child(info, t.DeviceInformation), t.SettingsStatus), '1')
  const sync = async (id, key, commands = [], size = 100) => {
    const root = await send(
      'Sync',
      n(t.Sync, [
        n(t.Collections, [
          n(t.Collection, [
            n(t.Key, key),
            n(t.CollectionId, id),
            n(t.WindowSize, size),
            ...(commands.length ? [n(t.Commands, commands)] : []),
          ]),
        ]),
      ]),
    )
    return child(child(root, t.Collections), t.Collection)
  }
  const next = (r) => field(r, t.Key)
  const response = (r) => child(r, t.Responses)?.children[0]
  const add = (id, fields) => n(t.Add, [n(t.ClientId, id), n(t.ApplicationData, fields)])
  const change = (id, fields) => n(t.Change, [n(t.ServerId, id), n(t.ApplicationData, fields)])
  const remove = (id) => n(t.Delete, [n(t.ServerId, id)])
  const body = (value) => n(t.Body, [n(t.BodyType, 2), n(t.Data, value)])
  const first = await sync(10, 0)
  const estimate = await send(
    'GetItemEstimate',
    n(t.GetItemEstimate, [
      n(t.EstimateCollections, [n(t.EstimateCollection, [n(t.EstimateId, 10), n(t.Key, next(first))])]),
    ]),
  )
  assert(Number(field(child(child(estimate, t.EstimateResponse), t.EstimateCollection), t.Estimate)) > 0)
  const page = await sync(10, next(first), [], 1)
  assert(child(page, t.MoreAvailable))
  assert.equal(child(page, t.Commands).children.length, 1)
  assert.equal(field(await sync(10, 'stale'), t.Status), '3')
  const commands = [add('phone-note', [n(t.NoteSubject, 'Cooking'), body('<div>Crème &amp; 糖</div>')])]
  const [created, retry] = await Promise.all([
    sync(10, next(page), commands),
    sync(10, next(page), commands),
  ])
  assert.deepEqual(created, retry)
  assert.equal(field(response(created), t.Status), '1')
  const id = field(response(created), t.ServerId)
  const note = await api('records/' + id)
  assert.equal(note.body, 'Crème & 糖')
  assert.equal((await api('workspace')).records.filter((x) => x.title === 'Cooking').length, 1)
  const edited = await sync(10, next(created), [change(id, [n(t.NoteSubject, 'Kitchen')])])
  assert.equal((await api('records/' + id)).title, 'Kitchen')
  await api('records/' + id, { title: 'Desktop', version: note.version + 1 }, 'PATCH')
  const conflict = await sync(10, next(edited), [change(id, [n(t.NoteSubject, 'Stale')])])
  assert.equal(field(response(conflict), t.Status), '7')
  assert.equal(
    field(child(child(conflict, t.Commands).children[0], t.ApplicationData), t.NoteSubject),
    'Desktop',
  )
  const archived = await sync(10, next(conflict), [remove(id)])
  assert.equal((await api('records/' + id)).trashed, true)
  const scoped = await api('sync', {
    ...input,
    services: [{ ...services[0], write: false, trash: false }],
  })
  const one = await send(
    'Sync',
    n(t.Sync, [
      n(t.Collections, [
        n(t.Collection, [n(t.Key, 0), n(t.CollectionId, 7)]),
        n(t.Collection, [n(t.Key, 0), n(t.CollectionId, 10)]),
      ]),
    ]),
    200,
    auth(scoped, exchangeAddress(scoped.id, origin)),
  )
  assert.deepEqual(
    child(one, t.Collections).children.map((item) => field(item, t.Status)),
    ['12', '1'],
  )
  await api('sync/' + scoped.id, undefined, 'DELETE')
  for (const [folder, fields, property, value] of [
    [7, [n(t.TaskSubject, 'Call'), n(t.Complete, 1)], 'status', 'Done'],
    [
      8,
      [n(t.Subject, 'Meet'), n(t.Start, '20261102T130000Z'), n(t.End, '20261102T140000Z')],
      'start',
      '13:00',
    ],
    [9, [n(t.FirstName, 'Casey'), n(t.Email, 'casey@example.org')], 'email', 'casey@example.org'],
  ]) {
    const result = await sync(folder, next(await sync(folder, 0)), [
      add('item' + Number(folder), fields),
    ])
    assert.equal(field(response(result), t.Status), '1')
    const record = field(response(result), t.ServerId)
    assert.equal((await api('records/' + record)).data[property], value)
    const denied = await sync(folder, next(result), [remove(record)])
    assert.equal(field(response(denied), t.Status), '5')
    const fresh = await sync(folder, next(await sync(folder, 0)))
    assert(child(fresh, t.Commands).children.some((x) => field(x, t.ServerId) === record))
  }
  const manage = (data) => api('sync/devices', data)
  await manage({ action: 'readOnly', id: account.id })
  const denied = await sync(10, next(archived), [add('later', [n(t.NoteSubject, 'Denied')])])
  assert.equal(field(response(denied), t.Status), '5')
  const previous = auth(account)
  account = (await manage({ action: 'rotate', id: account.id })).issued
  await send('OPTIONS', undefined, 401, previous)
  await send('OPTIONS')
  const { pairing } = await manage({ action: 'pair', id: account.id })
  account = (await manage({ action: 'redeem', code: pairing })).issued
  await api('sync/devices', { action: 'redeem', code: pairing }, 'POST', 404)
  await manage({ action: 'pause', id: account.id, suspended: true })
  await send('OPTIONS', undefined, 401)
  await manage({ action: 'pause', id: account.id, suspended: false })
  await send('OPTIONS')
  await api('sync/' + account.id, undefined, 'DELETE')
  await send('OPTIONS', undefined, 401)
  assert.equal((await sql`select * from exchange_state`).length, 0)
  assert.equal(
    (
      await fetch(origin + '/dav/', {
        method: 'PROPFIND',
        headers: { authorization: auth(standard, standard.id) },
      })
    ).status,
    207,
  )
  console.log(
    'Exchange discovery, all four collections, replay, conflicts, revocation and independent DAV passed',
  )
})
