# Field AI

Field AI adds AI actions directly to Admin fields. It shares the Admin
assistant model (`assistants.admin.model`) and provides a review-first workflow:
an action never edits the document directly; its result is shown as a proposal
with **Accept** / **Discard**.

Related specs: `specs/ai/field-ai/` and `specs/ai/richtext-editing/`.

## Configuration

### Global defaults (`fieldAi`)

```ts
import { aiPlugin } from '@flexicms/plugin-ai';

aiPlugin({
  assistants: {
    admin: { model },
  },
  fieldAi: {
    enabled: true,
    instructions: 'Use a friendly, concise tone.',
    actions: {
      // Disable a built-in or override its instructions/model/tools.
      shorten: false,
      rewrite: { instructions: 'Rewrite with a professional tone.' },
      // Global custom action (available on fields with AI active).
      summarize: {
        label: { en: 'Summarize', es: 'Resumir' },
        description: 'Summarize the field content.',
        scopes: ['field'],
        prompt: 'Summarize the content of {{field}}. Return only the summary.',
      },
    },
    tools: { lookup: lookupTool },
  },
});
```

`fieldAi: false` disables Field AI for the whole project. `fieldAi` does **not**
accept `context`: context is configured per field. Unknown keys, malformed
actions, reserved ids and missing models fail in `aiPlugin` with a
`[flexicms:ai]` error.

Model precedence: `field.ai.model` → action model → `fieldAi.model` →
`assistants.admin.model`.

### Per field (`ai`)

```ts
{
  name: 'title',
  type: 'text',
  ai: {
    enabled: true,
    instructions: 'Keep headlines under 60 characters.',
    actions: {
      shorten: false,
      seoTitle: {
        label: { en: 'Suggest SEO title', es: 'Sugerir título SEO' },
        scopes: ['field'],
        input: [
          {
            name: 'keywords',
            type: 'text',
            label: { en: 'Keywords', es: 'Palabras clave' },
            required: true,
          },
        ],
        prompt: 'Suggest an SEO title for {{field}} using {{input}}.',
      },
    },
    context: (args) => ({
      relatedTitle: args.document.seo?.title,
      sibling: args.siblingData?.slug,
    }),
  },
}
```

- `ai: false` or `ai.enabled: false` disables the field.
- Without any `fieldAi` global config, a field with `ai` as an object opts in
  with the default built-ins for its type.
- With `fieldAi` enabled, `text`, `textarea` and `richText` fields get the
  built-ins by default; other field types only show actions they declare
  (or global custom actions when the field opts in).

## Built-in actions

| Id | Label (en / es) | Scopes | Types | Input |
| --- | --- | --- | --- | --- |
| `rewrite` | Rewrite / Reescribir | field, selection, node, document | text, textarea, richText | — |
| `improve` | Improve / Mejorar redacción | field, selection, node, document | text, textarea, richText | — |
| `shorten` | Shorten / Acortar | field, selection, node, document | text, textarea, richText | — |
| `expand` | Expand / Ampliar | field, selection, node, document | text, textarea, richText | — |
| `proofread` | Proofread / Corregir | field, selection, node, document | text, textarea, richText | — |
| `translate` | Translate / Traducir | field, selection, node, document | text, textarea, richText | `locale` (content locales) |
| `continue` | Continue writing / Continuar escribiendo | selection, node | richText | — |
| `ask` | Ask AI… / Pedir a la IA… | field, selection, node, document | text, textarea, richText | `prompt` (required) |

Non-richText fields only support the `field` scope. Overrides accept
`enabled`, `label`, `description`, `instructions` (replaces the default
prompt), `model` and `tools`. Custom actions declare either `prompt` (streamed
through the model) or `run(ctx)` (server-side, returns a complete result).
Prompt templates support `{{selection}}`, `{{node}}`, `{{document}}`,
`{{field}}`, `{{locale}}`, `{{input}}` and `{{context}}`; values are inserted
as escaped data blocks, never as system instructions.

## Context

Automatic context is built per field type and includes the field metadata and
value (`text`/`textarea`), the editor selection/outline/markdown (`richText`),
resolved block config plus simplified values without `_key`/internal props
(`blocks`), row fields plus rows with ids (`array`), nested fields plus value
(`group`/`row`/`tabs`), options/value (`select`/`radio`), ids and labels from
the draft (`relationship`/`upload`), and compact values for the rest.

`field.ai.context` can be `false`, a function, or `{ mode: 'extend' | 'replace',
build }`. Resolvers run server-side only and receive `field`, `value`,
`siblingData`, `document`, `config`, `autoContext`, `locale`, `mode`,
`fieldPath`, collection/global, `runtime` (`flexicms`, `req`, `user`) and the
snapshot. The result is normalized to safe JSON, truncated to
`AI_FIELD_AI_LIMITS.maxContextChars` (8000) and injected into the prompt as
delimited data.

## Endpoint

`aiPlugin` registers `POST /api/admin/ai/field` when at least one field has
available actions. It requires an Admin session (401 without one), validates
the body and limits, resolves the field/action against the server-side compiled
config, and validates declared inputs. It never accepts models, prompts or
tools from the client.

Request:

```json
{
  "target": { "collection": "pages", "docId": "p1", "locale": "en" },
  "fieldPath": "title",
  "actionId": "rewrite",
  "mode": "field",
  "snapshot": {
    "revision": "fi-12345678",
    "fieldValue": "Hello",
    "selectionText": "...",
    "nodeRef": "1",
    "outline": [],
    "markdown": "...",
    "document": {},
    "siblingData": {},
    "id": "p1",
    "formMode": "edit"
  },
  "input": { "locale": "es" }
}
```

Prompt/built-in actions stream Server-Sent Events with `delta`,
`result` (`FieldAiActionResult`) and `error` events; `run` actions return JSON
`{ result }`. Closing the request aborts the generation. Errors are sanitized.
Limits live in `AI_FIELD_AI_LIMITS` (`maxInputChars` 2000,
`maxSelectionChars` 20000, `maxSnapshotChars` 50000, `maxContextChars` 8000,
`maxOutputChars` 20000, `maxSteps` 5, `maxActionsPerField` 30).

## Admin UI

- Non-richText fields show an AI icon at the end of the label line (outside
  `components.Label`, so custom labels keep it). It opens a menu of actions; an
  action with declared inputs opens a popover with fields and **Generate**.
- States: `input`, `running` (spinner + cancel), `review` (before/after
  preview + Accept/Discard), `message`, `error`. Escape and click outside
  close/cancel; focus returns to the trigger.
- Accept checks the field revision captured when the action started. If the
  user edited the field meanwhile, the proposal becomes stale/conflict and is
  not applied. Accepted values are normalized/validated for the field type
  (richText Markdown/documents included) and written to the local draft through
  the `DocForm` bridge without saving or publishing. `blocks`/`array` rows keep
  their ids.
- Localized fields write the active locale or the requested locale draft.
- UI strings are available in `en`, `es`, `ca` and `fr`.

## RichText inline integration

For `richText` fields the descriptor (`FormFieldMeta.ai`) feeds the editor
instead of the header icon (`specs/ai/richtext-editing/` R5):

- text selection → quick actions in the bubble menu, with a “more” menu;
  selecting several top-level nodes creates a single `replace_nodes`
  operation that rewrites the whole selected range (not just the first node);
- toolbar → an **AI actions** trigger inside the toolbar with document and
  node-scope actions (the drag handle has no AI button: only drag and `+`);
- inline proposals and chat proposals preserve the source content language
  unless the user explicitly asks to translate or write in another language;
  the chat language/UI language never changes the content language by itself;
- floating menus and popovers use floating-ui (`computePosition` + `autoUpdate`)
  anchored to the trigger or selection, close on outside click and `Escape`,
  and follow scrolling; bubble buttons keep editor focus on `mousedown` so a
  single click runs the action;
- inputs open a popover (**Generate**) with focus on the first field; streaming
  deltas are shown as an inline green preview card next to the target without
  mutating the document, and the final result becomes an inline red/green diff
  in the editor (Antes/Después) with its own **Accept** / **Discard** controls
  (the same proposal model as `admin_richtext_propose`, without a review bar
  above the editor); accepting or discarding one operation keeps the remaining
  operations pending and remaps their refs to the new revision;
- an active proposal blocks new inline generations (nothing is overwritten);
- “Open in chat” opens the Admin chat with the active editor selection/node as
  context.
