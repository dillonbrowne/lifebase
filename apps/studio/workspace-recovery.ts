import { ZodError } from 'zod'

// A new server can send definitions an older Studio can't parse. Never reload
// an active editor on a failed background poll or replay a link with parameters.
export function workspaceRecovery(
  error: unknown,
  {
    loaded,
    online,
    fresh,
    pathname,
    search,
  }: {
    loaded: boolean
    online: boolean
    fresh: boolean
    pathname: string
    search: string
  },
) {
  if (loaded || !(error instanceof ZodError)) return
  return online && !fresh && pathname === '/' && !search ? 'refresh' : 'retry'
}
