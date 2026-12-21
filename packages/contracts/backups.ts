import { z } from 'zod'

export const snapshotName = z.string().regex(/^lifebase-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z$/)
const count = z.int().nonnegative()
export const snapshot = z.object({
  name: snapshotName,
  records: count,
  revisions: count,
  attachments: count,
  bytes: count,
  schema: count.optional(),
  verified: z.string().optional(),
})
export const backupSettings = z.strictObject({
  destination: z.enum(['local', 's3']).default('local'),
  schedule: z.string().trim().max(120).default(''),
  keep: z.int().min(1).max(3650).default(7),
  daily: count.max(365).default(0),
  weekly: count.max(260).default(0),
  monthly: count.max(120).default(0),
  endpoint: z
    .string()
    .max(512)
    .refine((s) => {
      if (!s) return true
      if (!URL.canParse(s)) return false
      const u = new URL(s)
      return (
        ['http:', 'https:'].includes(u.protocol) &&
        !u.username &&
        !u.password &&
        !u.search &&
        !u.hash &&
        u.pathname === '/'
      )
    }, 'Use a server origin without credentials, paths or query strings')
    .default(''),
  region: z
    .string()
    .regex(/^[a-z0-9-]{1,64}$/)
    .default('us-east-1'),
  bucket: z
    .string()
    .regex(/^$|^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/)
    .default(''),
  prefix: z
    .string()
    .regex(/^(?:[a-zA-Z0-9_-]+\/)*$/)
    .max(240)
    .default('lifebase/'),
  accessKey: z.string().max(256).default(''),
  secret: z.string().max(1024).default(''),
  encryptionKey: z
    .string()
    .regex(/^$|^[a-f0-9]{64}$/i)
    .default(''),
})
export type BackupSettings = z.infer<typeof backupSettings>
export const backupStatus = z.object({
  cluster: z.boolean().optional(),
  selection: z
    .object({ active: z.string(), previous: z.string().optional(), candidate: z.string().optional() })
    .optional(),
  settings: backupSettings.omit({ secret: true, encryptionKey: true }),
  configured: z.boolean(),
  encrypted: z.boolean(),
  managed: z.boolean(),
  remoteError: z.boolean(),
  local: z.array(snapshot),
  remote: z.array(snapshotName),
  prunable: z.array(snapshotName),
})
export const backupAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['activate', 'rollback']), database: z.string().min(1).max(63) }),
  z.strictObject({ action: z.literal('create') }),
  z.strictObject({ action: z.literal('test'), settings: backupSettings }),
  z.strictObject({ action: z.literal('save'), settings: backupSettings }),
  z.strictObject({
    action: z.enum(['verify', 'restore']),
    name: snapshotName,
    source: z.enum(['local', 's3']),
  }),
])
export const backupResult = z.object({
  message: z.string(),
  database: z.string().optional(),
  recoveryPoint: snapshotName.optional(),
})

// Each independently configured class protects its newest representative.
export function retention(
  names: string[],
  policy: Pick<BackupSettings, 'keep' | 'daily' | 'weekly' | 'monthly'>,
) {
  const sorted = names
    .filter((s) => snapshotName.safeParse(s).success)
    .sort((a, b) => b.localeCompare(a))
  const preserve = new Set(sorted.slice(0, policy.keep))
  for (const period of ['daily', 'weekly', 'monthly'] as const) {
    const seen = new Set<string>()
    for (const name of sorted) {
      if (seen.size >= policy[period]) break
      const date = new Date(name.slice(9, 19) + 'T00:00:00Z')
      if (!Number.isFinite(date.getTime())) continue
      if (period === 'weekly') date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
      const key = date.toISOString().slice(0, period === 'monthly' ? 7 : 10)
      if (!seen.has(key)) preserve.add(name)
      seen.add(key)
    }
  }
  return sorted.filter((n) => !preserve.has(n))
}
