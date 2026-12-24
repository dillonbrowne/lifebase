import { useEffect, useState } from 'react'
import { day, type Entry, type Value } from '../../packages/contracts'
import type { Feature } from '../../packages/contracts/recipes'
import { dailyMacros, portions } from '../../packages/contracts/nutrition'
import { Button, DatePicker } from '../../packages/ui'
import { Rows } from './Groups'
import { PhotoButtons, ReadButton, usePhoto } from './Inventory'
import { api, problem, useStatus } from './store'

export function DailyMacros({ feature, records }: { feature: Feature; records: readonly Entry[] }) {
  const [date, select] = useState(day)
  const totals = dailyMacros(feature, records, date)
  return (
    <section className="panel stack mb-4" aria-label="Daily macros">
      <div className="row wrap">
        <strong className="grow">{feature.label ?? 'Daily macros'}</strong>
        <DatePicker label="Totals for" value={date} onValueChange={(v) => select(v || day())} />
      </div>
      <div aria-live="polite">
        {totals.count ? (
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
      <small>From entries in this view. Calories are estimated from protein, carbs and fat.</small>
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
  const [editing, edit] = useState(false)
  const reviewing = review !== undefined
  useEffect(() => {
    if (!pending || !(busy || reviewing)) return
    pending(true)
    return () => pending(false)
  }, [pending, busy, reviewing])
  async function read() {
    if (!photo) return
    wait(true)
    try {
      const draft = await api.readMealPhoto(photo.file, kind)
      update(draft.rows.length ? draft : '')
    } catch (err) {
      problem(err)
    } finally {
      wait(false)
    }
  }
  if (reviewing) {
    const suggested = portions(review)
    const rows = [...portions(value), ...suggested]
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
  if (!status?.vision)
    return (
      <small>
        To estimate ingredients from a photo, choose a photo model in Settings → AI & search.
      </small>
    )
  return (
    <div className="stack">
      <PhotoButtons photo={photo} choose={choose} disabled={busy} />
      <ReadButton photo={photo} busy={busy} read={() => void read()}>
        Estimate ingredients
      </ReadButton>
      {photo && (
        <Button type="button" variant="ghost" disabled={busy} onClick={clear}>
          Remove photo
        </Button>
      )}
    </div>
  )
}
