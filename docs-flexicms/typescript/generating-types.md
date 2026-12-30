# Generating Types

FlexiCMS can generate TypeScript interfaces from your `flexicms.config.ts`. The
generated file — `flexicms-types.ts` by default — describes every collection,
global, auth field and job schema, and connects them to the Local API so
`getFlexicms()` returns typed documents.

Generation is **pure**: it reads the configuration and writes a file. It never
connects to the database, creates schemas or calls an adapter.

## Quick start

```sh
# from the project root (where flexicms.config.ts lives)
flexicms generate:types
```

Add it as a script so types are refreshed whenever the config changes:

```json
{
  "scripts": {
    "generate:types": "flexicms generate:types"
  }
}
```

The command loads `flexicms.config.ts` (or `.js`) with the same loader as the
migration commands. Because the default export of that file already went
through `defineConfig()`, generation runs on the **effective, post-plugin
config**: any collection, global or field added by a plugin is typed without
extra setup.

## Configuration

```ts
import { defineConfig } from '@flexicms/core/flexi';

export default defineConfig({
  // …
  typescript: {
    declare: true,                       // default true
    outputFile: './flexicms-types.ts',   // default <cwd>/flexicms-types.ts
    schema: [({ jsonSchema }) => jsonSchema], // optional mutators
  },
});
```

- `declare` — emit the module augmentation that connects `GeneratedTypes` to
  the Local API (default `true`). With `declare: false` the file contains only
  portable interface declarations, with no import or `declare module` block;
  add the augmentation yourself in a `.d.ts` if you want typed Local API calls.
- `outputFile` — relative paths resolve from the current working directory.
- `schema` — an ordered list of mutators over the intermediate JSON schema.
  Each mutator receives `{ jsonSchema }` and returns the schema to keep. This
  is the extension point for plugins and for external `$ref`s.

CLI flags: `--output <file>` overrides `outputFile`, and `--no-declare`
overrides `declare: false`.

## Using the generated types

With `declare: true`, `flexicms-types.ts` augments the module where the shared
`GeneratedTypes` interface is declared:

```ts
import type { GeneratedTypesConfig as Config } from '@flexicms/core/flexi/types';

declare module '@flexicms/core/flexi/types' {
  interface GeneratedTypes extends Config {
    collections: Generated['collections'];
    globals: Generated['globals'];
    tasks: Generated['tasks'];
    workflows: Generated['workflows'];
  }
}
```

The target is `@flexicms/core/flexi/types` (D1): that is the module that
declares `GeneratedTypes` and the Local API reads it from. Augmenting the root
`@flexicms/core` barrel would create a different, unconnected interface.

The augmentation must be included in your TypeScript project — commit
`flexicms-types.ts` and keep it in `include`. Then slugs become typed:

```ts
import { getFlexicms } from '@flexicms/core/flexi';

const flexicms = getFlexicms();
const { docs } = await flexicms.find({ collection: 'posts' });
docs[0]?.title;          // typed from the `posts` fields
await flexicms.create({ collection: 'posts', data: { title: { en: 'Hello' } } });
```

Unknown slugs keep the old open `Record<string, unknown>` document shape, so
existing untyped code is unaffected.

### Typed `relationTo`

Because `flexicms-types.ts` registers every collection slug, `relationTo` on
`relationship` and `upload` fields is checked against those slugs at compile
time (Payload-style, without a language-service plugin):

```ts
{
  name: 'related_content',
  type: 'relationship',
  relationTo: ['posts', 'pages', 'caca'],
  // ^^^^^^^^^^ error TS2322: Type '("pages" | "posts" | "caca")[]' is not
  //            assignable to type 'CollectionSlug | CollectionSlug[]'.
  //              Type '"caca"' is not assignable to type 'CollectionSlug'.
}
```

The editor underlines `relationTo` while you type and the error message pinpoints
the invalid slug (`'caca'`); `tsc` fails the build. Runtime validation still
rejects unknown targets when the config is loaded. Regenerate types after
adding or renaming a collection; without the generated file in your
`tsconfig.json` (or with `declare: false`) the slug falls back to plain `string`.

## What is generated

- **Collections** — every field type (23 in total), plus `id`, `createdAt` and
  `updatedAt`. Auth collections include their injected `email`, `username`,
  `password`, `loginAttempts`, `lockUntil` (and verification/API-key fields
  when enabled). With `versions.drafts`, `_status` is added as
  `'draft' | 'published'`.
- **Globals** — one interface each, with the same field mapping.
- **Relationships** — `id | Doc`; `hasMany` produces an array. Polymorphic
  `relationTo` arrays produce a `{ relationTo, value }` envelope.
- **Layout fields** — `row`/`collapsible` and unnamed `group`s are flattened;
  `tabs` without `name` are flattened, named tabs become groups; `ui` fields
  emit nothing; `join` becomes an array of the related documents.
- **Selects/radios** — a literal union of the configured `options[].value`
  when options exist.
- **`json`/`richText`** — `unknown`; `code` → `string`; `point` → `[lng, lat]`.
- **Tasks/workflows** — see [Jobs](#tasks-and-workflows).

### Localization

FlexiCMS persists localized values as a JSON object keyed by locale code, so
the generated interface reflects that shape (a deliberate deviation from
Payload, which emits the flat value):

```ts
title: { en?: string; es?: string };
```

Reading through the Local API with an explicit `locale` still resolves the
value to the active locale at runtime; `locale: 'all'` returns the full map.

### `interfaceName`

Named structural fields are hoisted to a reusable top-level interface. The key
is accepted on `group`, `array`, `blocks`, `block` definitions and named
`tabs`:

```ts
{
  name: 'meta',
  type: 'group',
  interfaceName: 'SharedMeta',
  fields: [{ name: 'seo', type: 'text' }],
}
```

Duplicate names get a numeric suffix and a warning; generation never fails
because of a collision. Slugs are sanitized to PascalCase for default names.

## External `$ref`s

Mutators may reference JSON schema files relative to the process working
directory:

```ts
typescript: {
  schema: [
    ({ jsonSchema }) => {
      jsonSchema.definitions.Orders.properties.shipping = {
        $ref: './schemas/address.json',
      };
      return jsonSchema;
    },
  ],
}
```

The referenced file is resolved from `process.cwd()`, converted to a local
definition and inlined in the output. No absolute path is written to the
generated file.

## Plugins

There are two levels, neither requiring new infrastructure:

1. Collections, globals and fields added by a plugin are typed automatically
   because generation runs on the post-plugin config.
2. A plugin that needs its own non-collection types injects its own mutators
   into `config.typescript.schema` while transforming the config:

```ts
const myPlugin: FlexiCmsPlugin = (config) => ({
  ...config,
  typescript: {
    ...config.typescript,
    schema: [
      ...(config.typescript?.schema ?? []),
      ({ jsonSchema }) => {
        jsonSchema.definitions = jsonSchema.definitions ?? {};
        jsonSchema.definitions.SyncResult = {
          type: 'object',
          properties: { ok: { type: 'boolean' } },
          required: ['ok'],
        };
        return jsonSchema;
      },
    ],
  },
  collections: [...config.collections, /* … */],
});
```

Definitions added this way are emitted even when no collection references
them. Level 1 (a plugin adding a collection) is covered by
`test/typescript/generate-types.unit.spec.ts`.

## Tasks and workflows

Interfaces are derived from `inputSchema` / `outputSchema` (arrays of FlexiCMS
fields). The name comes from `interfaceName` when present, otherwise it is
`Task`/`Workflow` plus the PascalCase slug:

```ts
const sendEmail = defineTask({
  slug: 'send-email',
  interfaceName: 'SendEmailTask',
  inputSchema: [{ name: 'to', type: 'email', required: true }],
  outputSchema: [{ name: 'sent', type: 'checkbox', required: true }],
  handler: async ({ input }) => ({ output: { sent: true } }),
});
```

This emits `SendEmailTask` (input), `SendEmailTaskOutput` (output) and
`SendEmailTaskTypes` (the pair registered under `collections`-sibling map
`tasks['send-email']`). Workflows emit `…Input` and `…Types`. This closes the
`.d.ts` with `interfaceName` that task/workflow definitions had deferred.

## Reproducibility

The output is byte-for-byte deterministic: no timestamps, no absolute paths,
stable ordering and warnings printed separately. Running the command twice
against the same config produces no diff, so `flexicms-types.ts` is safe to
commit.

## Troubleshooting

- **`Unknown module '@flexicms/core/flexi/types'`** — the generated file must
  live in a project that has `@flexicms/core` installed, and be included by
  `tsconfig.json`.
- **A collection added by a plugin is missing** — check that the plugin is a
  plain `(config) => config` transformer passed in `plugins`, and regenerate.
- **Types look stale** — rerun `flexicms generate:types`; the file is never
  updated automatically at runtime.
- **Duplicate interface warning** — two slugs normalize to the same name; set
  an explicit `interfaceName` on the structural field or rename the collection.
