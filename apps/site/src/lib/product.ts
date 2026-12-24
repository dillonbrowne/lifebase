export { catalog, defaults, library, layouts, objects, collectionTools } from '@lifebase/core/catalog'
export { repository as repo } from '@lifebase/content/project'
import manifest from '../../../../package.json'
import type { Slug } from './guides'

export const version = manifest.version
// CI reads the count before the build, so neither the build nor a visitor's browser contacts GitHub.
const count = Number(process.env['SITE_STARS'])
export const stars =
  Number.isInteger(count) && count > 0
    ? new Intl.NumberFormat('en', { notation: 'compact' }).format(count)
    : undefined
export const url = (path = '') => import.meta.env.BASE_URL + path.replace(/^\/+/, '')
export const doc = (slug?: Slug) => url(`docs/${slug ? slug + '/' : ''}`)
