# Tasks Postgres Adapter — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-10-14
- **Estado:** 6/17 opciones implementadas; `migrationDir` parcial y opciones restantes de media/baja pendientes o deferidas.

## Fase 1 — Prioridad Alta (R1–R5)

- [x] `pool` — `PoolConfig` en `postgresAdapter({ pool })` (`packages/db/src/postgres.ts`)
- [x] `idType` — `'serial' | 'uuid'` (default `uuid`) — columna ID generada según el tipo (`createTable`)
- [x] `transactionOptions` — `transaction()` en el adapter con `isolationLevel`; `false` deshabilita (`postgresAdapter`)
- [x] `push` — auto-sync en dev: `ensureSchema()` crea tablas + columnas + índices, dropea columnas obsoletas (`src/lib/collections.ts` + `listColumns`/`dropColumn`)
- [x] Sistema de migraciones — `runMigrations()`/`listApplied()` con tracking en `_flexicms_migrations` (`packages/db/src/migrate.ts`)
- [ ] **G1** Cablear `migrationDir: string` en `PostgresAdapterOptions` y pasarlo a `runMigrations` (hoy solo en `MigrationOptions`)

### Archivos implicados

- `packages/db/src/types.ts` (`idType` en `IDType`; interface `DatabaseAdapter`)
- `packages/db/src/postgres.ts` (`PostgresAdapterOptions`, `createTable`, `transaction`)
- `packages/db/src/migrate.ts` (`runMigrations`, `listApplied`)
- `src/lib/collections.ts` (`ensureSchema`)

## Fase 2 — Prioridad Media (futuro) (R6–R13 / prioridad media)

- [ ] `localesSuffix` — con la implementación de i18n
- [ ] `relationshipsSuffix` — tablas dedicadas de relaciones (hoy campos directos: `hasMany` como arrays nativos `TEXT[]`/`DOUBLE PRECISION[]`; `json` y polimórfica como `JSONB`)
- [x] `versionsSuffix` — sufijo de tablas de versiones requerido por `../versions/spec.md` V2.1 (`pnpm test:versions:adapter`).
- [ ] `allowIDOnCreate` — permitir IDs controlados por el cliente
- [ ] `beforeSchemaInit` — hooks antes de inicializar el schema
- [ ] `afterSchemaInit` — hooks después de inicializar el schema (columnas extra, índices compuestos)

## Fase 3 — Prioridad Baja / Deferida (no implementar) (R6, R9, R14–R16)

- [ ] `schemaName` — experimental en Payload; multi-tenant niche
- [ ] `disableCreateDatabase` — conveniencia menor
- [ ] `readReplicas` / `readReplicasAfterWriteInterval` — scaling vertical primero
- [ ] `blocksAsJSON` — no hay sistema de blocks
- [ ] `generateSchemaOutputFile` — nice-to-have documental

## Fase 4 — Arquitectura (R17)

- [x] Interface `DatabaseAdapter` genérica compartida con MongoDB — opciones Postgres-específicas en `postgresAdapter()`, no en `DatabaseAdapter`
- [x] `DatabaseAdapter` soporta `id: string | number`
- [x] Métodos opcionales: `listColumns`, `dropColumn`, `dropTable`, `transaction`

## Notas de verificación

- `flexicms.config.ts` usa `postgresAdapter({ pool, idType: 'uuid' })` y arranca con `ensureSchema`.
- `postgresAdapter` en `packages/db/src/index.ts` re-exporta los adaptadores.
