# Migrate src/lib/db to @flexicms/db package

## Specs

S1. Create `packages/db` package mirroring `src/lib/db` structure.
S2. Package exposes subpath exports: `.`, `./mongo`, `./postgres`, `./migrate`.
S3. Phase 1 keeps internal imports pointing to `src/lib` via relative paths.
S4. All consumers import from `@flexicms/db` / subpaths.
S5. Typecheck passes.

## Tasks

- T1: Scaffold package
- T2: Copy db files with adjusted imports
- T3: Update consumer imports in src/
- T4: Update consumer imports in scripts/
- T5: Typecheck and smoke

## Log

L1: User request: move src/lib/db to a package.
