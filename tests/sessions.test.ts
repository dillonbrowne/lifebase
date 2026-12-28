import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

const url = process.env['TEST_DATABASE_URL']
describe.runIf(url)('Protected workspace', () => {
  it('persists sessions, enforces revocation and throttles repeated failed sign-ins', async () => {
    if (!url || !new URL(url).pathname.endsWith('_integration'))
      throw Error('Use a dedicated *_integration database')
    vi.stubEnv('DATABASE_URL', url)
    vi.stubEnv('LIFEBASE_PASSWORD', 'session-fixture')
    vi.stubEnv('LIFEBASE_PASSWORD_LOGIN', 'true')
    vi.stubEnv('LIFEBASE_SAMPLE', 'false')
    const { db, migrate } = await import('../packages/db')
    await migrate()
    const { default: app } = await import('../apps/api/app')
    const headers = { host: 'localhost', 'content-type': 'application/json' }
    const login = (password: string) =>
      app.request('http://localhost/api/login', {
        headers,
        method: 'POST',
        body: JSON.stringify({ password }),
      })
    const sessions = (cookie: string) =>
      app.request('http://localhost/api/v1/sessions', { headers: { ...headers, cookie } })
    const bucket = 80000000
    const clock = vi.spyOn(Date, 'now')
    try {
      expect((await sessions('')).status).toBe(401)
      const first = await login('session-fixture')
      const second = await login('session-fixture')
      const cookie = (res: Response) => res.headers.get('set-cookie')?.split(';')[0] ?? ''
      expect(first.headers.get('set-cookie')).toContain('HttpOnly')
      const active = z
        .array(z.object({ id: z.uuid(), current: z.boolean() }))
        .parse(await (await sessions(cookie(first))).json())
      const id = active.find((s) => s.current)?.id
      expect(id).toBeDefined()
      expect(
        (
          await app.request('http://localhost/api/v1/sessions/' + id, {
            method: 'DELETE',
            headers: { ...headers, cookie: cookie(second) },
          })
        ).status,
      ).toBe(200)
      expect((await sessions(cookie(first))).status).toBe(401)
      expect((await sessions(cookie(second))).status).toBe(200)
      await app.request('http://localhost/api/logout', {
        method: 'POST',
        headers: { ...headers, cookie: cookie(second) },
      })
      expect((await sessions(cookie(second))).status).toBe(401)
      clock.mockReturnValue(bucket * 60000)
      for (let i = 0; i < 10; i++) expect((await login('wrong')).status).toBe(401)
      const blocked = await login('wrong')
      expect(blocked.status).toBe(429)
      expect(blocked.headers.get('retry-after')).toBe('60')
    } finally {
      clock.mockRestore()
      await db.$client`delete from login_attempts where bucket=${bucket}`
      await db.$client.end()
      vi.unstubAllEnvs()
    }
  })
})
