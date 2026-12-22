import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { wrappingKey } from '../db/secrets'
import { Problem } from '../core/service'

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
