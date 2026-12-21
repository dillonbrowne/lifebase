import { useState } from 'react'
import { del, entries, set } from 'idb-keyval'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button, confirmAction } from '../../packages/ui'
import { create, type Input } from '../../packages/contracts'
import { api, add, client, close, run, useWorkspace } from './store'
import { useCapabilities } from './Capabilities'

const prefix = () => `capture:${api.principal}:${api.tenant}:`
const query = () => ['captures', prefix()]
export async function keepCapture(input: Input) {
  await set(prefix() + crypto.randomUUID(), create.parse(input))
  await client.invalidateQueries({ queryKey: query() })
  close()
  toast.success('Saved on this device. Send it from Inbox when online.')
}
export function Captures() {
  const can = useCapabilities()
  const w = useWorkspace()
  const [busy, setBusy] = useState(false)
  const drafts = useQuery({
    queryKey: query(),
    networkMode: 'always',
    queryFn: async () => {
      const local = await entries<IDBValidKey, unknown>()
      return local.flatMap(([key, value]) => {
        if (typeof key !== 'string' || !key.startsWith(prefix())) return []
        const parsed = create.safeParse(value)
        return parsed.success ? [{ key, input: parsed.data }] : []
      })
    },
  })
  async function remove(key: string) {
    await del(key)
    await drafts.refetch()
  }
  if (!drafts.data?.length) return null
  return (
    <section className="stack panel my-3">
      <h2>On this device</h2>
      {drafts.data.map(({ key, input }) => {
        const d = w.objects.find((d) => d.slug === input.kind && d.enabled)
        const allowed = d && can.captureLocally(d)
        return (
          <div key={key} className="row wrap">
            <span className="grow min-w-0 break-words">
              {input.title} · {d?.singular ?? 'Unavailable'}
            </span>
            <Button
              size="sm"
              disabled={busy || !allowed}
              onClick={() => {
                setBusy(true)
                run(
                  add(input, false, key.slice(-36))
                    .then(() => remove(key))
                    .finally(() => setBusy(false)),
                )
              }}
            >
              Send to inbox
            </Button>
            <Button
              size="sm"
              disabled={busy}
              variant="ghost"
              onClick={() =>
                run(
                  confirmAction('Discard local capture?', input.title, 'Discard').then(async (yes) => {
                    if (yes) await remove(key)
                  }),
                )
              }
            >
              Discard
            </Button>
          </div>
        )
      })}
    </section>
  )
}
