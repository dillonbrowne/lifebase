import { expect, it } from 'vitest'
import { record, compileObjectSchema } from '../packages/contracts'
import { selectFeature } from '../packages/contracts/features'
import { structuredSchema } from '../packages/contracts/structured'
import { methods, drill } from '../packages/contracts/training-values'
import {
  history,
  intervalPlan,
  intervalAt,
  tempoAt,
  tempoDuration,
  estimate,
  sessionError,
  remaining,
  elapsed,
  transition,
  rowsOf,
  preparation,
  volume,
  maxEstimate,
  suggestion,
  reconcileSession,
  dateOf,
  drills,
  prescribe,
} from '../packages/contracts/training'
import { initial } from '../packages/core/seed'
import { movements, routine, starters } from '../packages/module-sdk/training'

const log = selectFeature(initial(false).objects, 'performance')
if (!log) throw Error('Training missing')
const d = log
const now = Date.parse('2027-01-01T23:59:50Z')
const date = '2027-01-01'
const rows = routine('Bench press|Plank')
const a = drill.parse(rows[0]),
  b = drill.parse(rows[1])
const ready = record.parse({
  kind: d.slug,
  id: crypto.randomUUID(),
  title: 'Test',
  version: 1,
  created: new Date(now).toISOString(),
  updated: new Date(now).toISOString(),
  data: preparation(d, rows, date),
})
const session = transition(d, ready, { type: 'start', date }, now)
const after = transition(d, session, { type: 'set', row: a, result: 'Done' }, now + 10000)

it('validates every catalog movement, program variant and tracking method', () => {
  expect(new Set(movements.map((x) => x.movement)).size).toBe(movements.length)
  expect(movements.length).toBeGreaterThanOrEqual(150)
  for (const movement of movements) expect(prescribe(movement).method).toBe(movement.method)
  for (const method of methods)
    expect(prescribe({ movement: 'my-id', exercise: 'Custom', method }).method).toBe(method)
  for (const item of starters)
    for (const moves of [item.moves, item.alternate, item.third]) {
      if (moves)
        expect(
          structuredSchema('prescription').parse(rowsOf(routine(moves))).rows.length,
        ).toBeGreaterThan(0)
    }
})
it('rejects impossible targets, incompatible units and malformed plain record writes', () => {
  for (const patch of [
    { seconds: 30 },
    { reps: 0 },
    { reps: 2.5 },
    { ceiling: 1 },
    { unit: 'g' },
    { load: -2 },
    { rpe: 11 },
    { rest: 5000 },
    { strategy: 'Percentage' },
    { result: 'Done' },
    { extra: true },
  ]) {
    expect(drill.safeParse({ ...a, ...patch }).success).toBe(false)
  }
  const schema = compileObjectSchema(d)
  expect(schema.safeParse({ sets: rowsOf([a, a]) }).success).toBe(false)
  expect(schema.safeParse({ plan: after.data['sets'] }).success).toBe(false)
  expect(
    schema.safeParse({
      sets: rowsOf(Array.from({ length: 301 }, () => ({ ...a, id: crypto.randomUUID() }))),
    }).success,
  ).toBe(false)
  expect(schema.safeParse(after.data).success).toBe(true)
})
it('derives time from deadlines across midnight and long pauses without completing work', () => {
  const paused = transition(d, after, { type: 'pause' }, now + 20000)
  expect(remaining(d, paused, now + 80000)).toBe(50)
  const resumed = transition(d, paused, { type: 'resume' }, now + 100000)
  expect(remaining(d, resumed, now + 120000)).toBe(30)
  expect(elapsed(d, resumed, now + 120000)).toBe(40)
  expect(remaining(d, resumed, now + 180000)).toBe(0)
  const finished = transition(d, resumed, { type: 'finish' }, now + 180000)
  expect(elapsed(d, finished, now + 240000)).toBe(100)
  expect(history(d, [finished])[0]?.sets).toHaveLength(1)
  expect(() => transition(d, finished, { type: 'resume' }, now)).toThrow()
  expect(() => transition(d, after, { type: 'set', row: a, result: 'Done' }, now)).toThrow()
  expect(transition(d, after, { type: 'set', row: a, result: 'Undo' }, now).data['sets']).toEqual(
    session.data['sets'],
  )
})
it('merges different set edits, not double completions, structural races or restored sessions', () => {
  const right = {
    ...transition(d, session, { type: 'set', row: b, result: 'Done' }, now + 12000),
    version: 2,
  }
  const merged = reconcileSession(d, session, after, right)
  expect(drills(merged?.data?.['sets']).filter((x) => x.result)).toHaveLength(2)
  expect(reconcileSession(d, session, after, { ...after, version: 2 })).toBeUndefined()
  const conflict = transition(d, session, { type: 'set', row: { ...a, load: 12 }, result: 'Done' }, now)
  expect(() => reconcileSession(d, session, after, conflict)).toThrow(/elsewhere/)
  expect(() =>
    reconcileSession(d, session, after, {
      ...right,
      data: { ...right.data, sets: rowsOf(rows.slice(1)) },
    }),
  ).toThrow()
  expect(() => reconcileSession(d, right, after, session)).toThrow(/restored/)
  expect(() => reconcileSession(d, session, after, { ...session, updated: 'restored' })).toThrow()
  expect(() =>
    reconcileSession(d, session, after, transition(d, right, { type: 'finish' }, now + 30000)),
  ).toThrow()
})
it('compares only compatible sets and keeps original prescriptions separate from corrected values', () => {
  const done = drill.parse({ ...a, load: 80, reps: 12, at: new Date(now).toISOString(), result: 'Done' })
  expect(suggestion(a, [done, done], 3)).toBeUndefined()
  expect(suggestion(a, [done, { ...done, result: 'Skipped' }], 2)).toBeUndefined()
  expect(suggestion(a, [done, { ...done, per_hand: true }], 2)).toBeUndefined()
  expect(suggestion(a, [done, done, done], 3)?.load).toBe(82.5)
  expect(volume({ ...done, unit: 'lb', per_hand: true })).toBeCloseTo(870.89735)
  expect(volume({ ...done, method: 'Assisted' })).toBe(0)
  expect(maxEstimate(done)).toBe(0)
  expect(maxEstimate({ ...done, reps: 6 })).toBe(96)
  const completed = transition(d, after, { type: 'finish' }, now + 15000)
  const corrected: typeof completed = {
    ...completed,
    data: { ...completed.data, sets: rowsOf([done, { ...done, role: 'Warm-up', id: b.id }]) },
  }
  expect(history(d, [session, after, corrected, { ...completed, trashed: true }])[0]?.sets).toEqual([
    done,
  ])
  expect(corrected.data['plan']).toEqual(ready.data['plan'])
})
it('expands civil training days across leap years and daylight saving boundaries', () => {
  expect(dateOf('2028-02-28', { week: 1, day: 2 })).toBe('2028-02-29')
  expect(dateOf('2027-03-07', { week: 2, day: 2 })).toBe('2027-03-15')
})
it('accepts a whole offline replay, checks status and timing, and lets users undo an above-range result', () => {
  const high = transition(
    d,
    session,
    { type: 'set', row: { ...a, reps: 15 }, result: 'Done' },
    now + 5000,
  )
  const undone = transition(d, high, { type: 'set', row: a, result: 'Undo' }, now + 5500)
  expect(drills(undone.data['sets'])[0]).toMatchObject({ reps: 12 })
  const completed = transition(d, high, { type: 'finish' }, now + 10000)
  expect(sessionError(d, completed)).toBeUndefined()
  expect(sessionError(d, { ...completed, data: { ...completed.data, elapsed: 11000 } })).toMatch(
    /before/,
  )
  expect(sessionError(d, { ...completed, data: { ...completed.data, status: 'Paused' } })).toMatch(
    /status/,
  )
  expect(sessionError(d, { ...session, data: { ...session.data, timer_type: 'Rest' } })).toMatch(/timer/)
  expect(suggestion({ ...a, method: 'Assisted', strategy: 'Deload' }, [], 1)).toMatchObject({
    load: a.load,
    reps: 6,
  })
})
it('recovers the current work/rest phase without auto-logging sets or counting a trailing rest', () => {
  const timed = routine('Plank').map((v) => ({
    ...v,
    seconds: 20,
    rest: 10,
    block: 'Interval' as const,
  }))
  const sequence = intervalPlan([...timed, a], 0)
  expect(sequence.reduce((n, x) => n + x.duration, 0)).toBe(80)
  expect(estimate(timed)).toBe(80)
  expect(
    estimate([
      { ...a, block: 'EMOM' },
      { ...b, block: 'EMOM', window: 90 },
    ]),
  ).toBe(150)
  expect(intervalAt(sequence, 60)).toMatchObject({ name: 'Rest', remaining: 10 })
  expect(intervalAt(sequence, 48)).toMatchObject({ name: 'Plank', remaining: 18, id: timed[1]?.id })
  expect(intervalAt(sequence, 0)).toBeUndefined()
  expect(
    intervalPlan(
      [
        { ...a, block: 'EMOM' },
        { ...b, block: 'EMOM' },
      ],
      0,
    ).map((x) => x.duration),
  ).toEqual([60, 60])
})
it('derives tempo cues from a deadline, skipping zero-length holds', () => {
  const row = { ...a, tempo: '3-1-1-0', reps: 8 }
  expect(tempoDuration(row)).toBe(40)
  expect(tempoAt(row, 37)).toMatchObject({ name: 'Rep 1 · Hold', remaining: 1 })
  expect(tempoAt(row, 36)).toMatchObject({ name: 'Rep 1 · Lift', remaining: 1 })
  expect(tempoAt(row, 5)).toMatchObject({ name: 'Rep 8 · Lower', remaining: 3 })
  expect(tempoAt(row, 0)).toBeUndefined()
})
