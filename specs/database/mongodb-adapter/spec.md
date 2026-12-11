# Spec MongoDB Adapter — FlexiCMS

- **Referencia:** `specs/README.md`; documentación de referencia `docs/database/mongodb.mdx` (Payload como inspiración; su contrato se adopta con la desviación principal de esta spec: **driver nativo, no Mongoose**).
- **Ámbito:** opciones del adaptador MongoDB de FlexiCMS (`mongoAdapter`), acceso directo a las colecciones nativas y conformance con las capacidades comunes del adapter Postgres.
- **Última actualización:** 2026-12-11
- **Estado:** ✅ F1–F6 completadas (conexión; acceso directo; opciones de documento; collation/compatibilidad; conformance con decisiones R3.10–R3.14; corrida live en verde 2026-12-11: conformance memory 17/17 + Postgres 18/18 + Mongo 18/18, specs int 7/7 — fixes de la corrida en `plan.md` F6).
- **Depende de:** interface `DatabaseAdapter` (`../adapter-interface/`), `../transactions/` (replica set), `../migrations/` (`migrationDir`, migraciones de documentos), `../../configuration/localization/` (collation + locale).

## Desviación principal: driver nativo, no Mongoose

Payload usa Mongoose como capa de schema/models. FlexiCMS usa el **driver nativo `mongodb`** y mantiene el schema en `@flexicms/core` (casting/validación propios + validadores `$jsonSchema` en el adapter). Consecuencias:

1. No se ofrecen **Mongoose models**. El acceso directo se ofrece sobre colecciones nativas del driver (R2).
2. `collectionsSchemaOptions` y `autoPluralization` son opciones **adaptadas** (R3), no literales: el primero pasa a ser configuración de los `$jsonSchema` validators/índices; el segundo, política propia de nombres de colección si se quiere.
3. El resto de opciones de la doc sí aplican sobre el driver nativo (R3, R4).

Esta desviación es deliberada y permanente: no se plantea migrar a Mongoose.

## Requisitos

### R1 — Configuración base

- **R1.1** `url` — requerido en Payload (`process.env.DATABASE_URL`); en FlexiCMS se alinea a `url` (hoy `uri`), conservando la inyección de `client` para tests y la opción `dbName` (extra propia documentada). Validación de URL malformada con error claro.
- **R1.2** `connectOptions` — opciones de conexión del driver (`MongoClientOptions`), defaults sobreescribibles.

```ts
import { mongoAdapter } from '@flexicms/db/mongo'

export default defineConfig({
  db: mongoAdapter({
    url: process.env.DATABASE_URL,
  }),
})
```

### R2 — Acceso directo a colecciones nativas

- **R2.1** Tras inicializar FlexiCMS, el adapter expone las colecciones nativas del driver para trabajar fuera de la Local API:
  - Colecciones: `flexicms.db.collections[slug]`
  - Globals: `flexicms.db.globals`
  - Versiones (colecciones y globals): `flexicms.db.versions[slug]`
- **R2.2** Los nombres expuestos coinciden con los usados internamente por el adapter (slugs/sufijos de versiones), y el acceso no pasa por casting/validación ni access control — responsabilidad del consumidor, documentado como en la doc.

### R3 — Opciones del adapter

Implementables directamente sobre el driver nativo:

- **R3.1 `transactionOptions`** — objeto con propiedades de sesión/transacción o `false` (ver `../transactions/` R1.2; requiere replica set).
- **R3.2 `bulkOperationsSingleTransaction`** — `true` procesa bulk updates/deletes documento a documento en transacciones separadas (DocumentDB/Cosmos con límites); default `false`. Implementado (2026-12-10): opción en `MongoAdapterOptions` propagada como atributo del contrato `DatabaseAdapter.bulkOperationsSingleTransaction` (patrón R1.3); la Local API abre una ventana por fila en los bulk update/delete (limpiando el `transactionID` estampado entre filas, R2.4). Tests: `test/core/unit/bulk-single-transaction.unit.spec.ts`.
- **R3.3 `migrationDir`** — directorio de migraciones (ver `../migrations/` R1.3).
- **R3.4 `collation`** — comparación de strings por idioma (Mongo 3.4+); el locale se inyecta automáticamente desde el locale de la petición cuando está habilitada la localización (`../../configuration/localization/`); default locale `en`; ejemplo `{ strength: 3 }`. Advertencia documentada: afecta a orden/sort. Implementado (2026-12-11): opción `collation` (sin `locale`, Omit<CollationOptions,'locale'>) en `MongoAdapterOptions`; el locale viaja por el contrato (`ListOptions.locale`, lo fija `find` desde el locale activo con `localization` declarada) y `list` aplica `{ locale: locale ?? 'en', ...collation }` (los orderable rank mantienen su collation `simple`). Tests: `mongo-collation-compatibility.test.ts`, `test/core/unit/collation-locale-threading.unit.spec.ts` + live.
- **R3.5 `allowAdditionalKeys`** — por defecto el adapter elimina las claves que no existen en el schema de FlexiCMS; `true` las conserva (documentado: el access control de FlexiCMS no aplica a esos datos). Implementado (2026-12-10) como **strip en lectura** (semántica Payload: "strips additional keys from MongoDB data… include to the result"): el adapter registra las claves permitidas por colección en el mismo capture que point/orderable, y `list`/`get`/`create`/`update`/`delete` filtran las ajenas; los nombres sin schema registrado (stores de versions, escrituras directas) no se tocan. Tests: `packages/db/tests/mongo-document-options.test.ts` + `test/mongodb-adapter/document-options.int.spec.ts` (live).
- **R3.6 `allowIDOnCreate`** — `true` usa el `id` recibido en `data` en create sin campo ID custom. Implementado (2026-12-10): opción en `MongoAdapterOptions` propagada como atributo del contrato `DatabaseAdapter.allowIDOnCreate` (patrón R1.3, junto a `postgresAdapter`); la Local API la consulta en create. Tests: `packages/db/tests/allow-id-on-create.test.ts` + `test/local-api/allow-id-on-create.int.spec.ts`.
- **R3.7 `disableFallbackSort`** — `true` deshabilita el sort de fallback al ordenar por campos no únicos (orden consistente vs performance). Implementado (2026-12-10): el tiebreaker `id: 1` se añade por defecto a todo sort explícito que no ordene ya por `id`; la opción lo deshabilita. Tests: `mongo-document-options.test.ts`.
- **R3.8 `useAlternativeDropDatabase`** — `true` implementa drop como `deleteMany({})` sobre cada colección en vez de `dropDatabase` nativo (uso en tests). Implementado (2026-12-10) junto al método opcional del contrato `DatabaseAdapter.dropDatabase()` (parity `payload.db.dropDatabase()`, sujeto de tests) + capacidad `dropDatabase` en el resolvedor. Tests: unit + live.
- **R3.9 `useBigIntForNumberIDs`** — `true` usa `BigInt` para IDs custom de tipo `number` (DBs sin `double`/`int32` para IDs). Implementado (2026-12-10): escritura int64 exacta (`Long.fromBigInt`) para ids numéricos/BigInt; en lectura un `Long` seguro vuelve como `number` y uno que no cabe en un entero seguro como `BigInt` (sin la opción, degradado a string como el `toJSON` del driver). Tests: unit + live.

Adaptadas (equivalente nativo, no literal):

- **R3.10 `collectionsSchemaOptions`** — configuración de los validadores `$jsonSchema` e índices que el adapter crea por colección.
- **R3.11 `autoPluralization`** — política de nombres de colección (singular → plural) para slugs singulares.

A decidir por fase (dependen de cómo FlexiCMS resuelve joins/lookups; hoy no existen en Mongo):

- **R3.12 `useJoinAggregations`** (default `true` en Payload) y **R3.13 `usePipelineInSortLookup`** (default `true`) — se contratan si/no cuando los joins con `$lookup` lleguen a Mongo. Resueltas (2026-12-11): **diferidas** — los joins no existen en el adapter Mongo (el core los resuelve con queries múltiples, equivalente de facto a `useJoinAggregations: false`); se contratarán junto a la feature que introduzca `$lookup`.
- **R3.14 `disableIndexHints`** — hoy el adapter Mongo no hint-ea `id` en counts; se contrata al optimizar paginación (n/a de momento). Resuelta (2026-12-11): **n/a** — no existe la optimización a deshabilitar; se reabre si se añaden hints de índice en counts.

### R4 — Otras implementaciones de MongoDB

- **R4.1** `compatibilityOptions` exportadas con presets recomendados para DocumentDB, Azure Cosmos DB y Firestore (compatibilidad Mongo), con sus limitaciones documentadas (Cosmos: sin transacciones multi-colección; requiere `indexSortableFields`). Implementado (2026-12-11): exportadas desde `@flexicms/db/mongo` (`cosmosdb`/`documentdb`/`firestore`, esparcibles sobre `mongoAdapter`); adaptadas de Payload omitiendo las opciones sin sujeto en FlexiCMS (`useJoinAggregations`/`usePipelineInSortLookup`/`disableIndexHints`/`ensureIndexes` — ver plan). Tests: `mongo-collation-compatibility.test.ts` + live.

## Definition of Done

- [x] `url` (alineado desde `uri`), `connectOptions`, `client`/`dbName` para tests y validación de conexión.
- [x] `flexicms.db.collections[slug]` / `.globals` / `.versions[slug]` exponiendo colecciones nativas (R2) con tests de nombres y acceso directo.
- [x] `transactionOptions` con replica set y `false` (junto a `../transactions/`). — Implementado por `transactions` F3 (sesiones + modo degradado); corrida live pendiente de env.
- [x] `allowAdditionalKeys`, `allowIDOnCreate`, `disableFallbackSort`, `useAlternativeDropDatabase`, `useBigIntForNumberIDs`, `bulkOperationsSingleTransaction`, `migrationDir` operativos con tests (F3; unit + live condicional `MONGO_URI`).
- [x] `collation` con threading del locale de petición (F4; unit + live condicional `MONGO_URI`).
- [x] `collectionsSchemaOptions` adaptada a `$jsonSchema`/índices y `autoPluralization` como política de nombres (o diferidas con decisión explícita en `plan.md`).
- [x] `compatibilityOptions` para DocumentDB/Cosmos/Firestore (R4).
- [x] `useJoinAggregations`, `usePipelineInSortLookup`, `disableIndexHints` resueltos: diferidas (R3.12/R3.13 — joins `$lookup` sin sujeto aún) y n/a (R3.14 — no existe el hint a deshabilitar), justificación en R3 y `plan.md`.
- [x] Conformance con la suite común de adapters (where-operators, geo, `distinct`, versiones) en verde con `MONGO_URI`. — Live 2026-12-11: memory 17/17, Postgres 18/18, Mongo 18/18 (`pnpm test:db-conformance`, `DATABASE_URL` + `MONGO_URI` replica set rs0); `pnpm test:mongodb-adapter` 7/7. La corrida exigió fixes de producto y de la suite (detalles en `plan.md` F6): validators BSON numéricos (`number`/coordenadas GeoJSON aceptan int32/long/decimal), limpieza de `undefined` (el driver lo serializa como BSON null y rompía los validators), `id` generada en `create` sin id (parity Postgres, consumida por migraciones), validator `id` feature-aware con `useBigIntForNumberIDs`, proxy de acceso directo tolerante a `toJSON` y fingerprint de instancia sin serializar el adapter.
