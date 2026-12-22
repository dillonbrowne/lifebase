// Stage only the client surface, then test the extracted deliverable
// outside the checkout, where imports cannot fall back to application code.
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:http'
import { once } from 'node:events'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  lstatSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import manifest from '../package.json' with { type: 'json' }

const tmp = mkdtempSync(join(tmpdir(), 'lb-client-'))
const name = `lifebase-${manifest.version}-client`
const root = join(tmp, name)
const archive = resolve('dist/release', `${name}.tar.gz`)
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const write = (file: string, data: unknown) =>
  writeFileSync(join(root, file), JSON.stringify(data, null, 2) + '\n')
const copy = (file: string, to = file) => {
  assert(lstatSync(file).isFile(), `Not a regular source file: ${file}`)
  mkdirSync(dirname(join(root, to)), { recursive: true })
  copyFileSync(file, join(root, to))
}
const versions = (names: string[]) =>
  Object.fromEntries(
    names.map((dep) => {
      const version: unknown = read(`node_modules/${dep}/package.json`).version
      assert(typeof version === 'string' && version.length > 0, `Missing version of ${dep}`)
      return [dep, version]
    }),
  )
try {
  const spec = read('openapi.json')
  assert.equal(spec.info.version, manifest.version)
  assert.equal(manifest.license, 'AGPL-3.0-only')
  assert.equal(spec.info.license.name, manifest.license)
  copy('LICENSE')
  copy('packages/sdk/NOTICE')
  copy('openapi.json')
  copy('apps/cli.ts')
  copy('packages/sdk/README.md', 'README.md')
  for (const pkg of ['contracts', 'module-sdk', 'sdk']) {
    const dir = `packages/${pkg}`
    assert.equal(read(`${dir}/package.json`).license, manifest.license)
    const tracked = execFileSync('git', ['ls-files', '-z', '--', dir], { encoding: 'utf8' }).split('\0')
    for (const file of tracked) {
      if (file.endsWith('.ts') || file === `${dir}/package.json`) copy(file)
    }
  }
  const dependencies = versions([
    'zod',
    'openapi-fetch',
    'better-auth',
    '@better-auth/passkey',
    '@better-auth/oauth-provider',
  ])
  const devDependencies = versions(['tsx', 'typescript', '@types/node'])
  write('package.json', {
    name: '@lifebase/client-kit',
    version: manifest.version,
    license: manifest.license,
    private: true,
    type: 'module',
    packageManager: manifest.packageManager,
    scripts: { check: 'tsc --noEmit', cli: 'tsx apps/cli.ts' },
    dependencies,
    devDependencies,
  })
  write('tsconfig.json', {
    compilerOptions: {
      strict: true,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      skipLibCheck: true,
      module: 'ESNext',
      moduleResolution: 'Bundler',
      target: 'ES2023',
      types: ['node'],
      noEmit: true,
    },
  })
  mkdirSync(dirname(archive), { recursive: true })
  execFileSync('tar', ['-czf', archive, '-C', tmp, name], {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  })
  rmSync(root, { recursive: true })
  execFileSync('tar', ['-xzf', archive, '-C', tmp])
  // Use only declared direct dependencies from the frozen CI installation.
  for (const dep of Object.keys({ ...dependencies, ...devDependencies })) {
    const dest = join(root, 'node_modules', dep)
    mkdirSync(dirname(dest), { recursive: true })
    symlinkSync(resolve('node_modules', dep), dest, 'dir')
  }
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit'], {
    cwd: root,
    stdio: 'inherit',
  })
  const requests: Array<[string | undefined, string | undefined, string | undefined]> = []
  const server = createServer((req, res) => {
    requests.push([req.method, req.url, req.headers.authorization])
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('[]')
  })
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    assert(address && typeof address !== 'string')
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--import', 'tsx', 'apps/cli.ts', 'objects'],
      {
        cwd: root,
        timeout: 15000,
        env: {
          PATH: process.env['PATH'],
          LIFEBASE_URL: `http://127.0.0.1:${address.port}/`,
          LIFEBASE_TOKEN: 'fixture',
        },
      },
    )
    assert.deepEqual(JSON.parse(stdout), [])
    assert.deepEqual(requests, [['GET', '/api/v1/objects', 'Bearer fixture']])
  } finally {
    server.close()
  }
  console.log(`Verified standalone ${manifest.license} client kit: ${name}`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
