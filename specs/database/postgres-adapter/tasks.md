# Tasks Postgres Adapter — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-10
- **Estado:** 8/17 opciones implementadas; R7/R8 (`beforeSchemaInit`/`afterSchemaInit`) **decididos: diferidos con desviación arquitectónica** (2026-12-11 — hooks de la capa de schemas Drizzle que FlexiCMS no tiene; equivalente idiomático para DDL extra: migraciones, e índices compuestos declarativos vía `../indexes/`); pendiente real de prioridad media: `relationshipsSuffix`; `localesSuffix` deferida por decisión de diseño (JSONB inline); `blocksAsJSON` moot (blocks ya persisten como JSONB).

## Fase 1 — Prioridad Alta (R1–R5)

- [x] `pool` — `PoolConfig` en `postgresAdapter({ pool })` (`packages/db/src/postgres.ts`)
- [x] `idType` — `'serial' | 'uuid'` (default `uuid`) — columna ID generada según el tipo (`createTable`)
- [x] `transactionOptions` — `transaction()` en el adapter con `isolationLevel`; `false` deshabilita (`postgresAdapter`)
- [x] `push` — auto-sync en dev: `ensureSchema()` crea tablas + columnas + índices, dropea columnas obsoletas (`src/lib/collections.ts` + `listColumns`/`dropColumn`)
- [x] Sistema de migraciones — `runMigrations()`/`listApplied()` con tracking en `_flexicms_migrations` (`packages/db/src/migrate.ts`)
- [x] **G1** Cablear `migrationDir: string` en `PostgresAdapterOptions` y pasarlo a `runMigrations` — `packages/db/src/postgres.ts:21,574` (atributo `DatabaseAdapter.migrationDir`, contrato R1.3 de `../migrations/`); `runMigrations` lee `adapter.migrationDir` como fallback y resuelve ubicaciones comunes (`packages/db/src/migrate.ts:250`). Tests: `packages/db/tests/migrations.test.ts` (migrations F1, ambos adapters).

### Archivos implicados

- `packages/db/src/types.ts` (`idType` en `IDType`; interface `DatabaseAdapter`)
- `packages/db/src/postgres.ts` (`PostgresAdapterOptions`, `createTable`, `transaction`)
- `packages/db/src/migrate.ts` (`runMigrations`, `listApplied`)
- `src/lib/collections.ts` (`ensureSchema`)

## Fase 2 — Prioridad Media (futuro) (R6–R13 / prioridad media)

- [ ] `localesSuffix` — **deferida por decisión de diseño**: la localización de contenido ya está implementada (`configuration/localization/` F1–F2) persistiendo campos `localized` como objeto JSONB inline (`packages/db/src/postgres.ts:33-35`), compatible con el modelo documental de MongoDB y con los snapshots de versions. Solo se reconsidera la tabla `_locales` dedicada si aparece indexado por locale a escala, reporting SQL cross-locale o escritura concurrente por locale que no se resuelva con merge por locale (`jsonb_set`).
- [ ] `relationshipsSuffix` — tablas dedicadas de relaciones (hoy campos directos: `hasMany` como arrays nativos `TEXT[]`/`DOUBLE PRECISION[]`; `json` y polimórfica como `JSONB`)
- [x] `versionsSuffix` — sufijo de tablas de versiones requerido por `../versions/spec.md` V2.1 (`pnpm test:versions:adapter`).
- [x] `allowIDOnCreate` — permitir IDs controlados por el cliente: opción en `PostgresAdapterOptions`/`MongoAdapterOptions` propagada como atributo del contrato `DatabaseAdapter.allowIDOnCreate` (patrón R1.3); la Local API la consulta en create y respeta el `id` de `data` (string no vacío o número finito; sin la opción se ignora y se genera). Tests: `packages/db/tests/allow-id-on-create.test.ts` (cableado en ambos adapters) + `test/local-api/allow-id-on-create.int.spec.ts` (comportamiento: id respetado/ignorado/inválido).
- [ ] `beforeSchemaInit` — **decidido: diferido con desviación arquitectónica** (2026-12-11): hook de la capa de schemas Drizzle de Payload (`schema.tables`/`rawTables`), que FlexiCMS no tiene (drizzle-orm solo como constructor SQL, esquema con DDL crudo idempotente). Equivalente idiomático para tablas/columnas no gestionadas: una **migración** (`../migrations/`). Diseño candidato si se reabre: `../schema-hooks/`.
- [ ] `afterSchemaInit` — **decidido: diferido** (2026-12-11) por la misma razón; su caso de uso estrella (índice compuesto) queda cubierto declarativamente por `../indexes/` R4 (opción de colección `indexes`, ambos adapters). Diseño candidato si se reabre: `../schema-hooks/`.

## Fase 3 — Prioridad Baja / Deferida (no implementar) (R6, R9, R14–R16)

- [ ] `schemaName` — experimental en Payload; multi-tenant niche
- [ ] `disableCreateDatabase` — conveniencia menor
- [ ] `readReplicas` / `readReplicasAfterWriteInterval` — scaling vertical primero
- [ ] `blocksAsJSON` — **moot**: el sistema de blocks ya existe (`fields/blocks/`) y persiste por defecto como array JSONB, que es exactamente lo que esta opción pretende; no existe la variante relacional que la haría configurable
- [ ] `generateSchemaOutputFile` — nice-to-have documental

## Fase 4 — Arquitectura (R17)

- [x] Interface `DatabaseAdapter` genérica compartida con MongoDB — opciones Postgres-específicas en `postgresAdapter()`, no en `DatabaseAdapter`
- [x] `DatabaseAdapter` soporta `id: string | number`
- [x] Métodos opcionales: `listColumns`, `dropColumn`, `dropTable`, `transaction`

## Notas de verificación

- `flexicms.config.ts` usa `postgresAdapter({ pool, idType: 'uuid' })` y arranca con `ensureSchema`.
- `postgresAdapter` en `packages/db/src/index.ts` re-exporta los adaptadores.
