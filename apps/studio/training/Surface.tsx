import { lazy, Suspense } from 'react'
import type { Definition, Entry } from '../../../packages/contracts'
import { recipeOf } from '../../../packages/contracts/features'
const Training = lazy(() => import('./Training'))
export function TrainingSurface({
  d,
  rows,
  single = false,
}: {
  d: Definition
  rows: Entry[]
  single?: boolean
}) {
  const types = single
    ? ['workout', 'training_date', 'performance', 'program', 'enrollment']
    : ['workout', 'training_date', 'performance', 'program', 'enrollment', 'movement', 'body_metrics']
  if (!d.enabled || !recipeOf(d).features.some((f) => types.includes(f.type))) return null
  return (
    <Suspense>
      <Training key={d.slug} source={d} rows={rows} single={single} />
    </Suspense>
  )
}
