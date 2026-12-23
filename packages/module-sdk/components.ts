import { definition, field, key, type Definition } from '../contracts'
import { recipeOf, remapRecipe } from '../contracts/features'
import { feature, spec, type FeatureType, type Recipe } from '../contracts/recipes'
import { remapExpression } from './expressions'

export type Component = NonNullable<Recipe['components']>[number]
export function availableKey(base: string, used: string[]) {
  let id = base.slice(0, 55)
  for (let i = 2; used.includes(id) || !key.safeParse(id).success; i++) {
    if (i > 200) throw Error('Choose a different name')
    id = base.slice(0, 55) + '_' + i
  }
  return id
}
export function attachFeature(
  d: Definition,
  type: FeatureType,
  bindings: Record<string, string>,
  target?: string,
  label?: string,
  replace?: string,
) {
  const recipe = recipeOf(d)
  const fields = [...d.fields]
  const previous = recipe.features.find((f) => f.id === replace)
  if (replace && previous?.type !== type) throw Error('Choose an existing feature of the same type')
  if (
    Object.keys(bindings).some(
      (k) => !Object.hasOwn(spec(type).slots, k) && !Object.hasOwn(spec(type).optional ?? {}, k),
    )
  )
    throw Error('Unknown feature property')
  const f = feature(
    type,
    target,
    previous?.id ??
      availableKey(
        type,
        recipe.features.map((x) => x.id),
      ),
  )
  if (label?.trim()) f.label = label.trim()
  for (const slot of Object.keys(spec(type).optional ?? {})) {
    const k = bindings[slot]
    if (k) f.fields[slot] = k
  }
  for (const [slot, kind] of Object.entries(spec(type).slots)) {
    const existing = bindings[slot]
    if (existing) {
      f.fields[slot] = existing
      continue
    }
    const k = availableKey(
      slot,
      fields.map((x) => x.key),
    )
    f.fields[slot] = k
    fields.push(
      field.parse({
        key: k,
        label: slot.slice(0, 1).toUpperCase() + slot.slice(1).replaceAll('_', ' '),
        type: kind,
        options: spec(type).options?.[slot],
        target: kind === 'relation' ? (slot === 'reverses' ? d.slug : (target ?? '')) : '',
      }),
    )
  }
  const features = previous
    ? recipe.features.map((x) => (x === previous ? f : x))
    : [...recipe.features, f]
  return definition.parse({ ...d, fields, recipe: { ...recipe, features } })
}
export function extractComponent(source: Definition, id: string) {
  const r = recipeOf(source)
  const parts = r.components ?? []
  const root = parts.find((c) => c.id === id)
  if (!root) throw Error('Select a component')
  const selected = new Set([id])
  for (let n = 0; n < parts.length; n++)
    for (const c of parts) if (c.parent && selected.has(c.parent)) selected.add(c.id)
  const components = parts
    .filter((c) => selected.has(c.id))
    .map((c) => ({ ...c, parent: c.id === id ? undefined : c.parent }))
  const features = r.features.filter((f) => components.some((c) => c.features.includes(f.id)))
  const keys = new Set([
    ...components.flatMap((c) => c.fields),
    ...features.flatMap((f) => Object.values(f.fields)),
  ])
  // Include transitive operands, even when the author picked only the result.
  const properties = new Map(source.fields.map((f) => [f.key, f]))
  for (const k of keys) {
    const f = properties.get(k)
    if (f?.type === 'formula') {
      for (const name of f.expression.match(/\b[a-z][a-z0-9_]*\b(?!\s*\()/g) ?? [])
        if (properties.has(name)) keys.add(name)
    }
    if (f?.type === 'rollup') {
      const [, prop, kind] = f.expression.split(' ')
      if (kind === source.slug && prop && properties.has(prop)) keys.add(prop)
      for (const p of source.fields)
        if (p.type === 'relation' && (!kind || p.target === kind)) keys.add(p.key)
    }
  }
  const defaults = Object.fromEntries(Object.entries(r.defaults ?? {}).filter(([k]) => keys.has(k)))
  return definition.parse({
    slug: source.slug,
    label: root.name,
    singular: root.name,
    icon: source.icon,
    color: source.color,
    fields: source.fields.filter((f) => keys.has(f.key)),
    recipe: { version: 1, components, features, defaults },
  })
}
// Instances are pinned snapshots. Every internal reference is namespaced together.
export function insertComponent(
  d: Definition,
  part: Definition,
  prefix: string,
  bindings: Record<string, string> = {},
) {
  const r = recipeOf(d),
    source = recipeOf(part)
  const roots = source.components?.filter((c) => !c.parent)
  const root = roots?.[0]
  if (!root || roots?.length !== 1) throw Error('Choose one component')
  const selected = extractComponent(part, root.id)
  if (
    selected.fields.length !== part.fields.length ||
    selected.recipe?.features.length !== source.features.length
  )
    throw Error('Unexpected component properties or features')
  if (Object.keys(bindings).some((k) => !part.fields.some((f) => f.key === k)))
    throw Error('Unknown component property')
  const name = (k: string) => key.parse(prefix + '_' + k)
  const keys = Object.fromEntries(part.fields.map((f) => [f.key, bindings[f.key] || name(f.key)]))
  if (new Set(Object.values(keys)).size !== part.fields.length) throw Error('Choose distinct properties')
  const nested = remapRecipe(source, keys, { [part.slug]: d.slug })
  const components =
    nested.components?.map((c) => ({
      ...c,
      id: name(c.id),
      parent: c.parent ? name(c.parent) : undefined,
      features: c.features.map(name),
    })) ?? []
  const features = nested.features.map((f) => ({ ...f, id: name(f.id) }))
  const fields = part.fields.flatMap((f) => {
    const target = f.target === part.slug ? d.slug : f.target
    if (bindings[f.key]) {
      const current = d.fields.find((x) => x.key === bindings[f.key])
      if (
        !current ||
        current.type !== f.type ||
        current.target !== target ||
        f.options.some((o) => !current.options.includes(o))
      )
        throw Error(`Incompatible property: ${f.label}`)
      return []
    }
    return [
      {
        ...f,
        key: name(f.key),
        label: `${prefix.replaceAll('_', ' ')} · ${f.label}`,
        target,
        expression: remapExpression(f, keys, { [part.slug]: d.slug }, { [part.slug]: keys }),
      },
    ]
  })
  return definition.parse({
    ...d,
    fields: [...d.fields, ...fields],
    recipe: {
      ...r,
      defaults: { ...nested.defaults, ...r.defaults },
      features: [...r.features, ...features],
      components: [...(r.components ?? []), ...components],
    },
  })
}

/** Upgrade a pinned instance only by adding optional properties and tools. */
export function updateComponent(
  d: Definition,
  part: Definition,
  prefix: string,
  bindings: Record<string, string> = {},
) {
  const r = recipeOf(d)
  const root = part.recipe?.components?.find((c) => !c.parent)
  const id = `${prefix}_${root?.id}`
  const prior = r.components?.find((c) => c.id === id)
  if (!root || !prior || root.version <= prior.version) throw Error('Choose a newer component version')
  const previous = extractComponent(d, id)
  const priorRecipe = recipeOf(previous)
  const before = new Set(previous.fields.map((f) => f.key))
  const hasFeature = (id: string) => priorRecipe.features.some((f) => f.id === id)
  const hasPart = (id: string) => priorRecipe.components?.some((c) => c.id === id)
  const next = insertComponent(
    {
      ...d,
      page: { ...d.page, highlights: [] },
      fields: d.fields.filter((f) => !before.has(f.key) || Object.values(bindings).includes(f.key)),
      recipe: { version: 1, features: [], components: [] },
    },
    part,
    prefix,
    bindings,
  )
  const incoming = extractComponent(next, id)
  const after = recipeOf(incoming)
  for (const f of previous.fields) {
    const match = incoming.fields.find((x) => x.key === f.key)
    if (
      !match ||
      match.type !== f.type ||
      match.target !== f.target ||
      match.options.some((o) => !f.options.includes(o))
    )
      throw Error(`Incompatible property: ${f.label}`)
  }
  for (const f of priorRecipe.features) {
    const match = after.features.find((x) => x.id === f.id)
    if (
      !match ||
      match.type !== f.type ||
      match.target !== f.target ||
      Object.entries(f.fields).some(([slot, k]) => match.fields[slot] !== k)
    )
      throw Error(`Changed binding: ${f.id}`)
  }
  for (const c of priorRecipe.components ?? []) {
    const match = after.components?.find((x) => x.id === c.id)
    if (
      !match ||
      match.parent !== c.parent ||
      match.version < c.version ||
      c.fields.some((k) => !match.fields.includes(k)) ||
      c.features.some((k) => !match.features.includes(k))
    )
      throw Error(`Incompatible component: ${c.name}`)
  }
  const added = incoming.fields.filter((f) => !d.fields.some((x) => x.key === f.key))
  if (added.some((f) => f.required)) throw Error('New properties must be optional')
  const features = r.features.map((f) => {
    const match = hasFeature(f.id) && after.features.find((x) => x.id === f.id)
    return match ? { ...f, fields: { ...match.fields, ...f.fields } } : f
  })
  return definition.parse({
    ...d,
    fields: [...d.fields, ...added],
    recipe: {
      ...r,
      defaults: { ...after.defaults, ...r.defaults },
      features: [...features, ...after.features.filter((f) => !hasFeature(f.id))],
      components: [
        ...(r.components ?? []).filter((c) => !hasPart(c.id)),
        ...(after.components ?? []).map((c) => (c.id === id ? { ...c, parent: prior.parent } : c)),
      ],
    },
  })
}
