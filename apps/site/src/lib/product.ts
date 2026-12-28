export { catalog, defaults, library, layouts, objects, collectionTools } from '@lifebase/core/catalog'
export { repository as repo } from '@lifebase/content/project'
import type { Slug } from './guides'

// The next package version may still be in rehearsal. Advance only after publication,
// together with README, UPGRADES and Helm examples (checked by the site suite).
export const version = '2026.12.0-rc.5'
// CI reads the count before the build, so neither the build nor a visitor's browser contacts GitHub.
const count = Number(process.env['SITE_STARS'])
export const stars =
  Number.isInteger(count) && count > 0
    ? new Intl.NumberFormat('en', { notation: 'compact' }).format(count)
    : undefined
// The content inventory is also read directly by Node outside the Astro build.
export const url = (path = '') => (import.meta.env?.BASE_URL ?? '/') + path.replace(/^\/+/, '')
export const doc = (slug?: Slug) => url(`docs/${slug ? slug + '/' : ''}`)
