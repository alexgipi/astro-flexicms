# Test root proof of concept (fields)

Goal: Create a lightweight `test/` directory at the workspace root (Payload-style) with a minimal fictional config for the `fields` area, proving that integration tests can run against a single area without importing the consumer app config.

## Specs

### S1 — Scaffold `test/fields/`
> Create `test/fields/config.ts` (minimal `FlexiCmsConfig` with a fictional collection) and `test/fields/int.spec.ts` (integration test that exercises the field behavior through the Local API).

### S2 — Hermetic and self-contained
> The test must not import the consumer `flexicms.config.ts` or `src/collections`. It uses an in-memory adapter or fictional collection shape.

### S3 — Runnable
> Add a `test:fields:int` script (or equivalent) that runs the spec with the project's test runner (tsx/vitest) and documents how to invoke it.

### S4 — Documented
> Update `docs/testing.md` with the new `test/` layout and ownership rule.

## Tasks

- T1 — S1 — Scaffold `test/fields/config.ts` and `int.spec.ts` — done
- T2 — S2 — Ensure hermetic (no consumer config imports) — done
- T3 — S3 — Add runnable script — done
- T4 — S4 — Update docs/testing.md — done
- T5 — S3 — Verify the spec runs — done

## Log

- L1 — User: proceed with step 2 (test/ root proof of concept, fields area).
