import assert from 'node:assert/strict'
import { chromium, request } from 'playwright'
import { auditPage } from './accessibility.ts'
import { studioControls } from './studio-controls.ts'
import { XMLParser } from 'fast-xml-parser'
import ICAL from 'ical.js'
import { generateVAPIDKeys, WebPushError } from 'web-push'
import { isolated } from './isolated.mjs'
import { copyModule, object, property } from '../packages/module-sdk/index.ts'

const vapid = generateVAPIDKeys()
const pushEnv = {
  LIFEBASE_PUSH_PUBLIC: vapid.publicKey,
  LIFEBASE_PUSH_PRIVATE: vapid.privateKey,
  LIFEBASE_PUSH_SUBJECT: 'mailto:fixture@example.org',
}
await isolated(async ({ origin, sql }) => {
  const login = await fetch(origin + '/api/login', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'initial-secret' }),
  })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  async function api(path, body, method = body ? 'POST' : 'GET') {
    const res = await fetch(origin + '/api/v1/' + path, {
      method,
      headers: { origin, cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const result = await res.json()
    assert.equal(res.status, 200, `${path} returned ${res.status}: ${result.error?.message}`)
    return result
  }
  const cal = await api('sync', { label: 'Phone', kind: 'meetings', protocol: 'caldav', write: true })
  const card = await api('sync', { label: 'Contacts', kind: 'people', protocol: 'carddav', write: true })
  const sub = await api('sync', { label: 'Shared', kind: 'meetings', protocol: 'subscription' })
  assert(!JSON.stringify(await api('sync')).includes(cal.password))
  const dav = async (device, method, path, status, body, headers = {}) => {
    const response = await fetch(origin + path, {
      method,
      body,
      headers: {
        authorization: 'Basic ' + Buffer.from(`${device.id}:${device.password}`).toString('base64'),
        ...headers,
      },
    })
    const text = await response.text()
    assert.equal(
      response.status,
      status,
      `${method} ${path} got ${response.status}: ${text.slice(0, 200)}`,
    )
    return { text, etag: response.headers.get('etag'), type: response.headers.get('content-type') }
  }
  const folder = '/dav/calendars/meetings/'
  const todo = await api('sync', {
    label: 'Shopping',
    protocol: 'reminders',
    device: cal.device,
    kind: 'tasks',
    folder: 'Shopping',
    write: true,
  })
  const list = `/dav/calendars/${todo.id}/`
  const file = list + 'bread.ics'
  const manage = (data) => api('sync/devices', data)
  assert.match((await dav(todo, 'PROPFIND', list, 207)).text, /VTODO/)
  await dav(todo, 'GET', folder, 404)
  await dav(cal, 'GET', list, 404)
  const task = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VTODO
UID:bread
SUMMARY:Bread
DESCRIPTION:Bake a loaf
DUE;TZID=America/New_York:20260308T101500
PRIORITY:1
RRULE:FREQ=WEEKLY
STATUS:NEEDS-ACTION
BEGIN:VALARM
ACTION:DISPLAY
DESCRIPTION:Bake bread
TRIGGER:-PT10M
END:VALARM
END:VTODO
END:VCALENDAR`.replaceAll('\n', '\r\n')
  const add = await dav(todo, 'PUT', file, 201, task, { 'if-none-match': '*' })
  const get = await dav(todo, 'GET', file, 200)
  assert.match(get.text, /DUE;TZID=America\/New_York:20260308T101500/)
  assert.match(get.text, /TRIGGER:-PT10M/)
  assert.equal(add.etag, get.etag)
  const filter = (day) =>
    `<c:calendar-query xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:d="DAV:"><d:prop><d:getetag/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VTODO"><c:time-range start="202603${day}T140000Z" end="202603${day}T150000Z"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`
  assert.match((await dav(todo, 'REPORT', list, 207, filter('08'))).text, /bread\.ics/)
  assert.doesNotMatch((await dav(todo, 'REPORT', list, 207, filter('09'))).text, /bread\.ics/)
  assert.equal((await dav(todo, 'PUT', file, 204, get.text)).etag, get.etag)
  const done = get.text.replace('NEEDS-ACTION', 'COMPLETED')
  await dav(todo, 'PUT', file, 204, done, { 'if-match': get.etag })
  await dav(todo, 'PUT', file, 412, done, { 'if-match': get.etag })
  await dav(todo, 'DELETE', file, 403)
  const loaf = (await api('workspace')).records.filter((r) => r.title === 'Bread')
  assert.equal(loaf.length, 2)
  assert(
    loaf.every(
      (r) => r.folderPath === 'Shopping' && r.data.priority === 'High' && r.data.due_time === '10:15',
    ),
  )
  assert.equal(loaf.find((r) => r.data.status === 'To do').data.due, '2026-03-15')
  const tasks = (await api('objects')).find((o) => o.slug === 'tasks')
  const keys = Object.fromEntries(tasks.fields.map((f) => [f.key, `job_${f.key}`]))
  await api('modules', copyModule('Workshop', 'workshop', [tasks], {}, { tasks: keys }))
  const jobs = await api('sync', {
    label: 'Jobs',
    kind: 'workshop_tasks',
    protocol: 'reminders',
    write: true,
  })
  assert.equal(jobs.mapping.repeat, 'job_repeat')
  const jobPath = `/dav/calendars/${jobs.id}/job.ics`
  await dav(
    jobs,
    'PUT',
    jobPath,
    201,
    task.replace('UID:bread', 'UID:job').replace('SUMMARY:Bread', 'SUMMARY:Run inspection'),
  )
  const job = await dav(jobs, 'GET', jobPath, 200)
  await dav(jobs, 'PUT', jobPath, 204, job.text.replace('NEEDS-ACTION', 'COMPLETED'), {
    'if-match': job.etag,
  })
  const copies = (await api('workspace')).records.filter((r) => r.kind === jobs.kind)
  assert.equal(copies.length, 2)
  assert.equal(copies.find((r) => r.data.job_status === 'To do').data.job_due, '2026-03-15')
  assert(copies.every((r) => r.data.job_repeat === 'Weekly' && r.data.job_priority === 'High'))
  await api('modules/workshop', { enabled: false }, 'PATCH')
  await dav(jobs, 'GET', jobPath, 409)
  const checklist = await api(
    'objects',
    object('Packing', 'Item', 'Box', '#33866e', [
      property('Packed', 'checkbox'),
      property('Deadline', 'date'),
    ]),
  )
  const customList = await api('sync', {
    protocol: 'reminders',
    label: 'Packing',
    kind: checklist.slug,
    write: true,
    trash: true,
    mapping: { status: 'packed', due: 'deadline' },
  })
  const customPath = `/dav/calendars/${customList.id}/packing.ics`
  const packing = task
    .replace('UID:bread', 'UID:pack')
    .replace('RRULE:FREQ=WEEKLY\r\n', '')
    .replace('SUMMARY:Bread', 'SUMMARY:Passport')
  await dav(customList, 'PUT', customPath, 201, packing)
  const passport = (await api('workspace')).records.find((r) => r.kind === checklist.slug)
  assert.deepEqual(passport.data, { packed: false, deadline: '2026-03-08' })
  await dav(customList, 'DELETE', customPath, 204)
  await dav(customList, 'GET', customPath, 404)
  await api(`records/${passport.id}/restore`, {})
  const restored = (await dav(customList, 'GET', customPath, 200)).text
  assert.match(restored, /UID:pack/)
  assert.match(restored, /DUE;TZID=America\/New_York:20260308T101500/)
  assert.match(restored, /TRIGGER:-PT10M/)
  await sql`update object_types set field_ids=jsonb_set(field_ids,'{packed}',to_jsonb(gen_random_uuid())) where slug=${checklist.slug}`
  await dav(customList, 'GET', customPath, 409)
  console.log(
    'Custom checkbox list preserved client time and UID through trash and restore; replacement field rejected',
  )
  const note = await api('records', { kind: 'notes', title: 'Review', body: 'Do not publish this text' })
  await api('collaboration/' + note.id, { action: 'remind', at: '2027-03-08T12:00:00Z' })
  const personal = await api('sync', {
    label: 'Record alerts',
    kind: 'notes',
    protocol: 'personal',
    write: true,
  })
  const alerts = `/dav/calendars/${personal.id}/`
  const message = (await dav(personal, 'GET', alerts, 200)).text
  assert.match(message, /Review/)
  assert.doesNotMatch(message, /Do not publish/)
  const alarmId = message.match(/UID:([a-f0-9-]+)/)[1]
  const { deliverReminders } = await import('../packages/jobs/push.ts')
  const pushes = []
  const sendPush = async (target) => {
    pushes.push(target.endpoint)
  }
  const subscription = {
    action: 'subscribe',
    endpoint: 'https://web.push.apple.com/test',
    keys: { p256dh: vapid.publicKey, auth: 'a'.repeat(22) },
  }
  assert.equal((await api('sync/devices')).pushKey, vapid.publicKey)
  await assert.rejects(api('sync/push', { ...subscription, endpoint: 'not a url' }), /400/)
  await api('sync/push', subscription)
  await sql`update push_targets set created=now()-interval '2 minutes'`
  await sql`update notices set created=now()-interval '1 minute' where id=${alarmId}`
  await deliverReminders(sendPush)
  assert.equal(pushes.length, 0)
  await api('sync/push', { ...subscription, includeNative: true })
  await deliverReminders(async () => {
    throw Error('Temporary delivery failure')
  })
  assert.equal((await sql`select count(*)::int n from push_sent`)[0].n, 0)
  await deliverReminders(sendPush)
  await deliverReminders(sendPush)
  assert.equal(pushes.length, 1)
  await sql`update notices set created=now()-interval '30 seconds' where id=${alarmId}`
  await deliverReminders(async () => {
    throw new WebPushError('Expired', 410, {}, '', subscription.endpoint)
  })
  assert.equal((await sql`select count(*)::int n from push_targets`)[0].n, 0)
  await api('sync/push', subscription)
  await api('sync/push', { action: 'unsubscribe', endpoint: subscription.endpoint })
  assert.equal((await sql`select count(*)::int n from push_targets`)[0].n, 0)
  await dav(
    personal,
    'PUT',
    alerts + alarmId + '.ics',
    204,
    message.replace('NEEDS-ACTION', 'COMPLETED'),
  )
  assert.doesNotMatch((await dav(personal, 'GET', alerts, 200)).text, /Review/)
  assert.deepEqual(await api('records/' + note.id), note)
  await manage({ action: 'rename', id: cal.device, label: 'iPhone' })
  assert((await api('sync/devices')).devices.some((d) => d.label === 'iPhone'))
  const beforePause = await manage({ action: 'pair', id: cal.id })
  await manage({ action: 'pauseDevice', id: cal.device, suspended: true })
  await dav(cal, 'PROPFIND', '/dav/', 401)
  await dav(todo, 'GET', file, 401)
  await manage({ action: 'pauseDevice', id: cal.device, suspended: false })
  await assert.rejects(manage({ action: 'redeem', code: beforePause.pairing }), /404/)
  const { issued: rotated } = await manage({ action: 'rotate', id: todo.id })
  await dav(todo, 'GET', file, 401)
  await dav(rotated, 'GET', file, 200)
  await manage({ action: 'readOnly', id: todo.id })
  await dav(rotated, 'PUT', file, 403, done)
  const { pairing } = await manage({ action: 'pair', id: rotated.id })
  const { issued: paired } = await manage({ action: 'redeem', code: pairing })
  await assert.rejects(manage({ action: 'redeem', code: pairing }), /404/)
  await dav(rotated, 'GET', file, 401)
  await dav(paired, 'GET', file, 200)
  for (const authorization of [
    'Bearer ' + paired.password,
    'Basic ' + Buffer.from(paired.id + ':' + paired.password).toString('base64'),
  ]) {
    assert.equal((await fetch(origin + '/api/v1/workspace', { headers: { authorization } })).status, 401)
  }
  console.log('Single-use pairing, protocol separation and push duplicate suppression passed')
  await manage({ action: 'policy', enabled: false })
  await dav(cal, 'PROPFIND', '/dav/', 401)
  await manage({ action: 'policy', enabled: true })
  await manage({ action: 'revokeDevice', id: personal.device })
  await dav(personal, 'GET', alerts, 401)
  console.log(
    'VTODO lists, time zones, recurrence, private record reminders and grouped device lifecycle passed',
  )
  const books = '/dav/addressbooks/people/'
  const event = folder + 'meeting.ics'
  const contact = books + 'friend.vcf'
  const ics = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:sync-test
DTSTART;TZID=America/New_York:20260307T101500
DTEND;TZID=America/New_York:20260307T111500
RRULE:FREQ=DAILY;COUNT=3
SUMMARY:Tea & cake
LOCATION:Park
DESCRIPTION:Personal details
COMMENT:Private comment
X-SECRET:Do not export
ATTENDEE:mailto:guest@example.org
BEGIN:VALARM
TRIGGER:-PT10M
ACTION:DISPLAY
DESCRIPTION:Reminder
END:VALARM
END:VEVENT
END:VCALENDAR`.replaceAll('\n', '\r\n')
  const photo =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgQIAff6fJwAAAABJRU5ErkJggg=='
  const vcf = `BEGIN:VCARD
VERSION:3.0
UID:contact-test
FN:Lin Chen
N:Chen;Lin;;;
TEL;TYPE=WORK:+1 123
TEL;TYPE=CELL:+1 456
EMAIL:lin@example.org
EMAIL:other@example.org
ADR;TYPE=HOME:;;Third St;New York;NY;10001;US
PHOTO;ENCODING=b;TYPE=PNG:${photo}
X-CUSTOM:Roundtrip
END:VCARD`.replaceAll('\n', '\r\n')
  assert.equal((await fetch(origin + '/.well-known/caldav', { redirect: 'manual' })).status, 307)
  assert.match(
    (await dav(cal, 'PROPFIND', '/dav/', 207, '', { depth: '0' })).text,
    /current-user-principal/,
  )
  assert.match((await dav(card, 'PROPFIND', '/dav/principal/', 207)).text, /addressbook-home-set/)
  await dav(card, 'PROPFIND', folder, 404)
  assert.equal(
    (await fetch(origin + '/api/v1/workspace', { headers: { authorization: 'Bearer ' + cal.password } }))
      .status,
    401,
  )
  const first = await dav(cal, 'PUT', event, 201, ics, { 'if-none-match': '*' })
  await dav(cal, 'PUT', event, 412, ics, { 'if-none-match': '*' })
  const fetched = await dav(cal, 'GET', event, 200)
  assert.equal(first.etag, fetched.etag)
  await dav(cal, 'PUT', folder + 'duplicate.ics', 409, ics)
  await dav(
    cal,
    'PUT',
    folder + 'invalid.ics',
    400,
    ics.replace('sync-test', 'bad-date').replace('T111500', 'T091500'),
  )
  const allDay = folder + 'holiday.ics'
  await dav(
    cal,
    'PUT',
    allDay,
    201,
    'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:holiday\r\nSUMMARY:Holiday\r\nDTSTART;VALUE=DATE:20260308\r\nDTEND;VALUE=DATE:20260309\r\nEND:VEVENT\r\nEND:VCALENDAR',
  )
  assert.match((await dav(cal, 'GET', allDay, 200)).text, /DTEND;VALUE=DATE:20260309/)
  assert.match(fetched.text, /VALARM/)
  assert.match(fetched.text, /TZID=America\/New_York:20260307T101500/)
  await dav(cal, 'GET', event, 304, undefined, { 'if-none-match': first.etag })
  const query = (day) =>
    `<c:calendar-query xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:d="DAV:"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="202603${day}T140000Z" end="202603${day}T150000Z"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`
  assert.match((await dav(cal, 'REPORT', folder, 207, query('08'))).text, /Tea &amp; cake/)
  assert.doesNotMatch((await dav(cal, 'REPORT', folder, 207, query('07'))).text, /Tea &amp; cake/)
  const byTitle = query('08').replace(
    /<c:time-range[^>]+>/,
    '<c:prop-filter name="SUMMARY"><c:text-match>Tea</c:text-match></c:prop-filter>',
  )
  assert.doesNotMatch((await dav(cal, 'REPORT', folder, 207, byTitle)).text, /holiday\.ics/)
  const amended = ics
    .replace('sync-test', 'overrides')
    .replace(
      'END:VCALENDAR',
      [
        'BEGIN:VEVENT',
        'UID:overrides',
        'RECURRENCE-ID;TZID=America/New_York:20260308T101500',
        'DTSTART;TZID=America/New_York:20260305T091500',
        'DTEND;TZID=America/New_York:20260305T101500',
        'SUMMARY:Moved earlier',
        'CLASS:PRIVATE',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n'),
    )
  await dav(cal, 'PUT', folder + 'amended.ics', 201, amended)
  assert.match((await dav(cal, 'REPORT', folder, 207, query('05'))).text, /amended\.ics/)
  assert.doesNotMatch((await dav(cal, 'REPORT', folder, 207, query('08'))).text, /amended\.ics/)
  assert.doesNotMatch(await (await fetch(sub.url)).text(), /overrides|Moved earlier/)
  const comp = (name, children = '') => `<c:comp-filter name="${name}">${children}</c:comp-filter>`
  const alarm = (children = '') => comp('VALARM', children)
  const absent = '<c:is-not-defined/>'
  const prop = (name, children = '') => `<c:prop-filter name="${name}">${children}</c:prop-filter>`
  const textMatch = (name, value) => prop(name, `<c:text-match>${value}</c:text-match>`)
  const during = (start, end) => `<c:time-range start="${start}" end="${end}"/>`
  const find = async (criteria, status = 207) => {
    const body = `<c:calendar-query xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:d="DAV:">
      <d:prop><d:getetag/></d:prop><c:filter>${comp('VCALENDAR', criteria)}</c:filter>
    </c:calendar-query>`
    const { text } = await dav(cal, 'REPORT', folder, status, body, { depth: '1' })
    if (status !== 207) {
      assert.match(text, /<c:valid-filter\/>/)
      return []
    }
    const rows = new XMLParser({ removeNSPrefix: true }).parse(text).multistatus.response ?? []
    return [rows]
      .flat()
      .map((r) => r.href)
      .sort((a, b) => a.localeCompare(b))
  }
  const findEvent = (criteria) => find(comp('VEVENT', criteria))
  const amendedPath = folder + 'amended.ics'
  const both = [amendedPath, event]
  const firstTrigger = during('20260307T150500Z', '20260307T150501Z')
  const nextTrigger = during('20260308T140500Z', '20260308T140501Z')
  const movedTime = during('20260305T143000Z', '20260305T144500Z')
  assert.deepEqual(await findEvent(alarm()), both)
  assert.deepEqual(await findEvent(textMatch('UID', 'holiday') + alarm(absent)), [allDay])
  assert.deepEqual(await findEvent(textMatch('UID', 'sync-test') + alarm(absent)), [])
  assert.deepEqual(await findEvent(alarm(firstTrigger)), both)
  assert.deepEqual(await findEvent(alarm(nextTrigger + textMatch('ACTION', 'display'))), [event])
  assert.deepEqual(await findEvent(alarm(during('20260308T140400Z', '20260308T140500Z'))), [])
  assert.deepEqual(await findEvent(movedTime + alarm()), [])
  assert.deepEqual(await findEvent(movedTime + alarm(absent)), [amendedPath])
  assert.deepEqual(await findEvent(movedTime + textMatch('SUMMARY', 'Tea')), [])
  assert.deepEqual(
    await findEvent(during('20260307T151500Z', '20260307T161500Z') + alarm(nextTrigger)),
    [],
  )
  assert.deepEqual(await find(textMatch('VERSION', '3.0') + comp('VEVENT', alarm())), [])
  assert.deepEqual(await find(comp('VEVENT', alarm()) + comp('VTIMEZONE', absent)), both)
  assert.deepEqual(await find(comp('VEVENT', absent)), [])
  const reminders = folder + 'reminders.ics'
  await dav(
    cal,
    'PUT',
    reminders,
    201,
    `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:alarm-series
SUMMARY:Two alarms
DTSTART:20310401T100000Z
DURATION:PT1H
RRULE:FREQ=DAILY;COUNT=4
EXDATE:20310403T100000Z
BEGIN:VALARM
ACTION:DISPLAY
DESCRIPTION:Wrap up
TRIGGER;RELATED=END:-PT5M
DURATION:PT10M
REPEAT:2
END:VALARM
BEGIN:VALARM
ACTION:AUDIO
TRIGGER;VALUE=DATE-TIME:20310331T080000Z
END:VALARM
END:VEVENT
BEGIN:VEVENT
UID:alarm-series
RECURRENCE-ID:20310402T100000Z
DTSTART:20310405T120000Z
DURATION:PT1H
SUMMARY:Moved alarm
BEGIN:VALARM
ACTION:DISPLAY
DESCRIPTION:Moved
TRIGGER:-PT15M
END:VALARM
END:VEVENT
BEGIN:VEVENT
UID:alarm-series
RECURRENCE-ID:20310404T100000Z
DTSTART:20310404T100000Z
DURATION:PT1H
STATUS:CANCELLED
BEGIN:VALARM
ACTION:DISPLAY
TRIGGER;RELATED=END:-PT5M
DESCRIPTION:Cancelled
END:VALARM
END:VEVENT
END:VCALENDAR`.replaceAll('\n', '\r\n'),
  )
  const display = textMatch('ACTION', 'DISPLAY')
  const audio = textMatch('ACTION', 'AUDIO')
  const absolute = during('20310331T080000Z', '20310331T080001Z')
  const lastRepeat = during('20310401T111500Z', '20310401T111501Z')
  const endParam = '<c:param-filter name="RELATED"><c:text-match>END</c:text-match></c:param-filter>'
  const relative = alarm(lastRepeat + display + prop('TRIGGER', endParam))
  assert.deepEqual(await findEvent(relative), [reminders])
  assert.deepEqual(await findEvent(alarm(absolute + audio + prop('DESCRIPTION', absent))), [reminders])
  const valueParam =
    '<c:param-filter name="VALUE"><c:text-match>DATE-TIME</c:text-match></c:param-filter>'
  assert.deepEqual(await findEvent(alarm(absolute + prop('TRIGGER', valueParam))), [reminders])
  assert.deepEqual(await findEvent(alarm(lastRepeat + prop('TRIGGER', valueParam))), [])
  assert.deepEqual(await findEvent(alarm(absolute + display)), [])
  assert.deepEqual(await findEvent(alarm(lastRepeat + audio)), [])
  assert.deepEqual(await findEvent(alarm(audio + textMatch('DESCRIPTION', 'Wrap up'))), [])
  assert.deepEqual(await findEvent(alarm(audio) + relative), [reminders])
  assert.deepEqual(await findEvent(alarm(audio) + alarm(textMatch('ACTION', 'EMAIL'))), [])
  assert.deepEqual(
    await findEvent(prop('DTEND', during('20310401T110000Z', '20310401T110001Z')) + relative),
    [reminders],
  )
  assert.deepEqual(await findEvent(alarm(during('20310401T112500Z', '20310401T112501Z'))), [])
  for (const day of ['02', '03', '04']) {
    assert.deepEqual(await findEvent(alarm(during(`203104${day}T105500Z`, `203104${day}T105501Z`))), [])
  }
  const movedAlarm = alarm(during('20310405T114500Z', '20310405T114501Z') + display)
  assert.deepEqual(await findEvent(textMatch('SUMMARY', 'Moved alarm') + movedAlarm), [reminders])
  assert.deepEqual(await findEvent(textMatch('SUMMARY', 'Two alarms') + movedAlarm), [])
  for (const invalid of [
    alarm(),
    comp('VEVENT', alarm(absent + display)),
    comp('VEVENT', alarm(firstTrigger + nextTrigger)),
    comp('VEVENT', alarm('<c:time-range/>')),
    comp('VEVENT', alarm(prop('ACTION', firstTrigger))),
    comp('VEVENT', alarm(prop('ACTION', absent + '<c:text-match>AUDIO</c:text-match>'))),
  ])
    await find(invalid, 403)
  await dav(cal, 'DELETE', reminders, 204)
  console.log(
    'Recursive CalDAV filters: scoped absence, sibling alarms, absolute, start/end-relative and repeated triggers, DST, excluded/cancelled and moved instances passed',
  )
  const multiget = (path, options) =>
    `<c:calendar-multiget xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:d="DAV:">
      <d:prop><d:getetag/><d:getcontentlength/><c:calendar-data>${options}</c:calendar-data></d:prop>
      <d:href>${path}</d:href>
    </c:calendar-multiget>`
  const expand = (start, end) => `<c:expand start="${start}" end="${end}"/>`
  const interval = expand('20260307T151500Z', '20260310T000000Z')
  const report = async (body, path = event) => {
    const { text } = await dav(cal, 'REPORT', folder, 207, body)
    const responses = new XMLParser({ removeNSPrefix: true, parseTagValue: false }).parse(text)
      .multistatus.response
    const response = [responses].flat().find((x) => x?.href === path)
    assert(response, `Expected ${path} in REPORT response`)
    return response.propstat.prop
  }
  const events = (text) => ICAL.Component.fromString(text).getAllSubcomponents('vevent')
  const at = (component, name) => component.getFirstPropertyValue(name)?.toString()
  const full = await report(multiget(event, interval))
  assert.equal(full.getetag, first.etag)
  assert.equal(Number(full.getcontentlength), Buffer.byteLength(fetched.text))
  const expanded = full['calendar-data']
  assert.doesNotMatch(expanded, /TZID|VTIMEZONE|RRULE|EXRULE|RDATE|EXDATE/)
  assert.deepEqual(
    events(expanded).map((v) => [at(v, 'dtstart'), at(v, 'dtend'), at(v, 'recurrence-id')]),
    [
      ['2026-03-07T15:15:00Z', '2026-03-07T16:15:00Z', undefined],
      ['2026-03-08T14:15:00Z', '2026-03-08T15:15:00Z', '2026-03-08T14:15:00Z'],
      ['2026-03-09T14:15:00Z', '2026-03-09T15:15:00Z', '2026-03-09T14:15:00Z'],
    ],
  )
  const select = `<c:comp name="VCALENDAR"><c:prop name="VERSION"/>
      <c:comp name="VEVENT"><c:prop name="SUMMARY"/><c:prop name="DTSTART"/>
        <c:prop name="RECURRENCE-ID"/><c:prop name="ATTENDEE" novalue="yes"/>
        <c:comp name="VALARM"><c:prop name="ACTION"/></c:comp>
      </c:comp></c:comp>`
  const requested = query('08').replace(
    '<c:calendar-data/>',
    `<c:calendar-data>${select}${expand('20260308T150000Z', '20260309T141500Z')}</c:calendar-data>`,
  )
  const partial = (await report(requested))['calendar-data']
  assert.match(partial, /VERSION:2\.0/)
  assert.match(partial, /SUMMARY:Tea & cake/)
  assert.match(partial, /ATTENDEE:\r?\n/)
  assert.match(partial, /BEGIN:VALARM\r?\nACTION:DISPLAY\r?\nEND:VALARM/)
  assert.doesNotMatch(partial, /DTEND|UID|TRIGGER|DESCRIPTION|guest|COMMENT|SECRET|DTSTAMP|RRULE/)
  assert.equal(events(partial).length, 1)
  assert.equal(at(events(partial)[0], 'recurrence-id'), '2026-03-08T14:15:00Z')
  const rawProjection = (
    await report(
      multiget(
        event,
        `<c:comp name="VCALENDAR">
    <c:comp name="VEVENT"><c:prop name="DTSTART" novalue="yes"/><c:allcomp/></c:comp>
  </c:comp>`,
      ),
    )
  )['calendar-data']
  assert.match(rawProjection, /DTSTART;TZID=America\/New_York:\r?\n/)
  assert.match(rawProjection, /TRIGGER:-PT10M/)
  assert.doesNotMatch(rawProjection, /SUMMARY|VERSION|2026/)
  const allProps = (
    await report(
      multiget(
        event,
        `<c:comp name="VCALENDAR">
    <c:allprop/><c:comp name="VEVENT"><c:allprop/></c:comp></c:comp>`,
      ),
    )
  )['calendar-data']
  assert.match(allProps, /RRULE:/)
  assert.doesNotMatch(allProps, /VALARM/)
  const exception = folder + 'amended.ics'
  const moved = (
    await report(multiget(exception, expand('20260305T140000Z', '20260305T160000Z')), exception)
  )['calendar-data']
  assert.deepEqual(
    events(moved).map((v) => [at(v, 'summary'), at(v, 'dtstart'), at(v, 'recurrence-id')]),
    [['Moved earlier', '2026-03-05T14:15:00Z', '2026-03-08T14:15:00Z']],
  )
  const remaining = (await report(multiget(exception, interval), exception))['calendar-data']
  assert.deepEqual(
    events(remaining).map((v) => at(v, 'dtstart')),
    ['2026-03-07T15:15:00Z', '2026-03-09T14:15:00Z'],
  )
  for (const day of ['05', '08', '09']) {
    const limited = `<c:limit-recurrence-set start="202603${day}T140000Z" end="202603${day}T150000Z"/>`
    const data = (await report(multiget(exception, limited), exception))['calendar-data']
    assert.match(data, /RRULE:/)
    assert.equal(events(data).length, day === '09' ? 1 : 2)
  }
  const holiday = (await report(multiget(allDay, interval), allDay))['calendar-data']
  assert.match(holiday, /DTSTART;VALUE=DATE:20260308/)
  assert.doesNotMatch(holiday, /RECURRENCE-ID/)
  const extra = folder + 'extra.ics'
  const changes = amended
    .replaceAll('overrides', 'exception-set')
    .replace('CLASS:PRIVATE', 'STATUS:CANCELLED')
    .replace(
      'RRULE:',
      'RDATE;TZID=America/New_York:20260310T101500\r\nEXDATE;TZID=America/New_York:20260309T101500\r\nRRULE:',
    )
  await dav(cal, 'PUT', extra, 201, changes)
  const adjusted = (
    await report(multiget(extra, expand('20260301T000000Z', '20260311T000000Z')), extra)
  )['calendar-data']
  assert.deepEqual(
    events(adjusted).map((v) => at(v, 'dtstart')),
    ['2026-03-07T15:15:00Z', '2026-03-10T14:15:00Z'],
  )
  assert.doesNotMatch(adjusted, /CANCELLED|RDATE|EXDATE|RRULE/)
  await dav(cal, 'DELETE', extra, 204)
  const custom = folder + 'custom.ics'
  await dav(
    cal,
    'PUT',
    custom,
    201,
    `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VTIMEZONE
TZID:Custom/PlusThree
BEGIN:STANDARD
DTSTART:19700101T000000
TZOFFSETFROM:+0300
TZOFFSETTO:+0300
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:custom-zone
DTSTART;TZID=Custom/PlusThree:20260307T101500
DURATION:PT1H
RRULE:FREQ=DAILY;COUNT=3
X-LOCAL;VALUE=DATE-TIME;TZID=Custom/PlusThree:20260306T000000
END:VEVENT
BEGIN:VEVENT
UID:custom-zone
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Custom/PlusThree:20260308T101500
DTSTART;TZID=Custom/PlusThree:20260308T121500
DURATION:PT2H
SUMMARY:Two hours later
END:VEVENT
END:VCALENDAR`.replaceAll('\n', '\r\n'),
  )
  const shifted = (
    await report(multiget(custom, expand('20260307T000000Z', '20260310T000000Z')), custom)
  )['calendar-data']
  assert.doesNotMatch(shifted, /TZID|VTIMEZONE|Custom\/PlusThree|THISANDFUTURE/)
  assert.match(shifted, /X-LOCAL;VALUE=DATE-TIME:20260305T210000Z/)
  assert.deepEqual(
    events(shifted).map((v) => [at(v, 'dtstart'), at(v, 'recurrence-id'), at(v, 'duration')]),
    [
      ['2026-03-07T07:15:00Z', undefined, 'PT1H'],
      ['2026-03-08T09:15:00Z', '2026-03-08T07:15:00Z', 'PT2H'],
      ['2026-03-09T09:15:00Z', '2026-03-09T07:15:00Z', 'PT2H'],
    ],
  )
  await dav(cal, 'DELETE', custom, 204)
  for (const invalid of [
    '<c:expand start="20260307T000000Z"/>',
    expand('20260307T000000', '20260308T000000Z'),
    expand('20260308T000000Z', '20260308T000000Z'),
    expand('20260309T000000Z', '20260308T000000Z'),
    interval + interval,
    interval + interval.replace('expand', 'limit-recurrence-set'),
    '<c:comp name="VEVENT"/>',
    '<c:comp name="VCALENDAR"><c:allprop/><c:prop name="UID"/></c:comp>',
    select.replace('novalue="yes"', 'novalue="maybe"'),
  ])
    await dav(cal, 'REPORT', folder, 400, multiget(event, invalid))
  assert.deepEqual(await dav(cal, 'GET', event, 200), fetched)
  console.log(
    'CalDAV query and multiget: UTC expansion, moved and cancelled instances, exclusions, projection, novalue and original ETag passed',
  )
  await dav(cal, 'DELETE', folder + 'amended.ics', 204)
  const sync = async (token = '') =>
    (
      await dav(
        cal,
        'REPORT',
        folder,
        207,
        `<d:sync-collection xmlns:d="DAV:"><d:sync-token>${token}</d:sync-token><d:sync-level>1</d:sync-level><d:prop><d:getetag/></d:prop></d:sync-collection>`,
      )
    ).text
  const cursor = (body) => body.match(/<d:sync-token>([^<]+)/)[1]
  const before = cursor(await sync())
  assert.doesNotMatch(await sync(before), /meeting\.ics/)
  const meeting = (await api('workspace')).records.find((x) => !x.trashed && x.title === 'Tea & cake')
  assert.equal(meeting.data.start, '10:15')
  await api('records/' + meeting.id, { version: meeting.version, title: 'Coffee' }, 'PATCH')
  const changed = await sync(before)
  assert.match(changed, /meeting\.ics/)
  await dav(cal, 'PUT', event, 412, ics, { 'if-match': first.etag })
  const feed = await (await fetch(sub.url)).text()
  assert.match(feed, /SUMMARY:Coffee/)
  assert.doesNotMatch(feed, /Personal details|ATTENDEE|VALARM|Private comment|X-SECRET/)
  await dav(cal, 'PUT', event, 204, ics.replace('SUMMARY:', 'CLASS:PRIVATE\r\nSUMMARY:'))
  assert.doesNotMatch(await (await fetch(sub.url)).text(), /sync-test/)
  await dav(cal, 'DELETE', event, 204)
  assert.match(await sync(cursor(changed)), /404 Not Found/)
  assert.equal((await api('workspace')).records.find((r) => r.id === meeting.id).trashed, true)
  console.log(
    'DAV discovery, DST recurrence, ETags, sync deltas, Studio changes, privacy and tombstones passed',
  )
  const discovery = `<d:propfind xmlns:d="DAV:"><d:prop><d:supported-report-set/><d:current-user-privilege-set/></d:prop></d:propfind>`
  const capabilities = async (device, path) =>
    (await dav(device, 'PROPFIND', path, 207, discovery, { depth: '0' })).text
  const advertised = await capabilities(cal, folder)
  assert.match(advertised, /<c:free-busy-query\/>/)
  assert.match(advertised, /<c:read-free-busy\/>/)
  assert.doesNotMatch(await capabilities(card, books), /free-busy/)
  const busyRequest = (range) =>
    `<C:free-busy-query xmlns:C="urn:ietf:params:xml:ns:caldav">${range}</C:free-busy-query>`
  const busyRange = (start, end) => busyRequest(`<C:time-range start="${start}" end="${end}"/>`)
  const march = busyRange('20260305T143000Z', '20260309T150000Z')
  const busy = async (device, body, headers = { depth: '1' }, path = folder) => {
    const { text, type } = await dav(device, 'REPORT', path, 200, body, headers)
    assert.match(type, /^text\/calendar\b/)
    assert.doesNotMatch(
      text,
      /VEVENT|VALARM|VTIMEZONE|SUMMARY|LOCATION|DESCRIPTION|ATTENDEE|CLASS:|RRULE|overrides|sync-test|Moved earlier|Personal details|SECRET|mailto:|\.ics/,
    )
    const doc = ICAL.Component.fromString(text)
    assert.equal(doc.name, 'vcalendar')
    assert.deepEqual(
      doc.getAllSubcomponents().map((c) => c.name),
      ['vfreebusy'],
    )
    const component = doc.getFirstSubcomponent('vfreebusy')
    assert(at(component, 'uid'))
    assert.match(at(component, 'dtstamp'), /Z$/)
    for (const name of ['start', 'end']) {
      const value = body.match(new RegExp(`${name}="([^"]+)"`))?.[1]
      assert.equal(component.getFirstPropertyValue('dt' + name)?.toICALString(), value)
    }
    return component
      .getAllProperties('freebusy')
      .flatMap((p) =>
        p
          .getValues()
          .map((period) => [
            p.getParameter('fbtype') ?? 'BUSY',
            period.start.toICALString(),
            period.getEnd().toICALString(),
          ]),
      )
  }
  const reader = await api('sync', { label: 'Availability', protocol: 'caldav', kind: 'meetings' })
  const scheduled = folder + 'availability.ics'
  await dav(cal, 'PUT', scheduled, 201, amended.replaceAll('overrides', 'busy-series'))
  const agenda = [
    ['BUSY', '20260305T143000Z', '20260305T151500Z'],
    ['BUSY', '20260307T151500Z', '20260307T161500Z'],
    ['BUSY', '20260308T000000Z', '20260309T000000Z'],
    ['BUSY', '20260309T141500Z', '20260309T150000Z'],
  ]
  assert.deepEqual(await busy(reader, march), agenda)
  assert.deepEqual(await busy(reader, march, {}), [])
  assert.deepEqual(await busy(reader, march, { depth: '0' }), [])
  assert.deepEqual(await busy(reader, march, { depth: '1' }, '/dav/calendars/'), [])
  assert.deepEqual(await busy(reader, march, { depth: 'infinity' }, '/dav/calendars/'), agenda)
  assert.deepEqual(await busy(reader, busyRange('20260307T161500Z', '20260308T000000Z')), [])
  await dav(cal, 'DELETE', scheduled, 204)
  const week = busyRange('20320101T000000Z', '20320108T000000Z')
  const series = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:busy-rules
DTSTART:20320101T100000Z
DURATION:PT1H
RRULE:FREQ=DAILY;COUNT=5
EXDATE:20320103T100000Z
RDATE:20320106T100000Z
TRANSP:OPAQUE
SUMMARY:Secret plan
END:VEVENT
BEGIN:VEVENT
UID:busy-rules
RECURRENCE-ID:20320102T100000Z
DTSTART:20320102T100000Z
DURATION:PT1H
TRANSP:TRANSPARENT
END:VEVENT
BEGIN:VEVENT
UID:busy-rules
RECURRENCE-ID:20320104T100000Z
DTSTART:20320104T100000Z
DURATION:PT1H
STATUS:CANCELLED
END:VEVENT
BEGIN:VEVENT
UID:busy-rules
RECURRENCE-ID:20320105T100000Z
DTSTART:20320105T150000Z
DURATION:PT2H
STATUS:TENTATIVE
END:VEVENT
END:VCALENDAR`.replaceAll('\n', '\r\n')
  await dav(cal, 'PUT', scheduled, 201, series)
  assert.deepEqual(await busy(reader, week), [
    ['BUSY', '20320101T100000Z', '20320101T110000Z'],
    ['BUSY-TENTATIVE', '20320105T150000Z', '20320105T170000Z'],
    ['BUSY', '20320106T100000Z', '20320106T110000Z'],
  ])
  assert.deepEqual(await busy(reader, busyRequest('<C:time-range start="20320106T103000Z"/>')), [
    ['BUSY', '20320106T103000Z', '20320106T110000Z'],
  ])
  await dav(cal, 'DELETE', scheduled, 204)
  assert.deepEqual(await busy(reader, week), [])
  const endless = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:limit',
    'DTSTART:20320101T100000Z',
    'DURATION:PT1M',
    'RRULE:FREQ=MINUTELY',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
  const open = busyRequest('<C:time-range start="20320101T000000Z"/>')
  await dav(cal, 'PUT', scheduled, 201, endless)
  const limited = await dav(reader, 'REPORT', folder, 507, open, { depth: '1' })
  assert.match(limited.text, /number-of-matches-within-limits/)
  assert.doesNotMatch(limited.text, /VFREEBUSY/)
  await dav(cal, 'PUT', scheduled, 204, endless.replace('RRULE:', 'TRANSP:TRANSPARENT\r\nRRULE:'))
  assert.deepEqual(await busy(reader, open), [])
  await dav(cal, 'DELETE', scheduled, 204)
  for (const invalid of [
    busyRequest(''),
    week + week,
    busyRequest('<C:time-range/>'),
    busyRequest('<C:time-range start="20320101T000000Z"/><C:time-range end="20320102T000000Z"/>'),
    busyRange('20320101T000000', '20320102T000000Z'),
    busyRange('20320102T000000Z', '20320101T000000Z'),
    busyRange('20320102T000000Z', '20320102T000000Z'),
    busyRequest('<C:time-range start="20320101T000000Z"/><C:calendar-data/>'),
  ])
    await dav(reader, 'REPORT', folder, 400, invalid, { depth: '1' })
  await dav(reader, 'REPORT', folder, 400, week, { depth: '2' })
  await dav(reader, 'REPORT', allDay, 403, march, { depth: '1' })
  await dav(reader, 'REPORT', '/dav/calendars/other/', 404, march, { depth: '1' })
  await dav(card, 'REPORT', books, 403, march, { depth: '1' })
  await api('sync/' + reader.id, undefined, 'DELETE')
  await dav(reader, 'REPORT', folder, 401, march, { depth: '1' })
  console.log(
    'Free/busy discovery and text/calendar: depth, clipping, DST, moved/private, transparent, tentative, cancelled, EXDATE/RDATE, empty results and revocation passed',
  )
  await dav(card, 'PUT', contact, 201, vcf)
  const person = (await api('workspace')).records.find((x) => x.title === 'Lin Chen')
  assert.equal(person.data.phones.rows.length, 2)
  assert.equal(person.data.addresses.rows[0].city, 'New York')
  assert.match(person.data.photo, /^\/api\/v1\/files\//)
  const bytes = await (await fetch(origin + person.data.photo, { headers: { cookie } })).arrayBuffer()
  assert.equal(Buffer.from(bytes).toString('base64'), photo)
  const output = (await dav(card, 'GET', contact, 200)).text.replace(/\r\n /g, '')
  assert(output.includes(photo))
  assert.match(output, /X-CUSTOM:Roundtrip/)
  const cardReport = `<a:addressbook-multiget xmlns:a="urn:ietf:params:xml:ns:carddav" xmlns:d="DAV:"><d:prop><d:getetag/><a:address-data/></d:prop><d:href>${contact}</d:href><d:href>${books}unknown.vcf</d:href></a:addressbook-multiget>`
  assert.match((await dav(card, 'REPORT', books, 207, cardReport)).text, /Lin Chen[\s\S]+404 Not Found/)
  const byEmail = `<a:addressbook-query xmlns:a="urn:ietf:params:xml:ns:carddav" xmlns:d="DAV:"><d:prop><d:getetag/></d:prop><a:filter><a:prop-filter name="EMAIL"><a:text-match match-type="equals">OTHER@example.org</a:text-match></a:prop-filter></a:filter></a:addressbook-query>`
  assert.match((await dav(card, 'REPORT', books, 207, byEmail)).text, /friend\.vcf/)
  assert.doesNotMatch(
    (await dav(card, 'REPORT', books, 207, byEmail.replace('OTHER', 'missing'))).text,
    /friend\.vcf/,
  )
  const saved = await api('sync/export/people')
  assert(saved.text.replace(/\r\n /g, '').includes(photo))
  const friends = vcf.replace('contact-test', 'second-test').replace('Lin Chen', 'Friend')
  assert.equal((await api('import/feed', { format: 'vcf', text: friends })).count, 1)
  const [beforeRepeat] =
    await sql`select (select count(*) from attachments) as files,(select count(*) from revisions) as revisions`
  assert.equal((await api('import/feed', { format: 'vcf', text: friends })).count, 0)
  const [afterRepeat] =
    await sql`select (select count(*) from attachments) as files,(select count(*) from revisions) as revisions`
  assert.deepEqual(afterRepeat, beforeRepeat)
  assert.equal((await api('workspace')).records.filter((x) => x.title === 'Friend').length, 1)
  const read = await api('sync', { label: 'Read', kind: 'people', protocol: 'carddav' })
  await dav(read, 'DELETE', contact, 403)
  await api('sync/' + card.id, undefined, 'DELETE')
  await dav(card, 'GET', contact, 401)
  await api('sync/' + sub.id, undefined, 'DELETE')
  assert.equal((await fetch(sub.url)).status, 404)
  assert((await sql`select count(*)::int n from audit_events where operation='carddav.PUT'`)[0].n > 0)
  console.log(
    'CardDAV multi-value contacts, photos, multiget, vCard export, reimport, audit and immediate revocation passed',
  )
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const context = await browser.newContext({ baseURL: origin })
    await context.addCookies([{ url: origin, name: 'lb', value: cookie.slice(3) }])
    const page = await context.newPage()
    page.setDefaultTimeout(9000)
    await page.goto('/')
    const { button } = studioControls(page)
    await button('Settings').first().click()
    await button('Device sync').click()
    await page.getByLabel('Connection', { exact: true }).click()
    await page.getByRole('option', { name: /Subscription link/ }).click()
    await page.getByLabel('Label', { exact: true }).fill('Test calendar')
    await button('Create subscription link').click()
    const url = await page.getByLabel('Subscription URL').inputValue()
    assert.equal((await fetch(url)).status, 200)
    await button('Done').click()
    await page.getByLabel('Service', { exact: true }).click()
    await page.getByRole('option', { name: /One iPhone account/ }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    for (const name of ['Notes', 'Calendar', 'Contacts', 'Reminders']) {
      await page.getByLabel(name + ' access', { exact: true }).click()
      await page
        .getByRole('option', { name: name === 'Notes' ? 'Read & edit' : 'Read only', exact: true })
        .click()
    }
    await page.getByLabel('Device name', { exact: true }).first().fill('Unified phone')
    await page.getByText('Check server setup', { exact: true }).click()
    await button('Run connection check').click()
    await page.getByText(/Autodiscover: ready · ActiveSync: ready/).waitFor()
    const { violations } = await auditPage(page)
    assert.deepEqual(
      violations.map((x) => x.id),
      [],
    )
    await page.screenshot({ path: 'test-results/device-sync.png' })
    await button('Create iPhone account').click()
    assert.match(await page.getByLabel('Email and username').inputValue(), /@localhost$/)
    assert.match(await page.getByLabel('App password', { exact: true }).inputValue(), /^[\w-]{43}$/)
    await button('Done').click()
    const unified = (await api('sync')).find((x) => x.label === 'Unified phone')
    assert.equal(unified.services.length, 4)
    assert.deepEqual(
      unified.services.filter((x) => x.write).map((x) => x.service),
      ['Notes'],
    )
    await page.getByLabel('Setup', { exact: true }).click()
    await page.getByRole('option', { name: /Custom setup/ }).click()
    await button('Add collection').click()
    await page.getByLabel('Object', { exact: true }).click()
    await page.getByRole('option', { name: 'Packing', exact: true }).click()
    await page.getByLabel('Expose as', { exact: true }).click()
    await page.getByRole('option', { name: 'Calendar', exact: true }).click()
    assert.equal(await page.getByLabel('Start date', { exact: true }).textContent(), 'Deadline')
    await page.getByLabel('Folder name', { exact: true }).fill('Trip deadlines')
    await button('Preview').click()
    await page.getByText(/1 matching · 0 skipped · Passport/).waitFor()
    assert.deepEqual(
      (await auditPage(page)).violations.map((v) => v.id),
      [],
    )
    assert(await page.locator('.syncMap:visible').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await button('Use collection').click()
    await page.getByLabel('Device name', { exact: true }).first().fill('Custom phone')
    await button('Create iPhone account').click()
    await page.getByLabel('Email and username').waitFor()
    await button('Done').click()
    const custom = (await api('sync')).find((x) => x.label === 'Custom phone')
    assert.equal(custom.write, false)
    assert.equal(custom.mappings[0].fields.date, 'deadline')
    assert.equal(custom.mappings[0].name, 'Trip deadlines')
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.getByText(/Custom phone · 1 connections/).click()
    await page.getByText('Manage collections', { exact: true }).filter({ visible: true }).press('Enter')
    const editor = page.locator('details[open] .syncMap:visible')
    await editor.getByRole('button', { name: 'Edit', exact: true }).click()
    await editor.getByLabel('Folder name', { exact: true }).fill('Travel dates')
    await editor.getByRole('button', { name: 'Use collection' }).click()
    await editor.getByRole('button', { name: 'Save collections' }).click()
    await page.getByText(/Collections saved/).waitFor()
    const renamed = (await api('sync')).find((x) => x.id === custom.id)
    assert.equal(renamed.mappings[0].folderId, custom.mappings[0].folderId)
    assert.equal(renamed.mappings[0].name, 'Travel dates')
    console.log('Studio subscription, Quick and Custom setup, keyboard editing and accessibility passed')
  } finally {
    await browser.close()
  }
  // Exercise live member permissions on the same device after a profile edit.
  const owner = await request.newContext({ baseURL: origin })
  const editor = await request.newContext({ baseURL: origin })
  const send = async (ctx, path, data, status = 200, extra = {}) => {
    const res = await ctx.fetch(path.startsWith('/') ? path : '/api/v1/' + path, {
      method: data ? 'POST' : 'GET',
      data,
      headers: { origin, ...extra },
    })
    assert.equal(res.status(), status, `${path} returned ${res.status()}`)
    return res.json()
  }
  try {
    const a = { name: 'Owner', email: 'owner@example.com', password: crypto.randomUUID() }
    const b = { name: 'Editor', email: 'editor@example.com', password: crypto.randomUUID() }
    await send(owner, 'account/setup', { ...a, bootstrap: 'initial-secret' })
    await send(owner, '/api/auth/sign-in/email', a)
    const { tenant } = await send(owner, 'collaboration')
    const invite = await send(owner, 'collaboration', {
      action: 'invite',
      role: 'editor',
      email: b.email,
    })
    const token = new URL(invite.url).searchParams.get('invite')
    await send(editor, '/api/auth/sign-up/email', b, 200, { 'x-invitation': token })
    const { id: subject } = await send(editor, 'collaboration')
    await send(editor, 'collaboration', { action: 'accept', token })
    await send(editor, 'collaboration', { action: 'switch', tenant })
    const allow = ['records.read', 'schema.read', 'records.create', 'records.update', 'sharing.links']
    const grant = (row, last) =>
      send(owner, 'permissions', {
        name: 'Calendar editor',
        ...(last && { id: last.id, version: last.version }),
        policy: { global: ['records.export'], objects: [{ kind: 'meetings', allow, ...row }] },
      })
    const initial = await grant({})
    await send(owner, 'permissions/assign', { target: 'user', subject, profile: initial.id })
    const setup = { label: 'Calendar', protocol: 'caldav', write: true, kind: 'meetings' }
    const device = await send(editor, 'sync', setup)
    const exchange = await send(editor, 'sync', {
      ...setup,
      protocol: 'exchange',
      write: false,
      services: [{ service: 'Calendar', kind: 'meetings', write: true, trash: false }],
    })
    const customMapping = {
      kind: 'meetings',
      service: 'Notes',
      name: 'Agenda',
      fields: {},
      update: true,
    }
    const projected = await send(editor, 'sync', {
      label: 'Summaries',
      kind: 'meetings',
      protocol: 'exchange',
      mappings: [customMapping],
    })
    await send(
      owner,
      'sync/devices',
      { action: 'mappings', id: projected.id, revision: 0, mappings: [customMapping] },
      404,
    )
    const exchangeStatus = async (account = exchange) =>
      (
        await fetch(account.url, {
          method: 'OPTIONS',
          headers: {
            authorization:
              'Basic ' + Buffer.from(`${account.id}@localhost:${account.password}`).toString('base64'),
          },
        })
      ).status
    assert.equal(await exchangeStatus(), 200)
    assert.equal(await exchangeStatus(projected), 200)
    const link = await send(editor, 'sync', { ...setup, protocol: 'subscription', write: false })
    const address = folder + 'restricted.ics'
    await dav(device, 'PUT', address, 201, ics.replace('sync-test', 'restricted'))
    assert.match(await (await fetch(link.url)).text(), /Tea & cake/)
    // The owner's all-day holiday overlaps this member's meeting but is
    // outside the member's record grants. It must not widen their interval.
    const day = busyRange('20260308T000000Z', '20260309T000000Z')
    const personal = [['BUSY', '20260308T141500Z', '20260308T151500Z']]
    await dav(device, 'GET', allDay, 404)
    assert.deepEqual(await busy(device, day), personal)
    const expanded = await grant({ allow: [...allow, 'records.archive'] }, initial)
    await dav(device, 'DELETE', address, 403)
    const partial = await grant({ writeFields: ['$title'] }, expanded)
    await dav(device, 'GET', address, 200)
    assert.deepEqual(await busy(device, day), personal)
    await dav(device, 'PUT', address, 403, ics)
    await send(editor, 'sync', setup, 403)
    await grant({ readFields: ['$title'] }, partial)
    assert.equal(await exchangeStatus(), 403)
    assert.equal(await exchangeStatus(projected), 403)
    await send(editor, 'sync/devices', { action: 'preview', mapping: customMapping }, 403)
    await dav(device, 'GET', address, 403)
    await dav(device, 'REPORT', folder, 404, day, { depth: '1' })
    await send(editor, 'sync/export/meetings', undefined, 403)
    assert.equal((await fetch(link.url)).status, 404)
    console.log(
      'DAV issuance ceiling, restricted writes, free/busy row isolation, field revocation and feed withdrawal passed',
    )
  } finally {
    await Promise.all([owner.dispose(), editor.dispose()])
  }
}, pushEnv)
