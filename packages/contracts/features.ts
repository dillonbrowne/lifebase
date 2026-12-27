import type { Definition } from './index'
import {
  feature,
  protectedType,
  financial,
  spec,
  type Feature,
  type FeatureType,
  type Recipe,
} from './recipes'

// The catalog and the adapter for pre-recipe snapshots share these defaults.
const summaries: Record<string, string[]> = {
  projects: ['status', 'due', 'progress'],
  goals: ['deadline', 'progress'],
  tasks: ['priority', 'due', 'status'],
  notes: ['folder'],
  journal: ['date'],
  people: ['job_title', 'email', 'follow_up'],
  organizations: ['website'],
  bookmarks: ['url'],
  books: ['author', 'status', 'rating'],
  recipes: ['servings', 'prep_minutes', 'cook_minutes', 'rating'],
  meal_plans: ['meal', 'servings'],
  food_log: ['date', 'meal', 'ingredients'],
  exercises: ['muscle', 'equipment', 'method'],
  workouts: ['plan'],
  training_programs: ['days'],
  program_enrollments: ['date', 'status'],
  training_schedule: ['date', 'start', 'status', 'plan'],
  workout_log: ['date', 'status', 'sets'],
  body_measurements: ['date', 'measurements'],
  shopping_lists: ['items'],
  checklists: ['items', 'due'],
  checklist_templates: ['items'],
  accounts: ['type', 'institution'],
  credit_cards: ['statement_balance', 'payment_due'],
  transactions: ['amount', 'date', 'status'],
  budgets: ['category', 'limit', 'end'],
  trips: ['destination', 'start', 'end'],
  itinerary: ['date', 'start', 'time_zone'],
  meetings: ['date', 'start', 'time_zone'],
  inventory: ['type', 'quantity', 'room', 'price'],
  warranties: ['expires'],
  vehicles: ['make', 'year', 'mileage'],
  subscriptions: ['price', 'renewal'],
  standards: ['priority', 'language', 'status'],
  decisions: ['status', 'repository', 'date'],
  snippets: ['language'],
  habits: ['weekly_target', 'unit'],
  habit_log: ['date', 'completed', 'measurements'],
  hosts: ['hostname', 'operating_system'],
  services: ['url', 'version'],
  domains: ['registrar', 'renewal'],
}
const reminder = (date: string): Feature => ({
  ...feature('reminder', undefined, date),
  fields: { date },
})
const presets: Record<string, Feature[]> = {
  notes: [feature('capture')],
  tasks: [feature('completion'), feature('recurrence')],
  projects: [feature('projects')],
  goals: [feature('goals')],
  journal: [feature('daily')],
  contacts_people: [feature('contacts'), reminder('follow_up')],
  calendar_meetings: [feature('calendar')],
  kitchen_recipes: [
    { ...feature('steps'), label: 'Start cooking' },
    feature('shopping', 'shopping_lists'),
  ],
  kitchen_shopping_lists: [feature('list')],
  nutrition_food_log: [feature('macros')],
  training_exercises: [feature('movement')],
  training_workouts: [feature('workout', 'workout_log')],
  training_training_programs: [feature('program', 'program_enrollments')],
  training_program_enrollments: [feature('enrollment', 'training_schedule')],
  training_training_schedule: [feature('training_date', 'workout_log'), reminder('date')],
  training_workout_log: [feature('performance')],
  training_body_measurements: [feature('body_metrics')],
  travel_trips: [feature('travel', 'itinerary'), feature('packing', 'checklist_templates')],
  travel_itinerary: [feature('stop')],
  checklists_checklist_templates: [feature('checklist', 'checklists')],
  checklists_checklists: [feature('run')],
  habits_habits: [feature('habits', 'habit_log')],
  habits_habit_log: [feature('log')],
  inventory_inventory: [
    feature('assets'),
    feature('recognition'),
    feature('labels'),
    feature('containers'),
  ],
  inventory_warranties: [reminder('expires')],
  infrastructure_domains: [reminder('renewal')],
  subscriptions_subscriptions: [reminder('renewal')],
  finance_transactions: [feature('transactions', 'accounts')],
  finance_accounts: [feature('accounts')],
  finance_budgets: [feature('budgets', 'transactions')],
  finance_credit_cards: [
    feature('credit_cards', 'accounts'),
    reminder('renewal'),
    reminder('payment_due'),
  ],
  codex_standards: [feature('standards')],
}
export function remapRecipe(
  r: Recipe,
  fields: Record<string, string>,
  targets: Record<string, string>,
): Recipe {
  const key = (k: string) => fields[k] ?? k
  return {
    ...r,
    features: r.features.map((f) => ({
      ...f,
      ...(f.target ? { target: targets[f.target] ?? f.target } : {}),
      fields: Object.fromEntries(Object.entries(f.fields).map(([k, v]) => [k, key(v)])),
    })),
    ...(r.defaults
      ? { defaults: Object.fromEntries(Object.entries(r.defaults).map(([k, v]) => [key(k), v])) }
      : {}),
    ...(r.summary ? { summary: r.summary.map(key) } : {}),
    ...(r.order ? { order: r.order.map(key) } : {}),
    ...(r.brief ? { brief: r.brief.map(key) } : {}),
    ...(r.components
      ? { components: r.components.map((c) => ({ ...c, fields: c.fields.map(key) })) }
      : {}),
  }
}
export function preset(d: Definition): Recipe {
  const m = d.module
  const source = m?.source ?? d.slug
  const key = m ? `${m.id}_${source}` : source
  const eligible = m
    ? !m.id.includes('_') && !(key === 'inventory_inventory' && m.version < 2)
    : !key.includes('_')
  const features = eligible && Object.hasOwn(presets, key) ? (presets[key] ?? []) : []
  const fields = m?.fields ?? {}
  const exists = (k: string) => d.fields.some((p) => p.key === (fields[k] ?? k))
  const summary = Object.hasOwn(summaries, source) ? summaries[source]?.filter(exists) : undefined
  const recipe: Recipe = {
    version: 1,
    features: features
      .filter((f) => protectedType(f.type) || Object.values(f.fields).every(exists))
      .map((f) => {
        const extra = Object.entries(spec(f.type).optional ?? {}).filter(([slot, type]) =>
          d.fields.some((p) => p.key === (fields[slot] ?? slot) && p.type === type),
        )
        return {
          ...f,
          fields: { ...f.fields, ...Object.fromEntries(extra.map(([slot]) => [slot, slot])) },
        }
      }),
    ...(summary ? { summary } : {}),
    ...(source === 'people' ? { photo: 'avatar' } : {}),
    ...(m?.id === 'kitchen' ? { photo: 'landscape' } : {}),
    ...(key === 'kitchen_recipes'
      ? {
          order: [
            'photo',
            'servings',
            'prep_minutes',
            'cook_minutes',
            'rating',
            'ingredients',
            'steps',
            'source',
          ].filter(exists),
          brief: ['servings', 'prep_minutes', 'cook_minutes'].filter(exists),
        }
      : {}),
  }
  return remapRecipe(recipe, fields, {})
}
export const recipeOf = (d: Definition) => d.recipe ?? preset(d)
export const findFeature = (d: Definition | undefined, t: FeatureType) =>
  d && recipeOf(d).features.find((f) => f.type === t)
export const governed = (d?: Definition) => d && recipeOf(d).features.find((f) => protectedType(f.type))
export const isFinancial = (d: Definition) => !!recipeOf(d).features.some((f) => financial(f.type))
export function syncKey(d: Definition, k: string) {
  for (const f of recipeOf(d).features)
    if (['calendar', 'contacts', 'completion', 'recurrence'].includes(f.type) && f.fields[k])
      return f.fields[k]
  return d.module?.fields[k] ?? k
}
// A runtime-only scope. Never persist a selected instance as part of the schema.
export type Scoped = Definition & { instance?: Feature }
export const scope = (d: Definition, f: Feature): Scoped => ({ ...d, instance: f })
export function useFeature(d: Definition | undefined, type: FeatureType) {
  const f = findFeature(d, type)
  return d && f ? scope(d, f) : undefined
}
export function selectFeature(objects: readonly Definition[], type: FeatureType, kind?: string) {
  const matches = objects.flatMap((d) => {
    if (!d.enabled || (kind && d.slug !== kind)) return []
    const bound = useFeature(d, type)
    return bound ? [bound] : []
  })
  if (matches.length === 1) return matches[0]
  // Preserve the historical destination for clients which omit a selector.
  const defaults = matches.filter((d) => preset(d).features.some((f) => f.type === type))
  return defaults.length === 1 ? defaults[0] : undefined
}
export function destination(objects: readonly Definition[], d: Scoped, type: FeatureType) {
  const target = d.instance?.target
  if (!target) return
  const exact = selectFeature(objects, type, target)
  if (exact || d.recipe || objects.some((x) => x.slug === target)) return exact
  return selectFeature(objects, type)
}
export function dependencies(d: Definition, objects: readonly Definition[]) {
  for (const f of d.recipe?.features ?? []) {
    if (!f.target) continue
    const target = objects.find((x) => x.slug === f.target)
    const required = spec(f.type).target
    const other = target && recipeOf(target).features.find((x) => x.type === required)
    if (!target || !other) return `${spec(f.type).title} needs a ${required} destination`
    const relation = (
      {
        shopping: 'recipes',
        checklist: 'template',
        habits: 'habit',
        travel: 'trip',
        program: 'program',
        training_date: 'scheduled',
        ...(other.fields['workout'] ? { workout: 'workout' } : {}),
      } as Record<string, string>
    )[f.type]
    if (relation && target.fields.find((x) => x.key === other.fields[relation])?.target !== d.slug)
      return `${target.label} must link back to ${d.label}`
    if (f.type === 'transactions' || f.type === 'credit_cards') {
      for (const k of f.type === 'transactions' ? ['account', 'destination', 'reverses'] : ['account']) {
        if (
          d.fields.find((x) => x.key === f.fields[k])?.target !==
          (k === 'reverses' ? d.slug : target.slug)
        )
          return `Check ${k} relation`
      }
    }
  }
  return undefined
}
