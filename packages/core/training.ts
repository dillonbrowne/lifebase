import type { z } from 'zod'
import type { Input, Value } from '../contracts'
import { destination, selectFeature, type Scoped } from '../contracts/features'
import { mapped, readField, type moduleRun } from '../contracts/productivity'
import { structuredSchema } from '../contracts/structured'
import { dateOf, preparation, rowsOf } from '../contracts/training'
import { definitions } from '../db/repository'
import { canReadAllFields, requireAction } from '../permissions/policy'
import { createBatch, createOnce, get, Problem } from './service'

function authorized(d: Scoped | undefined, write = false): Scoped {
  if (!d || !canReadAllFields(d.slug)) throw new Problem('Training feature unavailable', 403)
  requireAction('schema.read', d.slug)
  requireAction('records.read', d.slug)
  if (write) requireAction('records.create', d.slug)
  return d
}
function optional(d: Scoped, slot: string, value: Value | undefined) {
  const field = d.instance?.fields[slot]
  return field && value !== undefined ? { [field]: value } : {}
}
export async function startTraining(
  input: z.infer<typeof moduleRun>,
  actor: string,
  action: 'workout' | 'training_date' | 'program',
) {
  if (!input.date || !input.request) throw new Problem('Provide a local date and request UUID')
  const objects = await definitions()
  const source = await get(input.source)
  const d = authorized(selectFeature(objects, action, source.kind))
  if (
    source.trashed ||
    source.version !== input.version ||
    (input.feature && d.instance?.id !== input.feature)
  )
    throw new Problem('Source changed. Reload and retry.', 409)
  const key = `training:${input.request}`
  if (action === 'program') {
    const enrollment = authorized(destination(objects, d, 'enrollment'), true)
    const schedule = authorized(destination(objects, enrollment, 'training_date'), true)
    const target = d.fields.find((f) => f.key === mapped(d, 'workouts'))?.target
    if (!target) throw new Problem('Choose a workout collection')
    const workouts = authorized(selectFeature(objects, 'workout', target))
    const days = structuredSchema('cycle').parse(source.data[mapped(d, 'days')]).rows
    const entries: Input[] = [
      {
        kind: enrollment.slug,
        title: input.title,
        data: {
          [mapped(enrollment, 'date')]: input.date,
          [mapped(enrollment, 'program')]: [source.id],
          [mapped(enrollment, 'source_version')]: source.version,
          [mapped(enrollment, 'status')]: 'Active',
        },
      },
    ]
    // Resolve each visible template once. A repeated week uses the same revision.
    const templates = new Map<string, typeof source>()
    for (const day of days) {
      const workout = templates.get(day.workout) ?? (await get(day.workout))
      if (workout.kind !== workouts.slug || workout.trashed)
        throw new Problem('Workout unavailable', 409)
      templates.set(workout.id, workout)
      const plan = structuredSchema('prescription').parse(workout.data[mapped(workouts, 'plan')]).rows
      entries.push({
        kind: schedule.slug,
        title: workout.title,
        data: {
          [mapped(schedule, 'date')]: dateOf(input.date, day),
          [mapped(schedule, 'status')]: 'Scheduled',
          [mapped(schedule, 'workout')]: [workout.id],
          [mapped(schedule, 'source_version')]: workout.version,
          [mapped(schedule, 'plan')]: rowsOf(
            day.deload ? plan.map((r) => ({ ...r, strategy: 'Deload' as const })) : plan,
          ),
          ...optional(schedule, 'start', input.start),
          ...optional(schedule, 'time_zone', input.zone),
        },
      })
    }
    const [run] = await createBatch(entries, actor, { key, nest: true })
    if (!run) throw new Problem('Enrollment unavailable', 409)
    return run
  }
  const log = authorized(destination(objects, d, 'performance'), true)
  const scheduled = action === 'training_date'
  if (scheduled && readField(d, source, 'status') !== 'Scheduled')
    throw new Problem('Choose a scheduled workout', 409)
  if (scheduled && source.parent) {
    const parent = await get(source.parent)
    const enrollment = selectFeature(objects, 'enrollment', parent.kind)
    if (
      enrollment?.instance?.target === source.kind &&
      (parent.trashed || readField(authorized(enrollment), parent, 'status') !== 'Active')
    )
      throw new Problem('Resume the program before starting a scheduled workout', 409)
  }
  const field = log.instance?.fields['scheduled']
  if (scheduled && !field) throw new Problem('Map the scheduled workout relation first')
  const plan = structuredSchema('prescription').parse(source.data[mapped(d, 'plan')]).rows
  return createOnce(
    {
      kind: log.slug,
      title: input.title,
      data: {
        ...preparation(log, plan, input.date),
        ...optional(log, scheduled ? 'scheduled' : 'workout', [source.id]),
        ...optional(log, 'source_version', source.version),
      },
    },
    actor,
    key,
    scheduled && field ? { field, source: source.id } : undefined,
  )
}
