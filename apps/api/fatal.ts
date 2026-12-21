import { writeSync } from 'node:fs'

// Entry points only. Unexpected initialization failures (including malformed
// database URLs) must not send exception messages and input values to stderr.
process.once('uncaughtException', () => {
  writeSync(2, '{"severity":"FATAL","event":"process.failed"}\n')
  process.exit(1)
})
