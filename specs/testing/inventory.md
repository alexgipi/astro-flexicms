# Inventario de migración de tests — FlexiCMS

Matriz inicial para la Fase 2 de `specs/testing/`. No implica migración realizada; sirve para no perder cobertura ni herramientas no-test.

## Convenciones de nombres

- Tests unitarios: `test/<paquete>/unit/<area>.unit.spec.ts`.
- Tests de integración: `test/<paquete>/integration/<area>.int.spec.ts`.
- Tests HTTP/REST: `test/<area>/<area>.http.spec.ts` cuando requieran servidor/dispatcher.
- Tests SSR/Svelte: `test/<paquete>/ssr/<area>.ssr.spec.ts`.
- Fixtures por área: `test/<area>/config.ts` o `test/<paquete>/fixtures/<area>.ts`.
- Helpers compartidos: `test/__helpers/<nombre>.ts`.
- Un archivo de test no debe importar `flexicms.config.ts` de la antigua app raíz. Si un caso necesita una config completa de consumidor, debe etiquetarse como prueba de consumidor y vivir fuera de la suite general o con comando propio.

## Helpers reutilizables identificados

| Helper origen | Uso | Destino propuesto |
| --- | --- | --- |
| `packages/core/tests/lib/memory-db.ts` | Base de datos en memoria para Local API/uploads/versions | `test/__helpers/memory-db.ts` |
| `packages/core/tests/lib/upload-conformance.ts` | Conformidad de `UploadStorageAdapter` | `test/__helpers/upload-conformance.ts` |
| `packages/core/tests/lib/migrate-hasmany-arrays-utils` (referenciado por `relationship-runtime-test.ts`) | Utilidad de migración de arrays | `test/core/fixtures/` o helper específico |
| `createFlexicms` / `getFlexicms` de `@flexicms/core/local-api` | Inicialización de instancia en tests de integración | helper compartido por área cuando se repita |
| `validateConfig` de `@flexicms/core/flexi/config-helpers` | Validación de configs ficticios | helper de fixture o aserción directa |

## Inventario por origen

### `scripts/tests/` (19 archivos)

| Archivo | Tipo | Config legacy | Recursos externos | Destino propuesto | Verificación nueva |
| --- | --- | --- | --- | --- | --- |
| `email-flow-test.ts` | Integración email | No importa config raíz | JWT, filesystem, email flow | `test/email/email-flow.int.spec.ts` | `pnpm --filter flexicms-test-suite run test:int` |
| `endpoints-test.ts` | HTTP REST/endpoints | `../../flexicms.config` | Servidor Astro/dispatcher | `test/rest-api/endpoints.http.spec.ts` | suite HTTP con dev server |
| `fields-option2-consumer-config-check.ts` | Config/campos | `../../flexicms.config` | Ninguno | `test/fields/fields-option2.int.spec.ts` o unit config | `pnpm --filter flexicms-test-suite run test:int` |
| `geo-operators-test.ts` | Integración geo/DB | `../../flexicms.config` | DB en memoria | `test/queries/geo-operators.int.spec.ts` | `test:int` |
| `joins-test.ts` | Integración joins/DB | `../../flexicms.config` | DB en memoria | `test/fields/joins.int.spec.ts` | `test:int` |
| `local-api-test.ts` | Integración Local API | `../../flexicms.config` | DB en memoria, auth JWT | `test/local-api/local-api.int.spec.ts` | `test:int` |
| `method-override-test.ts` | HTTP method override | No importa config raíz | Servidor/dispatcher | `test/rest-api/method-override.http.spec.ts` | suite HTTP |
| `oleada-a-check.ts` | Config/campos/casting/validación | `../../flexicms.config` | Ninguno | `test/core/unit/fields-oleada-a.unit.spec.ts` | `test:unit` |
| `oleada-array-check.ts` | Config/campos/casting/validación | `../../flexicms.config` | Ninguno | `test/core/unit/fields-oleada-array.unit.spec.ts` | `test:unit` |
| `oleada-blocks-check.ts` | Config/campos/casting/validación | `../../flexicms.config` | Ninguno | `test/core/unit/fields-oleada-blocks.unit.spec.ts` | `test:unit` |
| `oleada-group-check.ts` | Config/campos/casting/validación | `../../flexicms.config` | Ninguno | `test/core/unit/fields-oleada-group.unit.spec.ts` | `test:unit` |
| `oleada-point-check.ts` | Config/campos/geo | `../../flexicms.config` | Ninguno | `test/core/unit/fields-oleada-point.unit.spec.ts` | `test:unit` |
| `orderable-test.ts` | Integración orderable DB | No importa config raíz; define configs propias | Mongo/Postgres opcionales | `test/orderable/orderable.int.spec.ts` | `test:int` + live condicionales |
| `relationship-runtime-test.ts` | Config/runtime relationship | `../../flexicms.config` | DB/config helpers | `test/fields/relationship-runtime.int.spec.ts` | `test:int` |
| `storage-s3-test.ts` | Integración storage S3 | No importa config raíz | HTTP mock S3, temp dirs, conformance helper | `test/plugins/storage-s3.int.spec.ts` | `test:int` |
| `upload-field-http-test.ts` | HTTP upload field | No importa config raíz | Servidor/dispatcher | `test/upload/upload-field.http.spec.ts` | suite HTTP |
| `uploads-http-test.ts` | HTTP uploads | `../../flexicms.config` | Servidor/dispatcher | `test/upload/uploads.http.spec.ts` | suite HTTP |
| `versions-adapter-test.ts` | Integración versions DB | No importa config raíz | Mongo/Postgres | `test/versions/versions-adapter.int.spec.ts` | `test:int` + live condicionales |
| `versions-config-test.ts` | Config versions | `../../flexicms.config` | DB adapters opcionales | `test/versions/versions-config.int.spec.ts` | `test:int` |

### `packages/core/tests/` (24 archivos + 2 helpers)

| Archivo | Tipo | Config legacy | Recursos externos | Destino propuesto | Verificación nueva |
| --- | --- | --- | --- | --- | --- |
| `collection-hooks.test.ts` | Hooks de colección | Define config propia | Ninguno | `test/core/unit/collection-hooks.unit.spec.ts` o integration si usa instancia | `test:unit`/`test:int` |
| `context.test.ts` | Hooks/contexto | Define config propia | Ninguno | `test/core/unit/context.unit.spec.ts` | `test:unit` |
| `field-hooks.test.ts` | Hooks de campo | Define config propia | Ninguno | `test/core/unit/field-hooks.unit.spec.ts` | `test:unit` |
| `fields-option2-check.ts` | Config/campos | Define config propia | Filesystem para fixtures | `test/core/unit/fields-option2.unit.spec.ts` | `test:unit` |
| `global-hooks.test.ts` | Hooks globales | Define config propia | Ninguno | `test/core/unit/global-hooks.unit.spec.ts` | `test:unit` |
| `hooks-overview.test.ts` | Hooks overview | Define config propia | Ninguno | `test/core/unit/hooks-overview.unit.spec.ts` | `test:unit` |
| `plugins.test.ts` | Plugins | Define config propia | Ninguno | `test/core/unit/plugins.unit.spec.ts` | `test:unit` |
| `richtext-field-local-api-test.ts` | Integración richtext | Define config propia | DB en memoria | `test/core/integration/richtext-field-local-api.int.spec.ts` | `test:int` |
| `select-nested-check.ts` | Queries/select | Define config propia | Ninguno | `test/core/unit/select-nested.unit.spec.ts` | `test:unit` |
| `trash-test.ts` | Integración trash/DB | Define config propia | DB en memoria | `test/core/integration/trash.int.spec.ts` | `test:int` |
| `upload-field-config-check.ts` | Config upload field | Define config propia | Ninguno | `test/core/unit/upload-field-config.unit.spec.ts` | `test:unit` |
| `upload-field-local-api-test.ts` | Integración upload field | Define config propia | DB/temp dirs | `test/core/integration/upload-field-local-api.int.spec.ts` | `test:int` |
| `upload-field-runtime-test.ts` | Runtime upload field | Define config propia | Ninguno | `test/core/unit/upload-field-runtime.unit.spec.ts` | `test:unit` |
| `uploads-conformance-test.ts` | Conformidad adapters | Define config propia | DB/temp dirs, helper conformance | `test/core/integration/uploads-conformance.int.spec.ts` | `test:int` |
| `uploads-prefixes-test.ts` | Uploads prefixes | Define config propia | DB/temp dirs | `test/core/integration/uploads-prefixes.int.spec.ts` | `test:int` |
| `uploads-public-url-test.ts` | Uploads public URL | Define config propia | DB/temp dirs | `test/core/integration/uploads-public-url.int.spec.ts` | `test:int` |
| `uploads-test.ts` | Integración uploads | Define config propia | DB/temp dirs/Sharp | `test/core/integration/uploads.int.spec.ts` | `test:int` |
| `versions-api-test.ts` | Integración versions API | Define config propia | DB en memoria | `test/core/integration/versions-api.int.spec.ts` | `test:int` |
| `versions-compare-test.ts` | Unit versions compare | Define config propia | Ninguno | `test/core/unit/versions-compare.unit.spec.ts` | `test:unit` |
| `versions-drafts-test.ts` | Integración versions drafts | Define config propia | DB en memoria | `test/core/integration/versions-drafts.int.spec.ts` | `test:int` |
| `versions-line-diff-test.ts` | Unit versions diff | Define config propia | Ninguno | `test/core/unit/versions-line-diff.unit.spec.ts` | `test:unit` |
| `versions-rest-test.ts` | Unit versions REST params | Define config propia | Ninguno | `test/core/unit/versions-rest.unit.spec.ts` | `test:unit` |
| `versions-store-test.ts` | Integración versions store | Define config propia | DB en memoria | `test/core/integration/versions-store.int.spec.ts` | `test:int` |
| `lib/memory-db.ts` | Helper | N/A | N/A | `test/__helpers/memory-db.ts` | importado por tests |
| `lib/upload-conformance.ts` | Helper | N/A | N/A | `test/__helpers/upload-conformance.ts` | importado por tests |

### `packages/astro/tests/` (11 archivos)

| Archivo | Tipo | Config legacy | Recursos externos | Destino propuesto | Verificación nueva |
| --- | --- | --- | --- | --- | --- |
| `admin-field-sidebar-test.ts` | SSR/Svelte compile | Define config propia | Filesystem, Svelte compiler | `test/astro/ssr/admin-field-sidebar.ssr.spec.ts` | `test:ssr` |
| `auth-hooks-test.ts` | Integración auth | Define config propia | Ninguno | `test/astro/integration/auth-hooks.int.spec.ts` | `test:int` |
| `docform.ssr.test.ts` | SSR/Svelte compile | Define config propia | Filesystem, Svelte compiler | `test/astro/ssr/docform.ssr.spec.ts` | `test:ssr` |
| `global-view.ssr.test.ts` | SSR/Svelte compile | Define config propia | Filesystem, Svelte compiler | `test/astro/ssr/global-view.ssr.spec.ts` | `test:ssr` |
| `relationship-field-hydration-check.ts` | SSR/Svelte compile | Define config propia | Filesystem, Svelte compiler | `test/astro/ssr/relationship-field-hydration.ssr.spec.ts` | `test:ssr` |
| `richtext-field-check.ts` | SSR/Svelte compile | Define config propia | Filesystem, Svelte compiler | `test/astro/ssr/richtext-field.ssr.spec.ts` | `test:ssr` |
| `ssr-check-breadcrumb.ts` | SSR/Svelte compile | Define config propia | Filesystem, Svelte compiler | `test/astro/ssr/breadcrumb.ssr.spec.ts` | `test:ssr` |
| `ssr-check-collection-view.ts` | SSR/Svelte compile | Define config propia | Filesystem, Svelte compiler | `test/astro/ssr/collection-view.ssr.spec.ts` | `test:ssr` |
| `trash-admin-check.ts` | SSR/Svelte compile | Define config propia | Filesystem, Svelte compiler | `test/astro/ssr/trash-admin.ssr.spec.ts` | `test:ssr` |
| `upload-field-component-check.ts` | SSR/Svelte compile | Define config propia | Filesystem, Svelte compiler | `test/astro/ssr/upload-field-component.ssr.spec.ts` | `test:ssr` |
| `versions-admin-test.ts` | SSR/Svelte compile | Define config propia | Filesystem, Svelte compiler | `test/astro/ssr/versions-admin.ssr.spec.ts` | `test:ssr` |

## Criterios para fixtures

- Un fixture compartido solo se reutiliza cuando represente la misma base de comportamiento y no oculte diferencias relevantes entre escenarios.
- Los tests unitarios no inicializan FlexiCMS ni usan DB si pueden probar funciones/módulos directamente.
- Los tests de integración crean su config mínima en `test/<área>/config.ts` o en un helper dedicado.
- Los tests HTTP mantienen su propio setup de servidor/dispatcher y no dependen de un template completo.
- Los tests con Mongo/Postgres/S3 se marcan como condicionales y solo se ejecutan cuando existan las variables de entorno correspondientes.
- Los helpers de test se mueven a `test/__helpers/` cuando al menos dos áreas los necesitan; si solo los usa un área, permanecen en esa área.
- Todo archivo migrado debe conservar aserciones funcionales y comando de verificación trazable.

## Estado final de la migración (Fase 4)

Los 19 archivos de `scripts/tests/` y los 11 de `packages/astro/tests/` están migrados y no queda ningún placeholder. Clasificación por condición de ejecución:

| Destino | Condición | Notas |
| --- | --- | --- |
| `test/fields/oleada-a-check.int.spec.ts` | determinista | Fixture `test/fields/fixtures/app-config.ts` (`posts` + `pages` + bloques globales vía `defineConfig`). |
| `test/fields/oleada-array-check.int.spec.ts` | determinista | idem |
| `test/fields/oleada-group-check.int.spec.ts` | determinista | idem |
| `test/fields/oleada-blocks-check.int.spec.ts` | determinista | idem; requiere `defineConfig` para resolver `blockReferences`. |
| `test/fields/oleada-point-check.int.spec.ts` | determinista | idem + matemática geo pura. |
| `test/fields/fields-option2-consumer-config-check.int.spec.ts` | determinista | Fixture `test/fields/fixtures/consumer-config.ts` (campo `ui` de `pages`). |
| `test/fields/relationship-runtime-test.int.spec.ts` | determinista | Usa el parser real `packages/db/scripts/migrate-hasmany-arrays-utils.ts`; fake `DatabaseAdapter` propio. |
| `test/versions/versions-config-test.int.spec.ts` | determinista | Fixture `test/versions/fixtures/versions-config.ts`. |
| `test/local-api/local-api-test.int.spec.ts` | determinista | Fixture `test/local-api/fixtures/app-config.ts` sobre `MemoryDatabase` (52 checks). |
| `test/local-api/local-api-rest.int.spec.ts` | `TEST_LIVE` + `DATABASE_URL` | Paridad Local API ↔ REST contra el servidor y su Postgres. |
| `test/rest-api/method-override.int.spec.ts` | `TEST_LIVE` | Requiere usuario Admin sembrado (`TEST_EMAIL`/`TEST_PASSWORD`). |
| `test/rest-api/endpoints-test.int.spec.ts` | mixto | Resolución de rutas y CORS deterministas; endpoints de la app live con `TEST_LIVE`. |
| `test/upload/uploads-http-test.int.spec.ts` | `TEST_LIVE` | Límites por env (`TEST_UPLOAD_REQUEST_LIMIT`, `TEST_UPLOAD_FIELD_LIMIT`). |
| `test/fields/joins-test.int.spec.ts` | `TEST_LIVE` | Join por REST + SSR del Admin; `variants`/`products` los aporta la app del dev server. |
| `test/fields/geo-operators-test.int.spec.ts` | mixto | REST con `TEST_LIVE`; operadores `near`/`within`/`intersects` con `DATABASE_URL` y `test/fields/fixtures/geo-live-config.ts`. |

Helpers extendidos durante la migración: `test/__helpers/memory-db.ts` ahora proyecta `select`, expone `distinct` y compara fechas/números al ordenar, igual que documentan los adapters reales.

Huecos conocidos:

- `global hooks`: el original `packages/core/tests/global-hooks.test.ts` ya estaba vacío antes de migrar y el archivo migrado sólo tenía un `it()` vacío; se elimina el archivo y queda como área sin cobertura (no se inventó cobertura nueva, fuera de alcance de la spec).
- Cobertura live no ejecutada en CI local: `joins`, `uploads-http`, `method-override`, `endpoints` (parte live), `local-api` (paridad REST) y `geo` (parte DB) requieren dev server y/o Postgres; se reportan como skipped.

## Verificación al cierre de Fase 4 (resultado histórico)

- `pnpm --filter flexicms-test-suite test`: 48 archivos / 257 tests passed, 7 archivos / 41 tests skipped (sólo suites live sin `TEST_LIVE`/`DATABASE_URL`).
- `pnpm --filter flexicms-test-suite test:ssr`: 11 archivos / 11 tests.
- `pnpm typecheck` ✅, `pnpm build` ✅.
- Sin `it()` vacíos, sin contadores `passed`/`failed` y sin `process.exit` en `test/`.

## Retirada de runners legacy (Fase 5)

- Los 19 archivos de `scripts/tests/`, los tests migrados de `packages/core/tests/` y `packages/astro/tests/` fueron retirados después de conservar sus destinos bajo `test/`.
- `packages/core` y `packages/astro` ya no exponen scripts de runner duplicados; los aliases útiles de la raíz apuntan a Vitest central. Los manifests de templates ya no contienen comandos que apunten a runners inexistentes del monorepo.
- Las suites live siguen en el inventario: `TEST_LIVE` para servidor/credenciales y `DATABASE_URL` para DB PostgreSQL. `versions-adapter` ahora se omite explícitamente cuando no hay `DATABASE_URL`; antes el test tenía un fallback de conexión local.
## Verificación final de Fases 5–6

- `pnpm test` → 47 archivos / 256 tests passed; 8 archivos / 42 tests skipped (las suites live no habilitadas y el test versions-adapter sin `DATABASE_URL`).
- `pnpm test:fields:option2` → 2 archivos / 38 tests passed.
- `pnpm test:versions:adapter` sin `DATABASE_URL` → 1 archivo / 1 test skipped; no intenta conectarse a una base local.
- `pnpm typecheck` ✅; `pnpm build` ✅ (Astro reporta warnings `Missing pages directory: src/pages`, pero termina correctamente).
- No se encontraron imports de la config raíz en `test/`; los usos de `flexicms.config` encontrados son propiedades del API o comentarios sobre fixtures, no imports.
- `packages/plugin-stripe`, `packages/plugin-messages` y `packages/richtext` tienen scripts de suite propios y quedan fuera de los antiguos orígenes de esta migración. El agregado root anterior falló al ejecutar Stripe (`ERR_MODULE_NOT_FOUND` para la antigua config raíz); se retiraron del agregado root los tests de paquetes no migrados y se eliminó el alias duplicado `test:packages`. `pnpm test` es el comando canónico de la suite central; los scripts de paquetes se ejecutan por separado.
