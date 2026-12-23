import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { isolated } from './isolated.mjs'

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
      const { save, installModule } = await import('../packages/core/service.ts')
      const { copyModule } = await import('../packages/module-sdk/index.ts')
      const { objects } = await import('../packages/core/seed.ts')
      const { indexBatch, askAI } = await import('../packages/ai/index.ts')
      const { scoped, principal } = await import('../packages/db/index.ts')
      const asOwner = (fn) => scoped(principal(), fn)
      const secret = 'classified-' + crypto.randomUUID()
      await asOwner(() =>
        installModule(
          copyModule(
            'Reserve',
            'reserve',
            [objects.get('accounts')],
            {},
            { accounts: { opening_balance: 'opening' } },
          ),
        ),
      )
      const independent = await asOwner(() =>
        save(
          {
            kind: 'reserve_accounts',
            title: 'Travel private',
            body: secret,
            data: { opening: 'USD 456.78' },
          },
          'Fixture',
        ),
      )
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
      await assert.rejects(
        asOwner(() => askAI('Travel', independent.id)),
        /disabled for financial records/,
      )
      assert.equal(calls.length, before)
      const result = await asOwner(() => askAI('Travel'))
      assert.equal(result.text, 'OK')
      assert(!result.sources.some((x) => x.id === account.id))
      const chat = calls.find((c) => c.path.endsWith('/chat/completions'))
      assert.match(chat.body, /Public itinerary/)
      for (const { body } of calls)
        for (const forbidden of [
          secret,
          'Travel reserve',
          'USD 123.45',
          account.id,
          'Travel private',
          'USD 456.78',
          independent.id,
        ])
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
