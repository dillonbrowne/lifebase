import { z } from 'zod'

export const aiPurpose = z.enum(['embedding', 'chat', 'vision'])
export const aiProvider = z.enum(['local', 'openrouter', 'openai', 'ollama', 'custom'])
export type Purpose = z.infer<typeof aiPurpose>
export type Provider = z.infer<typeof aiProvider>
export const localModel = 'Xenova/all-MiniLM-L6-v2'
export const endpoints = {
  openrouter: 'https://openrouter.ai/api/v1',
  openai: 'https://api.openai.com/v1',
  ollama: 'http://localhost:11434/v1',
  local: '',
  custom: '',
}
const dimensions = z.number().int().min(1).max(16000)
const selection = z.object({
  purpose: aiPurpose,
  provider: aiProvider,
  model: z.string().trim().max(300),
  url: z.string().trim().max(2048),
  dimensions: dimensions.nullable(),
})
export const aiConnection = selection.extend({
  url: selection.shape.url.default(''),
  model: selection.shape.model.default(''),
  dimensions: selection.shape.dimensions.default(null),
  apiKey: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .regex(/^[!-~]+$/)
    .optional(),
  copyKey: z.boolean().optional(),
})
export const aiProfile = selection.extend({
  size: dimensions.nullable(),
  keySource: z.enum(['saved', 'server', 'none']),
  overridden: z.boolean(),
})
export const aiProfiles = z.object({
  embedding: aiProfile,
  chat: aiProfile,
  /** Reads photos. `local` means the chat model does it. */
  vision: aiProfile,
  openRouterKey: z.boolean(),
  openAIKey: z.boolean(),
})
export const aiModels = z.array(z.object({ id: z.string(), title: z.string() }))
export const aiProbe = z.object({ size: dimensions.nullable() })
export type Connection = z.infer<typeof aiConnection>
export type ConnectionInput = z.input<typeof aiConnection>
export type Profiles = z.infer<typeof aiProfiles>
