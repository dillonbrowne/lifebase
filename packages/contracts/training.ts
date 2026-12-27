import type { Entry, Value } from './index'
import type { Scoped } from './features'
import { mapped, readField } from './productivity'
import { storedRow, structuredSchema, type Row } from './structured'
import { drill, metrics, type Drill, type TrainingDay, type Method } from './training-values'

const targets = structuredSchema('prescription')
const performances = structuredSchema('performance')
export const rowsOf = (items: Record<string, Row[string] | undefined>[]) => ({
  rows: items.map(storedRow),
})
export const drills = (v: unknown) => performances.safeParse(v).data?.rows ?? []
export const planOf = (d: Scoped, r: Entry) =>
  targets.safeParse(r.data[mapped(d, 'plan')]).data?.rows ?? []
export function dateOf(start: string, day: Pick<TrainingDay, 'week' | 'day'>) {
  const date = new Date(`${start}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + (day.week - 1) * 7 + day.day - 1)
  return date.toISOString().slice(0, 10)
}
export function preparation(d: Scoped, rows: Drill[], date: string): Entry['data'] {
  return {
    [mapped(d, 'status')]: 'Ready',
    [mapped(d, 'date')]: date,
    ...(rows.length ? { [mapped(d, 'plan')]: rowsOf(rows), [mapped(d, 'sets')]: rowsOf(rows) } : {}),
  }
}
// Offline replay can cover several transitions in one update. Validate the
// resulting snapshot rather than requiring every click to reach the server.
export function sessionError(d: Scoped, r: Entry) {
  const field = (key: string) => readField(d, r, key)
  const status = field('status')
  if (!status) return
  const ended = status === 'Completed' || status === 'Abandoned'
  const started = field('started')
  const finish = field('finished')
  const pause = field('paused')
  const elapsed = r.data[mapped(d, 'elapsed')] ?? 0
  if (typeof elapsed !== 'number' || !Number.isSafeInteger(elapsed) || elapsed < 0)
    return 'Check the paused duration.'
  if (status === 'Ready') {
    if (started || elapsed || drills(r.data[mapped(d, 'sets')]).some((x) => x.result))
      return 'Begin the workout before logging results.'
  } else if (!started || !field('date')) return 'Include the training date and start time.'
  if ((status === 'Paused') !== !!pause || ended !== !!finish)
    return 'Check the workout status, pause and finish times.'
  if ((pause || finish) && Date.parse(pause || finish) < Date.parse(started) + elapsed)
    return 'The workout ends before it starts.'
  if (!!field('timer') !== !!field('timer_type') || ((ended || status === 'Ready') && field('timer')))
    return 'Check the workout timer.'
  if (status === 'Completed' && !drills(r.data[mapped(d, 'sets')]).some((x) => x.result === 'Done'))
    return 'Complete a set before finishing.'
  return
}
export function defaults(method: Method): Partial<Drill> {
  const needs = metrics(method)
  return {
    method,
    reps: needs.reps ? 8 : undefined,
    load: needs.load ? 10 : undefined,
    unit: needs.load ? 'kg' : undefined,
    seconds: needs.seconds ? 30 : undefined,
    meters: needs.meters ? 100 : undefined,
    ceiling: undefined,
    tempo: undefined,
    strategy: 'Manual',
    per_hand: false,
  }
}
export type Movement = Pick<Drill, 'movement' | 'exercise' | 'method' | 'muscle' | 'equipment' | 'cue'>
export function prescribe(m: Movement, group = 'A'): Drill {
  return drill.parse({
    ...m,
    ...defaults(m.method),
    role: 'Working',
    block: 'Straight',
    group,
    rest: 60,
    id: crypto.randomUUID(),
  })
}
export function estimate(rows: Drill[]) {
  return rows.reduce((sum, r, i) => {
    const cadence = r.tempo?.split('-').reduce((s, v) => s + Number(v), 0) || 3
    const work = r.seconds ?? (r.reps ?? 10) * cadence * (r.per_side ? 2 : 1)
    if (r.block === 'EMOM') return sum + (r.window ?? 60)
    return (
      sum +
      (r.block === 'Interval' || r.block === 'AMRAP' ? (r.window ?? work) : work) +
      (i === rows.length - 1 ? 0 : r.rest)
    )
  }, 0)
}
export const clock = (s: number) => {
  const seconds = Math.max(0, Math.ceil(s))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
const iso = (ms: number) => new Date(ms).toISOString()
export function elapsed(d: Scoped, r: Entry, now: number) {
  const started = Date.parse(readField(d, r, 'started'))
  const end = Date.parse(readField(d, r, 'finished') || readField(d, r, 'paused')) || now
  return Number.isFinite(started)
    ? Math.max(0, Math.floor((end - started - Number(r.data[mapped(d, 'elapsed')] ?? 0)) / 1000))
    : 0
}
export function remaining(d: Scoped, r: Entry, now: number) {
  const end = Date.parse(readField(d, r, 'timer'))
  const at = Date.parse(readField(d, r, 'paused')) || now
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - at) / 1000)) : 0
}
// A guided interval sequence advances by wall time, never by timer ticks.
// Each entry still needs a human-confirmed result.
export function intervalPlan(rows: Drill[], index: number) {
  const first = rows[index]
  if (!first || !['Interval', 'EMOM', 'AMRAP'].includes(first.block)) return []
  const phases: { name: string; duration: number; id: string; rest: boolean }[] = []
  for (const row of rows.slice(index)) {
    if (row.group !== first.group || row.block !== first.block) break
    const seconds = row.window ?? (row.block === 'EMOM' ? 60 : row.seconds)
    if (!seconds) break
    phases.push({ name: row.exercise, duration: seconds, id: row.id, rest: false })
    if (row.rest && row.block !== 'EMOM')
      phases.push({ name: 'Rest', duration: row.rest, id: row.id, rest: true })
  }
  if (phases.at(-1)?.rest) phases.pop()
  return phases
}
export function intervalAt(plan: ReturnType<typeof intervalPlan>, remaining: number) {
  if (remaining <= 0) return
  let next = 0
  for (let i = plan.length - 1; i >= 0; i--) {
    const phase = plan[i]
    if (!phase) continue
    if (remaining <= next + phase.duration) return { ...phase, remaining: remaining - next }
    next += phase.duration
  }
  return
}
// The timer references the saved row, not the draft being edited in the player.
export function tempoDuration(row: Drill) {
  const cadence = row.tempo?.split('-').reduce((sum, n) => sum + Number(n), 0) ?? 0
  return cadence * (row.reps ?? 0)
}
export function tempoAt(row: Drill, remaining: number) {
  if (!row.tempo || !row.reps || remaining <= 0) return
  const total = tempoDuration(row)
  if (!total || remaining > total) return
  const cadence = total / row.reps
  const rep = Math.floor((total - remaining) / cadence) + 1
  let offset = (total - remaining) % cadence
  const cues = ['Lower', 'Hold', 'Lift', 'Hold']
  for (const [i, step] of row.tempo.split('-').entries()) {
    const duration = Number(step)
    if (offset < duration)
      return { id: row.id, name: `Rep ${rep} · ${cues[i]}`, duration, remaining: duration - offset }
    offset -= duration
  }
  return
}
// A completed set may have exceeded the prescribed upper bound.
export function unlogged(row: Drill): Drill {
  return {
    ...row,
    at: undefined,
    result: undefined,
    reps: row.ceiling && row.reps ? Math.min(row.ceiling, row.reps) : row.reps,
  }
}
export type Command =
  | { type: 'start'; date: string }
  | { type: 'pause' | 'resume' | 'finish' | 'abandon' }
  | { type: 'timer'; seconds: number; label: string }
  | { type: 'replace'; rows: Drill[] }
  | { type: 'set'; row: Drill; result: 'Done' | 'Skipped' | 'Undo' }
export function transition(d: Scoped, r: Entry, command: Command, now: number): Entry {
  const data = { ...r.data }
  const put = (slot: string, value?: Value) => {
    if (value === undefined) delete data[mapped(d, slot)]
    else data[mapped(d, slot)] = value
  }
  const status = readField(d, r, 'status')
  const rows = drills(data[mapped(d, 'sets')])
  const timer = (seconds: number, label: string) => {
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 86400)
      throw Error('Check the timer duration.')
    put('timer', seconds ? iso(now + seconds * 1000) : undefined)
    put('timer_type', seconds ? label : undefined)
  }
  if (command.type === 'start' && status === 'Ready') {
    put('status', 'Active')
    put('started', iso(now))
    put('date', command.date)
  } else if (command.type === 'resume' && status === 'Paused') {
    const delta = Math.max(0, now - Date.parse(readField(d, r, 'paused')))
    put('elapsed', Number(data[mapped(d, 'elapsed')] ?? 0) + delta)
    if (readField(d, r, 'timer')) timer(remaining(d, r, now), readField(d, r, 'timer_type'))
    put('paused')
    put('status', 'Active')
  } else if (status !== 'Active') throw Error('Resume an active workout first.')
  else if (command.type === 'pause') {
    put('paused', iso(now))
    put('status', 'Paused')
  } else if (command.type === 'timer') timer(command.seconds, command.label)
  else if (command.type === 'replace') {
    if (rows.some((old) => old.result && !command.rows.some((v) => v.id === old.id && same(v, old))))
      throw Error('Undo a logged set before replacing it.')
    put('sets', command.rows.length ? rowsOf(performances.parse(rowsOf(command.rows)).rows) : undefined)
  } else if (command.type === 'set') {
    const index = rows.findIndex((v) => v.id === command.row.id)
    const old = rows[index]
    if (!old) throw Error('Set unavailable.')
    const undo = command.result === 'Undo'
    if (!!old.result !== undo) throw Error('This set has already changed.')
    const next = drill.parse({
      ...(undo ? unlogged(old) : command.row),
      result: undo ? undefined : command.result,
      at: undo ? undefined : iso(now),
    })
    rows[index] = next
    put('sets', rowsOf(rows))
    if (!readField(d, r, 'timer_type').startsWith('Intervals:') || !remaining(d, r, now))
      timer(command.result === 'Done' && rows.some((v) => !v.result) ? next.rest : 0, 'Rest')
  } else if (command.type === 'finish' || command.type === 'abandon') {
    if (command.type === 'finish' && !rows.some((v) => v.result === 'Done'))
      throw Error('Complete a set before finishing.')
    put('status', command.type === 'finish' ? 'Completed' : 'Abandoned')
    put('finished', iso(now))
    timer(0, '')
  } else throw Error('Invalid workout transition.')
  return { ...r, data }
}
// Compare values independent of PostgreSQL jsonb key order.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) if (!same(Reflect.get(a, key), Reflect.get(b, key))) return false
  return true
}
export function reconcileSession(d: Scoped, base: Entry, local: Entry, remote: Entry) {
  if (
    remote.trashed ||
    remote.id !== base.id ||
    remote.kind !== d.slug ||
    remote.version < base.version ||
    (remote.version === base.version && remote.updated !== base.updated)
  )
    throw Error('Session unavailable or restored. Review before syncing.')
  const data = { ...remote.data }
  const sets = mapped(d, 'sets')
  const conflict = () => {
    throw Error('Workout changed elsewhere. Review both copies before continuing.')
  }
  if (!same(base.data[mapped(d, 'plan')], data[mapped(d, 'plan')])) conflict()
  if (readField(d, remote, 'status') !== readField(d, base, 'status') && !same(local.data, remote.data))
    conflict()
  for (const k of new Set([...Object.keys(base.data), ...Object.keys(local.data)])) {
    const before = base.data[k],
      edit = local.data[k],
      online = data[k]
    if (same(edit, before) || same(edit, online)) continue
    if (same(before, online)) {
      if (edit === undefined) delete data[k]
      else data[k] = edit
    } else if (k === sets) {
      const original = drills(before),
        a = drills(edit),
        b = drills(online)
      if (a.length !== original.length || b.length !== a.length) conflict()
      data[k] = rowsOf(
        original.map((row, i) => {
          const x = a[i],
            y = b[i]
          if (!x || !y || x.id !== row.id || y.id !== row.id) return conflict()
          if (same(row, x)) return y
          if (same(row, y) || same(x, y)) return x
          return conflict()
        }),
      )
    } else if (
      k === mapped(d, 'timer') &&
      typeof edit === 'string' &&
      typeof online === 'string' &&
      readField(d, local, 'timer_type') === 'Rest' &&
      readField(d, remote, 'timer_type') === 'Rest'
    ) {
      data[k] = Date.parse(edit) > Date.parse(online) ? edit : online
    } else conflict()
  }
  if (['Completed', 'Abandoned'].includes(readField(d, local, 'status'))) {
    delete data[mapped(d, 'timer')]
    delete data[mapped(d, 'timer_type')]
  }
  return same(data, remote.data) ? undefined : { version: remote.version, data }
}

export const comparable = (r: Drill) =>
  JSON.stringify([r.movement, r.method, !!r.per_hand, !!r.per_side])
export const kg = (r: Drill) => (r.load ?? 0) * (r.unit === 'lb' ? 0.45359237 : 1)
const round = (v: number) => Math.round(v * 1000) / 1000
export function volume(r: Drill) {
  return r.method === 'Load × reps' || r.method === 'Added load'
    ? kg(r) * (r.reps ?? 0) * (r.per_hand ? 2 : 1) * (r.per_side ? 2 : 1)
    : 0
}
export function maxEstimate(r: Drill) {
  return r.method === 'Load × reps' && r.reps && r.reps <= 10
    ? kg(r) * (r.reps === 1 ? 1 : 1 + r.reps / 30)
    : 0
}
export function history(d: Scoped, records: Entry[]) {
  return records
    .filter((r) => !r.trashed && r.kind === d.slug && readField(d, r, 'status') === 'Completed')
    .sort(
      (a, b) =>
        readField(d, b, 'date').localeCompare(readField(d, a, 'date')) ||
        readField(d, b, 'finished').localeCompare(readField(d, a, 'finished')),
    )
    .map((record) => ({
      record,
      sets: drills(record.data[mapped(d, 'sets')]).filter(
        (v) => v.result === 'Done' && v.role !== 'Warm-up' && v.block !== 'Warm-up',
      ),
    }))
}
export function suggestion(target: Drill, prior: Drill[], count: number) {
  if (
    !target.strategy ||
    target.strategy === 'Manual' ||
    target.role !== 'Working' ||
    target.block === 'Warm-up'
  )
    return
  const last = prior.filter(
    (v) =>
      comparable(v) === comparable(target) &&
      v.result === 'Done' &&
      v.role === 'Working' &&
      v.block !== 'Warm-up',
  )
  const row = last[0]
  const step = target.increment ?? (target.unit === 'lb' ? 5 : 2.5)
  const next = { ...target }
  if (target.strategy === 'Percentage' && target.maximum && target.percent)
    next.load = round(Math.round((target.maximum * target.percent) / 100 / step) * step)
  else if (target.strategy === 'Deload') {
    if (target.load && target.method !== 'Assisted') next.load = round(target.load * 0.8)
    else if (target.reps) next.reps = Math.max(1, Math.floor(target.reps * 0.8))
    else if (target.seconds) next.seconds = Math.max(1, Math.floor(target.seconds * 0.8))
  } else {
    if (!row || last.length !== count) return
    const success = last.every(
      (r) =>
        (r.reps ?? 0) >= (target.ceiling ?? target.reps ?? 0) &&
        (r.seconds ?? 0) >= (target.seconds ?? 0) &&
        (r.meters ?? 0) >= (target.meters ?? 0) &&
        (target.rir === undefined || (r.rir ?? -1) >= target.rir) &&
        (!target.rpe || (r.rpe ?? 11) <= target.rpe),
    )
    if (target.strategy === 'Repeat')
      Object.assign(next, {
        load: row.load,
        unit: row.unit,
        reps: row.reps,
        meters: row.meters,
        seconds: row.seconds,
      })
    else if (!success) return
    else if (target.strategy === 'Time' && row.seconds)
      next.seconds = row.seconds + (target.increment ?? 5)
    else if (target.strategy === 'Distance' && row.meters)
      next.meters = row.meters + (target.increment ?? 100)
    else if (target.strategy === 'Repetitions' && row.reps)
      next.reps = row.reps + (target.increment ?? 1)
    else if (row.load && last.every((v) => kg(v) === kg(row)))
      next.load = round(
        kg(row) / (target.unit === 'lb' ? 0.45359237 : 1) +
          (target.method === 'Assisted' ? -step : step),
      )
    else return
  }
  return drill.safeParse(next).data
}
