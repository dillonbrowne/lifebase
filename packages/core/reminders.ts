import { Temporal } from '@js-temporal/polyfill'
import type { z } from 'zod'
import type { repeatReminder } from '../contracts/access'

// Advance from the original wall clock so snoozing and short months never
// shift subsequent reminders. Skip missed occurrences instead of replaying.
export function nextReminder(
  anchor: string,
  zone: string,
  repeat: z.infer<typeof repeatReminder>,
  now = new Date(),
) {
  const first = Temporal.Instant.fromEpochMilliseconds(Date.parse(anchor)).toZonedDateTimeISO(zone)
  const current = Temporal.Instant.fromEpochMilliseconds(now.getTime()).toZonedDateTimeISO(zone)
  const unit = repeat === 'Daily' ? 'days' : repeat === 'Weekly' ? 'weeks' : 'months'
  const passed = first.until(current, { largestUnit: unit })[unit]
  let n = Math.max(1, passed)
  let next = first.add({ [unit]: n })
  while (next.epochMilliseconds <= now.getTime()) next = first.add({ [unit]: ++n })
  return next.toInstant().toString()
}
