import OpenAI from 'openai'
import { createHash } from 'node:crypto'
import { cache } from '../cache'
import { meter, observe } from '../observability'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import {
  aiProvider,
  aiModels,
  endpoints,
  localModel,
  type Connection,
  type Purpose,
  type Profiles,
} from '../contracts/ai'
import { Problem } from '../core/service'
import { aiSettings, db, records, principal, primaryTenant } from '../db'
import { seal, unseal } from './credentials'

export type Profile = Omit<typeof aiSettings.$inferSelect, 'tenant'>
const serverDefaults = (): NodeJS.ProcessEnv => (principal().tenant === primaryTenant ? process.env : {})
const clean = (url: string) => url.trim().replace(/\/+$/, '')
const prefixes = { embedding: 'LIFEBASE_EMBED_', chat: 'LIFEBASE_CHAT_', vision: 'LIFEBASE_VISION_' }
function defaults(purpose: Purpose): Profile {
  const env = serverDefaults()
  // A photo model on its own uses the chat provider and its key.
  if (purpose === 'vision' && env['LIFEBASE_VISION_MODEL'] && !env['LIFEBASE_VISION_URL']) {
    const chat = defaults('chat')
    const provider = env['LIFEBASE_VISION_PROVIDER']
    if (chat.provider !== 'local' && (!provider || provider === chat.provider))
      return { ...chat, purpose, model: env['LIFEBASE_VISION_MODEL'] }
  }
  const embedding = purpose === 'embedding'
  const prefix = prefixes[purpose]
  const url = clean(env[prefix + 'URL'] || '')
  const provider = aiProvider.parse(
    env[prefix + 'PROVIDER'] ||
      (!url
        ? 'local'
        : url === endpoints.openrouter
          ? 'openrouter'
          : url === endpoints.openai
            ? 'openai'
            : 'custom'),
  )
  const model =
    provider === 'local'
      ? embedding
        ? localModel
        : ''
      : env[prefix + 'MODEL'] ||
        (embedding
          ? provider === 'openrouter'
            ? 'openai/text-embedding-3-small'
            : provider === 'ollama'
              ? 'nomic-embed-text'
              : 'text-embedding-3-small'
          : '')
  const dimensions =
    embedding && provider !== 'local' && env['LIFEBASE_EMBED_DIMENSIONS']
      ? z.coerce.number().int().min(1).max(16000).parse(env['LIFEBASE_EMBED_DIMENSIONS'])
      : null
  return {
    purpose,
    provider,
    model,
    url:
      provider === 'custom' || provider === 'ollama'
        ? checkedURL(url || endpoints[provider])
        : endpoints[provider],
    dimensions,
    size: provider === 'local' && embedding ? 384 : dimensions,
    secret: null,
    generation: '',
  }
}
export async function activeProfile(purpose: Purpose) {
  const [row] = await db.select().from(aiSettings).where(eq(aiSettings.purpose, purpose))
  return row ?? defaults(purpose)
}
/** The model that reads photos: its own when one is set, otherwise the chat model. */
export async function photoProfile() {
  const own = await activeProfile('vision')
  return own.provider === 'local' ? activeProfile('chat') : own
}
/** Let Studio detect a changed destination without disclosing the configured endpoint. */
export function photoRevision(profile: Profile) {
  return createHash('sha256')
    .update(JSON.stringify([identity(profile), profile.purpose, profile.generation]))
    .digest('hex')
}
export function identity(p: Profile) {
  return p.provider === 'local'
    ? localModel
    : JSON.stringify([p.provider, p.url, p.model, p.dimensions, p.size])
}
function binding(p: Profile, tenant = principal().tenant) {
  return JSON.stringify([p.purpose, p.provider, p.url, ...(tenant === primaryTenant ? [] : [tenant])])
}
export async function verifyCredentials() {
  for (const row of await db.select().from(aiSettings))
    if (row.secret) await unseal(row.secret, binding(row, row.tenant))
}
function serverKey(p: Profile) {
  const env = serverDefaults()
  if (p.provider === 'local') return ''
  const configured = defaults(p.purpose)
  if (configured.url === p.url && configured.provider === p.provider) {
    const key = env[prefixes[p.purpose] + 'KEY']
    if (key) return key
  }
  if (p.purpose === 'vision') {
    // Share the chat key only with the endpoint it belongs to.
    const chat = defaults('chat')
    if (chat.url === p.url && chat.provider === p.provider && env['LIFEBASE_CHAT_KEY'])
      return env['LIFEBASE_CHAT_KEY']
  }
  if (p.provider === 'openrouter') return env['OPENROUTER_API_KEY'] || ''
  if (p.provider === 'openai') return env['OPENAI_API_KEY'] || ''
  return ''
}
async function credential(p: Profile) {
  return p.secret ? unseal(p.secret, binding(p)) : serverKey(p)
}
export function queryIdentity(p: Profile, query: string) {
  return [identity(p), p.generation, cache.providerNamespace(p.secret || serverKey(p)), query]
}
export async function profiles(): Promise<Profiles> {
  const env = serverDefaults()
  const rows = await db.select().from(aiSettings)
  function describe(purpose: Purpose): Profiles[Purpose] {
    const p = rows.find((r) => r.purpose === purpose) ?? defaults(purpose)
    const { provider, model, url, dimensions, size } = p
    return {
      purpose,
      provider,
      model,
      url,
      dimensions,
      size,
      overridden: !!p.generation,
      keySource: p.secret ? 'saved' : serverKey(p) ? 'server' : 'none',
    }
  }
  return {
    embedding: describe('embedding'),
    chat: describe('chat'),
    vision: describe('vision'),
    openRouterKey: !!env['OPENROUTER_API_KEY'],
    openAIKey: !!env['OPENAI_API_KEY'],
  }
}
function checkedURL(value: string) {
  if (!URL.canParse(value)) throw new Problem('Enter a base URL including the API version.')
  const url = new URL(value)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Problem('Use an HTTP or HTTPS base URL without credentials, query or fragment.')
  return clean(url.href)
}
async function prepare(input: Connection, catalog = false) {
  const { purpose, provider } = input
  const p: Profile = {
    ...defaults(purpose),
    provider,
    model: input.model,
    url: endpoints[provider],
    dimensions: input.dimensions,
    size: null,
  }
  if (provider === 'local') {
    p.model = purpose === 'embedding' ? localModel : ''
    p.size = purpose === 'embedding' ? 384 : null
    p.dimensions = null
    return { p, key: '' }
  }
  if ((provider === 'custom' || provider === 'ollama') && principal().id !== 'local')
    throw new Problem('Only the instance owner can configure a custom endpoint.', 403)
  if (provider === 'custom' || provider === 'ollama')
    p.url = checkedURL(input.url || endpoints[provider])
  if (!catalog && !p.model) throw new Problem('Select a model or enter its ID.')
  if (purpose !== 'embedding' && p.dimensions) throw new Problem('Dimensions are for embeddings only.')
  const current = await activeProfile(purpose)
  if (binding(current) === binding(p)) p.secret = current.secret
  let key = input.apiKey || ''
  if (input.copyKey) {
    const other = await activeProfile(purpose === 'chat' ? 'embedding' : 'chat')
    if (!other.secret || other.provider !== provider || other.url !== p.url)
      throw new Problem('No saved key for this provider and URL.')
    key = await credential(other)
  }
  return { p, key }
}

async function client(p: Profile, key = '') {
  const apiKey = key || (await credential(p))
  if (!apiKey && (p.provider === 'openrouter' || p.provider === 'openai'))
    throw new Problem('Enter an API key for this provider.')
  return new OpenAI({
    baseURL: checkedURL(p.url),
    apiKey: apiKey || 'local',
    adminAPIKey: null,
    project: null,
    organization: null,
    logLevel: 'off',
    // Reading a full box with a stronger model takes longer than a chat answer.
    timeout: { embedding: 30000, chat: 60000, vision: 120000 }[p.purpose],
    maxRetries: 0,
    fetchOptions: { redirect: 'error' },
    defaultHeaders: p.provider === 'openrouter' ? { 'X-OpenRouter-Title': 'Lifebase' } : {},
  })
}
async function request<T>(run: () => Promise<T>) {
  try {
    return await run()
  } catch (error) {
    if (error instanceof Problem) throw error
    const status = error instanceof OpenAI.APIError ? error.status : undefined
    // Provider response bodies may echo the prompt, document or API key.
    const detail =
      status === 401 || status === 403
        ? 'Check your API key and model access.'
        : status === 402
          ? 'Check your provider balance.'
          : status === 429
            ? 'Rate limit reached. Try again later.'
            : status
              ? 'Check the endpoint, model ID and supported parameters.'
              : 'Check the server connection and base URL.'
    throw new Problem(`Provider request failed${status ? ` (${status})` : ''}. ${detail}`, 503)
  }
}
export async function catalog(input: Connection) {
  const { p, key } = await prepare(input, true)
  if (p.provider === 'local') return p.model ? [{ id: p.model, title: p.model }] : []
  const effectiveKey = key || (p.provider === 'openrouter' ? '' : await credential(p))
  return cache.remember(
    'catalog',
    principal(),
    [p.provider, p.url, p.purpose, cache.providerNamespace(effectiveKey)],
    aiModels,
    () =>
      request(async () => {
        const router = p.provider === 'openrouter'
        const path = router && p.purpose === 'embedding' ? '/embeddings/models' : '/models'
        const response: unknown = router
          ? await fetch(p.url + path, { signal: AbortSignal.timeout(15000), redirect: 'error' }).then(
              async (r) => {
                if (!r.ok) throw new Problem(`OpenRouter catalog unavailable (${r.status}).`, 503)
                return r.json()
              },
            )
          : await (await client(p, effectiveKey)).get(path)
        const { data } = z
          .object({
            data: z.array(
              z.object({
                id: z.string().min(1),
                name: z.string().optional(),
                architecture: z
                  .object({
                    input_modalities: z.array(z.string()).optional(),
                    output_modalities: z.array(z.string()).optional(),
                  })
                  .nullish(),
              }),
            ),
          })
          .parse(response)
        return data
          .filter((m) => {
            if (p.provider === 'openai')
              return p.purpose === 'embedding' ? m.id.includes('embedding') : !m.id.includes('embedding')
            const input = m.architecture?.input_modalities
            if (p.purpose === 'vision' && input && !input.includes('image')) return false
            const output = m.architecture?.output_modalities
            return !router || p.purpose === 'embedding' || !output || output.includes('text')
          })
          .map(({ id, name }) => ({ id, title: name && name !== id ? `${name} · ${id}` : id }))
          .sort((a, b) => a.id.localeCompare(b.id))
      }),
  )
}
const tokens = meter.createCounter('lifebase.ai.tokens')
export async function remoteEmbedding(p: Profile, input: string, key = '') {
  return observe(
    'ai.embedding',
    () =>
      request(async () => {
        const response = await (
          await client(p, key)
        ).embeddings.create({
          model: p.model,
          input,
          encoding_format: 'float',
          ...(p.dimensions ? { dimensions: p.dimensions } : {}),
        })
        if (response.usage) tokens.add(response.usage.total_tokens, { operation: 'embedding' })
        const result = z
          .array(z.number().min(-3.4e38).max(3.4e38))
          .min(1)
          .max(16000)
          .safeParse(response.data?.[0]?.embedding)
        if (!result.success || !result.data.some((v) => Math.fround(v) !== 0))
          throw new Problem('Expected a nonzero embedding with 1–16,000 numeric dimensions.', 503)
        const size = p.size ?? p.dimensions
        if (size && result.data.length !== size)
          throw new Problem(
            `Expected ${size} dimensions, received ${result.data.length}. Check the model settings.`,
            503,
          )
        return result.data
      }),
    { provider: p.provider },
  )
}
export async function complete(
  p: Profile,
  messages: OpenAI.Chat.ChatCompletionMessageParam[],
  key = '',
) {
  return observe(
    'ai.chat',
    () =>
      request(async () => {
        const sdk = await client(p, key)
        const options = { model: p.model, messages }
        const response = await sdk.chat.completions
          .create({ ...options, response_format: { type: 'json_object' } })
          .catch((error) => {
            if (
              error instanceof OpenAI.APIError &&
              [400, 422].includes(error.status ?? 0) &&
              /response_format|json.mode|json_object/i.test(error.message)
            )
              return sdk.chat.completions.create(options)
            throw error
          })
        if (response.usage) tokens.add(response.usage.total_tokens, { operation: p.purpose })
        const content = response.choices?.[0]?.message.content?.trim()
        if (!content) throw new Problem('The AI model returned no text.', 503)
        return content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
      }),
    { provider: p.provider },
  )
}
/** Send one image. Say so plainly when the model cannot take it. */
export async function completeImage(p: Profile, instructions: string, url: string, key = '') {
  return complete(
    p,
    [
      { role: 'system', content: instructions },
      { role: 'user', content: [{ type: 'image_url', image_url: { url } }] },
    ],
    key,
  ).catch((error: unknown) => {
    // Providers reject an unsupported image with one of these request errors.
    if (error instanceof Problem && /\((400|404|415|422)\)/.test(error.message))
      throw new Problem(
        `${p.model} could not read this photo. Choose a model that accepts images in Settings → AI & search.`,
        503,
      )
    throw error
  })
}
// A plain yellow square.
const testImage =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAAAA1BMVEX//wCKxvRFAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAG0lEQVRYhe3BgQAAAADDoPlT3+AEVQEAAAB0DRBAAAGx1LfoAAAAAElFTkSuQmCC'
async function probe(p: Profile, key: string) {
  if (p.provider === 'local') return p.size
  if (p.purpose === 'embedding')
    return (await remoteEmbedding(p, 'Lifebase connection test', key)).length
  if (p.purpose === 'vision') {
    const text = await completeImage(
      p,
      'Name the color that fills the image in one English word. Respond with JSON only: {"color":string}.',
      testImage,
      key,
    )
    // Some servers drop the image and let a text-only model guess.
    if (!/yellow/i.test(text))
      throw new Problem(
        `${p.model} did not see the test image. Choose a model that accepts images.`,
        503,
      )
    return null
  }
  const text = await complete(
    p,
    [{ role: 'user', content: 'Respond with only this JSON object: {"text":"OK"}' }],
    key,
  )
  try {
    z.object({ text: z.string() }).parse(JSON.parse(text))
  } catch {
    throw new Problem('The model must support JSON answers. Try another chat model.', 503)
  }
  return null
}
export async function connect(input: Connection, save: boolean) {
  const { p, key } = await prepare(input)
  p.size = await probe(p, key)
  if (save) {
    if (key) p.secret = await seal(key, binding(p))
    p.generation = crypto.randomUUID()
    await persist(p.purpose, p)
  }
  return { size: p.size }
}
export async function persist(purpose: Purpose, p?: Profile) {
  await db.transaction(async (tx) => {
    if (p)
      await tx
        .insert(aiSettings)
        .values(p)
        .onConflictDoUpdate({ target: [aiSettings.tenant, aiSettings.purpose], set: p })
    else await tx.delete(aiSettings).where(eq(aiSettings.purpose, purpose))
    if (purpose === 'embedding')
      await tx
        .update(records)
        .set({ attempts: 0, retryAt: null })
        .where(sql`${records.attempts}>0`)
  })
}
