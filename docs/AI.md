# AI and search

## How search works

Search works offline. A versioned queue indexes changed records and overlapping text chunks in PostgreSQL. The bundled quantized `all-MiniLM-L6-v2` model produces 384-dimensional vectors locally. Its Apache-2.0 notices are in `node_modules/@ryanstark24/sfgraph-models/THIRD_PARTY_LICENSES`. Search combines substring matches, Postgres full text, trigram similarity and cosine distance. With no chat model, Ask AI retrieves excerpts and extracts checklist or `Todo:` lines. Generated answers and natural-language schema/view suggestions require a chat endpoint.

## Choose models

**Settings → AI & search** configures embeddings, chat and photos independently. For example, keep embeddings offline, use a low-cost model for chat and a stronger one for photos.

1. Choose **OpenRouter** under Embeddings or Chat. **Browse** searches the live, purpose-specific [embedding](https://openrouter.ai/api/v1/embeddings/models) or [chat](https://openrouter.ai/api/v1/models) catalog. You can also paste a model ID, e.g. `openai/text-embedding-3-small`.
2. Enter an [OpenRouter key](https://openrouter.ai/settings/keys) or set `OPENROUTER_API_KEY` on the server. To use a saved key for both purposes, save one first, then select **Use the saved … key** in the other. This copies the key; rotating one copy leaves the other unchanged.
3. Leave **Dimensions** empty for the model’s native size (1–16,000). Specify a smaller size only if the model supports the `dimensions` parameter. **Test connection** sends synthetic text and reports the returned size or verifies a JSON chat answer.
4. Save to activate. Saving also tests the remote model; a failed check leaves the current model active. Provider calls can incur charges. Embedding providers receive indexed page text and semantic queries. Chat providers receive the question, instructions, schemas and relevant pages when you ask, and an inventory or meal photo when you choose to read one, unless you set a separate photo model. Changing embedding provider, endpoint, model or size queues a rebuild. Text search remains available and semantic results include only compatible, current vectors. Chat changes do not rebuild the index.

### Use a separate model for photos

**Photos** reads [inventory photos](INVENTORY.md#fill-in-from-a-photo) and can [estimate ingredients from a meal photo](modules.md#track-macros). It starts as **Same as chat**. Choose a provider to use another model, or to read photos while chat is off. With OpenRouter, **Browse** lists only models that accept images. **Test connection** sends a small sample image and checks that the model can see it.

On the server, set `LIFEBASE_VISION_MODEL` to keep the chat provider and key but use a different model.

## Other providers

**OpenAI**, **Ollama** and **OpenAI-compatible** use the official OpenAI TypeScript SDK, as does OpenRouter inference. Supply a versioned base URL for custom services, not a full `/embeddings` or `/chat/completions` path. **Load models** uses `/models` where available; some services return all model types. For Ollama on the Docker host use `http://host.docker.internal:11434/v1` and an installed model. The bundled model uses a 384-dimensional HNSW index; other dimensions use exact cosine search.

## Saved settings and keys

Studio settings override the environment per purpose. **Use server defaults** deletes that override and its stored credential. **Built-in · offline** and **Off** explicitly disable external embeddings and chat respectively. **Same as chat** ignores a photo model set on the server. Saved keys are encrypted in PostgreSQL and excluded from portable exports. Back up `.lifebase/secrets/ai.key` (Compose `secrets` volume) separately from database backups, or re-enter provider keys after moving hosts. Server environment keys remain outside PostgreSQL.

## What providers can see

Provider settings apply to the workspace. The embedding worker indexes **all** its pages, including private pages; interactive search and chat only retrieve pages visible to the caller. Environment-based model settings and credentials apply to the original workspace. Other workspaces start with local embeddings and chat off.

## Provider API

Workspace owners and admins can use `GET /api/v1/ai/providers`, `POST /api/v1/ai/providers/models`, `POST /api/v1/ai/providers/test`, `PUT /api/v1/ai/providers`, and `DELETE /api/v1/ai/providers/{purpose}`. For example, with a server key, test `{"purpose":"embedding","provider":"openrouter","model":"openai/text-embedding-3-small"}`. Omit `apiKey` to retain a saved key for the same purpose, provider and endpoint. Read responses report `keySource`, never the key.

## Environment settings

See [optional server settings](CONFIGURATION.md#optional-server-settings) for the `LIFEBASE_CHAT_*`, `LIFEBASE_VISION_*` and `LIFEBASE_EMBED_*` variables.
