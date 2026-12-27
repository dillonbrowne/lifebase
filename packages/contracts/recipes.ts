import { z } from 'zod'
import type { Field } from './index'
import { methods, phases, programStates, scheduleStates } from './training-values'

type Slots = Record<string, Field['type']>
interface FeatureSpec {
  title: string
  slots: Slots
  optional?: Slots
  target?: keyof typeof registry
  options?: Record<string, string[]>
  multiple?: boolean
}
const asset = {
  barcode: 'text',
  quantity: 'number',
  type: 'select',
  photo: 'photo',
  category: 'text',
  brand: 'text',
  model: 'text',
  serial_number: 'text',
} as const
const assetOptions = { type: ['Place', 'Box', 'Item'] }
const status = { status: ['To do', 'In progress', 'Done'] }
export const registry = {
  capture: { title: 'Quick capture', slots: {}, optional: { folder: 'text' } },
  completion: {
    title: 'Task completion',
    slots: { status: 'select', due: 'date' },
    optional: { due_time: 'time', time_zone: 'timezone', priority: 'select', project: 'relation' },
    options: status,
  },
  recurrence: {
    title: 'Repeat on completion',
    slots: { status: 'select', due: 'date', repeat: 'select' },
    options: { ...status, repeat: ['Daily', 'Weekly', 'Monthly'] },
  },
  projects: {
    title: 'Active projects',
    slots: { status: 'select', progress: 'percentage', due: 'date' },
    options: { status: ['Planned', 'Active', 'Paused', 'Done'] },
  },
  goals: { title: 'Goal progress', slots: { progress: 'percentage', deadline: 'date' } },
  daily: { title: 'Daily record', slots: { date: 'date' } },
  macros: { title: 'Macro tracking', slots: { date: 'date', ingredients: 'nutrition' } },
  movement: {
    title: 'Exercise library',
    slots: { method: 'select', muscle: 'text', equipment: 'text', cue: 'long text' },
    options: { method: [...methods] },
    optional: { demonstration: 'file', alternatives: 'relation' },
  },
  workout: {
    title: 'Workout builder',
    slots: { plan: 'prescription' },
    optional: { exercises: 'relation' },
    target: 'performance',
  },
  program: {
    title: 'Training program',
    slots: { days: 'cycle', workouts: 'relation' },
    target: 'enrollment',
  },
  enrollment: {
    title: 'Program enrollment',
    slots: { program: 'relation', date: 'date', status: 'select', source_version: 'number' },
    options: { status: programStates },
    target: 'training_date',
  },
  training_date: {
    title: 'Scheduled workout',
    slots: {
      plan: 'prescription',
      date: 'date',
      status: 'select',
      workout: 'relation',
      source_version: 'number',
    },
    optional: { start: 'time', time_zone: 'timezone' },
    options: { status: scheduleStates },
    target: 'performance',
  },
  performance: {
    title: 'Guided training and set history',
    slots: {
      date: 'date',
      plan: 'prescription',
      sets: 'performance',
      status: 'select',
      started: 'datetime',
      finished: 'datetime',
      paused: 'datetime',
      elapsed: 'number',
      timer: 'datetime',
      timer_type: 'text',
    },
    optional: { workout: 'relation', scheduled: 'relation', source_version: 'number', effort: 'rating' },
    options: { status: phases },
  },
  body_metrics: { title: 'Measurement trends', slots: { date: 'date', measurements: 'measurements' } },
  reminder: { title: 'Renewals and follow-ups', slots: { date: 'date' }, multiple: true },
  steps: { title: 'Guided steps with timers', slots: { steps: 'steps' }, multiple: true },
  scale: {
    title: 'Scale quantities',
    slots: { ingredients: 'ingredients', servings: 'number' },
    multiple: true,
  },
  shopping: {
    title: 'Generate a shopping list',
    slots: { ingredients: 'ingredients', servings: 'number' },
    target: 'list',
    multiple: true,
  },
  list: { title: 'Generated list', slots: { items: 'checklist', recipes: 'relation' } },
  checklist: {
    title: 'Run a checklist template',
    slots: { items: 'checklist' },
    target: 'run',
    multiple: true,
  },
  run: {
    title: 'Checklist runs',
    slots: { items: 'checklist', template: 'relation', template_version: 'number' },
  },
  packing: {
    title: 'Append template items',
    slots: { packing: 'checklist' },
    target: 'checklist',
    multiple: true,
  },
  travel: { title: 'Itinerary', slots: { start: 'date' }, target: 'stop', multiple: true },
  stop: {
    title: 'Zoned stops',
    slots: {
      trip: 'relation',
      date: 'date',
      start: 'time',
      time_zone: 'timezone',
      arrival_date: 'date',
      arrival: 'time',
      arrival_zone: 'timezone',
    },
  },
  habits: {
    title: 'Check-ins and streaks',
    slots: { weekly_target: 'number' },
    target: 'log',
    multiple: true,
  },
  log: { title: 'Check-in history', slots: { habit: 'relation', date: 'date', completed: 'checkbox' } },
  barcode: { title: 'Scan a barcode', slots: { barcode: 'text' }, multiple: true },
  labels: { title: 'Print QR labels', slots: {} },
  assets: { title: 'Scan, look up and batch items', slots: asset, options: assetOptions },
  recognition: { title: 'Recognize items from photos', slots: asset, options: assetOptions },
  containers: {
    title: 'Container contents',
    slots: { type: 'select', photo: 'photo', quantity: 'number' },
    options: assetOptions,
  },
  contacts: {
    title: 'Contact sync',
    slots: {
      first_name: 'text',
      last_name: 'text',
      preferred_name: 'text',
      email: 'email',
      phone: 'phone',
      emails: 'contacts',
      phones: 'contacts',
      addresses: 'addresses',
      photo: 'photo',
      birthday: 'date',
      job_title: 'text',
      website: 'url',
    },
  },
  calendar: {
    title: 'Event sync',
    slots: {
      date: 'date',
      start: 'time',
      end_date: 'date',
      end: 'time',
      time_zone: 'timezone',
      location: 'location',
      private: 'checkbox',
      conference: 'url',
    },
  },
  standards: {
    title: 'Approved standards',
    slots: {
      status: 'select',
      priority: 'select',
      language: 'text',
      framework: 'text',
      directory: 'text',
      pattern: 'text',
      repository: 'text',
      rule: 'long text',
      good_example: 'long text',
      bad_example: 'long text',
    },
    options: { status: ['Draft', 'Approved', 'Deprecated'], priority: ['Required', 'Recommended'] },
  },
  accounts: {
    title: 'Account balances',
    slots: { opening_balance: 'money', closed: 'checkbox', last_four: 'text' },
  },
  transactions: {
    title: 'Immutable postings',
    slots: {
      account: 'relation',
      destination: 'relation',
      reverses: 'relation',
      amount: 'money',
      type: 'select',
      status: 'select',
      date: 'date',
      category: 'text',
    },
    options: { type: ['Income', 'Expense', 'Transfer'], status: ['Draft', 'Posted'] },
    target: 'accounts',
  },
  credit_cards: {
    title: 'Credit and balances',
    slots: { last_four: 'text', credit_limit: 'money', account: 'relation' },
    target: 'accounts',
  },
  budgets: {
    title: 'Spending limits',
    slots: { limit: 'money', category: 'text', start: 'date', end: 'date' },
    target: 'transactions',
  },
} as const satisfies Record<string, Omit<FeatureSpec, 'target'> & { target?: string }>
export type FeatureType = keyof typeof registry
export const types = Object.keys(registry) as FeatureType[]
export const spec = (type: FeatureType): FeatureSpec => registry[type]
export function recipeSchema(key: z.ZodString | z.ZodType<string>) {
  const feature = z.strictObject({
    id: key,
    type: z.enum(types),
    version: z.literal(1),
    label: z.string().trim().min(1).max(100).optional(),
    fields: z.record(key, key),
    target: key.optional(),
  })
  return z
    .strictObject({
      version: z.literal(1),
      features: z.array(feature).max(100),
      offline: z.literal(false).optional(),
      defaults: z.record(key, z.union([z.string().max(1000), z.number(), z.boolean()])).optional(),
      summary: z.array(key).max(4).optional(),
      order: z.array(key).max(100).optional(),
      brief: z.array(key).max(100).optional(),
      photo: z.enum(['avatar', 'landscape', 'product']).optional(),
      components: z
        .array(
          z.strictObject({
            id: key,
            name: z.string().trim().min(1).max(100),
            version: z.int().positive(),
            fields: z.array(key).max(100),
            features: z.array(key).max(100),
            parent: key.optional(),
          }),
        )
        .max(100)
        .optional(),
    })
    .meta({ id: 'CollectionRecipe' })
}
export type Recipe = z.infer<ReturnType<typeof recipeSchema>>
export type Feature = Recipe['features'][number]
export function feature(type: FeatureType, target?: string, id: string = type): Feature {
  return {
    id,
    type,
    version: 1,
    fields: Object.fromEntries(Object.keys(spec(type).slots).map((k) => [k, k])),
    ...(target ? { target } : {}),
  }
}
export const financial = (type: FeatureType) =>
  ['accounts', 'transactions', 'budgets', 'credit_cards'].includes(type)
export const protectedType = (type: FeatureType) => financial(type) || type === 'standards'
const unique = (keys: string[]) => new Set(keys).size === keys.length
export function recipeError(d: { fields: Field[]; recipe?: Recipe | undefined }) {
  const r = d.recipe
  if (!r) return
  const keys = new Map(d.fields.map((f) => [f.key, f]))
  for (const k of Object.keys(r.defaults ?? {})) {
    const field = keys.get(k)
    if (
      !field ||
      ![
        'select',
        'status',
        'text',
        'number',
        'percentage',
        'checkbox',
        'rating',
        'date',
        'time',
        'timezone',
      ].includes(field.type)
    )
      return 'Choose a supported property for each default'
    if (r.features.some((f) => protectedType(f.type) && f.fields['status'] === k))
      return 'Set governed status explicitly'
  }
  const valid = (list: string[]) => unique(list) && list.every((k) => keys.has(k))
  if (![r.summary, r.order, r.brief].every((list) => !list || valid(list)))
    return 'Choose distinct, existing display properties'
  if (
    !unique(r.features.map((f) => f.id)) ||
    !unique(r.features.filter((f) => !spec(f.type).multiple).map((f) => f.type))
  )
    return 'Duplicate feature'
  if (r.features.filter((f) => protectedType(f.type)).length > 1) return 'Choose one governed role'
  if (
    r.features.filter((f) => ['contacts', 'calendar', 'completion', 'capture'].includes(f.type)).length >
    1
  )
    return 'Choose one Quick sync role'
  if (
    r.features.some((f) => protectedType(f.type)) &&
    r.features.some((f) =>
      [
        'recurrence',
        'contacts',
        'calendar',
        'capture',
        'completion',
        'assets',
        'recognition',
        'daily',
        'workout',
        'program',
        'enrollment',
        'training_date',
        'performance',
        'movement',
        'body_metrics',
      ].includes(f.type),
    )
  )
    return 'These tools cannot write governed records'
  const shared = new Map<string, string>()
  for (const f of r.features) {
    const s = spec(f.type)
    if (!!s.target !== !!f.target) return `${s.title}: check destination`
    if (
      !valid(Object.values(f.fields)) ||
      Object.keys(f.fields).some(
        (k) => !Object.hasOwn(s.slots, k) && !Object.hasOwn(s.optional ?? {}, k),
      )
    )
      return `${s.title}: choose distinct compatible properties`
    for (const [slot, type] of Object.entries({ ...s.slots, ...s.optional })) {
      if (!f.fields[slot] && s.optional?.[slot]) continue
      const k = f.fields[slot] ?? ''
      const p = keys.get(k)
      if (!p || p.type !== type || s.options?.[slot]?.some((o) => !p.options.includes(o)))
        return `${s.title}: incompatible ${slot}`
      if (['assets', 'recognition', 'containers'].includes(f.type)) {
        if (shared.has(slot) && shared.get(slot) !== k) return `Use the same ${slot} for item tools`
        shared.set(slot, k)
      }
      if (['completion', 'recurrence'].includes(f.type)) {
        if (shared.has(slot) && shared.get(slot) !== k) return `Use the same ${slot} for task tools`
        shared.set(slot, k)
      }
    }
  }
  const components = new Map(r.components?.map((c) => [c.id, c]))
  if (components.size !== (r.components?.length ?? 0)) return 'Duplicate component'
  for (const c of components.values()) {
    if (
      !valid(c.fields) ||
      !unique(c.features) ||
      c.features.some((id) => !r.features.some((f) => f.id === id))
    )
      return 'Missing component property or feature'
    const path = new Set([c.id])
    let parent = c.parent
    while (parent) {
      if (!components.has(parent) || path.has(parent)) return 'Invalid component nesting'
      path.add(parent)
      parent = components.get(parent)?.parent
    }
  }
  return undefined
}
