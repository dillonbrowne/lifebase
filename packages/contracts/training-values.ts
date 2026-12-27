import { z } from 'zod'

export const methods = [
  'Load × reps',
  'Reps',
  'Bodyweight',
  'Added load',
  'Assisted',
  'Time',
  'Distance + time',
  'Load + distance',
  'Load + time',
] as const
export const blocks = [
  'Straight',
  'Warm-up',
  'Superset',
  'Circuit',
  'Interval',
  'EMOM',
  'AMRAP',
  'Cooldown',
] as const
export const strategies = [
  'Manual',
  'Repeat',
  'Double progression',
  'Linear',
  'Repetitions',
  'Time',
  'Distance',
  'Percentage',
  'Deload',
] as const
export const kindsOfSet = ['Working', 'Warm-up', 'Drop', 'Backoff', 'Failure'] as const
export const phases = ['Ready', 'Active', 'Paused', 'Completed', 'Abandoned']
export const scheduleStates = ['Scheduled', 'Skipped', 'Cancelled']
export const programStates = ['Active', 'Paused', 'Completed', 'Abandoned']
export type Method = (typeof methods)[number]
export function metrics(method: Method) {
  return {
    reps: !method.includes('time') && !method.includes('distance') && method !== 'Time',
    load: method.startsWith('Load') || method === 'Added load' || method === 'Assisted',
    seconds: method.toLowerCase().includes('time'),
    meters: method.toLowerCase().includes('distance'),
  }
}
const label = z.string().trim().min(1).max(300)
const reps = z.int().positive().max(10000)
const load = z.number().positive().max(100000)
// One row is one executable set. Array order defines the exact execution
// sequence (including rounds); ids, never offsets, join targets to results.
export const drill = z
  .strictObject({
    id: z.uuid(),
    movement: label,
    exercise: label,
    muscle: label.optional(),
    equipment: label.optional(),
    cue: z.string().max(1000).optional(),
    block: z.enum(blocks),
    group: label,
    role: z.enum(kindsOfSet),
    method: z.enum(methods),
    reps: reps.optional(),
    ceiling: reps.optional(),
    load: load.optional(),
    unit: z.enum(['kg', 'lb']).optional(),
    seconds: z.int().positive().max(86400).optional(),
    window: z.int().positive().max(3600).optional(),
    meters: z.number().positive().max(1000000).optional(),
    rest: z.int().min(0).max(3600),
    rpe: z.number().min(1).max(10).optional(),
    rir: z.int().min(0).max(10).optional(),
    tempo: z
      .string()
      .regex(/^\d-\d-\d-\d$/)
      .optional(),
    per_hand: z.boolean().optional(),
    per_side: z.boolean().optional(),
    optional: z.boolean().optional(),
    strategy: z.enum(strategies).optional(),
    increment: load.optional(),
    maximum: load.optional(),
    percent: z.number().positive().max(100).optional(),
    notes: z.string().max(1000).optional(),
    result: z.enum(['Done', 'Skipped']).optional(),
    at: z.iso.datetime().optional(),
  })
  .superRefine((r, ctx) => {
    const needs = metrics(r.method)
    const error = (key: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [key], message })
    for (const key of ['reps', 'load', 'meters', 'seconds'] as const) {
      if (needs[key] !== (r[key] !== undefined)) error(key, `Check ${key} for ${r.method}`)
    }
    if (needs.load !== !!r.unit || (!needs.load && r.per_hand)) error('unit', 'Check the load unit')
    if (r.ceiling && (!r.reps || (!r.result && r.ceiling < r.reps)))
      error('ceiling', 'Check the repetition range')
    if (!!r.at !== !!r.result) error('at', 'Record the result and time together')
    if (r.block === 'AMRAP' && !r.window) error('window', 'Set the time cap in seconds')
    if (r.block === 'Interval' && !r.window && !r.seconds)
      error('window', 'Set the work window in seconds')
    if (r.tempo && (!r.reps || r.tempo === '0-0-0-0'))
      error('tempo', 'Use a nonzero tempo with repetitions')
    if (r.strategy === 'Percentage' && (!r.maximum || !r.percent || !needs.load))
      error('percent', 'Enter a training maximum and percentage')
    if (r.strategy === 'Double progression' && (!r.ceiling || !needs.load))
      error('ceiling', 'Set a maximum rep target for a loaded movement')
    if (
      (r.strategy === 'Time' && !needs.seconds) ||
      (r.strategy === 'Distance' && !needs.meters) ||
      (r.strategy === 'Repetitions' && !needs.reps) ||
      (r.strategy === 'Linear' && !needs.load)
    )
      error('strategy', 'Choose a compatible progression')
  })
export type Drill = z.infer<typeof drill>
export const cycle = z.strictObject({
  id: z.uuid(),
  workout: z.uuid(),
  name: label,
  week: z.int().min(1).max(52),
  day: z.int().min(1).max(7),
  deload: z.boolean().optional(),
})
export type TrainingDay = z.infer<typeof cycle>
