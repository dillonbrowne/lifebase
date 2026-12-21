import { definition, field, type Field, type Definition, slug, view, key, name } from '../contracts'
import { z } from 'zod'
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
  const targets = new Set<string>()
  return m.objects.map((source) => {
    const binding = spec.bindings[source.slug]
    const target = binding?.target ?? source.slug
    if (targets.has(target)) throw new ModuleConflict('Duplicate module target')
    targets.add(target)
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
      const relation = spec.bindings[f.target]?.target ?? f.target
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
        fields.push({ ...f, key: k, target: relation })
      }
    }
    return definition.parse({
      ...(prior ?? source),
      slug: target,
      fields,
      module: { id: spec.id, version: spec.revision, source: source.slug, fields: mapping },
    })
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
