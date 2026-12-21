import type { Definition, Entry } from '../../../packages/contracts'
import { Progress } from '../../../packages/ui'
import { summary } from './summary'

export function RecordSummary({ d, r }: { d: Definition; r: Entry }) {
  const values = summary(d, r)
  if (!values.length) return null
  return (
    <span className="recordMeta">
      {values.map(({ label, key, progress }) =>
        progress === undefined ? (
          <span key={key}>{label}</span>
        ) : (
          <Progress key={key} value={progress} />
        ),
      )}
    </span>
  )
}
