import { connect } from 'node:net'
import { z } from 'zod'
import { Problem } from '../core/service'
import { db, principal } from '../db'
import { sql } from 'drizzle-orm'
import { revalidate } from '../permissions/live'

const call = z.strictObject({ name: z.string(), input: z.unknown() })
export async function execute(
  code: string,
  names: string[],
  dispatch: (name: string, input: unknown) => Promise<unknown>,
  signal: AbortSignal,
) {
  const path = process.env['LIFEBASE_SANDBOX']
  const key = principal().credential
  if (!key || !path || !principal().interfaces?.includes('code'))
    throw new Problem('Code Mode unavailable', 403)
  // The enclosing request transaction owns the slot, even across pod death.
  let acquired = false
  for (let slot = 0; slot < 3 && !acquired; slot++) {
    const [row] = await db.execute<{ ok: boolean }>(
      sql`select pg_try_advisory_xact_lock(${27414860 + slot},hashtext(${key})) as ok`,
    )
    acquired = !!row?.ok
  }
  if (!acquired) throw new Problem('Too many executions', 429)
  const socket = connect({ path, signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) })
  // A missing runner or an early abort can emit error before the SQL
  // transaction starts iterating the socket. The iterator also checks errored.
  socket.on('error', () => socket.destroy())
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout='5s'`)
      if (socket.destroyed || signal.aborted) throw new Problem('Code Mode unavailable', 503)
      socket.write(JSON.stringify({ code, names }) + '\n')
      socket.setEncoding('utf8')
      let buffer = '',
        calls = 0,
        total = 0
      for await (const chunk of socket) {
        buffer += String(chunk)
        if (buffer.length > 1048576) throw new Problem('Sandbox frame limit exceeded')
        while (buffer.includes('\n')) {
          const line = buffer.slice(0, buffer.indexOf('\n'))
          buffer = buffer.slice(line.length + 1)
          const frame = z
            .object({ call: call.optional(), result: z.unknown().optional() })
            .parse(JSON.parse(line))
          await revalidate()
          if (signal.aborted || socket.errored) throw new Problem('Execution cancelled')
          if (frame.call) {
            if (++calls > 50 || !names.includes(frame.call.name))
              throw new Problem('Operation unavailable', 403)
            const result = JSON.stringify(await dispatch(frame.call.name, frame.call.input))
            if (signal.aborted || socket.destroyed) throw new Problem('Execution cancelled')
            const bytes = Buffer.byteLength(result)
            total += bytes
            if (bytes > 2097152 || total > 8388608) throw new Problem('Reduce the query size')
            socket.write(result + '\n')
          } else if (Object.hasOwn(frame, 'result') && Buffer.byteLength(line) <= 262160)
            return frame.result
          else throw new Problem('Invalid result')
        }
      }
      throw new Problem('Script failed or exceeded its execution budget')
    })
  } catch (err) {
    if (err instanceof Problem) throw err
    throw new Problem('Code Mode failed or timed out', 503)
  } finally {
    socket.destroy()
  }
}
