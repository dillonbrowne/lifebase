import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

export async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await delay(100)
  }
  throw Error('Valkey fixture did not become ready')
}

// Exercise the actual opt-in overlay on a disposable loopback port.
export async function withValkey(run) {
  const id = 'lb-valkey-' + randomBytes(6).toString('hex')
  const password = randomBytes(32).toString('hex')
  const docker = (...args) =>
    execFileSync('docker', args, {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        POSTGRES_PASSWORD: 'fixture',
        LIFEBASE_PASSWORD: 'fixture',
        LIFEBASE_CACHE_PASSWORD: password,
      },
    }).trim()
  const compose = (...args) =>
    docker(
      'compose',
      '--env-file',
      '/dev/null',
      '-p',
      id,
      '-f',
      'compose.yaml',
      '-f',
      'deploy/valkey.compose.yaml',
      ...args,
    )
  const { services } = JSON.parse(compose('config', '--format', 'json'))
  assert(!services.valkey.ports && !services.lifebase.depends_on.valkey)
  try {
    compose('run', '-d', '--no-deps', '--name', id, '-p', '127.0.0.1::6379', 'valkey')
    const address = docker('port', id, '6379')
    assert.match(address, /^127\.0\.0\.1:\d+$/)
    const endpoint = services.lifebase.environment.LIFEBASE_CACHE_URL.replace('valkey:6379', address)
    const cli = (...args) => docker('exec', id, 'valkey-cli', ...args)
    await until(() => cli('ping') === 'PONG')
    assert.match(docker('exec', id, 'env', '-u', 'VALKEYCLI_AUTH', 'valkey-cli', 'ping'), /NOAUTH/)
    await run({ endpoint, cli, pause: () => docker('pause', id), resume: () => docker('unpause', id) })
  } finally {
    docker('rm', '-fv', id)
    compose('down', '--remove-orphans')
  }
}
