# Spec Índices — FlexiCMS

- **Referencia:** `specs/README.md`; documentación de referencia `docs/database/indexes.mdx` (Payload como inspiración; **superficie de config idéntica** — `index`/`unique` por campo, defaults `id`/`createdAt`/`updatedAt` y opción de colección `indexes` — con las desviaciones de esta spec para anidados y `localized`).
- **Ámbito:** índices de base de datos declarados desde el config de FlexiCMS: `index`/`unique` por campo, índices por defecto de los campos de sistema (`id`/`createdAt`/`updatedAt`), índices compuestos por colección (`indexes: [{ fields, unique }]`) y las desviaciones frente a Payload para campos anidados en `array`/`blocks` y campos `localized`. Ambos adapters (Postgres, MongoDB) a través del contrato `../adapter-interface/`.
- **Última actualización:** 2026-12-11
- **Estado:** ✅ Implementado (F1–F4): R1/R2 formalizados, R3 defaults, R4 compuestos, R5.2 warning; conformance + docs cerrados. Verificación completa (2026-12-11): unit R4.2/R5.2 + introspección live PG (`pg_indexes`) y Mongo (`collection.indexes()`) en verde, JSDoc del contrato y cita mutua con `../adapter-interface/` consolidadas.
- **Depende de:** contrato `DatabaseAdapter` (`../adapter-interface/` — todo miembro nuevo del contrato entra por esta spec, su regla de "sin añadidos ad-hoc silenciosos"), `validateConfig` (`packages/core/src/flexi/config-helpers.ts`), `ensureSchema` (`packages/core/src/collections.ts`), suite `@flexicms/db/conformance`.

## Requisitos

### R1 — `index: true` por campo (ya implementado; se formaliza)

- **R1.1** Superficie idéntica al doc: `index?: boolean` en `CollectionField` (`packages/core/src/flexi/types.ts:331`). El adapter materializa un índice single-field idempotente.
- **R1.2** Postgres: `CREATE INDEX IF NOT EXISTS` con nombre determinista `${table}_${field}_idx` (`packages/db/src/postgres.ts:312`). MongoDB: `createIndex({ [field]: 1 })` (`packages/db/src/mongo.ts:507`).
- **R1.3** Excepción documentada (ya implementada): los campos `orderableRank` usan índice dedicado con collation `simple` (PG: nombre con hash; Mongo: `${table}_${field}_orderable_idx`, `packages/core/src/orderable.ts:84`).
- **R1.4** Los campos `point` indexan geo por defecto (`2dsphere`/operador según adapter, `mongo.ts:578-581`) — no entran por esta spec (ver `queries/geo-operators/`); se cita para que ninguna fase los toque.

### R2 — `unique: true` por campo (ya implementado; se formaliza)

- **R2.1** Superficie idéntica al doc: `unique?: boolean` en `CollectionField` (`types.ts:332`); semántica collection-wide (ningún documento de la colección comparte valor en ese path).
- **R2.2 Desviación mejor que el doc:** el índice único de campos string es **parcial** — PG `CREATE UNIQUE INDEX ... WHERE col <> ''` (`postgres.ts:338-360`), Mongo `partialFilterExpression: { $type: 'string', $gt: '' }` (`mongo.ts:529-561`) — para que un draft incompleo no reserve el string vacío (decisión tomada por `../versions/` y reflejada en su `tasks.md`). Los valores no vacíos conservan unicidad.
- **R2.3** `disableUnique` de `slug` limpia el índice único legacy de configs anteriores (ambos adapters).
- **R2.4** `unique` + `hasMany` se rechaza en `validateConfig` (decisión existente de `fields/upload`).

### R3 — Defaults del doc (brecha)

- **R3.1** `id`, `createdAt` y `updatedAt` quedan indexados **por defecto** en ambas factorías. Hoy: `id` sí (PRIMARY KEY en PG, índice único `{ id: 1 }` en Mongo); **`createdAt`/`updatedAt` no se indexan en ningún adapter** (`packages/db/src/postgres.ts:263-274`, `mongo.ts:507-509`) — el banner del doc los promete.
- **R3.2** Materialización idempotente junto al resto de índices de la tabla (`ensureIndexes`), sin nombre colisionable con índices de usuario.
- **R3.3** Precedente interno ya existente que NO se toca: el store de versions crea su índice compuesto `(parent, createdAt DESC)` propio (`postgres.ts:253`).

### R4 — Índices compuestos por colección (brecha; superficie exacta del doc)

- **R4.1** Opción `indexes?: Array<{ fields: string[]; unique?: boolean }>` en Collection y Global — misma forma que el doc:
  ```ts
  indexes: [{ fields: ['title', 'createdAt'], unique: true }]
  ```
- **R4.2** `validateConfig` rechaza: `indexes` vacío, entrada sin `fields` o vacío, nombres duplicados dentro de un índice, y **campos inexistentes** en el schema efectivo de la entidad (campos top-level tras aplanar `group`; ver R5 para paths anidados).
- **R4.3** Entra al adapter como **miembro opcional del contrato** `ensureCompoundIndexes?(name: string, indexes: CollectionIndex[]): Promise<void>` + capacidad `compoundIndexes` en el resolvedor (`../adapter-interface/` R1.2/R1.3 — miembro nuevo por spec que lo referencie, JSDoc + unions `OptionalAdapterMethod` + aserción `Equal` en `adapter-contract.test.ts`). Degradación explícita: adapter sin el miembro → warning informativo, no fallo.
- **R4.4** Materialización idempotente con nombre determinista: PG `CREATE [UNIQUE] INDEX IF NOT EXISTS ${table}_${fields.join('_')}_cidx` (con el patrón de truncado+hash de `orderableRank` si excede 63 chars); Mongo `createIndex({ f1: 1, f2: 1, ... }, { unique, name })`.
- **R4.5** `unique: true` compuesto es **exactamente el doc**: índice único plano sobre la combinación (sin parcialidad — a diferencia de R2.2, la combinación completa es la clave; se documenta que valores vacíos/`null` en componentes sí cuentan para la unicidad compuesta).
- **R4.6** `ensureSchema` lo invoca tras `ensureIndexes` para collections **y globals** (`packages/core/src/collections.ts:327,364`).

### R5 — `unique`/`index` en anidados de `array`/`blocks` — desviación documentada

- **R5.1** Payload crea un índice collection-wide sobre el path dotted (`items.key`). FlexiCMS **no lo hace**: `array`/`blocks` persisten como columna JSONB única en Postgres (`postgresColumnType`, `postgres.ts:52-57`) y como array embebido en Mongo; no existe columna/path indexable sin índice de expresión.
- **R5.2** `validateConfig` **advierte** (no falla) si un campo dentro de `array`/`blocks` declara `index`/`unique`: hoy se ignora en silencio y eso viola la degradación explícita de adapter-interface R1.2.
- **R5.3** La recomendación del doc se adopta como vía oficial: `validate` custom en el contenedor para unicidad intra-documento (parity con el warning de Payload sobre la semántica collection-wide).

### R6 — Campos `localized` — desviación documentada

- **R6.1** Payload crea un índice **por path de locale** (`slug.en`, `slug.da-dk`). FlexiCMS **no genera índices per-locale**: un campo `localized` persiste como objeto por locale — JSONB inline en Postgres (`postgresColumnType`, `postgres.ts:39-41`), objeto embebido en Mongo — así que `index`/`unique` actúan sobre la columna/campo completo, no por locale.
- **R6.2** El escape hatch del doc sigue disponible: un índice manual para un path de locale concreto se crea vía **migración** (`../migrations/`), no vía config.
- **R6.3** No se genera warning (no hay error posible: la columna existe y se indexa — solo difiere la granularidad de Payload).

## Desviaciones frente a la doc de Payload

1. **Anidados** (R5): sin índice sobre path dotted — contenedores como columna JSONB única; `validate` custom como vía de unicidad intra-documento.
2. **`localized`** (R6): sin índices per-locale — objeto por locale como valor único de la columna.
3. **`unique` string parcial** (R2.2): mejora deliberada para drafts — el string vacío no reserva valor.
4. El tip de MongoDB Compass es tooling externo — fuera de alcance.

## Definition of Done

- [x] R1/R2 formalizados bajo esta spec: JSDoc del contrato actualizada con referencia explícita y las suites existentes citadas como evidencia (`packages/db/tests/*`, `test/versions/versions-adapter.int.spec.ts` para el parcial).
- [x] R3 defaults: `createdAt`/`updatedAt` indexados por defecto en ambos adapters con test de introspección de índices tras `createTable`/`ensureIndexes`. — Evidencia: `test/db-conformance/indexes-adapter.int.spec.ts` (live `pg_indexes`/`collection.indexes()`: existencia, no-unicidad, columna/key correcta, re-run idempotente) + check de conformance `defaults R3` (`@flexicms/db/conformance`, corrida live PG/Mongo vía `pnpm test:db-conformance`).
- [x] R4 completa: tipo `CollectionIndex` + `indexes?` en Collection/Global, validación R4.2 (unit), miembro opcional `ensureCompoundIndexes` + capacidad `compoundIndexes` (adapter-contract + capabilities), materialización idempotente en Postgres y Mongo (unit + int con introspección de `pg_indexes`/`collection.indexes()`), collections y globals. — Evidencia: `test/core/unit/indexes-config.unit.spec.ts` (R4.2, 10 checks) + `test/db-conformance/indexes-adapter.int.spec.ts` (nombre determinista `_cidx`, truncado+hash PG >63 chars, unique plano, unicidad de la combinación con SQLSTATE `23505`/`E11000`, idempotencia re-run).
- [x] R5.2 warning informativo de anidados con `index`/`unique` (unit de `validateConfig`). — Evidencia: `test/core/unit/indexes-config.unit.spec.ts` (warning de `array` y `blocks` con spy de `console.warn`, sin errores; sin warning para top-level).
- [x] Conformance: `runDatabaseConformance` gana un check de índice compuesto (creación + introspección + unicidad de la combinación) y de defaults R3 (`@flexicms/db/conformance`).
- [x] Desviaciones R5/R6/R2.2 documentadas en la doc del paquete (`packages/db/README.md`).
- [x] Cross-refs al cierre: consolidación del nuevo miembro en `../adapter-interface/` (su F4 estableció el patrón), referencia desde `../postgres-adapter/` y `../mongodb-adapter/`, y `specs/README.md` actualizado en el mismo commit.
