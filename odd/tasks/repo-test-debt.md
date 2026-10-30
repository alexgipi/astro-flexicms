# Deuda de tests previa a la feature trash

Feature separada: reparar la suite de tests que ya estaba roja en `master` antes de la rama de trash.
No incluye cambios de producto: solo scripts de verificación y la dependencia de config que los rompe.

## Specs
S1: `pnpm test` no debe depender de la config global de FlexiCMS para operar sobre una instancia creada con `createFlexicms(config)`.
S2: Ningún script de `scripts/*-test.ts` ni `scripts/*-check.ts` puede leer rutas que ya no existen (`src/components/...`, `src/pages/...` cuando el código vive en `packages/astro/src/...`).
S3: Al terminar, `pnpm test` completo pasa sin cambios de comportamiento del producto.
S4: Cada reparación cita la suite que arregla y no introduce `setFlexicmsConfig` como parche global dentro de los tests (la config debe viajar por el argumento, no por estado de módulo).

## Tasks
- T1: `resolveNestedWhere(col, where)` usa la config global (`packages/core/src/collections.ts`); pasarle la config del instance (`flexicms.config`) desde todos sus call sites en `packages/core/src/local-api/operations.ts`. Arregla `test:join-create-prefill`, `test:geo`, `test:versions:drafts` y parte de `test:relationship`. Ojo: la rama de trash parcheó `scripts/product-variations-test.ts` con `setFlexicmsConfig(config)` (commit 61abe71); la reparación raíz debe poder **eliminar** ese parche.
- T2: `packages/core/src/populate.ts:111` también resuelve `getCollection` por config global; propagar la config del instance. Arregla `test:relationship`.
- T3: Actualizar rutas `src/components|pages` → `packages/astro/src/...` en: `scripts/fields-option2-check.ts`, `scripts/ssr-check-docform.ts`, `scripts/ssr-check-collection-view.ts`, `scripts/richtext-field-check.ts`, `scripts/admin-field-sidebar-test.ts`, y revisar los `ssr-check-*` restantes.
- T4: `scripts/oleada-blocks-check.ts` falla en `filterOptions se serializa al cliente` (`toNestedFieldMeta`): diagnosticar si es consecuencia de T1/T2 o un bug real de serialización de `filterOptions`.
- T5: `scripts/product-variations-admin-check.ts` tiene el fix de rutas ya escrito pero **sin commitear** en el worktree de `feature/trash-system`: ya está recogido en el primer commit de esta rama (`fix(test)`).
- T6: Verificar `pnpm test` completo + `pnpm typecheck` y dejar la lista de suites ejecutadas.

## Log
L1: "Pero me dijiste que encontraste una deuda no? Eso si deberiamos resolverlo, pero en otra sesión de chat." — pendiente de arrancar en sesión nueva.
L2: Evidencia (verificada sobre `15363ee`, master): `pnpm test` ya fallaba antes de la rama de trash en `test:join-create-prefill`, `test:geo`, `test:fields:option2`, `test:oleada` (bloques), `test:relationship`, `test:rich-text`, `test:ssr`, `test:admin-field-sidebar`, `test:versions:drafts`. Dos causas raíz: (a) `resolveNestedWhere`/`populate` resuelven la colección con la config **global** del módulo, así que cualquier script que use `createFlexicms(config)` sin `setFlexicmsConfig` revienta con `Cannot read properties of undefined (reading 'find')`; (b) scripts con rutas `src/components|pages` que la migración a `packages/astro` dejó atrás (`ENOENT`). No hay CI en el repo (`.github/workflows` no existe), así que la suite solo corre en local.
L3: Primer paso de esta rama: `scripts/product-variations-admin-check.ts` apunta a `packages/astro/src/...`. Evidencia RED→GREEN del script aislado: sin el fix `ENOENT ... src/components/admin/VariantOptionsField.svelte`; con el fix imprime `Variant options Admin component compiles with SSR bootstrap and client fallback.` Aun así `pnpm run test:product-variations` sigue rojo en esta rama porque el primer eslabón (`scripts/product-variations-test.ts` en master) revienta por la causa A antes de llegar al check: ese es justamente el trabajo de T1.
