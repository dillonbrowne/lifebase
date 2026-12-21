import ICAL from 'ical.js'
import { Temporal } from '@js-temporal/polyfill'
import { Problem } from './service'

type Component = InstanceType<typeof ICAL.Component>
type Time = InstanceType<typeof ICAL.Time>
type Duration = InstanceType<typeof ICAL.Duration>
type Event = InstanceType<typeof ICAL.Event>
type Property = InstanceType<typeof ICAL.Property>
export type CalendarSelection = {
  properties?: Map<string, boolean>
  components?: Map<string, CalendarSelection>
}
export type CalendarWindow = { from: number; to: number }
export class CalendarLimit extends Problem {
  constructor() {
    super('Recurrence expansion limit exceeded')
  }
}
export type CalendarReport = {
  selection?: CalendarSelection
  expand?: CalendarWindow
  limit?: CalendarWindow
}

export function calendarWindow(start?: string, end?: string): CalendarWindow {
  function instant(s: string) {
    if (!/^\d{8}T\d{6}Z$/.test(s)) throw new Problem('Time ranges require UTC dates')
    try {
      return Temporal.Instant.from(s).epochMilliseconds / 1000
    } catch {
      throw new Problem('Invalid time range')
    }
  }
  const from = start === undefined ? -Infinity : instant(start)
  const to = end === undefined ? Infinity : instant(end)
  if (from >= to) throw new Problem('Invalid time range')
  return { from, to }
}

// ical.js resolves embedded VTIMEZONE definitions. For bare IANA TZIDs it
// returns floating wall time, so resolve each occurrence separately across DST.
function unix(time: Time, property: Property | null) {
  const zone = property?.getParameter('tzid')
  if (time.isDate || time.zone.tzid !== 'floating' || typeof zone !== 'string') return time.toUnixTime()
  return Temporal.PlainDateTime.from(time.toString()).toZonedDateTime(zone).epochMilliseconds / 1000
}
function durationEnd(item: Event, time: Time, from: number) {
  const duration = item.duration
  const days = duration.weeks * 7 + duration.days
  // Days are nominal (a DST transition can make one 23 or 25 hours);
  // hours, minutes and seconds are elapsed time.
  if (!days) return from + duration.toSeconds()
  const end = time.clone()
  end.day += days
  return unix(end, item.component.getFirstProperty('dtstart')) + duration.toSeconds() - days * 86400
}
function schedule(item: Event) {
  const start = item.component.getFirstProperty('dtstart')
  const end = item.component.getFirstProperty('dtend')
  const from = unix(item.startDate, start)
  return { from, to: end ? unix(item.endDate, end) : durationEnd(item, item.startDate, from) }
}
function overlaps(range: CalendarWindow, { from, to }: CalendarWindow) {
  return from < range.to && (to > range.from || (to === from && from >= range.from))
}
type Instance = CalendarWindow & { item: Event; original: number; initial: boolean }

// Share range matching and REPORT expansion. Exceptions are indexed by their
// original slot, but tested against their actual schedule, even if the slot
// lies after the iterator cutoff. A cancelled or moved slot never falls back
// to the master.
function* instances(
  doc: Component,
  range: CalendarWindow,
  affected?: Set<Component>,
): Generator<Instance> {
  const parts = doc.getAllSubcomponents('vevent')
  const master = parts.find((part) => !part.hasProperty('recurrence-id'))
  if (!master) return
  const series = new ICAL.Event(master)
  const start = master.getFirstProperty('dtstart')
  const first = schedule(series)
  const length = first.to - first.from
  const cancelled = (item: Event) =>
    String(item.component.getFirstPropertyValue('status')).toUpperCase() === 'CANCELLED'
  const overridden = new Set<number>()
  let cutoff = range.to
  for (const part of parts) {
    if (part === master) continue
    const item = new ICAL.Event(part)
    const original = unix(item.recurrenceId, part.getFirstProperty('recurrence-id'))
    const actual = schedule(item)
    overridden.add(original)
    if (item.modifiesFuture()) cutoff = Math.max(cutoff, range.to + original - actual.from + 86400)
    if (overlaps(range, actual) || overlaps(range, { from: original, to: original + length }))
      affected?.add(part)
    if (!cancelled(item) && overlaps(range, actual)) yield { ...actual, original, item, initial: false }
  }
  const excluded = new Set<number>()
  const seen = new Set<number>()
  let remaining = 20000
  function* dates(name: string) {
    for (const prop of series.component.getAllProperties(name)) {
      const rule = prop.getFirstValue()
      if (!(rule instanceof ICAL.Recur)) throw new Problem('Invalid recurrence rule')
      // A bare TZID leaves the iterator comparing wall time to a UTC UNTIL.
      // Compare instants ourselves, preserving UNTIL's inclusive boundary.
      const localRule = rule.clone()
      const until = localRule.until ? unix(localRule.until, start) : Infinity
      localRule.until = null
      const iterator = localRule.iterator(series.startDate)
      for (let next = iterator.next(); next; next = iterator.next()) {
        if (--remaining < 0) throw new CalendarLimit()
        const original = unix(next, start)
        if (original >= cutoff || original > until) break
        yield { time: next.clone(), original }
      }
    }
  }
  for (const prop of master.getAllProperties('exdate'))
    for (const time of prop.getValues()) if (time instanceof ICAL.Time) excluded.add(unix(time, prop))
  for (const { original } of dates('exrule')) excluded.add(original)

  function* slots() {
    // A PERIOD RDATE can supply its own duration and takes priority over a
    // duplicate generated by the rule. DTSTART is implicit even with RDATE only.
    for (const prop of series.component.getAllProperties('rdate'))
      for (const value of prop.getValues()) {
        if (value instanceof ICAL.Period)
          yield { time: value.start, original: unix(value.start, prop), end: unix(value.getEnd(), prop) }
        else if (value instanceof ICAL.Time) yield { time: value, original: unix(value, prop) }
      }
    yield { time: series.startDate, original: first.from }
    yield* dates('rrule')
  }
  for (const slot of slots()) {
    const { original, time } = slot
    if (overridden.has(original) || excluded.has(original) || seen.has(original)) continue
    seen.add(original)
    const { item, startDate } = series.getOccurrenceDetails(time)
    const from = item === series ? original : unix(startDate, item.component.getFirstProperty('dtstart'))
    const to =
      'end' in slot
        ? slot.end
        : item.component.hasProperty('dtend')
          ? from + (item === series ? length : item.duration.toSeconds())
          : durationEnd(item, startDate, from)
    const actual = { from, to }
    if (
      item !== series &&
      (overlaps(range, actual) || overlaps(range, { from: original, to: original + length }))
    )
      affected?.add(item.component)
    if (!cancelled(item) && overlaps(range, actual))
      yield { ...actual, original, item, initial: original === first.from }
  }
}

export function calendarIntersects(doc: Component, range: CalendarWindow) {
  return !instances(doc, range).next().done
}

type ValueFilter = { name: string; match: (values: string[]) => boolean }
export type CalendarPropertyFilter = ValueFilter & {
  range: CalendarWindow | undefined
  parameters: ValueFilter[]
}
export type ComponentFilter = {
  name: string
  absent: boolean
  range: CalendarWindow | undefined
  properties: CalendarPropertyFilter[]
  children: ComponentFilter[]
}

const contains = (range: CalendarWindow, time: number) => range.from <= time && time < range.to

function matchesProperty(part: Component, filter: CalendarPropertyFilter, slot?: Instance) {
  const { name, match, parameters, range } = filter
  const props = part.getAllProperties(name)
  // RFC 4791 §9.9 also defines the effective DTEND for a DURATION.
  if (
    range &&
    part.name === 'vevent' &&
    name === 'dtend' &&
    !props.length &&
    part.hasProperty('duration')
  )
    return !parameters.length && (!slot || contains(range, slot.to))
  if (!props.length) return match([])
  return props.some((prop) => {
    if (
      !parameters.every((param) => {
        // ical.js stores an explicit non-default VALUE in the jCal type slot.
        const value =
          param.name === 'value' && prop.type !== prop.getDefaultType()
            ? prop.type
            : prop.getParameter(param.name)
        return param.match(value === undefined ? [] : Array.isArray(value) ? value.map(String) : [value])
      })
    )
      return false
    if (!range) return match(prop.getValues().map(String))
    if (part.name === 'vevent' && (name === 'dtstart' || name === 'dtend'))
      return !slot || contains(range, name === 'dtstart' ? slot.from : slot.to)
    const time = prop.getFirstValue()
    return time instanceof ICAL.Time && contains(range, unix(time, prop))
  })
}

function relativeTrigger(slot: Instance, end: boolean, trigger: Duration) {
  const anchor = end ? slot.to : slot.from
  const seconds = trigger.toSeconds()
  const days = (trigger.days + trigger.weeks * 7) * (trigger.isNegative ? -1 : 1)
  if (!days) return anchor + seconds
  // A day before a meeting is the same local time on the previous date,
  // whereas 24 hours before it is always exactly 86400 seconds earlier.
  const part = slot.item.component
  const prop =
    (end && part.getFirstProperty(part.name === 'vtodo' ? 'due' : 'dtend')) ||
    part.getFirstProperty('dtstart') ||
    part.getFirstProperty('due')
  const tzid = prop?.getParameter('tzid')
  const source = prop?.getFirstValue()
  if (typeof tzid !== 'string' || !(source instanceof ICAL.Time)) return anchor + seconds
  const remainder = seconds - days * 86400
  if (source.zone.tzid === 'floating')
    return (
      Temporal.Instant.fromEpochMilliseconds(anchor * 1000)
        .toZonedDateTimeISO(tzid)
        .add({ days }).epochMilliseconds /
        1000 +
      remainder
    )
  const local = utc(anchor).convertToZone(source.zone)
  local.day += days
  return local.toUnixTime() + remainder
}

function alarmMatches(alarm: Component, range: CalendarWindow, slot?: Instance) {
  const prop = alarm.getFirstProperty('trigger')
  const trigger = prop?.getFirstValue()
  let first: number
  if (trigger instanceof ICAL.Time) first = unix(trigger, prop)
  else if (trigger instanceof ICAL.Duration) {
    // During the static pass a relative alarm still needs an occurrence.
    if (!slot) return true
    const end = String(prop?.getParameter('related')).toUpperCase() === 'END'
    first = relativeTrigger(slot, end, trigger)
  } else return false
  if (contains(range, first)) return true
  const repeat = alarm.getFirstPropertyValue('repeat')
  const duration = alarm.getFirstPropertyValue('duration')
  if (typeof repeat !== 'number' || repeat <= 0 || !(duration instanceof ICAL.Duration)) return false
  const step = duration.toSeconds()
  if (step <= 0) return false
  // Jump directly to the first possible repeat, even for large REPEAT values.
  const index = Math.max(1, Math.ceil((range.from - first) / step))
  return index <= repeat && contains(range, first + index * step)
}

function matchesPart(part: Component, filter: ComponentFilter, slot?: Instance): boolean {
  if (part.name === 'vtodo') {
    const at = (key: string) => {
      const prop = part.getFirstProperty(key)
      const value = prop?.getFirstValue()
      return value instanceof ICAL.Time ? unix(value, prop) : undefined
    }
    const start = at('dtstart'),
      due = at('due'),
      completed = at('completed'),
      created = at('created')
    const from = start ?? due ?? created ?? completed
    const to = due ?? start ?? completed ?? Infinity
    if (filter.range && from !== undefined && !overlaps(filter.range, { from, to })) return false
    if (from !== undefined)
      slot = {
        from,
        to: Number.isFinite(to) ? to : from,
        original: from,
        item: new ICAL.Event(part),
        initial: true,
      }
  }
  if (filter.range && part.name === 'valarm' && !alarmMatches(part, filter.range, slot)) return false
  if (!filter.properties.every((p) => matchesProperty(part, p, slot))) return false
  return filter.children.every((child) => {
    const parts = part.getAllSubcomponents(child.name)
    if (child.absent) return parts.length === 0
    if (child.name === 'vevent') return matchesEvents(part, parts, child)
    return parts.some((nested) => matchesPart(nested, child, slot))
  })
}

function matchesEvents(doc: Component, parts: Component[], filter: ComponentFilter) {
  if (filter.range && !filter.properties.length && !filter.children.length)
    return calendarIntersects(doc, filter.range)
  // Reject unrelated components before expanding possibly unbounded rules.
  const candidates = new Set(parts.filter((p) => matchesPart(p, filter)))
  if (!candidates.size) return false
  let timed = !!filter.range
  let to = filter.range?.to ?? Infinity
  for (const property of filter.properties) {
    if (property.range && (property.name === 'dtstart' || property.name === 'dtend')) {
      timed = true
      to = Math.min(to, property.range.to)
    }
  }
  for (const child of filter.children) {
    if (child.name !== 'valarm' || !child.range) continue
    timed = true
    // The parent can start after the requested alarm window. A negative
    // trigger widens the iterator cutoff; absolute alarms have no such bound.
    let latest = -Infinity
    for (const part of candidates) {
      for (const alarm of part.getAllSubcomponents('valarm')) {
        if (!matchesPart(alarm, child)) continue
        const trigger = alarm.getFirstPropertyValue('trigger')
        if (!(trigger instanceof ICAL.Duration)) latest = Infinity
        else {
          const zoneSlack = trigger.days || trigger.weeks ? 86400 : 0
          latest = Math.max(latest, child.range.to - trigger.toSeconds() + zoneSlack)
        }
      }
    }
    to = Math.min(to, latest)
  }
  if (!timed) return true
  for (const slot of instances(doc, { from: filter.range?.from ?? -Infinity, to })) {
    const part = slot.item.component
    if (candidates.has(part) && matchesPart(part, filter, slot)) return true
  }
  return false
}

export function calendarMatches(doc: Component, filter: ComponentFilter) {
  return filter.absent ? doc.name !== filter.name : doc.name === filter.name && matchesPart(doc, filter)
}

function project(part: Component, selection: CalendarSelection) {
  if (selection.properties) {
    for (const prop of [...part.getAllProperties()]) {
      const includeValue = selection.properties.get(prop.name)
      if (includeValue === undefined) part.removeProperty(prop)
      else if (!includeValue) prop.removeAllValues()
    }
  }
  if (selection.components) {
    for (const child of [...part.getAllSubcomponents()]) {
      const nested = selection.components.get(child.name)
      if (nested) project(child, nested)
      else part.removeSubcomponent(child)
    }
  }
}

const utc = (seconds: number) => ICAL.Time.fromJSDate(new Date(seconds * 1000), true)

type BusyPeriod = CalendarWindow & { type: 'BUSY' | 'BUSY-TENTATIVE' }
function busyType(component: Component): BusyPeriod['type'] | undefined {
  const transparency = component.getFirstPropertyValue('transp')
  if (transparency != null && String(transparency).toUpperCase() !== 'OPAQUE') return
  const status = String(component.getFirstPropertyValue('status')).toUpperCase()
  if (status === 'CANCELLED') return
  return status === 'TENTATIVE' ? 'BUSY-TENTATIVE' : 'BUSY'
}
const byStart = (a: CalendarWindow, b: CalendarWindow) => a.from - b.from || a.to - b.to

// RFC 4791 §7.10: classify the effective instance, not its master. Merge
// periods independently by type even when tentative and firm blocks overlap.
export function freeBusyComponent(docs: Iterable<Component>, range: CalendarWindow) {
  const periods: BusyPeriod[] = []
  for (const doc of docs) {
    if (!doc.getAllSubcomponents('vevent').some(busyType)) continue
    for (const { item, from, to } of instances(doc, range)) {
      const type = busyType(item.component)
      if (!type || to <= from) continue
      if (periods.length >= 20000) throw new CalendarLimit()
      periods.push({
        from: Math.max(range.from, from),
        to: Math.min(range.to, to),
        type,
      })
    }
  }
  const merged: BusyPeriod[] = []
  const last = new Map<BusyPeriod['type'], BusyPeriod>()
  for (const block of periods.sort(byStart)) {
    const previous = last.get(block.type)
    if (previous && previous.to >= block.from) previous.to = Math.max(previous.to, block.to)
    else {
      merged.push(block)
      last.set(block.type, block)
    }
  }
  // Never copy event identifiers or descriptive properties into availability.
  const result = new ICAL.Component('vfreebusy')
  result.addPropertyWithValue('uid', crypto.randomUUID())
  result.addPropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true))
  if (Number.isFinite(range.from)) result.addPropertyWithValue('dtstart', utc(range.from))
  if (Number.isFinite(range.to)) result.addPropertyWithValue('dtend', utc(range.to))
  for (const { from, to, type } of merged.sort(byStart)) {
    const period = new ICAL.Period({ start: utc(from), end: utc(to) })
    result.addPropertyWithValue('freebusy', period).setParameter('fbtype', type)
  }
  return result
}

// Resolve extension properties and nested components while the original
// VTIMEZONE definitions are still available. The scheduled fields below
// need their original zones until each instance has been materialized.
function resolveZones(part: Component) {
  for (const prop of part.getAllProperties()) {
    if (!prop.getParameter('tzid')) continue
    if (
      part.name === 'vevent' &&
      ['dtstart', 'dtend', 'recurrence-id', 'rdate', 'exdate'].includes(prop.name)
    )
      continue
    const value = prop.getFirstValue()
    if (value instanceof ICAL.Time && !value.isDate) prop.setValue(utc(unix(value, prop)))
    prop.removeParameter('tzid')
  }
  for (const child of part.getAllSubcomponents()) if (child.name !== 'vtimezone') resolveZones(child)
}

function expanded({ item, from, to, original, initial }: Instance, master: Component) {
  const part = new ICAL.Component(structuredClone(item.component.jCal))
  for (const name of ['rrule', 'rdate', 'exrule', 'exdate', 'recurrence-id'])
    part.removeAllProperties(name)
  function set(name: string, seconds: number, source: Component) {
    const time = utc(seconds)
    const anchor = source.getFirstProperty('dtstart')
    if (anchor?.type === 'date') time.isDate = true
    else if (!anchor?.getParameter('tzid') && !anchor?.getFirstValue()?.toString().endsWith('Z'))
      time.zone = ICAL.Timezone.localTimezone
    part.removeAllProperties(name)
    part.addPropertyWithValue(name, time)
  }
  set('dtstart', from, item.component)
  if (part.hasProperty('dtend')) set('dtend', to, item.component)
  else if (part.hasProperty('duration')) {
    if (item.duration.toSeconds() !== to - from)
      part.updatePropertyWithValue('duration', ICAL.Duration.fromSeconds(to - from))
  } else if (to > from && !item.startDate.isDate) set('dtend', to, item.component)
  if (!initial) set('recurrence-id', original, master)
  return part
}

// Only mutate the newly rendered representation, never the stored resource.
export function calendarData(doc: Component, report: CalendarReport) {
  const { expand, limit, selection } = report
  const master = doc.getAllSubcomponents('vevent').find((part) => !part.hasProperty('recurrence-id'))
  if (expand && master) {
    const rows = Array.from(instances(doc, expand)).sort((a, b) => a.from - b.from)
    resolveZones(doc)
    doc.removeAllSubcomponents()
    let bytes = 0
    for (const row of rows) {
      const part = expanded(row, master)
      bytes += Buffer.byteLength(part.toString())
      if (bytes > 24 * 1024 * 1024) throw new Problem('Expanded calendar too large')
      doc.addSubcomponent(part)
    }
  } else if (limit && master) {
    const overrides = doc.getAllSubcomponents('vevent').filter((part) => part !== master)
    const keep = new Set([master])
    if (overrides.length) {
      for (const instance of instances(doc, limit, keep)) keep.add(instance.item.component)
      for (const part of overrides) if (!keep.has(part)) doc.removeSubcomponent(part)
    }
  }
  if (selection) project(doc, selection)
  return doc
}
