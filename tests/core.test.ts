import { expect, it } from 'vitest'
import { excerpt, rowText, summary } from '../apps/studio/records/summary'
import { appleProfile } from '../apps/studio/device-profile'
import { decode, encode, node as n, tag as t, InvalidMessage } from '../packages/core/exchange/wbxml'
import { changes, render } from '../packages/core/exchange/records'
import { reconcile } from '../apps/studio/offline-vault'
import { connectionInput, pushCommand, suggestedTasks } from '../packages/contracts/sync'
import ICAL from 'ical.js'
import {
  calendarData,
  calendarWindow,
  calendarIntersects,
  calendarMatches,
  type ComponentFilter,
  freeBusyComponent,
} from '../packages/core/calendar-report'
import {
  compileObjectSchema,
  mentions,
  definition,
  enabledLayouts,
  folderPath,
  hierarchyEnabled,
  preferences,
  record,
  layouts,
} from '../packages/contracts'
import { ancestors, descendants, folderPaths, outline } from '../packages/contracts/hierarchy'
import { money, timezone } from '../packages/contracts/structured'
import { catalog, object, property, defineModule, planModule } from '../packages/module-sdk'
import { library } from '../packages/module-sdk/library'

it('previews prose without Markdown, attachment paths, embed commands or broken words', () => {
  expect(
    excerpt(
      '## **Roadmap**\n\n- [ ] Visit [[Japan trip]]\n- [Read](https://example.org)\n\n![Photo](/api/v1/files/key)\n{{view:tasks}}',
    ),
  ).toBe('Roadmap · Visit Japan trip Read')
  expect(excerpt('hello **world** 👋', 13)).toBe('hello world 👋')
  expect(excerpt('hello **world** 👋', 12)).toBe('hello world…')
  expect(rowText('ingredients', { quantity: '1 1/2', unit: 'cups', ingredient: 'flour' })).toBe(
    '1½ cups flour',
  )
  const d = object('Media', 'Photo', 'Image', '#336688', [
    property('File', 'file'),
    property('Steps', 'steps'),
  ])
  const r = record.parse({
    id: crypto.randomUUID(),
    kind: d.slug,
    title: 'x',
    created: 'today',
    updated: 'today',
    version: 1,
    data: { file: '/api/v1/files/private', steps: { rows: [{ instruction: 'long content' }] } },
  })
  expect(summary(d, r).map((x) => x.label)).toEqual(['Steps: 1'])
})
it('rebases offline title changes without replacing newer text or rich documents', () => {
  const row = record.parse({
    id: crypto.randomUUID(),
    title: 'Original',
    body: 'Text',
    kind: 'notes',
    version: 1,
    created: 'today',
    updated: 'today',
  })
  const local = { ...row, editable: true, draft: { title: 'Offline', body: 'Text' } }
  expect(reconcile(local, { ...row, body: 'Online', version: 2 })).toEqual({
    version: 2,
    title: 'Offline',
  })
  expect(reconcile(local, { ...row, title: 'Online', version: 2 })).toBe('conflict')
  expect(reconcile(local, { ...row, doc: { type: 'doc' } })).toBe('blocked')
  expect(reconcile(local, { ...row, trashed: true })).toBe('blocked')
})
it('creates HTTPS account profiles without copying reusable credentials', () => {
  const phone = crypto.randomUUID()
  const connection = {
    id: crypto.randomUUID(),
    label: 'Phone & <tablet>',
    protocol: 'reminders' as const,
    password: 'never-copy-this',
  }
  const xml = appleProfile('https://example.org:8443/', phone, [connection])
  expect(xml).toContain('<integer>8443</integer>')
  expect(xml).toContain('Phone &amp; &lt;tablet&gt;')
  expect(xml).toContain(connection.id)
  expect(xml).not.toMatch(/password|never-copy-this/i)
  const services = [{ service: 'Tasks' as const, kind: 'tasks', write: true, trash: false }]
  const eas = appleProfile('https://example.org', phone, [
    { ...connection, protocol: 'exchange', services },
  ])
  expect(eas).toContain('com.apple.eas.account')
  expect(eas).toContain(connection.id + '@example.org')
  expect(eas).toContain('<key>EnableReminders</key><true/>')
  expect(eas).toContain('<key>EnableMail</key><false/>')
  expect(eas).toContain('<key>EnableNotes</key><false/>')
  expect(eas).not.toMatch(/password|never-copy-this/i)
  const input = { label: 'Phone', protocol: 'exchange', kind: 'tasks', services }
  expect(connectionInput.safeParse(input).success).toBe(true)
  for (const overrides of [
    { services: [] },
    { services: [...services, ...services] },
    { protocol: 'caldav' },
    { write: true },
    { folder: 'Secret' },
    { services: [{ ...services[0], write: false, trash: true }] },
  ])
    expect(connectionInput.safeParse({ ...input, ...overrides }).success).toBe(false)
  expect(() => appleProfile('http://example.org', phone, [connection])).toThrow()
  expect(() =>
    appleProfile('https://example.org', phone, [{ ...connection, protocol: 'subscription' }]),
  ).toThrow()
})
it('encodes an independent FolderSync fixture and rejects malformed WBXML', () => {
  const fixture = Buffer.from('03016a00000756520330000101', 'hex')
  const root = n(t.FolderSync, [n(t.FolderKey, 0)])
  expect(encode(root)).toEqual(fixture)
  expect(decode(fixture)).toEqual(root)
  for (const invalid of [
    fixture.subarray(0, -1),
    fixture.subarray(0, -3),
    Buffer.concat([fixture, fixture]),
    Buffer.from('03016a0045c3ff', 'hex'),
    Buffer.from('03016a004503fe0001', 'hex'),
  ])
    expect(() => decode(invalid)).toThrow(InvalidMessage)
})
it('round trips calendar instants across DST without losing custom fields or rich content', () => {
  const d = object('Meetings', 'Meeting', 'Calendar', '#336688', [
    property('Date', 'date'),
    property('Start', 'time'),
    property('End date', 'date'),
    property('End', 'time'),
    property('Time zone', 'timezone'),
  ])
  const folder = { d, kind: d.slug, service: 'Calendar' as const, write: true, trash: false }
  const r = record.parse({
    id: crypto.randomUUID(),
    kind: d.slug,
    title: 'Morning',
    body: 'Protected',
    doc: { type: 'doc' },
    version: 2,
    created: '2026-02-01',
    updated: '2026-02-01',
    data: {
      date: '2026-03-08',
      start: '01:30',
      end: '03:30',
      time_zone: 'America/New_York',
      custom: 'Keep',
    },
  })
  const app = render(folder, r)
  expect(app.children.find((x) => x.id === t.Start)?.value).toBe('20260308T063000Z')
  expect(app.children.find((x) => x.id === t.End)?.value).toBe('20260308T073000Z')
  expect(changes(folder, app, r).data).toMatchObject(r.data)
  expect(() =>
    changes(folder, n(t.ApplicationData, [n(t.Body, [n(t.BodyType, 1), n(t.Data, 'Replacement')])]), r),
  ).toThrow(InvalidMessage)
})
it('validates push services without throwing on malformed endpoints', () => {
  const accepts = (endpoint: string) =>
    pushCommand.safeParse({ action: 'unsubscribe', endpoint }).success
  for (const host of ['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com']) {
    expect(accepts(`https://${host}/subscription`)).toBe(true)
    for (const bad of [
      `https://${host}.example.org/`,
      `https://${host}:9000/`,
      `https://${host}@example.org/`,
      `http://${host}/`,
    ])
      expect(accepts(bad)).toBe(false)
  }
  expect(accepts('not a url')).toBe(false)
})
it('suggests custom checkbox completion and requires a date for time mapping', () => {
  const d = object('Chores', 'Chore', 'List', '#aaaaaa', [
    property('Finished', 'checkbox'),
    property('Deadline', 'date'),
  ])
  const input = { protocol: 'reminders', label: 'Home', kind: d.slug, mapping: suggestedTasks(d) }
  expect(connectionInput.parse(input)).toMatchObject({
    write: false,
    mapping: { status: 'finished', due: 'deadline' },
  })
  expect(
    connectionInput.safeParse({ ...input, mapping: { status: 'finished', time: 'alarm' } }).success,
  ).toBe(false)
})
import { initial } from '../packages/core/seed'
import { computeRows, select } from '../packages/core/query'
import { retention } from '../packages/contracts/backups'
import { scaleQuantity, globMatches, checklist } from '../packages/contracts/productivity'
import { amount, formatAmount } from '../packages/contracts/finance'
import { nextReminder } from '../packages/core/reminders'
import { accentPair, accents, selectedColor } from '../packages/ui/accent'

it('rolls up only visible live records, in source order, once per linked id', () => {
  const def = object('Projects', 'Project', 'Book', '#345678', [
    property('Tasks', 'relation', [], 'tasks'),
    { ...property('Names', 'rollup'), expression: 'lookup name tasks' },
    { ...property('Hours', 'rollup'), expression: 'sum hours tasks' },
  ])
  const make = (title: string, hours: number) =>
    record.parse({
      kind: 'tasks',
      id: crypto.randomUUID(),
      title,
      created: 'today',
      updated: 'today',
      version: 1,
      data: { hours },
    })
  const first = make('one', 2),
    second = make('two', 3),
    trashed = { ...make('old', 7), trashed: true }
  const project = {
    ...make('view', 1),
    kind: 'projects',
    data: { tasks: [second.id, first.id, trashed.id, crypto.randomUUID()] },
    parent: second.id,
  }
  expect(computeRows([project], def, [first, trashed, second])[0]?.data).toMatchObject({
    names: ['one', 'two'],
    hours: 5,
  })
  expect(computeRows([project], def, [second])[0]?.data).toMatchObject({ names: ['two'], hours: 3 })
})

it('keeps existing accent choices and validates personal colors even while monochrome', () => {
  const prefs = initial(false).prefs
  expect(selectedColor(prefs)).toBe(accents.Forest)
  expect(accentPair(selectedColor({ accent: 'Indigo' }))).toEqual({ light: '#4946a6', dark: '#b9b8ff' })
  expect(accentPair(selectedColor({ accent: 'Clay' }))).toEqual({ light: '#934627', dark: '#ffb99c' })
  expect(selectedColor({ accent: 'Mono' })).toBe(accents.Forest)
  expect(selectedColor(preferences.parse({ ...prefs, accent: 'Mono', accentColor: '#AB102F' }))).toBe(
    '#ab102f',
  )
  for (const accentColor of ['#000', '#12345600', 'blue', '#g12345', '#fff; color:red', null])
    expect(preferences.safeParse({ ...prefs, accent: 'Mono', accentColor }).success).toBe(false)
})

it('maintains AA text contrast on paper, hover surfaces and tinted selections across the color range', () => {
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const luminance = (channels: number[]) =>
    channels.reduce((total, byte, i) => {
      const channel = byte / 255
      const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      return total + linear * (i === 0 ? 0.2126 : i === 1 ? 0.7152 : 0.0722)
    }, 0)
  const colors: string[] = Object.values(accents)
  for (const a of ['00', '40', '80', 'c0', 'ff'])
    for (const b of ['00', '40', '80', 'c0', 'ff'])
      for (const c of ['00', '40', '80', 'c0', 'ff']) colors.push('#' + a + b + c)
  for (const color of colors) {
    const pair = accentPair(color)
    for (const mode of ['light', 'dark'] as const) {
      const paper = mode === 'light' ? 255 : 20
      const accent = rgb(pair[mode])
      const tint = accent.map((x) => Math.round(0.09 * x + 0.91 * paper))
      for (const surface of [
        Array<number>(3).fill(paper),
        rgb(mode === 'light' ? '#ededed' : '#272727'),
        tint,
      ]) {
        const a = luminance(accent) + 0.05
        const b = luminance(surface) + 0.05
        expect(Math.max(a / b, b / a), `${mode} ${color}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  }
})

it('distinguishes local-day alarms from elapsed hours across the fall DST transition', () => {
  const doc = (trigger: string) =>
    ICAL.Component.fromString(`BEGIN:VCALENDAR
BEGIN:VEVENT
UID:fall-back
DTSTART;TZID=America/New_York:20261101T100000
BEGIN:VALARM
TRIGGER:${trigger}
ACTION:DISPLAY
DESCRIPTION:Reminder
END:VALARM
END:VEVENT
END:VCALENDAR`)
  const component = (
    name: string,
    children: ComponentFilter[],
    range?: ReturnType<typeof calendarWindow>,
  ): ComponentFilter => ({ name, children, range, absent: false, properties: [] })
  const before = calendarWindow('20261031T140000Z', '20261031T140001Z')
  const filter = component('vcalendar', [component('vevent', [component('valarm', [], before)])])
  expect(calendarMatches(doc('-P1D'), filter)).toBe(true)
  expect(calendarMatches(doc('-PT24H'), filter)).toBe(false)
})
it('merges busy and tentative periods independently, omitting transparent and zero-length events', () => {
  const event = (start: string, duration: string, extra = '') =>
    ICAL.Component.fromString(
      [
        'BEGIN:VCALENDAR',
        'BEGIN:VEVENT',
        `UID:${crypto.randomUUID()}`,
        `DTSTART:20320101T${start}00Z`,
        duration && `DURATION:${duration}`,
        extra,
        'END:VEVENT',
        'END:VCALENDAR',
      ]
        .filter(Boolean)
        .join('\r\n'),
    )
  const range = calendarWindow('20320101T090000Z', '20320101T120000Z')
  const doc = freeBusyComponent(
    [
      event('1000', 'PT30M'),
      event('0915', 'PT1H', 'STATUS:TENTATIVE'),
      event('0800', 'PT2H'),
      event('0800', 'PT2H'),
      event('1015', 'PT1H', 'STATUS:CONFIRMED'),
      event('1000', 'PT3H', 'STATUS:TENTATIVE'),
      event('0900', 'PT4H', 'TRANSP:TRANSPARENT'),
      event('1145', ''),
    ],
    range,
  )
  expect(doc.getAllProperties('freebusy').map((p) => p.toICALString())).toEqual([
    'FREEBUSY;FBTYPE=BUSY:20320101T090000Z/20320101T111500Z',
    'FREEBUSY;FBTYPE=BUSY-TENTATIVE:20320101T091500Z/20320101T120000Z',
  ])
})
it('compares inclusive UTC recurrence cutoffs to local wall time across DST', () => {
  const calendar = (until: string) =>
    ICAL.Component.fromString(`BEGIN:VCALENDAR
BEGIN:VEVENT
UID:daily
DTSTART;TZID=America/New_York:20260307T101500
DURATION:P1D
RRULE:FREQ=DAILY;UNTIL=${until}
END:VEVENT
END:VCALENDAR`)
  const last = calendarWindow('20260308T141500Z', '20260308T141501Z')
  expect(calendarIntersects(calendar('20260308T141459Z'), last)).toBe(false)
  expect(calendarIntersects(calendar('20260308T141500Z'), last)).toBe(true)
  const expand = calendarWindow('20260301T000000Z', '20260401T000000Z')
  const doc = calendarData(calendar('20260308T141500Z'), { expand })
  expect(doc.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v).endDate.toString())).toEqual([
    '2026-03-08T14:15:00Z',
    '2026-03-09T14:15:00Z',
  ])
})
it('uses a period-specific duration when an RDATE overlaps a generated occurrence', () => {
  const doc = ICAL.Component.fromString(`BEGIN:VCALENDAR
BEGIN:VEVENT
UID:longer
DTSTART:20260307T120000Z
DURATION:PT1H
RRULE:FREQ=DAILY;COUNT=2
RDATE;VALUE=PERIOD:20260308T120000Z/PT2H
END:VEVENT
END:VCALENDAR`)
  const expand = calendarWindow('20260308T133000Z', '20260308T140000Z')
  expect(calendarIntersects(doc, expand)).toBe(true)
  const rows = calendarData(doc, { expand }).getAllSubcomponents('vevent')
  expect(rows.map((row) => new ICAL.Event(row).endDate.toString())).toEqual(['2026-03-08T14:00:00Z'])
})
it('keeps recurring reminders at local time through DST and skips missed short months', () => {
  expect(
    nextReminder('2026-03-07T14:00:00Z', 'America/New_York', 'Daily', new Date('2026-03-07T15:00:00Z')),
  ).toBe('2026-03-08T13:00:00Z')
  expect(nextReminder('2026-01-31T09:00:00Z', 'UTC', 'Monthly', new Date('2026-02-28T10:00:00Z'))).toBe(
    '2026-03-31T09:00:00Z',
  )
})
it('keeps exact fractional quantities when scaling and resets each packing run independently', () => {
  expect(scaleQuantity('1 1/2', 4, 3)).toBe('1 1/8')
  expect(scaleQuantity('0.1', 3, 10)).toBe('1/3')
  expect(scaleQuantity('3/4', 3, 8)).toBe('2')
  expect(() => scaleQuantity('1/0', 1, 2)).toThrow()
  const source = {
    rows: [
      { item: 'Passport', done: true },
      { item: 'Boots', condition: 'Snow' },
      { item: 'Camera', optional: true },
    ],
  }
  expect(checklist(source, [], false)).toEqual([{ item: 'Passport', done: false }])
  expect(checklist(source, ['Snow'])).toHaveLength(3)
  expect(source.rows[0]?.done).toBe(true)
})
it('resolves directory-aware Codex globs and literal punctuation', () => {
  expect(globMatches('src/**/*.ts', 'src/index.ts')).toBe(true)
  expect(globMatches('src/**/*.ts', 'src/one/two/index.ts')).toBe(true)
  expect(globMatches('src/*.ts', 'src/a/index.ts')).toBe(false)
  expect(globMatches('*.test.ts', 'lib/abc.test.ts')).toBe(true)
  expect(globMatches('*.ts', 'appXts')).toBe(false)
})
it('adds and formats money above safe integer precision without rounding', () => {
  expect(formatAmount('USD', amount('USD 999999999999999.09').units + amount('USD 0.02').units)).toBe(
    'USD 999999999999999.11',
  )
  expect(formatAmount('KWD', amount('KWD -0.001').units)).toBe('KWD -0.001')
  expect(formatAmount('JPY', amount('JPY 150').units)).toBe('JPY 150')
})
it('protects daily, weekly and monthly backups across the year boundary', () => {
  const names = ['2027-01-02', '2027-01-01', '2026-12-31', '2026-12-27', '2026-11-30'].map(
    (day) => `lifebase-${day}T03-00-00-000Z`,
  )
  expect(retention([...names, 'other-data'], { keep: 1, daily: 2, weekly: 2, monthly: 3 })).toEqual([])
  expect(retention(names, { keep: 1, daily: 1, weekly: 2, monthly: 2 })).toEqual([names[1], names[4]])
})
it('chooses hierarchy defaults per object and honors explicit overrides and adopted modules', () => {
  const d = object('Library', 'Title', 'BookOpen', '#123456')
  expect(hierarchyEnabled(d)).toBe(false)
  expect(hierarchyEnabled({ ...d, hierarchy: true })).toBe(true)
  for (const slug of ['books', 'people', 'contacts', 'recipes', 'notes']) {
    expect(hierarchyEnabled({ ...d, slug })).toBe(true)
    expect(hierarchyEnabled({ ...d, slug, hierarchy: false })).toBe(false)
  }
  expect(
    hierarchyEnabled({ ...d, module: { id: 'books', source: 'books', fields: {}, version: 1 } }),
  ).toBe(true)
  expect(definition.parse(d)).not.toHaveProperty('hierarchy')
})
it('rejects ambiguous paths while accepting root, Unicode and nested names', () => {
  for (const path of ['', 'Travel/日本/京都', 'Library/Design: 2026', Array(24).fill('x').join('/')])
    expect(folderPath.safeParse(path).success).toBe(true)
  for (const path of [
    '/',
    'A//B',
    '../A',
    'A/.',
    'A/ B',
    'A\\B',
    'A\nB',
    'x'.repeat(101),
    Array(25).fill('x').join('/'),
  ])
    expect(folderPath.safeParse(path).success).toBe(false)
})
it('builds a scoped outline without losing filtered children or leaking hidden ancestors', () => {
  const make = (title: string, parent: string | null = null, path = 'Library/Fiction') =>
    record.parse({
      kind: 'books',
      title,
      id: crypto.randomUUID(),
      parent,
      folderPath: path,
      created: '',
      updated: '',
      version: 1,
    })
  const root = make('Series'),
    child = make('Volume', root.id),
    leaf = make('Appendix', child.id)
  const other = make('Interview', root.id, 'Research')
  const rows = [leaf, other, child, root]
  expect([...folderPaths(rows)]).toEqual([
    ['Library', 3],
    ['Library/Fiction', 3],
    ['Research', 1],
  ])
  expect(outline(rows, new Set()).map((x) => [x.title, x.depth])).toEqual([
    ['Library', 0],
    ['Fiction', 1],
    ['Series', 2],
    ['Volume', 3],
    ['Appendix', 4],
    ['Research', 0],
    ['Interview', 1],
  ])
  expect(outline(rows, new Set([root.id, 'folder:Research'])).map((x) => x.title)).toEqual([
    'Library',
    'Fiction',
    'Series',
    'Research',
  ])
  expect(outline([leaf, child], new Set()).map((x) => x.title)).toEqual([
    'Library',
    'Fiction',
    'Volume',
    'Appendix',
  ])
  expect(ancestors(rows, leaf)).toEqual([root, child])
  expect(ancestors([leaf], leaf)).toEqual([])
  expect(descendants(rows, root.id)).toEqual(new Set(rows.map((x) => x.id)))
  expect(descendants([child, { ...root, parent: child.id }], root.id)).toEqual(
    new Set([root.id, child.id]),
  )
})
it.each([false, true])('starts with every built-in module enabled (sample: %s)', (sample) => {
  const w = initial(sample)
  expect(w.objects.every((d) => d.enabled)).toBe(true)
  expect(new Set(w.objects.map((d) => d.slug)).size).toBe(w.objects.length)
  for (const kit of library) {
    const bound = w.objects.filter((d) => d.module?.id === kit.id)
    expect(new Set(bound.map((d) => d.module?.source))).toEqual(
      new Set(kit.manifest.objects.map((d) => d.slug)),
    )
    expect(bound.every((d) => d.module?.version === kit.manifest.package?.revision)).toBe(true)
  }
  expect(w.objects.find((d) => d.slug === 'people')?.fields.map((f) => f.key)).toContain('company')
  expect(w.records.length > 0).toBe(sample)
})
it('keeps legacy layouts and rejects missing defaults or duplicate enabled views', () => {
  const d = object('People', 'Person', 'Users', '#123456')
  expect(enabledLayouts(d)).toEqual(layouts)
  for (const enabledLayouts of [[], ['List'], ['Table', 'Table']])
    expect(definition.safeParse({ ...d, enabledLayouts }).success).toBe(false)
  expect(initial(false).objects.find((x) => x.slug === 'people')?.enabledLayouts).toEqual([
    'List',
    'Table',
    'Gallery',
  ])
})
it('validates structured property rows and exact currency precision', () => {
  const schema = compileObjectSchema(
    object('Recipes', 'Recipe', 'Coffee', '#123456', [
      property('Ingredients', 'ingredients'),
      property('Steps', 'steps'),
      property('Position', 'coordinates'),
    ]),
  )
  const data = {
    ingredients: { rows: [{ ingredient: 'Flour', quantity: '1 1/2', unit: 'cup' }] },
    steps: { rows: [{ instruction: 'Bake', minutes: 30 }] },
  }
  expect(schema.parse(data)).toEqual(data)
  for (const next of [
    { ingredients: { rows: [{ ingredient: 'Sugar', quantity: '1/0' }] } },
    { steps: { rows: [{ instruction: 'Bake', minutes: -1 }] } },
    { position: { rows: [{ latitude: 92, longitude: 0 }] } },
    { steps: { rows: [{ instruction: 'Stir', extra: 1 }] } },
  ])
    expect(schema.safeParse(next).success).toBe(false)
  for (const v of ['USD 19.90', 'JPY 300', 'KWD 1.999']) expect(money.safeParse(v).success).toBe(true)
  for (const v of ['USD 1.255', 'JPY 0.01', 'XXX 20', 'USD 1e3'])
    expect(money.safeParse(v).success).toBe(false)
  expect(timezone.safeParse('America/Chicago').success).toBe(true)
  expect(timezone.safeParse('America/Nope').success).toBe(false)
})
it('rewires module relations to adopted objects and rejects ambiguous mappings', () => {
  const existing = object('Friends', 'Friend', 'Users', '#123456', [property('Name')])
  const source = object('People', 'Person', 'Users', '#654321', [property('First'), property('Last')])
  const company = object('Companies', 'Company', 'Box', '#654321', [
    property('Staff', 'relation', [], 'people'),
  ])
  function build(fields: Record<string, string>) {
    return planModule(
      defineModule({
        name: 'Directory',
        version: '1',
        objects: [source, company],
        package: {
          id: 'directory',
          revision: 1,
          bindings: { people: { target: 'friends', from: 0, fields } },
        },
      }),
      [existing],
    )
  }
  expect(build({ first: 'name' })[1]?.fields[0]?.target).toBe('friends')
  expect(() => build({ first: 'name', last: 'name' })).toThrow(/Conflicting/)
  expect(existing.fields).toHaveLength(1)
})
it('rejects out-of-range ratings and undeclared properties', () => {
  const books = catalog.find((d) => d.slug === 'books')
  if (!books) throw Error()
  const schema = compileObjectSchema(books)
  expect(schema.safeParse({ rating: 6 }).success).toBe(false)
  expect(schema.safeParse({ rating: 5, undeclared: true }).success).toBe(false)
})
it('finds links with aliases, headings, and stable block IDs', () => {
  expect(mentions('[[Tokyo#Food]] [[Tokyo#^123|plan]] and [URL](url)')).toEqual(['tokyo', 'tokyo'])
})
it('uses relative dates in saved views without including completed tasks', () => {
  const w = initial(true)
  expect(
    select(w.records, {
      kind: 'tasks',
      filters: [
        { field: 'status', op: 'is not', value: 'Done' },
        { field: 'due', op: 'is', value: '@today' },
      ],
      sort: 'title',
      desc: false,
    }),
  ).toHaveLength(3)
})
