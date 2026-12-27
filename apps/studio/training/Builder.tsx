import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react'
import {
  Button,
  Checkbox,
  Disclosure,
  DisclosureTitle,
  IconButton,
  Input,
  Option,
  Select,
  Textarea,
} from '../../../packages/ui'
import { type Entry, type Value } from '../../../packages/contracts'
import { selectFeature, useFeature } from '../../../packages/contracts/features'
import { mapped, readField } from '../../../packages/contracts/productivity'
import { structuredSchema } from '../../../packages/contracts/structured'
import {
  blocks,
  drill,
  kindsOfSet,
  methods,
  metrics,
  strategies,
  type Drill,
  type TrainingDay,
} from '../../../packages/contracts/training-values'
import {
  clock,
  defaults,
  drills,
  estimate,
  prescribe,
  rowsOf,
  unlogged,
  type Movement,
} from '../../../packages/contracts/training'
import { movements } from '../../../packages/module-sdk/training'
import { active, api, run, useWorkspace } from '../store'
import { useCapabilities } from '../Capabilities'
import './training.css'

export function formatSet(r: Drill) {
  return [
    r.load
      ? `${r.load} ${r.unit}${r.per_hand ? ' each' : ''}${r.method === 'Assisted' ? ' assist' : ''}`
      : '',
    r.reps
      ? `${r.reps}${!r.result && r.ceiling ? `–${r.ceiling}` : ''} reps${r.per_side ? ' per side' : ''}`
      : '',
    r.meters ? `${r.meters} m` : '',
    r.seconds ? clock(r.seconds) : '',
  ]
    .filter(Boolean)
    .join(' × ')
}
export function useMovements(kind?: string) {
  const w = useWorkspace()
  const source = w.objects.find((d) => d.slug === kind)
  const workout = useFeature(source, 'workout')
  const target = workout?.fields.find((f) => f.key === mapped(workout, 'exercises'))?.target
  const d = selectFeature(w.objects, 'movement', target || undefined)
  if (!d) return []
  return active(w, d.slug).flatMap((r): Movement[] => {
    const method = methods.find((x) => x === readField(d, r, 'method'))
    if (!method) return []
    return [
      {
        movement: r.id,
        exercise: r.title,
        method,
        muscle: readField(d, r, 'muscle') || undefined,
        equipment: readField(d, r, 'equipment') || undefined,
        cue: readField(d, r, 'cue').slice(0, 1000),
      },
    ]
  })
}
export function Picker({ custom = [], choose }: { custom?: Movement[]; choose: (v: Movement) => void }) {
  const [term, search] = useState('')
  const [limit, more] = useState(8)
  const results = [...custom, ...movements].filter((m) =>
    term
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .every((word) =>
        [m.exercise, m.equipment, m.muscle, m.method].join(' ').toLowerCase().includes(word),
      ),
  )
  return (
    <div className="stack trainPicker">
      <Input
        aria-label="Find exercise"
        placeholder="Exercise, muscle or equipment"
        value={term}
        onChange={(e) => {
          search(e.target.value)
          more(8)
        }}
      />
      <div className="trainChoices">
        {results.slice(0, limit).map((m) => (
          <Button type="button" key={m.movement} variant="ghost" onClick={() => choose(m)}>
            <strong>{m.exercise}</strong>
            <small>{[m.muscle, m.equipment].filter(Boolean).join(' · ')}</small>
          </Button>
        ))}
        {!results.length && <small>No match. Try another name or add a custom exercise.</small>}
        {results.length > limit && (
          <Button type="button" variant="outline" onClick={() => more(limit + 20)}>
            Show more
          </Button>
        )}
      </div>
    </div>
  )
}
export function Numbers({
  row,
  edit,
  advanced = false,
}: {
  row: Drill
  edit: (next: Drill) => void
  advanced?: boolean
}) {
  const needs = metrics(row.method)
  function number(
    key:
      | 'load'
      | 'reps'
      | 'seconds'
      | 'meters'
      | 'ceiling'
      | 'rest'
      | 'increment'
      | 'maximum'
      | 'percent'
      | 'rpe'
      | 'rir',
    label: string,
  ) {
    return (
      <label>
        {label}
        <Input
          inputMode="decimal"
          type="number"
          min="0"
          step="any"
          value={row[key] ?? ''}
          onChange={(e) => edit({ ...row, [key]: e.target.value ? Number(e.target.value) : undefined })}
        />
      </label>
    )
  }
  return (
    <div className="trainGrid">
      {needs.load && number('load', row.method === 'Assisted' ? 'Assistance' : 'Load')}
      {needs.load && (
        <label>
          Unit
          <Select
            aria-label="Unit"
            value={row.unit ?? 'kg'}
            onValueChange={(unit) => edit({ ...row, unit: unit === 'lb' ? 'lb' : 'kg' })}
          >
            <Option>kg</Option>
            <Option>lb</Option>
          </Select>
        </label>
      )}
      {needs.reps && number('reps', 'Reps')}
      {needs.seconds && number('seconds', 'Seconds')}
      {needs.meters && number('meters', 'Meters')}
      {advanced && (
        <>
          {needs.reps && number('ceiling', 'Max reps')}
          {number('rest', 'Rest (s)')}
          {number('rpe', 'RPE')}
          {number('rir', 'RIR')}
          {number('increment', 'Increment')}
          {row.strategy === 'Percentage' && (
            <>
              {number('maximum', 'Max load')}
              {number('percent', 'Percent')}
            </>
          )}
        </>
      )}
    </div>
  )
}
function choices<T extends string>(
  label: string,
  value: T,
  options: readonly T[],
  change: (v: T) => void,
) {
  return (
    <label>
      {label}
      <Select
        aria-label={label}
        value={value}
        onValueChange={(v) => {
          const found = options.find((x) => x === v)
          if (found) change(found)
        }}
      >
        {options.map((v) => (
          <Option key={v}>{v}</Option>
        ))}
      </Select>
    </label>
  )
}
function SetEditor({
  value,
  save,
  cancel,
}: {
  value: Drill
  save: (v: Drill) => void
  cancel: () => void
}) {
  const [r, edit] = useState(value)
  const parsed = drill.safeParse(r)
  return (
    <div className="stack panel">
      <label>
        Exercise
        <Input value={r.exercise} onChange={(e) => edit({ ...r, exercise: e.target.value })} />
      </label>
      <div className="trainGrid">
        {choices('Tracking', r.method, methods, (method) => edit({ ...r, ...defaults(method) }))}
        {choices('Set type', r.role, kindsOfSet, (role) => edit({ ...r, role }))}
        {choices('Block', r.block, blocks, (block) => edit({ ...r, block }))}
        <label>
          Group
          <Input value={r.group} onChange={(e) => edit({ ...r, group: e.target.value })} />
        </label>
        {choices('Progression', r.strategy ?? 'Manual', strategies, (strategy) =>
          edit({ ...r, strategy }),
        )}
        <label>
          Tempo
          <Input
            placeholder="3-1-1-0"
            value={r.tempo ?? ''}
            onChange={(e) => edit({ ...r, tempo: e.target.value || undefined })}
          />
        </label>
      </div>
      <Numbers row={r} edit={edit} advanced />
      {['Interval', 'AMRAP', 'EMOM'].includes(r.block) && (
        <label>
          Work window (seconds)
          <Input
            type="number"
            min={1}
            max={3600}
            value={r.window ?? ''}
            placeholder={r.block === 'EMOM' ? '60' : String(r.seconds ?? '')}
            onChange={(e) => edit({ ...r, window: e.target.value ? Number(e.target.value) : undefined })}
          />
        </label>
      )}
      <div className="row wrap">
        {(['per_hand', 'per_side', 'optional'] as const).map((k) => (
          <label key={k} className="row">
            <Checkbox checked={!!r[k]} onChange={(e) => edit({ ...r, [k]: e.target.checked })} />
            {k.replace('_', ' ')}
          </label>
        ))}
      </div>
      <label>
        Notes
        <Input value={r.notes ?? ''} onChange={(e) => edit({ ...r, notes: e.target.value })} />
      </label>
      {!parsed.success && (
        <small role="alert">
          {parsed.error.issues[0]?.path.join('.')}: {parsed.error.issues[0]?.message}
        </small>
      )}
      <div className="row wrap">
        <Button
          type="button"
          disabled={!parsed.success}
          onClick={() => parsed.success && save(parsed.data)}
        >
          Apply set
        </Button>
        <Button type="button" variant="ghost" onClick={cancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
function controls(
  i: number,
  length: number,
  move: (n: number) => void,
  copy: () => void,
  remove: () => void,
) {
  return (
    <div className="row">
      <IconButton title="Move up" disabled={!i} onClick={() => move(i - 1)}>
        <ArrowUp />
      </IconButton>
      <IconButton title="Move down" disabled={i === length - 1} onClick={() => move(i + 1)}>
        <ArrowDown />
      </IconButton>
      <IconButton title="Duplicate" onClick={copy}>
        <Copy />
      </IconButton>
      <IconButton title="Remove" onClick={remove}>
        <Trash2 />
      </IconButton>
    </div>
  )
}
function reorder<T>(rows: T[], i: number, j: number) {
  const result = rows.slice()
  result.splice(j, 0, ...result.splice(i, 1))
  return result
}
function Weeks({
  days,
  workouts,
  save,
}: {
  days: TrainingDay[]
  workouts: Entry[]
  save: (rows: TrainingDay[]) => void
}) {
  const [selected, select] = useState('')
  const item = workouts.find((r) => r.id === selected) ?? workouts[0]
  const week = Math.max(1, ...days.map((v) => v.week))
  const last = days.filter((v) => v.week === week)
  return (
    <div className="stack">
      {days.map((v, i) => {
        const change = (patch: Partial<TrainingDay>) =>
          save(days.map((x) => (x === v ? { ...x, ...patch } : x)))
        return (
          <div key={v.id} className="panel stack">
            <strong>{v.name}</strong>
            <div className="trainGrid">
              {(['week', 'day'] as const).map((k) => (
                <label key={k}>
                  {k === 'day' ? 'Day' : 'Week'}
                  <Input
                    type="number"
                    min={1}
                    max={k === 'day' ? 7 : 52}
                    value={v[k]}
                    onChange={(e) => {
                      if (e.target.validity.valid && e.target.value)
                        change({ [k]: Number(e.target.value) })
                    }}
                  />
                </label>
              ))}
            </div>
            <label className="row">
              <Checkbox checked={!!v.deload} onChange={(e) => change({ deload: e.target.checked })} />
              Deload
            </label>
            {controls(
              i,
              days.length,
              (j) => save(reorder(days, i, j)),
              () => save([...days, { ...v, id: crypto.randomUUID() }]),
              () => save(days.filter((x) => x !== v)),
            )}
          </div>
        )
      })}
      {item ? (
        <>
          <Select aria-label="Workout template" value={item.id} onValueChange={select}>
            {workouts.map((x) => (
              <Option key={x.id} value={x.id}>
                {x.title}
              </Option>
            ))}
          </Select>
          <div className="row wrap">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                save([
                  ...days,
                  {
                    id: crypto.randomUUID(),
                    name: item.title,
                    workout: item.id,
                    week,
                    day: Math.min(7, last.length * 2 + 1),
                  },
                ])
              }
            >
              Add training day
            </Button>
            {!!last.length && week < 52 && (
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  save([
                    ...days,
                    ...last.map((x) => ({ ...x, id: crypto.randomUUID(), week: week + 1 })),
                  ])
                }
              >
                Repeat week {week}
              </Button>
            )}
          </div>
        </>
      ) : (
        <small>Create a workout template first.</small>
      )}
    </div>
  )
}
function ImportPlan({ append }: { append: (rows: Drill[]) => void }) {
  const [text, set] = useState('')
  const can = useCapabilities()
  function parse() {
    if (text.trim().startsWith('{')) return structuredSchema('prescription').parse(JSON.parse(text)).rows
    return text
      .split('\n')
      .filter((x) => x.trim())
      .flatMap((line, i) => {
        const match =
          /^\s*(?:[-*] )?(.+?)\s+(\d{1,2})\s*[x×]\s*(\d{1,4})(?:\s+([\d.]+)\s*(kg|lb))?\s*$/i.exec(line)
        const movement = movements.find((m) => m.exercise.toLowerCase() === match?.[1]?.toLowerCase())
        if (!match || !movement || !Number(match[2]))
          throw Error(`Check exercise and sets on line ${i + 1}`)
        return Array.from({ length: Number(match[2]) }, () =>
          drill.parse({
            ...prescribe(movement),
            reps: Number(match[3]),
            load: match[4] ? Number(match[4]) : undefined,
            unit: match[5]?.toLowerCase(),
          }),
        )
      })
  }
  return (
    <Disclosure>
      <DisclosureTitle>Import a plan</DisclosureTitle>
      <div className="stack">
        <Textarea
          aria-label="Workout draft"
          value={text}
          onChange={(e) => set(e.target.value)}
          placeholder={'Bench press 3 x 8 40 kg\nPush-up 2 x 10'}
        />
        {can.global('ai.ask') && (
          <Button
            type="button"
            variant="ghost"
            disabled={!text}
            onClick={() =>
              run(
                api
                  .ask(
                    `Draft a workout for this request: ${text}. Return only lines like Bench press 3 x 8 40 kg or Push-up 2 x 10. Choose from: ${movements
                      .filter((m) => m.method === 'Load × reps' || m.method === 'Bodyweight')
                      .map((m) => m.exercise)
                      .join(', ')}`,
                  )
                  .then((r) => set(r.text)),
              )
            }
          >
            Ask AI for a draft
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={!text}
          onClick={() =>
            run(
              Promise.resolve().then(() => {
                append(parse())
                set('')
              }),
            )
          }
        >
          Add to preview
        </Button>
      </div>
    </Disclosure>
  )
}
export default function Builder({
  type,
  kind,
  value,
  set,
  pending,
}: {
  type: 'cycle' | 'performance' | 'prescription'
  kind: string | undefined
  value: Value | undefined
  set: (v: Value) => void
  pending?: ((busy: boolean) => void) | undefined
}) {
  const w = useWorkspace()
  const custom = useMovements(kind)
  const [editing, edit] = useState('')
  const [adding, create] = useState<Drill>()
  const drafting = !!editing || !!adding
  useEffect(() => {
    if (!drafting || !pending) return
    pending(true)
    return () => pending(false)
  }, [drafting, pending])
  const [picking, pick] = useState(false)
  const [error, warn] = useState('')
  const rows = drills(value)
  function save(next: (TrainingDay | Drill)[]) {
    const parsed = structuredSchema(type).safeParse(rowsOf(next))
    if (next.length && !parsed.success) {
      warn(parsed.error.issues[0]?.message ?? 'Check these sets')
      return
    }
    set(next.length ? rowsOf(next) : '')
    warn('')
    edit('')
    create(undefined)
    pick(false)
  }
  const program = selectFeature(w.objects, 'program', kind)
  const target = program?.fields.find((f) => f.key === mapped(program, 'workouts'))?.target
  if (type === 'cycle')
    return (
      <div className="training stack">
        {error && <small role="alert">{error}</small>}
        <Weeks
          workouts={target ? active(w, target) : []}
          days={structuredSchema('cycle').safeParse(value).data?.rows ?? []}
          save={save}
        />
      </div>
    )
  return (
    <div className="training stack">
      {error && <small role="alert">{error}</small>}
      {!!rows.length && (
        <small>
          {rows.length} sets · about {Math.ceil(estimate(rows) / 60)} min
        </small>
      )}
      {rows.map((r, i) =>
        editing === r.id ? (
          <SetEditor
            key={r.id}
            value={r}
            cancel={() => edit('')}
            save={(v) => save(rows.map((x) => (x === r ? v : x)))}
          />
        ) : (
          <div
            key={r.id}
            className="trainLine row wrap"
            draggable={!drafting}
            onDragStart={(e) => e.dataTransfer.setData('application/x-lifebase-set', r.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const from = rows.findIndex(
                (x) => x.id === e.dataTransfer.getData('application/x-lifebase-set'),
              )
              if (from >= 0) save(reorder(rows, from, i))
            }}
          >
            <Button
              type="button"
              disabled={drafting}
              className="trainName grow"
              variant="ghost"
              onClick={() => {
                pick(false)
                edit(r.id)
              }}
            >
              <strong>
                {r.group} · {r.exercise}
              </strong>
              <small>
                {r.result ?? r.block} · {formatSet(r)} · {r.rest}s rest
              </small>
            </Button>
            {!drafting &&
              controls(
                i,
                rows.length,
                (j) => save(reorder(rows, i, j)),
                () =>
                  save([
                    ...rows.slice(0, i + 1),
                    { ...unlogged(r), id: crypto.randomUUID() },
                    ...rows.slice(i + 1),
                  ]),
                () => save(rows.filter((x) => x !== r)),
              )}
          </div>
        ),
      )}
      {adding && (
        <SetEditor value={adding} save={(r) => save([...rows, r])} cancel={() => create(undefined)} />
      )}
      {!drafting && (
        <div className="row wrap">
          <Button type="button" variant="outline" onClick={() => pick(!picking)}>
            {picking ? 'Close library' : 'Add exercise'}
          </Button>
          {!!rows.length && (
            <Button
              type="button"
              variant="ghost"
              onClick={() =>
                save([
                  ...rows,
                  ...rows
                    .filter((v) => v.group === rows.at(-1)?.group)
                    .map((v) => ({ ...unlogged(v), id: crypto.randomUUID() })),
                ])
              }
            >
              Repeat group {rows.at(-1)?.group}
            </Button>
          )}
          {type === 'prescription' && rows.at(-1)?.method === 'Time' && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                const last = rows.at(-1)
                if (!last) return
                save([
                  ...rows.slice(0, -1),
                  ...Array.from({ length: 8 }, (_, i) => ({
                    ...last,
                    block: 'Interval' as const,
                    window: 20,
                    seconds: 20,
                    rest: i === 7 ? 0 : 10,
                    id: crypto.randomUUID(),
                  })),
                ])
              }}
            >
              Tabata · 8 × 20s
            </Button>
          )}
        </div>
      )}
      {picking && (
        <Picker
          custom={custom}
          choose={(m) => {
            create(prescribe(m, rows.at(-1)?.group))
            pick(false)
          }}
        />
      )}
      {type === 'prescription' && !drafting && (
        <ImportPlan append={(next) => save([...rows, ...next])} />
      )}
    </div>
  )
}
