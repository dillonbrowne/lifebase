import type { Field } from '../contracts'

/** Formula variables are local, but a rollup reads the related collection's keys. */
export function remapExpression(
  f: Field,
  local: Record<string, string>,
  names: Record<string, string>,
  properties: Record<string, Record<string, string>>,
) {
  if (f.type === 'formula')
    return f.expression.replace(/\b[a-z][a-z0-9_]*\b(?!\s*\()/g, (k) =>
      Object.hasOwn(local, k) ? (local[k] ?? k) : k,
    )
  if (f.type !== 'rollup') return f.expression
  const [op, prop, kind] = f.expression.split(' ')
  if (!kind || !prop) return f.expression
  return [op, properties[kind]?.[prop] ?? prop, names[kind] ?? kind].join(' ')
}
