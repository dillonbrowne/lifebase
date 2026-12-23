import { layouts } from '../contracts'
import { library } from '../module-sdk/library'
import { defaults, objects } from './seed'
import { recipeOf, spec } from '../module-sdk'

export { objects }
export function collectionTools(slug: string) {
  const object = objects.get(slug)
  if (!object) return []
  return [...new Set(recipeOf(object).features.map((f) => spec(f.type).title))]
}
export { defaults, layouts, library }
export const catalog = [
  {
    name: 'Core workspace',
    summary: 'Ready when you first sign in.',
    id: 'core',
    manifest: { objects: defaults },
  },
  ...library,
]
