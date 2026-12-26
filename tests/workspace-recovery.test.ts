import { expect, it } from 'vitest'
import { z } from 'zod'
import { workspaceRecovery } from '../apps/studio/workspace-recovery'

const initial = { loaded: false, online: true, fresh: false, pathname: '/', search: '' }
const incompatible = z.object({ type: z.enum(['text', 'date']) }).safeParse({ type: 'nutrition' }).error

it('only refreshes for a schema mismatch before opening the workspace', () => {
  expect(workspaceRecovery(incompatible, initial)).toBe('refresh')
  expect(workspaceRecovery(incompatible, { ...initial, loaded: true })).toBeUndefined()
  expect(workspaceRecovery(new TypeError('Failed to fetch'), initial)).toBeUndefined()
  expect(workspaceRecovery(null, initial)).toBeUndefined()
})

it.each([{ fresh: true }, { online: false }, { search: '?invite=test' }, { pathname: '/consent' }])(
  'leaves recovery to the user with %o',
  (state) => expect(workspaceRecovery(incompatible, { ...initial, ...state })).toBe('retry'),
)
