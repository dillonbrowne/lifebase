import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { once, EventEmitter } from 'node:events'
import { createInterface } from 'node:readline'

// A disposable loopback mailbox for exercising Nodemailer and Better Auth's
// single-use reset link end to end, without contacting an external mail host.
export async function mailbox() {
  const messages = []
  const delivery = new EventEmitter()
  const server = createServer((socket) => {
    let body = null
    const reply = (line) => socket.write(line + '\r\n')
    reply('220 localhost ESMTP')
    createInterface({ input: socket, crlfDelay: Infinity }).on('line', (line) => {
      if (body !== null) {
        if (line !== '.') {
          body.push(line)
          return
        }
        messages.push(body.join('\n'))
        delivery.emit('message', messages.at(-1))
        body = null
        reply('250 accepted')
      } else if (line === 'DATA') {
        body = []
        reply('354 send message')
      } else if (line === 'QUIT') socket.end('221 closing\r\n')
      else reply('250 localhost')
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    url: `smtp://127.0.0.1:${server.address().port}`,
    close: () => server.close(),
    async link() {
      const [message] = await once(delivery, 'message', { signal: AbortSignal.timeout(15000) })
      const url = message
        .replace(/=\n/g, '')
        .replaceAll('=3D', '=')
        .match(/https?:\/\/[^\s]+\/sign-in[^\s]+/)?.[0]
      assert(url, 'Missing sign-in URL')
      return new URL(url)
    },
    async check(origin, client, user) {
      await client.call('/api/auth/request-password-reset', {
        email: user.email,
        redirectTo: origin + '/reset-password',
      })
      const message = messages.at(-1)?.replace(/=\n/g, '').replaceAll('=3D', '=')
      assert(message?.includes(user.email))
      const link = message.match(/https?:\/\/[^\s]+\/api\/auth\/reset-password\/[^\s]+/)?.[0]
      assert(link && new URL(link).origin === origin)
      const redirect = await client.call(link, undefined, 302)
      assert.equal(redirect.pathname, '/reset-password')
      const token = redirect.searchParams.get('token')
      assert(token)
      const newPassword = 'rotated-account-password'
      await client.call('/api/auth/reset-password', { token, newPassword })
      await client('workspace', undefined, 401)
      await client.call('/api/auth/reset-password', { token, newPassword }, 400)
      await client.call('/api/auth/sign-in/email', { email: user.email, password: newPassword })
      await client('workspace')
      console.log('SMTP delivery, password reset, session invalidation and single-use links passed')
    },
  }
}
