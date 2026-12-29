import { describe, expect, it } from 'vitest'
import { openingMode } from '../apps/studio/mode'
import { capabilities } from '../apps/studio/Capabilities'
import { settingsPatch } from '../packages/contracts'
import { policy } from '../packages/contracts/permissions'
import {
  hasConsent,
  individualPolicy,
  narrowConsent,
  scopeActions,
  scopeGlobals,
  selectTypes,
} from '../packages/contracts/consent'

describe('Studio presentation', () => {
  it('always opens mobile in User mode, even for an owner with a saved Studio preference', () => {
    for (const saved of ['studio', 'user', undefined] as const) {
      expect(openingMode(true, saved, true, { administrator: true })).toBe('user')
      expect(openingMode(true, saved, false)).toBe('user')
    }
  })

  it('restores desktop choice and defaults to everyday tools until an admin is known', () => {
    expect(openingMode(false, undefined, true)).toBe('user')
    expect(openingMode(false, undefined, true, { administrator: false })).toBe('user')
    expect(openingMode(false, undefined, true, { administrator: true })).toBe('studio')
    expect(openingMode(false, 'user', true, { administrator: true })).toBe('user')
    expect(openingMode(false, 'studio', true, { administrator: false })).toBe('studio')
    expect(settingsPatch.safeParse({ desktopMode: 'admin' }).success).toBe(false)
  })

  it('hides design tools without changing write, sync or owner capabilities', () => {
    const everyday = capabilities(false, undefined, [], 'user')
    expect(everyday.design('notes')).toBe(false)
    expect(everyday.design('')).toBe(false)
    expect(everyday.admin && everyday.createKind('notes') && everyday.deviceWrite('notes')).toBe(true)
    const waiting = capabilities(true, undefined, [], 'studio')
    expect(waiting.admin || waiting.create || waiting.design('notes')).toBe(false)
  })
})

describe('app sharing choices', () => {
  const base = policy.parse({
    objects: [{ kind: 'notes', allow: [], deny: ['records.update'], readFields: ['$title'] }],
    records: 'owned',
    spaces: [crypto.randomUUID()],
    future: ['records.read'],
  })
  const both = ['notes', 'tasks']
  const mixed = scopeActions(['records:read', 'records:write', 'search:read'])
  it('keeps view changes behind explicit Code Mode and drops unrelated access for individual records', () => {
    const requested = policy.parse({
      objects: [
        { kind: 'tasks', allow: ['views.create', 'records.read', 'records.create', 'records.archive'] },
      ],
      global: ['mcp.code', 'schema.objects.create'],
      future: ['records.read'],
    })
    const actions = scopeActions(['views:write', 'records:read', 'records:write', 'records:archive'])
    const views = policy.parse({ objects: [{ kind: 'tasks', allow: ['views.create'] }] })
    expect(hasConsent(narrowConsent(views, actions, [], []))).toBe(false)
    expect(narrowConsent(requested, actions, ['mcp.code'], []).objects[0]?.allow).toContain(
      'views.create',
    )
    expect(individualPolicy(requested)).toMatchObject({
      objects: [{ allow: ['records.read', 'records.archive'] }],
      global: [],
      future: [],
    })
  })
  it('limits bulk changes by request, profile, field and explicit denials', () => {
    const profile = policy.parse({
      objects: [
        { kind: 'notes', allow: mixed, writeFields: ['$title'] },
        { kind: 'tasks', allow: ['records.read'], readFields: ['$body'] },
      ],
    })
    const all = narrowConsent(selectTypes(base, both, mixed, true), mixed, [], [profile])
    expect(all.objects[0]).toMatchObject({
      allow: ['records.read', 'records.create', 'search.read'],
      deny: ['records.update'],
      readFields: ['$title'],
      writeFields: ['$title'],
    })
    expect(all.objects[1]).toMatchObject({ allow: ['records.read'], readFields: ['$body'] })
    expect(all).toMatchObject({ spaces: base.spaces, records: 'owned', future: [] })
    const clear = selectTypes(all, both, mixed, false)
    expect(hasConsent(clear)).toBe(false)
    expect(selectTypes(clear, ['notes'], mixed, true).objects[0]).toEqual(all.objects[0])
  })

  it('drops dependent actions when read is removed, and cannot approve renewal alone', () => {
    const all = selectTypes(base, both, mixed, true)
    const read = narrowConsent(all, scopeActions(['records:read']), [], [])
    expect(read.objects.map((r) => r.allow)).toEqual([['records.read'], ['records.read']])
    expect(hasConsent(narrowConsent(all, scopeActions(['offline_access', 'search:read']), [], []))).toBe(
      false,
    )
    expect(hasConsent({ ...all, spaces: [] })).toBe(false)
    const narrowed = narrowConsent(selectTypes(all, ['tasks'], ['records.read'], false), mixed, [], [])
    expect(narrowed.objects[1]?.allow).toEqual(['records.create'])
  })

  it('recognizes narrow and legacy aliases without adding writes to a read grant', () => {
    expect(scopeActions(['records:create'])).toEqual(['records.create'])
    expect(scopeActions(['records:read', 'records:update'])).toEqual(['records.read', 'records.update'])
    expect(scopeActions(['records:read', 'records:delete'])).toEqual(
      scopeActions(['records:read', 'records:archive']),
    )
    expect(scopeActions(['schema:read'])).toEqual(scopeActions(['objects:read']))
    expect(scopeGlobals(['objects:write'])).toEqual(['schema.objects.create'])
    expect(scopeGlobals(['offline_access'])).toEqual([])
  })
})
