import { createContext, useContext, useState } from 'react'
import type { StudioMode } from '../../packages/contracts'
import { Button, Disclosure, DisclosureTitle, Input } from '../../packages/ui'
import { toast } from 'sonner'
import { useDirectory } from './Sharing'
import { useCapabilities } from './Capabilities'
import { api, refresh, run } from './store'

// Mobile choices live only in this mounted session, never in personal settings.
export const ModeSwitch = createContext<((mode: StudioMode) => void) | null>(null)

export function ModePreference() {
  const { studio, admin } = useCapabilities()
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
      {!studio && !admin && workspace && (
        <Disclosure>
          <DisclosureTitle>Need a new collection?</DisclosureTitle>
          <div className="stack">
            <p>
              Copy a request and send it to {owner?.name ?? 'your workspace administrator'} in your usual
              messaging app.
            </p>
            <Input
              aria-label="What would you like to track?"
              placeholder="e.g. Pets, with birthdays and vet visits"
              value={collection}
              onChange={(e) => describe(e.target.value)}
            />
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
