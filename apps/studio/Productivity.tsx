import { useEffect, useState } from 'react'
import { Temporal } from '@js-temporal/polyfill'
import { Check, ChevronLeft, ChevronRight, Timer } from 'lucide-react'
import {
  Button,
  Checkbox,
  Dialog,
  Disclosure,
  DisclosureTitle,
  Form,
  Input,
  Option,
  Select,
} from '../../packages/ui'
import { type Entry, type Definition, type Patch, day, shift } from '../../packages/contracts'
import { ingredients, mapped, readField } from '../../packages/contracts/productivity'
import { groupValue, isGroup, structuredSchema } from '../../packages/contracts/structured'
import { api, run, acceptRecord, openRecord, active, activeById, useWorkspace, add } from './store'
import { useCapabilities } from './Capabilities'
import { Finance } from './Finance'
import { InventoryActions } from './Inventory'
import { isInventory } from '../../packages/contracts/inventory'

type Props = { r: Entry; d: Definition; edit?: (patch: Patch) => void; ready?: boolean }
function Cook({
  steps,
  close,
}: {
  steps: { instruction: string; minutes?: number | undefined; section?: string | undefined }[]
  close: () => void
}) {
  const [index, move] = useState(0)
  const [deadline, set] = useState(0)
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (!deadline) return
    const timer = setInterval(() => tick(Date.now()), 500)
    return () => clearInterval(timer)
  }, [deadline])
  const step = steps[index]
  if (!step) return null
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000))
  return (
    <Dialog title={`Step ${index + 1} of ${steps.length}`} close={close}>
      <div className="stack">
        {step.section && <small>{step.section}</small>}
        <p className="text-xl leading-relaxed whitespace-pre-wrap">{step.instruction}</p>
        {!!step.minutes && (
          <Button
            variant="outline"
            onClick={() => {
              tick(Date.now())
              set(deadline ? 0 : Date.now() + Number(step.minutes) * 60000)
            }}
          >
            <Timer />
            {deadline
              ? seconds
                ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · Cancel`
                : 'Time’s up · Reset'
              : `Start ${step.minutes} min timer`}
          </Button>
        )}
        <div className="row between">
          <Button
            variant="ghost"
            disabled={!index}
            onClick={() => {
              move(index - 1)
              set(0)
            }}
          >
            <ChevronLeft />
            Previous
          </Button>
          <Button
            onClick={() => {
              if (index === steps.length - 1) close()
              else {
                move(index + 1)
                set(0)
              }
            }}
          >
            {index === steps.length - 1 ? (
              <>
                Finish
                <Check />
              </>
            ) : (
              <>
                Next
                <ChevronRight />
              </>
            )}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
function Run({ r, d, ready = true }: Props) {
  const recipe = d.module?.id === 'kitchen'
  const w = useWorkspace()
  const can = useCapabilities()
  const target = w.objects.find(
    (x) =>
      x.enabled &&
      x.module?.id === d.module?.id &&
      x.module?.source === (recipe ? 'shopping_lists' : 'checklists'),
  )
  const field = (k: string) => r.data[mapped(d, k)]
  const base = Number(field('servings') ?? 1)
  const [servings, scale] = useState(String(base))
  const [title, set] = useState((recipe ? 'Shopping · ' : '') + r.title)
  const [cooking, cook] = useState(false)
  const [includeOptional, optional] = useState(true)
  const [excluded, exclude] = useState<string[]>([])
  const [busy, wait] = useState(false)
  const steps = structuredSchema('steps').safeParse(field('steps')).data?.rows ?? []
  const items = structuredSchema('checklist').safeParse(field('items')).data?.rows ?? []
  const conditions = [...new Set(items.flatMap((row) => (row.condition ? [row.condition] : [])))]
  const count = Number(servings)
  const valid =
    Number.isSafeInteger(base) && base > 0 && Number.isSafeInteger(count) && count > 0 && count <= 10000
  const scaled =
    recipe && field('ingredients') && valid ? ingredients(field('ingredients'), base, count) : []
  const create =
    target &&
    can.createKind(target.slug) &&
    can.allow(target.slug, 'records.read') &&
    can.allow(target.slug, 'schema.read')
  if (!recipe && (!items.length || !create)) return null
  async function start() {
    wait(true)
    try {
      const result = await api.runModule({
        source: r.id,
        version: r.version,
        title,
        action: recipe ? 'shopping' : 'checklist',
        ...(recipe
          ? { servings: count }
          : { includeOptional, conditions: conditions.filter((k) => !excluded.includes(k)) }),
      })
      acceptRecord(result)
      openRecord(result.id)
    } finally {
      wait(false)
    }
  }
  return (
    <div className="stack my-3">
      {recipe && steps.length > 0 && (
        <div>
          <Button onClick={() => cook(true)}>Start cooking</Button>
        </div>
      )}
      {cooking && <Cook steps={steps} close={() => cook(false)} />}
      {(!recipe || !!field('ingredients')) && (
        <Disclosure>
          <DisclosureTitle>
            {recipe ? 'Scale ingredients & shop' : 'Start a new checklist'}
          </DisclosureTitle>
          <Form
            className="stack panel mt-2"
            onSubmit={(e) => {
              e.preventDefault()
              run(start())
            }}
          >
            {recipe ? (
              <>
                <label>
                  Servings
                  <Input
                    type="number"
                    min={1}
                    max={10000}
                    required
                    value={servings}
                    onChange={(e) => scale(e.target.value)}
                  />
                </label>
                {scaled.map((x, i) => (
                  <div key={i}>{x.item}</div>
                ))}
                {!valid && <small>Choose whole serving counts for the recipe and shopping list.</small>}
              </>
            ) : (
              <>
                {items.some((x) => x.optional) && (
                  <label className="row">
                    <Checkbox checked={includeOptional} onChange={(e) => optional(e.target.checked)} />
                    Include optional items
                  </label>
                )}
                {conditions.map((k) => (
                  <label className="row" key={k}>
                    <Checkbox
                      checked={!excluded.includes(k)}
                      onChange={(e) =>
                        exclude(e.target.checked ? excluded.filter((x) => x !== k) : [...excluded, k])
                      }
                    />
                    {k}
                  </label>
                ))}
              </>
            )}
            {create && (
              <>
                <label>
                  List name
                  <Input required maxLength={300} value={title} onChange={(e) => set(e.target.value)} />
                </label>
                <Button disabled={!ready || busy || (recipe && !valid)}>
                  {recipe ? 'Create shopping list' : 'Create checklist'}
                </Button>
              </>
            )}
          </Form>
        </Disclosure>
      )}
    </div>
  )
}
function Travel({ r, d, edit }: Props) {
  const w = useWorkspace()
  const can = useCapabilities()
  const [source, choose] = useState('')
  const stops = w.objects.find((x) => x.module?.id === 'travel' && x.module.source === 'itinerary')
  const templates = w.objects.find(
    (x) => x.module?.id === 'checklists' && x.module.source === 'checklist_templates',
  )
  const selected = templates ? activeById(w, source, templates.slug) : undefined
  const packing = mapped(d, 'packing')
  const items = r.data[packing]
  const options = templates ? active(w, templates.slug) : []
  const itinerary = stops
    ? active(w, stops.slug)
        .flatMap((stop) => {
          const trips = stop.data[mapped(stops, 'trip')]
          if (!Array.isArray(trips) || !trips.includes(r.id)) return []
          const field = (k: string) => readField(stops, stop, k)
          const date = field('date'),
            time = field('start'),
            zone = field('time_zone') || 'UTC'
          const arrival = field('arrival'),
            arrivalZone = field('arrival_zone') || zone
          let start = Infinity,
            minutes = 0
          try {
            start = Temporal.PlainDateTime.from(`${date}T${time || '00:00'}`).toZonedDateTime(
              zone,
            ).epochMilliseconds
            if (arrival)
              minutes =
                (Temporal.PlainDateTime.from(
                  `${field('arrival_date') || date}T${arrival}`,
                ).toZonedDateTime(arrivalZone).epochMilliseconds -
                  start) /
                60000
          } catch {
            /* Undated stops follow scheduled ones. */
          }
          return [
            {
              stop,
              start,
              minutes,
              when: [date, time, field('time_zone')].filter(Boolean).join(' '),
              arrival: arrival
                ? [field('arrival_date'), arrival, arrivalZone].filter(Boolean).join(' ')
                : '',
            },
          ]
        })
        .sort((a, b) => a.start - b.start)
    : []
  return (
    <div className="stack my-3">
      {stops && (
        <>
          <div className="row wrap between">
            <h3>Itinerary</h3>
            {can.createKind(stops.slug) && (
              <Button
                variant="outline"
                onClick={() =>
                  run(
                    add({
                      title: 'New stop',
                      kind: stops.slug,
                      data: {
                        [mapped(stops, 'trip')]: [r.id],
                        [mapped(stops, 'date')]: readField(d, r, 'start') || day(),
                      },
                    }),
                  )
                }
              >
                Add stop
              </Button>
            )}
          </div>
          {itinerary.map((x) => (
            <div key={x.stop.id} className="row wrap between">
              <Button variant="ghost" onClick={() => openRecord(x.stop.id)}>
                {x.stop.title}
              </Button>
              <small>
                {x.when}
                {x.arrival && ` → ${x.arrival}`}
                {x.minutes > 0 && ` · ${Math.floor(x.minutes / 60)}h ${x.minutes % 60}m`}
                {x.minutes < 0 && ' · Check arrival date'}
              </small>
            </div>
          ))}
        </>
      )}
      {templates && options.length > 0 && edit && can.field(d.slug, packing) && (
        <div className="row wrap">
          <Select aria-label="Packing template" value={source} onValueChange={choose}>
            {options.map((x) => (
              <Option key={x.id} value={x.id}>
                {x.title}
              </Option>
            ))}
          </Select>
          <Button
            variant="outline"
            disabled={!selected}
            onClick={() => {
              const template = selected?.data[mapped(templates, 'items')]
              if (isGroup(template))
                edit({
                  data: {
                    ...r.data,
                    [packing]: groupValue.parse({
                      rows: [
                        ...(isGroup(items) ? items.rows : []),
                        ...template.rows.map((x) => ({ ...x, done: false })),
                      ],
                    }),
                  },
                })
            }}
          >
            Add packing items
          </Button>
        </div>
      )}
    </div>
  )
}
function Habit({ r, d }: Props) {
  const w = useWorkspace()
  const can = useCapabilities()
  const [busy, set] = useState(false)
  const log = w.objects.find(
    (x) => x.enabled && x.module?.id === 'habits' && x.module.source === 'habit_log',
  )
  if (!log) return null
  const habit = mapped(log, 'habit'),
    date = mapped(log, 'date'),
    completed = mapped(log, 'completed')
  const days = new Set(
    active(w, log.slug).flatMap((x) => {
      const ids = x.data[habit],
        when = x.data[date]
      return Array.isArray(ids) && ids.includes(r.id) && x.data[completed] && typeof when === 'string'
        ? [when]
        : []
    }),
  )
  let streak = 0
  const today = days.has(day())
  while (days.has(shift((today ? 0 : -1) - streak))) streak++
  const target = Number(r.data[mapped(d, 'weekly_target')])
  const week = Array.from({ length: 7 }, (_, i) => shift(i - 6)).filter((x) => days.has(x)).length
  return (
    <div className="panel stack my-3">
      <strong>{streak} day streak</strong>
      <small>
        {week}
        {target > 0 ? ` of ${target}` : ''} in the last 7 days
      </small>
      {can.createKind(log.slug) && [habit, date, completed].every((k) => can.field(log.slug, k)) && (
        <Button
          disabled={today || busy}
          onClick={() => {
            set(true)
            run(
              add(
                {
                  title: `${day()} · ${r.title}`.slice(0, 300),
                  kind: log.slug,
                  data: { [habit]: [r.id], [date]: day(), [completed]: true },
                },
                false,
                `habit:${r.id}:${day()}`,
              ).finally(() => set(false)),
            )
          }}
        >
          {today ? 'Checked in today' : 'Check in today'}
        </Button>
      )}
    </div>
  )
}
export function Productivity(props: Props) {
  const m = props.d.module
  if (!m || !props.d.enabled) return null
  if (m.id === 'habits' && m.source === 'habits') return <Habit {...props} />
  if (isInventory(props.d)) return <InventoryActions {...props} />
  if (m.id === 'finance') return <Finance {...props} />
  if (m.id === 'travel' && m.source === 'trips') return <Travel {...props} />
  if (
    (m.id === 'checklists' && m.source === 'checklist_templates') ||
    (m.id === 'kitchen' && m.source === 'recipes')
  )
    return <Run {...props} />
  return null
}
export function Codex() {
  const [result, set] = useState<string>()
  const [busy, wait] = useState(false)
  async function resolve(form: FormData) {
    wait(true)
    try {
      set(
        (await api.resolveCodex(Object.fromEntries([...form.entries()].filter(([, v]) => v)))).markdown,
      )
    } finally {
      wait(false)
    }
  }
  return (
    <Disclosure className="my-3">
      <DisclosureTitle>Resolve coding standards</DisclosureTitle>
      <Form
        className="panel stack mt-2"
        onSubmit={(e) => {
          e.preventDefault()
          run(resolve(new FormData(e.currentTarget)))
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {['repository', 'path', 'language', 'framework'].map((k) => (
            <label key={k} className="capitalize">
              {k}
              <Input name={k} placeholder={k === 'path' ? 'src/index.ts' : ''} />
            </label>
          ))}
        </div>
        <div className="row wrap">
          <Button disabled={busy}>Resolve approved rules</Button>
          {!!result && (
            <Button
              type="button"
              variant="outline"
              onClick={() => run(navigator.clipboard.writeText(result))}
            >
              Copy Markdown
            </Button>
          )}
        </div>
        {result !== undefined && (
          <pre className="whitespace-pre-wrap break-words">
            {result || 'No matching approved rules.'}
          </pre>
        )}
      </Form>
    </Disclosure>
  )
}
