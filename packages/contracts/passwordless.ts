import { z } from 'zod'
import { name } from './index'

export const enrollment = z.strictObject({
  name,
  email: z.email().toLowerCase(),
  bootstrap: z.string().max(500).optional(),
  invite: z.string().max(500).optional(),
})
// The Better Auth client attaches the signed request on the app sign-in page.
const oauth_query = z.string().min(1).max(16384).optional()
export const passwordlessRequest = z.discriminatedUnion('action', [
  enrollment.extend({ action: z.literal('enroll') }),
  z.strictObject({
    action: z.literal('email'),
    oauth_query,
    email: z.email().toLowerCase(),
    invite: z.string().max(500).optional(),
    owner: z.strictObject({ name, bootstrap: z.string().max(500) }).optional(),
  }),
  z.strictObject({ action: z.literal('confirm'), token: z.string().min(20).max(128), oauth_query }),
  z.strictObject({
    action: z.literal('recover'),
    code: z.string().trim().min(16).max(128),
    oauth_query,
  }),
])
export const passwordlessResponse = z.union([
  z.object({ ok: z.literal(true), ticket: z.string().optional() }),
  z.object({ redirect: z.literal(true), url: z.url() }),
])
export const recoveryCodes = z.object({ codes: z.array(z.string()) })
