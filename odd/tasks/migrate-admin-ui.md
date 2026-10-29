# Migrate admin UI to @flexicms/astro

## Specs

S1. Move src/components/admin/* to packages/astro/src/components/admin/.
S2. Move src/layouts/* to packages/astro/src/layouts/.
S3. Move src/pages/admin/* to packages/astro/src/pages/admin/ with injectRoute.
S4. Adjust all imports to use @flexicms/core and relative paths within the package.
S5. Handle importMap.js via global (runtime load from project root).
S6. Remove src/pages/admin, src/components/admin, src/layouts from project.
S7. Typecheck + build pass.

## Tasks

- PR A: Move admin components (base) to integration.
- PR B: Move complex components (FormDrawer, RelationshipField, JoinField, FieldRenderer).
- PR C: Move layouts.
- PR D: Move admin routes + injectRoute.
- PR E: Cleanup project (remove migrated dirs).

## Log

L1: User request: migrate admin UI to @flexicms/astro integration.
