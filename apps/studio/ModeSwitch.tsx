import { createContext, useContext, useState } from 'react'
import type { StudioMode } from '../../packages/contracts'
import { Button, Checkbox, Disclosure, DisclosureTitle, Input } from '../../packages/ui'
import { toast } from 'sonner'
import { command, useDirectory } from './Sharing'
import { useCapabilities } from './Capabilities'
import { api, refresh, run, useWorkspace } from './store'

// Mobile choices live only in this mounted session, never in personal settings.
export const ModeSwitch = createContext<((mode: StudioMode) => void) | null>(null)

export function ModePreference() {
  const { studio, admin } = useCapabilities()
  const { prefs } = useWorkspace()
  const { data } = useDirectory()
  const [collection, describe] = useState('')
  const owner = data?.members.find((m) => m.role === 'owner')
  const workspace = data?.workspaces.find((w) => w.id === data.tenant)
  const temporary = useContext(ModeSwitch)
  const [saving, setSaving] = useState(false)
  const next = studio ? 'user' : 'studio'
  function change() {
    if (temporary) return temporary(next)
    setSaving(true)
    run(
      api
        .configure({ desktopMode: next })
        .then(refresh)
        .finally(() => setSaving(false)),
    )
  }
  return (
    <div className="stack">
      <h3>{studio ? 'Studio mode' : 'User mode'}</h3>
      <p>
        {studio
          ? 'Use User mode for everyday tasks without setup tools.'
          : 'Use Studio mode for advanced tools. Your permissions stay the same.'}
      </p>
      <div className="row wrap">
        <Button variant="outline" type="button" disabled={saving} onClick={change}>
          Switch to {studio ? 'User' : 'Studio'} mode
        </Button>
        <small>
          {temporary ? 'Mobile always opens in User mode.' : 'Remembered for you in this workspace.'}
        </small>
      </div>
      {!studio && (
        <label className="row">
          <Checkbox
            checked={!prefs.hideShortcuts}
            onChange={(e) => run(api.configure({ hideShortcuts: !e.target.checked }).then(refresh))}
          />
          Show my collection shortcuts on Home
        </label>
      )}
      {!studio && !admin && workspace && (
        <Disclosure>
          <DisclosureTitle>Need a new collection?</DisclosureTitle>
          <div className="stack">
            <p>
              Ask {owner?.name ?? 'your workspace administrator'} here, or copy the request to send in a
              message.
            </p>
            <Input
              aria-label="What would you like to track?"
              maxLength={300}
              placeholder="e.g. Pets, with birthdays and vet visits"
              value={collection}
              onChange={(e) => describe(e.target.value)}
            />
            <RequestButton text={collection} done={() => describe('')} />
            <Button
              type="button"
              variant="outline"
              disabled={!collection.trim()}
              onClick={() =>
                run(
                  navigator.clipboard
                    .writeText(
                      `Could you add a collection to ${workspace.name} in Lifebase? I’d like to track: ${collection.trim()}`,
                    )
                    .then(() => toast.success('Request copied. Paste it into a message.')),
                )
              }
            >
              Copy request
            </Button>
          </div>
        </Disclosure>
      )}
    </div>
  )
}
export function RequestButton({ text, done }: { text: string; done: () => void }) {
  const [busy, set] = useState(false)
  return (
    <Button
      type="button"
      disabled={busy || !text.trim() || text.trim().length > 300}
      onClick={() => {
        set(true)
        run(
          command({ action: 'requestCollection', description: text.trim() })
            .then(() => {
              toast.success('Request sent to workspace administrators.')
              done()
            })
            .finally(() => set(false)),
        )
      }}
    >
      Request a collection
    </Button>
  )
}
