import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { tripArchive } from '../apps/site/src/lib/trial'
import { readArchive } from '../packages/portability'
import { initial } from '../packages/core/seed'

// Use a fresh workspace instead of connecting to PostgreSQL. The archive reader is real.
vi.mock('../packages/core/service', () => ({ metadata: () => initial(false) }))

it('imports the public switching example as a table, linked notes and one image', async () => {
  const image = readFileSync('docs/images/kyoto-filter.webp')
  const file = new File([new Uint8Array(tripArchive(image))], 'trip.zip')
  const { input, staged, replace } = await readArchive([file])
  expect(replace).toBe(false)
  expect(input.records).toHaveLength(17)
  const table = input.objects.find((item) => item.label === 'Trip tasks')
  expect(table?.fields.map(({ label, type }) => [label, type])).toEqual([
    ['Project', 'text'],
    ['Due', 'text'],
    ['Status', 'text'],
  ])
  const rows = input.records.filter((entry) => entry.kind === table?.slug)
  expect(rows).toHaveLength(10)
  expect(rows.find((row) => row.title === 'Reserve train seats')?.data).toEqual({
    column_0: 'Kyoto',
    column_1: '2027-04-05',
    column_2: 'Open',
  })
  expect(rows.find((row) => row.title === 'Pack snacks, water')?.data).toEqual({
    column_0: 'Kyoto',
    column_2: 'Open',
  })
  const notes = input.records.filter((entry) => entry.kind === 'notes')
  expect(notes).toHaveLength(7)
  const kyoto = notes.find((entry) => entry.title === 'Kyoto')
  expect(notes.find((entry) => entry.title === 'Platform')?.parent).toBe(kyoto?.id)
  expect(kyoto?.body).toContain('[[Osaka]]')
  expect(notes.find((entry) => entry.title === 'Osaka')?.body).toContain('[[Kyoto]]')
  expect(staged).toHaveLength(1)
  expect(staged[0]?.name).toBe('board.webp')
  expect(staged[0]?.bytes).toEqual(new Uint8Array(image))
  expect(kyoto?.body).toContain(`![Trip board](/api/v1/files/${staged[0]?.id})`)
})
