import { definition, field, type Field, type Definition, slug, view, key, name } from '../contracts'
import { z } from 'zod'
import { preset, remapRecipe, recipeOf } from '../contracts/features'
import { remapExpression } from './expressions'
import type { Recipe } from '../contracts/recipes'
import { hierarchyEnabled } from '../contracts'
export {
  attachFeature,
  extractComponent,
  insertComponent,
  updateComponent,
  availableKey,
  type Component,
} from './components'
export {
  registry,
  feature,
  spec,
  types as featureTypes,
  type Feature,
  type Recipe,
  type FeatureType,
} from '../contracts/recipes'
export { recipeOf, dependencies } from '../contracts/features'
export function property(
  label: string,
  type: Field['type'] = 'text',
  options: string[] = [],
  target = '',
) {
  return field.parse({ label, key: slug(label), type, options, target })
}
export function object(
  label: string,
  singular: string,
  icon: string,
  color: string,
  fields: Field[] = [],
  layout: Definition['layout'] = 'Table',
) {
  return definition.parse({ label, slug: slug(label), singular, icon, color, fields, layout })
}
const mapping = z.strictObject({
  target: key,
  // Zero means adopt an existing, unbound object; upgrades are compare-and-set.
  from: z.int().nonnegative(),
  fields: z.record(key, key).default({}),
})
export const moduleSchema = z
  .object({
    name,
    version: name,
    package: z
      .strictObject({
        id: key,
        revision: z.int().positive(),
        bindings: z.record(key, mapping).default({}),
      })
      .optional(),
    objects: z.array(definition).max(100),
    views: z.array(view).default([]),
  })
  .refine(
    (m) => new Set(m.objects.map((d) => d.slug)).size === m.objects.length,
    'Duplicate module object',
  )
export function defineModule(m: z.input<typeof moduleSchema>) {
  return moduleSchema.parse(m)
}
export type Module = z.infer<typeof moduleSchema>
export class ModuleConflict extends Error {}

function mergeRecipe(prior: Definition | undefined, incoming: Recipe) {
  if (!prior) return incoming
  const r = recipeOf(prior)
  const features = [...r.features]
  for (const next of incoming.features) {
    const index = features.findIndex((f) => f.id === next.id)
    const old = features[index]
    if (!old) {
      features.push(next)
      continue
    }
    // Legacy targets were implicit; materialize the actual installation binding.
    if (
      old.type !== next.type ||
      (prior.recipe && old.target !== next.target) ||
      Object.entries(old.fields).some(
        ([slot, key]) => next.fields[slot] !== undefined && next.fields[slot] !== key,
      )
    )
      throw new ModuleConflict(`Conflicting feature: ${next.id}`)
    features[index] = {
      ...next,
      ...old,
      ...(next.target ? { target: next.target } : {}),
      fields: { ...next.fields, ...old.fields },
    }
  }
  const added = incoming.components?.filter((c) => !r.components?.some((old) => old.id === c.id)) ?? []
  return {
    ...incoming,
    ...(prior.recipe ?? {}),
    features,
    ...(incoming.defaults || r.defaults ? { defaults: { ...incoming.defaults, ...r.defaults } } : {}),
    ...(added.length ? { components: [...(r.components ?? []), ...added] } : {}),
  }
}

// Only optional additions are automatic. Never retype a property or replace a
// customized label, layout, template, or value while attaching a capability.
export function planModule(m: Module, existing: Definition[]) {
  const spec = m.package
  if (!spec) {
    if (m.objects.some((o) => o.module)) throw new ModuleConflict('Missing module identity')
    return m.objects
  }
  if (Object.keys(spec.bindings).some((k) => !m.objects.some((o) => o.slug === k)))
    throw new ModuleConflict('Unknown binding source')
  const usedTargets = new Set<string>()
  const targets = Object.fromEntries(
    m.objects.map((o) => [o.slug, spec.bindings[o.slug]?.target ?? o.slug]),
  )
  const properties = Object.fromEntries(
    Object.entries(spec.bindings).map(([k, v]) => [
      k,
      {
        ...existing.find((o) => o.slug === v.target)?.module?.fields,
        ...v.fields,
      },
    ]),
  )
  for (const other of existing) {
    const source = other.module?.source
    if (!source || targets[source] || existing.some((o) => o.slug === source)) continue
    if (existing.filter((o) => o.module?.source === source).length === 1) targets[source] = other.slug
  }
  return m.objects.map((source) => {
    const binding = spec.bindings[source.slug]
    const target = binding?.target ?? source.slug
    if (usedTargets.has(target)) throw new ModuleConflict('Duplicate module target')
    usedTargets.add(target)
    const prior = existing.find((o) => o.slug === target)
    const installed = existing.find((o) => o.module?.id === spec.id && o.module.source === source.slug)
    if (installed && installed.slug !== target)
      throw new ModuleConflict(`${source.label} is already bound`)
    if (
      !!binding !== !!prior ||
      (binding &&
        (binding.from !== (prior?.module?.version ?? 0) ||
          binding.from >= spec.revision ||
          (prior?.module && installed !== prior)))
    )
      throw new ModuleConflict(`Check the installed version of ${source.label}`)
    const mapping = { ...prior?.module?.fields, ...binding?.fields }
    if (Object.keys(mapping).some((k) => !source.fields.some((f) => f.key === k)))
      throw new ModuleConflict('Upgrades cannot remove mapped properties')
    const fields = [...(prior?.fields ?? [])]
    const used = new Set<string>()
    for (const f of source.fields) {
      const k = mapping[f.key] ?? f.key
      if (used.has(k) || (prior?.module?.fields[f.key] && prior.module.fields[f.key] !== k))
        throw new ModuleConflict(`Conflicting mapping for ${f.label}`)
      used.add(k)
      mapping[f.key] = k
      const relation = targets[f.target] ?? f.target
      const current = fields.find((x) => x.key === k)
      if (current) {
        if (
          current.type !== f.type ||
          current.target !== relation ||
          f.options.some((o) => !current.options.includes(o))
        )
          throw new ModuleConflict(`Incompatible property: ${current.label}`)
      } else {
        if (prior && f.required) throw new ModuleConflict('New required properties need a migration')
        fields.push({
          ...f,
          key: k,
          target: relation,
          expression: remapExpression(f, mapping, targets, properties),
        })
      }
    }
    const value = definition.parse({
      ...(prior ?? source),
      slug: target,
      fields,
      module: { id: spec.id, version: spec.revision, source: source.slug, fields: mapping },
    })
    const incoming = source.recipe
      ? remapRecipe(source.recipe, mapping, targets)
      : remapRecipe(preset(value), {}, targets)
    const recipe = mergeRecipe(prior, incoming)
    return definition.parse({ ...value, recipe })
  })
}

/** Configuration only: no records, grants, tenant IDs, credentials or personal views. */
export function copyModule(
  name: string,
  id: string,
  objects: readonly Definition[],
  rename: Record<string, string> = {},
  properties: Record<string, Record<string, string>> = {},
) {
  const names = Object.fromEntries(objects.map((d) => [d.slug, rename[d.slug] ?? `${id}_${d.slug}`]))
  return defineModule({
    name,
    version: '1.0.0',
    package: { id, revision: 1 },
    objects: objects.map((d) => {
      const keys = properties[d.slug] ?? {}
      const local = (k: string) => keys[k] ?? k
      const copy = { ...d }
      delete copy.module
      return {
        ...copy,
        slug: names[d.slug] ?? d.slug,
        enabled: true,
        hierarchy: hierarchyEnabled(d),
        page: { ...d.page, ...(d.page.highlights ? { highlights: d.page.highlights.map(local) } : {}) },
        fields: d.fields.map((f) => ({
          ...f,
          key: local(f.key),
          target: names[f.target] ?? f.target,
          expression: remapExpression(f, keys, names, properties),
        })),
        recipe: remapRecipe(recipeOf(d), keys, names),
      }
    }),
  })
}
export const catalog = [
  object(
    'Books',
    'Book',
    'BookOpen',
    '#a36336',
    [
      property('Author'),
      property('Status', 'select', ['Want to read', 'Reading', 'Finished']),
      property('Rating', 'rating'),
      property('Recommended by', 'relation', [], 'people'),
    ],
    'Gallery',
  ),
  object(
    'Meetings',
    'Meeting',
    'CalendarDays',
    '#416b9c',
    [
      property('Date', 'date'),
      property('Attendees', 'relation', [], 'people'),
      property('Project', 'relation', [], 'projects'),
    ],
    'Calendar',
  ),
  object('Vehicles', 'Vehicle', 'Car', '#2c8181', [
    property('Make'),
    property('Year', 'number'),
    property('Mileage', 'number'),
  ]),
  object('Subscriptions', 'Subscription', 'CreditCard', '#986038', [
    property('Price', 'currency'),
    property('Renewal', 'date'),
    property('Website', 'url'),
  ]),
  object(
    'Trips',
    'Trip',
    'Plane',
    '#4887c0',
    [property('Destination', 'location'), property('Start', 'date'), property('End', 'date')],
    'Timeline',
  ),
]
