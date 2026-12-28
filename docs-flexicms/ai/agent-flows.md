# Agent flows (AI assistant)

The built-in Admin assistant tools include a reliable conversational flow
layer on top of `contentTools` (spec `specs/ai/agent-flows/`): reference-aware
descriptions, structural preflight, safe upserts, explicit batches, a change
signal for the host form, lock safety and additive guided-flow instructions.

All tools call the Local API with `overrideAccess: false`, the runtime `user`
and `req`, and return safe errors without stacks, paths or secrets.

## Reference-aware `content_describe`

`content_describe` accepts `collection` or `global` (mutually exclusive,
validated against the `contentTools` scope) and returns metadata only for that
object; without parameters it keeps returning the full catalog.

- `join` fields are visible as read-only metadata
  `{ name, type: 'join', join: { collection, on, maxDepth? }, hint }`. They
  never include document values and remain non-writable in `data`.
- Field `description`, collection `useAsTitle` and `admin.tree`
  (`parentField`/`field`/`sortField`) are included when configured.
- `relationship`/`upload` fields carry a hint that their values are document
  IDs resolvable with `content_find`.

## Preflight: `content_validate`

`content_validate({ collection, id?, data, draft?, locale? })` validates a
draft document without persisting it and returns:

```json
{ "valid": false, "missing": ["title"], "invalid": [], "hints": ["..."] }
```

- Without `id` it checks a complete create payload; with `id` it checks the
  partial update exactly like the Local API update: only the fields present in
  `data` are validated (other required fields already stored, including empty
  required fields of an incomplete draft, are not re-flagged), after verifying
  the document exists (latest draft by default with Drafts).
- V1 validation is **structural**: required fields, types, `select`/`radio`
  options, `hasMany` cardinality and existence of relationship IDs via the
  Local API with access control. Business hooks and custom field validators
  are **not** executed here; they still run on `content_create`/`update`.
- `hints` includes target `useAsTitle` + `content_find` guidance per relation
  field and a `draft: true` suggestion when Drafts is enabled.
- No approval is required because it never writes; it is available with the
  read tools.

## Safe upsert: `content_findOrCreate`

`content_findOrCreate({ collection, match: { field, value }, data, draft?,
locale? })` requires explicit approval (`needsApproval: true`):

- Exactly one match → `{ created: false, doc }` without modifying it.
- No match → creates `data` and returns `{ created: true, doc }`.
- Several matches → fails safely listing the candidates and refuses to choose.

`match.field` must be a real data field; prefer unique fields (`slug`, `name`,
`sku`). `toModelOutput` is compact `{ created, id }`.

## Change signal `flexicms-changed` and host refresh

Every effective write tool (`content_create`, `content_update`,
`content_updateGlobal`, `content_delete`, `content_findOrCreate` on create and
all batch tools) marks its collection/global in the per-request runtime. The
chat handler emits a custom transient UI message stream data part before
`finish`:

```json
{ "type": "data-flexicms-changed", "data": { "collections": ["tags"], "globals": [] } }
```

`createFlexiChat` forwards custom data parts via `onData`. `AdminChat` uses
`planChangedRefresh`:

- View does not reference an affected collection/global → ignored.
- Current document/list/global affected and form is clean → in-place refresh
  without reloading the page or cutting the chat stream: collection lists call
  their own `load()` through `admin-list-bridge`, and an open document/global
  form re-fetches its document data (`DocForm.refreshDocument`) only when it is
  clean. Full page reload is only a fallback when no in-place bridge is mounted.
- Only relationship/upload/join options reference an affected collection →
  reloads those options/join rows without touching the draft.
- Form has unsaved changes → toast with a **Reload** action; the draft is never
  overwritten automatically.

`admin_refresh_form` is an optional client tool
(`adminTools.refreshForm: true`, default `false`). It reloads relationship/join
options of the open form, is announced only when a form bridge is mounted and
is a safe no-op without a form.

## Locks

Write tools pass `overrideLock: false` to the Local API (updates, global
updates and deletes). A live lock held by another user returns HTTP 423 to the
model; the current user's own lock never blocks (existing
`enforceDocumentLock` semantics).

## Explicit batches

Batch tools take explicit documents or IDs (never `where` filters), require a
single approval for the whole batch and are exposed with the same opt-in flags
as their single counterparts (`write: true`; `delete: true` additionally for
`content_deleteMany`):

| Tool | Input |
| --- | --- |
| `content_createMany` | `{ collection, docs: data[] (1–25), draft?, locale? }` |
| `content_updateMany` | `{ collection, updates: [{ id, data }] (1–25), draft?, status?, locale?, autosave? }` |
| `content_deleteMany` | `{ collection, ids: (string\|number)[] (1–25) }` |

- `status` (`'published'` / `'draft'`) publishes the latest draft snapshot of
  each listed document or unpublishes it (Drafts-enabled collections/globals
  only); `data` may be empty when only changing status. Publishing resolves the
  latest draft snapshot so pending draft fields are not lost.

- `MAX_BATCH_DOCS` (exported from `@flexicms/ai` and `@flexicms/ai/server`)
  is **25**; each document's `data` has the same shape validation as the
  single-document tool.
- Execution runs in a transactional window shared through `req.transactionID`
  (spec `specs/database/transactions/`): if any item fails, everything rolls
  back. If the adapter has no transaction support, execution degrades to
  stop-on-first-error and returns the partial results plus
  `failed: { index, error }` (safe message).
- The shared helper is exported as `runBatchWrite` from
  `@flexicms/ai/server` so project recipes (`specs/ecommerce/ai-product-flows/`)
  reuse the same loop/transaction/reporting semantics.
- Approval cards render a compact per-document summary (title/key fields, not
  raw JSON). The same `summarizeApprovalInput` helper summarizes app-level
  tools: the product recipes have specific summaries (variant type/options,
  product/selections, product/categories/flags) and any other project tool gets
  a readable generic input summary. Default compact table widgets are
  registered in `@flexicms/ai-ui` (`content_createMany`, `content_updateMany`,
  `content_deleteMany`) with `toModelOutput` `{ created: n, ids }` /
  `{ updated: n }` / `{ deleted: n, ids }` (plus `failed` when degraded).

```ts
import { runBatchWrite } from '@flexicms/ai/server';

const outcome = await runBatchWrite({
  flexicms,
  req,
  items,
  run: async (item, index, txReq) =>
    flexicms.update({ collection: 'tags', id: item.id, data: item.data, req: txReq }),
});
```

## Guided-flow instructions

`contentTools.flowInstructions` (default `true`) adds additive instructions to
the Admin chat handler when `content_*` tools are active. They encode the
principles (a)–(f):

- (a) validate with `content_validate` and ask about missing/ambiguous data
  before writing;
- (b) resolve relations with `content_find` and propose candidates; never
  invent IDs; call `content_describe({ collection })` before using
  `select`/`where`/`sort` and never assume fields of a related/joined
  collection belong to the parent (e.g. a variant's `sku` is only on
  `variants`);
- (c) for `admin.tree` hierarchies include the full chain of ancestors;
- (d) with Drafts enabled, reads default to the latest version (latest
  draft/autosave snapshot; never pass `draft: false` unless the user explicitly
  asks for published content), create as draft by default, and
  publish/unpublish existing documents with
  `content_update`/`content_updateMany` and `status: 'published' | 'draft'`
  when the user asks (requires approval), or suggest publishing from the form;
- (e) joins are written by creating documents in the target collection with
  the `on` field pointing to the parent;
- (f) for collections with `trash: true`, use `content_findTrash` to list
  documents in trash and `content_count` to read both `totalDocs` and
  `trashedDocs`; never filter by `deletedAt`. Restore with `content_restore` /
  `content_restoreMany`, permanently delete with `permanent: true` on
  `content_delete`/`content_deleteMany`, and empty the trash with
  `content_emptyTrash` (normal delete moves to trash when trash is enabled).

The literal text is tunable through the eval iteration protocol; project
`instructions` are preserved (additive composition). Jobs/server agents never
receive these chat instructions, while `contentTools` remain available. Set
`contentTools: { flowInstructions: false }` to disable them.

## Iteration protocol

Run the deterministic eval suite after changes:

```bash
pnpm --filter flexicms-test-suite exec vitest run --project unit ai/evals/
```

Scenarios activate automatically when their required tool/capability exists
(`tool:content_validate`, `data-part:flexicms-changed`, …). Register findings
with transcripts in `specs/ai/evals/qa-log.md` following the a/b/c loop
(instructions text → tool fix → dated spec amendment); see
[evals](evals.md) for the harness and live/browser procedures.
