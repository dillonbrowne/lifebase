import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { isolated } from './isolated.mjs'
import { library } from '../packages/module-sdk/library.ts'

const calls = []
const provider = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  calls.push({ path: req.url, body })
  res.setHeader('content-type', 'application/json')
  res.end(
    JSON.stringify(
      req.url.endsWith('/embeddings')
        ? { data: [{ embedding: [1, 2, 3] }] }
        : { choices: [{ message: { content: '{"text":"OK"}' } }] },
    ),
  )
})
provider.listen(0, '127.0.0.1')
await once(provider, 'listening')
const url = `http://127.0.0.1:${provider.address().port}/v1`
try {
  await isolated(
    async () => {
      const { installModule, save } = await import('../packages/core/service.ts')
      const { indexBatch, askAI } = await import('../packages/ai/index.ts')
      const { scoped, principal } = await import('../packages/db/index.ts')
      const asOwner = (fn) => scoped(principal(), fn)
      await asOwner(() => installModule(library.find((x) => x.id === 'finance').manifest))
      const secret = 'classified-' + crypto.randomUUID()
      const account = await asOwner(() =>
        save(
          {
            kind: 'accounts',
            title: 'Travel reserve',
            body: secret,
            data: { opening_balance: 'USD 123.45' },
          },
          'Fixture',
        ),
      )
      await asOwner(() =>
        save({ kind: 'notes', title: 'Travel notes', body: 'Public itinerary' }, 'Fixture'),
      )
      await asOwner(indexBatch)
      const embeddings = calls.filter((c) => c.path.endsWith('/embeddings'))
      assert.equal(embeddings.length, 1)
      assert.match(embeddings[0].body, /Public itinerary/)
      const before = calls.length
      await assert.rejects(
        asOwner(() => askAI('Travel', account.id)),
        /disabled for financial records/,
      )
      assert.equal(calls.length, before)
      const result = await asOwner(() => askAI('Travel'))
      assert.equal(result.text, 'OK')
      assert(!result.sources.some((x) => x.id === account.id))
      const chat = calls.find((c) => c.path.endsWith('/chat/completions'))
      assert.match(chat.body, /Public itinerary/)
      for (const { body } of calls)
        for (const forbidden of [secret, 'Travel reserve', 'USD 123.45', account.id])
          assert(!body.includes(forbidden))
      console.log(
        'External embedding and chat requests excluded account text, balances, identifiers and search excerpts',
      )
    },
    {
      LIFEBASE_SAMPLE: 'false',
      LIFEBASE_CHAT_PROVIDER: 'custom',
      LIFEBASE_CHAT_URL: url,
      LIFEBASE_CHAT_MODEL: 'chat-test',
      LIFEBASE_EMBED_PROVIDER: 'custom',
      LIFEBASE_EMBED_URL: url,
      LIFEBASE_EMBED_MODEL: 'embed-test',
      LIFEBASE_EMBED_DIMENSIONS: '3',
    },
  )
} finally {
  provider.closeAllConnections()
  provider.close()
}
