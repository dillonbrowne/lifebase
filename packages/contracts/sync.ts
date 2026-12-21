import { z } from 'zod'
import { id, key, name } from './index'

export const syncProtocol = z.enum(['caldav', 'carddav', 'subscription'])
export const connectionInput = z
  .strictObject({
    label: name,
    kind: key,
    protocol: syncProtocol,
    write: z.boolean().default(false),
    expires: z.iso.datetime().optional(),
  })
  .refine((x) => x.protocol !== 'subscription' || !x.write, 'Subscriptions are read-only')
export const connectionInfo = z.object({
  id,
  label: name,
  kind: key,
  protocol: syncProtocol,
  write: z.boolean(),
  expires: z.string().nullable(),
  used: z.string().nullable(),
})
export const issuedConnection = connectionInfo.extend({ url: z.url(), password: z.string().optional() })
export type SyncProtocol = z.infer<typeof syncProtocol>
export const collectionExport = z.object({ kind: key })
export const exchangeFile = z.object({ format: z.enum(['ics', 'vcf']), text: z.string() })
