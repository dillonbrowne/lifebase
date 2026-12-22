import assert from 'node:assert/strict'

// Check every path component, including when an archive adds a versioned prefix.
const privateNames = [
  /^\._/,
  /^\.env(?:\.|$)/i,
  /\.(?:env|pem|key|crt|p12|pfx|mobileconfig|dump)$/i,
  /^(?:secrets?|(?:.*-)?values\.local|custom-values)\.ya?ml$/i,
  /^(?:\.lifebase|backups|secrets|\.git|node_modules|test-results)$/i,
  /^(?:lifebase-\d{4}-\d{2}-\d{2}T|\.pending-)/i,
]

export function checkPaths(files: string[]) {
  for (const path of files) {
    assert(!/^(?:\/|[A-Za-z]:)|[\\\r\n]/.test(path), `Invalid distribution path: ${path}`)
    for (const part of path.split('/')) {
      if (part === '.env.example') continue
      assert(
        part !== '..' && !privateNames.some((pattern) => pattern.test(part)),
        `Private distribution path: ${path}`,
      )
    }
  }
}

export const sensitiveFixtures = [
  '.env',
  '.env.production',
  'lifebase.env',
  'cluster.env',
  'server.pem',
  'server.key',
  'server.crt',
  'client.p12',
  'client.pfx',
  'sync.mobileconfig',
  'workspace.dump',
  'secrets/accounts.key',
  'secret.yaml',
  'secrets.yml',
  'values.local.yaml',
  'custom-values.yaml',
  'backups/manifest.json',
  '.pending-123/manifest.json',
  '.lifebase/files/blob',
  'lifebase-2026-12-21T12-34-56-000Z/manifest.json',
  'lifebase-2026-12-21T12-34-56-000Z/' + 'a'.repeat(64),
]
