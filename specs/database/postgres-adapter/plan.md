# Plan Postgres Adapter — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-10-14
- **Estado:** 6/17 opciones implementadas; `migrationDir` parcial y opciones restantes de media/baja pendientes o deferidas.

> **Reconciliación:** antes de Versions había 5 capacidades implementadas (pool, push, idType, transactionOptions y sistema de migraciones); `migrationDir` seguía parcial. R13 (`versionsSuffix`) añade la sexta capacidad.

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
- Migraciones: `packages/db/src/migrate.ts` — `runMigrations()` y `listApplied()` con tracking en tabla `_flexicms_migrations`. `migrationDir` solo en `MigrationOptions`.

## Brechas frente al contrato

| # | Brecha | Requisito | Prioridad |
|---|--------|-----------|-----------|
| G1 | `migrationDir` no cableado en `PostgresAdapterOptions` | R3 | Alta |
| G2 | `localesSuffix` (i18n) | R11 | Media — con i18n |
| G3 | `relationshipsSuffix` | R12 | Media |
| G4 | `versionsSuffix` (versioning) | R13, `../versions/spec.md` V2.1 | ✅ Implementado y probado por `test/versions/versions-adapter.int.spec.ts` |
| G5 | `allowIDOnCreate` | R10 | Media |
| G6 | `beforeSchemaInit` / `afterSchemaInit` | R7/R8 | Media |
| G7 | `schemaName`, `disableCreateDatabase`, `readReplicas`, `blocksAsJSON`, `generateSchemaOutputFile` | R6, R9, R14–R16 | Baja/Deferida |

## Enfoque de implementación (prioridad)

### Alta (base ya hecha en su mayoría)
- idType, transactionOptions, push y el sistema de migraciones están implementados.
- G1: añadir `migrationDir?: string` a `PostgresAdapterOptions` y pasarlo a `runMigrations`/`listApplied`.

### Media — cuando se necesite
- G2: con la implementación de i18n (localized fields).
- G3: tablas dedicadas de relaciones; el approach JSONB/relaciones directas actual funciona.
- G4: implementar/configurar el sufijo de tabla requerido por `../versions/`; depende de cerrar el diseño y la persistencia de snapshots.
- G5: edge case de IDs controlados por el cliente.
- G6: hooks de schema para migrar DBs existentes / extensibilidad (columnas extra, índices compuestos).

### Baja — no implementar (deferidas)
- schemaName (experimental en Payload; multi-tenant niche), disableCreateDatabase, readReplicas/readReplicasAfterWriteInterval, blocksAsJSON, generateSchemaOutputFile. Ver `spec.md` → Fuera de alcance.

## Orden sugerido

1. G1 (`migrationDir`) — única brecha Alta pendiente (bajo esfuerzo).
2. Prioridad Media (G2–G6) — según hoja de ruta de campos (i18n, arrays/blocks, versioning, hooks).
3. Baja — no planificable.

## Riesgos

- Mantener la interface genérica: cualquier opción Postgres-específica debe resolverse dentro de `postgresAdapter()` sin expandir `DatabaseAdapter`.
- `ensureSchema()` (push propio) no detecta cambios de tipo ni crea índices compuestos; si se necesita más capacidad, evaluar Drizzle `migrate`/`push` como alternativa.
