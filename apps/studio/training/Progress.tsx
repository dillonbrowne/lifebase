import { useMemo, useState } from 'react'
import { Button, Disclosure, DisclosureTitle, Option, Select } from '../../../packages/ui'
import { day, shift, type Entry } from '../../../packages/contracts'
import { selectFeature, type Scoped } from '../../../packages/contracts/features'
import { mapped, readField } from '../../../packages/contracts/productivity'
import { structuredSchema } from '../../../packages/contracts/structured'
import { dailyMacros } from '../../../packages/contracts/nutrition'
import {
  clock,
  comparable,
  elapsed,
  history,
  kg,
  maxEstimate,
  volume,
} from '../../../packages/contracts/training'
import { openRecord, active, useWorkspace } from '../store'
import { formatSet } from './Builder'

const decimal = (n: number) => String(Math.round(n * 10) / 10)
export function Measurements({ d, rows }: { d: Scoped; rows: Entry[] }) {
  const values = rows
    .flatMap((r) =>
      (
        structuredSchema('measurements').safeParse(r.data[mapped(d, 'measurements')]).data?.rows ?? []
      ).map((v) => ({ ...v, date: v.date ?? readField(d, r, 'date'), title: r.title })),
    )
    .sort((a, b) => b.date.localeCompare(a.date))
  const keys = [...new Set(values.map((v) => `${v.title} · ${v.unit}`))]
  const [metric, choose] = useState('')
  const key = metric || keys[0]
  const data = values.filter((v) => `${v.title} · ${v.unit}` === key)
  const max = Math.max(1, ...data.map((v) => v.amount))
  return (
    <div className="stack">
      <strong>Measurement trends</strong>
      {key ? (
        <>
          <Select aria-label="Measurement" value={key} onValueChange={choose}>
            {keys.map((k) => (
              <Option key={k}>{k}</Option>
            ))}
          </Select>
          {data.slice(0, 12).map((v, i) => (
            <div key={i}>
              <small>{v.date}</small>
              <span className="trainBar" style={{ width: `${Math.max(1, (v.amount / max) * 100)}%` }}>
                {v.amount} {v.unit}
              </span>
            </div>
          ))}
        </>
      ) : (
        <small>Use the measurement name as the title, then add an amount, unit and date.</small>
      )}
    </div>
  )
}
export function Progress({ d, rows }: { d: Scoped; rows: Entry[] }) {
  const w = useWorkspace()
  const [movement, choose] = useState('')
  const [period, range] = useState('All time')
  const [nutrition, toggle] = useState(false)
  const food = selectFeature(w.objects, 'macros')
  const from = period === 'All time' ? '' : shift(period === '7 days' ? -6 : -27)
  const sessions = useMemo(
    () => history(d, rows).filter((v) => readField(d, v.record, 'date') >= from),
    [d, rows, from],
  )
  const sets = sessions.flatMap((v) => v.sets)
  const exercises = new Map(sets.map((r) => [comparable(r), `${r.exercise} · ${r.method}`]))
  const key = exercises.has(movement) ? movement : comparableOrEmpty()
  function comparableOrEmpty() {
    return sets[0] ? comparable(sets[0]) : ''
  }
  const results = sets.filter((r) => comparable(r) === key)
  const best = results.reduce((n, r) => Math.max(n, maxEstimate(r)), 0)
  const muscles = new Map<string, number>()
  for (const set of sets) if (set.muscle) muscles.set(set.muscle, (muscles.get(set.muscle) ?? 0) + 1)
  const load = results.reduce(
    (n, r) => (r.method === 'Assisted' ? Math.min(n || Infinity, kg(r)) : Math.max(n, kg(r))),
    0,
  )
  const reps = results.reduce((n, r) => Math.max(n, r.reps ?? 0), 0)
  const distance = results.reduce((n, r) => Math.max(n, r.meters ?? 0), 0)
  const seconds = results.reduce((n, r) => Math.max(n, r.seconds ?? 0), 0)
  const time = sessions.reduce((n, r) => n + elapsed(d, r.record, 0), 0)
  return (
    <div className="stack">
      <div className="row wrap">
        <strong className="grow">Progress in this view</strong>
        <Select aria-label="Training period" value={period} onValueChange={range}>
          <Option>All time</Option>
          <Option>28 days</Option>
          <Option>7 days</Option>
        </Select>
      </div>
      <div className="trainGrid">
        <div>
          <h2>{sessions.length}</h2>
          <small>Workouts</small>
        </div>
        <div>
          <h2>{sets.length}</h2>
          <small>Working sets</small>
        </div>
        <div>
          <h2>{decimal(time / 60)}</h2>
          <small>Minutes</small>
        </div>
        <div>
          <h2>{decimal(sets.reduce((n, r) => n + volume(r), 0))} kg</h2>
          <small>External volume</small>
        </div>
      </div>
      {!!results.length && (
        <>
          <Select aria-label="Exercise history" value={key} onValueChange={choose}>
            {[...exercises].map(([k, v]) => (
              <Option value={k} key={k}>
                {v}
              </Option>
            ))}
          </Select>
          <strong>Personal records</strong>
          <p>
            {[
              load
                ? `${results[0]?.method === 'Assisted' ? 'Least assistance' : 'Heaviest'} ${decimal(load)} kg`
                : '',
              reps ? `${reps} reps` : '',
              best ? `Estimated 1RM ${decimal(best)} kg` : '',
              distance ? `${distance} m` : '',
              seconds ? clock(seconds) : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {food?.instance && (
            <Button type="button" variant="ghost" onClick={() => toggle(!nutrition)}>
              {nutrition ? 'Hide' : 'Show'} daily macros
            </Button>
          )}
          {sessions
            .flatMap(({ record, sets }) => {
              const matching = sets.filter((r) => comparable(r) === key)
              if (!matching.length) return []
              const date = readField(d, record, 'date')
              const macros =
                nutrition && food?.instance && dailyMacros(food.instance, active(w, food.slug), date)
              return [
                <div key={record.id} className="trainLine">
                  <Button type="button" variant="ghost" onClick={() => openRecord(record.id)}>
                    {date || day(new Date(record.created))} · {record.title}
                  </Button>
                  <p>{matching.map(formatSet).join(' · ')}</p>
                  {macros && !!macros.entries.length && (
                    <small>
                      {decimal(macros.calories)} kcal · {decimal(macros.protein)} g protein
                    </small>
                  )}
                </div>,
              ]
            })
            .slice(0, 10)}
          <Disclosure>
            <DisclosureTitle>Sets by primary muscle</DisclosureTitle>
            {[...muscles].map(([name, n]) => (
              <p
                key={name}
                className="trainBar"
                style={{ width: `${Math.max(10, (n / sets.length) * 100)}%` }}
              >
                {name} · {n}
              </p>
            ))}
          </Disclosure>
        </>
      )}
    </div>
  )
}
