# Lifebase client kit

The client kit contains the TypeScript SDK, module SDK, shared contracts, CLI and OpenAPI 3.1 document. All are licensed under AGPL-3.0-only. The kit does not contain a server or Studio.

## Try the standalone archive

Extract `lifebase-VERSION-client.tar.gz` from a verified release. Open the extracted directory with Node 26 and pnpm 10.33 available:

```sh
pnpm install --ignore-scripts
pnpm check
pnpm cli
```

This is a TypeScript source distribution. In the full repository use its normal frozen installation and the same CLI commands. To call your own server, set `LIFEBASE_URL` to its origin, without `/api/v1`. Provide a scoped key via `LIFEBASE_TOKEN` in the environment. Keep the key out of source files and command arguments.

```sh
pnpm cli objects
pnpm cli search "train tickets"
```

## Use the SDK

From a TypeScript script in the archive root:

```ts
import { Lifebase } from './packages/sdk'

const api = new Lifebase('http://127.0.0.1:4310/api/v1', process.env.LIFEBASE_TOKEN)
console.log(await api.search('train tickets'))
```

Run the script with `pnpm exec tsx`. For generated operation types see `packages/sdk/generated.d.ts`. To generate a client in another language use `openapi.json`. The browser-only account helpers are in `packages/sdk/accounts.ts`. Module authors can import `defineModule`, `object` and `property` from `packages/module-sdk` and inspect `packages/module-sdk/library.ts` for working examples.

## Compose a module

The post-RC2 client kit supports versioned, declarative recipes. This example uses the cooking timer outside the kitchen and gives the copy its own property key.

```ts
import { attachFeature, copyModule, object, planModule, registry } from './packages/module-sdk'

const base = object('Inspections', 'Inspection', 'Clipboard', '#336655')
const guide = attachFeature(base, 'steps', {}, undefined, 'Run inspection')
const module = copyModule(
  'Workshop',
  'workshop',
  [guide],
  {},
  {
    inspections: { steps: 'procedure' },
  },
)
console.log(registry.steps, planModule(module, []))
// With an authorized Lifebase client: await api.install(module)
```

Use `featureTypes` and `spec(type)` for required slots, optional mappings, options, multiplicity and destination roles. `attachFeature` accepts a slot-to-property map, creates missing required properties and validates the result. Use `extractComponent`, `insertComponent` and `updateComponent` for nested, versioned snapshots. `dependencies(definition, objects)` checks destination roles and reverse relations. `planModule` previews an installation against current definitions; the server validates the whole transaction again.

To upgrade, increment `package.revision` and bind every existing source to `{ target, from, fields }` using its installed revision and mappings. Leave new collections unbound. Keep old mapped properties and add optional ones. The installer preserves existing records, local settings and permission identities.
