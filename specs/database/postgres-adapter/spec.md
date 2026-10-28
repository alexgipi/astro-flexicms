# Spec Postgres Adapter — FlexiCMS

- **Referencia:** Payload `docs/database/postgres.mdx` (parámetros del adapter `db-postgres`)
- **Ámbito:** Opciones del adaptador Postgres (`postgresAdapter`) frente al contrato de Payload, y sistemas derivados (push / migraciones).
- **Última actualización:** 2026-10-14

## Requisitos

### Opciones base

- **R1** `pool` — configuración del pool (`PoolConfig`). Requerido en Payload; implementado en FlexiCMS.
- **R2** `push` — auto-sync en dev: crear tablas + columnas + índices y dropear columnas obsoletas (`ensureSchema`). Implementado.
- **R3** `migrationDir` — directorio de migraciones. **Parcial:** existe en `MigrationOptions` (`packages/db/src/migrate.ts`) pero no está cableado en `PostgresAdapterOptions`.
- **R4** `idType` — `'serial' | 'uuid'` (default `uuid`). Implementado.
- **R5** `transactionOptions` — `transaction()` en el adapter con `isolationLevel`; `false` lo deshabilita. Implementado.

### Opciones de prioridad media (futuro)

- **R6** `schemaName` — multi-tenant/schema custom. No implementado.
- **R7** `beforeSchemaInit` — hooks antes de inicializar el schema. No implementado.
- **R8** `afterSchemaInit` — hooks después de inicializar el schema (columnas extra, índices compuestos). No implementado.
- **R9** `generateSchemaOutputFile` — generación de schema a fichero. No implementado.
- **R10** `allowIDOnCreate` — permitir especificar el ID en create. No implementado.
- **R11** `localesSuffix` — suffixes de i18n. No implementado (sin i18n).
- **R12** `relationshipsSuffix` — tablas dedicadas de relaciones. No implementado (campos directos: `hasMany` con arrays nativos `TEXT[]`/`DOUBLE PRECISION[]`; `json` y relación polimórfica con `JSONB`).
- **R13** `versionsSuffix` — sufijo configurable para las tablas de versiones, requerido por `../versions/spec.md` V2.1. Implementado en `PostgresAdapterOptions` (default `_versions`) y en `getVersionsTableName`.
- **R14** `readReplicas` — réplicas de lectura. No implementado.
- **R15** `readReplicasAfterWriteInterval` — depende de R14. No implementado.
- **R16** `blocksAsJSON` — blocks como JSON. No implementado (sin sistema de blocks).

### Arquitectura

- **R17** `DatabaseAdapter` es una interface genérica compartida con MongoDB: las opciones Postgres-específicas van en el tipo de `postgresAdapter()`, no en `DatabaseAdapter` — permite que MongoDB siga funcionando sin cambios.

## Criterios de aceptación (Definition of Done)

- [x] R1, R2, R4, R5 — `pool`, `push`, `idType`, `transactionOptions` funcionando (config real en `flexicms.config.ts`).
- [~] R3 — `runMigrations()`/`listApplied()` con tracking en `_flexicms_migrations`; pendiente cablear `migrationDir` en `PostgresAdapterOptions`.
- [ ] R6–R16 — opciones de media/alta pendientes (ver `tasks.md` por prioridad).
- [x] R13 — `versionsSuffix` configura el nombre de los stores de versiones.
- [x] R17 — decisión arquitectónica: interface genérica + opciones específicas en `postgresAdapter()`.

## Fuera de alcance (deferidas — no implementar)

- R6 `schemaName` (experimental en Payload; multi-tenant niche).
- R9 `generateSchemaOutputFile` (nice-to-have documental).
- R14/R15 `readReplicas` / `readReplicasAfterWriteInterval` (scaling vertical primero).
- R16 `blocksAsJSON` (no hay sistema de blocks).

## Desviaciones del contrato

- `DatabaseAdapter` ahora soporta `id: string | number`.
- Métodos opcionales añadidos al interface: `listColumns`, `dropColumn`, `dropTable`, `transaction`, `distinct`.
- `distinct(name, field, options)` (`SELECT DISTINCT` + `COUNT(DISTINCT)` con `IS NOT NULL`, orden por la propia columna y `LIMIT`/`OFFSET`) cierra la capacidad que necesita `../local-api/` L18 `findDistinct`; ambos adaptadores (`postgres`, `mongo`) lo implementan.
- Nuevo módulo `packages/db/src/migrate.ts` con `runMigrations()` y `listApplied()`, con tracking en tabla `_flexicms_migrations` (Payload usa su propio `migrations`).
- `push` se implementa con la `ensureSchema()` propia (crea tablas/columnas/índices, dropea columnas obsoletas), no con `drizzle-kit push` como variante de Payload.
