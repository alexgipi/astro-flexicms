# Spec Postgres Adapter — FlexiCMS

- **Referencia:** Payload `docs/database/postgres.mdx` (parámetros del adapter `db-postgres`)
- **Ámbito:** Opciones del adaptador Postgres (`postgresAdapter`) frente al contrato de Payload, y sistemas derivados (push / migraciones).
- **Depende de:** interface `DatabaseAdapter` — el contrato público de adapters vive en `../adapter-interface/` (obligatorios/opcionales/capacidades + suite de conformance); `postgresAdapter` es una implementación conforme y sus opciones específicas NO forman parte de la interface (decisión R17 de esta spec).
- **Última actualización:** 2026-12-10

## Requisitos

### Opciones base

- **R1** `pool` — configuración del pool (`PoolConfig`). Requerido en Payload; implementado en FlexiCMS.
- **R2** `push` — auto-sync en dev: crear tablas + columnas + índices y dropear columnas obsoletas (`ensureSchema`). Implementado.
- **R3** `migrationDir` — directorio de migraciones. Implementado: cableado en `PostgresAdapterOptions` (`packages/db/src/postgres.ts`) como atributo del contrato `DatabaseAdapter.migrationDir` (patrón R1.3 de `../migrations/`), con fallback a ubicaciones comunes (`src/migrations`, `migrations`, `dist/migrations`).
- **R4** `idType` — `'serial' | 'uuid'` (default `uuid`). Implementado.
- **R5** `transactionOptions` — `transaction()` en el adapter con `isolationLevel`; `false` lo deshabilita. Implementado.

### Opciones de prioridad media (futuro)

- **R6** `schemaName` — multi-tenant/schema custom. No implementado.
- **R7** `beforeSchemaInit` — **decidido: diferido con desviación arquitectónica** (2026-12-11). Payload lo define como hook sobre su capa de schemas Drizzle (`schema.tables`, `rawTables`) — una capa que FlexiCMS no tiene: drizzle-orm se usa solo como constructor de SQL y el esquema se gestiona con DDL crudo idempotente (`ensureSchema`, ver "Desviaciones del contrato"). Implementarlo "como el doc" exige construir antes esa capa completa (schema Drizzle generado desde config + drizzle-kit push). El equivalente idiomático de FlexiCMS para "tabla/columna/índice que el CMS no gestiona" es una **migración** (`../migrations/`), y los índices compuestos declarativos tienen vía propia en `../indexes/`. Diseño candidato si se reabre: `../schema-hooks/`.
- **R8** `afterSchemaInit` — **decidido: diferido** por la misma razón que R7 (hook de la capa Drizzle inexistente; su caso de uso estrella — índice compuesto — queda cubierto declarativamente por `../indexes/` R4). Diseño candidato si se reabre: `../schema-hooks/`.
- **R9** `generateSchemaOutputFile` — generación de schema a fichero. No implementado.
- **R10** `allowIDOnCreate` — permitir especificar el ID en create. Implementado: opción en ambas factorías (`postgresAdapter`/`mongoAdapter`) propagada como atributo del contrato `DatabaseAdapter.allowIDOnCreate` (patrón R1.3); la Local API respeta el `id` de `data` en create cuando está habilitada (string no vacío o número finito; default: ignorar y generar).
- **R11** `localesSuffix` — tablas `_locales` dedicadas. **Deferida por decisión de diseño:** la localización de contenido está implementada (`configuration/localization/` F1–F2) persistiendo campos `localized` como objeto JSONB inline (`packages/db/src/postgres.ts`), compatible con el modelo documental de MongoDB y con los snapshots de versions. Solo se reconsidera con indexado por locale a escala, reporting SQL cross-locale o escritura concurrente por locale no resuelta con merge por locale (`jsonb_set`).
- **R12** `relationshipsSuffix` — tablas dedicadas de relaciones. No implementado (campos directos: `hasMany` con arrays nativos `TEXT[]`/`DOUBLE PRECISION[]`; `json` y relación polimórfica con `JSONB`).
- **R13** `versionsSuffix` — sufijo configurable para las tablas de versiones, requerido por `../versions/spec.md` V2.1. Implementado en `PostgresAdapterOptions` (default `_versions`) y en `getVersionsTableName`.
- **R14** `readReplicas` — réplicas de lectura. No implementado.
- **R15** `readReplicasAfterWriteInterval` — depende de R14. No implementado.
- **R16** `blocksAsJSON` — blocks como JSON. **Moot:** el sistema de blocks existe (`fields/blocks/`) y persiste por defecto como array JSONB — exactamente lo que esta opción pretende; no existe la variante relacional que la haría configurable.

### Arquitectura

- **R17** `DatabaseAdapter` es una interface genérica compartida con MongoDB: las opciones Postgres-específicas van en el tipo de `postgresAdapter()`, no en `DatabaseAdapter` — permite que MongoDB siga funcionando sin cambios.

## Criterios de aceptación (Definition of Done)

- [x] R1, R2, R4, R5 — `pool`, `push`, `idType`, `transactionOptions` funcionando (config real en `flexicms.config.ts`).
- [x] R3 — `runMigrations()`/`listApplied()` con tracking en `_flexicms_migrations` y `migrationDir` cableado en `PostgresAdapterOptions` (`packages/db/tests/migrations.test.ts`, migrations F1).
- [ ] R6–R9, R12, R14–R15 — opciones de media/baja pendientes o deferidas (ver `tasks.md` por prioridad); R7/R8 (`beforeSchemaInit`/`afterSchemaInit`) **decididos: diferidos con desviación arquitectónica** (2026-12-11 — Payload los acopla a su capa de schemas Drizzle, que FlexiCMS no usa; equivalente idiomático: migraciones, e índices compuestos vía `../indexes/`), con lo que la única brecha real de prioridad media restante es R12 (`relationshipsSuffix`).
- [x] R10 — `allowIDOnCreate` operativo en ambas factorías y respetado por la Local API (`packages/db/tests/allow-id-on-create.test.ts`, `test/local-api/allow-id-on-create.int.spec.ts`).
- [x] R11 — decidido: localización inline como JSONB (`configuration/localization/`); `_locales` deferida con triggers de revisión documentados.
- [x] R13 — `versionsSuffix` configura el nombre de los stores de versiones.
- [x] R16 — decidido: blocks ya persisten como JSONB (`fields/blocks/`); la opción es moot.
- [x] R17 — decisión arquitectónica: interface genérica + opciones específicas en `postgresAdapter()`.

## Fuera de alcance (deferidas — no implementar)

- R6 `schemaName` (experimental en Payload; multi-tenant niche).
- R7/R8 `beforeSchemaInit`/`afterSchemaInit` (diferidos con desviación arquitectónica, 2026-12-11: hooks de la capa de schemas Drizzle que FlexiCMS no tiene — drizzle-orm solo como constructor SQL; equivalente idiomático para DDL extra: `../migrations/`; índices compuestos declarativos: `../indexes/` R4).
- R9 `generateSchemaOutputFile` (nice-to-have documental).
- R14/R15 `readReplicas` / `readReplicasAfterWriteInterval` (scaling vertical primero).
- R16 `blocksAsJSON` (moot: blocks ya persisten como JSONB por defecto, `fields/blocks/`).

## Desviaciones del contrato

- `DatabaseAdapter` ahora soporta `id: string | number`.
- Métodos opcionales añadidos al interface: `listColumns`, `dropColumn`, `dropTable`, `transaction`, `distinct`.
- `distinct(name, field, options)` (`SELECT DISTINCT` + `COUNT(DISTINCT)` con `IS NOT NULL`, orden por la propia columna y `LIMIT`/`OFFSET`) cierra la capacidad que necesita `../local-api/` L18 `findDistinct`; ambos adaptadores (`postgres`, `mongo`) lo implementan.
- Nuevo módulo `packages/db/src/migrate.ts` con `runMigrations()` y `listApplied()`, con tracking en tabla `_flexicms_migrations` (Payload usa su propio `migrations`).
- `push` se implementa con la `ensureSchema()` propia (crea tablas/columnas/índices, dropea columnas obsoletas), no con `drizzle-kit push` como variante de Payload.
