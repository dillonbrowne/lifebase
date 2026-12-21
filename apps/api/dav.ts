import { createHash } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { app } from './http'
import { connected } from './sync'
import { origin } from './identity'
import { db, rootDB } from '../../packages/db'
import { Problem, save } from '../../packages/core/service'
import { dismissPersonal } from '../../packages/core/tasks-dav'
import { getConnInfo } from '@hono/node-server/conninfo'
import { meter } from '../../packages/observability'
import {
  resources,
  etag,
  renderResource,
  putResource,
  exportData,
  freeBusy,
  isCalendar,
  matchesCalendar,
  matchesCard,
  type Resource,
} from '../../packages/core/dav'
import { permits } from '../../packages/permissions/policy'
import {
  CalendarLimit,
  calendarWindow,
  type ComponentFilter,
  type CalendarPropertyFilter,
  type CalendarReport,
  type CalendarSelection,
} from '../../packages/core/calendar-report'

const xml = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
const href = (path: string) => `<d:href>${xml(path)}</d:href>`
const ns =
  'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="urn:ietf:params:xml:ns:carddav" xmlns:cs="http://calendarserver.org/ns/" xmlns:i="http://apple.com/ns/ical/"'
const envelope = (body: string) =>
  `<?xml version="1.0" encoding="utf-8"?><d:multistatus ${ns}>${body}</d:multistatus>`
const xmlType = { 'Content-Type': 'application/xml; charset=utf-8' }
const methods = 'OPTIONS, PROPFIND, REPORT, GET, HEAD, PUT, DELETE'
const root = '/dav/'
const principalPath = root + 'principal/'
const parser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: false,
  parseTagValue: false,
  processEntities: false,
  maxNestedTags: 24,
})
function object(v: unknown) {
  return z.record(z.string(), z.unknown()).catch({}).parse(v)
}
function array(v: unknown): unknown[] {
  return v === undefined ? [] : Array.isArray(v) ? v : [v]
}
function davRequest(body: string) {
  if (body.length > 1024 * 1024 || /<!DOCTYPE|<!ENTITY/i.test(body)) return
  try {
    if (body && XMLValidator.validate(body) !== true) return
    const input = object(body ? parser.parse(body) : { propfind: '' })
    const roots = Object.keys(input).filter((k) => !k.startsWith('?'))
    const request = roots[0]
    if (!request || roots.length !== 1) return
    return { request, detail: object(input[request]) }
  } catch {
    // Includes parser nesting limits and invalid XML names.
    return
  }
}
const calendarName = z
  .string()
  .regex(/^[A-Za-z0-9-]+$/)
  .toLowerCase()
const calendarProperty = z.strictObject({
  '@_name': calendarName,
  '@_novalue': z.enum(['yes', 'no']).default('no'),
})
const calendarComponent = z.strictObject({
  '@_name': calendarName,
  allprop: z.literal('').optional(),
  allcomp: z.literal('').optional(),
  prop: z.unknown().optional(),
  comp: z.unknown().optional(),
})
function selectComponent(input: unknown): [string, CalendarSelection] {
  const part = calendarComponent.parse(input)
  if (
    (part.allprop !== undefined && part.prop !== undefined) ||
    (part.allcomp !== undefined && part.comp !== undefined)
  )
    throw new Problem('Conflicting calendar selectors')
  const selection: CalendarSelection = {}
  // A bare component selects its entire subtree (e.g. VTIMEZONE).
  if (Object.keys(part).length > 1) {
    if (part.allprop === undefined) {
      selection.properties = new Map()
      for (const raw of array(part.prop)) {
        const prop = calendarProperty.parse(raw)
        selection.properties.set(prop['@_name'], prop['@_novalue'] !== 'yes')
      }
    }
    if (part.allcomp === undefined) {
      const nested = array(part.comp).map(selectComponent)
      selection.components = new Map(nested)
      if (selection.components.size !== nested.length) throw new Problem('Duplicate component selector')
    }
  }
  return [part['@_name'], selection]
}
const calendarInterval = z
  .strictObject({ '@_start': z.string(), '@_end': z.string() })
  .transform((v) => calendarWindow(v['@_start'], v['@_end']))
const timeRange = z
  .strictObject({ '@_start': z.string().optional(), '@_end': z.string().optional() })
  .refine((v) => v['@_start'] !== undefined || v['@_end'] !== undefined)
  .transform((v) => calendarWindow(v['@_start'], v['@_end']))
const freeBusyQuery = z.strictObject({ 'time-range': timeRange })
const dataRequest = z.strictObject({
  '@_content-type': z.literal('text/calendar').optional(),
  '@_version': z.literal('2.0').optional(),
  comp: z.unknown().optional(),
  expand: calendarInterval.optional(),
  'limit-recurrence-set': calendarInterval.optional(),
  'limit-freebusy-set': calendarInterval.optional(),
})
function calendarReport(input: unknown): CalendarReport | undefined {
  if (input === undefined || input === '') return undefined
  const options = dataRequest.parse(input)
  const report: CalendarReport = {}
  if (options.comp !== undefined) {
    const [name, selection] = selectComponent(options.comp)
    if (name !== 'vcalendar') throw new Problem('Select VCALENDAR first')
    report.selection = selection
  }
  if (options.expand) report.expand = options.expand
  if (options['limit-recurrence-set']) {
    if (report.expand) throw new Problem('Choose one recurrence mode')
    report.limit = options['limit-recurrence-set']
  }
  return report
}
function propertyFilter(raw: unknown) {
  const f = object(raw)
  const name = z
    .string()
    .regex(/^[\w.-]+$/)
    .parse(f['@_name'])
    .toLowerCase()
  const tests = array(f['text-match']).map((t) => {
    const match = object(t)
    const query = z
      .string()
      .parse(match['#text'] ?? t)
      .toLowerCase()
    const mode = z
      .enum(['equals', 'starts-with', 'ends-with', 'contains'])
      .default('contains')
      .parse(match['@_match-type'])
    return (v: string) => {
      const text = v.toLowerCase()
      const found =
        mode === 'equals'
          ? text === query
          : mode === 'starts-with'
            ? text.startsWith(query)
            : mode === 'ends-with'
              ? text.endsWith(query)
              : text.includes(query)
      return match['@_negate-condition'] === 'yes' ? !found : found
    }
  })
  return {
    name,
    match: (values: string[]) => {
      if ('is-not-defined' in f) return !values.length
      return values.some(
        (v) =>
          !tests.length ||
          (f['@_test'] === 'allof' ? tests.every((t) => t(v)) : tests.some((t) => t(v))),
      )
    },
  }
}
const namedFilter = z.strictObject({
  '@_name': calendarName,
  'is-not-defined': z.literal('').optional(),
})
const parameterCriteria = namedFilter.extend({ 'text-match': z.unknown().optional() })
const propertyCriteria = parameterCriteria.extend({
  'time-range': timeRange.optional(),
  'param-filter': z.unknown().optional(),
})
const componentCriteria = namedFilter.extend({
  'time-range': timeRange.optional(),
  'prop-filter': z.unknown().optional(),
  'comp-filter': z.unknown().optional(),
})
function checkAbsence(filter: z.infer<typeof namedFilter>) {
  const absent = filter['is-not-defined'] !== undefined
  if (absent && Object.keys(filter).length !== 2) throw new Problem('Conflicting absence test')
  return absent
}
const dateProperties = new Set([
  'completed',
  'created',
  'dtend',
  'dtstamp',
  'dtstart',
  'due',
  'last-modified',
])
function calendarPropertyFilter(input: unknown): CalendarPropertyFilter {
  const part = propertyCriteria.parse(input)
  checkAbsence(part)
  const range = part['time-range']
  if (range && (!dateProperties.has(part['@_name']) || part['text-match'] !== undefined))
    throw new Problem('Invalid property time range')
  const parameters = array(part['param-filter']).map((raw) => {
    const param = parameterCriteria.parse(raw)
    checkAbsence(param)
    return propertyFilter(param)
  })
  return { ...propertyFilter(part), range, parameters }
}
const parents: Record<string, string[]> = {
  vcalendar: [''],
  vevent: ['vcalendar'],
  vtodo: ['vcalendar'],
  vjournal: ['vcalendar'],
  vfreebusy: ['vcalendar'],
  vtimezone: ['vcalendar'],
  standard: ['vtimezone'],
  daylight: ['vtimezone'],
  valarm: ['vevent', 'vtodo'],
}
function componentFilter(input: unknown, parent = ''): ComponentFilter {
  const part = componentCriteria.parse(input)
  const name = part['@_name']
  const range = part['time-range']
  if (
    !(Object.hasOwn(parents, name) && parents[name]?.includes(parent)) &&
    !(parent && name.startsWith('x-'))
  )
    throw new Problem('Invalid calendar component hierarchy')
  if (range && !['vevent', 'valarm', 'vtodo', 'vjournal', 'vfreebusy'].includes(name))
    throw new Problem('Invalid component time range')
  return {
    name,
    range,
    absent: checkAbsence(part),
    properties: array(part['prop-filter']).map(calendarPropertyFilter),
    children: array(part['comp-filter']).map((child) => componentFilter(child, name)),
  }
}
const calendarFilter = z.strictObject({ 'comp-filter': z.unknown() })
const missing = (path: string) =>
  `<d:response>${href(path)}<d:status>HTTP/1.1 404 Not Found</d:status></d:response>`
const response = (path: string, values: Record<string, string>, requested: string[]) => {
  let ok = '',
    unknown = ''
  const list = requested.length ? requested : Object.keys(values)
  for (const prop of list) {
    const key = Object.keys(values).find((x) => x === prop || x.split(':')[1] === prop)
    if (key) ok += `<${key}>${values[key]}</${key}>`
    else if (/^[A-Za-z][\w.-]*$/.test(prop)) unknown += `<d:${prop}/>`
  }
  const status = (props: string, code: string) =>
    props
      ? `<d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 ${code}</d:status></d:propstat>`
      : ''
  return `<d:response>${href(path)}${status(ok, '200 OK')}${status(unknown, '404 Not Found')}</d:response>`
}
const tag = (s: string) => createHash('sha256').update(s).digest('hex')
const entries = (items: Resource[]) => Object.fromEntries(items.map((r) => [r.href, etag(r)]))
async function cursor(id: string, items: Resource[]) {
  const map = entries(items)
  const token = 'urn:lifebase:' + tag(id + JSON.stringify(map))
  await rootDB.execute(
    sql`insert into sync_cursors(connection,token,entries) values(${id},${token},${JSON.stringify(map)}::jsonb) on conflict do nothing`,
  )
  await rootDB.execute(
    sql`delete from sync_cursors where connection=${id} and token in (select token from sync_cursors where connection=${id} order by created desc offset 32)`,
  )
  return token
}
function basic(header: string | undefined) {
  const credentials = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(header ?? '')?.[1]
  const [user, token, extra] = Buffer.from(credentials ?? '', 'base64')
    .toString()
    .split(':')
  if (extra !== undefined || !user || !token) throw new Problem('Use an app password', 401)
  return { user, token }
}
for (const service of ['caldav', 'carddav'])
  app.all('/.well-known/' + service, (c) => c.redirect(root, 307))
app.all('/calendar/:file', async (c) => {
  if (!['HEAD', 'GET'].includes(c.req.method)) return c.body(null, 405)
  c.header('Cache-Control', 'private, no-store')
  c.header('Referrer-Policy', 'no-referrer')
  const token = /^([\w-]{43})\.ics$/.exec(c.req.param('file'))?.[1]
  if (!token) return c.body(null, 404)
  try {
    const body = await connected(token, undefined, 'GET', (d) => exportData(d, true))
    const etag = `"${tag(body)}"`
    c.header('ETag', etag)
    if (c.req.header('if-none-match') === etag) return c.body(null, 304)
    return c.body(body, 200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="calendar.ics"',
    })
  } catch (error) {
    if (error instanceof Problem) return c.body(null, error.status === 429 ? 429 : 404)
    throw error
  }
})
app.use('/dav/*', bodyLimit({ maxSize: 24 * 1024 * 1024 }))
const failures = new Map<string, { start: number; count: number }>()
const rejected = meter.createCounter('lifebase.sync.auth_failures')
app.all('/dav/*', async (c) => {
  c.header('Cache-Control', 'private, no-store')
  c.header('DAV', '1, 3, calendar-access, addressbook, sync-collection')
  c.header('Allow', methods)
  const method = c.req.method,
    path = c.req.path
  if (method === 'OPTIONS') return c.body(null, 204)
  if (c.req.header('origin') && c.req.header('origin') !== origin) return c.body(null, 403)
  let parsed: ReturnType<typeof davRequest>
  const peer = c.env ? (getConnInfo(c).remote.address ?? 'local') : 'local'
  const attempts = failures.get(peer)
  if (attempts && Date.now() - attempts.start >= 60000) failures.delete(peer)
  else if (attempts && attempts.count >= 60) return c.body(null, 429, { 'Retry-After': '60' })
  try {
    const { user, token } = basic(c.req.header('authorization'))
    return await connected(token, user, method, async (d, device) => {
      const cal = isCalendar(d) || !!d.todo
      const home = root + (cal ? 'calendars' : 'addressbooks') + '/'
      const folder = home + (d.todo ? device.id : d.slug) + '/'
      const type = cal ? 'text/calendar' : 'text/vcard'
      const address = (r: Resource) => folder + r.href
      const collection = [root, principalPath, home, folder].find(
        (x) => x === path || x.slice(0, -1) === path,
      )
      const file = path.startsWith(folder) ? path.slice(folder.length) : ''
      if (!collection && (!/^[\w@+.-]{1,240}$/.test(file) || file === '.' || file === '..'))
        return c.body(null, 404)
      if (method === 'REPORT' || method === 'PROPFIND') {
        parsed = davRequest((await c.req.text()).trim())
        if (!parsed) return c.body(null, 400)
      }
      if (method === 'REPORT' && parsed?.request === 'free-busy-query') {
        if (!cal || d.todo || collection === principalPath) return c.body(null, 403)
        if (!collection)
          return c.body(null, (await resources(d)).some((r) => r.href === file) ? 403 : 404)
        const range = freeBusyQuery.parse(parsed.detail)['time-range']
        const depth = z.enum(['0', '1', 'infinity']).parse(c.req.header('depth') ?? '0')
        // A device can descend only into its bound calendar. The home and
        // service root have no immediate calendar object children.
        const descend = depth === 'infinity' || (collection === folder && depth === '1')
        const visible = descend ? await resources(d) : []
        return c.body(freeBusy(d, visible, range), 200, { 'Content-Type': type + '; charset=utf-8' })
      }
      if (method === 'PUT' || method === 'DELETE') {
        if (!file || !device.write) return c.body(null, 403)
        await db.execute(sql`select pg_advisory_xact_lock(27414839,hashtext(${device.kind + file}))`)
      }
      const items = await resources(d)
      const current = items.find((x) => x.href === file)
      const match = c.req
        .header('if-match')
        ?.split(',')
        .map((x) => x.trim())
      const none = c.req
        .header('if-none-match')
        ?.split(',')
        .map((x) => x.trim())
      if (match && (!current || (!match.includes('*') && !match.includes(etag(current)))))
        return c.body(null, 412)
      if (none && current && (none.includes('*') || none.includes(etag(current))))
        return c.body(null, method === 'GET' || method === 'HEAD' ? 304 : 412)
      if (method === 'PUT') {
        const body = await c.req.text()
        const result = await putResource(d, body, file, current)
        c.header('Location', address(result))
        c.header('ETag', etag(result))
        return c.body(null, current ? 204 : 201)
      }
      if (!collection && !current) return c.body(null, 404)
      if (method === 'DELETE' && current) {
        if (d.todo?.personal) {
          await dismissPersonal(current)
          return c.body(null, 204)
        }
        if (!device.trash || !permits('records.archive', d.slug)) return c.body(null, 403)
        await save({ trashed: true, version: current.entry.version }, 'DAV', current.entry.id)
        await db.execute(sql`delete from sync_resources where record=${current.entry.id}`)
        return c.body(null, 204)
      }
      if (method === 'GET' || method === 'HEAD') {
        if (!current && collection !== folder) return c.body(null, 405)
        const output = current ? await renderResource(d, current) : await exportData(d)
        return c.body(output, 200, {
          'Content-Type': type + '; charset=utf-8',
          ETag: current ? etag(current) : `"${tag(output)}"`,
        })
      }
      if (!parsed) return c.body(null, 405)
      const { request, detail } = parsed
      const props = object(detail['prop'])
      const requested = Object.keys(props)
      const report = cal && method === 'REPORT' ? calendarReport(props['calendar-data']) : undefined
      const multi = (s: string) => c.body(envelope(s), 207, xmlType)
      const properties = async (r: Resource) => {
        const data = cal ? 'calendar-data' : 'address-data'
        const values: Record<string, string> = {
          'd:resourcetype': '',
          'd:getetag': etag(r),
          'd:displayname': xml(r.entry.title),
          'd:getcontenttype': type + '; charset=utf-8',
          'd:getlastmodified': new Date(r.entry.updated).toUTCString(),
        }
        const length = requested.includes('getcontentlength')
        const content = requested.includes(data) && (!cal || method === 'REPORT')
        const full = length || (content && !report) ? await renderResource(d, r) : undefined
        if (length && full !== undefined) values['d:getcontentlength'] = String(Buffer.byteLength(full))
        if (content)
          values[(cal ? 'c:' : 'a:') + data] = xml(
            report ? await renderResource(d, r, report) : (full ?? ''),
          )
        return response(address(r), values, requested)
      }
      const members = async (rows: Resource[]) => {
        const result = []
        for (const r of rows) result.push(await properties(r))
        return result.join('')
      }
      const prefix = cal ? 'c:calendar' : 'a:addressbook'
      const supported = (name: string) =>
        `<d:supported-report><d:report><${name}/></d:report></d:supported-report>`
      const busyReport = cal && !d.todo ? supported('c:free-busy-query') : ''
      const reports =
        [prefix + '-query', prefix + '-multiget', 'd:sync-collection'].map(supported).join('') +
        busyReport
      const info = async (url: string) => {
        const values: Record<string, string> = {
          'd:resourcetype':
            url === principalPath
              ? '<d:principal/>'
              : '<d:collection/>' + (url === folder ? `<${prefix}/>` : ''),
          'd:displayname': xml(url === folder ? d.label : 'Lifebase'),
          'd:current-user-principal': href(principalPath),
          'd:principal-URL': href(principalPath),
          'd:owner': href(principalPath),
          [prefix + '-home-set']: href(home),
          'd:current-user-privilege-set':
            '<d:privilege><d:read/></d:privilege>' +
            (device.write ? '<d:privilege><d:write/></d:privilege>' : ''),
        }
        if (cal && !d.todo && url !== principalPath) {
          values['d:supported-report-set'] = busyReport
          values['d:current-user-privilege-set'] += '<d:privilege><c:read-free-busy/></d:privilege>'
        }
        if (url === folder) {
          const token = await cursor(device.id, items)
          values['d:sync-token'] = token
          values['cs:getctag'] = token
          values['d:supported-report-set'] = reports
          if (cal) {
            values['c:supported-calendar-component-set'] = d.todo
              ? '<c:comp name="VTODO"/>'
              : '<c:comp name="VEVENT"/>'
            values['c:supported-calendar-data'] =
              '<c:calendar-data content-type="text/calendar" version="2.0"/>'
            values['i:calendar-color'] = xml(d.color + 'FF')
          } else
            values['a:supported-address-data'] =
              '<a:address-data-type content-type="text/vcard" version="3.0"/><a:address-data-type content-type="text/vcard" version="4.0"/>'
        }
        return response(url, values, requested)
      }
      if (method === 'PROPFIND') {
        if (current) return multi(await properties(current))
        if (!collection) return c.body(null, 404)
        if (c.req.header('depth') === 'infinity') return c.body(null, 403)
        let result = await info(collection)
        if (c.req.header('depth') !== '0') {
          if (collection === root) result += (await info(principalPath)) + (await info(home))
          if (collection === home) result += await info(folder)
          if (collection === folder) result += await members(items)
        }
        return multi(result)
      }
      if (collection !== folder) return c.body(null, 403)
      if (request === 'sync-collection') {
        const last = detail['sync-token']
        let prior: Record<string, string> = {}
        if (last) {
          if (typeof last !== 'string') return c.body(null, 400)
          const [row] = await rootDB.execute(
            sql`select entries from sync_cursors where connection=${device.id} and token=${last}`,
          )
          if (!row) return c.body(`<d:error ${ns}><d:valid-sync-token/></d:error>`, 403, xmlType)
          prior = z.record(z.string(), z.string()).parse(row['entries'])
        }
        const now = entries(items)
        const removed = Object.keys(prior)
          .filter((k) => !Object.hasOwn(now, k))
          .map((k) => missing(folder + k))
          .join('')
        const changed = items.filter((r) => prior[r.href] !== etag(r))
        return multi(
          removed +
            (await members(changed)) +
            `<d:sync-token>${await cursor(device.id, items)}</d:sync-token>`,
        )
      }
      const target = cal ? 'calendar' : 'addressbook'
      if (request === target + '-multiget') {
        const wanted = [
          ...new Set(array(detail['href']).filter((v): v is string => typeof v === 'string')),
        ]
        const index = new Map(items.map((r) => [address(r), r]))
        const results = []
        for (const url of wanted) {
          if (!URL.canParse(url, origin)) return c.body(null, 400)
          const row = index.get(new URL(url, origin).pathname)
          results.push(row ? await properties(row) : missing(url))
        }
        return multi(results.join(''))
      }
      if (request !== target + '-query') return c.body(null, 403)
      if (cal) {
        let filter: ComponentFilter
        try {
          filter = componentFilter(calendarFilter.parse(detail['filter'])['comp-filter'])
        } catch (error) {
          if (error instanceof z.ZodError || error instanceof Problem)
            return c.body(`<d:error ${ns}><c:valid-filter/></d:error>`, 403, xmlType)
          throw error
        }
        return multi(await members(items.filter((r) => matchesCalendar(d, r, filter))))
      }
      const conditions = object(detail['filter'])
      const filters = array(conditions['prop-filter']).map(propertyFilter)
      if (!filters.length) return multi(await members(items))
      const selected: Resource[] = []
      for (const r of items)
        if (await matchesCard(d, r, filters, conditions['@_test'] === 'allof')) selected.push(r)
      return multi(await members(selected))
    })
  } catch (error) {
    if (error instanceof CalendarLimit)
      return c.body(`<d:error ${ns}><d:number-of-matches-within-limits/></d:error>`, 507, xmlType)
    // A valid device with no current collection access must not discover
    // the target via a free-busy query (RFC 4791 §7.10).
    if (
      method === 'REPORT' &&
      error instanceof Problem &&
      (error.status === 403 || error.status === 409)
    ) {
      parsed ??= davRequest((await c.req.text()).trim())
      if (parsed?.request === 'free-busy-query') return c.body(null, 404)
    }
    if (error instanceof Problem && error.status === 401) {
      if (c.req.header('authorization')) {
        if (failures.size >= 4096) failures.delete(failures.keys().next().value ?? '')
        const bucket = failures.get(peer) ?? { start: Date.now(), count: 0 }
        bucket.count++
        failures.set(peer, bucket)
        rejected.add(1, { protocol: 'dav' })
      }
      c.header('WWW-Authenticate', 'Basic realm="Lifebase", charset="UTF-8"')
      return c.body(null, 401)
    }
    if (error instanceof z.ZodError) return c.body(null, 400)
    throw error
  }
})
