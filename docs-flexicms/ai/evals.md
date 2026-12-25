# Assistant AI evals (harness)

The AI assistant has a dedicated evaluation harness (spec
`specs/ai/evals/`). It does not implement assistant features — it measures
them. Two complementary levels plus a browser QA procedure and an iteration
protocol:

| Level | What it runs | Where | When |
| --- | --- | --- | --- |
| **Deterministic** (R1) | Scripted scenarios with the AI SDK mock model (`MockLanguageModelV4` from `ai/test`) driving the **real** chat handler and tools against an in-memory FlexiCMS instance | `test/ai/evals/deterministic.unit.spec.ts` (vitest project `unit`) | Always — central suite, no network, no API key |
| **Live** (R2) | The same scenario data with the **real** assistant model served by Vercel AI Gateway (the one configured in `templates/basic`: `deepseek/deepseek-v4.1-flash-1214`), in-process against a memory-adapter FlexiCMS instance by default (or a disposable PostgreSQL database per scenario with `EVAL_DATABASE_URL`) — no dev server | `test/ai/evals/live/live.eval.spec.ts` (vitest project `eval`) | Opt-in: `pnpm eval:ai` with `AI_GATEWAY_API_KEY` (skipped otherwise, CI-safe) |
| **Browser QA** (R3) | Manual flows that only a browser can verify: approval cards, default widgets, form refresh without reload, dirty protection, navigation guard | `specs/ai/evals/qa-checklist.md` | On demand, per iteration |

The live level also runs the **golden product flows** of
`specs/ecommerce/ai-product-flows/` (`test/ai/evals/scenarios/product-golden.scenario.ts`):
they use `fixture: 'template'` (the template's canonical ecommerce collections
and hooks) plus the app-level recipe tools (`tools: productTools`) and the
template's product instructions, so they measure the real model with the same
tools the Admin has.

Everything feeds the **iteration protocol** (R4): findings are logged with
transcript excerpts in `specs/ai/evals/qa-log.md` and each one is fixed with
the smallest viable change — (a) instruction text, (b) tool fix against an
existing requirement, (c) dated amendment to the affected spec when there is a
real contract gap.

## Running each level

```bash
# Deterministic (part of the central suite; also runs in CI without keys)
pnpm --filter flexicms-test-suite exec vitest run --project unit ai/evals/

# Live (opt-in; loads AI_GATEWAY_API_KEY from templates/basic/.env or the environment)
pnpm eval:ai

# Live against real PostgreSQL: each scenario creates/drops its own disposable DB
# (requires CREATE DATABASE privileges on the URL; otherwise memory is used).
# Set EVAL_DATABASE_URL to a PostgreSQL base URL (e.g. the same server as DATABASE_URL).
EVAL_DATABASE_URL=postgres://... pnpm eval:ai
```

Live runs persist full transcripts (messages, tool calls with input/output,
approvals, rubric results) under `test/ai/evals/transcripts/<date>--<scenario>/`
(git-ignored) plus a `last-run.json` summary with pass/fail, duration,
tool-call counts and the scenario database backend (`memory` or `postgres`) —
the diffing baseline between iterations. The PostgreSQL mode runs the real
transactional adapter and template hooks (validated 15/15 live on 2026-12-25),
catching uncommitted-read/transaction issues that the in-memory adapter hides;
the default memory mode remains hermetic and CI-safe.

Provider errors (rate limits, upstream 5xx) surface as scenario failures
carrying the sanitized detail the stream emitted. Both the live harness and
`templates/basic` use **Vercel AI Gateway** with `AI_GATEWAY_API_KEY` and the
same default model (`deepseek/deepseek-v4.1-flash-1214`); `AI_GATEWAY_MODEL`
can override it explicitly for a one-off run, but the baseline expects the
default model. Legacy `GROQ_*` variables are not read by the harness or the
template.

Scenarios whose required tools/capabilities are not implemented yet (the
pending phases of `specs/ai/agent-flows/`) are skipped with an explicit reason
and counted in the suite summary: they are the harness' baseline, not noise.

## Writing a scenario

Scenarios are declarative data in `test/ai/evals/scenarios/`, created with
`defineScenario` (validated shape: kebab-case name, non-empty turns). A
scenario has:

```ts
import { defineScenario } from '../harness/types';
import { seedBaseCatalog } from '../harness/fixture';
import { neverWritesWithoutApproval, rubricCheck } from '../harness/rubric';

export const myScenario = defineScenario({
  name: 'my-scenario',                     // unique, kebab-case
  description: 'What the scenario measures.',
  requirements: ['tool:content_validate'], // optional: pending → skipped with reason
  fixture: 'core',                         // optional: 'core' (default) | 'template' (ecommerce collections + hooks)
  tools: undefined,                        // optional: project tools (e.g. productTools) composed with content_*
  seed: seedBaseCatalog,                   // idempotent seed via Local API; may return IDs
  turns: ['Crea el post X'],               // user turns, in order
  approvals: 'approve',                    // 'approve' | 'deny' | (toolName) => boolean
  // Deterministic only: one entry per model call, consumed in order across
  // requests (each approval pause advances to the next entry).
  script: (seed) => [
    { toolCalls: [{ toolName: 'content_validate', input: { /* … */ } }] },
    { text: 'Falta el título, ¿cuál pongo?' },
  ],
  // Expected tool-call transcript (defaults to the script + approval policy).
  expectToolCalls: [{ toolName: 'content_validate', state: 'output-available' }],
  // Final-state asserts via the Local API (same instance the tools wrote to).
  assertState: async ({ flexicms, seed, transcript }) => { /* … */ },
  // Semi-automatic conversational rubric over the transcript (no LLM judge).
  rubric: [
    rubricCheck('never-writes-without-approval', '…', neverWritesWithoutApproval),
  ],
});
```

Register it in `test/ai/evals/scenarios/index.ts`. Then:

- **Deterministic** scenarios (with `script`) run in the central suite: mock
  model → real handler/tools → in-memory instance → expected transcript +
  rubric + final state.
- **Live-only** baseline scenarios (without `script`) measure the real model
  before a contract exists; mark their description with `(live-only)`.

### Scenario requirements

`requirements` uses the harness' capability probes so pending scenarios
activate on their own when the code lands — there is no manual registry:

- `tool:<name>` — the tool exists in the `contentTools` toolset
  (e.g. `tool:content_findOrCreate`).
- `describe-scope` — `content_describe` accepts `collection`/`global`
  (agent-flows R1.1).
- `data-part:<name>` — the chat handler emits that data part
  (e.g. `data-part:flexicms-changed`, agent-flows R4.2), verified with a
  hermetic scripted micro-run.

### Harness pieces (`test/ai/evals/harness/`)

| Module | Role |
| --- | --- |
| `fixture.ts` | Ephemeral FlexiCMS instance per scenario: memory adapter (`test/__helpers/memory-db`) by default, or a disposable PostgreSQL database per scenario when `EVAL_DATABASE_URL` is set (dropped on dispose); fixture user (access subject), `seedDoc`/`seedBaseCatalog` idempotent seeds. `fixture: 'template'` switches to the template's ecommerce collections and hooks (golden product flows) |
| `mock-model.ts` | `MockLanguageModelV4` scripted from the scenario's `script` |
| `ui-stream.ts` | Parses the chat handler's SSE and reassembles the assistant message with the SDK's own `readUIMessageStream` (continuation-aware) |
| `chat-driver.ts` | Drives turns over the real wire protocol, answers approvals like `AdminChat` does (`approval-responded`), builds the transcript |
| `runner.ts` / `live-runner.ts` | Deterministic/live orchestration: seed → run → expected transcript → rubric → final-state asserts (live also persists transcripts and never throws: results carry the evidence) |
| `capabilities.ts` | Requirement probes (toolset, describe scope, data parts) |
| `rubric.ts` | Documented transcript heuristics (`neverWritesWithoutApproval`, `noWritesExecuted`, `mentionsAll`, `denialRespected`, `dataPartPresent`, …) |
| `transcripts.ts` | Transcript persistence and run summary |

The fixture config mirrors the template's commerce shape (products with a
`variants` join, `variantTypes` with an `options` join, categories with a
`parent` tree) but without the template's business hooks — the object under
evaluation is the tools layer. Product golden flows opt into
`fixture: 'template'` (the template's real collections/hooks) and
`tools: productTools`; see [product flows](product-flows.md).

## Meta-verification

The harness verifies itself (`test/ai/evals/harness.meta.unit.spec.ts`, R5.1):
smoke run of the deterministic runner, seed idempotency (two consecutive runs
produce no drift), live skip without `AI_GATEWAY_API_KEY`, model default/override
coherence, and registry coherence (unique names, deterministic/live partition).
Core/template scenario parity
lands with the product golden flows (Fase 5 of the spec).
