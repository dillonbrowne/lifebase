import { useEffect, useState } from 'react'
import { day, shift, type Entry, type Value } from '../../packages/contracts'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Feature } from '../../packages/contracts/recipes'
import { dailyMacros, macroTotals } from '../../packages/contracts/nutrition'
import { isGroup } from '../../packages/contracts/structured'
import { Action, Button, DatePicker, Disclosure, DisclosureTitle, IconButton } from '../../packages/ui'
import { Rows } from './Groups'
import { PhotoButtons, ReadButton, usePhoto } from './PhotoInput'
import { api, openRecord, problem, useStatus } from './store'

export function DailyMacros({
  feature,
  records,
  selected,
  select,
}: {
  feature: Feature
  records: readonly Entry[]
  selected: string
  select: (date: string) => void
}) {
  const [today, setToday] = useState(day)
  useEffect(() => {
    const refresh = () => setToday(day())
    const midnight = new Date()
    midnight.setHours(24, 0, 0, 0)
    const timer = setTimeout(refresh, midnight.getTime() - Date.now() + 50)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [today])
  const date = selected || today
  const choose = (next: string) => select(next === today ? '' : next)
  const totals = dailyMacros(feature, records, date)
  const count = totals.entries.length
  return (
    <section className="panel stack mb-4" aria-label="Daily macros">
      <div className="row wrap">
        <strong className="grow">{feature.label ?? 'Daily macros'}</strong>
        <div className="row macroDate">
          <IconButton title="Previous day" onClick={() => choose(shift(-1, new Date(date + 'T12:00')))}>
            <ChevronLeft />
          </IconButton>
          <DatePicker label="Totals for" value={date} onValueChange={choose} />
          <IconButton title="Next day" onClick={() => choose(shift(1, new Date(date + 'T12:00')))}>
            <ChevronRight />
          </IconButton>
        </div>
      </div>
      <div aria-live="polite">
        {count ? (
          <dl className="macroTotals">
            <div>
              <dt>Calories</dt>
              <dd>≈ {Math.round(totals.calories)} kcal</dd>
            </div>
            <div>
              <dt>Protein</dt>
              <dd>{totals.protein.toFixed(1)} g</dd>
            </div>
            <div>
              <dt>Carbs</dt>
              <dd>{totals.carbs.toFixed(1)} g</dd>
            </div>
            <div>
              <dt>Fat</dt>
              <dd>{totals.fat.toFixed(1)} g</dd>
            </div>
          </dl>
        ) : (
          'No ingredients logged for this date in this view.'
        )}
      </div>
      {count > 0 && (
        <Disclosure>
          <DisclosureTitle>
            {count} {count === 1 ? 'entry' : 'entries'} in this view
          </DisclosureTitle>
          {totals.entries.map((entry) => (
            <Action
              key={entry.id}
              className="row between macroEntry"
              onClick={() => openRecord(entry.id)}
            >
              <span>{entry.title}</span>
              <small>≈ {Math.round(macroTotals(entry.rows).calories)} kcal</small>
            </Action>
          ))}
        </Disclosure>
      )}
      {selected && (
        <Button variant="ghost" size="sm" onClick={() => select('')}>
          Back to today
        </Button>
      )}
    </section>
  )
}

export function MealPhoto({
  kind,
  value,
  set,
  pending,
}: {
  kind: string
  value: Value | undefined
  set: (v: Value) => void
  pending: ((busy: boolean) => void) | undefined
}) {
  const status = useStatus()
  const { photo, choose, clear } = usePhoto()
  const [busy, wait] = useState(false)
  const [review, update] = useState<Value>()
  const [destination, pin] = useState('')
  const [editing, edit] = useState(false)
  const reviewing = review !== undefined
  useEffect(() => {
    if (!pending || !(busy || reviewing)) return
    pending(true)
    return () => pending(false)
  }, [pending, busy, reviewing])
  async function read() {
    if (!photo || busy || !destination || destination !== status?.visionRevision) return
    wait(true)
    try {
      const draft = await api.readMealPhoto(photo.file, kind, destination)
      update(draft.rows.length ? { rows: draft.rows.map((row) => ({ ...row, estimated: true })) } : '')
    } catch (err) {
      problem(err)
    } finally {
      wait(false)
    }
  }
  if (reviewing) {
    const suggested = isGroup(review) ? review.rows : []
    const rows = [...(isGroup(value) ? value.rows : []), ...suggested]
    const dismiss = () => {
      clear()
      update(undefined)
    }
    return (
      <div className="panel stack">
        <strong>Review photo estimates</strong>
        {photo && <img className="inventoryPhoto" src={photo.url} alt="Selected meal" />}
        {suggested.length ? (
          <>
            <small>
              Check portions and nutrients before adding. A photo can miss oils, sauces or hidden
              ingredients.
            </small>
            <Rows label="Photo estimates" type="nutrition" value={review} set={update} pending={edit} />
            {rows.length > 1000 && <small role="alert">Keep at most 1,000 ingredients per entry.</small>}
            <Button
              type="button"
              disabled={editing || rows.length > 1000}
              onClick={() => {
                set({ rows })
                dismiss()
              }}
            >
              Add reviewed ingredients
            </Button>
          </>
        ) : (
          <small>No ingredients to add. Try another photo or enter them manually.</small>
        )}
        <Button type="button" variant="ghost" onClick={dismiss}>
          Discard estimates
        </Button>
      </div>
    )
  }
  if (!status?.vision || !status.visionRevision)
    return (
      <small>
        To estimate ingredients from a photo, choose a photo model in Settings → AI & search.
      </small>
    )
  return (
    <div className="stack">
      <PhotoButtons
        photo={photo}
        choose={async (file) => {
          wait(true)
          clear()
          pin(status.visionRevision)
          try {
            await choose(file)
          } finally {
            wait(false)
          }
        }}
        disabled={busy}
      />
      {photo && destination !== status.visionRevision ? (
        <small role="alert">
          The photo model changed. Choose the photo again to use {status.vision}.
        </small>
      ) : (
        <ReadButton photo={photo} busy={busy} read={() => void read()}>
          Estimate ingredients
        </ReadButton>
      )}
      {photo && (
        <Button type="button" variant="ghost" disabled={busy} onClick={clear}>
          Remove photo
        </Button>
      )}
    </div>
  )
}
