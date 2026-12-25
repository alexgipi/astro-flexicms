# Tasks Transacciones — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-25
- **Estado:** ✅ F1–F4 completadas (contrato ID sobre registro en ambos adapters, `req.transactionID` compartido con rollback conjunto y caveat de hooks async, Mongo replica set con degradación advertida) + **F5 (2026-12-25)** lecturas/validaciones/hooks anidados sobre el handle transaccional; corrida live **2026-12-11 en verde (5/5 PostgreSQL + Mongo rs0)** y test live PG adicional de lecturas anidadas.

## Fase 1 — Contrato ID sobre callback (R3)

- [x] Registro de transacciones activas (ID → handle interno) en los adapters — Postgres: `Map<ID, PoolClient>` sobre el pool (`packages/db/src/postgres.ts`); Mongo: `Map<ID, ClientSession>` (`packages/db/src/mongo.ts`).
- [x] `beginTransaction`/`commitTransaction`/`rollbackTransaction` opcionales en `DatabaseAdapter`; `null` sin soporte — más `transactionAdapter(id)` (adapter acotado al handle, consumido por la ventana de F2 y por anidadas); unión `OptionalAdapterMethod` + capacidad `transactionIDs` (`packages/db/src/capabilities.ts`).
- [x] Reimplementar el callback `transaction()` sobre el mismo registro sin romper `migrate.ts` ni las ops actuales — ambos adapters: begin → `fn(transactionAdapter)` → commit / rollback; `packages/db/tests/transactions.test.ts`, `packages/db/tests/{capabilities,adapter-contract}.test.ts`.
- [x] Tests unitarios del registro y de `null` cuando están deshabilitadas — `packages/db/tests/transactions.test.ts` (12 tests: Postgres + Mongo con client falso).

## Fase 2 — `req.transactionID` (R2)

- [x] Adjuntar el ID de la transacción activa a `req.transactionID` en las ops de cambio de datos — ventana `runWriteTransaction` estampa el ID en `options.req` y el `req` de hooks (`packages/core/src/local-api/operations.ts`); `OperationRequest` (HTTP, hook o sintético) en `packages/core/src/local-api/types.ts`.
- [x] Reutilizar el handle activo en operaciones anidadas que reciben `req` (hooks incluidos); sin transacción nueva anidada — `afterChange`/`afterDelete` corren **dentro** de la ventana en create/update/duplicate/delete/updateGlobal; `test/core/unit/transactions-window.unit.spec.ts` (begin ×1 con write anidado).
- [x] Documentar y testear el caveat de hooks async no awaited (no propagar el ID) — el ID permanece en `req` tras el commit (parity Payload): la llamada tardía falla con el error explícito de `transactionAdapter`; test con llamada diferida (`transactions-window.unit.spec.ts` R2.4).
- [x] Mantener `disableTransaction: true` por operación con test de aislamiento — rama explícita de la ventana + test unit y live spec.

## Fase 3 — Mongo replica set (R1)

- [x] `transactionOptions` en `MongoAdapterOptions` (objeto de sesión o `false`) — readConcern/writeConcern/readPreference/maxCommitTimeMS → `startSession({ defaultTransactionOptions })` + `startTransaction`.
- [x] Sesiones con `startSession`/`startTransaction` cuando el topology es replica set — probe memoizada de `client.topology.description.type`; ops del adapter acotado con `{ session }` (`createMongoAdapter` factoría).
- [x] Warning de inicialización y modo degradado documentado sin replica set — `beginTransaction → null` + un único `console.warn` por instancia (perezoso, al primer intento — R1.2); tests con client falso.
- [x] Tests condicionales `MONGO_URI` con replica set — `test/transactions/transactions.int.spec.ts` (probe de replica set; sin él verifica el `null` de R1.2); corrida live pendiente de entorno.

## Fase 4 — Verificación y cierre

- [x] Suite de integración: Order + stock con rollback conjunto, anidadas vía hooks, acceso directo con ID sintético en script standalone — `test/transactions/transactions.int.spec.ts` (`pnpm test:transactions`): rollback físico, persistencia conjunta, ID sintético commit/rollback/ID-finalizado, degradado; bases desechables (patrón `test/migrations/`).
- [x] Verificar Postgres live (default) y Mongo condicional — **corrida 2026-12-11 en verde (5/5)**: PostgreSQL 4/4 (`DATABASE_URL`) + Mongo rs0 (`MONGO_URI`, rollback conjunto del write anidado + ID sintético con commit). Sin env las suites se saltan (skip verificado); el setup de vitest carga el `.env` del workspace. Fixes de la pasada: assert del degradado sobre base compartida, instancia sin hooks para el commit R3.3 de Mongo, y los fixes Mongo de `../mongodb-adapter/` F6 (proxy `toJSON`/fingerprint, validadores, `id` generada).
- [x] Referencias cruzadas: `migrations/` R3 usa la nueva base (callback reimplementado sobre el registro, sin cambio de firma); `adapter-interface/` documenta los métodos nuevos (JSDoc R3 + aserciones de contrato).
- [x] Marcar el DoD de `spec.md` según evidencia y actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit — DoD completo con la corrida live (2026-12-11).

## Fase 5 — Lecturas/validaciones transaccionales en anidadas (2026-12-25)

- [x] `operationDb(config, req)` en `packages/core/src/local-api/operations.ts`: lecturas (`find`/`findByID`/`count`/`findDistinct`/`findGlobal`) y consultas de validación de escritura usan `transactionAdapter(id)` cuando `req.transactionID` existe. *Evidencia: `operationDb` + reemplazos en create/update/duplicate/delete/updateGlobal/find/findByID/count/findDistinct; `findGlobalRow` acepta db.*
- [x] `createCollectionOpCtx`/`createGlobalOpCtx` copian `operationTransactionID(options.req)` al `req` de hooks (antes `beforeValidate` no veía el transactionID de la ventana exterior); hooks de `product-variations` pasan `req` a `find`/`findByID`. *Evidencia: `packages/core/src/hooks/{collections,globals}.ts`, `packages/core/src/commerce/product-variations.ts`, sitio de llamadas en `operations.ts`.*
- [x] Tests de regresión: unit (req de hook con transactionID + handle transaccional) y live PG (create + relación + hook beforeValidate que lee lo no confirmado). *Evidencia: `test/core/unit/transactions-window.unit.spec.ts` (8/8), `test/transactions/transactions.int.spec.ts` (nuevo test "lecturas y validaciones anidadas ven escrituras no confirmadas de la transacción").*
- [x] Actualizar `spec.md` (R2.2/DoD), `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit; re-run `pnpm eval:ai` contra PostgreSQL real 15/15. *Evidencia: `test/ai/evals/transcripts/last-run.json` (`database: "postgres"`, 2026-12-25).*
