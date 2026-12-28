import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { getRequestListener } from '@hono/node-server'
import postgres from 'postgres'
import { mailbox } from './recovery.mjs'

// One application per process: configuration and the connection pool are module scoped.
export async function isolated(run, options = {}) {
  const url = new URL(process.env.TEST_DATABASE_URL)
  assert(url.pathname.endsWith('_integration'))
  const admin = postgres(url.href, { max: 1 })
  const database = 'lifebase_ui_' + crypto.randomUUID().replaceAll('-', '')
  await admin`create database ${admin(database)}`
  url.pathname = '/' + database
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = `http://localhost:${server.address().port}`
  const mail = await mailbox()
  for (const name of Object.keys(process.env))
    if (name !== 'LIFEBASE_SECRETS_DIR' && (name.startsWith('LIFEBASE_') || name.startsWith('OPENAI_')))
      delete process.env[name]
  Object.assign(process.env, {
    DATABASE_URL: url.href,
    LIFEBASE_URL: origin,
    LIFEBASE_TEST_URL: origin,
    LIFEBASE_SAMPLE: 'true',
    LIFEBASE_UPDATE_CHECK: 'false',
    LIFEBASE_PASSWORD: 'initial-secret',
    LIFEBASE_PASSWORD_LOGIN: 'true',
    LIFEBASE_STORAGE: 'postgres',
    LIFEBASE_SMTP_URL: mail.url,
    ...options,
  })
  const { openControl, closeControl } = await import('../packages/db/cluster.ts')
  try {
    const bind = await openControl()
    const { migrate, rootDB } = await import('../packages/db/index.ts')
    const { default: app } = await import('../apps/api/app.ts')
    const { closeIdentity } = await import('../apps/api/identity.ts')
    try {
      await migrate()
      await bind()
      server.on('request', getRequestListener(app.fetch))
      await run({ origin, mail, sql: rootDB.$client })
    } finally {
      server.closeAllConnections()
      await closeIdentity()
      await rootDB.$client.end()
    }
  } finally {
    await closeControl()
    mail.close()
    server.close()
    await admin`drop database ${admin(database)}`
    await admin.end()
  }
}
