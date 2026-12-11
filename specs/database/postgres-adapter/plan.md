# Plan Postgres Adapter — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-12-11
- **Estado:** 8/17 opciones implementadas; R7/R8 (`beforeSchemaInit`/`afterSchemaInit`) decididos diferidos con desviación arquitectónica (2026-12-11 — hooks de la capa de schemas Drizzle que FlexiCMS no tiene; equivalente idiomático: `../migrations/` y `../indexes/` R4; diseño candidato en `../schema-hooks/`); pendiente real de prioridad media: `relationshipsSuffix`; `localesSuffix` deferida por decisión de diseño (JSONB inline); `blocksAsJSON` moot (blocks ya persisten como JSONB).

> **Reconciliación (2026-12-10):** G1 (`migrationDir`) cableado y testeado (migrations F1) y G5 (`allowIDOnCreate`) implementado con tests en ambos adapters, con lo que las opciones implementadas suben a 8 (pool, push, idType, transactionOptions, migraciones + `migrationDir`, versionsSuffix, allowIDOnCreate). Reconciliación previa: antes de Versions había 5 capacidades (pool, push, idType, transactionOptions y sistema de migraciones); R13 (`versionsSuffix`) añadió la sexta. Mismo día, migrations F4 añade `prodMigrations` (spec `../migrations/` R5.4, ejecutada por la inicialización solo en producción) — opción de flujo, no una de las 17 de la doc de Payload.

## Estado actual (implementado)

- Arquitectura:
  ```
  flexicms.config.ts
    └─ postgresAdapter({ pool: PoolConfig })
         └─ DatabaseAdapter (interface genérica)
               ├─ tableExists / createTable / ensureColumns / ensureIndexes
               ├─ CRUD: list / get / count / create / update / delete
               └─ distinct: SELECT DISTINCT / COUNT(DISTINCT) (local-api L18)
  src/lib/collections.ts
    └─ ensureSchema() — auto-migración primitiva al startup
  ```
- **Problema arquitectónico clave**: `DatabaseAdapter` es una interface genérica compartida con MongoDB. Las opciones Postgres-específicas permanecen en `postgresAdapter()`, no en `DatabaseAdapter`.
- `PostgresAdapterOptions` (`packages/db/src/postgres.ts`): `pool`, `idType` (default `uuid`), `push` (default en dev), `transactionOptions`, `versionsSuffix` (default `_versions`).
- `push`: `ensureSchema()` en `src/lib/collections.ts` crea tablas + columnas + índices y dropea columnas obsoletas (vía `listColumns`/`dropColumn`).
- Migraciones: `packages/db/src/migrate.ts` — `runMigrations()` y `listApplied()` con tracking en tabla `_flexicms_migrations`. `migrationDir` cableado en `PostgresAdapterOptions`/`MongoAdapterOptions` como atributo del contrato `DatabaseAdapter.migrationDir` (migrations F1), con fallback a ubicaciones comunes en `resolveMigrationDir`.

## Brechas frente al contrato

| # | Brecha | Requisito | Prioridad |
|---|--------|-----------|-----------|
| G1 | ~~`migrationDir` no cableado en `PostgresAdapterOptions`~~ | R3 | ✅ Cerrado (migrations F1): `packages/db/src/postgres.ts:21,574` + `packages/db/tests/migrations.test.ts:243-306` |
| G2 | `localesSuffix` (i18n) | R11 | **Deferida por diseño**: la localización persiste inline como JSONB (`configuration/localization/` F1–F2, `packages/db/src/postgres.ts:33-35`); la tabla `_locales` solo se reconsidera con indexado por locale a escala, reporting SQL cross-locale o writes concurrentes por locale no resueltos con merge por locale. Analizado 2026-12-10: ese merge (`jsonb_set`/`\|\|` en el adapter) **no** es un parche local — `mergeLocalizedWrite` persiste el mapa completo con los demás locales del raw leído al inicio de la petición, así que el objeto entrante pisaría igualmente una escritura concurrente; el fix real requiere que el update envíe solo las claves del locale activo (cambio de diseño del pipeline de localización, no solo del adapter) |
| G3 | `relationshipsSuffix` | R12 | Media |
| G4 | `versionsSuffix` (versioning) | R13, `../versions/spec.md` V2.1 | ✅ Implementado y probado por `test/versions/versions-adapter.int.spec.ts` |
| G5 | `allowIDOnCreate` | R10 | ✅ Cerrado: atributo del contrato `DatabaseAdapter.allowIDOnCreate` (patrón R1.3) fijado por ambas factorías; la Local API lo consulta en create (`packages/core/src/local-api/operations.ts`). Tests: `packages/db/tests/allow-id-on-create.test.ts` + `test/local-api/allow-id-on-create.int.spec.ts` |
| G6 | `beforeSchemaInit` / `afterSchemaInit` | R7/R8 | Media — diferidos con desviación (diseño candidato en `../schema-hooks/`) |
| G7 | `schemaName`, `disableCreateDatabase`, `readReplicas`, `generateSchemaOutputFile` | R6, R9, R14–R15 | Baja/Deferida |
| G8 | `blocksAsJSON` | R16 | **Moot**: el sistema de blocks existe (`fields/blocks/`) y ya persiste como JSONB por defecto; no hay variante relacional que configurar |

## Enfoque de implementación (prioridad)

### Alta (base ya hecha en su mayoría)
- idType, transactionOptions, push, el sistema de migraciones y `migrationDir` (G1) están implementados.
- ~~G1: añadir `migrationDir?: string` a `PostgresAdapterOptions` y pasarlo a `runMigrations`/`listApplied`.~~ Cerrado en migrations F1.

### Media — cuando se necesite
- G2: **deferida por diseño** — la localización ya persiste inline como JSONB (`configuration/localization/` F1–F2); ver triggers de revisión en la tabla de brechas.
- G3: tablas dedicadas de relaciones; el approach JSONB/relaciones directas actual funciona.
- G4: ~~implementar el sufijo de tabla~~ ✅ cerrado (`versionsSuffix`, default `_versions`).
- G5: ~~edge case de IDs controlados por el cliente.~~ ✅ cerrado (atributo del contrato + Local API).
- G6: hooks de schema para migrar DBs existentes / extensibilidad (columnas extra, índices compuestos).

### Baja — no implementar (deferidas)
- schemaName (experimental en Payload; multi-tenant niche), disableCreateDatabase, readReplicas/readReplicasAfterWriteInterval, generateSchemaOutputFile. Ver `spec.md` → Fuera de alcance.
- blocksAsJSON (G8): moot — blocks ya persisten como JSONB por defecto (`fields/blocks/`); no hay variante relacional que configurar.

## Orden sugerido

1. ~~G1 (`migrationDir`)~~ — ✅ cerrado (migrations F1).
2. Prioridad Media (G3, G6) — según hoja de ruta de campos y extensibilidad. G2/G8 quedan cerrados por decisión de diseño y G5 por implementación (no requieren trabajo).
3. Baja — no planificable.

## Riesgos

- Mantener la interface genérica: cualquier opción Postgres-específica debe resolverse dentro de `postgresAdapter()` sin expandir `DatabaseAdapter`.
- `ensureSchema()` (push propio) no detecta cambios de tipo ni crea índices compuestos; si se necesita más capacidad, evaluar Drizzle `migrate`/`push` como alternativa.
