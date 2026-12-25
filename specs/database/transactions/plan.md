# Plan Transacciones — FlexiCMS

Análisis de brechas frente al contrato de `spec.md` y enfoque propuesto.

- **Última actualización:** 2026-12-25
- **Estado:** ✅ F1–F4 completadas (contrato ID, `req.transactionID` con rollback conjunto, Mongo replica set con degradación, suite de integración **en verde live 2026-12-11**: `pnpm test:transactions` 5/5 — PostgreSQL + Mongo rs0) + **F5 (2026-12-25)**: lecturas/validaciones/hooks anidados comparten el handle transaccional y ven escrituras no confirmadas (fix destapado por live evals PG; unit `transactions-window` 8/8 + nuevo test live PG).

## Fase 1 (2026-12-10) — implementado y decisiones

- **Contrato:** cuatro métodos opcionales en `DatabaseAdapter` (`packages/db/src/types.ts`, adapter-interface R1.2): `beginTransaction(): Promise<string | null>` (null = deshabilitado/degradado, R3.1), `commitTransaction`/`rollbackTransaction` (error explícito con ID no activo), `transactionAdapter(id)` (adapter acotado al handle; error explícito nombrando R2.4 — la causa nominal del ID finalizado). En `OptionalAdapterMethod` + aserciones `Equal` en `adapter-contract.test.ts`.
- **Capacidad única:** `AdapterCapabilities.transactionIDs` (`packages/db/src/capabilities.ts`) — los cuatro métodos juntos; el core consulta el resolvedor, sin `typeof` dispersos. No entra en el reporte de inicialización (se reporta `transactions`, que lo implica en los adapters propios).
- **Postgres:** registro `Map<ID, PoolClient>` sobre el pool real. `beginTransaction` conecta un cliente dedicado, `BEGIN` (+ `SET TRANSACTION ISOLATION LEVEL` validado contra el union en la factoría); `transactionAdapter` construye el adapter con `drizzle(client)` — mismo `createAdapter`, mismas garantías. El callback `transaction(fn)` se **reimplementa sobre el mismo registro** (begin → fn(transactionAdapter) → commit / rollback): `migrate.ts` y las ops actuales no cambian de firma. Con `transactionOptions: false` los métodos de acceso directo existen y `beginTransaction → null` (R3.1 exige `null`, no ausencia de método).
- **Tests:** `packages/db/tests/transactions.test.ts` (7: null deshabilitado, wiring, IDs desconocidos ×3, isolationLevel inválido) + `capabilities.test.ts` (`transactionIDs` parcial: callback sin ID no cuenta).

## Fase 2 (2026-12-10) — implementado y decisiones

- **Ventana única:** `runWriteTransaction(config, { reqs, disableTransaction }, persist)` en `packages/core/src/local-api/operations.ts`. Tres modos: (1) transacción compartida si algún `req` trae `transactionID` (persist sobre `transactionAdapter`, sin transacción nueva); (2) transacción propia por ID (begin → estampar ID en los `req` → commit/rollback); (3) degradado (`disableTransaction`, adapter sin transacciones, o `beginTransaction → null`) — con fallback al callback `transaction` para adapters custom que solo implementen el callback.
- **Hooks dentro de la ventana:** `afterChange`/`afterDelete` corren ahora **dentro** de la transacción en create, update (id y where), duplicate, delete (soft y hard) y updateGlobal — decisión de parity con Payload: el rollback conjunto del DoD exige que los writes anidados de hooks compartan la transacción abierta. Cambio de timing visible: el hook fallido deshace el persist (antes el persist ya estaba committeado). `updateMany`/`deleteMany` ya corrían `afterChange` por fila dentro de su transacción.
- **`req` de operación:** `OperationRequest = Request | HookRequest | { transactionID }` (`local-api/types.ts`, R3.3: la petición sintética del ejemplo de la spec tipa tal cual). Receptores internos ensanchados (`validation.ts`, `auth/email.ts`, `validateRelationshipFilters`, `validateUploadReferences`, `applyStatusAllLocales`, `ValidateContext`). `HookRequest`/`FlexiCmsRequest` documentan `transactionID`.
- **R2.4 (parity Payload, decisión):** el ID **permanece** en el `req` tras el commit. La alternativa (limpiarlo en `finally`) hacía que la llamada async no-awaited abriera una transacción nueva en silencio — exactamente el peligro que R2.4 prohíbe. Con el ID finalizado, la llamada tardía falla con el error explícito de `transactionAdapter` (verificado con llamada diferida en el test).
- **Tests:** `test/core/unit/transactions-window.unit.spec.ts` (7) sobre `MemoryDatabase` extendido con acceso directo por ID (mismo mecanismo de snapshot del callback — una sola fuente de verdad para el fake).

## Fase 3 (2026-12-10) — implementado y decisiones

- **Factoría:** `mongo.ts` se parte en `createMongoAdapter(database, pointFieldPaths, orderableRankFields, getSession?)` — las ops de datos pasan `{ session }` cuando el adapter está acotado a una transacción; el adapter base usa `getSession` ausente. `capturePointFields` vive en `mongoAdapter` (wrappers de `createTable`/`ensureColumns`/`ensureIndexes`) para compartir los maps con el adapter acotado.
- **Replica set:** probe memoizada de `client.topology.description.type` (`ReplicaSet*`/`Sharded*`); `transactionOptions: false` deshabilita (sin `transaction`, R4.1). Sin replica set: `beginTransaction → null` + **un único** `console.warn` por instancia (R1.2, modo degradado explícito, nunca fallo de inicialización). Con replica set: `startSession({ defaultTransactionOptions })` + `startTransaction` — readConcern/writeConcern/readPreference/maxCommitTimeMS fluyen del objeto de `transactionOptions` (R1.3).
- **Callback sobre el registro:** `transaction(fn)` con transacciones habilitadas degrada a `fn(adapter)` sin replica set — las ops de la Local API corren sin garantía all-or-nothing igual que antes, pero ahora con aviso.
- **Tests:** client falso con topology declarada (`packages/db/tests/transactions.test.ts`, 5): deshabilitado, degradado con aviso único, wiring con replica set, callback degradado, IDs desconocidos.

## Fase 4 (2026-12-10) — completada (live 2026-12-11)

- Suite de integración `test/transactions/transactions.int.spec.ts` + script `pnpm test:transactions`: PostgreSQL live sobre base desechable (Order + Items con rollback conjunto, persistencia conjunta sin fallo, ID sintético commit/rollback/ID-finalizado, `disableTransaction`, degradado con `transactionOptions: false`); Mongo condicional `MONGO_URI` con probe de replica set (rollback conjunto + ID sintético; sin replica set verifica el `null` de R1.2).
- **Corrida live (2026-12-11): 5/5 en verde** — PostgreSQL 4/4 (`DATABASE_URL`) + Mongo rs0 (`MONGO_URI`). La primera pasada expuso tres bugs corregidos en el mismo commit:
  - El assert del degradado contaba sobre la base compartida por ambos adapters (`disabled.count('orders')` ve 'no-tx' + 'degradado' = 2, no 1) — assert corregido.
  - La fase R3.3 (ID sintético + commit en Mongo) reusaba la instancia con el hook que lanza 'mongo boom' — ahora usa una instancia sin hooks (el hook aplica solo al bloque de rollback).
  - El arranque mismo rompía antes de llegar a los checks: `configFingerprint` serializaba la config con el adapter y el proxy de acceso directo Mongo respondía a `toJSON` con error — fix documentado en `../mongodb-adapter/` F6.
- Referencias cruzadas: `adapter-interface/plan.md` (los métodos ID entraron al contrato, segunda pasada de JSDoc hecha aquí), `mongodb-adapter/plan.md` (`transactionOptions` cerrado por esta spec; los fixes de validadores/identidad Mongo en su F6), `migrations/plan.md` (R1.2 — el binding `req.transactionID` ya existe).

## Estado actual (brechas)

- **F5 — Lecturas y validaciones transaccionales (2026-12-25, completada):** al correr `pnpm eval:ai` con PostgreSQL real (`EVAL_DATABASE_URL`), `ensureVariantType` fallaba creando tipo+opciones en un mismo lote: `prepareVariantOption` (beforeValidate) leía el tipo recién creado sin verlo no confirmado, y `createOperation` validaba relaciones/unicidad contra el pool principal. Fix: `operationDb(config, req)` resuelve `transactionAdapter(id)` si `req.transactionID` está presente y se usa en lecturas (`find`/`findByID`/`count`/`findDistinct`/`findGlobal`) y en las consultas de validación de create/update/duplicate/delete/updateGlobal; `createCollectionOpCtx`/`createGlobalOpCtx` copian el `transactionID` de `options.req` al `req` de hooks (antes solo se estampaba dentro de la ventana de persist y beforeValidate no lo veía); los helpers de `packages/core/src/commerce/product-variations.ts` propagan `req` en `find`/`findByID`/`findAll`. Evidencia: `packages/core/src/local-api/operations.ts`, `packages/core/src/hooks/{collections,globals}.ts`, `test/core/unit/transactions-window.unit.spec.ts` (8/8, test de req de hook + handle tx), `test/transactions/transactions.int.spec.ts` (nuevo test live PG create+relación+hook en la misma transacción) y `pnpm eval:ai` PostgreSQL 15/15.

- ~~`DatabaseAdapter.transaction?(fn)` es callback-based: no hay IDs de transacción ni acceso directo `beginTransaction/commitTransaction/rollbackTransaction`.~~ Cerrado en Fase 1.
- ~~No existe `req.transactionID` ni compartición de transacción vía `req`: las ops anidadas abren su propia transacción (callback) o ninguna.~~ Cerrado en Fase 2.
- ~~Mongo no implementa `transaction` — sin sesiones, sin detección de replica set. `MongoAdapterOptions` no expone `transactionOptions`.~~ Cerrado en Fase 3.
- Migraciones ya envuelven `up`/`down` en `adapter.transaction` (`packages/db/src/migrate.ts`) — ahora reimplementado sobre el registro de Fase 1, sin cambios de firma.
- ~~Corrida live de la suite de integración (Postgres + Mongo con replica set) pendiente de `DATABASE_URL`/`MONGO_URI`.~~ Cerrada (2026-12-11): 5/5 en verde.

## Enfoque propuesto

1. ~~**Fase 1 — Contrato ID sobre callback:** registro de transacciones activas en el adapter (ID → handle interno); `beginTransaction/commitTransaction/rollbackTransaction` como métodos opcionales del `DatabaseAdapter` devolviendo `null` cuando no hay soporte. El callback existente se reimplmenta sobre el mismo registro.~~ ✅ F1.
2. ~~**Fase 2 — `req.transactionID`:** la Local API adjunta el ID de la transacción activa a `req`; las operaciones anidadas que reciben `req` reutilizan el handle en lugar de abrir transacción nueva. Caveat hooks async: quien no espera no propaga (guía + lint/test).~~ ✅ F2.
3. ~~**Fase 3 — Mongo:** `transactionOptions` en `MongoAdapterOptions` (objeto o `false`); sesiones cuando el topology es replica set; advertencia cuando no lo es y modo degradado documentado.~~ ✅ F3 (el warning es perezoso, al primer intento — la construcción del adapter no puede esperar la topology).
4. ~~**Fase 4 — Verificación:** suite de integración Order/Items con rollback, anidadas vía hooks, `disableTransaction`, acceso directo con ID sintético y degradación; Postgres live y Mongo condicional.~~ ✅ F4 (2026-12-11): live 5/5.

## Decisiones y riesgos

- El contrato público adopta la semántica ID de Payload; el callback interno sigue siendo la implementación para no romper `migrate.ts` ni las ops actuales. Ambas conviven sobre el registro de transacciones.
- `req.transactionID` requiere que los handlers de ops consulten el registro antes de abrir transacción: evita transacciones anidadas accidentales (y deadlocks en PG).
- Mongo sin replica set es el entorno por defecto de muchos devs locales: el modo degradado debe ser explícito (warning), nunca un fallo de inicialización.
- `disableTransaction` ya existe y se conserva tal cual (parity con la doc).
