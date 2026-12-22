import { createHmac, pbkdf2, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(pbkdf2)
const rounds = 600_000

// Read-only compatibility for pre-upgrade sessions and deployment fences.
// Verify the original MAC without creating any new legacy bindings.
async function legacyMac(key: Buffer, message: string, stored: string) {
  if (!/^[a-f0-9]{64}$/.test(stored)) return false
  const verifier = await crypto.subtle.importKey(
    'raw',
    Uint8Array.from(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  return crypto.subtle.verify('HMAC', verifier, Buffer.from(stored, 'hex'), Buffer.from(message))
}

function equalBinding(stored: string, expected: string) {
  const bytes = Buffer.from(stored)
  return bytes.length === expected.length && timingSafeEqual(bytes, Buffer.from(expected))
}

export function bootstrapBindings(password: string, deploymentSecret: () => Promise<string>) {
  // The installation's random account secret is shared by replicas, never
  // stored with sessions. Derive once per process, not on each page request.
  const key = async (value: string) =>
    derive(
      JSON.stringify(value),
      `lifebase:bootstrap:v2:${await deploymentSecret()}`,
      rounds,
      32,
      'sha256',
    )
  let cached: Promise<Buffer> | undefined
  const configured = () =>
    (cached ??= key(password).catch((error: unknown) => {
      cached = undefined
      throw error
    }))
  async function issue(token: string) {
    return (
      'v2:' +
      createHmac('sha256', await configured())
        .update(token)
        .digest('hex')
    )
  }
  return {
    issue,
    async matches(input: string) {
      return timingSafeEqual(await configured(), await key(input))
    },
    async valid(token: string, stored: string) {
      if (!stored.startsWith('v2:')) return legacyMac(Buffer.from(token), password, stored)
      return equalBinding(stored, await issue(token))
    },
  }
}

export async function deploymentBinding(
  wrappingKey: Buffer,
  config: readonly [string, string, string],
  stored?: string,
) {
  const message = JSON.stringify(config)
  if (stored !== undefined && !stored.startsWith('v2:')) {
    // Keep the old fence intact so rolling upgrades can still start older pods.
    return (await legacyMac(wrappingKey, message, stored)) ? stored : undefined
  }
  const salt = Buffer.concat([Buffer.from('lifebase:cluster:v2:'), wrappingKey])
  const signature = 'v2:' + (await derive(message, salt, rounds, 32, 'sha256')).toString('hex')
  return stored === undefined || equalBinding(stored, signature) ? signature : undefined
}
