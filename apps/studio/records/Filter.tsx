import { filter, type Definition } from '../../../packages/contracts'
import { Input, Option, SearchPicker, Select } from '../../../packages/ui'
import { active, useWorkspace } from '../store'
import { needsValue, type Condition } from './view'

type Props = { d: Definition; f: Condition; set: (next: Condition) => void }

export function Filter({ d, f, set }: Props) {
  const w = useWorkspace()
  const field = d.fields.find((x) => x.key === f.field)
  const relation = field?.type === 'relation'
  const operators = filter.shape.op.options.filter(
    (op) => !relation || op === f.op || (op !== 'before' && op !== 'after'),
  )
  const change = (value: string) => set({ ...f, value })
  return (
    <div className="filter" role="group" aria-label="Filter condition">
      <Select
        aria-label="Filter property"
        value={f.field}
        onValueChange={(key) => {
          const target = d.fields.find((x) => x.key === key)
          set({
            field: key,
            op: target?.type === 'relation' && needsValue(f) ? 'contains' : f.op,
            value: '',
          })
        }}
      >
        <Option value="title">Title</Option>
        <Option value="tags">Tags</Option>
        <Option value="favorite">Favorite</Option>
        {d.fields.map((x) => (
          <Option key={x.key} value={x.key}>
            {x.label}
          </Option>
        ))}
      </Select>
      <Select
        aria-label="Operator"
        value={f.op}
        onValueChange={(choice) => set({ ...f, op: filter.shape.op.parse(choice) })}
      >
        {operators.map((op) => (
          <Option key={op}>{op}</Option>
        ))}
      </Select>
      {needsValue(f) &&
        (relation ? (
          <SearchPicker
            label={`${field.label} filter`}
            placeholder={`Choose ${field.label.toLowerCase()}`}
            items={active(w, field.target)}
            selected={f.value ? [f.value] : []}
            onSelect={change}
          />
        ) : (
          <Input
            aria-label="Filter value"
            placeholder={field?.type === 'date' ? 'YYYY-MM-DD or @today' : 'Value'}
            value={f.value}
            onChange={(e) => change(e.target.value)}
          />
        ))}
    </div>
  )
}
