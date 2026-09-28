# Plan Postgres Adapter — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-09
- **Estado:** 5/17 opciones implementadas (pool, push, idType, transactionOptions + sistema de migraciones). `migrationDir` parcial. Media y Baja pendientes/deferidas.

> **Reconciliación:** el documento original marcaba "6/17" pero en su propia tabla solo hay 5 opciones ✅ (pool, push, migrationDir, idType, transactionOptions) y `migrationDir` es **parcial** (en `MigrationOptions`, no en `PostgresAdapterOptions`). Se reconcilia a 5/17.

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
- **Problema arquitectónico clave**: `DatabaseAdapter` es una interface genérica compartida con MongoDB. El adapter postgres no puede exponer nada específico de Postgres/Drizzle sin romper esta abstracción. Decisión: opciones Postgres-específicas en `postgresAdapter()`, no en `DatabaseAdapter`.
- `PostgresAdapterOptions` (`src/lib/db/postgres.ts`): `pool`, `idType` (default `uuid`), `push` (default en dev), `transactionOptions`.
- `push`: `ensureSchema()` en `src/lib/collections.ts` crea tablas + columnas + índices y dropea columnas obsoletas (vía `listColumns`/`dropColumn`).
- Migraciones: `src/lib/db/migrate.ts` — `runMigrations()` y `listApplied()` con tracking en tabla `_flexicms_migrations`. `migrationDir` solo en `MigrationOptions`.

## Brechas frente al contrato

| # | Brecha | Requisito | Prioridad |
|---|--------|-----------|-----------|
| G1 | `migrationDir` no cableado en `PostgresAdapterOptions` | R3 | Alta |
| G2 | `localesSuffix` (i18n) | R11 | Media — con i18n |
| G3 | `relationshipsSuffix` | R12 | Media |
| G4 | `versionsSuffix` (versioning) | R13 | Media |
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
- G4: content versioning (fuera de v1).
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