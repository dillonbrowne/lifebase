import { del, get, set } from 'idb-keyval'
import type { Entry, Patch } from '../../packages/contracts'

type Draft = { base: Entry; changes: Patch }
// Keep the newest edit across route changes, even if the browser can only
// return an older version from disk. Keys include the user, workspace and policy.
const drafts = new Map<string, Draft>()
export const currentDraft = (key: string) => drafts.get(key)
export const recoverDraft = async (key: string) => drafts.get(key) ?? (await get<Draft>(key))

const unsaved = new Set<string>()
export const draftStored = (key: string) => drafts.has(key) && !unsaved.has(key)
function warn(event: BeforeUnloadEvent) {
  event.preventDefault()
}
function release(key: string) {
  unsaved.delete(key)
  if (!unsaved.size) window.removeEventListener('beforeunload', warn)
}

export async function saveDraft(key: string, draft: Draft) {
  drafts.set(key, draft)
  unsaved.add(key)
  window.addEventListener('beforeunload', warn)
  try {
    await set(key, draft)
  } catch {
    // Opening IndexedDB can throw synchronously, before it returns a promise.
    if (drafts.get(key) === draft) return 'failed'
    return 'superseded'
  }
  if (drafts.get(key) !== draft) return 'superseded'
  release(key)
  return 'stored'
}

export async function forgetDraft(key: string) {
  drafts.delete(key)
  release(key)
  await del(key)
}
