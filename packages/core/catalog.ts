import { layouts } from '../contracts'
import { library, moduleFor } from '../module-sdk/library'
import { planModule } from '../module-sdk'
import { defaults } from './seed'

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
// Model a fresh workspace with every module installed. Contacts extends
// People in place; replacing its definition would lose the original fields.
export const objects = new Map(defaults.map((object) => [object.slug, object]))
for (const kit of library) {
  const existing = [...objects.values()]
  for (const object of planModule(moduleFor(kit, existing), existing)) objects.set(object.slug, object)
}
