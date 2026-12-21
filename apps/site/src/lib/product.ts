import { layouts } from '../../../../packages/contracts'
import { defaults } from '../../../../packages/core/seed'
import { library } from '../../../../packages/module-sdk/library'
import manifest from '../../../../package.json'

export const repo = 'https://github.com/dillonbrowne/lifebase'
export const version = manifest.version
export const url = (path = '') => import.meta.env.BASE_URL + path.replace(/^\/+/, '')
export const doc = (slug = '') => url(`docs/${slug ? slug + '/' : ''}`)
export { defaults, library, layouts }
// The Contacts module extends the existing People object.
export const objects = new Map(
  [...defaults, ...library.flatMap((module) => module.manifest.objects)].map((item) => [
    item.slug,
    item,
  ]),
)
