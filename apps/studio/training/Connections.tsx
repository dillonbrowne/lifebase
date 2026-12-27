import { useState } from 'react'
import { Button, Disclosure, DisclosureTitle, Option, Select, Input } from '../../../packages/ui'
import type { Entry } from '../../../packages/contracts'
import { destination, selectFeature, type Scoped } from '../../../packages/contracts/features'
import { mapped, readField } from '../../../packages/contracts/productivity'
import { useCapabilities } from '../Capabilities'
import { active, add, api, run, update, useWorkspace } from '../store'
import { toast } from 'sonner'

// These are explicit writes to other collections, never side effects of
// replaying a session. Only link to the log; don't copy notes into shared pages.
export function Connections({ d, r }: { d: Scoped; r: Entry }) {
  const w = useWorkspace()
  const can = useCapabilities()
  const date = readField(d, r, 'date')
  const habits = selectFeature(w.objects, 'habits')
  const log = habits && destination(w.objects, habits, 'log')
  const journal = selectFeature(w.objects, 'daily')
  const goals = selectFeature(w.objects, 'goals')
  const [habit, select] = useState('')
  const [goal, choose] = useState('')
  const [target, set] = useState('100')
  const [busy, wait] = useState(false)
  const choices = goals
    ? active(w, goals.slug).filter((x) => can.edit(x.id) && !x.links.some((edge) => edge.to === r.id))
    : []
  const selected = choices.find((x) => x.id === goal)
  const remaining =
    log && habits
      ? active(w, habits.slug).filter(
          (h) =>
            !active(w, log.slug).some((entry) => {
              const ids = entry.data[mapped(log, 'habit')]
              return (
                Array.isArray(ids) &&
                ids.includes(h.id) &&
                entry.data[mapped(log, 'completed')] &&
                readField(log, entry, 'date') === date
              )
            }),
        )
      : []
  const check = remaining.find((x) => x.id === habit)
  const link = { to: r.id, label: 'Workout' }
  const perform = (fn: () => Promise<unknown>) => {
    wait(true)
    run(fn().finally(() => wait(false)))
  }
  if (!date) return null
  return (
    <Disclosure>
      <DisclosureTitle>Connect this workout</DisclosureTitle>
      <div className="stack">
        {journal && can.createKind(journal.slug) && can.deviceWrite(journal.slug) && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() =>
              perform(async () => {
                const note = await api.daily(date, journal.slug)
                if (!note.links.some((edge) => edge.to === r.id))
                  await update(note, { links: [...note.links, link] })
                toast.success(`Linked to ${note.title}`)
              })
            }
          >
            Link to daily journal
          </Button>
        )}
        {habits &&
          log &&
          can.createKind(log.slug) &&
          can.deviceWrite(log.slug, 'records.create') &&
          !!remaining.length && (
            <>
              <Select aria-label="Training habit" value={habit} onValueChange={select}>
                <Option value="">Choose habit</Option>
                {remaining.map((x) => (
                  <Option key={x.id} value={x.id}>
                    {x.title}
                  </Option>
                ))}
              </Select>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !check}
                onClick={() =>
                  check &&
                  perform(() =>
                    add(
                      {
                        kind: log.slug,
                        title: `${date} · ${check.title}`.slice(0, 300),
                        data: {
                          [mapped(log, 'habit')]: [check.id],
                          [mapped(log, 'date')]: date,
                          [mapped(log, 'completed')]: true,
                        },
                      },
                      false,
                      `habit:${check.id}:${habits.instance?.id}:${date}`,
                    ),
                  )
                }
              >
                Check in for {date}
              </Button>
            </>
          )}
        {goals && can.deviceWrite(goals.slug) && can.fullRead(goals.slug) && !!choices.length && (
          <>
            <Select aria-label="Workout goal" value={goal} onValueChange={choose}>
              <Option value="">Choose workout count goal</Option>
              {choices.map((x) => (
                <Option key={x.id} value={x.id}>
                  {x.title}
                </Option>
              ))}
            </Select>
            {selected && (
              <>
                <label>
                  Target workouts
                  <Input
                    type="number"
                    min="1"
                    step="1"
                    value={target}
                    onChange={(e) => set(e.target.value)}
                  />
                </label>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !Number.isSafeInteger(Number(target)) || Number(target) < 1}
                  onClick={() =>
                    perform(async () => {
                      const links = [...selected.links, link]
                      const ids = new Set(links.map((edge) => edge.to))
                      const count = active(w, d.slug).filter(
                        (x) => ids.has(x.id) && readField(d, x, 'status') === 'Completed',
                      ).length
                      await update(selected, {
                        links,
                        data: {
                          ...selected.data,
                          [mapped(goals, 'progress')]: Math.min(100, (100 * count) / Number(target)),
                        },
                      })
                      toast.success(`${count} linked workouts`)
                    })
                  }
                >
                  Link and recalculate goal progress
                </Button>
              </>
            )}
          </>
        )}
      </div>
    </Disclosure>
  )
}
