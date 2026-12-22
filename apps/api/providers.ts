import { z } from '@hono/zod-openapi'
import { aiConnection, aiModels, aiProfiles, aiProbe, aiPurpose } from '../../packages/contracts/ai'
import { catalog, connect, persist, profiles } from '../../packages/ai/providers'
import { app, base, route, body, ok } from './http'

const path = `${base}/ai/providers`
app.openapi(
  route('aiProviders', 'Intelligence', 'Get active AI providers without secrets', 'owner', {
    method: 'get',
    path,
    responses: ok(aiProfiles),
  }),
  async (c) => c.json(await profiles(), 200),
)
app.openapi(
  route('aiModels', 'Intelligence', 'Browse provider models for embedding, chat or photos', 'owner', {
    method: 'post',
    path: `${path}/models`,
    request: body(aiConnection),
    responses: ok(aiModels),
  }),
  async (c) => c.json(await catalog(c.req.valid('json')), 200),
)
app.openapi(
  route('testAIProvider', 'Intelligence', 'Probe a model with synthetic input', 'owner', {
    method: 'post',
    path: `${path}/test`,
    request: body(aiConnection),
    responses: ok(aiProbe),
  }),
  async (c) => c.json(await connect(c.req.valid('json'), false), 200),
)
app.openapi(
  route(
    'saveAIProvider',
    'Intelligence',
    'Validate and activate one model; changed embeddings reindex automatically',
    'owner',
    {
      method: 'put',
      path,
      request: body(aiConnection),
      responses: ok(aiProfiles),
    },
  ),
  async (c) => {
    await connect(c.req.valid('json'), true)
    return c.json(await profiles(), 200)
  },
)
app.openapi(
  route('resetAIProvider', 'Intelligence', 'Remove one override and use server defaults', 'owner', {
    method: 'delete',
    path: `${path}/{purpose}`,
    request: { params: z.object({ purpose: aiPurpose }) },
    responses: ok(aiProfiles),
  }),
  async (c) => {
    await persist(c.req.valid('param').purpose)
    return c.json(await profiles(), 200)
  },
)
