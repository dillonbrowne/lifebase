import assert from 'node:assert/strict'
import { record } from '../packages/contracts/index.ts'
import { object, property } from '../packages/module-sdk/index.ts'
import { compute, computeRows } from '../packages/core/query.ts'

const view = object('Projects', 'Project', 'Book', '#345678', [
  property('Tasks', 'relation', [], 'tasks'),
  { ...property('Names', 'rollup'), expression: 'lookup title tasks' },
  { ...property('Hours', 'rollup'), expression: 'sum hours tasks' },
  { ...property('Mean', 'rollup'), expression: 'average hours tasks' },
])
const sample = record.parse({
  id: crypto.randomUUID(),
  kind: 'tasks',
  title: 'Task',
  created: 'today',
  updated: 'today',
  version: 1,
})
for (const size of [10000, 100000]) {
  const tasks = Array.from({ length: size }, (_, i) => ({
    ...sample,
    id: crypto.randomUUID(),
    title: `Task ${i}`,
    data: { hours: i % 8 },
    trashed: i % 29 === 0,
  }))
  const projects = Array.from({ length: 1000 }, (_, i) => ({
    ...sample,
    kind: 'projects',
    id: crypto.randomUUID(),
    data: { tasks: Array.from({ length: 20 }, (_, j) => tasks[(i * 137 + j * 811) % size].id) },
  }))
  const start = performance.now()
  const scan = projects.map((r) => compute(r, view, tasks))
  const baseline = performance.now() - start
  const times = []
  for (let i = 0; i < 20; i++) {
    const now = performance.now()
    const result = computeRows(projects, view, tasks)
    times.push(performance.now() - now)
    if (!i) assert.deepEqual(result, scan)
  }
  times.sort((a, b) => a - b)
  console.log(
    `${size} tasks, 1,000 projects, 20 links, 3 rollups; scan=${baseline.toFixed(1)}ms; indexed p50=${times[9].toFixed(1)}ms p95=${times[18].toFixed(1)}ms; RSS=${Math.round(process.memoryUsage.rss() / 1048576)}MiB`,
  )
}
