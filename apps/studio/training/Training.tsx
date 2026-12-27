import { useState } from 'react'
import { toast } from 'sonner'
import {
  Button,
  DatePicker,
  Disclosure,
  DisclosureTitle,
  Input,
  Option,
  Select,
  confirmAction,
} from '../../../packages/ui'
import { day, shift, type Definition, type Entry } from '../../../packages/contracts'
import {
  findFeature,
  selectFeature,
  useFeature,
  type Scoped,
} from '../../../packages/contracts/features'
import { mapped, readField } from '../../../packages/contracts/productivity'
import { structuredSchema } from '../../../packages/contracts/structured'
import {
  dateOf,
  drills,
  estimate,
  planOf,
  preparation,
  rowsOf,
  transition,
} from '../../../packages/contracts/training'
import { routine, starters } from '../../../packages/module-sdk/training'
import {
  acceptRecord,
  active,
  add,
  api,
  change,
  go,
  openRecord,
  refresh,
  run,
  useWorkspace,
} from '../store'
import { useCapabilities } from '../Capabilities'
import { formatSet, Picker, useMovements } from './Builder'
import { Player } from './Player'
import { Measurements, Progress } from './Progress'
import { Connections } from './Connections'

function relation(d: Scoped | undefined, slot: string) {
  return d?.fields.find((f) => f.key === d.instance?.fields[slot])?.target
}
function connected(objects: Definition[], source: Definition) {
  const role = (
    t: 'performance' | 'workout' | 'program' | 'enrollment' | 'training_date' | 'movement',
    slug?: string,
  ) => (slug ? selectFeature(objects, t, slug) : undefined)
  const from = (t: 'workout' | 'training_date' | 'enrollment' | 'program', target?: Scoped) => {
    if (!target) return
    const matching = objects.filter((x) => x.enabled && findFeature(x, t)?.target === target.slug)
    return matching.length === 1 ? useFeature(matching[0], t) : undefined
  }
  let program = useFeature(source, 'program')
  let enrollment = useFeature(source, 'enrollment') ?? role('enrollment', program?.instance?.target)
  let schedule =
    useFeature(source, 'training_date') ?? role('training_date', enrollment?.instance?.target)
  let workout =
    useFeature(source, 'workout') ??
    role('workout', relation(program, 'workouts') || relation(schedule, 'workout'))
  const log =
    useFeature(source, 'performance') ??
    role('performance', schedule?.instance?.target ?? workout?.instance?.target)
  schedule ??= role('training_date', relation(log, 'scheduled')) ?? from('training_date', log)
  workout ??= role('workout', relation(log, 'workout')) ?? from('workout', log)
  enrollment ??= from('enrollment', schedule)
  program ??= role('program', relation(enrollment, 'program')) ?? from('program', enrollment)
  const library = useFeature(source, 'movement') ?? role('movement', relation(workout, 'exercises'))
  return { workout, program, enrollment, schedule, log, library }
}
function Summary({ d, r }: { d: Scoped; r: Entry }) {
  const rows = planOf(d, r)
  return (
    <Disclosure>
      <DisclosureTitle>
        {rows.length} sets · about {Math.ceil(estimate(rows) / 60)} min
      </DisclosureTitle>
      {rows.map((row) => (
        <p key={row.id}>
          {row.group} · {row.exercise} · {formatSet(row)} · {row.rest}s rest
        </p>
      ))}
    </Disclosure>
  )
}
export default function Training({
  source,
  rows,
  single = false,
}: {
  source: Definition
  rows: Entry[]
  single?: boolean
}) {
  const w = useWorkspace(),
    can = useCapabilities()
  const { workout, program, enrollment, schedule, log, library } = connected(w.objects, source)
  const custom = useMovements(workout?.slug)
  const [session, play] = useState<Entry>()
  const [busy, wait] = useState(false)
  const [date, select] = useState(day)
  const [time, start] = useState('18:00')
  const [seed, choose] = useState('0')
  const [request, renew] = useState<string>(() => crypto.randomUUID())
  const [offset, more] = useState(6)
  const [movement, inspect] = useState<(typeof custom)[number]>()
  const local = (d: Scoped | undefined) => d?.slug === source.slug
  const list = (d: Scoped | undefined) => (!d ? [] : local(d) ? rows : active(w, d.slug))
  const logs = list(log)
  const scheduled = list(schedule)
  const programs = list(program)
  const metrics = useFeature(source, 'body_metrics')
  if (metrics)
    return (
      <section className="training panel mb-4">
        <Measurements d={metrics} rows={rows} />
      </section>
    )
  const media: Record<string, string> = {}
  if (library && can.download(library.slug) && library.instance?.fields['demonstration']) {
    for (const exercise of list(library)) {
      const url = readField(library, exercise, 'demonstration')
      if (/^\/api\/v1\/files\/[a-f0-9-]{36}$/.test(url)) media[exercise.id] = url
    }
  }
  const canWrite = (d: Scoped) =>
    can.createKind(d.slug) && can.fullRead(d.slug) && can.deviceWrite(d.slug, 'records.create')
  const canLog = log && canWrite(log) && can.deviceWrite(log.slug)
  const inProgress = log
    ? logs.filter(
        (r) => ['Active', 'Paused', 'Ready'].includes(readField(log, r, 'status')) && can.edit(r.id),
      )
    : []
  function perform(action: () => Promise<void>) {
    if (busy) return
    wait(true)
    run(
      action()
        .then(() => renew(crypto.randomUUID()))
        .finally(() => wait(false)),
    )
  }
  async function open(r: Entry, prepare = false) {
    if (!log) return
    let next = r
    if (readField(log, r, 'status') === 'Ready' && !prepare)
      next = await api.update(r.id, {
        version: r.version,
        data: transition(log, r, { type: 'start', date: day() }, Date.now()).data,
      })
    acceptRecord(next)
    play(next)
  }
  function begin(d: Scoped, r: Entry, prepare = false) {
    perform(async () =>
      open(
        await api.runModule({
          action: findFeature(d, 'training_date') ? 'training_date' : 'workout',
          source: r.id,
          title: r.title,
          version: r.version,
          date: day(),
          request,
        }),
        prepare,
      ),
    )
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  async function scheduleOne(r: Entry) {
    if (!schedule || !workout) return
    const data: Entry['data'] = {
      [mapped(schedule, 'date')]: date,
      [mapped(schedule, 'workout')]: [r.id],
      [mapped(schedule, 'status')]: 'Scheduled',
      [mapped(schedule, 'source_version')]: r.version,
      [mapped(schedule, 'plan')]: rowsOf(planOf(workout, r)),
    }
    if (schedule.instance?.fields['start'] && time) data[mapped(schedule, 'start')] = time
    if (schedule.instance?.fields['time_zone']) data[mapped(schedule, 'time_zone')] = zone
    await add({ kind: schedule.slug, title: r.title, data }, false, request)
  }
  async function starter() {
    const item = starters[Number(seed)]
    if (!program || !item || !workout) return
    const templates: Entry[] = []
    for (const moves of [item.moves, item.alternate, item.third]) {
      if (!moves) continue
      const title = `${item.title} ${String.fromCharCode(65 + templates.length)}`
      const row = await api.create(
        { kind: workout.slug, title, data: { [mapped(workout, 'plan')]: rowsOf(routine(moves)) } },
        `${request}-${templates.length}`,
      )
      templates.push(row)
      acceptRecord(row)
    }
    const days = Array.from({ length: item.weeks }, (_, week) =>
      item.days.map((day, i) => {
        const r = templates[i % templates.length]
        if (!r) throw Error('Missing template')
        return { id: crypto.randomUUID(), week: week + 1, day, name: r.title, workout: r.id }
      }),
    ).flat()
    await add(
      {
        kind: program.slug,
        title: item.title,
        data: {
          [mapped(program, 'days')]: rowsOf(days),
          [mapped(program, 'workouts')]: templates.map((r) => r.id),
        },
      },
      false,
      request,
    )
  }
  const sessionsByDate = new Map<string, Entry>()
  const occurrenceKey = log?.instance?.fields['scheduled']
  if (occurrenceKey && schedule) {
    for (const r of logs) {
      const ids = r.data[occurrenceKey]
      if (Array.isArray(ids)) for (const id of ids) sessionsByDate.set(id, r)
    }
  }
  const linked = (row: Entry) => sessionsByDate.get(row.id)
  function move(row: Entry, to: string) {
    if (!schedule || !can.edit(row.id) || !can.deviceWrite(row.kind) || linked(row)) return
    change(row, { data: { ...row.data, [mapped(schedule, 'date')]: to } })
  }
  function occurrence(r: Entry) {
    if (!schedule) return null
    const related = linked(r)
    const status = related && log ? readField(log, related, 'status') : readField(schedule, r, 'status')
    const parent = enrollment && list(enrollment).find((x) => x.id === r.parent)
    const paused = parent && enrollment && readField(enrollment, parent, 'status') !== 'Active'
    return (
      <div
        key={r.id}
        className="trainLine stack"
        draggable={can.edit(r.id) && can.deviceWrite(r.kind) && !related}
        onDragStart={(e) => e.dataTransfer.setData('application/x-training-date', r.id)}
      >
        <div className="row wrap">
          <Button
            type="button"
            variant="ghost"
            className="grow trainTitle"
            onClick={() => openRecord(r.id)}
          >
            {r.title}
          </Button>
          <small>
            {[readField(schedule, r, 'start'), paused && !related ? 'Program inactive' : status]
              .filter(Boolean)
              .join(' · ')}
          </small>
          {!paused && status === 'Scheduled' && canLog && (
            <Button type="button" disabled={busy} onClick={() => begin(schedule, r)}>
              Start workout
            </Button>
          )}
          {related && (
            <Button type="button" variant="outline" onClick={() => openRecord(related.id)}>
              View session
            </Button>
          )}
        </div>
        <Summary d={schedule} r={r} />
        {!related && can.edit(r.id) && can.deviceWrite(r.kind) && (
          <Disclosure>
            <DisclosureTitle>Move or skip workout</DisclosureTitle>
            <div className="row wrap">
              <DatePicker
                label="Move workout"
                value={readField(schedule, r, 'date')}
                onValueChange={(to) => {
                  if (to) move(r, to)
                }}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  change(r, {
                    data: {
                      ...r.data,
                      [mapped(schedule, 'status')]: status === 'Scheduled' ? 'Skipped' : 'Scheduled',
                    },
                  })
                }
              >
                {status === 'Scheduled' ? 'Skip workout' : 'Reschedule'}
              </Button>
            </div>
          </Disclosure>
        )}
      </div>
    )
  }
  const selected = scheduled.filter((r) => schedule && readField(schedule, r, 'date') === date)
  const monday = shift(-((new Date(`${date}T12:00:00`).getDay() + 6) % 7), new Date(`${date}T12:00:00`))
  const week = Array.from({ length: 7 }, (_, i) => shift(i, new Date(`${monday}T12:00:00`)))
  const weekPlan = scheduled.filter(
    (r) =>
      schedule &&
      week.includes(readField(schedule, r, 'date')) &&
      readField(schedule, r, 'status') !== 'Cancelled',
  )
  const completed = weekPlan.filter((r) => {
    const x = linked(r)
    return x && log && readField(log, x, 'status') === 'Completed'
  }).length
  const item = starters[Number(seed)]
  const controls = (
    <div className="trainControls">
      <div className="stack">
        <span>Training date</span>
        <DatePicker
          label="Training date"
          value={date}
          onValueChange={(v) => {
            if (v) select(v)
          }}
        />
      </div>
      {!local(schedule) && (
        <label className="stack">
          Start time
          <Input type="time" value={time} onChange={(e) => start(e.target.value)} />
        </label>
      )}
    </div>
  )
  return (
    <section className="training panel stack mb-4" aria-label="Training">
      {!single && (
        <div className="row wrap">
          {[workout, schedule, program, enrollment, library, log].map(
            (d) =>
              d &&
              !local(d) && (
                <Button
                  key={d.slug}
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => go('object/' + d.slug)}
                >
                  {d.label}
                </Button>
              ),
          )}
        </div>
      )}
      {log &&
        (!single || local(log)) &&
        can.deviceWrite(log.slug) &&
        can.fullRead(log.slug) &&
        inProgress.map((r) => (
          <div key={r.id} className="row wrap">
            <strong className="grow">{r.title}</strong>
            <Button type="button" disabled={busy} onClick={() => perform(() => open(r))}>
              {readField(log, r, 'status') === 'Ready' ? 'Start workout' : 'Resume workout'}
            </Button>
          </div>
        ))}
      {log && canLog && !single && (local(log) || local(workout)) && (
        <Button
          type="button"
          variant={inProgress.length || selected.length ? 'outline' : 'default'}
          disabled={busy}
          onClick={() =>
            perform(async () =>
              open(
                await api.create(
                  {
                    kind: log.slug,
                    title: `Quick workout · ${day()}`,
                    data: preparation(log, [], day()),
                  },
                  request,
                ),
              ),
            )
          }
        >
          Quick workout
        </Button>
      )}
      {schedule && !single && (local(schedule) || local(workout)) && (
        <>
          <div className="row wrap">
            <h2 className="grow">
              {new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
              })}
            </h2>
            <small>
              {completed} of {weekPlan.length} this week
            </small>
            <Button
              type="button"
              variant="ghost"
              onClick={() => select(shift(-7, new Date(`${date}T12:00:00`)))}
            >
              Previous week
            </Button>
            <Button type="button" variant="ghost" onClick={() => select(day())}>
              Today
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => select(shift(7, new Date(`${date}T12:00:00`)))}
            >
              Next week
            </Button>
          </div>
          <div className="trainWeek">
            {week.map((value) => {
              const planned = weekPlan.filter((r) => readField(schedule, r, 'date') === value)
              return (
                <Button
                  key={value}
                  type="button"
                  variant={value === date ? 'default' : 'outline'}
                  aria-pressed={value === date}
                  aria-label={`${value}, ${planned.length} workouts`}
                  onClick={() => select(value)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const r = scheduled.find(
                      (v) => v.id === e.dataTransfer.getData('application/x-training-date'),
                    )
                    if (r) move(r, value)
                  }}
                >
                  {new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' })}
                  <strong>
                    {value.slice(-2)}
                    {planned.length ? ' •' : ''}
                  </strong>
                </Button>
              )
            })}
          </div>
          {controls}
          {selected.length ? selected.map(occurrence) : <small>No workout scheduled.</small>}
        </>
      )}
      {schedule && single && local(schedule) && rows.map(occurrence)}
      {workout && local(workout) && (
        <>
          {single && controls}
          {rows.slice(0, offset).map((r) => (
            <div key={r.id} className="stack trainLine">
              <Button type="button" variant="ghost" onClick={() => openRecord(r.id)}>
                {r.title}
              </Button>
              <Summary d={workout} r={r} />
              {!!planOf(workout, r).length && (
                <div className="row wrap">
                  {canLog && (
                    <>
                      <Button type="button" disabled={busy} onClick={() => begin(workout, r)}>
                        Start workout
                      </Button>
                      {log && can.captureLocally(log) && can.global('records.export') && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy}
                          onClick={() => begin(workout, r, true)}
                        >
                          Prepare offline
                        </Button>
                      )}
                    </>
                  )}
                  {schedule && canWrite(schedule) && (
                    <Button
                      type="button"
                      disabled={busy}
                      variant="outline"
                      onClick={() => perform(() => scheduleOne(r))}
                    >
                      Schedule for {date}
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
          {rows.length > offset && (
            <Button type="button" variant="ghost" onClick={() => more(offset + 10)}>
              More workouts
            </Button>
          )}
        </>
      )}
      {library && local(library) && !single && (
        <>
          <strong>Exercise library</strong>
          <Picker choose={inspect} />
          {movement && (
            <div className="stack panel">
              <h2>{movement.exercise}</h2>
              <small>{movement.method}</small>
              <p>{movement.cue}</p>
              {canWrite(library) && (
                <Button
                  type="button"
                  onClick={() =>
                    perform(async () => {
                      await add(
                        {
                          kind: library.slug,
                          title: movement.exercise,
                          data: {
                            [mapped(library, 'method')]: movement.method,
                            [mapped(library, 'cue')]: movement.cue ?? '',
                            [mapped(library, 'equipment')]: movement.equipment ?? 'None',
                            [mapped(library, 'muscle')]: movement.muscle ?? 'Other',
                          },
                        },
                        true,
                        request,
                      )
                    })
                  }
                >
                  Save editable exercise
                </Button>
              )}
            </div>
          )}
        </>
      )}
      {program &&
        workout &&
        !single &&
        (local(program) || local(workout)) &&
        canWrite(program) &&
        canWrite(workout) &&
        item && (
          <Disclosure open={!rows.length}>
            <DisclosureTitle>Start from a sample program</DisclosureTitle>
            <div className="stack">
              <Select aria-label="Starter program" value={seed} onValueChange={choose}>
                {starters.map((p, i) => (
                  <Option key={p.title} value={String(i)}>
                    {p.title}
                  </Option>
                ))}
              </Select>
              <small>
                {item.weeks} weeks · {item.days.length} days per week
              </small>
              <p>
                {[item.moves, item.alternate, item.third]
                  .filter(Boolean)
                  .join(' | ')
                  .replaceAll('|', ' · ')}
              </p>
              <p>
                Review the sample weights and times before training. Edit your copies in {workout.label}.
              </p>
              <Button type="button" disabled={busy} onClick={() => perform(starter)}>
                Copy program and workouts
              </Button>
              {!local(program) && (
                <Button type="button" variant="outline" onClick={() => go('object/' + program.slug)}>
                  Plan a program
                </Button>
              )}
            </div>
          </Disclosure>
        )}
      {program && local(program) && (
        <>
          {controls}
          {programs.map((r) => {
            const days =
              structuredSchema('cycle').safeParse(r.data[mapped(program, 'days')]).data?.rows ?? []
            return (
              <div key={r.id} className="trainLine stack">
                <strong>{r.title}</strong>
                <Disclosure>
                  <DisclosureTitle>Preview {days.length} sessions</DisclosureTitle>
                  {days.map((v) => {
                    const when = dateOf(date, v)
                    return (
                      <p key={v.id}>
                        {when} · {v.name}
                        {v.deload ? ' · Deload' : ''}
                        {schedule && scheduled.some((s) => readField(schedule, s, 'date') === when)
                          ? ' · Already training this day'
                          : ''}
                      </p>
                    )
                  })}
                </Disclosure>
                {enrollment && schedule && canWrite(enrollment) && canWrite(schedule) && (
                  <Button
                    type="button"
                    disabled={!days.length || busy}
                    onClick={() =>
                      perform(async () => {
                        if (
                          !(await confirmAction(
                            'Start program?',
                            `Create ${days.length} sessions starting ${date} in ${zone}.`,
                            'Schedule',
                          ))
                        )
                          return
                        await api.runModule({
                          action: 'program',
                          source: r.id,
                          version: r.version,
                          title: r.title,
                          date,
                          ...(time ? { start: time } : {}),
                          zone,
                          request,
                        })
                        await refresh()
                        toast.success('Program scheduled')
                        go('object/' + schedule.slug)
                      })
                    }
                  >
                    Start program
                  </Button>
                )}
              </div>
            )
          })}
        </>
      )}
      {enrollment &&
        local(enrollment) &&
        rows.map((r) => {
          const status = readField(enrollment, r, 'status')
          const future = schedule
            ? scheduled.filter(
                (x) =>
                  x.parent === r.id && !linked(x) && readField(schedule, x, 'status') === 'Scheduled',
              )
            : []
          return (
            <div className="trainLine stack" key={r.id}>
              <strong>
                {r.title} · {status}
              </strong>
              {can.edit(r.id) && can.deviceWrite(r.kind) && (
                <div className="row wrap">
                  <Select
                    aria-label={`Enrollment status: ${r.title}`}
                    value={status}
                    onValueChange={(v) =>
                      change(r, { data: { ...r.data, [mapped(enrollment, 'status')]: v } })
                    }
                  >
                    {['Active', 'Paused', 'Completed', 'Abandoned'].map((x) => (
                      <Option key={x}>{x}</Option>
                    ))}
                  </Select>
                  {schedule && !!future.length && can.allow(schedule.slug, 'records.bulk') && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        perform(async () => {
                          if (
                            !(await confirmAction(
                              'Move remaining workouts?',
                              `Shift ${future.length} scheduled workouts by seven days.`,
                              'Shift',
                            ))
                          )
                            return
                          const key = mapped(schedule, 'date')
                          const saved = await api.bulk(
                            future.map((x) => ({
                              id: x.id,
                              patch: {
                                version: x.version,
                                data: {
                                  ...x.data,
                                  [key]: shift(
                                    7,
                                    new Date(`${readField(schedule, x, 'date')}T12:00:00`),
                                  ),
                                },
                              },
                            })),
                          )
                          saved.forEach(acceptRecord)
                        })
                      }
                    >
                      Shift remaining one week
                    </Button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      {log && local(log) && !single && <Progress d={log} rows={rows} />}
      {log &&
        local(log) &&
        single &&
        rows.map(
          (r) =>
            readField(log, r, 'status') === 'Completed' && (
              <div className="stack" key={r.id}>
                <Progress d={log} rows={[r]} />
                <Connections d={log} r={r} />
                {workout && canWrite(workout) && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      perform(async () => {
                        const sets = drills(r.data[mapped(log, 'sets')])
                          .filter((v) => v.result === 'Done')
                          .map((v) => ({
                            ...v,
                            id: crypto.randomUUID(),
                            at: undefined,
                            result: undefined,
                            ceiling: undefined,
                            strategy: 'Manual' as const,
                          }))
                        if (sets.length)
                          await add(
                            {
                              kind: workout.slug,
                              title: r.title,
                              data: { [mapped(workout, 'plan')]: rowsOf(sets) },
                            },
                            true,
                            request,
                          )
                      })
                    }
                  >
                    Save as workout template
                  </Button>
                )}
              </div>
            ),
        )}
      {log && session && (
        <Player
          key={session.id}
          initial={session}
          d={log}
          records={logs}
          media={media}
          custom={custom}
          offlineAllowed={can.captureLocally(log) && can.global('records.export')}
          close={() => play(undefined)}
        />
      )}
    </section>
  )
}
