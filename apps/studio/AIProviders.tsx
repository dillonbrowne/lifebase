import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Database, ImageIcon, MessageSquare, Search } from 'lucide-react'
import { toast } from 'sonner'
import {
  aiProvider,
  endpoints,
  localModel,
  type Connection,
  type Profiles,
  type Purpose,
} from '../../packages/contracts/ai'
import {
  Button,
  Checkbox,
  Form,
  Input,
  Option,
  SearchPicker,
  Select,
  TextLink,
  confirmAction,
} from '../../packages/ui'
import { api, client } from './store'

const queryKey = ['aiProviders']
const kinds = {
  embedding: {
    label: 'Embedding',
    title: 'Embeddings',
    icon: Database,
    none: 'Built-in · offline',
    sees: 'This provider receives page text and search queries. Leave dimensions blank for the native size.',
  },
  chat: {
    label: 'Chat',
    title: 'Chat',
    icon: MessageSquare,
    none: 'Off',
    sees: 'This provider receives your question, instructions, schemas and matching pages when you ask.',
  },
  vision: {
    label: 'Photo',
    title: 'Photos',
    icon: ImageIcon,
    none: 'Same as chat',
    sees: 'This provider receives a photo when you ask AI to read it. The model must accept images. Testing sends a small sample image.',
  },
}
export function AIProviders() {
  const { data, error } = useQuery({ queryKey, queryFn: () => api.providers() })
  if (error) return <p role="alert">{error.message}</p>
  if (!data) return <small>Loading providers…</small>
  return (
    <>
      {(['embedding', 'chat', 'vision'] as const).map((purpose) => (
        <ProviderEditor key={JSON.stringify(data[purpose])} purpose={purpose} profiles={data} />
      ))}
    </>
  )
}

function ProviderEditor({ profiles, purpose }: { profiles: Profiles; purpose: Purpose }) {
  const current = profiles[purpose]
  const embedding = purpose === 'embedding'
  const vision = purpose === 'vision'
  const { label, title, icon: Icon, none, sees } = kinds[purpose]
  const other = purpose === 'chat' ? profiles.embedding : profiles.chat
  const initial: Connection = {
    purpose,
    provider: current.provider,
    model: current.model,
    url: current.url,
    dimensions: current.dimensions,
  }
  const [draft, set] = useState(initial)
  const [busy, working] = useState('')
  const [message, report] = useState('')
  const [error, fail] = useState('')
  const [models, list] = useState<{ id: string; title: string }[]>([])
  const { provider, model, url, dimensions } = draft
  const router = provider === 'openrouter'
  const remote = provider !== 'local'
  const custom = provider === 'custom' || provider === 'ollama'
  const same = provider === current.provider && url === current.url
  const saved = same && current.keySource === 'saved'
  const server =
    (same && current.keySource === 'server') ||
    (router && profiles.openRouterKey) ||
    (provider === 'openai' && profiles.openAIKey)
  const canCopy =
    other.keySource === 'saved' && other.provider === provider && other.url === url && !saved && !server
  const needsKey = remote && !custom && !server && !saved && !draft.copyKey
  const dirty =
    !same ||
    model !== current.model ||
    dimensions !== current.dimensions ||
    !!draft.apiKey ||
    !!draft.copyKey
  const catalog = useQuery({
    queryKey: ['openRouterModels', purpose],
    enabled: router,
    staleTime: 300000,
    queryFn: () => api.models({ purpose, provider: 'openrouter', url: '', model: '', dimensions: null }),
  })
  const options = router ? (catalog.data ?? []) : models
  function update(next: Connection, clear = false) {
    set(next)
    report('')
    fail('')
    if (clear) list([])
  }
  async function act(action: 'test' | 'save' | 'reset' | 'catalog') {
    fail('')
    report('')
    working(action)
    try {
      if (action === 'catalog') {
        const result = await api.models(draft)
        list(result)
        report(result.length ? 'Choose a model from Browse.' : 'No models listed. Enter a model ID.')
        return
      }
      if (action === 'test') {
        const { size } = await api.testProvider(draft)
        report(
          size
            ? `Connected · ${size.toLocaleString()} dimensions`
            : vision
              ? 'Connected · The model can read photos'
              : 'Connected · JSON response received',
        )
        return
      }
      const reset = action === 'reset'
      if (
        reset &&
        !(await confirmAction(
          'Use server defaults?',
          `This removes your saved ${label.toLowerCase()} settings and key. ${embedding ? 'A different embedding model will reindex your pages.' : ''}`,
          'Reset',
        ))
      )
        return
      if (
        !reset &&
        embedding &&
        remote &&
        (!same || model !== current.model || dimensions !== current.dimensions) &&
        !(await confirmAction(
          'Switch embedding model?',
          `Lifebase will send page text and search queries to ${url} for ${model}. Reindexing your workspace may incur provider charges.`,
          'Switch and reindex',
        ))
      )
        return
      const data = reset ? await api.resetProvider(purpose) : await api.saveProvider(draft)
      const next = data[purpose]
      update(
        {
          purpose,
          provider: next.provider,
          model: next.model,
          url: next.url,
          dimensions: next.dimensions,
        },
        true,
      )
      client.setQueryData(queryKey, data)
      await client.invalidateQueries({ queryKey: ['status'] })
      toast.success(`${label} settings ${reset ? 'reset' : 'saved'}`)
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Unable to connect.')
    } finally {
      working('')
    }
  }
  return (
    <Form
      className="providerEditor stack"
      aria-label={`${label} settings`}
      onSubmit={(e) => {
        e.preventDefault()
        if (dirty && !busy) void act('save')
      }}
    >
      <div className="providerHeader">
        <div>
          <h3 className="row">
            <Icon />
            {title}
          </h3>
          <small>
            {dirty && 'Active: '}
            {current.model ||
              (vision
                ? profiles.chat.model
                  ? `${profiles.chat.model} (chat model)`
                  : 'Off until you choose a chat or photo model'
                : 'Search and task extraction only')}
            {current.size ? ` · ${current.size.toLocaleString()} dimensions` : ''}
          </small>
        </div>
        <Select
          aria-label={`${label} provider`}
          value={provider}
          disabled={!!busy}
          onValueChange={(value) => {
            const next = aiProvider.parse(value)
            if (next === current.provider) return update(initial, true)
            update(
              {
                purpose,
                provider: next,
                model: next === 'local' && embedding ? localModel : '',
                url: endpoints[next],
                dimensions: null,
              },
              true,
            )
          }}
        >
          <Option value="local">{none}</Option>
          <Option value="openrouter">OpenRouter</Option>
          <Option value="openai">OpenAI</Option>
          <Option value="ollama">Ollama</Option>
          <Option value="custom">OpenAI-compatible</Option>
        </Select>
      </div>
      {remote && (
        <>
          {custom && (
            <label>
              Base URL
              <Input
                type="url"
                required
                disabled={!!busy}
                placeholder="https://example.com/v1"
                value={url}
                onChange={(e) =>
                  update({ ...draft, url: e.target.value, apiKey: undefined, copyKey: false }, true)
                }
              />
            </label>
          )}
          <div className="providerFields">
            <label>
              {label} model ID
              <Input
                required
                disabled={!!busy}
                value={model}
                autoComplete="off"
                placeholder={
                  router
                    ? embedding
                      ? 'openai/text-embedding-3-small'
                      : 'provider/model'
                    : 'Enter a model ID'
                }
                onChange={(e) => update({ ...draft, model: e.target.value })}
              />
            </label>
            {options.length ? (
              <SearchPicker
                label={`${label} models`}
                selected={[model]}
                items={options}
                onSelect={(model) => update({ ...draft, model })}
                trigger={
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!!busy}
                    aria-label={`Browse ${label.toLowerCase()} models`}
                  >
                    <Search /> Browse ({options.length})
                  </Button>
                }
              />
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={!!busy || catalog.isFetching}
                onClick={() => (router ? void catalog.refetch() : void act('catalog'))}
              >
                {catalog.isFetching || busy === 'catalog' ? 'Loading…' : 'Load models'}
              </Button>
            )}
          </div>
          {router && catalog.error && <small>Catalog unavailable. Enter a model ID or retry.</small>}
          <div className="providerFields">
            <label>
              {label} API key
              <Input
                type="password"
                required={needsKey}
                autoComplete="new-password"
                disabled={!!busy || !!draft.copyKey}
                placeholder={
                  saved
                    ? 'Saved · enter to replace'
                    : server
                      ? 'Using server key'
                      : custom
                        ? 'Optional'
                        : 'Enter API key'
                }
                value={draft.apiKey ?? ''}
                onChange={(e) => update({ ...draft, apiKey: e.target.value || undefined }, true)}
              />
            </label>
            {embedding && (
              <label>
                Dimensions
                <Input
                  type="number"
                  min={1}
                  max={16000}
                  step={1}
                  placeholder="Model default"
                  disabled={!!busy}
                  value={dimensions ?? ''}
                  onChange={(e) =>
                    update({ ...draft, dimensions: e.target.value ? Number(e.target.value) : null })
                  }
                />
              </label>
            )}
          </div>
          {canCopy && (
            <label className="row">
              <Checkbox
                disabled={!!busy}
                checked={!!draft.copyKey}
                onChange={(e) =>
                  update({ ...draft, copyKey: e.target.checked, apiKey: undefined }, true)
                }
              />
              Use the saved {other.purpose} key
            </label>
          )}
          <small>
            {router && (
              <>
                <TextLink href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">
                  Get an OpenRouter key
                </TextLink>
                {' · '}
              </>
            )}
            {sees}
          </small>
        </>
      )}
      {error && (
        <span className="formError" role="alert">
          {error}
        </span>
      )}
      {message && <small role="status">{message}</small>}
      {(remote || dirty || current.overridden) && (
        <div className="row wrap">
          {remote && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!!busy || !model.trim() || (needsKey && !draft.apiKey?.trim())}
              onClick={() => void act('test')}
            >
              {busy === 'test' ? 'Testing…' : 'Test connection'}
            </Button>
          )}
          {dirty && (
            <Button disabled={!!busy} size="sm">
              {busy === 'save' ? 'Checking…' : `Save ${label.toLowerCase()}${vision ? ' model' : ''}`}
            </Button>
          )}
          {dirty ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!!busy}
              onClick={() => update(initial, true)}
            >
              Cancel
            </Button>
          ) : (
            current.overridden && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!!busy}
                onClick={() => void act('reset')}
              >
                Use server defaults
              </Button>
            )
          )}
        </div>
      )}
    </Form>
  )
}
