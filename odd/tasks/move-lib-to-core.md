# Move src/lib to @flexicms/core

## Specs
S1. Move all of src/lib/* to packages/core/src/* preserving structure.
S2. Internal imports within core remain relative (no change needed inside).
S3. Consumers (src/pages, src/middleware, scripts, packages) import from @flexicms/core subpaths.
S4. Typecheck passes for core, astro, db, and project.

## Tasks
- T1: Move src/lib to packages/core/src (git mv)
- T2: Update packages/astro imports
- T3: Update src/middleware and src/pages imports
- T4: Update scripts imports
- T5: Update flexicms.config imports
- T6: Typecheck all

## Log
L1: User request: move src/lib to packages/core for publishability.
