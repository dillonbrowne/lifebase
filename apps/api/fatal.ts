import { writeSync } from 'node:fs'
import { explain } from './failure'

// Entry points only. Unexpected initialization failures (including malformed
// database URLs) must not send exception messages and input values to stderr.
process.once('uncaughtException', (error) => {
  writeSync(2, JSON.stringify({ severity: 'FATAL', event: 'process.failed', ...explain(error) }) + '\n')
  process.exit(1)
})
