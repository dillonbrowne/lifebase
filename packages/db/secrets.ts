import { createHmac, randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

// Existing secret volumes and injected secrets represent the same key material.
// Never replace a missing key on an already bound installation.
async function keyFile(name: string, create: boolean, generate: () => Buffer | string) {
  const dir = process.env['LIFEBASE_SECRETS_DIR'] || '.lifebase/secrets'
  const path = join(dir, name)
  if (create) {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    try {
      await writeFile(path, generate(), { flag: 'wx', mode: 0o600 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  return readFile(path)
}

let bound: { account: string; wrapping: Buffer } | undefined
export async function accountSecret(create = true) {
  if (bound) return bound.account
  const secret =
    process.env['BETTER_AUTH_SECRET'] ||
    (await keyFile('accounts.key', create, () => randomBytes(48).toString('base64url'))).toString('utf8')
  return z.string().min(32).parse(secret)
}

export async function wrappingKey(create: boolean) {
  if (bound) return bound.wrapping
  const injected = process.env['LIFEBASE_WRAPPING_KEY']
  const key = injected
    ? Buffer.from(
        z
          .string()
          .regex(/^[a-f0-9]{64}$/i)
          .parse(injected),
        'hex',
      )
    : await keyFile('ai.key', create, () => randomBytes(32))
  if (key.length !== 32) throw Error('Invalid wrapping key')
  return key
}

export async function deploymentKeys(create: boolean) {
  const account = await accountSecret(create)
  const wrapping = await wrappingKey(create)
  bound = { account, wrapping }
  return bound
}

export async function cacheKey() {
  return (
    process.env['LIFEBASE_CACHE_KEY'] ||
    createHmac('sha256', await wrappingKey(false))
      .update('lifebase:cache:seed:v1')
      .digest('hex')
  )
}
