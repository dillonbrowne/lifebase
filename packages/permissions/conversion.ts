import type { Action, ObjectRule } from '../contracts/permissions'

// Conversion rewrites the whole record. Even an empty field allowlist is a restriction.
function unrestricted(rule?: ObjectRule) {
  return rule?.readFields === undefined && rule?.writeFields === undefined
}

export function conversionChecks(
  source: string,
  destination: string | undefined,
  permits: (action: Action, kind: string) => boolean,
  rule: (kind: string) => ObjectRule | undefined,
) {
  const checks = [
    { label: 'Convert source records', passed: permits('records.convert', source) },
    { label: 'Read source records', passed: permits('records.read', source) },
    { label: 'Update source records', passed: permits('records.update', source) },
    { label: 'Source field access', passed: unrestricted(rule(source)) },
  ]
  if (!destination || destination === source)
    return [...checks, { label: 'Select a different destination object', passed: false }]
  return [
    ...checks,
    { label: 'Create destination records', passed: permits('records.create', destination) },
    { label: 'Read destination records', passed: permits('records.read', destination) },
    { label: 'Destination field access', passed: unrestricted(rule(destination)) },
  ]
}
