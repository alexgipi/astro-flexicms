# AI product flows (recipes de variantes y categorías)

The template's Admin assistant ships with app-level ecommerce recipes
(`specs/ecommerce/ai-product-flows/`) that turn multi-document catalog work
into deterministic tools with **one approval per call**. They are not part of
the CMS core: they live in `templates/basic/src/ai/tools/` and are registered
in `assistants.admin.tools`.

```ts
// templates/basic/flexicms.config.ts
import { productTools } from './src/ai/tools';

aiPlugin({
  assistants: {
    admin: {
      model,
      contentTools: { read: true, write: true, delete: true, collections: ['products', 'variants', /* ... */] },
      tools: { weather: weatherTool, ...productTools },
      toolWidgets: {
        generateProductVariants: {
          component: '/src/ai/widgets/ProductVariantsWidget.svelte',
        },
      },
    },
  },
});
```

All recipes call the Local API with `overrideAccess: false`, the runtime
`user` and `req`, reuse the shared `runBatchWrite` helper from
`@flexicms/ai/server` (`specs/ai/agent-flows/` R6.6) and mark the affected
collections so the Admin form refreshes in place through `flexicms-changed`
(without reloading the page or cutting the chat stream). Their approval cards
show a readable summary of the input (type/options, product/selections,
product/categories/flags) instead of raw JSON; any other app-level tool gets a
generic readable input summary.

## Recipes

### `ensureVariantType` — idempotent type + options

Input: `{ name, label?, options: [{ label, value? }] }` (1–25 options, one
approval). Finds the type by normalized `name`; reuses existing options inside
that type by `value` (case-insensitive `valueKey`, V8) and creates only the
missing ones. `value` defaults to the lowercased `label` (e.g. `S` → `s`). Duplicate values in the request fail
safely as ambiguous. Returns
`{ variantType: { id, name }, created, options: [{ id, label, value, created }] }`.

### `generateProductVariants` — cartesian product

Input: `{ product, selections: { [variantTypeId]: [variantOptionId...] } }`
(one approval). Pre-validates V7: the product exists with `enableVariants:
true`, `selections` covers exactly the product's variant types, each list is
non-empty and every option belongs to its type. Computes the cartesian product
server-side (cap `MAX_COMBINATIONS = 256`; a larger request fails with a clear
message) and skips combinations that already exist by hidden `combinationKey`
(V8), reporting them as `skipped`.

New variants are created as **drafts** with `product` and `options` only
(decision **D1**, option 2: the template configures permissive Drafts, so the
user completes each `sku` when publishing). `title` is never sent — the server
hook recomputes it on every write (V9). Output:
`{ created, skipped, variants: [{ id, title }] }`.

### `setProductCategories` — ancestor-aware assignment

Input: `{ product, categories: [id...], includeAncestors?: true, append?: false }`
(1–25 IDs, one approval). Resolves every category's ancestor chain through
`product_categories.parent` up to the root with cycle protection; with
`includeAncestors` (default true) the result is leaf + ancestors. `append`
defaults to false (replace); `append: true` unions with the existing
categories. With Drafts enabled the update targets the latest draft version so
the Admin form sees it without publishing. Returns `{ product, categories }`.

## Conversational script (instructions)

The template instructions (`templates/basic/src/ai/product-flow-instructions.ts`)
describe the assistant's product flow:

- propose existing `variantTypes` (with `content_find`) and contextual ideas
  for the product (fabric, print, color...);
- ask for options with examples ("Ej.: Algodón, Sintética; S, M, L, XL") and
  confirm the selection before `generateProductVariants`;
- create/update the variable product with `enableVariants: true` and
  `variantTypes` (draft by default when Drafts is enabled);
- assign categories as a tree with `setProductCategories`, asking about
  ambiguous assignments (e.g. hombre/mujer);
- distinguish "sin existencias" (the variant exists with `inventory: 0`:
  update `inventory`; if the user explicitly asks to delete it, delete with
  `content_delete` after approval — the template enables `contentTools.delete:
  true` for this) from "nunca existió" (report it and delete nothing), and
  confirm before deleting an existing variant;
- call write tools directly when the user already gave enough data: the
  approval card is the confirmation, no extra plain-text confirmation.

The literal wording is tuned through the eval iteration protocol
([evals](evals.md)) without changing these principles.

## Testing and iteration

- Contract tests: `test/ai/ai-product-flows.unit.spec.ts` (idempotency, V7/V8
  pre-validation, cartesian cap, rollback, D1, `title` never sent, ancestor
  cycles, append/replace, one approval per call, changed collections).
- Golden flows live: `test/ai/evals/scenarios/product-golden.scenario.ts` with
  `fixture: 'template'` (template collections and hooks) and the recipe tools;
  run `pnpm eval:ai` (opt-in `AI_GATEWAY_API_KEY`, Vercel AI Gateway) and read
  the transcripts in `test/ai/evals/transcripts/`.
- Browser QA: follow `specs/ai/evals/qa-checklist.md` (F6 golden flows) and log
  findings in `specs/ai/evals/qa-log.md`.
