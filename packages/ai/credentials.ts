import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { Problem } from '../core/service'

// Keep the wrapping key outside the database, portable exports and attachment volume.
async function wrappingKey(create: boolean) {
  const injected = process.env['LIFEBASE_WRAPPING_KEY']
  if (injected) {
    if (!/^[a-f0-9]{64}$/i.test(injected)) throw Error('Invalid wrapping key')
    return Buffer.from(injected, 'hex')
  }
  const dir = process.env['LIFEBASE_SECRETS_DIR'] || '.lifebase/secrets'
  const path = `${dir}/ai.key`
  if (create) {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    try {
      await writeFile(path, randomBytes(32), { flag: 'wx', mode: 0o600 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  return readFile(path)
}

export async function seal(key: string, binding: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', await wrappingKey(true), iv)
  cipher.setAAD(Buffer.from(binding))
  const data = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
}

export async function unseal(secret: string, binding: string) {
  try {
    const data = Buffer.from(secret, 'base64')
    const cipher = createDecipheriv('aes-256-gcm', await wrappingKey(false), data.subarray(0, 12))
    cipher.setAAD(Buffer.from(binding))
    cipher.setAuthTag(data.subarray(12, 28))
    return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8')
  } catch {
    throw new Problem('Restore the server AI key file or enter a new provider key.', 503)
  }
}
