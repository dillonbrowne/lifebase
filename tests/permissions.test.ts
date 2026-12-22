import { beforeEach, describe, expect, it, vi } from 'vitest'
import { record } from '../packages/contracts'
import { credentialOptions, policy } from '../packages/contracts/permissions'
import type { Principal } from '../packages/db'
import { object, property } from '../packages/module-sdk'
import { checkDefinition, checkMutation } from '../packages/permissions/changes'
import {
  authorize,
  canReadAllFields,
  combine,
  freeze,
  permits,
  project,
  visibleDefinition,
} from '../packages/permissions/policy'

// Only the database boundary is simulated. Keep actual schema parsing,
// credential binding, projection and write checks in the same test.
const { identity, execute } = vi.hoisted(() => ({
  identity: vi.fn<() => Principal>(),
  execute: vi.fn<() => Promise<unknown[]>>(),
}))
vi.mock('../packages/db', async (original) => ({
  ...(await original<typeof import('../packages/db')>()),
  principal: identity,
  rootDB: { execute },
}))
const uid = '00000000-0000-4000-8000-000000000023'
const catalog = [{ slug: 'notes', uid, fields: { summary: crypto.randomUUID() } }]
const viewer = { id: 'sam', tenant: 'workspace', role: 'viewer' }
const note = record.parse({
  kind: 'notes',
  id: crypto.randomUUID(),
  version: 3,
  created: 'now',
  updated: 'now',
  title: 'Trip',
  body: 'Private',
  doc: { type: 'doc' },
  tags: ['family'],
  parent: crypto.randomUUID(),
  folderPath: 'Trips',
  cover: 'photo',
  data: { summary: 'Paris', budget: 1200 },
})
const access = (readFields: string[], writeFields = readFields) =>
  policy.parse({
    objects: [
      {
        kind: 'notes',
        allow: ['schema.read', 'records.read', 'records.update', 'records.move', 'records.convert'],
        readFields,
        writeFields,
      },
    ],
  })
beforeEach(() => {
  execute.mockReset()
  identity.mockReset()
})

describe('permission boundaries', () => {
  it('honors explicit denies and intersects scope even when group permissions add actions', () => {
    const first = policy.parse({
      objects: [
        { kind: 'notes', allow: ['records.read', 'records.update'], readFields: ['summary', '$body'] },
      ],
      global: ['records.export'],
      spaces: [uid],
    })
    const second = policy.parse({
      objects: [
        { kind: 'notes', allow: ['records.archive'], deny: ['records.update'], readFields: ['summary'] },
      ],
      deny: ['records.export'],
      spaces: [crypto.randomUUID()],
    })
    for (const grants of [
      [first, second],
      [second, first],
    ]) {
      const effective = combine(grants, 'union')
      expect(effective).toMatchObject({
        objects: [
          { kind: 'notes', allow: ['records.read', 'records.archive'], readFields: ['summary'] },
        ],
        global: [],
        spaces: [],
      })
      expect(combine([effective, access([])], 'intersection').objects).toMatchObject([
        { allow: ['records.read'], readFields: [] },
      ])
    }
    expect(combine([], 'union').objects).toEqual([])
  })
  it('keeps hidden values intact on a partial edit and rejects attempts to replace them', () => {
    identity.mockReturnValue({
      ...viewer,
      role: 'editor',
      policy: access(['$title', 'summary'], ['summary']),
    })
    const visible = project(note)
    expect(visible).toMatchObject({
      title: 'Trip',
      body: '',
      doc: null,
      tags: [],
      parent: null,
      folderPath: undefined,
      cover: '',
      data: { summary: 'Paris' },
    })
    expect(checkMutation({ data: { summary: 'Lyon' } }, visible, note).data).toEqual({
      summary: 'Lyon',
      budget: 1200,
    })
    expect(note.data).toEqual({ summary: 'Paris', budget: 1200 })
    for (const patch of [
      { title: 'Other' },
      { body: 'new' },
      { doc: { type: 'doc' } },
      { data: { budget: 0 } },
    ]) {
      expect(() => checkMutation(patch, visible, note)).toThrow(/Cannot write/)
    }
  })
  it('treats an empty allowlist as restricted for attachments, moves, conversion and schema edits', () => {
    identity.mockReturnValue({ ...viewer, role: 'editor', policy: access([]) })
    const visible = project(note)
    expect(visible).toMatchObject({ title: 'Restricted', data: {} })
    expect(canReadAllFields('notes')).toBe(false)
    expect(() => checkMutation({ folderPath: 'Moved' }, visible, note)).toThrow(/full field visibility/)
    expect(() => checkMutation({ kind: 'tasks' }, visible, note)).toThrow(/Source field access/)
    const schema = object('Notes', 'Note', 'FileText', '#123456')
    expect(() => checkDefinition(schema, schema)).toThrow(/partially visible/)
  })
  it('projects highlights through the same relation and computed-field restrictions as the schema', () => {
    const schema = object('Notes', 'Note', 'FileText', '#123456', [
      property('Summary'),
      property('Budget'),
      property('Owner', 'relation', [], 'people'),
      property('Total', 'formula'),
    ])
    schema.template = 'Hidden template'
    schema.page.highlights = schema.fields.map((field) => field.key)
    identity.mockReturnValue({ ...viewer, policy: access(['summary', 'owner', 'total']) })
    const visible = visibleDefinition(schema)
    expect(visible.fields.map((field) => field.key)).toEqual(['summary'])
    expect(visible.page.highlights).toEqual(['summary'])
    expect(visible.template).toBe('')
    expect(schema.page.highlights).toHaveLength(4)
  })
})

describe('credential lifetime', () => {
  const options = credentialOptions.parse({
    policy: {
      objects: [
        {
          kind: 'notes',
          allow: ['schema.read', 'schema.fields.delete', 'records.read', 'records.update'],
        },
      ],
      global: ['modules.install'],
      future: ['records.read', 'records.update'],
    },
  })
  it.each(['viewer', 'editor'])(
    'does not expand a %s credential after promotion to owner',
    async (role) => {
      execute.mockResolvedValueOnce(catalog)
      const restrictions = await freeze(options, { ...viewer, role })
      execute.mockResolvedValueOnce([
        ...catalog,
        { slug: 'tasks', uid: crypto.randomUUID(), fields: {} },
      ])
      const promoted = await authorize({ ...viewer, role: 'owner', restrictions }, 'rest')
      for (const kind of ['notes', 'tasks']) {
        expect(permits('records.read', kind, promoted)).toBe(true)
        expect(permits('records.update', kind, promoted)).toBe(role === 'editor')
        expect(permits('schema.fields.delete', kind, promoted)).toBe(false)
      }
      expect(promoted.policy?.global).toEqual([])
    },
  )
  it('applies demotion immediately and drops field grants when a key is deleted and recreated', async () => {
    execute.mockResolvedValueOnce(catalog)
    const restrictions = await freeze(credentialOptions.parse({ policy: access(['summary']) }), {
      ...viewer,
      role: 'owner',
    })
    execute
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ slug: 'notes', uid, fields: { summary: crypto.randomUUID() } }])
    const demoted = await authorize({ ...viewer, restrictions }, 'rest')
    expect(permits('records.update', 'notes', demoted)).toBe(false)
    expect(permits('records.read', 'notes', demoted)).toBe(true)
    expect(demoted.policy?.objects[0]?.readFields).toEqual([])
  })
})
