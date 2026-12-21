import './fatal'
import { fork } from 'node:child_process'
import { selection } from '../../packages/db/selection'

// Pool, identity and scheduler must always use the same database. Drain the
// entire worker before starting another. A failed trial leaves the old pointer.
let stopping = false
function start(trial?: string, fallback = false) {
  const worker = fork(new URL('./worker.ts', import.meta.url), [], {
    execArgv: ['--import', 'tsx'],
    env: {
      ...process.env,
      LIFEBASE_TRIAL_DATABASE: trial ?? '',
      LIFEBASE_RECOVERY_FALLBACK: String(fallback),
    },
  })
  let ready = false
  let drained = false
  let next: string | undefined
  worker.on('message', (message) => {
    if (message === 'ready') {
      ready = true
      return
    }
    if (message === 'drained') {
      drained = true
      // Pools, jobs and HTTP are closed. A native model runtime can retain
      // handles past disconnect; do not let those stall a completed drain.
      const reap = setTimeout(() => worker.kill('SIGKILL'), 3000)
      worker.once('exit', () => clearTimeout(reap))
      return
    }
    if (!ready || next || stopping || typeof message !== 'string') return
    const { candidate, previous } = selection()
    if (message !== candidate && message !== previous) return
    next = message
    worker.send('drain')
  })
  worker.once('exit', (code) => {
    if (stopping) return
    if (drained && next) child = start(next)
    else if (trial && !ready && selection().active !== trial) {
      child = start(undefined, true)
    } else process.exitCode = code ?? 1
  })
  return worker
}
let child = start()
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    stopping = true
    child.kill(signal)
  })
