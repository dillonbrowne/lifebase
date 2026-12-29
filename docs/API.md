# API, CLI and MCP

A running server provides its reference at `/api/docs` and the OpenAPI contract at `/api/v1/openapi.json`.

## Workspace preferences and invitations

With a browser session, `PATCH /api/v1/settings` accepts `{"desktopMode":"user"}` or `{"desktopMode":"studio"}`. This preference belongs to the current account and workspace. Mobile clients switch temporarily without sending this patch.

The installation owner in the original workspace can send `{"action":"personal","user":"local","enabled":false,"sharedName":"Household"}` to `POST /api/v1/collaboration`. For a member use their principal ID and omit `sharedName`. Set `enabled` to `true` to restore private access. Use `sharedOnly: true` on an `invite` command for new shared-only accounts. `POST /api/v1/account/join` accepts `{"token":"…"}` with a matching signed-in account, including one with no active workspace. See [account setup](ACCOUNTS.md#use-shared-workspaces-only).

## API keys

In **Settings → API**, choose a profile or custom permissions, interfaces, expiry and limits. Copy the secret at creation and send `Authorization: Bearer lb_…`. Each grant is bound to its issuing workspace. Current member, profile and client access are checked against the original ceiling. Reductions take effect immediately; increasing a profile alone does not upgrade an existing key. Replace permissions explicitly to expand a grant. Rotation invalidates the old secret; suspension is reversible. Studio uses HTTP-only session cookies. Manage your sessions under **Settings → Security**.

Example body for a signed-in `POST /api/v1/keys` request:

```json
{
  "label": "Note titles",
  "scope": "custom",
  "permissions": {
    "interfaces": ["rest", "mcp"],
    "policy": {
      "objects": [
        {"kind":"notes","allow":["records.read","search.read"],"readFields":["$title"]}
      ]
    }
  }
}
```

## Delegated collaboration

Custom REST keys can use `GET /api/v1/collaboration/{id}` to read permitted discussion or sharing information for a visible page. `POST` to the same path to act on that page. For example, `{"action":"comment","body":"Ready for review","mentions":[],"assigned":null}` needs `comments.create` and comment access to the page. Reading the thread needs `comments.read` separately. Managing grants, creating guest links, moving a page and transferring ownership each require their own capability, sufficient page access and full property visibility. Restricted grants cannot share descendants. Personal reminders and workspace membership management require a session.

## Connect an MCP client

For a walkthrough with example sharing choices, see [What am I sharing?](PERMISSIONS.md#what-am-i-sharing). For Claude, copy the URL from **Settings → Connected apps → Claude**. In Claude, go to **Settings → Connectors → Add custom connector**, name it Lifebase, paste the public HTTPS URL and select **Connect**. Sign in to Lifebase and review the requested permissions.

Copy the URL in **Settings → Connected apps**. An unauthenticated `POST /api/v1/mcp` challenges clients with `/.well-known/oauth-protected-resource/api/v1/mcp`. The issuer is `<LIFEBASE_URL>/api/auth`; metadata is at `/.well-known/oauth-authorization-server/api/auth`. Use a public HTTPS Client ID Metadata Document or RFC 7591 `POST /api/auth/oauth2/register`. Set `LIFEBASE_MCP_DCR=false` to require authenticated registration. The signed-in instance owner can pre-register a native client at `POST /api/auth/oauth2/create-client`, for example:

```json
{"client_name":"Desktop","application_type":"native","redirect_uris":["http://127.0.0.1:35100/callback"],"token_endpoint_auth_method":"none","grant_types":["authorization_code","refresh_token"],"response_types":["code"],"scope":"records:read search:read offline_access"}
```

Use authorization code with PKCE S256 and the full MCP URL as `resource` on authorization, exchange and refresh. Consent limits scopes and can narrow access to a primary space or specific object types. Deleting a space invalidates connections restricted to that space. Each client has one active workspace grant per account. `offline_access` enables rotating refresh tokens. Access tokens expire after ten minutes and are accepted only at MCP. Revoke tokens at `/api/auth/oauth2/revoke` or disconnect an application in Studio to remove consent and invalidate its access.

Consent requires an effective grant. Collections and offline access start unchecked. Requests with no permitted actions, including renewal alone, are rejected. Reconsent replaces the grant binding, so neither older access tokens nor tokens obtained via an older refresh grant can use the replacement.

### Connect ChatGPT

1. Set `LIFEBASE_URL` to the public HTTPS origin of your instance. In **Settings → Connected apps**, copy the full URL ending in `/api/v1/mcp`.
2. Add a remote MCP app in ChatGPT with that URL and **OAuth**. Choose **Client ID Metadata Document (CIMD)** when offered. Lifebase discovers the HTTPS client document and supports both public clients and signed `private_key_jwt` assertions. **Dynamic Client Registration (DCR)** is also available by default. If `LIFEBASE_MCP_DCR=false`, use CIMD for a new connection without registration credentials.
3. Sign in to Lifebase, check the workspace and choose both the requested scopes and the collections and fields the app can access. For read-only search, use `records:read` and `search:read` with read and search permission on the selected collections. Add `objects:read` and schema read permission to discover their fields.
4. Check the tools ChatGPT discovers. If a tool is missing, check the requested scopes, object permissions and enabled modules. Reconnect to approve additional access, then refresh the tool list.

`tools/list` includes a title, input help, OAuth scopes and ChatGPT progress messages for each permitted tool. Its `readOnlyHint`, `destructiveHint`, `idempotentHint` and `openWorldHint` describe the possible effects of a call. Lifebase checks permissions again when running the tool.

| Tools | Effect | OAuth scopes |
| --- | --- | --- |
| `list_objects` | Read collection definitions | `objects:read` |
| `get_record`, `query_records` | Read records | `records:read` |
| `search_records` | Search records | `records:read`, `search:read` |
| `resolve_codex` | Read approved coding standards | `records:read`, `objects:read` |
| `create_record` | Add a record | `records:create` |
| `run_module` | Create a run, list, workout log or schedule | `records:read`, `objects:read`, `records:create` |
| `update_record` | Can overwrite record content | `records:read`, `records:update` |
| `archive_record` | Move a record to Trash without general edit access | `records:read`, `records:delete` or `records:archive` |
| `define_object` | Can replace a collection definition | `objects:write` |

`records:write` covers create and update. Changing `trashed` also needs `records:delete` or `records:archive` and the corresponding object permission. `schema:read` and `schema:write` are aliases for the object scopes. If a call needs another OAuth scope, the tool error includes `mcp/www_authenticate` for relinking. A workspace permission denial alone does not trigger a new OAuth prompt.

## Optional MCP Code Mode

Set both `COMPOSE_PROFILES=code` and `LIFEBASE_SANDBOX=/run/lifebase/code.sock` in `.env`, then run `docker compose up -d --build --wait`. The runner uses a fresh QuickJS WASM context per execution, a read-only root filesystem, no network and a private Unix socket. The API holds credentials and performs database operations. For local development, run `LIFEBASE_SANDBOX="$PWD/.lifebase/code.sock" node apps/sandbox/runner.mjs` and start the API with the same socket setting.

Grant `mcp.code` and the `code` interface; OAuth clients also require the `mcp:code` scope. Keep `mcp` enabled if the client needs classic tools too. The read-only `search` tool lists permitted methods with their `changes` flag and annotations; `{"name":"records.query"}` also returns the exact input schema. `execute` is marked read-only only when all permitted methods are read-only, and potentially destructive if any method can overwrite or remove data. Example `execute` code with `records.read` on notes:

```js
async () => {
  const notes = await lifebase.records.query({ kind: 'notes', filters: [], sort: '', desc: false, limit: 10 })
  return notes.map(({ id, title }) => ({ id, title }))
}
```

Await every call. Limits per execution: 10 seconds, 64 MiB guest memory, 50 method calls, 256 KiB output, 2 MiB per host response and 8 MiB of total host responses. The API permits three concurrent executions per credential. Failed calls, cancellation and grant changes roll back the execution. Use `changes.stage` for approval: the reviewer applies frozen input, never generated JavaScript.

## Collection recipes

Starting in RC3, `GET /api/v1/objects` returns each permitted definition with an optional `recipe` containing a version, feature instances, presentation settings and reusable components. `module` describes installation history. Use the [client kit](../packages/sdk/README.md#compose-a-module) to build a recipe. Send definitions to `POST /api/v1/objects` or a complete manifest to `POST /api/v1/modules`. An explicit empty feature list means no features. Older definitions without a recipe use their original defaults.

Pass the collection slug as `kind` to `/daily`, `/inventory/items`, `/inventory/barcode`, `/codex/resolve`, `/import/feed`, `/email` and `/notion`. For `/inventory/photo` pass it in the query string. In `/modules/run` supply the source record ID, source version, action, title and the instance ID as `feature` when more than one instance handles that action. The configured destination determines where the result is saved. In a create-task automation, `destination` identifies the collection with task completion. Existing rules default to Tasks.

For [macro tracking](modules.md#track-macros), `POST /nutrition/photo?kind=food_log` accepts a JPEG, PNG or WebP multipart `file` up to 5 MiB. Use the actual collection slug. The request needs editor access, `ai.ask`, full field visibility, schema and record read access, and permission to create records and write the title and mapped ingredients. Financial collections are excluded. Strip image metadata before sending. To bind a request to the displayed provider, pass `visionRevision` from `/status` in the query or as the third SDK argument to `readMealPhoto(file, kind, visionRevision)`. A changed destination returns 409 before forwarding the image.

The response is a draft of up to 50 ingredients, for example `{"rows":[{"ingredient":"Yogurt","grams":150,"protein":10,"carbs":4,"fat":2}]}`. Photo nutrients are grams per 100 g. Review before writing the nutrition property through the normal records API. Studio adds `estimated: true` to photo suggestions. Manual entries use the same format without AI and can include `serving` (reference weight in grams, default 100) and `calories` (kcal for that serving). All three macros refer to that same serving. `grams` is always the amount eaten.

REST, SDK, MCP and Code Mode use the same permission checks for checklist runs, shopping lists and approved standards. An installation grants no new access. The server checks the source, target, versions and mappings when executing. A disabled or ambiguous destination requires an explicit enabled choice.

## Reference

- **Scalar:** Sign in to Studio, then open [the local API reference](http://127.0.0.1:4310/api/docs). The UI and OpenAPI 3.1 contract at `/api/v1/openapi.json` are served locally. `pnpm api:generate` writes `openapi.json` and regenerates `packages/sdk/generated.d.ts`. `pnpm sdk:check` checks Hono route coverage, validates the document and detects client drift. `createLifebaseClient({baseUrl, token})` exposes the generated `openapi-fetch` client; `Lifebase` adds runtime validation and convenience methods.
- **Workspace selection:** `GET /api/v1/collaboration` lists the signed-in account's memberships and active tenant. Switch with `POST /api/v1/collaboration` and `{"action":"switch","tenant":"<workspace UUID>"}`. On later requests echo the workspace response's `X-Lifebase-Workspace` and `X-Lifebase-Principal` headers so a session change returns 409 instead of applying an edit in another workspace. The Studio SDK sets both automatically. Bearer keys and MCP grants remain bound to the issuing workspace.
- **Sharing:** inspect `GET /api/v1/collaboration/{id}` for effective level and grant paths. In a browser session, `POST` to the same path with `{"action":"grant","targets":["user:<principal ID>","group:<group UUID>"],"level":"comment","children":false,"expires":null}`. Revoke with `{"action":"revoke","id":"<grant UUID>"}`. A recipient with additional access paths retains the highest remaining level, capped by workspace role.
- **Household workflows:** use session-only `POST /api/v1/account/invitation` to preview a matching invitation and `POST /api/v1/account/shared-record` to create and grant access atomically. `POST /api/v1/collaboration` supports `requestCollection`, `fulfill` and `acknowledge`.
- **App access:** `POST /api/v1/account/consent` returns lightweight choices. `POST /api/v1/account/preview` returns up to 50 visible titles per page or checks a `selected` list of up to 200 IDs. Approval accepts `limits.recordIds` (1–200 IDs) and `limits.until` (UTC timestamp). Use `GET /api/v1/account/connections/{id}` with the connection binding in its workspace to inspect effective access. The `pauseConnection` and `reduceConnection` collaboration commands require the same account, workspace and binding. Include `binding` with `disconnect` to reject a stale request if the connection has been replaced.
- Discover writable property types with `GET /api/v1/objects/{slug}/schema`. Page through `GET /api/v1/records?kind=tasks&limit=50` using the `next` ID as `after`. Use `POST /api/v1/query` for filtered results. Computed filtering and sorting require at most 5,000 candidate records.
- Send an `Idempotency-Key` on `POST /api/v1/records` for retry-safe creation within 24 hours. `POST /api/v1/records/bulk` accepts an array of `{id,patch}`. Send `POST /api/v1/daily` with `{"date":"2026-12-20"}` to get or create a journal entry. Preview multipart `files` at `/api/v1/import/archive?mode=preview` before choosing `merge` or `replace`.
- Errors include `error.code`, `message`, field `details` and `requestId`. Set `LIFEBASE_LOG_REQUESTS=true` for structured request timing logs. Settings → AI & search shows indexing backlog, failures and reindex controls.
- MCP: streamable HTTP `POST /api/v1/mcp`. Discovery exposes `list_objects`, `get_record`, `query_records`, `search_records` plus write/schema tools according to scope.
- Each OpenAPI operation includes `x-lifebase` capability, effect and interface metadata. `tool` and `method` identify classic MCP and Code Mode mappings where available. Administrative operations remain session-only.
- Record updates accept `version` for conflict detection. Omitted properties are preserved; `data`, `links` and `tags` each replace the supplied collection. Write Markdown with `body` to regenerate the rich document on the next edit. Studio loads an initial workspace snapshot, then checks `/api/v1/workspace/changes?since=<ETag UUID>` every five seconds while visible. This returns changed records, including trash. A `reset` requests a fresh snapshot after schema or settings changes, imports or a gap over 100 changes. The snapshot endpoint also accepts `If-None-Match`.
- Connect a mail forwarder with `POST /api/v1/email` using a write token and JSON `{ "from": "name@example.com", "subject": "Notes", "text": "...", "messageId": "unique-id" }`. Messages are deduplicated and added to Inbox.

## Command line

```sh
export LIFEBASE_URL=http://127.0.0.1:4310
export LIFEBASE_TOKEN=lb_...
pnpm cli objects
pnpm cli create '{"kind":"notes","title":"Garden plan","body":"Plant basil in March."}'
pnpm cli search 'herbs'
```

`pnpm cli ask 'What am I growing?'` is available on a local owner instance without `LIFEBASE_TOKEN`. A scoped token can retrieve matching context with `search` instead.
