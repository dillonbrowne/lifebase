import { isolated } from './isolated.mjs'
import { defaults } from '../packages/core/seed.ts'

await isolated(async ({ sql }) => {
  // Simulate a pre-module People collection so the mapping preview remains covered.
  const people = defaults.find((d) => d.slug === 'people')
  await sql`update object_types set value=${JSON.stringify(people)}::jsonb where slug='people'`
  await import('./modules-ui.mjs')
})
