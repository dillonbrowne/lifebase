import { afterEach, describe, expect, it, vi } from 'vitest'
import { Lifebase } from '../packages/sdk'

const generation = '7d5f0c0e-6f0c-4c36-9d5e-0d4f5a6b7c8d'
afterEach(() => vi.unstubAllGlobals())

describe('Workspace updates', () => {
  it.each([`"${generation}"`, `W/"${generation}"`])('asks for changes since %s', async (tag) => {
    const fetch = vi.fn(async (url: string) =>
      Response.json(url.includes('/changes') ? { generation, reset: false, records: [] } : {}),
    )
    vi.stubGlobal('fetch', fetch)
    const client = new Lifebase('https://lifebase.example/api/v1', 'key')
    const value = { records: [] } as never
    expect(await client.workspace({ tag, value })).toBe(value)
    expect(fetch.mock.calls[0]?.[0]).toBe(
      `https://lifebase.example/api/v1/workspace/changes?since=${generation}`,
    )
  })
})
