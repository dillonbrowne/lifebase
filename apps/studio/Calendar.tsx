import { useState } from 'react'
import type { Entry } from '../../packages/contracts'
import { valueText } from '../../packages/contracts/structured'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, IconButton, Action, Select, Option, DatePicker, useCompact } from '../../packages/ui'
import { day, shift, type Field } from '../../packages/contracts'
import { RecordRow } from './Home'
import { change, openRecord, Glyph } from './store'
import { assign } from './Fields'
import { useCapabilities } from './Capabilities'
function PeriodNavigation({
  title,
  jump,
  today,
  children,
}: {
  title: string
  jump: (by: number) => void
  today: () => void
  children: React.ReactNode
}) {
  return (
    <div className="row wrap tools periodNav">
      <IconButton title="Previous period" onClick={() => jump(-1)}>
        <ChevronLeft />
      </IconButton>
      <h2 aria-live="polite">{title}</h2>
      <IconButton title="Next period" onClick={() => jump(1)}>
        <ChevronRight />
      </IconButton>
      <Button variant="outline" size="sm" onClick={today}>
        Today
      </Button>
      {children}
    </div>
  )
}
const localDate = (value: string) => new Date(value + 'T12:00:00')
export function Timeline({ rows, field }: { rows: Entry[]; field: Field }) {
  const can = useCapabilities()
  const compact = useCompact()
  const [length, setLength] = useState(compact ? 7 : 14)
  const [start, setStart] = useState(() => shift(-2))
  const [hover, preview] = useState('')
  const days = Array.from({ length }, (_, i) => shift(i, localDate(start)))
  const fmt = (value: string) =>
    localDate(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  const dateOf = (r: Entry) => valueText(r.data[field.key])
  function reschedule(r: Entry, value: string) {
    if (can.edit(r.id) && can.field(r.kind, field.key) && value !== dateOf(r))
      change(r, { data: assign(r.data, field, value) })
  }
  return (
    <>
      <PeriodNavigation
        title={`${fmt(start)} – ${fmt(shift(length - 1, localDate(start)))}`}
        jump={(n) => setStart(shift(n * length, localDate(start)))}
        today={() => setStart(shift(-2))}
      >
        <Select
          aria-label="Timeline range"
          value={String(length)}
          onValueChange={(s) => setLength(Number(s))}
        >
          <Option value="7">1 week</Option>
          <Option value="14">2 weeks</Option>
          <Option value="28">4 weeks</Option>
        </Select>
      </PeriodNavigation>
      <div
        className="timeline tableWrap"
        role="region"
        aria-label={'Schedule by ' + field.label}
        tabIndex={0}
      >
        <div
          className="schedule"
          style={{
            gridTemplateColumns: `minmax(var(--schedule-label),1fr) repeat(${length},minmax(44px,1fr))`,
            minWidth: `calc(var(--schedule-label) + ${length * 44}px)`,
          }}
        >
          <strong className="scheduleLabel">{field.label}</strong>
          {days.map((date) => (
            <div key={date} className="dayHeading" aria-current={date === day() ? 'date' : undefined}>
              <small>{localDate(date).toLocaleDateString(undefined, { weekday: 'short' })}</small>
              <strong>{localDate(date).getDate()}</strong>
            </div>
          ))}
          {[...rows]
            .sort((a, b) => (dateOf(a) || 'z').localeCompare(dateOf(b) || 'z'))
            .map((r) => {
              const value = dateOf(r)
              return (
                <div className="scheduleRow" key={r.id}>
                  <div className="scheduleLabel">
                    <div className="row">
                      <Glyph record={r} />
                      <Action className="growText" title={r.title} onClick={() => openRecord(r.id)}>
                        {r.title}
                      </Action>
                    </div>
                    {can.edit(r.id) && can.field(r.kind, field.key) ? (
                      <DatePicker
                        label={r.title + ' ' + field.label}
                        value={value}
                        onValueChange={(next) => reschedule(r, next)}
                      />
                    ) : (
                      <small>{value ? fmt(value) : 'Undated'}</small>
                    )}
                  </div>
                  {days.map((date) => (
                    <div
                      key={date}
                      className="daySlot"
                      data-target={hover === date}
                      data-today={date === day()}
                      onDragOver={(e) => {
                        e.preventDefault()
                        preview(date)
                      }}
                      onDragLeave={() => preview('')}
                      onDrop={(e) => {
                        e.preventDefault()
                        preview('')
                        const item = rows.find((x) => x.id === e.dataTransfer.getData('text/plain'))
                        if (item) reschedule(item, date)
                      }}
                    >
                      {date === value && (
                        <Action
                          className="milestone"
                          draggable={can.edit(r.id) && can.field(r.kind, field.key)}
                          title={r.title + ' · ' + fmt(date)}
                          aria-label={r.title + ' on ' + fmt(date)}
                          onClick={() => openRecord(r.id)}
                          onDragStart={(e) => e.dataTransfer.setData('text/plain', r.id)}
                          onDragEnd={() => preview('')}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )
            })}
        </div>
      </div>
      {rows.some((x) => can.edit(x.id)) && (
        <small className="mt-2 block">
          <span className="mouseHint">
            Drag a marker to move it, or choose a date under a record’s name.
          </span>
          <span className="touchHint">To move a record, choose a date under its name.</span>
        </small>
      )}
    </>
  )
}
export function Calendar({ rows, field }: { rows: Entry[]; field: string }) {
  const can = useCapabilities()
  const compact = useCompact()
  const [date, set] = useState(() => new Date())
  const [mode, switchMode] = useState('Month')
  const month = (n: number) => new Date(date.getFullYear(), date.getMonth() + n, 1)
  function jump(n: number) {
    if (mode === 'Month' || mode === 'Agenda') set(month(n))
    else
      set(new Date(date.getFullYear(), date.getMonth(), date.getDate() + n * (mode === 'Week' ? 7 : 1)))
  }
  const cells = mode === 'Week' ? 7 : mode === 'Day' ? 1 : 42
  return (
    <>
      <PeriodNavigation
        title={date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
        jump={jump}
        today={() => set(new Date())}
      >
        <Select aria-label="Calendar mode" value={mode} onValueChange={switchMode}>
          {['Month', 'Week', 'Day', 'Agenda'].map((x) => (
            <Option key={x}>{x}</Option>
          ))}
        </Select>
      </PeriodNavigation>
      {mode === 'Agenda' ? (
        rows
          .filter((x) => valueText(x.data[field]).startsWith(day(date).slice(0, 7)))
          .sort((a, b) => valueText(a.data[field]).localeCompare(valueText(b.data[field])))
          .map((r) => (
            <div key={r.id} className="row">
              <small>{valueText(r.data[field])}</small>
              <RecordRow r={r} />
            </div>
          ))
      ) : compact && mode === 'Month' ? (
        <CompactMonth rows={rows} field={field} date={date} choose={set} />
      ) : (
        <div className="tableWrap">
          <div className={'calendar ' + mode}>
            {cells > 1 &&
              ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <strong key={d}>{d}</strong>)}
            {Array.from({ length: cells }, (_, i) => {
              const dt = cells === 42 ? month(0) : new Date(date)
              if (cells > 1) dt.setDate(i + dt.getDate() - dt.getDay())
              return (
                <div
                  key={i}
                  aria-current={day(dt) === day() ? 'date' : undefined}
                  className={dt.getMonth() !== date.getMonth() ? 'off' : ''}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const r = rows.find((r) => r.id === e.dataTransfer.getData('text/plain'))
                    if (r && can.edit(r.id) && can.field(r.kind, field))
                      change(r, { data: { ...r.data, [field]: day(dt) } })
                  }}
                >
                  {cells === 1
                    ? dt.toLocaleDateString(undefined, { dateStyle: 'full' })
                    : compact
                      ? dt.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric' })
                      : dt.getDate()}
                  {rows
                    .filter((x) => x.data[field] === day(dt))
                    .map((r) => (
                      <Action
                        draggable={can.edit(r.id) && can.field(r.kind, field)}
                        onDragStart={(e) => e.dataTransfer.setData('text/plain', r.id)}
                        onClick={() => openRecord(r.id)}
                        key={r.id}
                      >
                        {r.title}
                      </Action>
                    ))}
                </div>
              )
            })}
          </div>
        </div>
      )}
      {rows.some((x) => !x.data[field]) && <h3 className="mt-4">Undated</h3>}
      {rows
        .filter((x) => !x.data[field])
        .map((r) => (
          <RecordRow key={r.id} r={r} />
        ))}
    </>
  )
}
/** Seven phone-width columns have no room for titles. Mark busy days and list the chosen one. */
function CompactMonth({
  rows,
  field,
  date,
  choose,
}: {
  rows: Entry[]
  field: string
  date: Date
  choose: (date: Date) => void
}) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1)
  const weeks = Math.ceil(
    (first.getDay() + new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()) / 7,
  )
  const on = (value: string) => rows.filter((r) => valueText(r.data[field]).slice(0, 10) === value)
  const chosen = on(day(date))
  return (
    <>
      <div className="compactMonth" role="group" aria-label="Days">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <small key={d}>{d}</small>
        ))}
        {Array.from({ length: weeks * 7 }, (_, i) => {
          const dt = new Date(date.getFullYear(), date.getMonth(), i + 1 - first.getDay())
          const count = on(day(dt)).length
          const label = dt.toLocaleDateString(undefined, { dateStyle: 'long' })
          return (
            <Action
              key={i}
              aria-label={count ? `${label}, ${count} ${count === 1 ? 'record' : 'records'}` : label}
              aria-pressed={day(dt) === day(date)}
              aria-current={day(dt) === day() ? 'date' : undefined}
              className={dt.getMonth() === date.getMonth() ? undefined : 'off'}
              onClick={() => choose(dt)}
            >
              {dt.getDate()}
              <span className="dots">
                {Array.from({ length: Math.min(3, count) }, (__, dot) => (
                  <i key={dot} />
                ))}
              </span>
            </Action>
          )
        })}
      </div>
      <h3 className="mt-4" aria-live="polite">
        {date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
      </h3>
      {chosen.map((r) => (
        <RecordRow key={r.id} r={r} />
      ))}
      {!chosen.length && <p className="muted">Nothing on this day.</p>}
    </>
  )
}
