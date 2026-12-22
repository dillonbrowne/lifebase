import assert from 'node:assert/strict'
import { isolated } from './isolated.mjs'
import { library, moduleFor } from '../packages/module-sdk/library.ts'
import { child, field, node as n, tag as t, encode, decode } from '../packages/core/exchange/wbxml.ts'
import { exchangeAddress } from '../packages/contracts/sync.ts'
import { object, property } from '../packages/module-sdk/index.ts'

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
    await api('modules', moduleFor(kit, (await api('workspace')).objects))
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
  let address = exchangeAddress(account.id, origin)
  let client = 'IPHONE01'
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
        : account.url + `?Cmd=${cmd}&DeviceId=${client}&DeviceType=iPhone`,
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
  const { slug: kind } = await api(
    'objects',
    object('Excursions', 'Trip', 'Box', '#33866e', [
      property('Departure', 'date'),
      property('Destination'),
      property('Instructions'),
      property('Packed', 'checkbox'),
      property('Stage', 'status', ['Open', 'Waiting', 'Finished']),
      property('Private details'),
      property('Mobile', 'phone'),
    ]),
  )
  const data = {
    departure: '2027-05-01',
    destination: 'Paris',
    instructions: 'Bring passport',
    packed: false,
    stage: 'Waiting',
    private_details: 'Hidden',
    mobile: '5551234',
  }
  const trip = await api('records', { kind, title: 'Spring', body: 'Confidential', data })
  await api('records', { kind, title: 'Undated', data: { stage: 'Open' } })
  const filters = [{ field: 'stage', op: 'is not', value: 'Finished' }]
  const view = {
    kind,
    id: crypto.randomUUID(),
    label: 'Upcoming',
    layout: 'Table',
    filters,
    sort: '',
    group: '',
    desc: false,
  }
  await api('views', view, 'PUT')
  const notes = {
    service: 'Notes',
    kind,
    name: 'Itineraries',
    fields: { body: 'instructions' },
    summary: ['destination'],
    link: true,
  }
  const calendar = {
    service: 'Calendar',
    kind,
    name: 'Travel',
    fields: { date: 'departure', location: 'destination' },
    view: view.id,
    filters,
  }
  const tasks = {
    service: 'Tasks',
    kind,
    name: 'Packing',
    fields: { status: 'stage', due: 'departure' },
    done: 'Finished',
    open: 'Open',
    update: true,
  }
  const contacts = { service: 'Contacts', kind, name: 'Guides', fields: { phone: 'mobile' } }
  const custom = [
    notes,
    calendar,
    tasks,
    contacts,
    ...[notes, calendar, tasks, contacts].map((x) => ({ ...x, name: x.name + ' 2', update: false })),
  ]
  const issue = (mappings) => ({ label: 'Custom', protocol: 'exchange', kind, mappings })
  await api('sync', issue([{ ...notes, update: true }]), 'POST', 409)
  await api('sync', issue([{ ...calendar, fields: { date: 'packed' } }]), 'POST', 409)
  await api('sync', issue([{ ...calendar, filters: [] }]), 'POST', 409)
  const { preview } = await manage({ action: 'preview', mapping: calendar })
  assert.deepEqual(preview, { count: 1, skipped: 1, titles: ['Spring'] })
  account = await api('sync', issue(custom))
  await api('sync', { ...issue([tasks]), device: account.device }, 'POST', 409)
  address = exchangeAddress(account.id, origin)
  const folders = async (key) => send('FolderSync', n(t.FolderSync, [n(t.FolderKey, key)]))
  const initial = await folders(0)
  const found = child(initial, t.Changes).children.slice(1)
  assert.deepEqual(
    found.map((f) => field(f, t.FolderType)),
    ['10', '8', '7', '9', '17', '13', '15', '14'],
  )
  const ids = found.map((f) => field(f, t.FolderId))
  assert.equal(new Set(ids).size, 8)
  const [itinerary, travel, packing, guides] = ids
  const fetchPage = async (id) => sync(id, next(await sync(id, 0)))
  const item = (page) =>
    child(
      child(page, t.Commands).children.find((c) => field(c, t.ServerId) === trip.id),
      t.ApplicationData,
    )
  const rendered = await fetchPage(itinerary)
  const content = field(child(item(rendered), t.Body), t.Data)
  assert.match(content, /Bring passport.*\n\nDestination: Paris/)
  assert.match(content, /\/#\/page\//)
  assert.doesNotMatch(content, /Hidden|Confidential/)
  assert.equal(field(item(await fetchPage(guides)), t.Mobile), '5551234')
  const events = await fetchPage(travel)
  const progress = (await api('sync')).find((c) => c.id === account.id).progress
  assert.equal(progress.find((p) => p.folderId === travel).records, 1)
  assert.equal(field(item(events), t.Start), '20270501T000000Z')
  const list = await fetchPage(packing)
  const deny = await sync(packing, next(list), [add('forbidden', [n(t.TaskSubject, 'No')])])
  assert.equal(field(response(deny), t.Status), '5')
  const edit = await sync(packing, next(deny), [
    change(trip.id, [n(t.Complete, 0), n(t.TaskSubject, 'Spring tour')]),
  ])
  assert.equal((await api('records/' + trip.id)).data.stage, 'Waiting')
  const finish = await sync(packing, next(edit), [change(trip.id, [n(t.Complete, 1)])])
  assert.equal(field(finish, t.Status), '1')
  const changed = await api('records/' + trip.id)
  assert.deepEqual(changed.data, { ...data, stage: 'Finished' })
  assert.equal(changed.body, 'Confidential')
  const left = await sync(travel, next(events))
  assert.equal(field(child(child(left, t.Commands), t.Delete), t.ServerId), trip.id)
  await sync(packing, next(finish), [change(trip.id, [n(t.Complete, 0)])])
  assert.equal((await api('records/' + trip.id)).data.stage, 'Open')
  assert.equal(
    field(child(child(await sync(travel, next(left)), t.Commands), t.Add), t.ServerId),
    trip.id,
  )
  client = 'IPHONE02'
  assert.equal(field(await sync(itinerary, next(rendered)), t.Status), '3')
  await fetchPage(itinerary)
  client = 'IPHONE01'
  const rename = {
    action: 'mappings',
    id: account.id,
    revision: 0,
    mappings: account.mappings.map((m, i) => (i ? m : { ...m, name: 'Travel notes' })),
  }
  await manage(rename)
  await api('sync/devices', rename, 'POST', 409)
  const renamed = await folders(field(initial, t.FolderKey))
  assert.equal(field(child(child(renamed, t.Changes), t.FolderUpdate), t.FolderId), itinerary)
  const continuing = await sync(itinerary, next(rendered))
  assert.equal(field(continuing, t.Status), '1')
  const updated = rename.mappings
    .slice(0, -1)
    .map((m, i) => (i === 0 ? { ...m, fields: {} } : i === 1 ? { ...m, paused: true } : m))
  await manage({ ...rename, revision: 1, mappings: updated })
  assert.equal(field(await sync(itinerary, next(continuing)), t.Status), '3')
  assert.equal(field(await sync(travel, 0), t.Status), '12')
  const removed = child(await folders(field(renamed, t.FolderKey)), t.Changes)
  assert.deepEqual(
    removed.children
      .filter((x) => x.id === t.FolderDelete)
      .map((x) => field(x, t.FolderId))
      .sort(),
    [travel, ids[7]].sort(),
  )
  assert.equal((await api('records/' + trip.id)).trashed, false)
  await api('sync/devices', { ...rename, revision: 2 }, 'POST', 409)
  await manage({ ...rename, revision: 2, mappings: rename.mappings.slice(0, -1) })
  for (const [protocol, m, path, marker] of [
    ['caldav', calendar, `calendars/${kind}`, /LOCATION:Paris/],
    ['carddav', contacts, `addressbooks/${kind}`, /5551234/],
    ['reminders', { ...tasks, update: false }, 'calendars', /BEGIN:VTODO/],
    ['subscription', calendar, null, /SUMMARY:Spring tour/],
  ]) {
    const grant = await api('sync', { ...issue([m]), protocol })
    const headers = { authorization: auth(grant, grant.id) }
    const url = path
      ? grant.url + path + '/' + (protocol === 'reminders' ? grant.id + '/' : '')
      : grant.url
    const result = await fetch(url, { headers })
    assert.equal(result.status, 200, protocol)
    const text = await result.text()
    assert.match(text, marker)
    assert.doesNotMatch(text, /Hidden|Confidential/)
    if (path) assert.equal((await fetch(url + 'test.ics', { headers, method: 'PUT' })).status, 403)
    await api('sync/' + grant.id, undefined, 'DELETE')
  }
  await api('views/' + view.id, undefined, 'DELETE')
  await send('OPTIONS', undefined, 409)
  const capture = {
    ...rename.mappings[0],
    link: false,
    summary: [],
    create: true,
    trash: true,
    filters: [{ field: 'title', op: 'is', value: 'Tokyo' }],
  }
  await manage({ ...rename, revision: 3, mappings: [capture] })
  const empty = await fetchPage(itinerary)
  assert.equal(child(empty, t.Commands), undefined)
  const rejected = await sync(itinerary, next(empty), [add('filtered', [n(t.NoteSubject, 'Vienna')])])
  assert.equal(field(response(rejected), t.Status), '6')
  const append = [add('trip', [n(t.NoteSubject, 'Tokyo'), body('Check in')])]
  const added = await sync(itinerary, next(rejected), append)
  assert.deepEqual(await sync(itinerary, next(rejected), append), added)
  const tokyo = field(response(added), t.ServerId)
  const trips = (await api('workspace')).records.filter((r) => r.kind === kind)
  assert.equal(trips.filter((r) => r.title === 'Tokyo').length, 1)
  assert.equal(
    trips.some((r) => r.title === 'Vienna'),
    false,
  )
  assert.equal(trips.find((r) => r.id === tokyo).data.instructions, 'Check in')
  const noEdit = await sync(itinerary, next(added), [change(tokyo, [n(t.NoteSubject, 'Other')])])
  assert.equal(field(response(noEdit), t.Status), '5')
  await manage({ ...rename, revision: 4, mappings: [{ ...capture, update: true }] })
  const editable = await fetchPage(itinerary)
  const cleared = await sync(itinerary, next(editable), [change(tokyo, [body('')])])
  assert.equal(child(cleared, t.Responses), undefined)
  assert.equal((await api('records/' + tokyo)).data.instructions, undefined)
  await sync(itinerary, next(cleared), [remove(tokyo)])
  assert.equal((await api('records/' + tokyo)).trashed, true)
  assert.equal((await api('records/' + trip.id)).trashed, false)
  await sql`update object_types set field_ids=jsonb_set(field_ids,'{instructions}',to_jsonb(gen_random_uuid())) where slug=${kind}`
  await send('OPTIONS', undefined, 409)
  await api('sync/' + account.id, undefined, 'DELETE')
  const large = {
    service: 'Notes',
    kind,
    name: 'Large',
    fields: { body: '$body' },
    filters: [{ field: 'title', op: 'is', value: 'Large' }],
  }
  await api('records', { kind, title: 'Large', body: 'x'.repeat(2_050_000) })
  account = await api('sync', issue([large, { ...large, name: 'Also large' }]))
  address = exchangeAddress(account.id, origin)
  const batch = async (keys) =>
    child(
      await send(
        'Sync',
        n(t.Sync, [
          n(
            t.Collections,
            account.mappings.map((m, i) =>
              n(t.Collection, [n(t.Key, keys[i]), n(t.CollectionId, m.folderId)]),
            ),
          ),
        ]),
      ),
      t.Collections,
    ).children
  const initialKeys = (await batch([0, 0])).map(next)
  const firstBatch = await batch(initialKeys)
  assert.equal(child(firstBatch[0], t.Commands).children.length, 1)
  assert(child(firstBatch[1], t.MoreAvailable))
  assert.equal(child(firstBatch[1], t.Commands), undefined)
  const secondBatch = await batch(firstBatch.map(next))
  assert.equal(child(secondBatch[0], t.Commands), undefined)
  assert.equal(child(secondBatch[1], t.Commands).children.length, 1)
  await api('sync/' + account.id, undefined, 'DELETE')
  for (const table of ['exchange_state', 'exchange_clients', 'sync_mappings'])
    assert.equal((await sql`select * from ${sql(table)}`).length, 0)
  console.log(
    'Eight folders, saved views, projections, granular edits, hierarchy changes, client isolation, independent DAV, subscriptions and schema revocation passed',
  )
})
