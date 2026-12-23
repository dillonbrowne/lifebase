export { catalog, defaults, library, layouts, objects, collectionTools } from '@lifebase/core/catalog'
export { repository as repo } from '@lifebase/content/project'
import manifest from '../../../../package.json'
import type { Slug } from './guides'

export const version = manifest.version
export const url = (path = '') => import.meta.env.BASE_URL + path.replace(/^\/+/, '')
export const doc = (slug?: Slug) => url(`docs/${slug ? slug + '/' : ''}`)
