import { createHmac, randomBytes } from 'node:crypto'
import { expect, it } from 'vitest'
import { taskTitles } from '../packages/ai/tasks'
import { mentions, slug } from '../packages/contracts'
import { bootstrapBindings, deploymentBinding } from '../packages/db/bindings'

it('handles long malformed links and separators without losing subsequent valid links', () => {
  expect(mentions('[['.repeat(100_000) + '[[Kyoto#Trip|Go]] [[A]]')).toEqual(['kyoto', 'a'])
  expect(mentions('[[bad#' + '[[bad|'.repeat(100_000))).toEqual([])
  expect(slug('_8'.repeat(100_000) + 'Crème brûlée!!')).toBe('cre_me_bru_le_e')
  expect(slug('12345___')).toBe('')
})

it('never consumes the line after an empty task marker', () => {
  expect(taskTitles(`TODO:${' '.repeat(200_000)}\nnotes\n- [ ]\r\nTask: test  \n- [ ] ship`)).toEqual([
    'test',
    'ship',
  ])
  expect(taskTitles(`todo:${'x'.repeat(500)}`)).toEqual(['x'.repeat(300)])
})

it('binds owner sessions to the cookie, installation and current bootstrap password', async () => {
  const secret = randomBytes(32).toString('hex')
  const replica = (input: string) => bootstrapBindings(input, async () => secret)
  const token = randomBytes(32).toString('hex')
  const first = replica('fixture')
  expect(await first.matches('fixture')).toBe(true)
  expect(await first.matches('fixture ')).toBe(false)
  expect(await first.matches('fixture\0')).toBe(false)
  const saved = await first.issue(token)
  const other = replica('fixture')
  expect(await other.valid(token, saved)).toBe(true)
  expect(await other.valid(token + 'x', saved)).toBe(false)
  expect(await other.valid(token, 'v2:')).toBe(false)
  const changed = replica('rotated')
  expect(await changed.valid(token, saved)).toBe(false)
  expect(await bootstrapBindings('fixture', async () => secret + 'x').valid(token, saved)).toBe(false)
  const legacy = createHmac('sha256', token).update('fixture').digest('hex')
  expect(await other.valid(token, legacy)).toBe(true)
  expect(await changed.valid(token, legacy)).toBe(false)
})

it('rejects inconsistent configuration on new and existing deployment fences', async () => {
  const key = randomBytes(32)
  const config = ['identity', 'fixture', 'https://example.org'] as const
  const legacy = createHmac('sha256', key).update(JSON.stringify(config)).digest('hex')
  const fresh = await deploymentBinding(key, config)
  expect(fresh).toMatch(/^v2:/)
  for (const value of [fresh, legacy]) {
    expect(await deploymentBinding(key, config, value)).toBe(value)
    expect(await deploymentBinding(key, ['identity', 'other', config[2]], value)).toBeUndefined()
    expect(await deploymentBinding(randomBytes(32), config, value)).toBeUndefined()
  }
  expect(await deploymentBinding(key, config, '')).toBeUndefined()
})
