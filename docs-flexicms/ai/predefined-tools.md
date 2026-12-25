# Predefined tools (AI assistant)

The Admin AI assistant ships with reusable built-in tools so projects do not
have to reimplement generic CMS capabilities. There are two predefined blocks:

- **`contentTools`** — server tools backed by the FlexiCMS Local API
  (`content_*`). They work in the Admin chat, in server jobs and in any future
  assistant with a Local API runtime.
- **`adminTools`** — browser **client tools** for the Admin UI (`admin_*`).
  They read or update the local draft of the open form, read the current view
  context, navigate inside the Admin, or open the configured preview. They
  never persist to the database.

Project business tools stay in `tools` (weather, Stripe, CRM, etc.). Built-in
names `content_*` and `admin_*` are reserved: defining one of them in `tools`
is a configuration error.

## Quick start

`assistants.admin` enables the safe defaults automatically: read-only
`content_*` tools and the safe `admin_*` tools are active when the Admin host
supports the client bridge. No configuration or `importMap` entry is needed
for the default widgets.

```ts
import { aiPlugin } from '@flexicms/plugin-ai';

aiPlugin({
  assistants: {
    admin: {
      model,
      instructions: 'You are the internal FlexiCMS assistant.',
      tools: { weather: weatherTool },
      toolWidgets: {
        weather: {
          component: '/src/ai/widgets/WeatherWidget.svelte',
          responseInstructions:
            'Reply naturally with the requested cities (for example: "Here is the weather for Barcelona, Girona and Madrid"). Do not mention widgets or interfaces and do not invent data you cannot see.',
        },
      },
    },
  },
});
```

## `contentTools`

```ts
interface ContentToolsOptions {
  read?: boolean;                       // default true
  write?: boolean;                      // default false (requires approval)
  delete?: boolean;                     // default false (requires write: true)
  collections?: true | '*' | string[];  // default '*'
  globals?: true | '*' | string[];      // default '*'
  flowInstructions?: boolean;           // default true (guided-flow instructions)
}
```

- Omitting `contentTools` uses `{ read: true, write: false, delete: false,
  collections: '*', globals: '*', flowInstructions: true }`.
- `contentTools: false` disables every `content_*` tool.
- `collections`/`globals` limit both reads and writes. `[]` means none;
  `true`/`'*'` means all configured collections/globals. Unknown slugs and
  invalid shapes fail in `aiPlugin` with a `[flexicms:ai]` error.
- `delete: true` without `write: true` is a configuration error.

### Read tools (default)

| Tool | Contract |
| --- | --- |
| `content_describe` | Lists allowed collections/globals and compact field metadata (name, type, `required`, `localized`, options, `relationTo`, blocks and block fields). Omits `hidden` fields and fields without `access.read`. |
| `content_find` | Lists documents of an allowed collection: `collection`, `where?`, `sort?`, `limit?` (default 10, max 25), `page?`, `depth?` (0–2, default 0), `select?`, `locale?`, `fallbackLocale?`, `draft?`. With Drafts enabled `draft` defaults to `true` (latest version, including unpublished draft/autosave changes); pass `draft: false` only to read published content explicitly. `where`/`sort`/`select` only accept real non-hidden fields (errors list available fields; call `content_describe` first). Values of `limit`/`depth` above the maximum are clamped server-side (so a model asking for `limit: 100` still succeeds with 25). |
| `content_findByID` | Reads one document by `collection` + `id`, with `depth?`, `select?`, `locale?`, `fallbackLocale?`, `draft?` (default `true` with Drafts). Returns the document or `null`. |
| `content_findGlobal` | Reads an allowed global by `slug`, with `depth?`, `select?`, `locale?`, `fallbackLocale?`, `draft?` (default `true` with Drafts). |
| `content_count` | Counts documents of an allowed collection with `where?`, `locale?`, `fallbackLocale?`; returns `{ totalDocs }`. |
| `content_findDistinct` | Distinct values of a real data field: `collection`, `field`, `where?`, `limit?` (default 10, max 25, clamped server-side), `locale?`, `fallbackLocale?`. |
| `content_validate` | Structural preflight without writing: `collection`, `id?`, `data`, `draft?`, `locale?`; returns `{ valid, missing, invalid, hints }` (no approval). See [agent flows](agent-flows.md). |

All content tools call the Local API with `overrideAccess: false`, the runtime
`user` and `req`. Access control, hooks and validations always run. `draft:
true` is accepted only when Drafts is enabled for that collection/global. For
Drafts-enabled collections/globals, read tools default to `draft: true` so the
assistant always searches and reads the most recent version (including drafts
changed in the Admin); only an explicit `draft: false` reads the published row.

### Write and delete tools (opt-in)

Enabled with `write: true`, and `delete: true` additionally for delete:

| Tool | Contract |
| --- | --- |
| `content_create` | `collection`, `data`, `draft?`, `locale?`. Requires `create` access. |
| `content_update` | `collection`, `id`, `data`, `draft?`, `status?` (`'published'` publishes the latest draft snapshot; `'draft'` unpublishes; Drafts only), `locale?`, `autosave?` (only if autosave is enabled). Requires `update` access. |
| `content_updateGlobal` | `slug`, `data`, `draft?`, `status?` (`'published'`/`'draft'`), `locale?`, `autosave?`. Requires `update` access. |
| `content_delete` | `collection`, `id`. Requires `delete` access. Deletion is by `id` only (no bulk `where` in V1). |
| `content_findOrCreate` | `collection`, `match: { field, value }`, `data`, `draft?`, `locale?`. Single approval; hit returns existing doc untouched, miss creates, multiple candidates fail safely. |
| `content_createMany` | `collection`, `docs: data[]` (1–25), `draft?`, `locale?`. Single approval; transactional all-or-nothing; no `where`. |
| `content_updateMany` | `collection`, `updates: [{ id, data }]` (1–25), `draft?`, `status?` (`'published'` publishes all listed drafts; `'draft'` unpublishes), `locale?`, `autosave?`. Single approval; transactional all-or-nothing; no `where`. |
| `content_deleteMany` | `collection`, `ids: []` (1–25). Requires `delete: true`; single approval; transactional all-or-nothing; no `where`. |

Every write/delete tool has AI SDK `needsApproval: true`. The model cannot
execute it until the user approves the tool call in the chat UI. Denied calls
are not executed and the model receives the denial. Errors from validation,
access or not-found are returned as safe tool errors (no stack, paths or
secrets).

## `adminTools`

```ts
interface AdminToolsOptions {
  readFormFields?: boolean;   // admin_read_form_fields
  setFormFields?: boolean;    // admin_set_form_fields
  readViewContext?: boolean;  // admin_read_view_context
  navigate?: boolean;         // admin_navigate
  openPreview?: boolean;      // admin_open_preview
  refreshForm?: boolean;      // admin_refresh_form (default false)
}
```

Defaults are `true` for the Admin assistant when the host supports the client
bridge, except `refreshForm` which is opt-in (`false`). `adminTools: false`
disables all of them; an object overrides only the given keys. `adminTools` is
only valid for `assistants.admin`; using it in `assistants.site` is a
configuration error.

A tool is announced to the model only when the Admin host sends the required
context/bridge (`formMounted`, view context, navigation context, preview URL).
If there is no bridge, the tool is not offered.

| Tool | Contract |
| --- | --- |
| `admin_read_form_fields` | `{ paths: string[] }` (1–10 exact paths). Returns field metadata and the current unsaved draft value. Read-only. |
| `admin_set_form_fields` | `{ changes: [{ path, value }] }` (1–20 changes). Updates the local draft only; never saves or publishes. |
| `admin_read_view_context` | Returns collection/global/document, list vs edit mode, locale, filters/sort, and unsaved-changes flag. Read-only. |
| `admin_navigate` | Navigates to a collection list, a document or a global inside the Admin. Blocks/asks confirmation when the current form has unsaved changes. |
| `admin_open_preview` | Opens the configured `admin.preview` / Live Preview URL for the current document. Fails safely if no preview is available. |
| `admin_refresh_form` | Reloads relationship/join options of the open form after content changed; never overwrites the draft and is a safe no-op without a mounted form. |

`admin_*` tools are executed in the browser (`onToolCall`/`addToolOutput`).
The server only validates context flags, announces the definitions and carries
the tool cycle. The Admin chat descriptor announces `capabilities` (`clientTools`,
`adminContext`) so hosts without support simply don't announce `admin_*`
tools and keep `contentTools`/`tools`.

## Default widgets and instructions

Default widgets for `content_*` tools live in `@flexicms/ai-ui`
(`DEFAULT_TOOL_WIDGETS`) and are enabled automatically when the matching
built-in tool is enabled. They are SSR-safe, use `--fc-chat-*` tokens and are
not serialized in `admin.chat` nor resolved through `importMap`.

Default response instructions live in `@flexicms/ai`
(`PREDEFINED_TOOL_WIDGETS` / `DEFAULT_WIDGET_RESPONSE_INSTRUCTIONS`), one
specific instruction per tool. They assume the default `modelOutput: 'full'`
and guide the model to use the data to reason/answer without reproducing the
whole table/list shown in the widget, replying naturally and without
mentioning a widget, UI or tool internals (for example "Here is the weather
for..."). `admin_*` tools have no default widget.

### Overriding widgets: `toolWidgets`

The instructions field for the model's final response is named
**`responseInstructions`** (not `instructions`). The old `instructions` key
inside `toolWidgets` is rejected with a migration error asking for
`responseInstructions`. `responseInstructions` only affects the system prompt;
it never changes tool data.

```ts
toolWidgets: {
  // Custom project tool: component is required.
  weather: {
    component: '/src/ai/widgets/WeatherWidget.svelte',
    responseInstructions: 'After the widget, add one short sentence.',
    modelOutput: 'full', // or 'confirmation'
  },
  // Built-in with a default widget: only these overrides are needed.
  content_find: {
    responseInstructions: 'Mention only the most relevant title.',
  },
  content_count: '/src/CustomCountWidget.svelte',
  content_delete: false, // disable widget → generic chip
}
```

Precedence and shapes:

- Built-in with default widget: `{ component?, responseInstructions?,
  modelOutput? }` or string shorthand. `component` is optional; only
  `responseInstructions`/`modelOutput` keeps the default widget. A string or
  `{ component }` replaces only the component and keeps the default
  instruction/modelOutput. `false` disables the default widget (generic chip,
  no widget instruction/confirmation).
- Custom tool (no default widget): `component` is required; `responseInstructions`
  defaults to the generic widget instruction; `modelOutput` defaults to `'full'`.
- A `toolWidgets` key must match a project tool, an enabled built-in tool or a
  default widget name of an enabled built-in. A key for a disabled built-in is
  an explicit configuration error.
- Custom component overrides travel in the descriptor (`admin.chat.toolWidgets`)
  and are resolved through `importMap`. If a path is missing in `importMap`, a
  warning is logged and the built-in default widget (or generic chip for custom
  tools) is used. `responseInstructions` and `modelOutput` are server-side and
  never serialized in `admin.chat`.
- Disabled default widgets travel in the backward-compatible
  `admin.chat.disabledToolWidgets: string[]`.

### `modelOutput`: `'full'` vs `'confirmation'`

`modelOutput` is independent from `responseInstructions`:

- **`'full'` (default)**: no representation override is added. If the tool
  defines its own `toModelOutput`, the model receives that result; otherwise it
  receives the original output. The widget always receives the original output.
- **`'confirmation'`**: only in the chat with UI and with an active widget, the
  result the model sees is replaced by the widget's compact confirmation text
  (built from the tool name and the widget instruction), and the tool's own
  `toModelOutput` is ignored on that path. The model receives **no data** and
  the hard output contract (sent both in the tool result and in the system
  prompt) tells it to answer only with a short, natural, generic acknowledgement
  in the user's language (optionally naming only entities from the user's
  message), varying the wording instead of repeating a fixed template, and
  never with numbers, measurements, temperatures, conditions, statuses or any
  result detail. The contract is placed after any custom `responseInstructions`
  and must win over conflicting instructions. If the answer should mention real
  values (for example "Here is the weather for Barcelona: 21 °C and sunny"),
  use `'full'` (the default) so the model receives the tool output.
  `toolWidgets: false` disables the confirmation but **does not disable the
  tool's own `toModelOutput`**. `toolWidgets: false` disables the confirmation but **does
  not disable the tool's own `toModelOutput`**.

### Precedence with `tool.toModelOutput`

| Context | `tool.toModelOutput` | Widget `modelOutput` | Model receives | UI/widget receives |
| --- | --- | --- | --- | --- |
| No widget / `toolWidgets: false` | absent | N/A | Original output | Original output (chip) |
| No widget / `toolWidgets: false` | exists | N/A | `tool.toModelOutput` result | Original output |
| Widget active (default or override) | absent | `'full'` (default) | Original output | Original output |
| Widget active | exists | `'full'` (default) | `tool.toModelOutput` result | Original output |
| Widget active | absent | `'confirmation'` | Widget confirmation + instruction | Original output |
| Widget active | exists | `'confirmation'` | Widget confirmation (ignores `toModelOutput`) | Original output |
| Jobs / server / `resolveFlexiTools` without UI layer | exists | N/A | `tool.toModelOutput` result | N/A / original tool output |
| Jobs / server without UI layer | absent | N/A | Original output | N/A |

## Jobs and server usage

`content_*` tools are independent from Svelte and the Admin chat. Use the
exported factories from `@flexicms/ai/server` with `createFlexiAgent` or
`resolveFlexiTools` and a `runtime`:

```ts
import { createFlexiAgent, createContentTools } from '@flexicms/ai/server';

const tools = createContentTools({
  config: flexicms.config,
  options: { read: true, collections: ['posts'] },
});

const agent = createFlexiAgent({
  model,
  tools,
  instructions: 'Summarize posts.',
  runtime: { flexicms, user, req, source: 'job' },
});
```

Without UI there are no widgets, no default/custom widget instructions and no
`modelOutput: 'confirmation'` override, but the tool's own `toModelOutput` (or
its original output if it has none) is always respected. `admin_*` tools do not
exist outside the Admin UI bridge.

## Disabling everything / combining with project tools

- `contentTools: false` — disable all `content_*` tools.
- `adminTools: false` — disable all `admin_*` client tools.
- `toolWidgets.<tool>: false` — disable a default widget (keep generic chip).
- Project `tools` are composed with the enabled built-ins in a single ToolSet;
  duplicate built-in names in `tools` are a configuration error.
