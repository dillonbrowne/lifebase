import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { set } from 'idb-keyval'
import { draftStored, forgetDraft, recoverDraft, saveDraft } from '../apps/studio/drafts'
import { initial } from '../packages/core/seed'

vi.mock('idb-keyval', () => ({ set: vi.fn(), del: vi.fn(), get: vi.fn() }))
const [base] = initial(true).records
if (!base) throw Error('Missing draft fixture')
const draft = { base, changes: { title: 'New title' } }
const key = 'draft:person:workspace:' + base.id
const protectedFromUnload = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

function pendingWrite() {
  let complete: () => void
  const promise = new Promise<void>((resolve) => {
    complete = resolve
  })
  return { promise, finish: () => complete() }
}

beforeEach(() => vi.stubGlobal('window', new EventTarget()))
afterEach(async () => {
  await forgetDraft(key)
  vi.unstubAllGlobals()
})

it('keeps the newest edit in memory and guarded when a previous write finishes late', async () => {
  const first = pendingWrite()
  vi.mocked(set).mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error('Quota exceeded'))
  const earlier = saveDraft(key, draft)
  const latest = { ...draft, changes: { title: 'Newest edit' } }
  expect(await saveDraft(key, latest)).toBe('failed')
  first.finish()
  expect(await earlier).toBe('superseded')
  expect(draftStored(key)).toBe(false)
  expect(protectedFromUnload()).toBe(true)
  expect(await recoverDraft(key)).toEqual(latest)
  expect(await recoverDraft('draft:other:workspace:' + draft.base.id)).toBeUndefined()
  expect(await saveDraft(key, latest)).toBe('stored')
  expect(draftStored(key)).toBe(true)
  expect(protectedFromUnload()).toBe(false)
})

it('does not report a late draft failure after the server has accepted the edit', async () => {
  const pending = pendingWrite()
  vi.mocked(set).mockImplementationOnce(async () => {
    await pending.promise
    throw new Error('Browser full')
  })
  const write = saveDraft(key, draft)
  await forgetDraft(key)
  pending.finish()
  expect(await write).toBe('superseded')
  expect(await recoverDraft(key)).toBeUndefined()
  expect(protectedFromUnload()).toBe(false)
})

it('guards each page independently even when opening IndexedDB throws synchronously', async () => {
  const other = key + ':other'
  vi.mocked(set).mockImplementationOnce(() => {
    throw new DOMException('Blocked', 'SecurityError')
  })
  expect(await saveDraft(key, draft)).toBe('failed')
  expect(await saveDraft(other, draft)).toBe('stored')
  await forgetDraft(other)
  expect(protectedFromUnload()).toBe(true)
  await forgetDraft(key)
  expect(protectedFromUnload()).toBe(false)
})
