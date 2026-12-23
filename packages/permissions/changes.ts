import { isDeepStrictEqual as same } from 'node:util'
import { governed } from '../contracts/features'
import type { Definition, Entry, Patch } from '../contracts'
import { principal } from '../db'
import { Problem } from '../core/service'
import { canReadAllFields, fieldAllowed, globalPermission, permits, requireAction, rule } from './policy'
import { conversionChecks } from './conversion'

export function checkDefinition(next: Definition, old?: Definition, creating = new Set<string>()) {
  if (old && !same(governed(old), governed(next)))
    throw new Problem('Use the installer for governed capabilities', 403)
  if (principal().policy && !same(old?.recipe, next.recipe) && (old || next.recipe?.features.length))
    throw new Problem('Workspace administrator required to configure features', 403)
  if (old && !same(old.module, next.module))
    throw new Problem('Use the module installer to change bindings', 403)
  if (
    old?.module &&
    Object.values(old.module.fields).some((k) => {
      const previous = old.fields.find((f) => f.key === k)
      return !next.fields.some(
        (f) => f.key === k && f.type === previous?.type && f.target === previous.target,
      )
    })
  )
    throw new Problem('A module depends on this property', 409)
  if (!principal().policy) return
  const kind = next.slug
  if (!old) {
    if (!globalPermission('schema.objects.create')) throw new Problem('Cannot create objects', 403)
    for (const f of next.fields)
      if (f.target && !creating.has(f.target)) requireAction('schema.read', f.target)
    return
  }
  requireAction('schema.read', kind)
  if (rule(kind)?.readFields) throw new Problem('Cannot replace a partially visible definition', 403)
  if (
    ['label', 'singular', 'icon', 'color'].some(
      (k) => old[k as keyof Definition] !== next[k as keyof Definition],
    )
  )
    requireAction('schema.objects.update', kind)
  if (old.enabled !== next.enabled) requireAction('schema.objects.disable', kind)
  if (
    next.layout !== old.layout ||
    next.hierarchy !== old.hierarchy ||
    !same(old.enabledLayouts, next.enabledLayouts) ||
    !same(old.page, next.page)
  )
    requireAction('layouts.manage', kind)
  if (next.template !== old.template) requireAction('schema.templates.manage', kind)
  for (const before of old.fields)
    if (!next.fields.some((f) => f.key === before.key)) {
      requireAction('schema.fields.delete', kind)
      if (before.type === 'relation') requireAction('schema.relations.manage', kind)
      if (['rollup', 'formula'].includes(before.type)) requireAction('schema.formulas.manage', kind)
    }
  for (const field of next.fields) {
    const prior = old.fields.find((f) => f.key === field.key)
    if (same(prior, field)) continue
    requireAction(
      !prior
        ? 'schema.fields.create'
        : field.type !== prior.type
          ? 'schema.fields.retype'
          : 'schema.fields.update',
      kind,
    )
    if (field.type === 'relation' || prior?.type === 'relation') {
      requireAction('schema.relations.manage', kind)
      if (field.target && !creating.has(field.target)) requireAction('schema.read', field.target)
    }
    if (
      ['rollup', 'formula'].includes(field.type) ||
      (prior && ['rollup', 'formula'].includes(prior.type))
    )
      requireAction('schema.formulas.manage', kind)
  }
  const existing = next.fields.filter((f) => old.fields.some((x) => x.key === f.key))
  if (
    !same(
      existing.map((f) => f.key),
      old.fields.filter((f) => existing.some((x) => x.key === f.key)).map((f) => f.key),
    )
  )
    requireAction('schema.fields.update', kind)
}

export function movesRecord(input: Patch, old: Entry) {
  return (
    (input.parent !== undefined && old.parent !== input.parent) ||
    (input.folderPath !== undefined && (old.folderPath ?? '') !== input.folderPath)
  )
}

export function checkMutation(input: Patch, old?: Entry, canonical?: Entry): Patch {
  const p = principal()
  if (!p.policy) return input
  const kind = old?.kind ?? input.kind
  if (!kind) throw new Problem('Object type required')
  if (!old) {
    requireAction('records.create', kind)
    if (p.policy.spaces && !p.policy.spaces.length) throw new Problem('No authorized destination', 403)
  }
  const restricted = rule(kind)
  if (input.kind && input.kind !== kind) {
    const denied = conversionChecks(kind, input.kind, permits, rule).find((check) => !check.passed)
    if (denied) throw new Problem(`Conversion denied: ${denied.label}`, 403)
  }
  if (input.trashed !== undefined && (old || input.trashed))
    requireAction(input.trashed ? 'records.archive' : 'records.restore', kind)
  if (old && movesRecord(input, old)) {
    requireAction('records.move', kind)
    if (!canReadAllFields(kind)) throw new Problem('Moving records requires full field visibility', 403)
  }
  if (
    old &&
    (Object.keys(input).some((k) => !['version', 'favorite', 'trashed'].includes(k)) ||
      (input.trashed === undefined && input.favorite === undefined))
  )
    requireAction('records.update', kind)
  const patch = { ...input }
  for (const k of ['title', 'body', 'doc', 'links', 'tags', 'parent', 'folderPath', 'cover'] as const) {
    const v = input[k]
    const changed = old ? !same(v, old[k]) : !!(Array.isArray(v) ? v.length : v)
    const key = k === 'doc' ? '$body' : k === 'folderPath' ? '$parent' : '$' + k
    if (v === undefined || fieldAllowed(kind, key, true)) continue
    if (changed) throw new Problem('Cannot write this property', 403)
    delete patch[k]
  }
  if (input.data) {
    for (const [key, value] of Object.entries(input.data))
      if (!fieldAllowed(kind, key, true) && !same(old?.data[key], value))
        throw new Problem('Cannot write this property', 403)
    if (canonical && (restricted?.readFields || restricted?.writeFields)) {
      patch.data = { ...input.data }
      for (const [k, v] of Object.entries(canonical.data))
        if (!fieldAllowed(kind, k, true) || (!fieldAllowed(kind, k) && !(k in input.data)))
          patch.data[k] = v
    }
  }
  return patch
}
