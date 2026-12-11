# Plan Índices — FlexiCMS

Análisis de brechas frente al contrato de `spec.md` y enfoque propuesto.

- **Última actualización:** 2026-12-11
- **Estado:** 📐 Propuesta — R1/R2 ya implementados de facto en ambos adapters (se formalizan); brechas reales: R3 defaults (`createdAt`/`updatedAt` sin indexar), R4 compuestos (opción `indexes` + miembro del contrato) y R5.2 (warning de anidados).

## Estado actual (brechas)

- **`index`/`unique` por campo — implementado y maduro:** contrato en `packages/core/src/flexi/types.ts:331-332`; Postgres `ensureIndexes` (`packages/db/src/postgres.ts:312-372`: `CREATE [UNIQUE] INDEX IF NOT EXISTS`, único parcial `WHERE col <> ''`, limpieza legacy de `disableUnique`, hash de nombre para `orderableRank`); Mongo `ensureIndexes` (`packages/db/src/mongo.ts:507-582`: `partialFilterExpression` no-vacío, introspección para `disableUnique`, collation `simple` en ranks, `2dsphere` en points). Consumidores internos: `auth/sessions.ts:10-13`, `orderable.ts:84`, `auth/fields.ts:142,152`.
- **Defaults del doc — parcial:** `id` indexado por definición (PRIMARY KEY PG / índice único `{ id: 1 }` Mongo), pero `createTable` **no indexa `createdAt`/`updatedAt`** en ningún adapter (`postgres.ts:263-274` crea las columnas sin índice; Mongo no las indexa). El banner de `docs/database/indexes.mdx` los promete. Precedente de índice compuesto interno: store de versions `(parent, createdAt DESC)` (`postgres.ts:253`).
- **Compuestos — no existen:** sin opción `indexes` en Collection/Global, sin miembro en `DatabaseAdapter` (el grep de `entries` en `mongo.ts:514-544` es introspección de índices single-field para limpieza legacy, no compuestos), sin validación, sin tests.
- **Anidados:** `array`/`blocks` persisten como columna JSONB única (`postgresColumnType`, `postgres.ts:52-57`) — un campo anidado con `index`/`unique` se ignora hoy **en silencio** (viola la degradación explícita de adapter-interface R1.2 → R5.2 lo convierte en warning).
- **`localized`:** persiste como objeto por locale — JSONB inline PG (`postgres.ts:39-41`) / objeto embebido Mongo. No hay (ni cabe) índice per-locale: `index`/`unique` actúan sobre la columna completa. Desviación documentada (R6), sin código nuevo.
- **Formalización:** R1/R2 no tienen spec propia — su JSDoc/estado vive disperso en los adapters. Esta spec los cita con evidencia (líneas arriba) y sus tests existentes pasan a ser la evidencia del DoD.

## Enfoque propuesto

1. **Fase 1 — Contrato y core:** tipo `CollectionIndex` + `indexes?` en Collection/Global (`packages/core/src/flexi/types.ts`); reglas R4.2 + warning R5.2 en `validateConfig` (`config-helpers.ts`); miembro opcional `ensureCompoundIndexes?` en `DatabaseAdapter` con JSDoc que cita esta spec + unión `OptionalAdapterMethod` + capacidad `compoundIndexes` en el resolvedor (`packages/db/src/types.ts`, `capabilities.ts`); invocación desde `ensureSchema` tras `ensureIndexes` para collections y globals con degradación-warning si el adapter no lo declara (`collections.ts:327,364`); aserciones `Equal` en `adapter-contract.test.ts`.
2. **Fase 2 — Postgres:** `ensureCompoundIndexes` con `CREATE [UNIQUE] INDEX IF NOT EXISTS` y nombre determinista `${table}_${fields.join('_')}_cidx` (patrón truncado+hash de `orderableRank` para ≤63 chars) + índices default de `createdAt`/`updatedAt` en `ensureIndexes` (R3).
3. **Fase 3 — MongoDB:** `ensureCompoundIndexes` con `createIndex({ f1: 1, ... }, { unique, name })` + defaults R3 (`createdAt`/`updatedAt` con nombre explícito no colisionable).
4. **Fase 4 — Conformance y cierre:** check de compuestos (creación + introspección + unicidad de la combinación) y de defaults en `runDatabaseConformance` (`packages/db/src/conformance.ts`); int spec `test/db-conformance/` ya la ejecuta contra memory/PG/Mongo; desviaciones R5/R6/R2.2 en `packages/db/README.md`; cross-refs y cierre de DoD.

## Decisiones y riesgos

- **Miembro nuevo opcional (`ensureCompoundIndexes`) vs. tercer parámetro de `ensureIndexes`:** se elige el miembro opcional — es el patrón R1.2 de adapter-interface (`dropDatabase`, `distinct`, `registerDirectAccessNames` entraron así: degradación explícita, reporte de capacidades, aserción de contrato por método). Un cambio de firma de `ensureIndexes` rompería adapters custom existentes.
- **`unique` compuesto plano (R4.5):** exactamente el doc — la combinación completa es la clave, sin parcialidad (la decisión R2.2 del string vacío fue para single-field y drafts; extrapolarla a compuestos inventaría semántica que el doc no tiene). Se documenta que `''`/`null` en un componente cuentan para la unicidad compuesta.
- **Warning, no error, en R5.2:** hoy los anidados se ignoran en silencio; convertirlo en error rompería configs existentes. Warning informativo alineado con el reporte de capacidades (adapter-interface R3.3).
- **Nombres deterministas:** imprescindible para idempotencia — `IF NOT EXISTS` PG y `createIndex` Mongo (que no recrea si el nombre coincide pero **falla** si el nombre existe con otra key: la validación R4.2 evita duplicados de declaración).
- **Riesgo Mongo — límite de índices por colección (aviso del doc para `localized`):** no aplica (sin índices per-locale, R6), pero se documenta el límite como consideración para usuarios con muchos `indexes` declarados.
- **`migrate:create`/schema-diff:** los índices compuestos declarativos NO entran en el diff de migraciones (los DDL del adapter son la misma fuente en ambas vías); si el diff futura los cubre, será decisión de `../migrations/` — fuera de scope aquí.
- **Memory conformance:** `MemoryDatabase` debe implementar `ensureCompoundIndexes` como no-op registrado (la suite reporta capacidad, no fallo si falta — nota, no error).
