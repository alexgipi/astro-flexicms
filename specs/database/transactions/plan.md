# Plan Transacciones — FlexiCMS

Análisis de brechas frente al contrato de `spec.md` y enfoque propuesto.

- **Última actualización:** 2026-11-25
- **Estado:** 📐 Propuesta. Cobertura actual parcial: `transaction()` con callback e `isolationLevel` en Postgres, `disableTransaction` en Local API; Mongo sin transacciones y sin `req.transactionID`.

## Estado actual (brechas)

- `DatabaseAdapter.transaction?(fn)` (`packages/db/src/types.ts`) es **callback-based**: no hay IDs de transacción ni acceso directo `beginTransaction/commitTransaction/rollbackTransaction`.
- Postgres (`packages/db/src/postgres.ts`): `transactionOptions?: { isolationLevel } | false`, envuelve ops multi-doc de la Local API (`packages/core/src/local-api/operations.ts`) con `disableTransaction` soportado. Implementado y probado.
- Mongo (`packages/db/src/mongo.ts`): **no implementa `transaction`** — sin sesiones, sin detección de replica set. `MongoAdapterOptions` no expone `transactionOptions`.
- No existe `req.transactionID` ni compartición de transacción vía `req`: las ops anidadas abren su propia transacción (callback) o ninguna.
- Migraciones ya envuelven `up` en `adapter.transaction` si existe (`packages/db/src/migrate.ts`).

## Enfoque propuesto

1. **Fase 1 — Contrato ID sobre callback:** registro de transacciones activas en el adapter (ID → handle interno: `tx` de drizzle / `ClientSession` de Mongo); `beginTransaction/commitTransaction/rollbackTransaction` como métodos opcionales del `DatabaseAdapter` devolviendo `null` cuando no hay soporte. El callback existente se reimplmenta sobre el mismo registro.
2. **Fase 2 — `req.transactionID`:** la Local API adjunta el ID de la transacción activa a `req`; las operaciones anidadas que reciben `req` reutilizan el handle en lugar de abrir transacción nueva. Caveat hooks async: quien no espera no propaga (guía + lint/test).
3. **Fase 3 — Mongo:** `transactionOptions` en `MongoAdapterOptions` (objeto o `false`); sesiones con `startSession`/`withTransaction` cuando el topology es replica set (`clientTopology`/hello); advertencia en inicialización cuando no lo es y modo degradado documentado.
4. **Fase 4 — Verificación:** suite de integración Order/Items con rollback, anidadas vía hooks, `disableTransaction`, acceso directo con ID sintético y degradación; Postgres live y Mongo condicional.

## Decisiones y riesgos

- El contrato público adopta la semántica ID de Payload; el callback interno sigue siendo la implementación para no romper `migrate.ts` ni las ops actuales. Ambas conviven sobre el registro de transacciones.
- `req.transactionID` requiere que los handlers de ops consulten el registro antes de abrir transacción: evita transacciones anidadas accidentales (y deadlocks en PG).
- Mongo sin replica set es el entorno por defecto de muchos devs locales: el modo degradado debe ser explícito (warning), nunca un fallo de inicialización.
- `disableTransaction` ya existe y se conserva tal cual (parity con la doc).
