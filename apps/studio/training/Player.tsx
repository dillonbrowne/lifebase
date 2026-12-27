import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  Checkbox,
  Dialog,
  Disclosure,
  DisclosureTitle,
  Input,
  confirmAction,
} from '../../../packages/ui'
import { day, type Entry } from '../../../packages/contracts'
import {
  isFinancial,
  selectFeature,
  useFeature,
  type Scoped,
} from '../../../packages/contracts/features'
import { mapped, readField } from '../../../packages/contracts/productivity'
import { drill, type Drill } from '../../../packages/contracts/training-values'
import {
  clock,
  comparable,
  drills,
  elapsed,
  history,
  intervalPlan,
  intervalAt,
  planOf,
  prescribe,
  reconcileSession,
  remaining,
  suggestion,
  tempoAt,
  tempoDuration,
  transition,
  unlogged,
  volume,
  type Movement,
  type Command,
} from '../../../packages/contracts/training'
import { api, acceptRecord, run } from '../store'
import { hasWorkout, unlockWorkout, type WorkoutCopy } from '../offline-vault'
import { Numbers, Picker, formatSet } from './Builder'
import { ApiError } from '../../../packages/sdk'
import { keepScreenAwake } from '../../../packages/ui/screen-awake'

type Vault = Awaited<ReturnType<typeof unlockWorkout>>
const message = (e: unknown) => (e instanceof Error ? e.message : 'Unable to save this set')
export function Recovery({ online }: { online: boolean }) {
  const [exists, show] = useState(false)
  const [pass, set] = useState('')
  const [copy, open] = useState<Vault>()
  useEffect(() => {
    void hasWorkout()
      .then(show)
      .catch(() => show(false))
  }, [copy])
  const d = copy && useFeature(copy.data.definition, 'performance')
  if (!exists) return null
  return (
    <div className="panel stack">
      <strong>Workout saved on this device</strong>
      <label>
        Workout passphrase
        <Input autoComplete="off" type="password" value={pass} onChange={(e) => set(e.target.value)} />
      </label>
      <Button
        type="button"
        onClick={() =>
          run(
            unlockWorkout(pass).then((v) => {
              if (online && (v.data.tenant !== api.tenant || v.data.principal !== api.principal))
                throw Error('Switch to the original workspace and account.')
              open(v)
              set('')
            }),
          )
        }
      >
        Unlock workout
      </Button>
      {copy && d && (
        <Player
          initial={copy.data.local}
          d={d}
          vault={copy}
          online={online}
          close={() => open(undefined)}
        />
      )}
    </div>
  )
}
export function Player({
  initial,
  d,
  close,
  records = [],
  custom = [],
  offlineAllowed = false,
  vault,
  online = true,
  media = {},
}: {
  initial: Entry
  d: Scoped
  close: () => void
  records?: Entry[]
  custom?: Movement[]
  offlineAllowed?: boolean
  vault?: Vault
  online?: boolean
  media?: Record<string, string>
}) {
  const [r, set] = useState(initial)
  const [base, ack] = useState(vault?.data.base ?? initial)
  const [copy, store] = useState(vault)
  const [pass, password] = useState('')
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [dirty, mark] = useState(!!vault)
  const [now, tick] = useState(Date.now)
  const [guided, guide] = useState(true)
  const [selected, select] = useState('')
  const [drafts, edit] = useState<Record<string, Drill>>({})
  const [pick, choose] = useState('')
  const [speech, speak] = useState(false)
  const [awake, keep] = useState(false)
  const [remote, compare] = useState<Entry>()
  const status = readField(d, r, 'status')
  const active = status === 'Active'
  const ended = status === 'Completed' || status === 'Abandoned'
  const sets = useMemo(() => drills(r.data[mapped(d, 'sets')]), [d, r])
  const planned = useMemo(() => planOf(d, r), [d, r])
  const pending = sets.filter((x) => !x.result)
  const done = sets.filter((x) => x.result === 'Done')
  const remainingTime = remaining(d, r, now)
  const timerName = readField(d, r, 'timer_type')
  const firstInterval = sets.findIndex((x) => `Intervals:${x.id}` === timerName)
  const tempoRow = sets.find((x) => `Tempo:${x.id}` === timerName)
  const phase = tempoRow
    ? tempoAt(tempoRow, remainingTime)
    : firstInterval < 0
      ? undefined
      : intervalAt(intervalPlan(sets, firstInterval), remainingTime)
  const current =
    pending.find((x) => x.id === selected) ?? pending.find((x) => x.id === phase?.id) ?? pending[0]
  const countdown = phase?.remaining ?? remainingTime
  const previous = useRef(countdown)
  const [past] = useState(() => history(d, records))
  const { instance: _instance, ...definition } = d
  const entry = (base: Entry, local: Entry): WorkoutCopy => ({
    principal: copy?.data.principal ?? api.principal,
    tenant: copy?.data.tenant ?? api.tenant,
    definition,
    base,
    local,
  })
  useEffect(() => {
    if (copy || !(busy || dirty)) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy, copy, dirty])
  useEffect(() => {
    if (!active) return
    const handle = setInterval(() => tick(Date.now()), 500)
    return () => clearInterval(handle)
  }, [active])
  useEffect(() => {
    if (awake && active) return keepScreenAwake(() => keep(false))
    return undefined
  }, [awake, active])
  useEffect(() => {
    if (active && speech && !tempoRow && countdown !== previous.current && previous.current > 0) {
      if (countdown <= 3 || countdown === phase?.duration) {
        const voice = speechSynthesis.getVoices().find((v) => v.localService)
        if (voice) {
          const line = new SpeechSynthesisUtterance(
            countdown
              ? countdown <= 3
                ? String(countdown)
                : phase?.name
              : `Timer finished. ${current?.exercise ?? ''}`,
          )
          line.voice = voice
          speechSynthesis.speak(line)
        }
        if (!countdown) navigator.vibrate?.(100)
      }
    }
    previous.current = countdown
  }, [active, speech, current?.exercise, phase?.name, phase?.duration, countdown, tempoRow])
  async function perform(action: () => Promise<void>) {
    if (busy) return
    wait(true)
    fail('')
    try {
      await action()
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  async function sync(local: Entry) {
    if (!online || !navigator.onLine) throw Error('Reconnect to sync this workout.')
    if (copy && (copy.data.tenant !== api.tenant || copy.data.principal !== api.principal))
      throw Error('Switch to the original workspace and account.')
    if (copy) {
      const current = selectFeature(await api.objects(), 'performance', base.kind)
      if (
        !current ||
        isFinancial(current) ||
        current.recipe?.offline === false ||
        !d.instance ||
        Object.entries(d.instance.fields).some(([k, v]) => current.instance?.fields[k] !== v)
      )
        throw Error(
          'The offline permission or workout mapping changed. Review the device copy before syncing.',
        )
    }
    let server = base
    if (copy || dirty) server = await api.get(base.id)
    const merge = () => {
      try {
        return reconcileSession(d, base, local, server)
      } catch (e) {
        compare(server)
        throw e
      }
    }
    let saved: Entry
    try {
      const patch = merge()
      saved = patch ? await api.update(server.id, patch) : server
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) throw e
      server = await api.get(base.id)
      const patch = merge()
      saved = patch ? await api.update(server.id, patch) : server
    }
    if (copy) await copy.persist(entry(saved, saved))
    acceptRecord(saved)
    ack(saved)
    set(saved)
    mark(false)
    compare(undefined)
  }
  function act(command: Command) {
    void perform(async () => {
      const next = transition(d, r, command, Date.now())
      if (copy) await copy.persist(entry(base, next))
      set(next)
      tick(Date.now())
      mark(true)
      if (command.type === 'set') {
        edit((old) => {
          const rest = { ...old }
          delete rest[command.row.id]
          return rest
        })
        select(command.result === 'Undo' ? command.row.id : '')
      }
      if (command.type === 'replace') choose('')
      if (online && navigator.onLine && !remote) await sync(next)
      else if (!copy) throw Error('Unsaved. Reconnect or save an encrypted copy below.')
    })
  }
  useEffect(() => {
    if (!online || !copy || !dirty || busy || remote) return
    const reconnect = () => void perform(() => sync(r))
    window.addEventListener('online', reconnect)
    return () => window.removeEventListener('online', reconnect)
  })
  const timer = (seconds: number, label = timerName) =>
    act({ type: 'timer', seconds: Math.max(0, seconds), label })
  function render(row: Drill) {
    const index = sets.findIndex((x) => x.id === row.id)
    const value = drafts[row.id] ?? row
    const sequence = intervalPlan(sets, index)
    const duration = sequence.reduce((n, x) => n + x.duration, 0)
    const tempo = tempoDuration(row)
    const target = planned.find((x) => x.id === row.id)
    const key = comparable(row)
    const last = past.find((x) => x.sets.some((v) => comparable(v) === key))?.sets ?? []
    const match = last.filter((v) => comparable(v) === key)
    const prior = match[sets.slice(0, index).filter((v) => comparable(v) === key).length] ?? match.at(-1)
    const proposed =
      target && comparable(target) === key
        ? suggestion(
            target,
            last,
            planned.filter((x) => comparable(x) === key && x.role === 'Working').length,
          )
        : undefined
    const update = (next: Drill) => edit({ ...drafts, [row.id]: next })
    const parsed = drill.safeParse({ ...value, result: 'Done', at: new Date(now).toISOString() })
    const url = media[row.movement]
    if (row.result)
      return (
        <div className="row wrap trainLine" key={row.id}>
          <span className="grow">
            {index + 1}. {row.exercise} · {row.result === 'Done' ? formatSet(row) : 'Skipped'}
          </span>
          {active && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => act({ type: 'set', row, result: 'Undo' })}
            >
              Undo
            </Button>
          )}
        </div>
      )
    return (
      <div key={row.id} className="stack trainLine">
        <small>
          {row.group} · {row.block} · {row.role} · Set {index + 1} of {sets.length}
        </small>
        <h2>{row.exercise}</h2>
        {guided && url && (
          <video
            controls
            playsInline
            preload="metadata"
            src={url}
            aria-label={`${row.exercise} demonstration`}
          />
        )}
        {guided && row.cue && <p>{row.cue}</p>}
        <strong>
          Target: {formatSet(target ?? row)}
          {row.tempo ? ` · ${row.tempo}` : ''}
          {row.rir !== undefined ? ` · RIR ${row.rir}` : ''}
          {row.rpe !== undefined ? ` · RPE ${row.rpe}` : ''}
        </strong>
        {row.notes && <p>{row.notes}</p>}
        {prior && (
          <Button
            variant="ghost"
            type="button"
            onClick={() =>
              update({
                ...value,
                reps: prior.reps,
                load: prior.load,
                unit: prior.unit,
                seconds: prior.seconds,
                meters: prior.meters,
              })
            }
          >
            Last time: {formatSet(prior)} · Use
          </Button>
        )}
        {proposed && (
          <Button type="button" variant="outline" onClick={() => update(proposed)}>
            {proposed.strategy} · Use {formatSet(proposed)}
          </Button>
        )}
        <Numbers row={value} edit={update} />
        <Disclosure>
          <DisclosureTitle>Effort and notes</DisclosureTitle>
          <div className="trainGrid">
            {(['rpe', 'rir'] as const).map((k) => (
              <label key={k}>
                {k.toUpperCase()}
                <Input
                  type="number"
                  inputMode="decimal"
                  value={value[k] ?? ''}
                  onChange={(e) =>
                    update({ ...value, [k]: e.target.value ? Number(e.target.value) : undefined })
                  }
                />
              </label>
            ))}
            <label>
              Notes
              <Input
                value={value.notes ?? ''}
                onChange={(e) => update({ ...value, notes: e.target.value })}
              />
            </label>
          </div>
        </Disclosure>
        {!parsed.success && <small role="alert">{parsed.error.issues[0]?.message}</small>}
        <div className="row wrap">
          {duration > 0 && !phase && (
            <Button
              type="button"
              disabled={busy || duration > 86400}
              variant="outline"
              onClick={() => timer(duration, `Intervals:${row.id}`)}
            >
              Start {row.block} · {clock(duration)}
            </Button>
          )}
          {!duration && !phase && tempo > 0 && (
            <Button
              type="button"
              variant="outline"
              disabled={busy || tempo > 86400}
              onClick={() => timer(tempo, `Tempo:${row.id}`)}
            >
              Pace {row.reps} reps · {clock(tempo)}
            </Button>
          )}
          {!duration && !phase && value.seconds && (
            <Button
              type="button"
              disabled={busy}
              variant="outline"
              onClick={() => timer(value.seconds ?? 0, 'Work')}
            >
              Time {clock(value.seconds)}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            disabled={busy || !!phase}
            onClick={() => choose(row.id)}
          >
            Substitute
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => act({ type: 'set', row, result: 'Skipped' })}
          >
            Skip
          </Button>
        </div>
        <Button
          className="trainComplete"
          type="button"
          disabled={busy || !parsed.success}
          onClick={() => act({ type: 'set', row: value, result: 'Done' })}
        >
          Complete set {index + 1}
        </Button>
      </div>
    )
  }
  return (
    <Dialog
      title={r.title}
      close={() => {
        if (!busy && (!dirty || copy)) close()
        else fail('Save or sync your changes before closing.')
      }}
    >
      <div className="stack training trainPlayer">
        <div className="row wrap">
          <strong className="grow">
            {clock(elapsed(d, r, now))} · {done.length}/{sets.length} sets
          </strong>
          <small role="status">
            {busy ? 'Saving…' : dirty ? (copy ? 'Saved on device' : 'Unsaved') : 'Saved'}
          </small>
          {dirty && online && (
            <Button
              type="button"
              disabled={busy}
              variant="outline"
              onClick={() => void perform(() => sync(r))}
            >
              Sync workout
            </Button>
          )}
        </div>
        {error && <small role="alert">{error}</small>}
        {remote && (
          <Disclosure>
            <DisclosureTitle>View server copy</DisclosureTitle>
            {drills(remote.data[mapped(d, 'sets')]).map((v) => (
              <p key={v.id}>
                {v.exercise} · {v.result ?? 'Pending'} · {formatSet(v)}
              </p>
            ))}
            <Button
              type="button"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  if (
                    !(await confirmAction(
                      'Use server copy?',
                      'This discards the changes on this device.',
                      'Use server copy',
                    ))
                  )
                    return
                  if (copy) await copy.persist(entry(remote, remote))
                  set(remote)
                  ack(remote)
                  mark(false)
                  compare(undefined)
                  edit({})
                })
              }
            >
              Use server copy
            </Button>
          </Disclosure>
        )}
        <progress
          aria-label="Sets reviewed"
          max={Math.max(1, sets.length)}
          value={sets.length - pending.length}
        />
        {status === 'Ready' && (
          <Button type="button" disabled={busy} onClick={() => act({ type: 'start', date: day() })}>
            Begin workout
          </Button>
        )}
        {status === 'Paused' && (
          <Button type="button" disabled={busy} onClick={() => act({ type: 'resume' })}>
            Resume workout
          </Button>
        )}
        {active && (
          <>
            <div className="row wrap">
              <Button type="button" variant="outline" onClick={() => guide(!guided)}>
                {guided ? 'Show all sets' : 'Guided mode'}
              </Button>
              <Button
                type="button"
                disabled={busy}
                variant="ghost"
                onClick={() => act({ type: 'pause' })}
              >
                Pause
              </Button>
            </div>
            {remainingTime > 0 && (
              <div className="panel trainTimer">
                <strong>
                  {phase?.name ?? timerName} · {clock(countdown)}
                </strong>
                <div className="row wrap">
                  {phase ? (
                    <small>
                      {clock(remainingTime)} left in {tempoRow ? 'set' : 'block'}
                    </small>
                  ) : (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => timer(remainingTime - 15)}
                      >
                        −15s
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => timer(remainingTime + 15)}
                      >
                        +15s
                      </Button>
                    </>
                  )}
                  <Button type="button" variant="ghost" disabled={busy} onClick={() => timer(0)}>
                    Skip timer
                  </Button>
                </div>
              </div>
            )}
            {pick && (
              <>
                <Picker
                  custom={custom}
                  choose={(m) => {
                    const added = prescribe(m)
                    const rows =
                      pick === 'add'
                        ? [...sets, added]
                        : sets.map((x) =>
                            x.id === pick
                              ? {
                                  ...added,
                                  id: x.id,
                                  group: x.group,
                                  block: x.block,
                                  rest: x.rest,
                                  window: x.window,
                                }
                              : x,
                          )
                    edit((old) => {
                      const next = { ...old }
                      delete next[pick]
                      return next
                    })
                    act({ type: 'replace', rows })
                  }}
                />
                <Button type="button" variant="ghost" onClick={() => choose('')}>
                  Cancel selection
                </Button>
              </>
            )}
            {guided ? current && render(current) : sets.map(render)}
            {guided && pending.length > 1 && (
              <small>Up next: {pending.find((x) => x !== current)?.exercise}</small>
            )}
            {guided && (
              <Disclosure>
                <DisclosureTitle>Jump to a set or undo</DisclosureTitle>
                {sets.map((x, i) =>
                  x.result ? (
                    render(x)
                  ) : (
                    <Button type="button" key={x.id} variant="ghost" onClick={() => select(x.id)}>
                      {i + 1}. {x.exercise}
                    </Button>
                  ),
                )}
              </Disclosure>
            )}
            <div className="row wrap">
              <Button type="button" variant="outline" disabled={busy} onClick={() => choose('add')}>
                Add exercise
              </Button>
              {!!sets.length && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    const row = current ?? sets.at(-1)
                    if (row)
                      act({
                        type: 'replace',
                        rows: [...sets, { ...unlogged(row), id: crypto.randomUUID() }],
                      })
                  }}
                >
                  Add set
                </Button>
              )}
            </div>
            <Button
              type="button"
              disabled={busy || !done.length}
              onClick={() =>
                run(
                  (async () => {
                    if (
                      !pending.length ||
                      (await confirmAction(
                        'Finish early?',
                        `${pending.length} pending sets will not count toward your results.`,
                        'Finish',
                      ))
                    )
                      act({ type: 'finish' })
                  })(),
                )
              }
            >
              Finish workout
            </Button>
            <Disclosure>
              <DisclosureTitle>Player settings</DisclosureTitle>
              {'speechSynthesis' in window && (
                <label className="row">
                  <Checkbox
                    checked={speech}
                    onChange={(e) => {
                      speechSynthesis.getVoices()
                      speak(e.target.checked)
                    }}
                  />
                  Local voice countdown and vibration
                </label>
              )}
              {'wakeLock' in navigator && (
                <label className="row">
                  <Checkbox checked={awake} onChange={(e) => keep(e.target.checked)} />
                  Keep screen awake
                </label>
              )}
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  run(
                    confirmAction(
                      'Abandon workout?',
                      'Keep it in history without counting the results.',
                      'Abandon',
                    ).then((ok) => {
                      if (ok) act({ type: 'abandon' })
                    }),
                  )
                }
              >
                Abandon workout
              </Button>
            </Disclosure>
          </>
        )}
        {ended && (
          <>
            <h2>{status === 'Completed' ? 'Workout complete' : 'Workout abandoned'}</h2>
            <strong>
              {done.length} sets ·{' '}
              {Math.round(
                done
                  .filter((x) => x.role !== 'Warm-up' && x.block !== 'Warm-up')
                  .reduce((s, x) => s + volume(x), 0),
              )}{' '}
              kg external volume
            </strong>
            {sets.filter((x) => x.result).map(render)}
            <Button type="button" disabled={busy || (dirty && !copy)} onClick={close}>
              Done
            </Button>
          </>
        )}
        {offlineAllowed && !copy && (!ended || dirty) && (
          <Disclosure>
            <DisclosureTitle>Save for offline training</DisclosureTitle>
            <label>
              Separate workout passphrase
              <Input
                type="password"
                autoComplete="off"
                value={pass}
                onChange={(e) => password(e.target.value)}
              />
            </label>
            <small>
              At least 12 characters. Unlock this workout from Offline collections after reopening.
            </small>
            <Button
              type="button"
              disabled={busy || pass.length < 12}
              onClick={() =>
                void perform(async () => {
                  const v = await unlockWorkout(pass, entry(base, r))
                  store(v)
                  password('')
                })
              }
            >
              Save encrypted workout
            </Button>
          </Disclosure>
        )}
        {copy && (
          <Button
            type="button"
            disabled={busy || dirty}
            variant="ghost"
            onClick={() =>
              void perform(async () => {
                await copy.clear()
                close()
              })
            }
          >
            Remove synced device copy
          </Button>
        )}
      </div>
    </Dialog>
  )
}
