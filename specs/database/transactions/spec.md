# Spec Transacciones — FlexiCMS

- **Referencia:** `specs/README.md`; documentación de referencia `docs/database/transactions.mdx` (Payload como inspiración; su contrato se adopta con las adaptaciones de esta spec).
- **Ámbito:** transacciones de base de datos en FlexiCMS: habilitación por adapter, semántica all-or-nothing de operaciones de cambio de datos, compartición de transacción en operaciones anidadas vía `req`, acceso directo (`beginTransaction`/`commitTransaction`/`rollbackTransaction`) y deshabilitación (adapter y por operación).
- **Última actualización:** 2026-12-25
- **Estado:** ✅ F1–F4 completadas + enmienda F5 (2026-12-25): contrato ID sobre registro (F1, ambos adapters), `req.transactionID` compartido en anidadas con rollback conjunto y caveat de hooks async (F2), Mongo replica set con degradación advertida (F3) y corrida live en verde (F4, 2026-12-11: PostgreSQL 4/4 + Mongo rs0); **enmienda 2026-12-25:** las lecturas/validaciones/hooks anidadas dentro de una transacción comparten el handle transaccional y ven escrituras no confirmadas (fix destapado por `pnpm eval:ai` con PostgreSQL real; tests unit + live PG).
- **Depende de:** interface `DatabaseAdapter` (`packages/db/src/types.ts`, ver `../adapter-interface/`), `../postgres-adapter/` (R5), `../mongodb-adapter/`, Local API (`../../local-api/`), `../migrations/` (una transacción por migración).

## Desviaciones frente a la doc de Payload

1. **Sin SQLite.** Sus notas (transacciones deshabilitadas por defecto, locking) quedan fuera de alcance; FlexiCMS no tiene adapter SQLite.
2. **Modelo interno callback → contrato ID.** El adapter actual expone `transaction(fn)` con callback; el contrato público de esta spec adopta la semántica de Payload (`req.transactionID` + acceso directo por ID) sobre esa base. El callback interno puede permanecer como implementación.

## Requisitos

### R1 — Habilitación y defaults

- **R1.1** Postgres: transacciones habilitadas por defecto para operaciones de cambio de datos; `transactionOptions: false` en el adapter las deshabilita (implementado).
- **R1.2** MongoDB: transacciones requieren conexión a **replica set**. Con replica set, habilitadas por defecto; sin él, FlexiCMS sigue operando pero **sin garantía all-or-nothing** (cambios previos pueden persistir si un paso posterior falla), y se advierte al inicializar.
- **R1.3** `transactionOptions` acepta un objeto de configuración o `false`; el objeto pasa opciones de sesión/transacción en Mongo e `isolationLevel` en Postgres.

### R2 — Semántica de operación y compartición por `req`

- **R2.1** Una operación de cambio de datos (create/update/delete y sus variantes bulk, globals) inicia una transacción cuando están habilitadas: commit al success, rollback al fallo.
- **R2.2** El identificador de la transacción activa se adjunta a `req.transactionID`. Pasar `req` a operaciones anidadas (hooks, Local API) comparte la transacción activa en lugar de abrir una nueva. *(Aclarado 2026-12-25:)* las lecturas, validaciones y el `req` de los hooks de una operación anidada (incluido `beforeValidate`) usan la misma transacción cuando el `req` lleva `transactionID`, de modo que ven las escrituras aún no confirmadas de la ventana exterior (p. ej. crear un tipo y sus opciones en un lote sobre PostgreSQL).
- **R2.3** Pasar `req` sigue siendo recomendable con transacciones deshabilitadas (preserva contexto de petición), pero no habilita transacciones ni rollback entre operaciones.
- **R2.4 — Hooks async.** Un hook que no espera (`await`) el resultado **no debe** propagar `req.transactionID`: una llamada async con el ID compartido puede fallar tras devolver un 200 con datos no confirmados. Documentado y cubierto por tests.

```ts
const afterChange: CollectionAfterChangeHook = async ({ req }) => {
  // comparte la transacción de la operación padre
  await req.flexicms.create({ req, collection: 'my-slug', data: { some: 'data' } })
}
```

### R3 — Acceso directo

- **R3.1** `flexicms.db.beginTransaction()` inicia una transacción y devuelve su ID, o `null` si las transacciones están deshabilitadas.
- **R3.2** `flexicms.db.commitTransaction(id)` finaliza y `flexicms.db.rollbackTransaction(id)` descarta.
- **R3.3** El ID puede inyectarse en una petición sintética (`{ transactionID }`) para Local API fuera del ciclo HTTP (scripts, endpoints custom).

```ts
const transactionID = await flexicms.db.beginTransaction()
if (transactionID == null) throw new Error('This operation requires transactions to be enabled')
try {
  await flexicms.update({ collection: 'posts', data: { some: 'data' }, where: { slug: { equals: 'my-slug' } }, req: { transactionID } })
  await flexicms.db.commitTransaction(transactionID)
} catch (error) {
  await flexicms.db.rollbackTransaction(transactionID)
  throw error
}
```

### R4 — Deshabilitación

- **R4.1 — Por adapter:** `transactionOptions: false` deshabilita transacciones globalmente (R1.1/R1.3).
- **R4.2 — Por operación:** `disableTransaction: true` en los args de una llamada directa a la Local API evita que esa operación use transacción (ya implementado en `packages/core/src/local-api/types.ts` y `operations.ts`; se mantiene).
- **R4.3** Las migraciones corren cada `up`/`down` en una transacción propia cuando el adapter las soporta (ver `../migrations/` R3).

## Definition of Done

- [x] Postgres con transacciones por defecto y `transactionOptions: false` operativo — registro ID → conexión dedicada del pool (`packages/db/src/postgres.ts`), callback `transaction()` reimplementado sobre el mismo registro; `packages/db/tests/transactions.test.ts` (disabled → `null`, IDs desconocidos → error explícito, `isolationLevel` validado). Live: `test/transactions/transactions.int.spec.ts` (degradado + disableTransaction).
- [x] MongoDB con transacciones sobre replica set (`transactionOptions` objeto), y degradación advertida sin replica set — `packages/db/src/mongo.ts`: sesiones con `startSession`/`startTransaction` + threading `{ session }` en las ops del adapter acotado; probe de topology memoizada, `beginTransaction → null` + un único warning sin replica set (R1.2). Unit: `packages/db/tests/transactions.test.ts` (client falso con topology declarada). Live con replica set: verde 2026-12-11 (`MONGO_URI` rs0, rollback conjunto + ID sintético verificados en `test/transactions/transactions.int.spec.ts`).
- [x] `req.transactionID` compartido en operaciones anidadas vía `req` (hooks incluidos) con rollback conjunto; caveat de hooks async cubierto por test — ventana `runWriteTransaction` (`packages/core/src/local-api/operations.ts`) en create/update/duplicate/delete (id/where)/globals; `HookRequest.transactionID`; `test/core/unit/transactions-window.unit.spec.ts` (8: anidada comparte, rollback conjunto, R2.4 con llamada diferida fallando explícito, req de hook con transactionID y lectura por handle transaccional). **Enmienda 2026-12-25:** `createCollectionOpCtx`/`createGlobalOpCtx` copian el `transactionID` de `options.req` al `req` de hooks; `operationDb` aplica el handle transaccional a lecturas (`find`/`findByID`/`count`/`findDistinct`/`findGlobal`) y a las validaciones/consultas de create/update/duplicate/delete/updateGlobal; hooks de `product-variations` pasan `req` a sus lecturas; test live PG `lecturas y validaciones anidadas ven escrituras no confirmadas` en `test/transactions/transactions.int.spec.ts` (evidencia `pnpm eval:ai` con `EVAL_DATABASE_URL` 15/15).
- [x] `flexicms.db.beginTransaction/commitTransaction/rollbackTransaction` con ID sintético en Local API; `null` cuando están deshabilitadas — contrato `DatabaseAdapter` (adapter-interface R1.2), `OperationRequest` acepta `{ transactionID }` (R3.3); unit + live spec.
- [x] `disableTransaction: true` por operación verificado (test de aislamiento) — rama explícita de la ventana; `test/core/unit/transactions-window.unit.spec.ts` + `test/transactions/transactions.int.spec.ts`.
- [x] Suite de integración en verde contra live: **PostgreSQL (`DATABASE_URL`) y Mongo con replica set (`MONGO_URI`) — corrida 2026-12-11, 5/5** (`test/transactions/transactions.int.spec.ts`: Order + Items con rollback conjunto, ID sintético commit/rollback/ID-finalizado, degradado `transactionOptions: false`; Mongo rs0 con rollback conjunto del write anidado + ID sintético con commit). Sin env las suites se saltan (skip verificado); el setup de vitest carga el `.env` del workspace.
