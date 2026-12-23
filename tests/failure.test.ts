import { expect, it } from 'vitest'
import { explain } from '../apps/api/failure'
import { runtimeConfig } from '../packages/db/runtime'

it('explains known startup failures without repeating their messages', () => {
  const failure = (code: string) => Object.assign(Error('PRIVATE_CANARY'), { code })
  expect(explain(failure('UNABLE_TO_VERIFY_LEAF_SIGNATURE')).hint).toContain('LIFEBASE_DATABASE_CA')
  expect(explain(Error('Query failed: PRIVATE_CANARY', { cause: failure('28P01') })).code).toBe('28P01')
  for (const error of [failure('PRIVATE_CANARY'), failure('toString'), Error('PRIVATE_CANARY'), 'text'])
    expect(explain(error)).toEqual({})
  expect(JSON.stringify(explain(failure('42501')))).not.toContain('PRIVATE_CANARY')
})
it('verifies every database connection against a configured CA', () => {
  const config = (query = '') =>
    new URL(
      runtimeConfig({
        DATABASE_URL: 'postgres://user:p%40ss@db.example.org/life' + query,
        LIFEBASE_DATABASE_CA: '/etc/ca.pem',
      }).url,
    )
  for (const query of ['', '?sslmode=require&sslrootcert=/old.pem&application_name=life']) {
    const url = config(query)
    expect(url.searchParams.getAll('sslmode')).toEqual(['verify-full'])
    expect(url.searchParams.getAll('sslrootcert')).toEqual(['/etc/ca.pem'])
    expect(url.password).toBe('p%40ss')
  }
  expect(config('?application_name=life').searchParams.get('application_name')).toBe('life')
  const url = 'postgres://localhost/db?sslmode=require'
  expect(runtimeConfig({ DATABASE_URL: url }).url).toBe(url)
})
